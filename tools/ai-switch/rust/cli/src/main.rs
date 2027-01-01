//! aisw (bản Rust): dòng lệnh của AI Switch. Cùng lõi (`aisw-core`) và cùng kho profile với ứng dụng giao diện.
//! Không bao giờ in token. Mã thoát: 0 ok, 1 lỗi chung, 2 sai cú pháp, 3 không tìm thấy, 4 cần đăng nhập lại, 5 đang bận.
use aisw_core::compat::{compat_state, detect_cswitch_hook};
use aisw_core::err::Fail;
use aisw_core::exec::{build_command, hide_window, resolve_bin, run_cli, Resolved};
use aisw_core::{usage_short, win_name, Core, Entry, HookStatus};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::io::{IsTerminal, Read};
use std::process::Stdio;

const VERSION: &str = env!("CARGO_PKG_VERSION");
const PROVIDERS: [&str; 3] = ["claude", "codex", "gemini"];
const E_OK: i32 = 0;
const E_ERROR: i32 = 1;
const E_USAGE: i32 = 2;
const E_NOTFOUND: i32 = 3;
const E_RELOGIN: i32 = 4;
const E_BUSY: i32 = 5;

mod auto;
struct Ctx {
    json: bool,
    core: Core,
    home: PathBuf,
}

fn code_exit(c: &str) -> i32 {
    match c {
        "noProfile" | "gone" => E_NOTFOUND,
        "badProvider" | "badName" | "macManaged" => E_USAGE,
        "inUse" | "checkBusy" => E_BUSY,
        _ => E_ERROR,
    }
}

impl Ctx {
    fn out(&self, obj: Value, text: Option<String>) {
        if self.json { println!("{obj}"); } else if let Some(t) = text { println!("{t}"); }
    }
    fn die(&self, code: i32, msg: &str, extra: &str) -> ! {
        if self.json { println!("{}", json!({"ok": false, "error": {"code": extra, "message": msg}})); } else { eprintln!("Lỗi: {msg}"); }
        std::process::exit(code);
    }
    fn usage(&self, msg: &str) -> ! {
        self.die(E_USAGE, &format!("{msg}\nXem: aisw --help"), "usage")
    }
    fn fail(&self, e: Fail) -> ! {
        self.die(code_exit(&e.code), &e.message, &e.code)
    }
    fn ok<T>(&self, r: Result<T, Fail>) -> T {
        match r { Ok(v) => v, Err(e) => self.fail(e) }
    }
}

#[derive(Default)]
struct Opts {
    provider: Option<String>,
    json: bool,
    help: bool,
    version: bool,
    names: bool,
    quiet: bool,
    all: bool,
    dir: Option<String>,
    name: Option<String>,
    email: Option<String>,
    exe: Option<String>,
    days: Option<String>,
    yes: bool,
    clear: bool,
    refresh: bool,
}

fn parse(args: &[String]) -> Result<(Opts, Vec<String>), String> {
    let (mut o, mut pos) = (Opts::default(), vec![]);
    let mut i = 0;
    while i < args.len() {
        let a = &args[i];
        let take = |i: &mut usize, inline: Option<String>| -> Result<String, String> {
            if let Some(v) = inline { return Ok(v); }
            *i += 1;
            args.get(*i).cloned().ok_or_else(|| format!("Option '{a}' argument missing"))
        };
        if let Some(rest) = a.strip_prefix("--") {
            let (k, inline) = match rest.split_once('=') { Some((k, v)) => (k, Some(v.to_string())), None => (rest, None) };
            match k {
                "provider" => o.provider = Some(take(&mut i, inline)?),
                "dir" => o.dir = Some(take(&mut i, inline)?),
                "name" => o.name = Some(take(&mut i, inline)?),
                "email" => o.email = Some(take(&mut i, inline)?),
                "exe" => o.exe = Some(take(&mut i, inline)?),
                "days" => o.days = Some(take(&mut i, inline)?),
                "yes" => o.yes = true,
                "clear" => o.clear = true,
                "refresh" => o.refresh = true,
                "json" => o.json = true,
                "help" => o.help = true,
                "version" => o.version = true,
                "names" => o.names = true,
                "quiet" => o.quiet = true,
                "all" => o.all = true,
                _ => return Err(format!("Unknown option '--{k}'")),
            }
        } else if a.starts_with('-') && a.len() > 1 {
            match a.as_str() {
                "-p" => o.provider = Some(take(&mut i, None)?),
                "-h" => o.help = true,
                "-v" => o.version = true,
                _ => return Err(format!("Unknown option '{a}'")),
            }
        } else { pos.push(a.clone()); }
        i += 1;
    }
    Ok((o, pos))
}

fn view(e: &Entry) -> Value {
    json!({"name": e.name, "label": e.label, "email": e.email, "plan": e.plan, "active": e.active, "state": e.health.state, "reason": e.health.reason,
           "daysLeft": e.health.days, "pinned": e.pinned, "lastUsed": e.last_used, "dir": e.dir, "limited": e.limited.is_some(), "usage": e.usage.as_ref().map(|u| u.json()), "useFirst": e.use_first})
}

