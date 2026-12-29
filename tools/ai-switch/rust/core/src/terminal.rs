//! Mở cửa sổ terminal chạy một lệnh cố định (giống H.terminalSpawn): không bao giờ ghép chuỗi từ người dùng.
use crate::err::{fail, R};
use std::collections::HashMap;
use std::path::Path;
use std::process::{Command, Stdio};

fn safe_arg(a: &str) -> bool { !a.is_empty() && a.chars().all(|c| c.is_ascii_alphanumeric() || "_@.+:=\\/-".contains(c)) }

/// Mở terminal (Windows: cmd.exe start; macOS: Terminal qua osascript). Linux chưa hỗ trợ.
pub fn open_terminal(label: &str, argv: &[String], extra_env: &HashMap<String, String>, cwd: &Path) -> R<()> {
    if !argv.iter().all(|a| safe_arg(a)) { return Err(fail("unsafeArg", "Tham số lệnh không an toàn")); }
    let line = argv.join(" ");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let safe_label: String = label.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == ' ').collect();
        let mut c = Command::new("cmd.exe");
        c.raw_arg(format!("/d /c start \"{safe_label}\" cmd /d /c \"{line} & if errorlevel 1 pause\""));
        c.envs(extra_env).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        c.creation_flags(0x0000_0008 | 0x0000_0200);   // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP
        c.spawn().map_err(|_| fail("noTerminal", "Mở terminal tự động mới hỗ trợ Windows và macOS"))?;
        let _ = label;
        return Ok(());
    }
    #[cfg(target_os = "macos")]
    {
        let cs = cwd.to_string_lossy();
        if cs.chars().any(|c| "'\"\\`$\n".contains(c)) { return Err(fail("unsafeDir", "Thư mục có ký tự không an toàn")); }
        let exp: String = extra_env.iter().filter(|(k, _)| *k == "CLAUDE_CONFIG_DIR" || *k == "CODEX_HOME").map(|(k, v)| format!("export {k}='{}';", v.replace('\'', ""))).collect::<Vec<_>>().join(" ");
        let script = format!("tell application \"Terminal\" to do script \"cd '{cs}'; {exp} {line}\"");
        Command::new("osascript").args(["-e", &script]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn().map_err(|_| fail("noTerminal", "Mở terminal tự động mới hỗ trợ Windows và macOS"))?;
        let _ = label;
        return Ok(());
    }
    #[allow(unreachable_code)]
    {
        let _ = (label, extra_env, cwd, line, Stdio::null(), Command::new("true"));
        Err(fail("noTerminal", "Mở terminal tự động mới hỗ trợ Windows và macOS"))
    }
}
