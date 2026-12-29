//! Đăng nhập hộ / máy không có trình duyệt (giống remote-login.js): chạy `claude auth login` ẩn, lấy liên kết đăng nhập để chủ tài khoản
//! mở ở nơi khác, rồi nhận mã xác nhận và đưa vào lời nhắc "Paste code here". Liên kết và mã KHÔNG bao giờ được ghi nhật ký.
use crate::err::{fail, R};
use crate::exec::{build_command, hide_window, resolve_bin};
use crate::{health as H, Core};
use regex::Regex;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::process::{Child, Stdio};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

fn host_ok(h: &str) -> bool { Regex::new(r"(?i)^(?:[a-z0-9-]+\.)*(?:claude\.(?:ai|com)|anthropic\.com)$").unwrap().is_match(h) }

pub fn is_allowed_login_url(s: &str) -> bool {
    if s.len() >= 4096 { return false; }
    let Some(rest) = s.strip_prefix("https://") else { return false };
    let auth = rest.split(['/', '?', '#']).next().unwrap_or("");
    if auth.is_empty() || auth.contains('@') { return false; }
    let host = auth.rsplit_once(':').map(|(h, p)| if p.chars().all(|c| c.is_ascii_digit()) { h } else { auth }).unwrap_or(auth);
    host_ok(host)
}

