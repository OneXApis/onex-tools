//! Line-oriented CLI session. Each turn runs in a fresh process. Never replay a failed turn.
use super::*;
use aisw_core::Rotation;
use std::io::{BufRead, BufReader, Write};
fn uuid(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, b)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                b == b'-'
            } else {
                b.is_ascii_hexdigit()
            }
        })
}
#[derive(Default)]
struct Turn {
    session: Option<String>,
    quota: bool,
    failed: bool,
    mismatch: bool,
}
impl Turn {
    fn observe(&mut self, p: &str, v: &Value) {
        let kind = v["type"].as_str().unwrap_or("");
        let sid = match (p, kind) {
            ("codex", "thread.started") => v["thread_id"].as_str(),
            ("gemini", "init") => v["session_id"].as_str(),
            _ => None,
        };
        if let Some(id) = sid {
            if !uuid(id)
                || self
                    .session
                    .as_deref()
                    .is_some_and(|expected| expected != id)
            {
                self.mismatch = true
            } else {
                self.session = Some(id.into())
            }
        }
        let failure = kind == "turn.failed"
            || kind == "error"
            || (kind == "result" && v["status"] == "error");
        if failure {
            let e = &v["error"];
            let code = e["code"]
                .as_str()
                .or(v["code"].as_str())
                .or(e["type"].as_str())
                .unwrap_or("");
            let msg = e["message"]
                .as_str()
                .or(v["message"].as_str())
                .unwrap_or("")
                .to_lowercase();
            self.quota |= match p {
                "codex" => {
                    matches!(code, "usage_limit_reached" | "usageLimitExceeded")
                        || msg.contains("you've hit your usage limit")
                        || msg.contains("you have hit your usage limit")
                }
                "gemini" => {
                    matches!(
                        code,
                        "QUOTA_EXHAUSTED" | "TerminalQuotaError" | "QuotaExceededError"
                    ) || msg.contains("you have exhausted your capacity")
                        || msg.contains("exhausted your daily quota")
                        || msg.contains("quota exceeded for metric")
                }
                _ => false,
            };
            self.failed = true;
        }
        if kind == "turn.completed" || (kind == "result" && v["status"] == "success") {
            self.failed = false;
            self.quota = false;
        }
        let text = match (p, kind) {
            ("codex", "item.completed") if v["item"]["type"] == "agent_message" => {
                v["item"]["text"].as_str()
            }
            ("gemini", "message") if v["role"] == "assistant" => v["content"].as_str(),
            _ => None,
        };
        if let Some(text) = text {
            print!(
                "{}",
                text.chars()
                    .filter(|ch| !ch.is_control() || matches!(ch, '\n' | '\t'))
                    .collect::<String>()
            );
            let _ = std::io::stdout().flush();
        }
    }
}
fn run_turn(
    c: &Ctx,
    p: &str,
    r: &Resolved,
    session: Option<String>,
    line: &str,
) -> std::io::Result<Turn> {
    let mut args: Vec<String> = vec![];
    if p == "codex" {
        args.push("exec".into());
        if let Some(id) = &session {
            args.extend(["resume".into(), id.clone()]);
        }
        args.extend(["--json".into(), "-".into()]);
    } else {
        args.extend(["--output-format".into(), "stream-json".into()]);
        if let Some(id) = &session {
            args.extend(["--resume".into(), id.clone()]);
        }
    }
    let mut cmd = build_command(r, &args).map_err(|_| std::io::Error::other("Invalid command"))?;
    cmd.env_clear()
        .envs(c.core.env.iter().filter(|(k, _)| {
            !k.starts_with("AISW_")
                && !matches!(
                    k.to_ascii_uppercase().as_str(),
                    "OPENAI_API_KEY"
                        | "CODEX_API_KEY"
                        | "GEMINI_API_KEY"
                        | "GOOGLE_API_KEY"
                        | "GOOGLE_GENAI_USE_VERTEXAI"
                        | "GOOGLE_GENAI_USE_GCA"
                )
        }))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit());
    let mut child = cmd.spawn()?;
    let result = (|| {
        child.stdin.take().unwrap().write_all(line.as_bytes())?;
        let mut turn = Turn {
            session,
            ..Default::default()
        };
        for row in BufReader::new(child.stdout.take().unwrap()).lines() {
            if let Ok(event) = serde_json::from_str::<Value>(&row?) {
                turn.observe(p, &event);
            }
        }
        if !child.wait()?.success() {
            turn.failed = true;
        }
        Ok(turn)
    })();
    if result.is_err() {
        let _ = child.kill();
        let _ = child.wait();
    }
    result
}
pub(super) fn start(c: &Ctx, p: &str, names: &[String], rest: &[String], cross: bool) {
    if rest.len() > 1 || rest.first().is_some_and(|id| !uuid(id)) {
        c.usage("Sau -- chỉ nhận UUID của phiên đã lưu.")
    }
    let mut pool = match Rotation::new(&c.core, p, names, cross) {
        Err(e) if e.code == "crossWorkspace" => c.usage("Các tài khoản thuộc workspace khác nhau. Nếu được phép dùng chung nội dung hội thoại, thêm --cross-workspace."),
        r => c.ok(r),
    };
    let r = resolve(c, p);
    let mut session = rest.first().cloned();
    let mut pending = false;
    eprintln!("Auto Switch · {p} · {}. Dùng tài khoản chính, chia sẻ ngữ cảnh trong nhóm đã chọn. /exit để thoát.",pool.active());
    loop {
        c.ok(pool.check(&c.core));
        if pending || p == "codex" && c.ok(pool.exhausted(&c.core)) {
            let old = pool.active().to_string();
            let next = c.ok(pool.advance(&c.core));
            eprintln!("\n[AI Switch] Hết hạn mức {p}: {old} → {next}. Phiên cũ có thể cần mở lại.");
            pending = false;
        }
        eprint!("\n{} > ", pool.active());
        let mut line = String::new();
        if std::io::stdin().read_line(&mut line).unwrap_or(0) == 0 || line.trim() == "/exit" {
            break;
        }
        if line.trim().is_empty() {
            continue;
        }
        c.ok(pool.check(&c.core));
        let turn = run_turn(c, p, &r, session, &line)
            .unwrap_or_else(|_| c.die(E_ERROR, "Không chạy được CLI.", "cli"));
        if turn.mismatch {
            c.die(E_ERROR, "Mã phiên thay đổi, đã dừng.", "session")
        }
        session = turn.session;
        if let Some(id) = &session {
            eprintln!("\nSession: {id}");
        }
        if turn.failed {
            if !turn.quota {
                c.die(
                    E_ERROR,
                    "Lỗi chưa xác nhận là hết hạn mức. Giữ nguyên tài khoản.",
                    "failed",
                )
            }
            pending = true;
            eprintln!("Không tự gửi lại yêu cầu vừa lỗi. Kiểm tra kết quả trước khi tiếp tục.");
        }
        if session.is_none() {
            if pending {
                let next = c.ok(pool.advance(&c.core));
                eprintln!("Hết hạn mức, chuyển sang {next}.");
            }
            c.die(E_ERROR, "Không có UUID để nối phiên. Đã dừng.", "session")
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_explicit_quota_errors() {
        let mut t = Turn::default();
        t.observe(
            "codex",
            &json!({"type":"error","message":"429 Too Many Requests"}),
        );
        assert!(!t.quota);
        t.observe(
            "codex",
            &json!({"type":"turn.failed","error":{"message":"You've hit your usage limit."}}),
        );
        assert!(t.quota);
        t.observe("codex", &json!({"type":"turn.completed"}));
        assert!(!t.quota);
        t.observe(
            "gemini",
            &json!({"type":"message","role":"user","content":"exhausted your daily quota"}),
        );
        assert!(!t.quota);
        t.observe(
            "gemini",
            &json!({"type":"result","status":"error","error":{"code":"QUOTA_EXHAUSTED"}}),
        );
        assert!(t.quota);
    }
    #[test]
    fn refuses_ambiguous_resume() {
        let mut t = Turn::default();
        t.observe(
            "codex",
            &json!({"type":"thread.started","thread_id":"01234567-1234-4321-9876-0123456789ab"}),
        );
        assert!(t.session.is_some());
        t.observe(
            "codex",
            &json!({"type":"thread.started","thread_id":"latest"}),
        );
        assert!(t.mismatch);
    }
}
