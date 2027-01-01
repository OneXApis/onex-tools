//! Mức đã dùng (usage) từng tài khoản và theo dõi trực tiếp Claude Code qua status line (giống core.js).
//! `<profile>/.usage.json` = { source, windows: [{ key, pct, resetsAt, at }] }: không có dữ liệu nhạy cảm.
use super::*;
use std::io::{Read, Seek, SeekFrom};

#[derive(Debug, Clone, PartialEq)]
pub struct UsageWindow {
    pub key: String, pub pct: f64, pub resets_at: i64, pub at: i64,
    /// Đã qua giờ reset: hạn mức đầy lại nên là 0% cho tới khi có số mới.
    pub reset: bool,
    pub forecast: Option<Forecast>,
    hist: Vec<(i64, f64)>,
}
/// Dự báo theo nhịp dùng gần đây: hit_at None = đủ dùng tới lúc reset.
#[derive(Debug, Clone, PartialEq)]
pub struct Forecast { pub hit_at: Option<i64> }
fn forecast(key: &str, hist: &[(i64, f64)], pct: f64, resets_at: i64, at: i64, now: i64) -> Option<Forecast> {
    let five = key == "five_hour";
    let first = hist.iter().find(|p| p.0 >= at - if five { 3600 } else { 21600 } && p.0 <= at)?;
    if pct >= 100.0 || now - at > 7200 || resets_at <= now { return None; }
    let (span, rise) = (at - first.0, pct - first.1);
    if span < if five { 600 } else { 1800 } || rise < 0.0 { return None; }
    if pct + (rise + 1.0) / span as f64 * ((resets_at - at) as f64) < 100.0 { return Some(Forecast { hit_at: None }); }   // kể cả khi làm tròn bất lợi nhất vẫn đủ
    if rise < 3.0 { return None; }
    let t = (at as f64 + (100.0 - pct) / (rise / span as f64)).floor() as i64;
    Some(Forecast { hit_at: if t < resets_at { Some(t.max(now)) } else { None } })
}
#[derive(Debug, Clone, PartialEq)]
pub struct Usage { pub at: i64, pub source: String, pub windows: Vec<UsageWindow> }
impl Usage {
    pub fn json(&self) -> Value { json!({"at": self.at, "source": self.source, "windows": self.windows.iter().map(|w| w.json()).collect::<Vec<_>>()}) }
    /// Mức cao nhất trong các khung tính cho cả tài khoản; None nếu không có khung nào như vậy.
    pub fn max_pct(&self) -> Option<f64> { self.windows.iter().filter(|w| w.whole()).map(|w| w.pct).reduce(f64::max) }
    /// Suy giờ reset khi chỉ biết "đang hết limit". Khung đã đầy 100%: chờ khung reset muộn nhất.
    /// Mới gần đầy (>= 95%) thì chưa chắc khung nào chặn: lấy khung reset sớm nhất để không khoá nhầm nhiều ngày.
    pub(super) fn limit_until(&self) -> Option<i64> {
        let near: Vec<&UsageWindow> = self.windows.iter().filter(|w| w.whole() && !w.reset && w.pct >= 95.0).collect();
        near.iter().filter(|w| w.pct >= 100.0).map(|w| w.resets_at).max().or_else(|| near.iter().map(|w| w.resets_at).min())
    }
}
impl UsageWindow {
    /// Khung tính cho cả tài khoản. Khung riêng một model (seven_day_opus…) đầy thì model khác vẫn dùng được nên không khoá tài khoản.
    pub fn whole(&self) -> bool { self.key == "five_hour" || self.key == "seven_day" || self.key.starts_with("min_") }
    pub fn json(&self) -> Value { json!({"key": self.key, "pct": num(self.pct), "resetsAt": self.resets_at, "at": self.at, "reset": self.reset, "forecast": self.forecast.as_ref().map(|f| json!({"hitAt": f.hit_at}))}) }
    fn stored(&self) -> Value { json!({"key": self.key, "pct": num(self.pct), "resetsAt": self.resets_at, "at": self.at, "hist": self.hist.iter().map(|(t, p)| json!([t, num(*p)])).collect::<Vec<_>>()}) }
}
// 49.0 -> 49 để JSON giống bản JS
fn num(x: f64) -> Value { if x.fract() == 0.0 { json!(x as i64) } else { json!(x) } }
fn win(key: &str, pct: Option<f64>, resets: Option<f64>) -> Option<UsageWindow> {
    let (pct, resets) = (pct?, resets?);
    if key.is_empty() || key.len() > 40 || !key.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_') || resets <= 0.0 { return None; }
    Some(UsageWindow { key: key.into(), pct: (pct.clamp(0.0, 100.0) * 10.0).round() / 10.0, resets_at: resets as i64, at: 0, reset: false, forecast: None, hist: vec![] })
}
fn f(v: &Value, k: &str) -> Option<f64> { v.get(k).and_then(|x| x.as_f64()) }
fn put(v: &mut Vec<UsageWindow>, w: UsageWindow) { match v.iter_mut().find(|x| x.key == w.key) { Some(e) => *e = w, None => v.push(w) } }

