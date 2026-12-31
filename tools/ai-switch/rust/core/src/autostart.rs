//! Tự mở cùng máy tính (nằm ở khay). Windows: khoá Run của người dùng; macOS: LaunchAgent. Không cần quyền quản trị.
use crate::err::{fail, R};
use std::path::{Path, PathBuf};

#[allow(dead_code)]
const NAME: &str = "AI Switch";   // trùng tên sản phẩm: bộ gỡ cài đặt của Tauri tự xoá giá trị này
const LABEL: &str = "com.onexapis.ai-switch";
#[allow(dead_code)]
fn plist_path(home: &Path) -> PathBuf { home.join("Library").join("LaunchAgents").join(format!("{LABEL}.plist")) }
#[allow(dead_code)]
/// Đường dẫn luôn trong ngoặc kép vì thư mục cài có khoảng trắng.
fn run_value(exe: &str) -> String { format!("\"{exe}\" --hidden") }
#[allow(dead_code)]
fn plist(exe: &str) -> String {
    let x = exe.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;");
    format!("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\"><dict><key>Label</key><string>{LABEL}</string><key>ProgramArguments</key><array><string>{x}</string><string>--hidden</string></array><key>RunAtLoad</key><true/></dict></plist>\n")
}
#[cfg(windows)]
fn reg(args: &[&str]) -> std::io::Result<std::process::Output> {
    let mut c = std::process::Command::new("reg.exe");
    c.args(args);
    crate::exec::hide_window(&mut c);
    c.output()
}
#[allow(dead_code)]
const KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";

pub fn is_on(home: &Path) -> bool {
    #[cfg(windows)]
    { let _ = home; return reg(&["query", KEY, "/v", NAME]).map(|o| o.status.success()).unwrap_or(false); }
    #[cfg(not(windows))]
    { plist_path(home).exists() }
}
pub fn set(home: &Path, on: bool, exe: &str) -> R<()> {
    #[cfg(windows)]
    {
        let _ = home;
        if !on && !is_on(home) { return Ok(()); }
        let v = run_value(exe);
        let o = if on { reg(&["add", KEY, "/v", NAME, "/t", "REG_SZ", "/d", &v, "/f"]) } else { reg(&["delete", KEY, "/v", NAME, "/f"]) }?;
        return if o.status.success() { Ok(()) } else { Err(fail("autostart", "Không đổi được cài đặt tự mở cùng máy tính")) };
    }
    #[cfg(not(windows))]
    {
        let f = plist_path(home);
        if on { std::fs::create_dir_all(f.parent().unwrap())?; std::fs::write(&f, plist(exe))?; } else if f.exists() { std::fs::remove_file(&f)?; }
        if on && !f.exists() { return Err(fail("autostart", "Không đổi được cài đặt tự mở cùng máy tính")); }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    // Ghi và xoá thật: chỉ chạy tay (cargo test -- --ignored real_toggle) khi máy chưa bật mục này.
    #[test]
    #[ignore]
    fn real_toggle() {
        let home = std::env::temp_dir();
        assert!(!is_on(&home), "đang bật thật, không thử");
        set(&home, true, r"C:\Program Files\AI Switch\ai-switch.exe").unwrap();
        let on = is_on(&home);
        #[cfg(windows)]
        let shown = String::from_utf8_lossy(&reg(&["query", KEY, "/v", NAME]).unwrap().stdout).into_owned();
        set(&home, false, "").unwrap();
        assert!(on && !is_on(&home));
        #[cfg(windows)]
        assert!(shown.contains("\"C:\\Program Files\\AI Switch\\ai-switch.exe\" --hidden"), "{shown}");
    }
    #[test]
    fn values() {
        assert_eq!(run_value(r"C:\a b\ai-switch.exe"), "\"C:\\a b\\ai-switch.exe\" --hidden");
        assert!(plist("/Applications/A & B.app/x").contains("<string>/Applications/A &amp; B.app/x</string><string>--hidden</string>"));
        assert!(plist_path(Path::new("/h")).ends_with("Library/LaunchAgents/com.onexapis.ai-switch.plist"));
        let _ = (KEY, NAME);
    }
}
