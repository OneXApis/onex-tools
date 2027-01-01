//! AI Switch (vỏ Tauri 2): cửa sổ, khay, thông báo, hộp thoại; mọi logic nghiệp vụ nằm trong `aisw-core`.
//! Giao diện web dùng chung với bản Electron; cầu nối là một lệnh `ipc(channel, args)` trả { ok, data } hoặc { ok:false, error, code, params }.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use aisw_core::compat::{compat_state, detect_cswitch_hook};
use aisw_core::diagnostics::{build_report, summarize, AppInfo, CliInfo};
use aisw_core::err::{fail, fail_p, R};
use aisw_core::exec::{resolve_bin, run_cli};
use aisw_core::log::{redact, today, Logger};
use aisw_core::policy::{load_policy, policy_path, Policy};
use aisw_core::remote::{is_allowed_login_url, Remote};
use aisw_core::terminal::open_terminal;
use aisw_core::uisync::UiSync;
use aisw_core::update::{decide, safe_release_url};
use aisw_core::watch::due_reminders;
use aisw_core::{usage_short, Usage, Core, Entry};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tauri::image::Image;
use tauri::menu::{CheckMenuItem, IsMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{TrayIcon, TrayIconBuilder};
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, Wry};
use tauri_plugin_clipboard_manager::ClipboardExt;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_notification::NotificationExt;
use tauri_plugin_opener::OpenerExt;

const VERSION: &str = env!("CARGO_PKG_VERSION");

mod rotation;
struct Settings { update_check: bool, tray: bool, notify: bool, autostart: bool, lang: String }

struct AppState {
    home: PathBuf,
    user_data: PathBuf,
    core: Core,
    ui: UiSync,
    log: Logger,
    policy: Policy,
    policy_problems: usize,
    enabled: Vec<String>,
    settings: Mutex<Settings>,
    remote: Remote,
    pending_import: Mutex<Option<(String, Value)>>,
    cli_cache: Mutex<HashMap<String, (Instant, Value)>>,
    run_cache: Mutex<(Option<Instant>, bool)>,
    tray: Mutex<Option<TrayIcon>>,
    monitor: Mutex<rotation::Monitor>,
    gemini_monitor: Mutex<rotation::Monitor>,
    quitting: Mutex<bool>,
    /// Bảng ở khay: điểm bấm (px vật lý) để đặt vị trí, và lúc đóng gần nhất (bấm lại vào biểu tượng thì đóng, không mở lại ngay).
    panel: Mutex<(f64, f64, Option<Instant>)>,
    /// Bảng đang cập nhật: bấm ra ngoài thì chỉ ẩn, xong mới đóng, để lượt cập nhật không đứt giữa chừng.
    panel_busy: Mutex<bool>,
    td: Value,
}

type St = Arc<AppState>;

fn env_flag(k: &str) -> Option<String> { std::env::var(k).ok().filter(|v| !v.is_empty()) }
fn sa(a: &[Value], i: usize) -> String { a.get(i).and_then(|v| v.as_str()).unwrap_or("").to_string() }

fn user_data_dir(home: &Path) -> PathBuf {
    if env_flag("AI_SWITCH_HOME").is_some() { return home.join(".app-data"); }   // kiểm thử: không đụng cài đặt thật
    // Giữ cùng thư mục với bản Electron (tên gói "ai-switch") để cài đặt cũ vẫn dùng được.
    if cfg!(windows) { return PathBuf::from(env_flag("APPDATA").unwrap_or_default()).join("ai-switch"); }
    if cfg!(target_os = "macos") { return home.join("Library").join("Application Support").join("ai-switch"); }
    home.join(".config").join("ai-switch")
}

fn entry_json(e: &Entry) -> Value {
    json!({"name": e.name, "label": e.label, "note": e.note, "pinned": e.pinned, "dir": e.dir, "lastUsed": e.last_used,
           "health": {"state": e.health.state, "reason": e.health.reason, "days": e.health.days, "expiresAt": e.health.expires_at},
           "check": e.check, "id": e.id, "email": e.email, "plan": e.plan, "active": e.active, "syncedAt": e.synced_at, "hasSide": e.has_side, "limited": e.limited, "usage": e.usage.as_ref().map(|u| u.json()), "useFirst": e.use_first, "inUse": e.in_use})
}
fn account_json(a: &Option<aisw_core::Account>) -> Value {
    a.as_ref().map(|a| json!({"id": a.id, "email": a.email, "plan": a.plan})).unwrap_or(Value::Null)
}

impl AppState {
    fn check_p(&self, p: &str) -> R<()> {
        if self.enabled.iter().any(|x| x == p) { Ok(()) } else { Err(fail("badProvider", "Nhà cung cấp không hợp lệ")) }
    }
    fn lang(&self) -> String { self.settings.lock().unwrap().lang.clone() }
    fn settings_file(&self) -> PathBuf { self.user_data.join("settings.json") }
    fn settings_json(&self) -> Value {
        let s = self.settings.lock().unwrap();
        json!({"updateCheck": s.update_check, "tray": s.tray, "notify": s.notify, "autostart": s.autostart, "lang": s.lang})
    }
    fn save_settings(&self) {
        let _ = std::fs::create_dir_all(&self.user_data);
        if let Err(e) = std::fs::write(self.settings_file(), self.settings_json().to_string()) { self.log.warn("không ghi được cài đặt", Some(&json!({"message": e.to_string()}))); }
    }
}

// ---------- tiện ích hệ thống ----------
fn open_external(app: &AppHandle, st: &St, url: &str) {
    if let Some(f) = env_flag("AI_SWITCH_TEST_OPENED") {   // chỉ để kiểm thử
        use std::io::Write;
        if let Ok(mut fh) = std::fs::OpenOptions::new().create(true).append(true).open(f) { let _ = writeln!(fh, "{url}"); }
        return;
    }
    if let Err(e) = app.opener().open_url(url, None::<&str>) { st.log.warn("không mở được liên kết", Some(&json!({"message": e.to_string()}))); }
}
fn clip(app: &AppHandle, text: &str) -> R<()> { app.clipboard().write_text(text.to_string()).map_err(|e| fail("clipboard", e.to_string())) }

fn claude_running(st: &St) -> bool {
    if cfg!(target_os = "macos") { return false; }   // macOS không đổi tài khoản chính nên không cần cảnh báo
    let mut c = st.run_cache.lock().unwrap();
    if let Some(t) = c.0 { if t.elapsed() < Duration::from_secs(5) { return c.1; } }
    if cfg!(target_os = "linux") {
        let v = std::process::Command::new("pgrep").args(["-x", "claude"]).output().map(|o| o.status.success()).unwrap_or(false);
        *c = (Some(Instant::now()), v);
        return v;
    }
    let mut cmd = std::process::Command::new("tasklist");
    cmd.args(["/FI", "IMAGENAME eq claude.exe", "/FO", "CSV", "/NH"]);
    aisw_core::exec::hide_window(&mut cmd);
    let v = cmd.output().map(|o| String::from_utf8_lossy(&o.stdout).to_lowercase().contains("claude.exe")).unwrap_or(false);
    *c = (Some(Instant::now()), v);
    v
}

