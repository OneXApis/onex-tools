use super::*;
use aisw_core::{err::Fail, Rotation};
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Default)]
pub(super) struct Monitor {
    current: Option<(Rotation, Arc<AtomicBool>)>,
    status: String,
}
impl Monitor {
    fn stop(&mut self) {
        if let Some((_, cancel)) = self.current.take() {
            cancel.store(true, Ordering::SeqCst);
        }
        self.status.clear();
    }
    fn view(&self) -> Value {
        let opts = self.current.as_ref().map(
            |(p, _)| json!({"early":p.early,"returnHome":p.return_home,"remember":p.remember}),
        );
        json!({"options":opts,"names":self.current.as_ref().map(|x|x.0.names()).unwrap_or_default(),"status":self.status})
    }
}
fn saved(st: &St) -> PathBuf {
    st.user_data.join("codex-monitor.json")
}
fn persist(st: &St, pool: Option<&Rotation>) -> R<()> {
    let path = saved(st);
    if let Some(v) = pool.filter(|p| p.remember) {
        std::fs::create_dir_all(&st.user_data)?;
        let tmp = path.with_extension("tmp");
        std::fs::write(&tmp, serde_json::to_vec(v)?)?;
        std::fs::rename(tmp, path)?;
    } else if path.exists() {
        std::fs::remove_file(path)?
    }
    Ok(())
}
pub(super) fn restore(app: &AppHandle, st: &St) {
    // Bản thử trước từng theo dõi Gemini nền; đã bỏ vì điều khoản của Google.
    let _ = std::fs::remove_file(st.user_data.join("gemini-monitor.json"));
    if env_flag("AI_SWITCH_SHOT").is_some()
        || st.check_p("codex").is_err()
        || st.policy.disable_health_check
    {
        return;
    }
    let Some(mut pool) = std::fs::read(saved(st))
        .ok()
        .and_then(|b| serde_json::from_slice::<Rotation>(&b).ok())
    else {
        return;
    };
    if pool.revive(&st.core) {
        let _ = start(app, st, pool);
    } else {
        let _ = persist(st, None);
        st.monitor.lock().unwrap().status = if st.lang() == "en" {
            "Auto Switch is off: the saved group no longer has two accounts. Set it up again."
        } else {
            "Auto Switch đã tắt: nhóm đã lưu không còn đủ hai tài khoản. Hãy bật lại và chọn tài khoản."
        }
        .into();
    }
}
fn start(app: &AppHandle, st: &St, pool: Rotation) -> R<Value> {
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut m = st.monitor.lock().unwrap();
        persist(st, Some(&pool))?;
        m.stop();
        m.current = Some((pool.clone(), cancel.clone()));
    }
    if env_flag("AI_SWITCH_SHOT").is_none() {
        let (app, st) = (app.clone(), st.clone());
        std::thread::spawn(move || watch(&app, &st, pool, cancel));
    }
    Ok(json!(true))
}