fn table(rows: &[&Entry]) -> String {
    if rows.is_empty() { return "(chưa có tài khoản nào được lưu)".into(); }
    let cols = ["", "TÊN", "EMAIL", "GÓI", "TRẠNG THÁI", "HẠN", "ĐÃ DÙNG"];
    let st = |s: &str| match s { "ok" => "ok".to_string(), "check" => "chú ý".to_string(), "relogin" => "CẦN ĐĂNG NHẬP LẠI".to_string(), x => x.to_string() };
    let data: Vec<Vec<String>> = rows.iter().map(|r| vec![
        (if r.active { "*" } else if r.pinned { "+" } else { " " }).to_string(),
        format!("{}{}", r.name, if r.label.is_empty() { String::new() } else { format!(" ({})", r.label) }),
        r.email.clone(), r.plan.clone(), format!("{}{}", st(&r.health.state), if r.limited.is_some() { " [hết limit]" } else if r.use_first { " [nên dùng trước]" } else { "" }), r.health.days.map(|d| format!("{d} ngày")).unwrap_or_default(), r.usage.as_ref().map(usage_short).unwrap_or_default(),
    ]).collect();
    let w: Vec<usize> = (0..cols.len()).map(|i| data.iter().map(|d| d[i].chars().count()).chain([cols[i].chars().count()]).max().unwrap()).collect();
    let line = |d: &[String]| d.iter().enumerate().map(|(i, x)| format!("{x:<w$}", w = w[i])).collect::<Vec<_>>().join("  ").trim_end().to_string();
    let head: Vec<String> = cols.iter().map(|s| s.to_string()).collect();
    let mut out = vec![line(&head)];
    out.extend(data.iter().map(|d| line(d)));
    out.push(String::new());
    out.push("* đang dùng   + đã ghim".into());
    out.join("\n")
}

fn sorted_rows(core: &Core, p: &str) -> Result<Vec<Entry>, Fail> {
    let mut rows = core.list(p)?;
    rows.sort_by(|a, b| b.active.cmp(&a.active).then(b.pinned.cmp(&a.pinned)).then(a.name.to_lowercase().cmp(&b.name.to_lowercase())).then(a.name.cmp(&b.name)));
    Ok(rows)
}

fn resolve(c: &Ctx, p: &str) -> Resolved {
    let pr = c.ok(c.core.provider(p));
    match resolve_bin(p, pr.bin, &c.core.env) {
        Some(r) => r,
        None => c.die(E_NOTFOUND, &format!("Không tìm thấy lệnh '{}' trong PATH. Hãy cài {} trước.", pr.bin, pr.label), "noCli"),
    }
}

fn spawn_cli(c: &Ctx, p: &str, args: &[String], env: &HashMap<String, String>, cwd: &Path, quiet_stdout: bool) -> i32 {
    let r = resolve(c, p);
    let mut cmd = match build_command(&r, args) {
        Ok(x) => x,
        Err(_) => c.die(E_USAGE, "CLI này là .cmd nên chỉ nhận đối số đơn giản (chữ, số, _ . - : = + / \\ @). Hãy dùng bản cài native của CLI để truyền đối số tuỳ ý.", "unsafeArg"),
    };
    cmd.env_clear().envs(env).current_dir(cwd).stdin(Stdio::inherit()).stderr(Stdio::inherit());
    cmd.stdout(if quiet_stdout { Stdio::null() } else { Stdio::inherit() });
    match cmd.status() { Ok(s) => s.code().unwrap_or(128), Err(_) => E_ERROR }
}

fn cmd_list(c: &Ctx, p: &str, o: &Opts) {
    c.core.refresh_all(60);
    let rows = c.ok(sorted_rows(&c.core, p));
    if o.names { println!("{}", rows.iter().map(|r| r.name.clone()).collect::<Vec<_>>().join("\n")); return; }
    let cur = c.core.current(p).map(|a| json!({"id": a.id, "email": a.email, "plan": a.plan})).unwrap_or(Value::Null);
    let refs: Vec<&Entry> = rows.iter().collect();
    c.out(json!({"ok": true, "provider": p, "current": cur, "accounts": rows.iter().map(view).collect::<Vec<_>>()}), Some(table(&refs)));
}

fn cmd_current(c: &Ctx, p: &str) {
    let pr = c.ok(c.core.provider(p));
    match c.core.current(p) {
        None => c.out(json!({"ok": true, "provider": p, "current": null}), Some(format!("Chưa đăng nhập {} trên máy này.", pr.label))),
        Some(a) => {
            let ap = c.core.active_profile(p);
            c.out(json!({"ok": true, "provider": p, "current": {"email": a.email, "plan": a.plan, "profile": ap}}),
                Some(format!("{}{}{}", a.email, if a.plan.is_empty() { String::new() } else { format!(" ({})", a.plan) }, match &ap { Some(n) => format!(" = profile {n}"), None => " (chưa lưu thành profile)".into() })));
        }
    }
}