fn cli_info(st: &St, id: &str) -> Value {
    if let Some((t, v)) = st.cli_cache.lock().unwrap().get(id) { if t.elapsed() < Duration::from_secs(300) { return v.clone(); } }
    let v = if id == "claude" && env_flag("AI_SWITCH_CLAUDE_BIN").is_some() {
        let c = compat_state("claude", "2.1.0", true);   // kiểm thử: dùng Claude giả
        json!({"state": c.state, "version": c.version, "tested": true})
    } else {
        let bin = st.core.provider(id).map(|p| p.bin).unwrap_or("");
        let r = resolve_bin(id, bin, &st.core.env);
        let ver = r.as_ref().map(|r| run_cli(r, &["--version".into()], &st.core.env, &std::env::temp_dir(), 5000)).filter(|x| x.error.is_none() && !x.timed_out && x.code == Some(0)).map(|x| x.stdout);
        let c = compat_state(id, ver.as_deref().unwrap_or(""), r.is_some());
        json!({"state": c.state, "version": c.version, "tested": id == "claude"})
    };
    st.cli_cache.lock().unwrap().insert(id.into(), (Instant::now(), v.clone()));
    v
}

fn diagnostics(st: &St) -> String {
    let clis: Vec<CliInfo> = st.enabled.iter().map(|id| { let c = cli_info(st, id); CliInfo { id: id.clone(), version: c["version"].as_str().map(String::from), state: c["state"].as_str().unwrap_or("").into() } }).collect();
    let provs: Vec<_> = st.enabled.iter().map(|id| summarize(id, &st.core.list(id).unwrap_or_default(), st.core.current(id).is_some())).collect();
    let app = AppInfo { version: VERSION.into(), packaged: !cfg!(debug_assertions), runtime: format!("Tauri 2 (WebView của hệ điều hành), aisw-core {}", env!("CARGO_PKG_VERSION")), platform: if cfg!(windows) { "win32" } else if cfg!(target_os = "macos") { "darwin" } else { "linux" }.into(), arch: std::env::consts::ARCH.into(), os_version: String::new(), locale: env_flag("LANG").unwrap_or_default() };
    build_report(&app, &clis, &provs, &st.log.tail(80), &st.home.to_string_lossy())
}

fn launch_dir(st: &St, p: &str, name: &str, dir: &str) -> R<PathBuf> {
    let d = if !dir.is_empty() { dir.to_string() } else { st.core.list(p)?.into_iter().find(|x| x.name == name).map(|x| x.dir).unwrap_or_default() };
    if d.is_empty() { return Ok(st.home.clone()); }
    let pb = PathBuf::from(&d);
    if !(pb.is_absolute() && pb.is_dir()) { return Err(fail("badDir", "Thư mục không tồn tại hoặc không phải đường dẫn đầy đủ")); }
    Ok(pb)
}
fn terminal(st: &St, p: &str, argv: &[String], extra: &HashMap<String, String>, cwd: &Path) -> R<()> {
    if env_flag("AI_SWITCH_NO_TERMINAL").is_some() { return Ok(()); }   // chỉ để kiểm thử
    open_terminal(st.core.provider(p)?.label, argv, extra, cwd)
}

fn pick_save(app: &AppHandle, title: &str, default: &Path) -> Option<PathBuf> {
    let mut b = app.dialog().file().set_title(title).add_filter("JSON", &["json"]);
    if let Some(d) = default.parent() { b = b.set_directory(d); }
    if let Some(n) = default.file_name() { b = b.set_file_name(n.to_string_lossy()); }
    b.blocking_save_file().and_then(|f| f.into_path().ok())
}