/// rate_limit_event trong stream-json. Trả (các khung, đang bị chặn tới lúc nào).
pub fn claude_usage(stdout: &str) -> (Vec<UsageWindow>, Option<i64>) {
    let (wins, until, _) = check_usage(stdout);
    (wins, until)
}
pub(super) fn check_usage(stdout: &str) -> (Vec<UsageWindow>, Option<i64>, bool) {
    let (mut model_rejected, mut account_rejected) = (false, false);
    let (mut wins, mut until) = (vec![], None);
    for l in stdout.lines() {
        let Ok(e) = serde_json::from_str::<Value>(l.trim()) else { continue };
        if e.get("type").and_then(|x| x.as_str()) != Some("rate_limit_event") { continue; }
        let Some(i) = e.get("rate_limit_info") else { continue };
        for (k, v) in i.get("unifiedWindows").and_then(|x| x.as_object()).into_iter().flatten() {
            if let Some(w) = win(k, f(v, "utilization").map(|u| u * 100.0), f(v, "resetsAt")) { put(&mut wins, w); }
        }
        let rejected = i.get("status").and_then(|x| x.as_str()) == Some("rejected");
        if let Some(k) = i.get("rateLimitType").and_then(|x| x.as_str()) {
            if !wins.iter().any(|w| w.key == k) {
                if let Some(w) = win(k, if rejected { Some(100.0) } else { f(i, "utilization").map(|u| u * 100.0) }, f(i, "resetsAt")) { put(&mut wins, w); }
            }
        }
        if rejected {
            if i["rateLimitType"].as_str().is_some_and(|k| k.starts_with("seven_day_")) {
                model_rejected = true;
            } else {
                account_rejected = true;
                if let Some(t) = f(i, "resetsAt") { until = Some(until.unwrap_or(0).max(t as i64)); }
            }
        }
    }
    wins.sort_by(|a, b| a.key.cmp(&b.key));
    (wins, until, model_rejected && !account_rejected)
}
/// rate_limits trong JSON Claude Code truyền cho status line.
pub fn statusline_usage(j: &Value) -> Vec<UsageWindow> {
    let mut v: Vec<UsageWindow> = j.get("rate_limits").and_then(|x| x.as_object()).into_iter().flatten().filter_map(|(k, v)| win(k, f(v, "used_percentage"), f(v, "resets_at"))).collect();
    v.sort_by(|a, b| a.key.cmp(&b.key));
    v
}
/// rate_limits trong file phiên của Codex.
pub fn codex_usage(rl: &Value) -> Vec<UsageWindow> {
    if rl.get("limit_id").and_then(|x| x.as_str()).map(|s| !s.is_empty() && s != "codex").unwrap_or(false) { return vec![]; }
    let mut v: Vec<UsageWindow> = ["primary", "secondary"].iter().filter_map(|k| {
        let w = rl.get(*k)?;
        let m = f(w, "window_minutes")? as i64;
        win(&match m { 300 => "five_hour".to_string(), 10080 => "seven_day".to_string(), n => format!("min_{n}") }, f(w, "used_percent"), f(w, "resets_at"))
    }).collect();
    v.sort_by(|a, b| a.key.cmp(&b.key));
    v
}
/// "2026-12-30T07:42:21.123Z" -> epoch giây (chỉ nhận giờ UTC như Codex ghi).
fn iso_secs(s: &str) -> Option<i64> {
    let b = s.as_bytes();
    if b.len() < 20 || !s.is_ascii() || !s.ends_with('Z') { return None; }
    let n = |a: usize, z: usize| s[a..z].parse::<i64>().ok();
    let (y, m, d) = (n(0, 4)?, n(5, 7)?, n(8, 10)?);
    let y2 = if m <= 2 { y - 1 } else { y };
    let era = y2.div_euclid(400);
    let yoe = y2 - era * 400;
    let doy = (153 * (if m > 2 { m - 3 } else { m + 9 }) + 2) / 5 + d - 1;
    let days = era * 146097 + yoe * 365 + yoe / 4 - yoe / 100 + doy - 719468;
    Some(days * 86400 + n(11, 13)? * 3600 + n(14, 16)? * 60 + n(17, 19)?)
}

