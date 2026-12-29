//! Tìm và chạy CLI bên ngoài (claude, codex, gemini): tìm trong PATH, Windows .cmd qua cmd.exe với đối số bị giới hạn.
use crate::health::RunResult;
use std::collections::HashMap;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Debug, Clone)]
pub struct Resolved {
    pub file: PathBuf,
    pub base: Vec<String>,
}

fn env_key(p: &str) -> String {
    format!("AI_SWITCH_{}_", p.to_uppercase())
}

/// Tìm file chạy: ghi đè bằng AI_SWITCH_<P>_BIN (+ _BASEARGS dạng JSON, chỉ để kiểm thử); nếu không thì tìm trong PATH.
pub fn resolve_bin(provider: &str, default_name: &str, env: &HashMap<String, String>) -> Option<Resolved> {
    let ov = env.get(&format!("{}BIN", env_key(provider))).cloned();
    let base: Vec<String> = env.get(&format!("{}BASEARGS", env_key(provider))).and_then(|s| serde_json::from_str(s).ok()).unwrap_or_default();
    let name = ov.unwrap_or_else(|| default_name.to_string());
    let np = Path::new(&name);
    if np.is_absolute() && np.is_file() {
        return Some(Resolved { file: np.to_path_buf(), base });
    }
    let win = cfg!(windows);
    let exts: Vec<String> = if win { env.get("PATHEXT").cloned().unwrap_or_else(|| ".EXE;.CMD;.BAT".into()).split(';').filter(|s| !s.is_empty()).map(|s| s.to_string()).collect() } else { vec![] };
    let path_var = env.get("PATH").or_else(|| env.get("Path")).cloned().unwrap_or_default();
    for dir in std::env::split_paths(&path_var) {
        if dir.as_os_str().is_empty() {
            continue;
        }
        // Windows: bỏ file không đuôi (script shell của npm không chạy được)
        let candidates: Vec<String> = if win && np.extension().is_none() { exts.iter().map(|e| format!("{name}{e}")).collect() } else if win { std::iter::once(name.clone()).chain(exts.iter().map(|e| format!("{name}{e}"))).collect() } else { vec![name.clone()] };
        for c in candidates {
            let f = dir.join(&c);
            if f.is_file() {
                return Some(Resolved { file: f, base });
            }
        }
    }
    None
}

fn is_cmd(f: &Path) -> bool {
    let e = f.extension().map(|x| x.to_string_lossy().to_lowercase()).unwrap_or_default();
    e == "cmd" || e == "bat"
}

fn safe_cmd_arg(a: &str) -> bool {
    !a.is_empty() && a.chars().all(|c| c.is_ascii_alphanumeric() || "_@.:=+\\/,-".contains(c))
}

/// Dựng lệnh. Lỗi (Err) khi file .cmd mà đối số không an toàn.
pub fn build_command(r: &Resolved, args: &[String]) -> Result<Command, String> {
    let all: Vec<String> = r.base.iter().cloned().chain(args.iter().cloned()).collect();
    if cfg!(windows) && is_cmd(&r.file) {
        if !all.iter().all(|a| safe_cmd_arg(a)) {
            return Err("unsafeArg".into());
        }
        let comspec = std::env::var("ComSpec").unwrap_or_else(|_| "cmd.exe".into());
        let mut c = Command::new(comspec);
        let line = std::iter::once(format!("\"{}\"", r.file.display())).chain(all.into_iter()).collect::<Vec<_>>().join(" ");
        #[cfg(windows)]
        {
            c.args(["/d", "/s", "/c"]);
            c.raw_arg(line);
        }
        #[cfg(not(windows))]
        let _ = line;
        return Ok(c);
    }
    let mut c = Command::new(&r.file);
    c.args(all);
    Ok(c)
}

pub fn hide_window(c: &mut Command) {
    #[cfg(windows)]
    c.creation_flags(0x0800_0000);
    #[cfg(not(windows))]
    let _ = c;
}

/// Chạy một lệnh, thu stdout/stderr (tối đa 64 KB mỗi luồng), có thời hạn. Không bao giờ chờ vô hạn.
pub fn run_cli(r: &Resolved, args: &[String], env: &HashMap<String, String>, cwd: &Path, timeout_ms: u64) -> RunResult {
    let mut cmd = match build_command(r, args) {
        Ok(c) => c,
        Err(_) => return RunResult { error: Some("spawn".into()), ..Default::default() },
    };
    cmd.env_clear().envs(env).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
    hide_window(&mut cmd);
    let mut child = match cmd.spawn() {
        Ok(c) => c,
        Err(e) => return RunResult { error: Some(if e.kind() == std::io::ErrorKind::NotFound { "ENOENT".into() } else { "spawn".into() }), ..Default::default() },
    };
    let mut so = child.stdout.take().unwrap();
    let mut se = child.stderr.take().unwrap();
    let t1 = std::thread::spawn(move || { let mut b = Vec::new(); let _ = so.by_ref().take(65536).read_to_end(&mut b); let mut sink = Vec::new(); let _ = so.read_to_end(&mut sink); b });
    let t2 = std::thread::spawn(move || { let mut b = Vec::new(); let _ = se.by_ref().take(65536).read_to_end(&mut b); let mut sink = Vec::new(); let _ = se.read_to_end(&mut sink); b });
    let start = Instant::now();
    let (mut code, mut timed_out) = (None, false);
    loop {
        match child.try_wait() {
            Ok(Some(s)) => { code = s.code(); break; }
            Ok(None) => {
                if start.elapsed() > Duration::from_millis(timeout_ms) {
                    timed_out = true;
                    let _ = child.kill();
                    let _ = child.wait();
                    break;
                }
                std::thread::sleep(Duration::from_millis(20));
            }
            Err(_) => break,
        }
    }
    let out = t1.join().unwrap_or_default();
    let err = t2.join().unwrap_or_default();
    RunResult { code, stdout: String::from_utf8_lossy(&out).into_owned(), stderr: String::from_utf8_lossy(&err).into_owned(), timed_out, error: None }
}