// ---------- bộ định tuyến lệnh (thay cho các `handle(...)` của main.js) ----------
fn route(app: &AppHandle, st: &St, ch: &str, a: &[Value]) -> R<Value> {
    let c = &st.core;
    let lang = st.lang();
    let vi = lang != "en";
    match ch {
        "signed-update" => {
            if st.policy.disable_update_check { return Err(fail("policyOff","Cập nhật đã bị tắt.")); }
            let exe=aisw_core::signed::prepare(&st.home,&sa(a,0),VERSION)?;
            std::process::Command::new(exe).spawn()?;
            app.exit(0);
            Ok(json!("OK"))
        }
        "rotation" => rotation::route(app,st,a),
        "codex-limits" => {
            st.check_p("codex")?;
            if st.policy.disable_health_check {return Err(fail("policyOff","Disabled"));}
            let name=sa(a,0);
            if env_flag("AI_SWITCH_SHOT").is_none() {
                c.refresh_codex_limits(&name)?;
            }
            Ok(c.read_usage("codex",&name).map(|u|u.json()).unwrap_or(Value::Null))
        }
        "dashboard" => c.workspace_view(&st.enabled),
        "workspace-edit" => {
            let v=a.get(2).cloned().ok_or_else(||fail("workspace","Thiếu dữ liệu"))?;
            if sa(a,0)=="workspaces" && !v.is_null(){st.check_p(v["provider"].as_str().unwrap_or(""))?;}
            c.workspace_edit(&sa(a,0),&sa(a,1),v)?;Ok(Value::Null)
        }
        "workspace-open" => {
            let key=sa(a,0);
            let v=c.workspace_view(&st.enabled)?;
            let p=v["data"]["workspaces"][&key]["provider"].as_str().ok_or_else(||fail("workspace","Workspace?"))?;
            st.check_p(p)?;
            let bin=std::env::current_exe()?.with_file_name(if cfg!(windows){"aisw.exe"}else{"aisw"});
            let cli=if bin.is_file(){bin}else{st.home.join(".local/bin").join(if cfg!(windows){"aisw.exe"}else{"aisw"})};
            if !cli.is_file(){return Err(fail("workspace","Cần aisw trong ~/.local/bin"))}
            terminal(st,p,&[cli.to_string_lossy().into_owned(),"work".into(),key],&HashMap::new(),&st.home)?;
            Ok(Value::Null)
        }
        "providers" => Ok(Value::Array(st.enabled.iter().map(|id| { let p = c.provider(id).unwrap(); json!({"id": id, "label": p.label, "parallel": p.side_env.is_some(), "check": p.check, "managed": p.managed}) }).collect())),
        "overview" => {
            let p = sa(a, 0); st.check_p(&p)?;
            if c.provider(&p)?.managed { c.refresh_all(60); }
            Ok(json!({"current": account_json(&c.current(&p)), "profiles": c.list(&p)?.iter().map(entry_json).collect::<Vec<_>>(), "claudeRunning": p == "claude" && claude_running(st)}))
        }
        "cli-info" => { let p = sa(a, 0); st.check_p(&p)?; Ok(cli_info(st, &p)) }
        "app-info" => Ok(json!({"version": VERSION, "packaged": !cfg!(debug_assertions), "signedUpdates": cfg!(all(windows,target_arch="x86_64")) && option_env!("AISW_UPDATE_ED25519").is_some() && !st.policy.disable_update_check})),
        "diagnostics" => Ok(json!(diagnostics(st))),
        "copy-text" => { clip(app, &redact(&sa(a, 0).chars().take(200000).collect::<String>(), &st.home.to_string_lossy()))?; Ok(json!(true)) }
        "save-text" => {
            let text = redact(&sa(a, 0).chars().take(200000).collect::<String>(), &st.home.to_string_lossy());
            let path = match st.td.get("saveText").and_then(|x| x.as_str()) { Some(p) => Some(PathBuf::from(p)), None => pick_save(app, if vi { "Lưu báo cáo chẩn đoán" } else { "Save diagnostics report" }, &st.home.join("Desktop").join("ai-switch-diagnostics.txt")) };
            let Some(path) = path else { return Ok(json!({"cancelled": true})) };
            std::fs::write(&path, text)?;
            Ok(json!({"cancelled": false, "file": path.to_string_lossy()}))
        }
        "save" => { let p = sa(a, 0); st.check_p(&p)?; Ok(json!({"name": c.save(&p, &sa(a, 1))?})) }
        "dedupe-plan" => { let p = sa(a, 0); st.check_p(&p)?; Ok(Value::Array(c.dup_plan(&p)?.into_iter().map(|(keep, email, remove)| json!({"keep": keep, "email": email, "remove": remove})).collect())) }
        "dedupe" => { let p = sa(a, 0); st.check_p(&p)?; Ok(json!({"removed": c.dedupe(&p)?})) }
        "use" => { let p = sa(a, 0); st.check_p(&p)?; Ok(account_json(&c.use_profile(&p, &sa(a, 1))?)) }
        "sync" => {
            let p = sa(a, 0); st.check_p(&p)?;
            let (action, name) = c.sync(&p)?;
            Ok(match name { Some(n) => json!({"action": action, "name": n}), None => json!({"action": action}) })
        }
        "rename" => { let p = sa(a, 0); st.check_p(&p)?; Ok(json!({"name": c.rename(&p, &sa(a, 1), &sa(a, 2))?})) }
        "remove" => { let p = sa(a, 0); st.check_p(&p)?; c.check_name(&sa(a, 1))?; c.remove(&p, &sa(a, 1))?; Ok(json!({"cancelled": false})) }
        "launch" => {
            let (p, name, parallel, dir) = (sa(a, 0), sa(a, 1), a.get(2).and_then(|v| v.as_bool()).unwrap_or(false), sa(a, 3));
            st.check_p(&p)?; c.check_name(&name)?;
            let prov = c.provider(&p)?.clone();
            let cwd = launch_dir(st, &p, &name, &dir)?;
            let mut env = HashMap::new();
            if parallel || prov.managed {
                let Some(se) = prov.side_env else { return Err(fail_p("noParallel", format!("{} chưa hỗ trợ chạy song song", prov.label), json!({"label": prov.label}))) };
                env.insert(se.to_string(), c.side(&p, &name)?.to_string_lossy().into_owned());
            } else { c.use_profile(&p, &name)?; }
            terminal(st, &p, &[prov.bin.to_string()], &env, &cwd)?;
            Ok(json!({"launched": true}))
        }
        "pick-folder" => {
            if let Some(d) = st.td.get("folder").and_then(|x| x.as_str()) { return Ok(json!({"cancelled": false, "dir": d})); }
            match app.dialog().file().set_title(if vi { "Chọn thư mục làm việc" } else { "Choose a working folder" }).blocking_pick_folder().and_then(|f| f.into_path().ok()) {
                Some(p) => Ok(json!({"cancelled": false, "dir": p.to_string_lossy()})), None => Ok(json!({"cancelled": true})),
            }
        }
        // Số liệu nhẹ cho cập nhật trực tiếp và bảng ở khay: chỉ đọc file trên máy.
        "quick" => {
            let mut provs = vec![];
            for id in &st.enabled {
                let pr = c.provider(id)?;
                provs.push(json!({"id": id, "label": pr.label, "managed": pr.managed, "profiles": c.list(id)?.iter().map(entry_json).collect::<Vec<_>>()}));
            }
            Ok(json!({"live": c.live_status().installed, "noCheck": st.policy.disable_health_check, "providers": provs}))
        }
        "live-status" => { let l = c.live_status(); Ok(json!({"installed": l.installed, "file": l.file})) }
        "live-set" => {
            let l = if a.get(0).and_then(|v| v.as_bool()).unwrap_or(false) { c.live_install(&aisw_core::exec::hook_exe(&c.env))? } else { c.live_uninstall()? };
            st.log.info("theo dõi trực tiếp", Some(&json!({"on": l.installed})));
            Ok(json!({"installed": l.installed, "file": l.file}))
        }
        // Kèm (nhà cung cấp, tên tài khoản): mở thẳng bước đăng nhập lại của tài khoản đó.
        "open-main" => {
            show_window(app);
            if let (Some(p), Some(n)) = (a.get(0).and_then(|v| v.as_str()), a.get(1).and_then(|v| v.as_str())) { let _ = app.emit_to("main", "relogin", json!([p, n])); }
            close_panel(app, st);
            Ok(json!(true))
        }
        "panel-close" => { close_panel(app, st); Ok(json!(true)) }
        "panel-busy" => {
            let on = a.get(0).and_then(|v| v.as_bool()).unwrap_or(false);
            *st.panel_busy.lock().unwrap() = on;
            if let Some(w) = app.get_webview_window("tray").filter(|w| !on && !w.is_visible().unwrap_or(true)) { let _ = w.close(); }
            Ok(json!(true))
        }
        "panel-size" => { if let Some(w) = app.get_webview_window("tray") { place_panel(app, st, &w, a.get(0).and_then(|v| v.as_f64()).unwrap_or(420.0)); } Ok(json!(true)) }
        "limit-set" => {
            let p = sa(a, 0); st.check_p(&p)?; let name = sa(a, 1); c.check_name(&name)?;
            if a.get(2).and_then(|v| v.as_bool()).unwrap_or(false) { c.mark_limited(&p, &name)?; } else { c.limits_clear(&p, Some(&name))?; }
            Ok(json!(true))
        }
        // Hook của Claude Code: lệnh trỏ vào chính file chạy này ("<ai-switch.exe> hook sync|flag", xem run_hook).
        "auto-status" => { let h = c.hook_status(); Ok(json!({"installed": h.installed, "events": h.events, "file": h.file})) }
        "auto-hook" => {
            let h = if a.get(0).and_then(|v| v.as_bool()).unwrap_or(false) {
                let exe = aisw_core::exec::hook_exe(&c.env);
                c.hook_install(&exe)?
            } else { c.hook_uninstall()? };
            Ok(json!({"installed": h.installed, "events": h.events, "file": h.file}))
        }
        "meta-set" => { let p = sa(a, 0); st.check_p(&p)?; c.set_app_meta(&p, &sa(a, 1), a.get(2).filter(|v| v.is_object()).unwrap_or(&json!({}))) }
        "trash-list" => { let p = sa(a, 0); st.check_p(&p)?; Ok(Value::Array(c.trash_list(&p)?.into_iter().map(|t| json!({"id": t.id, "name": t.name, "email": t.email, "at": t.at, "expiresAt": t.expires_at, "ms": t.ms})).collect())) }
        "trash-restore" => { let p = sa(a, 0); st.check_p(&p)?; Ok(json!({"name": c.trash_restore(&p, &sa(a, 1))?})) }
        "policy" => {
            let p = &st.policy;
            Ok(json!({"disableProviders": p.disable_providers, "disableHealthCheck": p.disable_health_check, "lockLanguage": p.lock_language, "disableUpdateCheck": p.disable_update_check, "disableIssueButton": p.disable_issue_button, "disableRemoteLogin": p.disable_remote_login, "problems": st.policy_problems}))
        }
        "settings-get" => Ok(st.settings_json()),
        "settings-set" => {
            if let Some(o) = a.get(0).and_then(|v| v.as_object()) {
                // Khoá khởi động của hệ điều hành trước, lưu sau: không đổi được thì báo lỗi và giữ nguyên cài đặt.
                if let Some(Value::Bool(b)) = o.get("autostart") {
                    if *b != st.settings.lock().unwrap().autostart && env_flag("AI_SWITCH_HOME").is_none() {
                        aisw_core::autostart::set(&st.home, *b, &aisw_core::exec::self_exe())?;
                    }
                }
                let mut s = st.settings.lock().unwrap();
                for (k, v) in o {
                    match (k.as_str(), v) {
                        ("updateCheck", Value::Bool(b)) => s.update_check = *b,
                        ("tray", Value::Bool(b)) => s.tray = *b,
                        ("notify", Value::Bool(b)) => s.notify = *b,
                        ("autostart", Value::Bool(b)) => s.autostart = *b,
                        ("lang", Value::String(l)) if l == "vi" || l == "en" => s.lang = l.clone(),
                        _ => {}
                    }
                }
            }
            st.save_settings();
            sync_tray(app, st);
            let (app2, st2) = (app.clone(), st.clone());
            std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(1)); run_reminders(&app2, &st2); });
            Ok(st.settings_json())
        }
        "update-check" => {
            let (off, cur) = (st.policy.disable_update_check || !st.settings.lock().unwrap().update_check, VERSION);
            if off { return Ok(json!({"state": "off"})); }
            if let Some(f) = env_flag("AI_SWITCH_TEST_RELEASES") {   // chỉ để kiểm thử
                let v: Value = serde_json::from_str(&std::fs::read_to_string(f)?)?;
                return Ok(decide(&v, cur));
            }
            let res = ureq::get(&format!("https://api.github.com/repos/{}/releases?per_page=30", aisw_core::update::REPO)).set("Accept", "application/vnd.github+json").set("User-Agent", "ai-switch-update-check").timeout(Duration::from_secs(8)).call();
            match res {
                Ok(r) => match r.into_json::<Value>() { Ok(v) => Ok(decide(&v, cur)), Err(_) => Ok(json!({"state": "unknown", "reason": "network"})) },
                Err(ureq::Error::Status(..)) => Ok(json!({"state": "unknown", "reason": "http"})),
                Err(_) => Ok(json!({"state": "unknown", "reason": "network"})),
            }
        }
        "open-release" => { open_external(app, st, &safe_release_url(&sa(a, 0))); Ok(json!(true)) }
        "env-check" => {
            let text = std::fs::read_to_string(st.home.join(".claude").join("settings.json")).unwrap_or_default();
            let (conflict, events) = detect_cswitch_hook(&text);
            Ok(json!({"cswitchHook": if conflict { json!({"conflict": true, "events": events}) } else { json!({"conflict": false}) }}))
        }
        "report-issue" => {
            if st.policy.disable_issue_button { return Err(fail("policyOff", "Quản trị viên đã tắt tính năng này.")); }
            clip(app, &redact(&diagnostics(st).chars().take(200000).collect::<String>(), &st.home.to_string_lossy()))?;
            let enc = |s: &str| s.bytes().map(|b| if b.is_ascii_alphanumeric() || b"-_.~".contains(&b) { (b as char).to_string() } else { format!("%{b:02X}") }).collect::<String>();
            let title = enc(&format!("AI Switch {VERSION}: "));
            let body = enc("Mô tả lỗi / What happened:\n\n\n---\nDán báo cáo chẩn đoán ở đây (Ctrl+V / Cmd+V). Hãy đọc lại trước khi gửi.\nPaste the diagnostics report here and review it before submitting.\n");
            open_external(app, st, &format!("https://github.com/OneXApis/onex-tools/issues/new?title={title}&body={body}"));
            Ok(json!(true))
        }
        "login-start" => {
            let p = sa(a, 0); st.check_p(&p)?;
            let prov = c.provider(&p)?.clone();
            let email = a.get(1).and_then(|o| o.get("email")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let legacy = a.get(1).and_then(|o| o.get("legacy")).and_then(|v| v.as_bool()).unwrap_or(false);
            let argv = if legacy && p == "claude" { vec!["claude".to_string()] } else { c.login_command(&p, &email, false)? };
            st.log.info("login-start", Some(&json!({"p": p, "relogin": !email.is_empty(), "legacy": legacy})));
            let Some(se) = prov.side_env else { terminal(st, &p, &argv, &HashMap::new(), &st.home)?; return Ok(json!({"id": null, "manual": true})) };
            let (id, dir) = c.pending_start(&p)?;
            terminal(st, &p, &argv, &HashMap::from([(se.to_string(), dir.to_string_lossy().into_owned())]), &st.home)?;
            if let (Some(email), Some(_)) = (env_flag("AI_SWITCH_FAKE_LOGIN"), env_flag("AI_SWITCH_HOME")) {   // chỉ để kiểm thử giao diện
                let uuid = env_flag("AI_SWITCH_FAKE_UUID").unwrap_or_else(|| "fake-new".into());
                std::thread::spawn(move || {
                    std::thread::sleep(Duration::from_millis(1500));
                    if p == "claude" {
                        let now = aisw_core::now_ms();
                        let _ = std::fs::write(dir.join(".credentials.json"), json!({"claudeAiOauth": {"accessToken": "x", "refreshToken": "r", "expiresAt": now + 3_600_000, "refreshTokenExpiresAt": now + 28 * 86_400_000}}).to_string());
                        let _ = std::fs::write(dir.join(".claude.json"), json!({"oauthAccount": {"accountUuid": uuid, "emailAddress": email, "planDisplayName": "Pro"}}).to_string());
                    }
                });
            }
            Ok(json!({"id": id, "manual": false}))
        }
        "health-check" => {
            if st.policy.disable_health_check { return Err(fail("policyOff", "Quản trị viên đã tắt tính năng này.")); }
            let p = sa(a, 0); st.check_p(&p)?;
            let (state, reason) = c.health_check(&p, &sa(a, 1), None, 60000)?;
            st.log.info("health-check", Some(&json!({"p": p, "state": state, "reason": reason})));
            Ok(json!({"state": state, "reason": reason, "at": aisw_core::now()}))
        }
        "login-status" => { let p = sa(a, 0); st.check_p(&p)?; Ok(c.pending_status(&p, &sa(a, 1))?.map(|(email, plan)| json!({"email": email, "plan": plan})).unwrap_or(Value::Null)) }
        "login-save" => {
            let p = sa(a, 0); st.check_p(&p)?;
            let (name, email) = c.pending_save(&p, &sa(a, 1), &sa(a, 2), a.get(3).and_then(|v| v.as_bool()).unwrap_or(false))?;
            st.log.info("login-save", Some(&json!({"p": p, "relogin": a.get(3).and_then(|v| v.as_bool()).unwrap_or(false)})));
            Ok(json!({"name": name, "email": email}))
        }
        "login-cancel" => { let p = sa(a, 0); st.check_p(&p)?; st.remote.cancel(&sa(a, 1)); c.pending_cancel(&p, &sa(a, 1))?; Ok(json!(true)) }
        "login-remote-start" => {
            if st.policy.disable_remote_login { return Err(fail("policyOff", "Quản trị viên đã tắt tính năng này.")); }
            let p = sa(a, 0); st.check_p(&p)?;
            let email = a.get(1).and_then(|o| o.get("email")).and_then(|v| v.as_str()).unwrap_or("").trim().to_string();
            let (id, url) = st.remote.start(c, &p, &email)?;
            st.log.info("login-remote-start", Some(&json!({"p": p, "relogin": !email.is_empty()})));
            Ok(json!({"id": id, "url": url}))
        }
        "login-remote-code" => { let p = sa(a, 0); st.check_p(&p)?; st.remote.code(&sa(a, 1), &sa(a, 2))?; st.log.info("login-remote-code", Some(&json!({"p": p}))); Ok(json!(true)) }
        "copy-link" => { let u = sa(a, 0); if !is_allowed_login_url(&u) { return Err(fail("noLink", "Liên kết không hợp lệ.")); } clip(app, &u)?; Ok(json!(true)) }
        "ui-export" => {
            let bundle = st.ui.export_bundle();
            let path = match st.td.get("exportTo").and_then(|x| x.as_str()) { Some(p) => Some(PathBuf::from(p)), None => pick_save(app, if vi { "Lưu cấu hình giao diện" } else { "Save appearance settings" }, &st.home.join("Desktop").join("claude-ui.json")) };
            let Some(path) = path else { return Ok(json!({"cancelled": true})) };
            std::fs::write(&path, serde_json::to_string_pretty(&bundle)?)?;
            Ok(json!({"cancelled": false, "file": path.to_string_lossy(), "count": bundle["files"].as_object().map(|o| o.len()).unwrap_or(0)}))
        }
        "ui-import-pick" => {
            let path = match st.td.get("importFrom").and_then(|x| x.as_str()) { Some(p) => Some(PathBuf::from(p)), None => app.dialog().file().set_title(if vi { "Chọn file cấu hình giao diện" } else { "Choose an appearance settings file" }).add_filter("JSON", &["json"]).blocking_pick_file().and_then(|f| f.into_path().ok()) };
            let Some(path) = path else { return Ok(json!({"cancelled": true})) };
            if std::fs::metadata(&path)?.len() > 2 * 1024 * 1024 { return Err(fail("tooBig", "File quá lớn")); }
            let bundle: Value = serde_json::from_str(&std::fs::read_to_string(&path)?)?;
            let (files, theme) = st.ui.plan(&bundle)?;
            let id = { let mut h = std::collections::hash_map::DefaultHasher::new(); std::hash::Hash::hash(&aisw_core::now_ms(), &mut h); format!("{:012x}", std::hash::Hasher::finish(&h) & 0xffff_ffff_ffff) };
            *st.pending_import.lock().unwrap() = Some((id.clone(), bundle));
            Ok(json!({"cancelled": false, "id": id, "files": files, "theme": theme}))
        }
        "ui-import-apply" => {
            let taken = st.pending_import.lock().unwrap().take();
            match taken { Some((id, b)) if id == sa(a, 0) => st.ui.import_bundle(&b, a.get(1).and_then(|v| v.as_bool()).unwrap_or(false)), _ => Err(fail("badSession", "Mã phiên đăng nhập không hợp lệ")) }
        }
        _ => Err(fail("badChannel", format!("Kênh không có: {ch}"))),
    }
}