// ---- status line ----
fn tee_re() -> Regex { Regex::new(r"^\{ (.+?) statusline --tee \|\| cat; \} \| \( ((?s:.*)) \)$").unwrap() }
fn solo_re() -> Regex { Regex::new(r"(?i)(aisw|ai[- ]?switch)[^|]* statusline --line$").unwrap() }
fn sl_cmd(st: &Value) -> &str { st.get("statusLine").and_then(|x| x.get("command")).and_then(|x| x.as_str()).unwrap_or("") }
fn live_kind(st: &Value) -> Option<&'static str> { let c = sl_cmd(st); if tee_re().is_match(c) { Some("tee") } else if solo_re().is_match(c) { Some("solo") } else { None } }
/// Lệnh chạy qua bash nên đường dẫn dùng dấu /, có khoảng trắng thì đặt trong ngoặc kép.
pub(super) fn shell_exe(exe: &str) -> String {
    if Regex::new(r#"^"|\s--?\w|^node "#).unwrap().is_match(exe) { return exe.to_string(); }
    let e = exe.replace('\\', "/");
    if e.chars().any(|c| c.is_whitespace()) { format!("\"{e}\"") } else { e }
}
#[derive(Debug, Clone)]
pub struct LiveStatus { pub installed: bool, pub file: String }

impl Core {
    fn usage_file(&self, p: &str, name: &str) -> R<PathBuf> { Ok(self.pdir(p, name)?.join(".usage.json")) }
    fn raw_usage(&self, p: &str, name: &str) -> Option<(String, Vec<UsageWindow>)> {
        let u = read_json(&self.usage_file(p, name).ok()?).ok()?;
        let ws = u.get("windows")?.as_array()?.iter().filter_map(|w| {
            let mut x = win(w.get("key")?.as_str()?, f(w, "pct"), f(w, "resetsAt"))?;
            x.at = w.get("at").and_then(|a| a.as_i64()).unwrap_or(0);
            x.hist = w.get("hist").and_then(|h| h.as_array()).into_iter().flatten().filter_map(|e| Some((e.get(0)?.as_i64()?, e.get(1)?.as_f64()?))).collect();
            Some(x)
        }).collect();
        Some((u.get("source").and_then(|x| x.as_str()).unwrap_or("check").to_string(), ws))
    }
    /// Khung đã qua giờ reset là 0% (reset) cho tới khi có số mới, quá 7 ngày thì bỏ; không còn khung nào thì None.
    pub fn read_usage(&self, p: &str, name: &str) -> Option<Usage> {
        let (source, mut windows) = self.raw_usage(p, name)?;
        let t = now();
        windows.retain(|w| w.resets_at > t - 7 * 86400);
        for w in windows.iter_mut() {
            if w.resets_at <= t { w.pct = 0.0; w.reset = true; } else { w.forecast = forecast(&w.key, &w.hist, w.pct, w.resets_at, w.at, t); }
        }
        if windows.iter().any(|w| w.whole() && w.pct >= 100.0) { for w in windows.iter_mut() { w.forecast = None; } }   // đang hết limit: dự báo của khung khác không còn ý nghĩa
        let at = windows.iter().map(|w| w.at).max()?;
        Some(Usage { at, source, windows })
    }
    /// Gộp theo từng khung; số liệu cũ hơn bản đã lưu bị bỏ. Khung đầy (100%) thì đánh dấu hết limit tới giờ reset.
    pub fn record_usage(&self, p: &str, name: &str, windows: &[UsageWindow], source: &str, at: i64) -> R<bool> {
        self.check_name(name)?;
        if windows.is_empty() || !exists(&self.pdir(p, name)?) { return Ok(false); }
        let mut m = self.raw_usage(p, name).map(|x| x.1).unwrap_or_default();
        m.retain(|w| w.resets_at > now() - 7 * 86400);
        // App Server trả đủ mọi khung đang chạy: khung cũ không còn trong câu trả lời thì đã hết hiệu lực.
        if source == "app-server" { m.retain(|o| o.at > at || windows.iter().any(|w| w.key == o.key)); }
        let mut changed = false;
        for w in windows.iter().filter(|w| w.resets_at > now()) {
            let old = m.iter().find(|o| o.key == w.key);
            if old.map(|o| o.at > at).unwrap_or(false) { continue; }
            // Lịch sử ngắn để dự báo: cùng kỳ (giờ reset lệch dưới 2 phút) thì nối tiếp, sang kỳ mới hoặc % tụt thì làm lại.
            let mut hist = match old { Some(o) if (o.resets_at - w.resets_at).abs() < 120 && w.pct >= o.pct => if o.hist.is_empty() { vec![(o.at, o.pct)] } else { o.hist.clone() }, _ => vec![] };
            if hist.last().map(|l| l.1 != w.pct || at - l.0 >= 600).unwrap_or(true) { hist.push((at, w.pct)); }
            hist.retain(|x| x.0 >= at - 21600);
            if hist.len() > 80 { hist.drain(..hist.len() - 80); }
            put(&mut m, UsageWindow { at, hist, ..w.clone() });
            changed = true;
        }
        if !changed { return Ok(false); }
        m.sort_by(|a, b| a.key.cmp(&b.key));
        write_atomic(&self.usage_file(p, name)?, json!({"source": source, "windows": m.iter().map(|w| w.stored()).collect::<Vec<_>>()}).to_string().as_bytes())?;
        let _ = self.history_sample(p, name, &m, at);
        if let Some(t) = windows.iter().filter(|w| w.whole() && w.pct >= 100.0 && w.resets_at > now()).map(|w| w.resets_at).max() { self.extend_limit(p, name, t)?; }
        Ok(true)
    }

    // ---- Codex: đọc từ file phiên ----
    fn codex_latest(dir: &Path, since: i64) -> Option<(i64, Vec<UsageWindow>)> {
        let sub = |d: &Path, dirs: bool| -> Vec<PathBuf> {
            let mut v: Vec<PathBuf> = fs::read_dir(d).into_iter().flatten().flatten().map(|e| e.path()).filter(|p| if dirs { p.is_dir() } else { p.extension().map(|x| x == "jsonl").unwrap_or(false) }).collect();
            v.sort();
            v.reverse();
            v
        };
        let mut files = vec![];
        'o: for y in sub(dir, true) { for mo in sub(&y, true) { for da in sub(&mo, true) { files.extend(sub(&da, false)); if files.len() >= 8 { break 'o; } } } }
        let ts = Regex::new(r#""timestamp":"([^"]+)""#).unwrap();
        let mut best: Option<(i64, Vec<UsageWindow>)> = None;
        for p in files.into_iter().take(8) {
            let Ok(mut fh) = fs::File::open(&p) else { continue };
            let size = fh.metadata().map(|m| m.len()).unwrap_or(0);
            let mut head = vec![0u8; size.min(256) as usize];
            if fh.read_exact(&mut head).is_err() { continue; }
            let started = ts.captures(&String::from_utf8_lossy(&head)).and_then(|c| iso_secs(&c[1]));
            if since > 0 && started.map(|t| t < since).unwrap_or(true) { continue; }
            let n = size.min(262_144);
            if fh.seek(SeekFrom::Start(size - n)).is_err() { continue; }
            let mut buf = vec![];
            if fh.take(n).read_to_end(&mut buf).is_err() { continue; }
            for l in String::from_utf8_lossy(&buf).lines().rev() {
                if !l.contains("\"rate_limits\"") { continue; }
                let Ok(e) = serde_json::from_str::<Value>(l) else { continue };
                let ws = e.get("payload").and_then(|x| x.get("rate_limits")).map(codex_usage).unwrap_or_default();
                let Some(at) = e.get("timestamp").and_then(|x| x.as_str()).and_then(iso_secs) else { continue };
                if ws.is_empty() { continue; }
                if best.as_ref().map(|b| at > b.0).unwrap_or(true) { best = Some((at, ws)); }
                break;
            }
        }
        best
    }
    /// Tài khoản đang dùng: chỉ nhận phiên bắt đầu SAU lần chuyển gần nhất, để không gán nhầm số của tài khoản trước.
    pub(super) fn pull_codex_usage(&self, name: &str, active: bool) {
        let Ok(d) = self.pdir("codex", name) else { return };
        let mut found = vec![Self::codex_latest(&d.join("side").join("sessions"), 0)];
        if active {
            if let Some(dir) = self.provider("codex").ok().and_then(|p| p.files[0].1.parent().map(|x| x.join("sessions"))) {
                found.push(Self::codex_latest(&dir, self.read_app_meta(&d).get("lastUsed").and_then(|x| x.as_i64()).unwrap_or(0)));
            }
        }
        for (at, ws) in found.into_iter().flatten() {
            if !self.raw_usage("codex", name).map(|(_, o)| o.iter().any(|w| w.at >= at)).unwrap_or(false) { let _ = self.record_usage("codex", name, &ws, "live", at); }
        }
    }

    // ---- Theo dõi trực tiếp Claude Code ----
    pub fn live_status(&self) -> LiveStatus {
        LiveStatus { installed: read_json(&self.settings_file()).map(|s| live_kind(&s).is_some()).unwrap_or(false), file: self.settings_file().to_string_lossy().into_owned() }
    }
    pub fn live_install(&self, exe: &str) -> R<LiveStatus> {
        if exe.is_empty() { return Err(fail("badArg", "Thiếu đường dẫn lệnh")); }
        let file = self.settings_file();
        let mut st = json!({});
        if exists(&file) { st = read_json(&file)?; }
        if !st.is_object() { st = json!({}); }
        let cur = sl_cmd(&st).to_string();
        let orig = match live_kind(&st) { Some("tee") => tee_re().captures(&cur).unwrap()[2].to_string(), Some(_) => String::new(), None => cur };
        if exists(&file) { fs::copy(&file, format!("{}.aisw.bak", file.display()))?; }
        let e = shell_exe(exe);
        if orig.is_empty() { st["statusLine"] = json!({"type": "command", "command": format!("{e} statusline --line")}); }
        else { st["statusLine"]["command"] = json!(format!("{{ {e} statusline --tee || cat; }} | ( {orig} )")); }
        write_atomic(&file, serde_json::to_string_pretty(&st)?.as_bytes())?;
        Ok(self.live_status())
    }
    pub fn live_uninstall(&self) -> R<LiveStatus> {
        let file = self.settings_file();
        if !exists(&file) { return Ok(self.live_status()); }
        let mut st = read_json(&file)?;
        let Some(kind) = live_kind(&st) else { return Ok(self.live_status()) };
        fs::copy(&file, format!("{}.aisw.bak", file.display()))?;
        if kind == "tee" { let o = tee_re().captures(sl_cmd(&st)).unwrap()[2].to_string(); st["statusLine"]["command"] = json!(o); }
        else if let Some(o) = st.as_object_mut() { o.shift_remove("statusLine"); }
        write_atomic(&file, serde_json::to_string_pretty(&st)?.as_bytes())?;
        Ok(self.live_status())
    }
    /// Thư mục cấu hình riêng có settings.json riêng: giữ status line (khi một trong hai bên là của ứng dụng) và hook của ứng dụng theo bản chính.
    /// Hook và cài đặt khác của người dùng giữ nguyên.
    pub(super) fn mirror_live(&self, dir: &Path) {
        let file = dir.join("settings.json");
        let main = read_json(&self.claude_dir.join("settings.json")).unwrap_or(json!({}));
        let mut own = if exists(&file) { match read_json(&file) { Ok(v) => v, Err(_) => return } } else { json!({}) };   // file hỏng: để nguyên, không ghi đè
        if !own.is_object() { return; }
        let before = own.clone();
        if live_kind(&main).is_some() || live_kind(&own).is_some() {
            match main.get("statusLine") { Some(s) => own["statusLine"] = s.clone(), None => { if let Some(o) = own.as_object_mut() { o.shift_remove("statusLine"); } } }
        }
        let want = our_hooks(&main);
        if want != our_hooks(&own) {
            strip_hooks(&mut own);
            if !want.is_empty() && !own.get("hooks").map(|h| h.is_object()).unwrap_or(false) { own["hooks"] = json!({}); }
            for (ev, h) in want {
                let mut arr = own["hooks"].get(ev).and_then(|a| a.as_array()).cloned().unwrap_or_default();
                arr.push(json!({"hooks": [h]}));
                own["hooks"][ev] = Value::Array(arr);
            }
        }
        if own == before { return; }
        if let Ok(t) = serde_json::to_string_pretty(&own) { let _ = write_atomic(&file, t.as_bytes()); }
    }
    fn live_account(&self) -> Option<String> {
        if !self.managed("claude") { return self.active_profile("claude"); }
        let id = Path::new(self.env.get("CLAUDE_CONFIG_DIR")?).file_name()?.to_string_lossy().into_owned();
        fs::read_dir(&self.providers[0].store).ok()?.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).find(|n| !n.starts_with('.') && self.cfg_id_of(n).as_deref() == Some(&id))
    }
    /// Nhận JSON của status line. Phiên được ghim với tài khoản ở lần gọi đầu; đổi tài khoản chính giữa chừng thì phiên cũ không được ghi nữa.
    pub fn live_record(&self, input: &Value) -> Option<(String, Option<Usage>)> {
        let name = self.live_account()?;
        let sid = input.get("session_id")?.as_str()?;
        if sid.is_empty() || sid.len() > 80 || !sid.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') { return None; }
        let file = self.providers[0].store.join(".live.json");
        let mut m = read_json(&file).ok().and_then(|v| v.as_object().cloned()).unwrap_or_default();
        if !m.contains_key(sid) {
            m.insert(sid.into(), json!({"name": name, "at": now()}));
            m.retain(|_, v| now() - v.get("at").and_then(|x| x.as_i64()).unwrap_or(0) <= 7 * 86400);
            write_atomic(&file, Value::Object(m.clone()).to_string().as_bytes()).ok()?;
        }
        if m.get(sid)?.get("name")?.as_str()? != name { return None; }
        let _ = self.record_usage("claude", &name, &statusline_usage(input), "live", now());
        let u = self.read_usage("claude", &name);
        Some((name, u))
    }
    /// Claude Code gọi hook (dùng chung cho aisw và ứng dụng): không bao giờ lỗi.
    /// sync: lưu token; phiên mở lại (--continue, --resume) chạy bằng tài khoản hiện tại nên bỏ ghim cũ.
    /// flag: lượt chạy lỗi vì hết limit. Có giám sát (aisw claude đặt AISW_FLAG) thì ghi cờ để nó tự chuyển, không thì đánh dấu tài khoản của phiên đó.
    pub fn hook_event(&self, mode: &str) {
        use std::io::IsTerminal;
        let mut raw = String::new();
        if !std::io::stdin().is_terminal() { let _ = std::io::stdin().read_to_string(&mut raw); }
        let e = serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')).unwrap_or(Value::Null);
        let s = |k: &str| e.get(k).and_then(|x| x.as_str()).unwrap_or("");
        if mode == "sync" {
            let _ = self.sync("claude");
            if s("hook_event_name") == "SessionStart" && s("source") == "resume" {
                let file = self.providers[0].store.join(".live.json");
                if let Some(mut m) = read_json(&file).ok().and_then(|v| v.as_object().cloned()) {
                    if m.shift_remove(s("session_id")).is_some() { let _ = write_atomic(&file, Value::Object(m).to_string().as_bytes()); }
                }
            }
        } else if s("error") == "rate_limit" {
            match std::env::var("AISW_FLAG").ok().filter(|f| !f.is_empty()) {
                Some(f) => { let _ = fs::write(f, format!("rate_limit {}\n", now())); }
                None => {
                    if let Some(a) = self.live_account() {
                        if !s("session_id").is_empty() {
                            let pins = self.providers[0].store.join(".live.json");
                            if pins.exists() {
                                let Ok(map) = read_json(&pins) else { return };
                                if map[s("session_id")]["name"].as_str().is_some_and(|n| n != a) { return; }
                            }
                        }
                        let _ = self.mark_limited("claude", &a);
                    }
                }
            }
        }
    }
    /// Xử lý một lần Claude Code gọi status line (dùng chung cho aisw và ứng dụng): không bao giờ lỗi.
    pub fn statusline(&self, tee: bool, line: bool) {
        use std::io::Write;
        let mut raw = vec![];
        let _ = std::io::stdin().read_to_end(&mut raw);
        if tee { let mut o = std::io::stdout(); let _ = o.write_all(&raw); let _ = o.flush(); }
        let r = serde_json::from_slice::<Value>(&raw).ok().and_then(|j| self.live_record(&j));
        if line {
            let t = match r { Some((n, Some(u))) => format!("{n} · {}", usage_short(&u)), Some((n, None)) => n, None => "AI Switch".into() };
            let _ = writeln!(std::io::stdout(), "{t}");
        }
    }
}
pub fn win_name(k: &str) -> String {
    match k { "five_hour" => "5 giờ".into(), "seven_day" => "tuần".into(), _ => k.strip_prefix("seven_day_").map(|r| format!("tuần {r}")).or_else(|| k.strip_prefix("min_").map(|r| format!("{r} phút"))).unwrap_or_else(|| k.into()) }
}
pub fn usage_short(u: &Usage) -> String { u.windows.iter().map(|w| format!("{} {}%", win_name(&w.key), num(w.pct))).collect::<Vec<_>>().join(", ") }

