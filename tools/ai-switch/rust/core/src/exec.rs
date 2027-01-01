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

/// App mở từ Finder (macOS) hay menu ứng dụng (Linux) chỉ nhận PATH tối thiểu, nên không thấy `claude` cài ở các nơi thường gặp.
/// Trả PATH đã nối thêm những thư mục có thật; PATH gốc luôn đứng trước.
pub fn full_path(path: &str, home: &Path) -> String {
    let mut dirs: Vec<PathBuf> = std::env::split_paths(path).filter(|d| !d.as_os_str().is_empty()).collect();
    let mut extra: Vec<PathBuf> = [".local/bin", ".claude/local", ".npm-global/bin", ".volta/bin", ".bun/bin", ".asdf/shims", ".local/share/mise/shims", ".local/share/pnpm", "Library/pnpm"].iter().map(|d| home.join(d)).collect();
    extra.extend(["/opt/homebrew/bin", "/usr/local/bin", "/home/linuxbrew/.linuxbrew/bin", "/snap/bin"].iter().map(PathBuf::from));
    // nvm, fnm: mỗi phiên bản Node một thư mục, lấy bản mới nhất trước
    for (root, tail) in [(home.join(".nvm/versions/node"), "bin"), (home.join(".local/share/fnm/node-versions"), "installation/bin"), (home.join("Library/Application Support/fnm/node-versions"), "installation/bin")] {
        let ver = |p: &Path| -> Vec<u64> { p.file_name().map(|n| n.to_string_lossy().trim_start_matches('v').split('.').map(|x| x.parse().unwrap_or(0)).collect()).unwrap_or_default() };
        let mut v: Vec<PathBuf> = std::fs::read_dir(root).into_iter().flatten().flatten().map(|e| e.path()).collect();
        v.sort_by_key(|p| std::cmp::Reverse(ver(p)));
        extra.extend(v.into_iter().map(|p| p.join(tail)));
    }
    for d in extra { if d.is_dir() && !dirs.contains(&d) { dirs.push(d); } }
    std::env::join_paths(dirs).map(|p| p.to_string_lossy().into_owned()).unwrap_or_else(|_| path.to_string())
}

/// Đường dẫn của ứng dụng để ghi vào hook, status line, mục khởi động. AppImage chạy từ thư mục gắn tạm nên phải dùng file .AppImage gốc.
pub fn self_exe() -> String {
    std::env::var("APPIMAGE").ok().filter(|a| cfg!(target_os = "linux") && Path::new(a).is_file()).unwrap_or_else(|| std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default())
}
/// Lệnh chạy thường xuyên (hook, status line): từ AppImage thì ưu tiên `aisw` đã cài vì mở AppImage mỗi lần khá chậm.
pub fn hook_exe(env: &HashMap<String, String>) -> String {
    if cfg!(target_os = "linux") && std::env::var_os("APPIMAGE").is_some() {
        if let Some(r) = resolve_bin("aisw", "aisw", env) { return r.file.to_string_lossy().into_owned(); }
    }
    self_exe()
}

/// Lệnh `aisw` để ứng dụng mở phiên trong terminal: bản đi kèm nằm cạnh ứng dụng (Windows, macOS, .deb); AppImage thì dùng bản đã cài.
pub fn cli_exe(env: &HashMap<String, String>, home: &Path) -> Option<PathBuf> {
    let name = if cfg!(windows) { "aisw.exe" } else { "aisw" };
    let beside = std::env::current_exe().ok().map(|p| p.with_file_name(name)).filter(|p| p.is_file() && std::env::var_os("APPIMAGE").is_none());
    beside.or_else(|| Some(home.join(".local/bin").join(name)).filter(|p| p.is_file())).or_else(|| resolve_bin("aisw", name, env).map(|r| r.file))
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
        #[allow(unused_mut)]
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

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_path_appends_existing_dirs_only() {
        let h = std::env::temp_dir().join(format!("aisw-path-{}", std::process::id()));
        for d in [".local/bin", ".nvm/versions/node/v9.1.0/bin", ".nvm/versions/node/v20.3.0/bin"] { std::fs::create_dir_all(h.join(d)).unwrap(); }
        let base = std::env::join_paths([PathBuf::from("goc")]).unwrap().to_string_lossy().into_owned();
        let v: Vec<PathBuf> = std::env::split_paths(&full_path(&base, &h)).collect();
        let at = |d: &str| v.iter().position(|x| *x == h.join(d));
        assert_eq!(v[0], PathBuf::from("goc"));
        assert!(at(".local/bin").is_some() && at(".volta/bin").is_none());
        assert!(at(".nvm/versions/node/v20.3.0/bin") < at(".nvm/versions/node/v9.1.0/bin"));
        let once = full_path(&base, &h);
        assert_eq!(full_path(&once, &h), once);
        let _ = std::fs::remove_dir_all(h);
    }
}