#[tauri::command(async)]
async fn ipc(app: AppHandle, state: State<'_, St>, channel: String, args: Vec<Value>) -> Result<Value, ()> {
    let st = state.inner().clone();
    let res = tauri::async_runtime::spawn_blocking(move || {
        let r = route(&app, &st, &channel, &args);
        let mutating = matches!(channel.as_str(), "save" | "use" | "sync" | "rename" | "remove" | "dedupe" | "login-save" | "trash-restore" | "meta-set" | "limit-set" | "health-check");
        match r {
            Ok(data) => { if mutating { rebuild_tray(&app, &st); } json!({"ok": true, "data": data}) }
            Err(e) => { st.log.warn(&format!("ipc {channel} lỗi"), Some(&json!({"code": e.code, "message": e.message}))); json!({"ok": false, "error": e.message, "code": e.code, "params": e.params}) }
        }
    }).await.unwrap_or_else(|_| json!({"ok": false, "error": "lỗi nội bộ"}));
    Ok(res)
}

#[tauri::command]
fn test_result(app: AppHandle, text: String) {
    if let Some(shot) = env_flag("AI_SWITCH_SHOT") { let _ = std::fs::write(format!("{shot}.txt"), text); }
    std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(700)); app.exit(0); });
}

// ---------- khay hệ thống ----------
fn show_window(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main") { let _ = w.unminimize(); let _ = w.show(); let _ = w.set_focus(); }
}
// ---- bảng thao tác nhanh ở khay ----
const PANEL_W: f64 = 360.0;
fn close_panel(app: &AppHandle, st: &St) {
    let Some(w) = app.get_webview_window("tray") else { return };
    if *st.panel_busy.lock().unwrap() { st.panel.lock().unwrap().2 = Some(Instant::now()); let _ = w.hide(); } else { let _ = w.close(); }
}
/// Đặt bảng sát điểm bấm, nằm trọn trong vùng làm việc của màn hình đó (thanh tác vụ ở cạnh nào cũng được).
fn place_panel(app: &AppHandle, st: &St, w: &tauri::WebviewWindow, content_h: f64) {
    let (x, y, _) = *st.panel.lock().unwrap();
    let Some(m) = app.monitor_from_point(x, y).ok().flatten().or_else(|| app.primary_monitor().ok().flatten()) else { return };
    let (sf, wa) = (m.scale_factor(), m.work_area());
    let (l, t, r, b) = (wa.position.x as f64, wa.position.y as f64, wa.position.x as f64 + wa.size.width as f64, wa.position.y as f64 + wa.size.height as f64);
    let gap = 8.0 * sf;
    let (pw, ph) = (PANEL_W * sf, (content_h.clamp(140.0, 640.0) * sf).min(b - t - 2.0 * gap));
    let px = (x - pw / 2.0).clamp(l + gap, (r - pw - gap).max(l + gap));
    let py = (if y > (t + b) / 2.0 { y - ph - gap } else { y + gap }).clamp(t + gap, (b - ph - gap).max(t + gap));
    let _ = w.set_size(tauri::PhysicalSize::new(pw as u32, ph as u32));
    let _ = w.set_position(tauri::PhysicalPosition::new(px as i32, py as i32));
}
fn toggle_panel(app: &AppHandle, st: &St, x: f64, y: f64) {
    let old = app.get_webview_window("tray");
    if old.as_ref().map(|w| w.is_visible().unwrap_or(true)).unwrap_or(false) { close_panel(app, st); return; }
    {
        let mut g = st.panel.lock().unwrap();
        if g.2.map(|t| t.elapsed() < Duration::from_millis(400)).unwrap_or(false) { return; }   // lần bấm này vừa làm bảng mất tiêu điểm và đóng
        (g.0, g.1) = (x, y);
    }
    if let Some(w) = old { let _ = w.show(); let _ = w.set_focus(); return; }   // đang ẩn vì còn cập nhật dở
    *st.panel_busy.lock().unwrap() = false;
    let (app, st) = (app.clone(), st.clone());
    std::thread::spawn(move || {   // tạo cửa sổ ngay trong sự kiện có thể treo trên Windows
        let r = WebviewWindowBuilder::new(&app, "tray", WebviewUrl::App("tray.html".into())).title("AI Switch").inner_size(PANEL_W, 420.0).decorations(false).resizable(false).skip_taskbar(true).always_on_top(true).visible(false).build();
        let w = match r { Ok(w) => w, Err(e) => { st.log.warn("không mở được bảng ở khay", Some(&json!({"message": e.to_string()}))); show_window(&app); return; } };
        let (a2, s2) = (app.clone(), st.clone());
        w.on_window_event(move |ev| match ev {
            tauri::WindowEvent::Focused(false) => close_panel(&a2, &s2),
            tauri::WindowEvent::Destroyed => { s2.panel.lock().unwrap().2 = Some(Instant::now()); }
            _ => {}
        });
        place_panel(&app, &st, &w, 420.0);
        let _ = w.show();
        let _ = w.set_focus();
    });
}
/// Dòng chú thích khi rê chuột vào biểu tượng: tài khoản đang dùng và mức đã dùng.
fn tray_tip(st: &St) -> String {
    let mut out = vec!["AI Switch".to_string()];
    for id in &st.enabled {
        for x in st.core.list(id).unwrap_or_default().iter().filter(|x| x.in_use) {
            if let Some(u) = &x.usage { out.push(format!("{}: {}", x.name, usage_text(st, u))); }
        }
    }
    out.join("\n").chars().take(120).collect()   // Windows giới hạn 127 ký tự
}
fn usage_text(st: &St, u: &Usage) -> String {
    if st.lang() != "en" { return usage_short(u); }
    u.windows.iter().map(|w| format!("{} {}%", match w.key.as_str() { "five_hour" => "5h", "seven_day" => "week", k => k }, w.pct)).collect::<Vec<_>>().join(", ")
}
/// Báo một lần cho mỗi khung: chạm 90%, hoặc theo nhịp hiện tại sẽ hết trước giờ reset (tuần: trong 6 giờ tới, 5 giờ: trong 1 giờ tới).
/// Ngoài ra báo khi tài khoản từng hết limit đã qua giờ reset.
fn usage_alerts(app: &AppHandle, st: &St) {
    if env_flag("AI_SWITCH_SHOT").is_some() { return; }
    let vi = st.lang() != "en";
    let back: Vec<String> = st.enabled.iter().flat_map(|id| st.core.limits_expired(id)).collect();
    if !st.settings.lock().unwrap().notify { return; }
    if !back.is_empty() { let _ = app.notification().builder().title(if vi { "Dùng lại được" } else { "Available again" }).body(if vi { format!("{} đã qua giờ reset limit.", back.join(", ")) } else { format!("{}: the limit has reset.", back.join(", ")) }).show(); }
    let nf = st.user_data.join("usage-notified.json");
    let mut seen: HashMap<String, i64> = std::fs::read_to_string(&nf).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let (mut lines, t) = (vec![], aisw_core::now());
    for id in &st.enabled {
        for x in st.core.list(id).unwrap_or_default().iter().filter(|x| x.in_use) {
            for w in x.usage.iter().flat_map(|u| &u.windows).filter(|w| !w.reset && w.pct < 100.0) {
                let soon = w.forecast.as_ref().and_then(|f| f.hit_at).map(|h| h - t).filter(|d| *d <= if w.key == "five_hour" { 3600 } else { 6 * 3600 });
                let kind = if w.pct >= 90.0 { "" } else if soon.is_some() { ":eta" } else { continue };
                let k = format!("{id}:{}:{}{kind}", x.name, w.key);
                if seen.get(&k).map(|r| (r - w.resets_at).abs() < 120).unwrap_or(false) { continue; }
                seen.insert(k, w.resets_at);
                let mut l = format!("{}: {}", x.name, usage_text(st, &Usage { windows: vec![w.clone()], at: w.at, source: String::new() }));
                if let Some(d) = soon { let h = (d + 1800) / 3600; l += &if d < 3600 { if vi { ", chưa tới 1 giờ nữa là hết" } else { ", less than an hour left at this pace" }.to_string() } else if vi { format!(", khoảng {h} giờ nữa là hết") } else { format!(", about {h}h left at this pace") }; }
                lines.push(l);
            }
        }
    }
    if lines.is_empty() { return; }
    let _ = app.notification().builder().title(if vi { "Sắp hết limit" } else { "Limit almost reached" }).body(lines.join("\n")).show();
    seen.retain(|_, r| *r > t);
    let _ = std::fs::create_dir_all(&st.user_data);
    let _ = std::fs::write(&nf, serde_json::to_string(&seen).unwrap_or_default());
}
fn build_menu(app: &AppHandle, st: &St) -> tauri::Result<Menu<Wry>> {
    let vi = st.lang() != "en";
    let (t_open, t_quit, t_none) = if vi { ("Mở AI Switch", "Thoát", "(chưa lưu tài khoản)") } else { ("Open AI Switch", "Quit", "(no saved accounts)") };
    let menu = Menu::new(app)?;
    menu.append(&MenuItem::with_id(app, "open", t_open, true, None::<&str>)?)?;
    // Khay trên Linux không báo sự kiện bấm trái nên mở bảng mức đã dùng từ menu.
    if cfg!(target_os = "linux") { menu.append(&MenuItem::with_id(app, "panel", if vi { "Mức đã dùng" } else { "Usage" }, true, None::<&str>)?)?; }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    for id in &st.enabled {
        let prov = st.core.provider(id).unwrap();
        let list = st.core.list(id).unwrap_or_default();
        let sub = Submenu::new(app, prov.label, true)?;
        if list.is_empty() { sub.append(&MenuItem::with_id(app, format!("none:{id}"), t_none, false, None::<&str>)?)?; }
        for x in &list {
            let relogin = x.health.state == "relogin";
            let label = format!("{}{}{}{}", if x.label.is_empty() { String::new() } else { format!("{} · ", x.label) }, x.name, if x.email.is_empty() { String::new() } else { format!(" ({})", x.email) }, if relogin { " ⚠".to_string() } else { x.usage.as_ref().map(|u| format!(" · {}", usage_text(st, u))).unwrap_or_default() });
            sub.append(&CheckMenuItem::with_id(app, format!("use:{id}:{}", x.name), label, !relogin && !prov.managed, x.active, None::<&str>)?)?;
        }
        menu.append(&sub)?;
    }
    menu.append(&PredefinedMenuItem::separator(app)?)?;
    menu.append(&MenuItem::with_id(app, "quit", t_quit, true, None::<&str>)?)?;
    let _: Option<&dyn IsMenuItem<Wry>> = None;
    Ok(menu)
}
fn rebuild_tray(app: &AppHandle, st: &St) {
    let g = st.tray.lock().unwrap();
    if let Some(t) = g.as_ref() { if let Ok(m) = build_menu(app, st) { let _ = t.set_menu(Some(m)); } let _ = t.set_tooltip(Some(tray_tip(st))); }
}
fn sync_tray(app: &AppHandle, st: &St) {
    let want = st.settings.lock().unwrap().tray && env_flag("AI_SWITCH_SHOT").is_none();
    let mut g = st.tray.lock().unwrap();
    if want && g.is_none() {
        let build = || -> tauri::Result<TrayIcon> {
            let icon = Image::from_bytes(include_bytes!("../icons/icon.png"))?;
            let (app_c, st_c, st_p) = (app.clone(), st.clone(), st.clone());
            TrayIconBuilder::new().icon(icon).tooltip(tray_tip(st)).menu(&build_menu(app, st)?).show_menu_on_left_click(false)
                .on_menu_event(move |ah, ev| {
                    let id = ev.id.as_ref();
                    if id == "open" { show_window(ah); }
                    else if id == "panel" { let (x, y) = ah.cursor_position().map(|p| (p.x, p.y)).unwrap_or((0.0, 0.0)); toggle_panel(ah, &st_c, x, y); }
                    else if id == "quit" { *st_c.quitting.lock().unwrap() = true; ah.exit(0); }
                    else if let Some(rest) = id.strip_prefix("use:") {
                        if let Some((p, name)) = rest.split_once(':') {
                            match st_c.core.use_profile(p, name) { Ok(_) => st_c.log.info("tray: đổi tài khoản", Some(&json!({"p": p}))), Err(e) => st_c.log.warn("tray: lỗi", Some(&json!({"code": e.code}))) }
                            rebuild_tray(&app_c, &st_c);
                            let _ = ah.emit("refresh", ());
                        }
                    }
                })
                .on_tray_icon_event(move |t, ev| { if let tauri::tray::TrayIconEvent::Click { button: tauri::tray::MouseButton::Left, button_state: tauri::tray::MouseButtonState::Up, position, .. } = ev { toggle_panel(t.app_handle(), &st_p, position.x, position.y); } })
                .build(app)
        };
        match build() { Ok(t) => *g = Some(t), Err(e) => st.log.warn("không tạo được khay", Some(&json!({"message": e.to_string()}))) }
    } else if !want && g.is_some() {
        *g = None;
        drop(g);
        if let Some(w) = app.get_webview_window("main") { if !w.is_visible().unwrap_or(true) { let _ = w.show(); } }
    } else if want { drop(g); rebuild_tray(app, st); }
}