fn window<'a>(x: &'a Entry, key: &str) -> Option<&'a UsageWindow> { x.usage.as_ref()?.windows.iter().find(|w| w.key == key && !w.reset) }
pub(super) fn used_of(x: &Entry) -> f64 { x.usage.as_ref().and_then(|u| u.max_pct()).unwrap_or(50.0) }
/// Đang dùng (in_use): tài khoản chính của máy; ở chế độ thư mục riêng (macOS) là tài khoản có phiên vừa báo số trực tiếp trong 1 giờ.
/// "Nên dùng trước" (use_first): limit tuần sắp reset (trong 24 giờ) mà còn trên 10%, không dùng thì mất.
/// Chỉ tin số liệu trong 24 giờ, và khung 5 giờ phải còn chỗ.
pub(super) fn mark_use_first(rows: &mut [Entry], managed: bool) {
    let t = now();
    for x in rows.iter_mut() {
        x.in_use = x.active || (managed && x.usage.as_ref().map(|u| u.source == "live" && t - u.at < 3600).unwrap_or(false));
        x.use_first = !x.in_use && x.limited.is_none() && x.health.state != "relogin"
            && window(x, "seven_day").map(|w| w.resets_at - t <= 86400 && t - w.at <= 86400 && w.pct < 90.0).unwrap_or(false)
            && !window(x, "five_hour").map(|w| w.pct >= 80.0).unwrap_or(false);
    }
}
pub(super) fn first_hour(x: &Entry) -> i64 { if x.use_first { window(x, "seven_day").map(|w| w.resets_at.div_euclid(3600)).unwrap_or(i64::MAX) } else { i64::MAX } }