pub(super) fn route(app: &AppHandle, st: &St, a: &[Value]) -> R<Value> {
    let mode = sa(a, 0);
    let p = sa(a, 1);
    st.check_p(&p)?;
    if !matches!(p.as_str(), "codex" | "gemini") {
        return Err(fail("badProvider", "Codex / Gemini"));
    }
    if mode == "status" {
        let mut v = if p == "codex" {
            st.monitor.lock().unwrap().view()
        } else {
            Monitor::default().view()
        };
        v["history"] = json!(Rotation::history(&st.core, &p));
        return Ok(v);
    } else if mode == "desktop" && p == "codex" {
        return Ok(json!(st.core.desktop_status()));
    }
    if mode == "off" {
        if p == "codex" {
            let mut m = st.monitor.lock().unwrap();
            persist(st, None)?;
            m.stop();
        }
        return Ok(json!(true));
    }
    let names: Vec<String> = serde_json::from_value(a.get(2).cloned().unwrap_or_default())?;
    for n in &names {
        st.core.check_name(n)?;
        if n.starts_with('-') {
            return Err(fail("badName", "Rename profile starting with '-'"));
        }
    }
    let cross = a.get(5).is_some_and(|o| o["cross"] == true);
    let mut pool = Rotation::new(&st.core, &p, &names, cross)?;
    if mode == "watch" {
        if p != "codex" {
            return Err(fail("badProvider", "Codex"));
        }
        if st.policy.disable_health_check {
            return Err(fail("policyOff", "Monitoring disabled"));
        }
        if let Some(opts) = a.get(5) {
            pool.early = opts["early"] == true;
            pool.return_home = opts["returnHome"] == true;
            pool.remember = opts["remember"] == true;
        }
        return start(app, st, pool);
    }
    if mode != "chat" {
        return Err(fail("badArg", "Unknown mode"));
    }
    if p == "codex" && st.monitor.lock().unwrap().current.is_some() {
        return Err(fail(
            "busy",
            "Tắt theo dõi trước. / Turn off monitoring first.",
        ));
    }
    let cwd = launch_dir(st, &p, pool.active(), &sa(a, 3))?;
    let bin = if cfg!(windows) { "aisw.exe" } else { "aisw" };
    let beside = std::env::current_exe()?.with_file_name(bin);
    let file = if beside.is_file() {
        beside
    } else {
        st.home.join(".local/bin").join(bin)
    };
    if !file.is_file() || resolve_bin(&p, &p, &st.core.env).is_none() {
        return Err(fail(
            "missing",
            format!("Cần aisw và {p} CLI / CLI missing"),
        ));
    }
    let mut argv = vec![
        file.to_string_lossy().into_owned(),
        "auto".into(),
        "-p".into(),
        p.clone(),
    ];
    if cross {
        argv.push("--cross-workspace".into());
    }
    argv.extend(names);
    let id = sa(a, 4);
    if !id.is_empty() {
        if id.len() != 36
            || !id.bytes().enumerate().all(|(i, b)| {
                if matches!(i, 8 | 13 | 18 | 23) {
                    b == b'-'
                } else {
                    b.is_ascii_hexdigit()
                }
            })
        {
            return Err(fail("badArg", "Session UUID?"));
        }
        argv.extend(["--".into(), id]);
    }
    terminal(st, &p, &argv, &HashMap::new(), &cwd)?;
    Ok(json!(true))
}
/// Một lượt theo dõi lỗi thì làm gì: (câu báo, chờ bao lâu, có cần báo cho người dùng không).
/// Không lỗi nào làm Auto Switch tự tắt, trừ khi công ty tắt bằng chính sách.
fn hiccup(e: &Fail, failures: u32, active: &str, vi: bool) -> (String, u64, bool) {
    let say = |v: String, en: String| if vi { v } else { en };
    match e.code.as_str() {
        "outside" => (
            say(
                "Auto Switch tạm nghỉ: bạn đang dùng tài khoản ngoài nhóm đã chọn. Quay lại tài khoản trong nhóm thì tự chạy tiếp.".into(),
                "Auto Switch is paused: the current account is outside your group. It resumes when you switch back.".into(),
            ),
            60,
            false,
        ),
        "noBackup" => (
            say(
                format!("Chưa có tài khoản dự phòng còn hạn mức. Vẫn dùng {active} và kiểm tra lại mỗi 5 phút."),
                format!("No backup has quota left. Staying on {active}, checking every 5 minutes."),
            ),
            300,
            true,
        ),
        "signin" | "mismatch" => (
            say(
                format!("Chưa đọc được hạn mức của {active}: cần đăng nhập lại Codex. Auto Switch vẫn bật."),
                format!("Cannot read {active}'s usage: sign in to Codex again. Auto Switch stays on."),
            ),
            300,
            true,
        ),
        _ => {
            let wait = (60u64 << failures.min(4)).min(900);
            (
                say(
                    "Chưa kiểm tra được hạn mức Codex. Auto Switch vẫn bật và sẽ tự thử lại.".into(),
                    "Could not check Codex usage. Auto Switch stays on and will retry.".into(),
                ),
                wait,
                false,
            )
        }
    }
}
fn switched(st: &St, old: &str, next: &str, vi: bool) -> String {
    let v = st.core.desktop_status();
    let same = v.as_ref().and_then(|v| v["emailMatches"].as_bool());
    let unclear = v.as_ref().is_some_and(|v| v["workspaceUnclear"] == true);
    let detail = match (same, unclear, vi) {
        (Some(false), _, true) => "Codex đang mở vẫn dùng email khác: hãy mở lại hoặc đăng nhập lại.",
        (Some(false), _, false) => "The open Codex still uses another email: reopen it or sign in again.",
        (Some(true), false, true) => "Codex đang mở đã dùng đúng email.",
        (Some(true), false, false) => "The open Codex uses the right email.",
        (Some(true), true, true) => "Email này có ở nhiều workspace: hãy kiểm tra workspace trong Codex trước khi gửi tiếp.",
        (Some(true), true, false) => "This email is in several workspaces: check the workspace in Codex before continuing.",
        (None, _, true) => "Chưa xác minh được phiên đang mở: hãy kiểm tra trước khi gửi tiếp.",
        (None, _, false) => "The running session is unverified: check it before continuing.",
    };
    format!("Codex · {old} → {next}. {detail}")
}
fn watch(app: &AppHandle, st: &St, mut pool: Rotation, cancel: Arc<AtomicBool>) {
    let stopped = || cancel.load(Ordering::SeqCst);
    let mut failures = 0;
    let mut trouble = false;
    while !stopped() {
        let old = pool.active().to_string();
        let result = pool.monitor(&st.core, || !stopped());
        let vi = st.lang() != "en";
        let (mut wait, mut notify, mut off) = (60, false, false);
        // None: giữ nguyên câu trạng thái đang hiện.
        let message = match result {
            Ok(None) => {
                failures = 0;
                std::mem::take(&mut trouble).then(String::new)
            }
            Ok(Some(next)) => {
                failures = 0;
                trouble = false;
                notify = true;
                Some(switched(st, &old, &next, vi))
            }
            Err(e) if e.code == "policyOff" => {
                off = true;
                notify = true;
                Some(if vi { "Auto Switch đã tắt theo chính sách của công ty.".into() } else { "Auto Switch was turned off by company policy.".into() })
            }
            Err(e) => {
                let (text, pause, tell) = hiccup(&e, failures, pool.active(), vi);
                failures += 1;
                trouble = true;
                wait = pause;
                notify = tell;
                Some(text)
            }
        };
        let moved = old != pool.active();
        if message.is_some() || moved {
            let mut m = st.monitor.lock().unwrap();
            if stopped() {
                return;
            }
            if off {
                m.stop();
            } else if moved {
                let _ = persist(st, Some(&pool));
                m.current = Some((pool.clone(), cancel.clone()));
            }
            let text = message.unwrap_or_default();
            let fresh = text != m.status;
            m.status = text.clone();
            drop(m);
            if fresh && notify && st.settings.lock().unwrap().notify {
                let _ = app
                    .notification()
                    .builder()
                    .title("AI Switch · Auto Switch")
                    .body(&text)
                    .show();
            }
            if fresh || moved {
                if notify {
                    let _ = app.emit("rotation-status", text);
                }
                let _ = app.emit("refresh", ());
                rebuild_tray(app, st);
            }
        }
        if off {
            return;
        }
        for _ in 0..wait {
            if stopped() {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn hiccups_never_stop_and_back_off() {
        let mut last = 0;
        for n in 0..40 {
            let (text, wait, tell) = hiccup(&fail("timeout", ""), n, "a", true);
            assert!(text.contains("vẫn bật") && wait >= last && wait <= 900 && !tell);
            last = wait;
        }
        assert_eq!(last, 900);
        assert!(hiccup(&fail("noBackup", ""), 0, "a", true).0.contains("Vẫn dùng a"));
        assert_eq!(hiccup(&fail("outside", ""), 9, "a", false).1, 60);
    }
}
