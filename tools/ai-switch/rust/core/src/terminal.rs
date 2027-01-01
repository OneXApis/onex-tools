//! Mở cửa sổ terminal chạy một lệnh cố định (giống H.terminalSpawn): không bao giờ ghép chuỗi từ người dùng.
use crate::err::{fail, R};
use std::collections::HashMap;
use std::path::Path;
use std::process::{Command, Stdio};

fn safe_arg(a: &str) -> bool { !a.is_empty() && a.chars().all(|c| c.is_ascii_alphanumeric() || "_@.+:=\\/-".contains(c)) }

/// Chương trình (đối số đầu) có thể là đường dẫn đầy đủ: cho phép dấu cách, ngoặc và chữ có dấu vì sẽ được đặt trong ngoặc kép/đơn.
fn safe_prog(a: &str) -> bool { !a.is_empty() && a.chars().all(|c| c.is_alphanumeric() || " _@.+:=\\/-()".contains(c)) }
/// Lệnh có an toàn để ghép vào dòng lệnh của terminal không (bản kiểm thử giao diện cũng gọi để không bỏ sót lỗi).
pub fn check_args(argv: &[String]) -> R<()> {
    if argv.first().is_some_and(|p| safe_prog(p)) && argv[1..].iter().all(|a| safe_arg(a)) { Ok(()) } else { Err(fail("unsafeArg", "Tham số lệnh không an toàn")) }
}
/// Ghép thành một dòng; chương trình có ký tự ngoài nhóm an toàn thì đặt trong ngoặc.
fn join_line(argv: &[String], quote: char) -> String {
    let prog = if safe_arg(&argv[0]) { argv[0].clone() } else { format!("{quote}{}{quote}", argv[0]) };
    std::iter::once(prog).chain(argv[1..].iter().cloned()).collect::<Vec<_>>().join(" ")
}

/// Terminal thường gặp trên Linux và cách truyền lệnh (các đối số rời, không ghép chuỗi).
#[allow(dead_code)]
const LINUX_TERMS: [(&str, &[&str]); 13] = [("x-terminal-emulator", &["-e"]), ("gnome-terminal", &["--"]), ("ptyxis", &["--"]), ("kgx", &["--"]), ("konsole", &["-e"]), ("xfce4-terminal", &["-x"]), ("mate-terminal", &["-x"]), ("tilix", &["-e"]), ("kitty", &[]), ("alacritty", &["-e"]), ("wezterm", &["start", "--"]), ("foot", &[]), ("xterm", &["-e"])];
/// Đối số chạy trong terminal Linux: thư mục, biến môi trường và lệnh đều là đối số rời của sh nên không cần (và không bị) diễn giải.
/// Biến phải truyền qua `env` vì gnome-terminal chạy lệnh từ một tiến trình khác, không kế thừa môi trường.
#[allow(dead_code)]
fn linux_args(argv: &[String], extra_env: &HashMap<String, String>, path: &str, cwd: &Path) -> Vec<String> {
    let mut a: Vec<String> = ["sh", "-c", "cd -- \"$1\" || exit 1; shift; env \"$@\" || { printf '\\n[AI Switch] Enter...'; read _; }", "aisw"].iter().map(|s| s.to_string()).collect();
    a.push(cwd.to_string_lossy().into_owned());
    a.push(format!("PATH={path}"));
    let mut e: Vec<_> = extra_env.iter().filter(|(k, _)| *k == "CLAUDE_CONFIG_DIR" || *k == "CODEX_HOME").collect();
    e.sort();
    a.extend(e.into_iter().map(|(k, v)| format!("{k}={v}")));
    a.extend(argv.iter().cloned());
    a
}