fn cmd_run(c: &Ctx, p: &str, name: &str, rest: &[String], o: &Opts) -> ! {
    let pr = c.ok(c.core.provider(p)).clone();
    if pr.side_env.is_none() { c.fail(aisw_core::err::fail("noParallel", format!("{} chưa hỗ trợ chạy song song", pr.label))); }
    let dir_meta = c.ok(c.core.list(p)).into_iter().find(|x| x.name == name).map(|x| x.dir).filter(|d| !d.is_empty());
    let cwd = o.dir.clone().or(dir_meta).map(PathBuf::from).unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| c.home.clone()));
    if !cwd.is_dir() { c.die(E_USAGE, &format!("Thư mục không tồn tại: {}", cwd.display()), "badDir"); }
    let side = c.ok(c.core.side(p, name));   // thư mục cấu hình riêng: không đụng tài khoản chính
    let mut env = c.core.env.clone();
    env.insert(pr.side_env.unwrap().into(), side.to_string_lossy().into_owned());
    let code = spawn_cli(c, p, rest, &env, &cwd, false);
    c.core.sync_from_side(p, name);   // token xoay được chép ngược
    std::process::exit(code);
}

fn cmd_login(c: &Ctx, p: &str, o: &Opts) {
    let pr = c.ok(c.core.provider(p)).clone();
    let Some(side_env) = pr.side_env else { c.die(E_USAGE, &format!("{} chưa hỗ trợ đăng nhập riêng trong aisw. Hãy đăng nhập bằng CLI rồi chạy: aisw sync -p {p}", pr.label), "noOwnLogin") };
    let (id, dir) = c.ok(c.core.pending_start(p));
    let result = (|| -> Result<(String, String), (i32, String, String)> {
        let argv = c.core.login_command(p, o.email.as_deref().unwrap_or(""), false).map_err(|e| (code_exit(&e.code), e.message, e.code))?;
        let mut env: HashMap<String, String> = c.core.env.iter().filter(|(k, _)| !(k.starts_with("ANTHROPIC_") || k.starts_with("CLAUDE_CODE_OAUTH"))).map(|(k, v)| (k.clone(), v.clone())).collect();
        env.insert(side_env.into(), dir.to_string_lossy().into_owned());
        if !c.json { eprintln!("Đăng nhập {}: làm theo hướng dẫn trong terminal (tài khoản này được lưu riêng, không đổi tài khoản chính).", pr.label); }
        let code = spawn_cli(c, p, &argv[1..], &env, &std::env::current_dir().unwrap_or_else(|_| c.home.clone()), c.json);
        let st = c.core.pending_status(p, &id).map_err(|e| (code_exit(&e.code), e.message, e.code))?;
        let Some((email, _)) = st else {
            return Err((E_ERROR, if code == 0 { "Chưa thấy đăng nhập mới.".into() } else { format!("Đăng nhập chưa hoàn tất (CLI thoát với mã {code}).") }, "noNewLogin".into()));
        };
        let name = match &o.name { Some(n) => n.clone(), None => c.core.name_for(p, &email).map_err(|e| (code_exit(&e.code), e.message, e.code))? };
        c.core.pending_save(p, &id, &name, false).map_err(|e| (code_exit(&e.code), e.message, e.code))
    })();
    let _ = c.core.pending_cancel(p, &id);   // đã lưu thì không xoá thư mục của profile (chế độ thư mục riêng)
    match result {
        Ok((name, email)) => c.out(json!({"ok": true, "provider": p, "profile": name, "email": email}), Some(format!("Đã lưu '{name}' ({email})."))),
        Err((code, msg, ex)) => c.die(code, &msg, &ex),
    }
}

fn cmd_health(c: &Ctx, p: &str, name: Option<&str>, o: &Opts) -> ! {
    if p != "claude" { c.die(E_USAGE, "Kiểm tra thật hiện chỉ hỗ trợ Claude Code.", "noCheck"); }
    let targets: Vec<String> = if o.all {
        c.ok(c.core.list(p)).into_iter().filter(|x| !(x.health.state == "relogin" && x.health.reason != "rejected")).map(|x| x.name).collect()
    } else { name.map(String::from).or_else(|| c.core.active_profile(p)).into_iter().collect() };
    if targets.is_empty() { c.usage("Cần tên tài khoản hoặc --all (hiện không có tài khoản nào đang dùng)."); }
    let (mut results, mut worst) = (vec![], E_OK);
    for n in &targets {
        let (state, reason) = c.ok(c.core.health_check(p, n, None, 60000));
        results.push(json!({"name": n, "state": state, "reason": reason}));
        if state == "relogin" { worst = E_RELOGIN; } else if state != "ok" && state != "limited" && worst == E_OK { worst = E_ERROR; }
        if !c.json {
            let t = match state.as_str() { "ok" => "dùng được".to_string(), "limited" => "dùng được nhưng đang hết hạn mức".into(), "relogin" => "CẦN ĐĂNG NHẬP LẠI".into(), "unknown" => format!("chưa xác định ({reason})"), x => x.into() };
            println!("{n}: {t}");
        }
    }
    if c.json { println!("{}", json!({"ok": worst == E_OK, "provider": p, "results": results})); }
    std::process::exit(worst);
}