/// Thứ tự nên dùng, chung cho gợi ý khi hết limit, Auto Switch, Hub và @best:
/// ghim trước, rồi limit tuần sắp reset (sớm nhất trước), rồi còn nhiều hạn mức nhất (chưa có số liệu coi như 50%), rồi theo tên.
pub(super) fn order(a: &Entry, b: &Entry) -> std::cmp::Ordering {
    b.pinned.cmp(&a.pinned).then(first_hour(a).cmp(&first_hour(b))).then(used_of(a).total_cmp(&used_of(b))).then(name_cmp(&a.name, &b.name))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn forecast_rules() {
        let f = |h: &[(i64, f64)], pct, reset, now| forecast("seven_day", h, pct, reset, 100_000, now).map(|x| x.hit_at);
        assert_eq!(f(&[(97_000, 50.0)], 53.0, 400_000, 100_000), Some(Some(147_000)));   // 3% trong 3000 giây, còn 47%
        assert_eq!(f(&[(97_000, 50.0)], 53.0, 120_000, 100_000), Some(None));            // reset trước khi hết
        assert_eq!(f(&[(97_000, 52.0)], 53.0, 400_000, 100_000), None);                  // tăng quá ít để kết luận
        assert_eq!(f(&[(99_000, 50.0)], 53.0, 400_000, 100_000), None);                  // mới 1000 giây
        assert_eq!(f(&[(97_000, 50.0)], 53.0, 400_000, 108_000), None);                  // không còn đang dùng
    }
    #[test]
    fn iso_and_parsers() {
        assert_eq!(iso_secs("1970-01-02T00:00:01.5Z"), Some(86401));
        assert_eq!(iso_secs("2026-12-30T07:42:21.123Z"), Some(1798616541));
        assert_eq!(iso_secs("rác"), None);
        let (w, u) = claude_usage("{\"type\":\"rate_limit_event\",\"rate_limit_info\":{\"status\":\"rejected\",\"resetsAt\":300,\"rateLimitType\":\"seven_day\"}}");
        assert_eq!((w[0].pct, u), (100.0, Some(300)));
        assert_eq!(claude_usage("{\"type\":\"result\"}"), (vec![], None));
        assert_eq!(statusline_usage(&json!({"rate_limits": {"seven_day": {"used_percentage": 12.34, "resets_at": 9}, "X": {"used_percentage": 1, "resets_at": 9}}})).iter().map(|w| w.pct).collect::<Vec<_>>(), vec![12.3]);
        assert!(codex_usage(&json!({"limit_id": "khac", "primary": {"used_percent": 1, "window_minutes": 300, "resets_at": 9}})).is_empty());
    }
}