/// Mở terminal (Windows: cmd.exe start; macOS: Terminal qua osascript; Linux: $TERMINAL rồi các terminal thường gặp).
pub fn open_terminal(label: &str, argv: &[String], extra_env: &HashMap<String, String>, cwd: &Path) -> R<()> {
    check_args(argv)?;
    #[allow(unused_variables)]   // Linux truyền đối số rời, không dùng dòng ghép
    let line = join_line(argv, if cfg!(windows) { '"' } else { '\'' });
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let safe_label: String = label.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == ' ').collect();
        let mut c = Command::new("cmd.exe");
        c.raw_arg(format!("/d /c start \"{safe_label}\" cmd /d /c \"{line} & if errorlevel 1 pause\""));
        c.envs(extra_env).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        c.creation_flags(0x0000_0008 | 0x0000_0200);   // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        c.spawn().map_err(|_| fail("noTerminal", "Không mở được terminal"))?;
        let _ = label;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let cs = cwd.to_string_lossy();
        if cs.chars().any(|c| "'\"\\`$\n".contains(c)) { return Err(fail("unsafeDir", "Thư mục có ký tự không an toàn")); }
        let exp: String = extra_env.iter().filter(|(k, _)| *k == "CLAUDE_CONFIG_DIR" || *k == "CODEX_HOME").map(|(k, v)| format!("export {k}='{}';", v.replace('\'', ""))).collect::<Vec<_>>().join(" ");
        let script = format!("tell application \"Terminal\" to do script \"cd '{cs}'; {exp} {line}\"");
        Command::new("osascript").args(["-e", &script]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| fail("noTerminal", "Không mở được terminal"))?;
        let _ = label;
        return Ok(());
    }
    #[cfg(target_os = "linux")]
    {
        let env: HashMap<String, String> = std::env::vars().collect();
        let path = env.get("PATH").cloned().unwrap_or_default();
        let args = linux_args(argv, extra_env, &path, cwd);
        let own = env.get("TERMINAL").filter(|t| !t.is_empty() && !t.contains(char::is_whitespace)).cloned();
        let pre = |n: &str| -> &'static [&'static str] { let b = n.rsplit('/').next().unwrap_or(n); LINUX_TERMS.iter().find(|t| t.0 == b).map(|t| t.1).unwrap_or(&["-e"]) };
        for t in own.iter().map(|s| s.as_str()).chain(LINUX_TERMS.iter().map(|t| t.0)) {
            let Some(r) = crate::exec::resolve_bin("terminal", t, &env) else { continue };
            if Command::new(&r.file).args(pre(t)).args(&args).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().is_ok() { let _ = label; return Ok(()); }
        }
        return Err(fail("noTerminal", "Không tìm thấy terminal nào để mở (gnome-terminal, konsole, xterm…)"));
    }
    #[allow(unreachable_code)]
    {
        let _ = (label, extra_env, cwd, line, Stdio::null(), Command::new("true"));
        Err(fail("noTerminal", "Không mở được terminal"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn v(a: &[&str]) -> Vec<String> { a.iter().map(|s| s.to_string()).collect() }
    #[test]
    fn linux_args_keep_everything_separate() {
        let env = HashMap::from([("CLAUDE_CONFIG_DIR".to_string(), "/h/a b/$(x)".to_string()), ("KHAC".to_string(), "bo".to_string())]);
        let a = linux_args(&v(&["claude", "--continue"]), &env, "/bin", Path::new("/du an/'x"));
        assert_eq!(&a[3..], &v(&["aisw", "/du an/'x", "PATH=/bin", "CLAUDE_CONFIG_DIR=/h/a b/$(x)", "claude", "--continue"])[..]);
    }
    #[test]
    fn program_path_may_contain_spaces_arguments_may_not() {
        let app = r"C:\Users\Nguyễn An\AppData\Local\AI Switch\aisw.exe";
        assert!(check_args(&v(&[app, "work", "du-an"])).is_ok());
        assert_eq!(join_line(&v(&[app, "work", "du-an"]), '"'), format!("\"{app}\" work du-an"));
        assert_eq!(join_line(&v(&["claude", "--continue"]), '"'), "claude --continue");
        for bad in [&["a\"b"][..], &["a&b"], &["a'b"], &["a%b"], &["aisw", "x y"], &["aisw", "x&y"], &[]] { assert!(check_args(&v(bad)).is_err(), "{bad:?}"); }
    }
    // Mở cửa sổ thật, chương trình nằm trong thư mục có dấu cách: cargo test -p aisw-core -- --ignored windows_real
    #[cfg(windows)]
    #[test]
    #[ignore]
    fn windows_real_terminal() {
        let d = std::env::temp_dir().join(format!("aisw term {}", std::process::id())).join("AI Switch");
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("ghi.cmd"), "@echo %1^|%CODEX_HOME%> ket-qua.txt\r\n").unwrap();
        let env = HashMap::from([("CODEX_HOME".to_string(), "C:\\a b".to_string())]);
        open_terminal("Codex", &v(&[&d.join("ghi.cmd").to_string_lossy(), "du-an"]), &env, &d).unwrap();
        let f = d.join("ket-qua.txt");
        for _ in 0..100 { if f.is_file() { break; } std::thread::sleep(std::time::Duration::from_millis(100)); }
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(std::fs::read_to_string(&f).unwrap().trim(), "du-an|C:\\a b");
        let _ = std::fs::remove_dir_all(d.parent().unwrap());
    }
    // Mở terminal thật (cần màn hình): chạy trong CI bằng TERMINAL=xterm xvfb-run cargo test -- --ignored linux_real
    #[cfg(target_os = "linux")]
    #[test]
    #[ignore]
    fn linux_real_terminal() {
        let d = std::env::temp_dir().join(format!("aisw term {}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("ghi.sh"), "#!/bin/sh\nprintf '%s|%s' \"$PWD\" \"$CLAUDE_CONFIG_DIR\" > ket-qua\n").unwrap();
        let env = HashMap::from([("CLAUDE_CONFIG_DIR".to_string(), "/a b".to_string())]);
        open_terminal("Claude", &v(&["sh", "ghi.sh"]), &env, &d).unwrap();
        let f = d.join("ket-qua");
        for _ in 0..100 { if f.is_file() { break; } std::thread::sleep(std::time::Duration::from_millis(100)); }
        std::thread::sleep(std::time::Duration::from_millis(200));
        assert_eq!(std::fs::read_to_string(f).unwrap(), format!("{}|/a b", d.display()));
    }
}