// ---- failover: chạy Claude Code có giám sát ----
fn kill_tree(child: &mut std::process::Child) {
    if cfg!(windows) {
        let mut k = std::process::Command::new("taskkill");
        k.args(["/PID", &child.id().to_string(), "/T", "/F"]).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null());
        hide_window(&mut k);
        let _ = k.status();
    } else {
        let _ = child.kill();
    }
}

fn cmd_claude(c: &Ctx, name: Option<&str>, rest: &[String]) -> ! {
    let managed = c.ok(c.core.provider("claude")).managed;
    let Some(mut cur) = name.map(String::from).or_else(|| c.core.active_profile("claude")) else {
        c.die(E_USAGE, "Chưa biết dùng tài khoản nào: gõ \"aisw claude <tên>\" (xem: aisw list).", "usage");
    };
    let mut tried: Vec<String> = vec![];
    let mut args: Vec<String> = rest.to_vec();
    let wait_ms: u64 = match std::env::var("AISW_FAILOVER_WAIT_MS") {
        Ok(v) => { let t = v.trim(); if t.is_empty() { 0 } else { t.parse::<f64>().ok().filter(|n| *n >= 0.0).map(|n| n as u64).unwrap_or(3000) } }
        Err(_) => 3000,
    };
    let mut first = true;
    loop {
        let flag = std::env::temp_dir().join(format!("aisw-limit-{}.flag", std::process::id()));
        let _ = std::fs::remove_file(&flag);
        let mut env = c.core.env.clone();
        if !(first && name.is_none() && !managed) {
            if managed { env.insert("CLAUDE_CONFIG_DIR".into(), c.ok(c.core.side("claude", &cur)).to_string_lossy().into_owned()); }
            else { c.ok(c.core.use_profile("claude", &cur)); }
        }
        first = false;
        env.insert("AISW_FLAG".into(), flag.to_string_lossy().into_owned());
        let r = resolve(c, "claude");
        let mut cmd = match build_command(&r, &args) {
            Ok(x) => x,
            Err(_) => c.die(E_USAGE, "CLI này là .cmd nên chỉ nhận đối số đơn giản (chữ, số, _ . - : = + / \\ @). Hãy dùng bản cài native của CLI để truyền đối số tuỳ ý.", "unsafeArg"),
        };
        cmd.env_clear().envs(&env).current_dir(std::env::current_dir().unwrap_or_else(|_| c.home.clone())).stdin(Stdio::inherit()).stdout(Stdio::inherit()).stderr(Stdio::inherit());
        let mut child = match cmd.spawn() { Ok(ch) => ch, Err(_) => std::process::exit(E_ERROR) };
        let mut kill_at: Option<std::time::Instant> = None;
        let mut killed = false;
        let mut last_poll = std::time::Instant::now();
        let code = loop {
            match child.try_wait() {
                Ok(Some(s)) => break s.code().unwrap_or(128),
                Ok(None) => {}
                Err(_) => break E_ERROR,
            }
            if kill_at.is_none() && last_poll.elapsed() >= std::time::Duration::from_millis(250) {
                last_poll = std::time::Instant::now();
                if flag.exists() { kill_at = Some(std::time::Instant::now() + std::time::Duration::from_millis(wait_ms)); }
            }
            if let (Some(at), false) = (kill_at, killed) {
                if std::time::Instant::now() >= at { killed = true; kill_tree(&mut child); }
            }
            std::thread::sleep(std::time::Duration::from_millis(25));
        };
        if !managed { let _ = c.core.sync("claude"); } else { c.core.sync_from_side("claude", &cur); }
        if !flag.exists() { std::process::exit(code); }
        let _ = std::fs::remove_file(&flag);
        tried.push(cur.clone());
        c.ok(c.core.mark_limited("claude", &cur));
        let Some(next) = c.ok(c.core.next_account("claude", &tried)) else {
            let rows = c.core.limits_list("claude").iter().map(|r| format!("{} (hết limit {} phút trước)", r.name, r.minutes)).collect::<Vec<_>>().join(", ");
            eprintln!("\nTất cả tài khoản đã lưu đều đang hết limit: {rows}. Đợi limit reset rồi chạy lại (chờ tối đa {} phút trước khi tự thử lại; đổi bằng AISW_COOLDOWN_MIN).", c.core.cooldown_min());
            std::process::exit(E_BUSY);
        };
        eprintln!("\nHết limit ở '{cur}'. Chuyển sang '{next}'{}...", if managed { "" } else { " và nối lại cuộc trò chuyện" });
        cur = next;
        if !args.iter().any(|a| matches!(a.as_str(), "--continue" | "-c" | "--resume" | "-r")) { args.insert(0, "--continue".into()); }
    }
}

fn when(t: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_opt(t, 0).single().map(|d| d.format("%H:%M %d/%m").to_string()).unwrap_or_default()
}

