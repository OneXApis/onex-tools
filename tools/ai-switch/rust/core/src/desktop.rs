//! Read-only check against the already running local Codex daemon.
use super::*;
use crate::exec::{build_command, hide_window};
use std::{
    io::{Read, Write},
    process::{ChildStdin, ChildStdout, Stdio},
    sync::mpsc,
    time::Duration,
};
use tungstenite::Message;
struct Pipe(ChildStdout, ChildStdin);
impl Read for Pipe {
    fn read(&mut self, b: &mut [u8]) -> std::io::Result<usize> {
        self.0.read(b)
    }
}
impl Write for Pipe {
    fn write(&mut self, b: &[u8]) -> std::io::Result<usize> {
        self.1.write(b)
    }
    fn flush(&mut self) -> std::io::Result<()> {
        self.1.flush()
    }
}
fn probe(pipe: Pipe, email: String, thread: Option<String>) -> Option<Value> {
    let (mut ws, _) = tungstenite::client("ws://localhost/", pipe).ok()?;
    let mut matches = false;
    for (id, method, params) in [
        (
            1,
            "initialize",
            json!({"clientInfo":{"name":"ai_switch","version":env!("CARGO_PKG_VERSION")}}),
        ),
        (2, "account/read", json!({"refreshToken":false})),
        (3, "thread/loaded/list", json!({"limit":100})),
    ] {
        ws.send(Message::text(
            json!({ "id":id,"method":method,"params":params}).to_string(),
        ))
        .ok()?;
        loop {
            let msg = ws.read().ok()?;
            if !msg.is_text() {
                continue;
            }
            let v: Value = serde_json::from_str(msg.to_text().ok()?).ok()?;
            if v["id"] != id || v.get("method").is_some() {
                continue;
            }
            let result = v.get("result")?;
            if id == 1 {
                ws.send(Message::text(r#"{"method":"initialized"}"#)).ok()?;
            }
            if id == 2 {
                matches = result["account"]["email"]
                    .as_str()?
                    .eq_ignore_ascii_case(&email);
            }
            if id == 3 {
                let ids = result["data"].as_array()?;
                return Some(
                    json!({"emailMatches":matches,"threadLoaded":thread.map(|s|ids.iter().any(|x|x==&s)),"loaded":ids.len()}),
                );
            }
            break;
        }
    }
    None
}
impl Core {
    pub fn desktop_status(&self) -> Option<Value> {
        let policy = crate::policy::load_policy(crate::policy::policy_path(&self.env)).policy;
        if policy.disable_health_check
            || policy.disable_providers.iter().any(|p| p == "codex")
            || self.env.contains_key("AI_SWITCH_HOME")
        {
            return None;
        }
        let email = self.current("codex")?.email;
        // Codex chỉ cho biết email. Email này có ở nhiều workspace thì không thể khẳng định đúng tài khoản.
        let unclear = self.list("codex").ok().is_some_and(|l| {
            l.iter()
                .filter(|x| x.email.eq_ignore_ascii_case(&email))
                .filter_map(|x| x.id.as_ref())
                .collect::<HashSet<_>>()
                .len()
                > 1
        });
        let bin = resolve_bin("codex", "codex", &self.env)?;
        let mut cmd = build_command(&bin, &["app-server".into(), "proxy".into()]).ok()?;
        hide_window(&mut cmd);
        let mut child = cmd
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()
            .ok()?;
        let pipe = Pipe(child.stdout.take()?, child.stdin.take()?);
        let thread = self.env.get("CODEX_THREAD_ID").cloned();
        let (tx, rx) = mpsc::channel();
        std::thread::spawn(move || {
            let _ = tx.send(probe(pipe, email, thread));
        });
        let result = rx.recv_timeout(Duration::from_secs(4)).ok().flatten();
        let _ = child.kill();
        let _ = child.wait();
        result.map(|mut v| {
            v["workspaceUnclear"] = json!(unclear);
            v
        })
    }
}