pub fn extract_url(text: &str) -> Option<String> {
    let clean = Regex::new(r"\x1b\[[0-9;?]*[A-Za-z]").unwrap().replace_all(text, "").into_owned();
    let m = Regex::new(r#"https://[^\s"'<>]+"#).unwrap().find(&clean)?.as_str().to_string();
    if is_allowed_login_url(&m) { Some(m) } else { None }
}
pub fn valid_code(c: &str) -> bool { Regex::new(r"^[A-Za-z0-9_#.~+/=:-]{6,600}$").unwrap().is_match(c.trim()) }

struct Session { child: Child, deadline: Instant }

#[derive(Clone)]
pub struct Remote { sessions: Arc<Mutex<HashMap<String, Session>>>, fake: Option<String>, url_timeout: Duration, life: Duration }

fn kill_tree(c: &mut Child) {
    #[cfg(windows)]
    { let _ = std::process::Command::new("taskkill").args(["/PID", &c.id().to_string(), "/T", "/F"]).stdout(Stdio::null()).stderr(Stdio::null()).status(); }
    let _ = c.kill();
    let _ = c.wait();
}

impl Remote {
    /// `fake`: đường dẫn một script Node chạy thay cho claude (chỉ để kiểm thử).
    pub fn new(fake: Option<String>) -> Remote { Remote { sessions: Arc::new(Mutex::new(HashMap::new())), fake, url_timeout: Duration::from_secs(20), life: Duration::from_secs(600) } }

    fn reap(&self) {
        let mut g = self.sessions.lock().unwrap();
        let dead: Vec<String> = g.iter_mut().filter_map(|(k, s)| if Instant::now() > s.deadline || matches!(s.child.try_wait(), Ok(Some(_))) { Some(k.clone()) } else { None }).collect();
        for k in dead { if let Some(mut s) = g.remove(&k) { kill_tree(&mut s.child); } }
    }

    pub fn start(&self, core: &Core, p: &str, email: &str) -> R<(String, String)> {
        if p != "claude" { return Err(fail("noRemote", "Đăng nhập từ xa hiện chỉ hỗ trợ Claude Code")); }
        self.reap();
        let argv = core.login_command(p, email, false)?;
        let (id, dir) = core.pending_start(p)?;
        let mut env = H::clean_env(&core.env);   // làm sạch TRƯỚC rồi mới đặt thư mục cấu hình riêng
        env.insert("CLAUDE_CONFIG_DIR".into(), dir.to_string_lossy().into_owned());
        env.insert("BROWSER".into(), if cfg!(windows) { "cmd /c exit".into() } else { "true".into() });
        let cancel = |e| { let _ = core.pending_cancel(p, &id); e };
        let mut cmd = if let Some(f) = &self.fake {
            let mut c = std::process::Command::new("node"); c.arg(f); c
        } else {
            let r = resolve_bin("claude", "claude", &core.env).ok_or_else(|| cancel(fail("noLink", "Không lấy được liên kết đăng nhập.")))?;
            build_command(&r, &argv[1..]).map_err(|_| cancel(fail("noLink", "Không lấy được liên kết đăng nhập.")))?
        };
        cmd.env_clear().envs(&env).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
        hide_window(&mut cmd);
        let mut child = cmd.spawn().map_err(|_| cancel(fail("noLink", "Không lấy được liên kết đăng nhập.")))?;
        let buf = Arc::new(Mutex::new(String::new()));
        for mut rd in [Box::new(child.stdout.take().unwrap()) as Box<dyn Read + Send>, Box::new(child.stderr.take().unwrap())] {
            let b = buf.clone();
            std::thread::spawn(move || { let mut chunk = [0u8; 4096]; while let Ok(n) = rd.read(&mut chunk) { if n == 0 { break; } let mut g = b.lock().unwrap(); if g.len() < 65536 { g.push_str(&String::from_utf8_lossy(&chunk[..n])); } } });
        }
        self.sessions.lock().unwrap().insert(id.clone(), Session { child, deadline: Instant::now() + self.life });
        let start = Instant::now();
        let url = loop {
            if let Some(u) = extract_url(&buf.lock().unwrap()) { break Some(u); }
            let exited = self.sessions.lock().unwrap().get_mut(&id).map(|s| matches!(s.child.try_wait(), Ok(Some(_)))).unwrap_or(true);
            if exited { std::thread::sleep(Duration::from_millis(100)); break extract_url(&buf.lock().unwrap()); }
            if start.elapsed() > self.url_timeout { break None; }
            std::thread::sleep(Duration::from_millis(50));
        };
        match url {
            Some(u) => Ok((id, u)),
            None => { self.cancel(&id); let _ = core.pending_cancel(p, &id); Err(fail("noLink", "Không lấy được liên kết đăng nhập. Hãy thử lại hoặc dùng cách thông thường.")) }
        }
    }

    pub fn code(&self, id: &str, value: &str) -> R<()> {
        self.reap();
        let mut g = self.sessions.lock().unwrap();
        let Some(s) = g.get_mut(id) else { return Err(fail("badSession", "Phiên đăng nhập từ xa đã hết hạn. Hãy bắt đầu lại.")) };
        if !valid_code(value) { return Err(fail("badCode", "Mã không hợp lệ. Hãy sao chép lại đầy đủ.")); }
        let Some(stdin) = s.child.stdin.as_mut() else { return Err(fail("badSession", "Phiên đăng nhập từ xa đã kết thúc. Hãy bắt đầu lại.")) };
        stdin.write_all(format!("{}\n", value.trim()).as_bytes()).map_err(|_| fail("badSession", "Phiên đăng nhập từ xa đã kết thúc. Hãy bắt đầu lại."))?;
        let _ = stdin.flush();
        Ok(())
    }
    pub fn cancel(&self, id: &str) { if let Some(mut s) = self.sessions.lock().unwrap().remove(id) { kill_tree(&mut s.child); } }
    pub fn kill_all(&self) { let mut g = self.sessions.lock().unwrap(); for (_, mut s) in g.drain() { kill_tree(&mut s.child); } }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn url_allowlist_and_code() {
        assert!(is_allowed_login_url("https://claude.ai/oauth/authorize?x=1"));
        assert!(is_allowed_login_url("https://console.anthropic.com/a"));
        assert!(!is_allowed_login_url("http://claude.ai/x"));
        assert!(!is_allowed_login_url("https://evil.com/claude.ai"));
        assert!(!is_allowed_login_url("https://claude.ai@evil.com/x"));
        assert!(!is_allowed_login_url("https://claude.ai.evil.com/x"));
        assert_eq!(extract_url("\x1b[1mVisit https://claude.com/cai/oauth?a=b now").as_deref(), Some("https://claude.com/cai/oauth?a=b"));
        assert!(extract_url("see https://evil.com/x").is_none());
        assert!(valid_code("abc123#XYZ_-9") && !valid_code("a b") && !valid_code("short"));
    }
}