/// Dự báo chỉ làm tròn tới giờ vì là ước lượng.
fn around(t: i64) -> String {
    use chrono::TimeZone;
    chrono::Local.timestamp_opt((t + 1800).div_euclid(3600) * 3600, 0).single().map(|d| d.format("khoảng %-H giờ %d/%m").to_string()).unwrap_or_default()
}

fn cmd_usage(c: &Ctx, p: &str, name: Option<&str>, o: &Opts) {
    if c.ok(c.core.provider(p)).managed { c.core.refresh_all(60); }
    let hit = |x: &Entry| name.map(|n| n == x.name).unwrap_or(true);
    if let Some(n) = name { if !c.ok(c.core.list(p)).iter().any(hit) { c.die(E_NOTFOUND, &format!("Không có profile '{n}'"), "noProfile"); } }
    let mut errors = serde_json::Map::new();
    if o.refresh && p == "codex" {
        for x in c.ok(c.core.list(p)).iter().filter(|x|hit(x)) {
            if let Err(e)=c.core.refresh_codex_limits(&x.name){
                if !c.json { eprintln!("{}: {}",x.name,e.code); }
                errors.insert(x.name.clone(),json!(e.code));
            }
        }
    } else if o.refresh {
        if p != "claude" { c.die(E_USAGE, "Chỉ Claude Code cần --refresh; Codex tự ghi mức đã dùng khi chạy.", "noCheck"); }
        for x in c.ok(c.core.list(p)).iter().filter(|x| hit(x) && !(x.health.state == "relogin" && x.health.reason != "rejected")) {
            if let Err(e) = c.core.health_check(p, &x.name, None, 60000) { if !c.json { eprintln!("{}: {}", x.name, e.message); } }
        }
    }
    let rows: Vec<Entry> = c.ok(c.core.list(p)).into_iter().filter(hit).collect();
    let txt = rows.iter().map(|r| format!("{} {}{}{}\n{}", if r.active { "*" } else { " " }, r.name, if r.limited.is_some() { " [hết limit]" } else { "" }, if r.use_first { " [nên dùng trước]" } else { "" }, match &r.usage {
        Some(u) => u.windows.iter().map(|w| if w.reset { format!("    {}: 0% (đã reset lúc {}, chưa có số mới)", win_name(&w.key), when(w.resets_at)) } else { format!("    {}: {}% (reset {}, số liệu lúc {}){}", win_name(&w.key), w.pct, when(w.resets_at), when(w.at), match &w.forecast { None => String::new(), Some(f) => match f.hit_at { Some(t) => format!(", nhịp này thì hết {}", around(t)), None => ", đủ dùng tới lúc reset".into() } }) }).collect::<Vec<_>>().join("\n"),
        None => "    chưa có số liệu".into(),
    })).collect::<Vec<_>>().join("\n");
    c.out(json!({"ok": errors.is_empty(), "refreshErrors": errors, "provider": p, "accounts": rows.iter().map(|r| json!({"name": r.name, "email": r.email, "active": r.active, "limited": r.limited.is_some(), "useFirst": r.use_first, "usage": r.usage.as_ref().map(|u| u.json())})).collect::<Vec<_>>()}),
        Some(if rows.is_empty() { "(chưa có tài khoản nào được lưu)".into() } else { txt }));
    if !errors.is_empty(){std::process::exit(E_ERROR);}
}

fn cmd_live(c: &Ctx, sub: &str, o: &Opts) {
    let (st, txt) = match sub {
        "install" => {
            let exe = o.exe.clone().unwrap_or_else(|| std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default());
            let st = c.ok(c.core.live_install(&exe));
            let t = format!("Đã bật theo dõi trực tiếp trong {}. Status line đang có vẫn chạy như cũ; bản trước lưu ở settings.json.aisw.bak.", st.file);
            (st, t)
        }
        "uninstall" => (c.ok(c.core.live_uninstall()), "Đã tắt theo dõi trực tiếp, status line trở lại như trước.".to_string()),
        "status" => { let st = c.core.live_status(); let t = if st.installed { "Theo dõi trực tiếp: đang bật" } else { "Theo dõi trực tiếp: đang tắt. Bật bằng: aisw live install" }.to_string(); (st, t) }
        _ => c.usage("live cần: install | uninstall | status"),
    };
    c.out(json!({"ok": true, "live": {"installed": st.installed, "file": st.file}}), Some(txt));
}

fn cmd_limits(c: &Ctx, p: &str, o: &Opts, name: Option<&str>) {
    if o.clear { c.ok(c.core.limits_clear(p, name)); }
    let rows = c.core.limits_list(p);
    let txt = if rows.is_empty() { "(không có tài khoản nào đang trong thời gian chờ)".to_string() } else { rows.iter().map(|r| format!("{}: hết limit {} phút trước, {}", r.name, r.minutes, match r.until { Some(u) => format!("reset lúc {}", when(u)), None => format!("còn chờ {} phút", r.left_minutes) })).collect::<Vec<_>>().join("\n") };
    c.out(json!({"ok": true, "provider": p, "cooldownMin": c.core.cooldown_min(), "limited": rows.iter().map(|r| json!({"name": r.name, "at": r.at, "minutes": r.minutes, "leftMinutes": r.left_minutes, "until": r.until})).collect::<Vec<_>>()}), Some(txt));
}