// ---------- nhắc trước khi hết hạn đăng nhập ----------
fn run_reminders(app: &AppHandle, st: &St) {
    if !st.settings.lock().unwrap().notify || env_flag("AI_SWITCH_SHOT").is_some() { return; }
    let nf = st.user_data.join("notified.json");
    let mut notified: HashMap<String, String> = std::fs::read_to_string(&nf).ok().and_then(|t| serde_json::from_str(&t).ok()).unwrap_or_default();
    let day = today();
    let all: Vec<(String, Vec<Entry>)> = st.enabled.iter().map(|id| (id.clone(), st.core.list(id).unwrap_or_default())).collect();
    let due = due_reminders(&all, &notified, &day, 3);
    if due.is_empty() { return; }
    let vi = st.lang() != "en";
    let list: Vec<String> = due.iter().take(4).map(|d| format!("{} ({})", d.name, if d.expired { if vi { "hết hạn".to_string() } else { "expired".into() } } else { let n = d.days.unwrap_or(0); if vi { format!("còn {n} ngày") } else { format!("{n} day(s) left") } })).collect();
    let text = format!("{}{}{}", if vi { format!("{} tài khoản cần chú ý: ", due.len()) } else { format!("{} account(s) need attention: ", due.len()) }, list.join(", "), if due.len() > 4 { "…" } else { "" });
    let _ = app.notification().builder().title("AI Switch").body(text).show();
    for d in &due { notified.insert(d.key.clone(), day.clone()); }
    notified.retain(|_, v| *v == day);   // chỉ giữ hôm nay
    let _ = std::fs::create_dir_all(&st.user_data);
    let _ = std::fs::write(&nf, serde_json::to_string(&notified).unwrap_or_default());
    st.log.info("nhắc hết hạn", Some(&json!({"n": due.len()})));
}

