use super::*;
use aisw_core::Rotation;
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
fn monitor_for<'a>(st: &'a St, p: &str) -> &'a Mutex<Monitor> {
    if p == "gemini" {
        &st.gemini_monitor
    } else {
        &st.monitor
    }
}
fn persist(st: &St, p: &str, pool: Option<&Rotation>) -> R<()> {
    let path = st.user_data.join(format!("{p}-monitor.json"));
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
    for p in ["codex", "gemini"] {
        restore_one(app, st, p)
    }
}
fn restore_one(app: &AppHandle, st: &St, p: &str) {
    if env_flag("AI_SWITCH_SHOT").is_some()
        || st.check_p(p).is_err()
        || st.policy.disable_health_check
    {
        return;
    }
    if let Some(pool) = std::fs::read(st.user_data.join(format!("{p}-monitor.json")))
        .ok()
        .and_then(|b| serde_json::from_slice::<Rotation>(&b).ok())
    {
        if pool.provider() == p && pool.valid(&st.core) {
            let _ = start(app, st, pool);
        } else {
            let _ = persist(st, &p, None);
            monitor_for(st, &p).lock().unwrap().status =
                "Auto Switch · Kiểm tra lại tài khoản / Review accounts".into();
        }
    }
}
fn start(app: &AppHandle, st: &St, pool: Rotation) -> R<Value> {
    let p = pool.provider().to_owned();
    let cancel = Arc::new(AtomicBool::new(false));
    {
        let mut m = monitor_for(st, &p).lock().unwrap();
        persist(st, &p, Some(&pool))?;
        m.stop();
        m.current = Some((pool.clone(), cancel.clone()));
    }
    if env_flag("AI_SWITCH_SHOT").is_none() {
        let (app, st) = (app.clone(), st.clone());
        std::thread::spawn(move || watch(&app, &st, pool, cancel));
    }
    return Ok(json!(true));
}

pub(super) fn route(app: &AppHandle, st: &St, a: &[Value]) -> R<Value> {
    let mode = sa(a, 0);
    let p = sa(a, 1);
    st.check_p(&p)?;
    if !matches!(p.as_str(), "codex" | "gemini") {
        return Err(fail("badProvider", "Codex / Gemini"));
    }
    if mode == "status" {
        let mut v = monitor_for(st, &p).lock().unwrap().view();
        v["history"] = json!(Rotation::history(&st.core, &p));
        return Ok(v);
    } else if mode == "desktop" && p == "codex" {
        return Ok(json!(st.core.desktop_status()));
    }
    if mode == "off" {
        let mut m = monitor_for(st, &p).lock().unwrap();
        persist(st, &p, None)?;
        m.stop();
        return Ok(json!(true));
    }
    let names: Vec<String> = serde_json::from_value(a.get(2).cloned().unwrap_or_default())?;
    for n in &names {
        st.core.check_name(n)?;
        if n.starts_with('-') {
            return Err(fail("badName", "Rename profile starting with '-'"));
        }
    }
    let mut pool = Rotation::new(&st.core, &p, &names)?;
    if mode == "watch" {
        if st.policy.disable_health_check {
            return Err(fail("policyOff", "Monitoring disabled"));
        }
        if let Some(opts) = a.get(5) {
            pool.early = p == "codex" && opts["early"] == true;
            pool.return_home = p == "codex" && opts["returnHome"] == true;
            pool.remember = opts["remember"] == true;
        }
        return start(app, st, pool);
    }
    if mode != "chat" {
        return Err(fail("badArg", "Unknown mode"));
    }
    if monitor_for(st, &p).lock().unwrap().current.is_some() {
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
fn watch(app: &AppHandle, st: &St, mut pool: Rotation, cancel: Arc<AtomicBool>) {
    let p = pool.provider().to_owned();
    let mut failures = 0;
    loop {
        if cancel.load(Ordering::SeqCst) {
            return;
        }
        let old = pool.active().to_string();
        let result = pool.monitor(&st.core, || !cancel.load(Ordering::SeqCst));
        let vi = st.lang() != "en";
        let (message, stop) = match result {
            Ok(None) => {
                failures = 0;
                (String::new(), false)
            }
            Ok(Some(next)) => {
                failures = 0;
                let daemon = if p == "codex" {
                    st.core.desktop_status()
                } else {
                    None
                };
                let detail = match (
                    p.as_str(),
                    daemon.as_ref().and_then(|v| v["emailMatches"].as_bool()),
                    vi,
                ) {
                    ("codex", Some(false), true) => {
                        "Codex vẫn dùng email khác. Mở lại hoặc đăng nhập lại."
                    }
                    ("codex", Some(false), false) => {
                        "Codex still uses another email. Reopen or sign in again."
                    }
                    ("codex", Some(true), true) => "Email trên tiến trình Codex khớp.",
                    ("codex", Some(true), false) => "Codex daemon email matches.",
                    (_, _, true) => {
                        "Chưa xác minh được phiên đang mở. Kiểm tra trước khi gửi tiếp."
                    }
                    _ => "Running session unverified. Check it before continuing.",
                };
                (format!("{p} · {old} → {next}. {detail}"), false)
            }
            Err(e) => {
                failures += 1;
                let stop = !(pool.return_home && e.code == "noBackup")
                    && (failures >= 3
                        || matches!(
                            e.code.as_str(),
                            "changed" | "noBackup" | "policyOff" | "mismatch" | "signin"
                        ));
                (
                    if vi {
                        format!(
                            "{} · {}",
                            if stop {
                                "Đã dừng"
                            } else {
                                "Sẽ thử lại"
                            },
                            e.message
                        )
                    } else {
                        format!(
                            "{} · {}",
                            if stop { "Stopped" } else { "Retrying" },
                            e.message
                        )
                    },
                    stop,
                )
            }
        };
        if !message.is_empty() {
            let mut m = monitor_for(st, &p).lock().unwrap();
            if cancel.load(Ordering::SeqCst) {
                return;
            }
            if stop {
                let _ = persist(st, &p, None);
                m.stop();
            } else if old != pool.active() {
                if let Err(_) = persist(st, &p, Some(&pool)) {
                    let _ = persist(st, &p, None);
                }
                m.current = Some((pool.clone(), cancel.clone()));
            }
            let notify = message != m.status;
            m.status = message.clone();
            drop(m);
            if notify && st.settings.lock().unwrap().notify {
                let _ = app
                    .notification()
                    .builder()
                    .title("AI Switch · Auto Switch")
                    .body(&message)
                    .show();
            }
            let _ = app.emit("rotation-status", message);
            let _ = app.emit("refresh", ());
            rebuild_tray(app, st);
        }
        if stop {
            return;
        }
        for _ in 0..60 {
            if cancel.load(Ordering::SeqCst) {
                return;
            }
            std::thread::sleep(Duration::from_secs(1));
        }
    }
}