fn cmd_prune(c: &Ctx, p: &str, o: &Opts) {
    let days: i64 = match &o.days { Some(d) => d.trim().parse().unwrap_or(0), None => 30 };
    if days <= 0 { c.usage("--days phải là số dương."); }
    let rows = c.ok(c.core.stale_profiles(p, days));
    let stale: Vec<Value> = rows.iter().map(|r| json!({"name": r.name, "email": r.email, "days": r.days})).collect();
    if rows.is_empty() { c.out(json!({"ok": true, "provider": p, "stale": [], "removed": []}), Some(format!("Không có profile nào quá {days} ngày chưa đồng bộ."))); return; }
    let mut removed: Vec<String> = vec![];
    for r in &rows {
        let mut yes = o.yes;
        if !yes && !c.json && std::io::stdin().is_terminal() {
            eprint!("Xoá '{}' ({}, {} ngày chưa đồng bộ)? [y/N] ", r.name, r.email, r.days);
            let mut a = String::new();
            let _ = std::io::stdin().read_line(&mut a);
            yes = a.trim_start().to_lowercase().starts_with('y');
        }
        if yes { c.ok(c.core.remove(p, &r.name)); removed.push(r.name.clone()); }
    }
    c.out(json!({"ok": true, "provider": p, "stale": stale, "removed": removed}), Some(format!("{} profile quá {days} ngày; đã xoá {} (vào thùng rác 30 phút, khôi phục: aisw restore).", rows.len(), removed.len())));
}

fn hook_json(st: &HookStatus) -> Value {
    json!({"installed": st.installed, "events": st.events, "file": st.file})
}

fn cmd_hook(c: &Ctx, sub: &str, o: &Opts) {
    match sub {
        "sync" => { let _ = c.core.sync("claude"); std::process::exit(0); }
        "flag" => {
            // Có giám sát (aisw claude đặt AISW_FLAG): ghi cờ để nó tự chuyển. Không có giám sát: ghi nhớ tài khoản đang dùng là hết limit.
            let mut input = String::new();
            let _ = std::io::stdin().read_to_string(&mut input);
            if let Ok(j) = serde_json::from_str::<Value>(input.trim_start_matches('\u{feff}')) {
                if j.get("error").and_then(|e| e.as_str()) == Some("rate_limit") {
                    match std::env::var("AISW_FLAG").ok().filter(|f| !f.is_empty()) {
                        Some(f) => { let _ = std::fs::write(f, format!("rate_limit {}\n", aisw_core::now())); }
                        None => { if let Some(act) = c.core.active_profile("claude") { let _ = c.core.mark_limited("claude", &act); } }
                    }
                }
            }
            std::process::exit(0);
        }
        "install" => {
            let exe = o.exe.clone().unwrap_or_else(|| std::env::current_exe().map(|p| p.to_string_lossy().into_owned()).unwrap_or_default());
            let st = c.ok(c.core.hook_install(&exe));
            c.out(json!({"ok": true, "hook": hook_json(&st)}), Some(format!("Đã gắn hook vào {} ({}). Bản cũ lưu ở settings.json.aisw.bak.", st.file, st.events.join(", "))));
        }
        "uninstall" => { let st = c.ok(c.core.hook_uninstall()); c.out(json!({"ok": true, "hook": hook_json(&st)}), Some("Đã gỡ hook của aisw (hook khác giữ nguyên).".into())); }
        "status" => {
            let st = c.core.hook_status();
            c.out(json!({"ok": true, "hook": hook_json(&st)}), Some(if st.installed { format!("Hook đã gắn: {}", st.events.join(", ")) } else { "Chưa gắn hook. Chạy: aisw hook install".into() }));
        }
        _ => c.usage("hook cần: install | uninstall | status"),
    }
}

fn version_of(r: &Resolved) -> Option<String> {
    let env: HashMap<String, String> = std::env::vars().collect();
    let res = run_cli(r, &["--version".into()], &env, &std::env::temp_dir(), 8000);
    if res.error.is_some() || res.timed_out || res.code != Some(0) { return None; }
    res.stdout.trim().lines().next().map(|l| l.trim().to_string()).filter(|l| !l.is_empty())
}