// Chạy như hook của Claude Code ("<ứng dụng> hook sync|flag"): không mở cửa sổ, luôn thoát 0 và không in gì.
fn run_hook(core: &Core, mode: &str) -> ! { core.hook_event(mode); std::process::exit(0); }

fn main() {
    // Móc kiểm thử AI_SWITCH_*: bản phát hành xoá chúng ngay khi khởi động (trừ khi AI_SWITCH_ALLOW_TEST_HOOKS=1); phải chạy trước khi lõi đọc môi trường.
    let mut stripped = 0;
    if !cfg!(debug_assertions) && std::env::var("AI_SWITCH_ALLOW_TEST_HOOKS").ok().as_deref() != Some("1") {
        for (k, _) in std::env::vars() { if k.starts_with("AI_SWITCH_") { std::env::remove_var(&k); stripped += 1; } }
    }
    let home = env_flag("AI_SWITCH_HOME").map(PathBuf::from).or_else(|| env_flag("USERPROFILE").or_else(|| env_flag("HOME")).map(PathBuf::from)).unwrap_or_else(|| PathBuf::from("."));
    // Mở từ Finder hay menu ứng dụng: bổ sung PATH để thấy claude, codex, gemini (và node của chúng).
    if !cfg!(windows) { std::env::set_var("PATH", aisw_core::exec::full_path(&std::env::var("PATH").unwrap_or_default(), &home)); }
    let user_data = user_data_dir(&home);
    let core = Core::from_process(home.clone());
    // Status line của Claude Code ("<ứng dụng> statusline --tee|--line"): không mở cửa sổ.
    if std::env::args().nth(1).as_deref() == Some("statusline") { core.statusline(std::env::args().any(|a| a == "--tee"), std::env::args().any(|a| a == "--line")); std::process::exit(0); }
    { let args: Vec<String> = std::env::args().collect(); if args.len() >= 3 && args[1] == "hook" && (args[2] == "sync" || args[2] == "flag") { run_hook(&core, &args[2]); } }
    let log = Logger::new(user_data.join("logs"), &home.to_string_lossy());
    log.info("khởi động", Some(&json!({"version": VERSION, "packaged": !cfg!(debug_assertions), "platform": std::env::consts::OS, "arch": std::env::consts::ARCH, "runtime": "tauri", "testHooksRemoved": stripped})));
    let loaded = load_policy(policy_path(&core.env));
    log.info("chính sách", Some(&json!({"source": loaded.source, "problems": loaded.problems, "disableProviders": loaded.policy.disable_providers})));
    let enabled: Vec<String> = core.providers.iter().map(|p| p.id.to_string()).filter(|id| !loaded.policy.disable_providers.contains(id)).collect();
    let mut settings = Settings { update_check: false, tray: false, notify: true, autostart: false, lang: "vi".into() };
    if let Some(s) = std::fs::read_to_string(user_data.join("settings.json")).ok().and_then(|t| serde_json::from_str::<Map<String, Value>>(&t).ok()) {
        if let Some(b) = s.get("updateCheck").and_then(|v| v.as_bool()) { settings.update_check = b; }
        if let Some(b) = s.get("tray").and_then(|v| v.as_bool()) { settings.tray = b; }
        if let Some(b) = s.get("autostart").and_then(|v| v.as_bool()) { settings.autostart = b; }
        if let Some(b) = s.get("notify").and_then(|v| v.as_bool()) { settings.notify = b; }
        if let Some(l) = s.get("lang").and_then(|v| v.as_str()).filter(|l| *l == "vi" || *l == "en") { settings.lang = l.into(); }
    }
    if env_flag("AI_SWITCH_HOME").is_none() { settings.autostart = aisw_core::autostart::is_on(&home); }   // trạng thái thật của hệ điều hành
    let hidden = std::env::args().any(|a| a == "--hidden") && settings.tray;   // tự mở cùng máy tính: nằm ở khay, không bật cửa sổ
    let td = env_flag("AI_SWITCH_TEST_DIALOGS").and_then(|t| serde_json::from_str::<Value>(&t).ok()).unwrap_or(json!({}));
    let state: St = Arc::new(AppState {
        ui: UiSync::new(&home), home, user_data, core, log, policy: loaded.policy, policy_problems: loaded.problems.len(), enabled, settings: Mutex::new(settings),
        remote: Remote::new(env_flag("AI_SWITCH_REMOTE_FAKE")), pending_import: Mutex::new(None), cli_cache: Mutex::new(HashMap::new()), run_cache: Mutex::new((None, false)),
        gemini_monitor:Mutex::default(), monitor: Mutex::default(), tray: Mutex::new(None), quitting: Mutex::new(false), panel: Mutex::new((0.0, 0.0, None)), panel_busy: Mutex::new(false), td,
    });
    let st_run = state.clone();
    let shot_mode = env_flag("AI_SWITCH_SHOT").is_some();
    let mut b = tauri::Builder::default();
    if !shot_mode { b = b.plugin(tauri_plugin_single_instance::init(|app, _a, _c| show_window(app))); }
    b.plugin(tauri_plugin_dialog::init()).plugin(tauri_plugin_notification::init()).plugin(tauri_plugin_clipboard_manager::init()).plugin(tauri_plugin_opener::init())
        .manage(state.clone())
        .invoke_handler(tauri::generate_handler![ipc, test_result])
        .setup(move |app| {
            let _ = state.core.pending_sweep();
            let w: f64 = env_flag("AI_SWITCH_W").and_then(|v| v.parse().ok()).unwrap_or(1000.0);
            let h: f64 = env_flag("AI_SWITCH_H").and_then(|v| v.parse().ok()).unwrap_or(700.0);
            let mut wb = WebviewWindowBuilder::new(app, "main", WebviewUrl::App(if env_flag("AI_SWITCH_PAGE").as_deref() == Some("tray.html") { "tray.html" } else { "index.html" }.into())).title("AI Switch").inner_size(w, h).min_inner_size(320.0, 400.0).visible(!hidden);
            if let Some(t) = env_flag("AI_SWITCH_THEME") { wb = wb.theme(Some(if t == "light" { tauri::Theme::Light } else { tauri::Theme::Dark })); }
            if let Some(src) = env_flag("AI_SWITCH_EVAL").filter(|_| shot_mode) {   // chế độ kiểm thử: chạy kịch bản trong trang, ghi kết quả rồi thoát
                wb = wb.on_page_load(move |win, payload| {
                    if matches!(payload.event(), tauri::webview::PageLoadEvent::Finished) {
                        let (win, src) = (win.clone(), src.clone());
                        std::thread::spawn(move || {
                            std::thread::sleep(Duration::from_millis(1500));
                            let js = format!("(async () => {{ let out = ''; try {{ const r = await ({src}); out = typeof r === 'string' ? r : ''; }} catch (e) {{ out = JSON.stringify([{{ n: 'lỗi kịch bản', ok: false, x: String((e && e.stack) || e) }}]); }} await window.__TAURI__.core.invoke('test_result', {{ text: out }}); }})()");
                            let _ = win.eval(js);
                        });
                    }
                });
            }
            let win = wb.build()?;
            let (app_h, st_c) = (app.handle().clone(), state.clone());
            win.on_window_event(move |ev| {
                if let tauri::WindowEvent::CloseRequested { api, .. } = ev {
                    let has_tray = st_c.settings.lock().unwrap().tray && st_c.tray.lock().unwrap().is_some();
                    if has_tray && !*st_c.quitting.lock().unwrap() { api.prevent_close(); if let Some(w) = app_h.get_webview_window("main") { let _ = w.hide(); } }
                }
            });
            rotation::restore(app.handle(), &state);
            sync_tray(app.handle(), &state);
            let (ah, st2) = (app.handle().clone(), state.clone());
            std::thread::spawn(move || { std::thread::sleep(Duration::from_secs(5)); loop { run_reminders(&ah, &st2); std::thread::sleep(Duration::from_secs(6 * 3600)); } });
            let (ah3, st3) = (app.handle().clone(), state.clone());
            std::thread::spawn(move || loop { std::thread::sleep(Duration::from_secs(60)); rebuild_tray(&ah3, &st3); usage_alerts(&ah3, &st3); });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("không dựng được ứng dụng")
        .run(move |_app, ev| { if let tauri::RunEvent::Exit = ev { st_run.remote.kill_all(); } });
}