fn cmd_doctor(c: &Ctx) {
    let mut items = vec![];
    for p in PROVIDERS {
        let r = resolve_bin(p, c.ok(c.core.provider(p)).bin, &c.core.env);
        let version = r.as_ref().and_then(version_of);
        let cs = compat_state(p, version.as_deref().unwrap_or(""), r.is_some());
        let n = c.core.list(p).map(|l| l.len()).unwrap_or(0);
        items.push(json!({"provider": p, "installed": r.is_some(), "version": version, "compat": cs.state, "accounts": n}));
    }
    let (conflict, events) = std::fs::read_to_string(c.home.join(".claude").join("settings.json")).map(|t| detect_cswitch_hook(&t)).unwrap_or((false, vec![]));
    let mut notes: Vec<String> = vec![];
    if conflict { notes.push(format!("Có hook cswitch trong settings.json ({}): cswitch và aisw cùng ghi kho profile, hãy dùng một trong hai.", events.join(", "))); }
    if cfg!(target_os = "macos") { notes.push("macOS (thử nghiệm): mỗi tài khoản Claude là một thư mục cấu hình riêng, CLI tự lưu token trong Keychain; \"aisw use/save/sync\" không dùng cho Claude, hãy dùng \"aisw login\" và \"aisw run\". Chưa kiểm chứng trên máy Mac thật.".into()); }
    let plat = if cfg!(windows) { "win32" } else if cfg!(target_os = "macos") { "darwin" } else { "linux" };
    let mut lines = vec![format!("aisw {VERSION} | rust | {plat}")];
    for i in &items {
        let inst = if i["installed"] == true { format!("đã cài {} [{}]", i["version"].as_str().unwrap_or("(không đọc được phiên bản)"), i["compat"].as_str().unwrap_or("")) } else { "CHƯA CÀI".into() };
        lines.push(format!("{:<7} {}; {} tài khoản đã lưu", i["provider"].as_str().unwrap_or(""), inst, i["accounts"]));
    }
    lines.extend(notes.iter().map(|n| format!("! {n}")));
    c.out(json!({"ok": true, "platform": plat, "runtime": "rust", "home": c.home.to_string_lossy(), "providers": items, "cswitchHook": {"conflict": conflict, "events": events}, "notes": notes}), Some(lines.join("\n")));
}

fn main() {
    let argv: Vec<String> = std::env::args().skip(1).collect();
    let is_sl = argv.first().map(|a| a == "statusline").unwrap_or(false);
    let sep = argv.iter().position(|a| a == "--");
    let (own, rest): (Vec<String>, Vec<String>) = match sep { Some(i) => (argv[..i].to_vec(), argv[i + 1..].to_vec()), None => (argv.clone(), vec![]) };
    let home = std::env::var("AI_SWITCH_HOME").ok().filter(|s| !s.is_empty()).map(PathBuf::from).or_else(|| std::env::var("USERPROFILE").or_else(|_| std::env::var("HOME")).ok().map(PathBuf::from)).unwrap_or_else(|| PathBuf::from("."));
    let mut c = Ctx { json: own.iter().any(|a| a == "--json"), core: Core::from_process(home.clone()), home };
    if is_sl { c.core.statusline(argv.iter().any(|a| a == "--tee"), argv.iter().any(|a| a == "--line")); return; }
    let (o, pos) = match parse(&own) { Ok(x) => x, Err(e) => c.usage(&e) };
    c.json = o.json;
    if o.version { println!("{VERSION}"); return; }
    if o.help || pos.is_empty() || pos[0] == "help" { println!("{}", include_str!("text/help.txt").trim_end().replace("{VERSION}", VERSION)); return; }
    let p = o.provider.clone().unwrap_or_else(|| "claude".into());
    if !PROVIDERS.contains(&p.as_str()) { c.usage(&format!("Nhà cung cấp phải là một trong: {}.", PROVIDERS.join(", "))); }
    let cmd = pos[0].as_str();
    let args = &pos[1..];
    let need = |n: usize, what: &str| { if args.len() < n { c.usage(&format!("Thiếu {what}.")); } };
    match cmd {
        "signed-update" => {
            need(1,"install | rollback");
            let exe=c.ok(aisw_core::signed::prepare(&c.home,&args[0],VERSION));
            if std::process::Command::new(exe).spawn().is_err(){c.die(E_ERROR,"Không mở được bộ cài","installer");}
            c.out(json!({"ok":true}),Some("OK".into()));
        }
        "auto-preview" => {let pool=c.ok(aisw_core::Rotation::new(&c.core,&p,args));let next=c.ok(pool.preview(&c.core)); c.out(json!({"active":pool.active(),"next":next}),Some(next));}
        "desktop-status" => {let v=json!(c.core.desktop_status());c.out(v.clone(),Some(v.to_string()));}
        "auto" => auto::start(&c,&p,args,&rest),
        "dashboard" => {
            let v=c.ok(c.core.workspace_view(&PROVIDERS.map(String::from)));
            c.out(v.clone(),Some(v.to_string()));
        }
        "edit" => {
            need(3,"workspaces|costs|team <id> <file.json hoặc null>");
            let v=if args[2]=="null" {Value::Null} else {
                std::fs::read_to_string(&args[2]).ok().and_then(|s|serde_json::from_str(s.trim_start_matches('\u{feff}')).ok()).unwrap_or_else(||c.usage("JSON không hợp lệ"))
            };
            c.ok(c.core.workspace_edit(&args[0],&args[1],v)); c.out(json!({"ok":true}),Some("OK".into()));
        }
        "work" => {
            need(1,"workspace");
            let (w,argv,env)=c.ok(c.core.workspace_launch(&args[0]));
            let exit=spawn_cli(&c,&w.provider,&argv,&env,Path::new(&w.dir),false);
            if w.endpoint.is_empty(){c.core.sync_from_side(&w.provider,&w.profile);}
            std::process::exit(exit);
        }
        "list" | "ls" => cmd_list(&c, &p, &o),
        "current" => cmd_current(&c, &p),
        "use" => {
            need(1, "tên tài khoản");
            let cur = c.ok(c.core.use_profile(&p, &args[0]));
            let email = cur.as_ref().map(|a| a.email.clone()).filter(|e| !e.is_empty());
            c.out(json!({"ok": true, "provider": p, "profile": args[0], "current": cur.map(|a| json!({"email": a.email}))}),
                Some(format!("Đã chuyển sang '{}'{}. Tài khoản chính của máy đã đổi; các phiên CLI đang mở nên khởi động lại.", args[0], email.map(|e| format!(" ({e})")).unwrap_or_default())));
        }
        "run" => { need(1, "tên tài khoản"); let mut r: Vec<String> = args[1..].to_vec(); r.extend(rest.clone()); cmd_run(&c, &p, &args[0], &r, &o) }
        "save" => { need(1, "tên"); c.ok(c.core.save(&p, &args[0])); c.out(json!({"ok": true, "provider": p, "profile": args[0]}), Some(format!("Đã lưu thành '{}'.", args[0]))); }
        "sync" => match c.core.sync(&p) {
            Ok((action, name)) => c.out(json!({"ok": true, "provider": p, "action": action, "profile": name}),
                if o.quiet { None } else if action == "skipped" { Some("Chưa đăng nhập, không có gì để lưu.".into()) } else { Some(format!("Đã {} profile '{}'.", if action == "created" { "tạo" } else { "cập nhật" }, name.clone().unwrap_or_default())) }),
            Err(e) => { if !o.quiet { c.fail(e); } }
        },
        "claude" => cmd_claude(&c, args.first().map(|s| s.as_str()), &rest),
        "limits" => cmd_limits(&c, &p, &o, args.first().map(|s| s.as_str())),
        "usage" => cmd_usage(&c, &p, args.first().map(|s| s.as_str()), &o),
        "live" => { need(1, "install | uninstall | status"); cmd_live(&c, &args[0], &o) }
        "hook" => { need(1, "install | uninstall | status"); cmd_hook(&c, &args[0], &o) }
        "prune" => cmd_prune(&c, &p, &o),
        "login" => cmd_login(&c, &p, &o),
        "rename" => { need(2, "tên cũ và tên mới"); c.ok(c.core.rename(&p, &args[0], &args[1])); c.out(json!({"ok": true, "provider": p, "from": args[0], "to": args[1]}), Some(format!("Đã đổi tên '{}' thành '{}'.", args[0], args[1]))); }
        "rm" | "remove" => {
            need(1, "tên tài khoản");
            c.ok(c.core.remove(&p, &args[0]));
            let t = c.ok(c.core.trash_list(&p)).into_iter().find(|x| x.name == args[0]).map(|x| x.id);
            c.out(json!({"ok": true, "provider": p, "profile": args[0], "trashId": t}), Some(format!("Đã xoá '{}'. Khôi phục trong 30 phút: aisw restore {} -p {p}", args[0], t.clone().unwrap_or_else(|| "<mã>".into()))));
        }
        "trash" => {
            let rows = c.ok(c.core.trash_list(&p));
            let txt = if rows.is_empty() { "(thùng rác trống)".to_string() } else { rows.iter().map(|r| format!("{}  {}  {}", r.id, r.name, r.email)).collect::<Vec<_>>().join("\n") };
            c.out(json!({"ok": true, "provider": p, "trash": rows.iter().map(|r| json!({"id": r.id, "name": r.name, "email": r.email, "deletedAt": r.at, "expiresAt": r.expires_at})).collect::<Vec<_>>()}), Some(txt));
        }
        "restore" => { need(1, "mã khôi phục (xem: aisw trash)"); let n = c.ok(c.core.trash_restore(&p, &args[0])); c.out(json!({"ok": true, "provider": p, "profile": n}), Some(format!("Đã khôi phục '{n}'."))); }
        "health" => cmd_health(&c, &p, args.first().map(|s| s.as_str()), &o),
        "doctor" => cmd_doctor(&c),
        "completions" => {
            need(1, "tên shell");
            let t = match args[0].as_str() { "bash" => include_str!("text/bash.txt"), "zsh" => include_str!("text/zsh.txt"), "fish" => include_str!("text/fish.txt"), "powershell" => include_str!("text/powershell.txt"), _ => c.usage("Shell phải là bash, zsh, fish hoặc powershell.") };
            println!("{}", t.trim_end());
        }
        _ => c.usage(&format!("Lệnh không có: {cmd}")),
    }
    let _ = hide_window;
}
