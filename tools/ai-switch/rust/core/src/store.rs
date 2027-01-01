use crate::err::{fail, fail_p, Fail, R};
use crate::exec::{resolve_bin, run_cli};
use crate::health as H;
use regex::Regex;
use serde_json::{json, Map, Value};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

#[path = "usage.rs"]
mod usage;
#[path = "codex_limits.rs"]
mod codex_limits;
#[path = "rotation.rs"]
mod rotation;
#[path = "desktop.rs"]
mod desktop;
pub use rotation::Rotation;
#[path = "workspace.rs"]
mod workspace;
pub use workspace::Workspace;
pub use usage::*;

pub const TRASH_KEEP_SEC: i64 = 30 * 60;
const STALE_DAYS: i64 = 30;

pub fn now() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0)
}
pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

#[derive(Debug, Clone)]
pub struct Provider {
    pub id: &'static str,
    pub label: &'static str,
    pub bin: &'static str,
    pub side_env: Option<&'static str>,
    pub check: bool,
    /// Chế độ thư mục cấu hình riêng (Claude trên macOS): CLI tự giữ token, ứng dụng chỉ hỏi `auth status`.
    pub managed: bool,
    pub store: PathBuf,
    pub files: Vec<(&'static str, PathBuf)>,
    pub required: Vec<&'static str>,
}

#[derive(Debug, Clone)]
pub struct Account {
    pub id: String,
    pub email: String,
    pub plan: String,
    pub raw: Value,
}

#[derive(Debug, Clone, Default)]
pub struct Health {
    pub state: String,
    pub reason: String,
    pub days: Option<i64>,
    pub expires_at: Option<i64>,
}
fn health(state: &str, reason: &str) -> Health {
    Health { state: state.into(), reason: reason.into(), days: None, expires_at: None }
}

#[derive(Debug, Clone)]
pub struct Entry {
    pub name: String,
    pub label: String,
    pub note: String,
    pub pinned: bool,
    pub dir: String,
    pub last_used: Option<i64>,
    pub health: Health,
    pub check: Option<Value>,
    pub id: Option<String>,
    pub email: String,
    pub plan: String,
    pub active: bool,
    pub synced_at: i64,
    pub has_side: bool,
    /// Số phút kể từ lúc hết limit nếu còn trong thời gian chờ.
    pub limited: Option<i64>,
    pub usage: Option<Usage>,
    /// Limit tuần sắp reset mà còn dư: nên dùng trước.
    pub use_first: bool,
    /// Đang dùng: xem mark_use_first.
    pub in_use: bool,
}
impl Entry {
    /// Mã workspace Codex của gói công ty/nhóm; None với gói cá nhân hoặc nhà cung cấp khác.
    pub fn workspace(&self) -> Option<String> {
        if matches!(self.plan.to_lowercase().as_str(), "free" | "go" | "plus" | "pro" | "api") { return None; }
        serde_json::from_str::<[String; 2]>(self.id.as_deref()?).ok().map(|[w, _]| w).filter(|w| !w.is_empty())
    }
}

#[derive(Debug, Clone)]
pub struct TrashItem {
    pub id: String,
    pub name: String,
    pub email: String,
    pub at: i64,
    pub expires_at: i64,
    pub ms: i64,
}

pub struct Core {
    pub home: PathBuf,
    pub env: HashMap<String, String>,
    pub providers: Vec<Provider>,
    claude_dir: PathBuf,
    claude_state: PathBuf,
}

static CHECKING: AtomicBool = AtomicBool::new(false);

// ---------- tiện ích ----------
fn name_ok(n: &str) -> bool {
    let l = n.chars().count();
    (1..=64).contains(&l) && !n.starts_with('.') && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
}
fn exists(p: &Path) -> bool {
    p.exists()
}
fn read_json(p: &Path) -> R<Value> {
    let t = fs::read_to_string(p)?;
    Ok(serde_json::from_str(t.trim_start_matches('\u{feff}'))?)
}
fn write_atomic(p: &Path, data: &[u8]) -> R<()> {
    if let Some(d) = p.parent() {
        fs::create_dir_all(d)?;
    }
    let tmp = PathBuf::from(format!("{}.tmp{}", p.display(), std::process::id()));
    fs::write(&tmp, data)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let _ = fs::set_permissions(&tmp, fs::Permissions::from_mode(0o600));
    }
    fs::rename(&tmp, p)?;
    Ok(())
}
fn copy_file(a: &Path, b: &Path) -> R<()> {
    write_atomic(b, &fs::read(a)?)
}
fn mtime(p: &Path) -> Option<SystemTime> {
    fs::metadata(p).ok()?.modified().ok()
}
fn s(v: &Value, k: &str) -> String {
    v.get(k).and_then(|x| x.as_str()).unwrap_or("").to_string()
}
fn rand_hex(n_bytes: usize) -> String {
    use std::hash::{BuildHasher, Hasher};
    let mut out = String::new();
    while out.len() < n_bytes * 2 {
        let mut h = std::collections::hash_map::RandomState::new().build_hasher();
        h.write_u128(now_ms() as u128);
        out.push_str(&format!("{:016x}", h.finish()));
    }
    out.truncate(n_bytes * 2);
    out
}
fn mkdtemp(prefix: &str) -> R<PathBuf> {
    for _ in 0..20 {
        let d = std::env::temp_dir().join(format!("{prefix}{}", rand_hex(3)));
        if fs::create_dir(&d).is_ok() {
            return Ok(d);
        }
    }
    Err(fail("io", "Không tạo được thư mục tạm"))
}
fn b64url_decode(s: &str) -> Option<Vec<u8>> {
    let mut buf = 0u32;
    let mut bits = 0;
    let mut out = Vec::new();
    for c in s.bytes() {
        let v = match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'-' | b'+' => 62,
            b'_' | b'/' => 63,
            b'=' => break,
            _ => return None,
        } as u32;
        buf = (buf << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push(((buf >> bits) & 0xff) as u8);
        }
    }
    Some(out)
}
// A Codex account_id can represent a shared workspace. Include its member.
// Preserve the raw workspace in account.json so existing profiles need no migration.
fn codex_key(workspace: &str, email: &str) -> String {
    if workspace == "api-key" { return workspace.into(); }
    let member = email.trim().to_lowercase();
    let scope = if workspace.is_empty() || workspace.eq_ignore_ascii_case(email) { "" } else { workspace };
    json!([scope, member]).to_string()
}
fn claude_key(id: &str, meta: &Value) -> String {
    match ["organizationUuid","orgId"].iter().find_map(|k| meta.get(*k)?.as_str().filter(|s| !s.is_empty())) {
        Some(org) => json!([id,org]).to_string(),
        None => id.to_string(),
    }
}
fn same_saved_account(p:&str, id:Option<&str>, email:&str, incoming:&Account)->bool {
    if id == Some(incoming.id.as_str()) { return true; }
    if p=="codex" || email.is_empty() || !email.eq_ignore_ascii_case(&incoming.email) { return false; }
    let org=|key:&str| serde_json::from_str::<[String;2]>(key).ok().map(|[_,o]|o);
    p=="gemini" || org(id.unwrap_or_default())==org(&incoming.id)
}
fn jwt_payload(tok: &Value) -> Value {
    let t = tok.as_str().unwrap_or("");
    t.split('.').nth(1).and_then(b64url_decode).and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(json!({}))
}
fn name_cmp(a: &str, b: &str) -> std::cmp::Ordering {
    a.to_lowercase().cmp(&b.to_lowercase()).then(a.cmp(b))
}
fn is_trash_name(n: &str) -> Option<(i64, String)> {
    let rest = n.strip_prefix(".deleted-")?;
    let (ms, name) = rest.split_once('-')?;
    if ms.len() < 10 || !ms.chars().all(|c| c.is_ascii_digit()) || !name_ok_trash(name) {
        return None;
    }
    Some((ms.parse().ok()?, name.to_string()))
}
fn name_ok_trash(n: &str) -> bool {
    let l = n.chars().count();
    (1..=64).contains(&l) && n.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-')
}
fn is_hex12(s: &str) -> bool {
    s.len() == 12 && s.chars().all(|c| matches!(c, '0'..='9' | 'a'..='f'))
}

impl Core {
    pub fn from_process(home: PathBuf) -> Core {
        Core::new(home, std::env::vars().collect())
    }

    pub fn new(home: PathBuf, env: HashMap<String, String>) -> Core {
        let j = |a: &Path, b: &str| a.join(b);
        let cfg = env.get("CLAUDE_CONFIG_DIR").filter(|v| !v.is_empty()).cloned();
        let claude_dir = cfg.as_ref().map(PathBuf::from).unwrap_or_else(|| j(&home, ".claude"));
        let claude_state = if cfg.is_some() { j(&claude_dir, ".claude.json") } else { j(&home, ".claude.json") };
        let codex_dir = env.get("CODEX_HOME").filter(|v| !v.is_empty()).map(PathBuf::from).unwrap_or_else(|| j(&home, ".codex"));
        let gemini_dir = j(&home, ".gemini");
        let managed = match env.get("AI_SWITCH_MANAGED") {
            Some(v) if !v.is_empty() => v == "1",
            _ => cfg!(target_os = "macos"),
        };
        let providers = vec![
            Provider {
                id: "claude", label: "Claude Code", bin: "claude", side_env: Some("CLAUDE_CONFIG_DIR"), check: true, managed,
                store: env.get("CSWITCH_STORE").filter(|v| !v.is_empty()).map(PathBuf::from).unwrap_or_else(|| j(&home, ".claude-profiles")),
                files: vec![("credentials.json", j(&claude_dir, ".credentials.json"))],
                required: vec!["credentials.json", "oauthAccount.json"],
            },
            Provider {
                id: "codex", label: "Codex", bin: "codex", side_env: Some("CODEX_HOME"), check: false, managed: false,
                store: j(&home, ".codex-profiles"),
                files: vec![("auth.json", j(&codex_dir, "auth.json"))],
                required: vec!["auth.json", "account.json"],
            },
            Provider {
                id: "gemini", label: "Gemini CLI", bin: "gemini", side_env: None, check: false, managed: false,
                store: j(&home, ".gemini-profiles"),
                files: vec![("oauth_creds.json", j(&gemini_dir, "oauth_creds.json")), ("google_accounts.json", j(&gemini_dir, "google_accounts.json"))],
                required: vec!["oauth_creds.json", "account.json"],
            },
        ];
        Core { home, env, providers, claude_dir, claude_state }
    }

    pub fn provider(&self, id: &str) -> R<&Provider> {
        self.providers.iter().find(|p| p.id == id).ok_or_else(|| fail("badProvider", "Nhà cung cấp không hợp lệ"))
    }
    fn managed(&self, p: &str) -> bool {
        p == "claude" && self.providers[0].managed
    }
    pub fn check_name(&self, n: &str) -> R<()> {
        if name_ok(n) { Ok(()) } else { Err(fail("badName", "Tên chỉ gồm chữ, số, _ . - (tối đa 64 ký tự)")) }
    }
    fn pdir(&self, p: &str, n: &str) -> R<PathBuf> {
        Ok(self.provider(p)?.store.join(n))
    }
    fn touch(&self, d: &Path) {
        let _ = fs::write(d.join(".synced"), now().to_string());
    }
    fn synced_at(&self, d: &Path) -> i64 {
        fs::read_to_string(d.join(".synced")).ok().and_then(|t| t.trim().parse().ok()).unwrap_or(0)
    }

    // ---------- tài khoản đang dùng ----------
    fn codex_account_from(&self, f: &Path) -> Option<Account> {
        if !exists(f) {
            return None;
        }
        let a = read_json(f).ok()?;
        let p = jwt_payload(a.get("tokens").and_then(|t| t.get("id_token")).unwrap_or(&Value::Null));
        if let Some(email) = p.get("email").and_then(|e| e.as_str()) {
            let workspace = a["tokens"]["account_id"].as_str().filter(|s| !s.is_empty())
                .or_else(|| p["https://api.openai.com/auth"]["chatgpt_account_id"].as_str()).unwrap_or(email);
            let id = codex_key(workspace,email);
            let plan = p.get("https://api.openai.com/auth").and_then(|x| x.get("chatgpt_plan_type")).and_then(|x| x.as_str()).unwrap_or("").to_string();
            return Some(Account { id, email: email.into(), plan, raw: json!(workspace) });
        }
        if a.get("OPENAI_API_KEY").map(|k| !k.is_null() && k != "").unwrap_or(false) {
            return Some(Account { id: "api-key".into(), email: "(khoá API)".into(), plan: "api".into(), raw: Value::Null });
        }
        None
    }
    fn account(&self, p: &str) -> Option<Account> {
        match p {
            "claude" => {
                if !exists(&self.claude_state) { return None; }
                let a = read_json(&self.claude_state).ok()?.get("oauthAccount")?.clone();
                let id = a.get("accountUuid")?.as_str().filter(|x| !x.is_empty())?.to_string();
                Some(Account { id: claude_key(&id,&a), email: s(&a, "emailAddress"), plan: s(&a, "planDisplayName"), raw: a })
            }
            "codex" => {
                let f = self.provider("codex").ok()?.files[0].1.clone();
                self.codex_account_from(&f)
            }
            "gemini" => {
                let pr = self.provider("gemini").ok()?;
                let (creds, accts) = (&pr.files[0].1, &pr.files[1].1);
                if !exists(accts) || !exists(creds) { return None; }
                let a = read_json(accts).ok()?;
                let act = a.get("active")?.as_str().filter(|x| !x.is_empty())?.to_string();
                Some(Account { id: act.clone(), email: act, plan: String::new(), raw: Value::Null })
            }
            _ => None,
        }
    }
    pub fn current(&self, p: &str) -> Option<Account> {
        if self.managed(p) { return None; }   // chế độ thư mục riêng: không có "tài khoản chính" do ứng dụng quản lý
        self.account(p)
    }
    fn meta_of(&self, p: &str, d: &Path) -> (Option<String>, String, String) {
        let f = d.join(if p == "claude" { "oauthAccount.json" } else { "account.json" });
        let Ok(m) = read_json(&f) else { return (None, String::new(), String::new()) };
        if p == "claude" {
            (m.get("accountUuid").and_then(|x| x.as_str()).map(|id|claude_key(id,&m)), s(&m, "emailAddress"), s(&m, "planDisplayName"))
        } else {
            let email=s(&m,"email");
            let id=m["id"].as_str().map(|id| if p=="codex" { codex_key(id,&email) } else { id.into() });
            (id,email,s(&m,"plan"))
        }
    }
    pub fn active_profile(&self, p: &str) -> Option<String> {
        if self.managed(p) { return None; }
        let a = self.account(p)?;
        let store = &self.provider(p).ok()?.store;
        for e in fs::read_dir(store).ok()?.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if e.path().is_dir() && !n.starts_with('.') && self.meta_of(p, &e.path()).0.as_deref() == Some(a.id.as_str()) {
                return Some(n);
            }
        }
        None
    }

    // ---------- sức khoẻ đăng nhập (ngoại tuyến) ----------
    fn cred_health(&self, p: &str, d: &Path, live: bool) -> Health {
        let pr = self.provider(p).unwrap();
        let key = match p { "claude" => "credentials.json", "codex" => "auth.json", _ => "oauth_creds.json" };
        let file = if live { pr.files[0].1.clone() } else { d.join(key) };
        let Ok(c) = read_json(&file) else { return health("relogin", if exists(&file) { "corrupt" } else { "missing" }) };
        let o = if p == "claude" { c.get("claudeAiOauth").unwrap_or(&c) } else { &c };
        let (refresh, mut exp): (Option<String>, Option<i64>) = match p {
            "claude" => (o.get("refreshToken").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from), o.get("expiresAt").and_then(|x| x.as_f64()).map(|x| x as i64)),
            "codex" => {
                if c.get("OPENAI_API_KEY").map(|k| !k.is_null() && k != "").unwrap_or(false) && c.get("tokens").is_none() { return health("ok", "apikey"); }
                let r = c.get("tokens").and_then(|t| t.get("refresh_token")).and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from);
                let jp = jwt_payload(c.get("tokens").and_then(|t| t.get("id_token")).unwrap_or(&Value::Null));
                (r, jp.get("exp").and_then(|x| x.as_f64()).map(|x| x as i64 * 1000))
            }
            _ => (c.get("refresh_token").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(String::from), c.get("expiry_date").and_then(|x| x.as_f64()).map(|x| x as i64)),
        };
        if refresh.is_none() { return Health { state: "relogin".into(), reason: "noRefresh".into(), days: None, expires_at: exp }; }
        if p == "claude" {
            if let Some(ex) = H::claude_expiry(&c, now_ms()) {
                if ex.expired { return Health { state: "relogin".into(), reason: "expired".into(), days: None, expires_at: Some(ex.at) }; }
                if ex.days <= H::WARN_DAYS { return Health { state: "check".into(), reason: "expiring".into(), days: Some(ex.days.max(0)), expires_at: Some(ex.at) }; }
                return Health { state: "ok".into(), reason: "ok".into(), days: Some(ex.days), expires_at: Some(ex.at) };
            }
        }
        if !live {
            let at = self.synced_at(d);
            if at > 0 && now() - at > STALE_DAYS * 86400 { return Health { state: "check".into(), reason: "stale".into(), days: Some((now() - at) / 86400), expires_at: exp.take() }; }
        }
        Health { state: "ok".into(), reason: "ok".into(), days: None, expires_at: exp }
    }
    fn read_check(&self, d: &Path) -> Option<Value> {
        let c = read_json(&d.join(".check.json")).ok()?;
        if c.get("state").is_some() { Some(c) } else { None }
    }

    // ---------- đồng bộ ngược token xoay từ thư mục riêng ----------
    fn side_cred_file(&self, p: &str, d: &Path) -> Option<PathBuf> {
        match p { "claude" => Some(d.join("side").join(".credentials.json")), "codex" => Some(d.join("side").join("auth.json")), _ => None }
    }
    fn prof_cred_file(&self, p: &str, d: &Path) -> PathBuf {
        d.join(match p { "claude" => "credentials.json", "codex" => "auth.json", _ => "oauth_creds.json" })
    }
    fn cred_valid(&self, p: &str, f: &Path) -> bool {
        let Ok(x) = read_json(f) else { return false };
        match p {
            "claude" => x.get("claudeAiOauth").and_then(|o| o.get("refreshToken")).map(|t| t.as_str().map(|s| !s.is_empty()).unwrap_or(false)).unwrap_or(false),
            "codex" => x.get("tokens").and_then(|t| t.get("refresh_token")).and_then(|t| t.as_str()).map(|s| !s.is_empty()).unwrap_or(false) || x.get("OPENAI_API_KEY").map(|k| !k.is_null() && k != "").unwrap_or(false),
            _ => false,
        }
    }
    /// Chỉ chép khi file ở side mới hơn, hợp lệ (còn refresh token) và khác nội dung.
    pub fn sync_from_side(&self, p: &str, name: &str) -> bool {
        if self.managed(p) { return false; }
        let Ok(d) = self.pdir(p, name) else { return false };
        let Some(sf) = self.side_cred_file(p, &d) else { return false };
        let pf = self.prof_cred_file(p, &d);
        if !exists(&sf) || !exists(&pf) { return false; }
        match (mtime(&sf), mtime(&pf)) { (Some(a), Some(b)) if a > b => {} _ => return false }
        if !self.cred_valid(p, &sf) { return false; }
        let (Ok(a), Ok(b)) = (fs::read(&sf), fs::read(&pf)) else { return false };
        if a == b { return false; }
        if copy_file(&sf, &pf).is_err() { return false; }
        self.touch(&d);
        true
    }

    // ---------- siêu dữ liệu ứng dụng (.meta.json) ----------
    pub fn read_app_meta(&self, d: &Path) -> Map<String, Value> {
        match read_json(&d.join(".meta.json")) { Ok(Value::Object(m)) => m, _ => Map::new() }
    }
    fn write_app_meta(&self, d: &Path, m: &Map<String, Value>) -> R<()> {
        write_atomic(&d.join(".meta.json"), serde_json::to_string(m)?.as_bytes())
    }
    pub fn set_app_meta(&self, p: &str, name: &str, patch: &Value) -> R<Value> {
        self.check_name(name)?;
        let d = self.pdir(p, name)?;
        if !exists(&d) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); }
        let mut m = self.read_app_meta(&d);
        if let Some(v) = patch.get("label") {
            let t = v.as_str().unwrap_or("").trim().to_string();
            if t.chars().count() > 40 { return Err(fail_p("badMeta", "Nhãn tối đa 40 ký tự", json!({"max": 40}))); }
            if t.is_empty() { m.remove("label"); } else { m.insert("label".into(), json!(t)); }
        }
        if let Some(v) = patch.get("note") {
            let t = v.as_str().unwrap_or("").trim().to_string();
            if t.chars().count() > 200 { return Err(fail_p("badMeta", "Ghi chú tối đa 200 ký tự", json!({"max": 200}))); }
            if t.is_empty() { m.remove("note"); } else { m.insert("note".into(), json!(t)); }
        }
        if let Some(v) = patch.get("pinned") {
            if v.as_bool().unwrap_or(false) || v.as_i64().unwrap_or(0) != 0 { m.insert("pinned".into(), json!(true)); } else { m.remove("pinned"); }
        }
        if let Some(v) = patch.get("dir") {
            let t = v.as_str().unwrap_or("").trim().to_string();
            if t.is_empty() { m.remove("dir"); } else {
                let pb = Path::new(&t);
                if !(t.chars().count() <= 400 && pb.is_absolute() && pb.is_dir()) { return Err(fail("badDir", "Thư mục không tồn tại hoặc không phải đường dẫn đầy đủ")); }
                m.insert("dir".into(), json!(t));
            }
        }
        self.write_app_meta(&d, &m)?;
        Ok(json!({"name": name}))
    }
    fn mark_used(&self, p: &str, name: &str) {
        if let Ok(d) = self.pdir(p, name) {
            let mut m = self.read_app_meta(&d);
            m.insert("lastUsed".into(), json!(now()));
            let _ = self.write_app_meta(&d, &m);
        }
    }

    // ---------- liệt kê ----------
    pub fn list(&self, p: &str) -> R<Vec<Entry>> {
        if self.managed(p) { return self.list_managed(); }
        let pr = self.provider(p)?;
        let act = self.active_profile(p);
        let mut out = vec![];
        if let Ok(rd) = fs::read_dir(&pr.store) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().into_owned();
                if !e.path().is_dir() || n.starts_with('.') { continue; }
                let _ = self.sync_from_side(p, &n);   // không chặn việc liệt kê
                if p == "codex" { self.pull_codex_usage(&n, Some(&n) == act.as_ref()); }
                let d = e.path();
                let (id, email, plan) = self.meta_of(p, &d);
                let mut h = self.cred_health(p, &d, Some(&n) == act.as_ref());
                let ck = self.read_check(&d);
                let ck_ok = ck.as_ref().map(|c| c.get("at").and_then(|x| x.as_i64()).unwrap_or(0) >= self.synced_at(&d) && now() - c.get("at").and_then(|x| x.as_i64()).unwrap_or(0) < 24 * 3600).unwrap_or(false);
                if let (true, Some(c)) = (ck_ok, &ck) {
                    let st = c.get("state").and_then(|x| x.as_str()).unwrap_or("");
                    if st == "relogin" && h.state != "relogin" { h = health("relogin", "rejected"); }
                    else if st == "ok" && h.state == "check" && h.reason == "stale" { h = health("ok", "ok"); }
                }
                let am = self.read_app_meta(&d);
                out.push(Entry {
                    name: n.clone(), label: am.get("label").and_then(|x| x.as_str()).unwrap_or("").into(), note: am.get("note").and_then(|x| x.as_str()).unwrap_or("").into(),
                    pinned: am.get("pinned").and_then(|x| x.as_bool()).unwrap_or(false), dir: am.get("dir").and_then(|x| x.as_str()).unwrap_or("").into(),
                    last_used: am.get("lastUsed").and_then(|x| x.as_i64()), health: h,
                    check: ck.map(|c| json!({"state": c.get("state"), "reason": c.get("reason"), "at": c.get("at")})),
                    id, email, plan, active: Some(&n) == act.as_ref(), synced_at: self.synced_at(&d), has_side: pr.side_env.is_some(), limited: self.limited_age(p, &n), usage: self.read_usage(p, &n), use_first: false, in_use: false,
                });
            }
        }
        out.sort_by(|a, b| name_cmp(&a.name, &b.name));
        usage::mark_use_first(&mut out, false);
        Ok(out)
    }

    /// Nhóm các profile cùng một tài khoản. Giữ bản đang dùng, nếu không thì bản lưu mới nhất.
    pub fn dup_plan(&self, p: &str) -> R<Vec<(String, String, Vec<String>)>> {
        let mut groups: Vec<(String, Vec<Entry>)> = vec![];
        for e in self.list(p)? {
            if let Some(id) = e.id.clone() {
                match groups.iter_mut().find(|g| g.0 == id) { Some(g) => g.1.push(e), None => groups.push((id, vec![e])) }
            }
        }
        let mut plan = vec![];
        for (_, mut g) in groups {
            if g.len() < 2 { continue; }
            g.sort_by(|x, y| y.active.cmp(&x.active).then(y.synced_at.cmp(&x.synced_at)).then(name_cmp(&x.name, &y.name)));
            let keep = g[0].clone();
            plan.push((keep.name.clone(), keep.email.clone(), g[1..].iter().map(|x| x.name.clone()).collect()));
        }
        Ok(plan)
    }
    pub fn dedupe(&self, p: &str) -> R<Vec<String>> {
        let mut removed = vec![];
        for (_, _, rm) in self.dup_plan(p)? {
            for n in rm { self.remove_profile_dir(p, &n)?; removed.push(n); }
        }
        Ok(removed)
    }

    fn write_meta(&self, p: &str, d: &Path, a: &Account) -> R<()> {
        if p == "claude" { write_atomic(&d.join("oauthAccount.json"), serde_json::to_string_pretty(&a.raw)?.as_bytes()) }
        else { write_atomic(&d.join("account.json"), json!({"id": a.raw.as_str().unwrap_or(&a.id), "email": a.email, "plan": a.plan}).to_string().as_bytes()) }
    }

    // ---------- thùng rác có hạn ----------
    fn trash_purge(&self, p: &str, force: bool) {
        let Ok(pr) = self.provider(p) else { return };
        let Ok(rd) = fs::read_dir(&pr.store) else { return };
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            let Some((ms, _)) = is_trash_name(&n) else { continue };
            if !e.path().is_dir() { continue; }
            if force || now_ms() - ms > TRASH_KEEP_SEC * 1000 {
                if self.managed(p) {
                    if let Some(cid) = self.read_app_meta(&e.path()).get("cfg").and_then(|x| x.as_str()).map(String::from) {
                        if !self.cfg_in_use(&cid) { self.drop_cfg(&cid); }
                    }
                }
                let _ = fs::remove_dir_all(e.path());
            }
        }
    }
    pub fn trash_list(&self, p: &str) -> R<Vec<TrashItem>> {
        self.trash_purge(p, false);
        let pr = self.provider(p)?;
        let mut out = vec![];
        if let Ok(rd) = fs::read_dir(&pr.store) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().into_owned();
                let Some((ms, name)) = is_trash_name(&n) else { continue };
                if !e.path().is_dir() { continue; }
                let (_, email, _) = if self.managed(p) { (None, s(&read_json(&e.path().join("identity.json")).unwrap_or(json!({})), "email"), String::new()) } else { self.meta_of(p, &e.path()) };
                out.push(TrashItem { id: n, name, email, at: ms / 1000, expires_at: ms / 1000 + TRASH_KEEP_SEC, ms });
            }
        }
        out.sort_by(|a, b| b.ms.cmp(&a.ms).then(a.id.cmp(&b.id)));
        Ok(out)
    }
    pub fn trash_restore(&self, p: &str, id: &str) -> R<String> {
        let Some((_, name)) = is_trash_name(id) else { return Err(fail("badSession", "Mã khôi phục không hợp lệ")) };
        let src = self.provider(p)?.store.join(id);
        if !exists(&src) { return Err(fail("gone", "Bản đã xoá không còn nữa (đã quá hạn giữ lại).")); }
        if exists(&self.pdir(p, &name)?) { return Err(fail_p("exists", format!("Profile '{name}' đã tồn tại"), json!({"name": name}))); }
        fs::rename(src, self.pdir(p, &name)?)?;
        Ok(name)
    }
    fn remove_profile_dir(&self, p: &str, name: &str) -> R<()> {
        let d = self.pdir(p, name)?;
        let store = &self.provider(p)?.store;
        let mut ts = now_ms();
        while exists(&store.join(format!(".deleted-{ts}-{name}"))) { ts += 1; }
        match fs::rename(&d, store.join(format!(".deleted-{ts}-{name}"))) {
            Ok(()) => Ok(()),
            Err(e) if matches!(e.kind(), std::io::ErrorKind::PermissionDenied) || e.raw_os_error() == Some(32) || e.raw_os_error() == Some(5) =>
                Err(fail_p("inUse", format!("Profile '{name}' đang được một cửa sổ khác sử dụng. Hãy đóng cửa sổ đó rồi thử lại."), json!({"name": name}))),
            Err(e) => Err(e.into()),
        }
    }

    // ---------- lưu / chuyển / đồng bộ / đổi tên / xoá ----------
    fn no_swap() -> Fail {
        fail("macManaged", "Chế độ thư mục riêng không đổi tài khoản chính của máy. Hãy dùng \"Mở tài khoản này\" (aisw run).")
    }
    pub fn save(&self, p: &str, name: &str) -> R<String> {
        if self.managed(p) { return Err(Self::no_swap()); }
        self.check_name(name)?;
        let pr = self.provider(p)?;
        let a = self.account(p).ok_or_else(|| fail_p("notLoggedIn", format!("Chưa đăng nhập {} trên máy này. Hãy đăng nhập bằng CLI trước.", pr.label), json!({"label": pr.label})))?;
        for e in self.list(p)? {
            let same = same_saved_account(p,e.id.as_deref(),&e.email,&a);
            if same && e.name != name { return Err(fail_p("alreadySaved", format!("Tài khoản này đã được lưu thành '{}'.", e.name), json!({"name": e.name}))); }
        }
        let d = self.pdir(p, name)?;
        for (pf, src) in &pr.files { if exists(src) { copy_file(src, &d.join(pf))?; } }
        self.write_meta(p, &d, &a)?;
        self.touch(&d);
        Ok(name.into())
    }
    pub fn use_profile(&self, p: &str, name: &str) -> R<Option<Account>> {
        if self.managed(p) { return Err(Self::no_swap()); }
        self.check_name(name)?;
        let pr = self.provider(p)?;
        let d = self.pdir(p, name)?;
        for r in &pr.required { if !exists(&d.join(r)) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); } }
        let _ = self.sync_from_side(p, name);
        // 1) ghi ngược token mới nhất vào profile đang active (refresh token có thể đã xoay)
        if let Some(act) = self.active_profile(p) {
            let ad = self.pdir(p, &act)?;
            for (pf, src) in &pr.files { if exists(src) { copy_file(src, &ad.join(pf))?; } }
            self.touch(&ad);
        }
        // 2) áp profile đích
        for (pf, dst) in &pr.files { let src = d.join(pf); if exists(&src) { copy_file(&src, dst)?; } }
        if p == "claude" {
            let acc = read_json(&d.join("oauthAccount.json"))?;
            let mut st = json!({"hasCompletedOnboarding": true});
            if exists(&self.claude_state) {
                st = read_json(&self.claude_state)?;
                let _ = fs::copy(&self.claude_state, format!("{}.cswitch.bak", self.claude_state.display()));
            }
            st["oauthAccount"] = acc;
            write_atomic(&self.claude_state, serde_json::to_string_pretty(&st)?.as_bytes())?;
        }
        self.mark_used(p, name);
        Ok(self.current(p))
    }
    /// Trả (hành động, tên): skipped | updated | created.
    pub fn sync(&self, p: &str) -> R<(&'static str, Option<String>)> {
        if self.managed(p) { return Err(Self::no_swap()); }
        let pr = self.provider(p)?;
        let Some(a) = self.account(p) else { return Ok(("skipped", None)) };
        if let Some(act) = self.active_profile(p) {
            let d = self.pdir(p, &act)?;
            for (pf, src) in &pr.files { if exists(src) { copy_file(src, &d.join(pf))?; } }
            self.write_meta(p, &d, &a)?;
            self.touch(&d);
            return Ok(("updated", Some(act)));
        }
        let local = if a.email.is_empty() { "account" } else { a.email.split('@').next().unwrap_or("account") };
        let mut base: String = local.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-' { c } else { '_' }).collect();
        if base.is_empty() { base = "account".into(); }
        let (mut n, mut i) = (base.clone(), 2);
        while exists(&self.pdir(p, &n)?) { n = format!("{base}-{i}"); i += 1; }
        self.save(p, &n)?;
        Ok(("created", Some(n)))
    }
    pub fn rename(&self, p: &str, a: &str, b: &str) -> R<String> {
        self.check_name(a)?;
        self.check_name(b)?;
        if !exists(&self.pdir(p, a)?) { return Err(fail_p("noProfile", format!("Không có profile '{a}'"), json!({"name": a}))); }
        if exists(&self.pdir(p, b)?) { return Err(fail_p("exists", format!("Profile '{b}' đã tồn tại"), json!({"name": b}))); }
        match fs::rename(self.pdir(p, a)?, self.pdir(p, b)?) {
            Ok(()) => Ok(b.into()),
            Err(e) if matches!(e.kind(), std::io::ErrorKind::PermissionDenied) || e.raw_os_error() == Some(32) => Err(fail_p("inUse", format!("Profile '{a}' đang được một cửa sổ khác sử dụng. Hãy đóng cửa sổ đó rồi thử lại."), json!({"name": a}))),
            Err(e) => Err(e.into()),
        }
    }
    pub fn remove(&self, p: &str, name: &str) -> R<()> {
        self.check_name(name)?;
        if !exists(&self.pdir(p, name)?) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); }
        self.remove_profile_dir(p, name)
    }

    /// Thư mục config riêng để chạy song song (claude, codex).
    pub fn side(&self, p: &str, name: &str) -> R<PathBuf> {
        self.check_name(name)?;
        let pr = self.provider(p)?;
        if pr.side_env.is_none() { return Err(fail_p("noParallel", format!("{} chưa hỗ trợ chạy song song", pr.label), json!({"label": pr.label}))); }
        let d = self.pdir(p, name)?;
        if !exists(&d) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); }
        if self.managed(p) {
            let id = self.cfg_id_of(name).ok_or_else(|| fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name})))?;
            let c = self.cfg_path(&id)?;
            fs::create_dir_all(&c)?;
            self.mirror_live(&c);
            self.mark_used(p, name);
            return Ok(c);
        }
        let _ = self.sync_from_side(p, name);
        let sd = d.join("side");
        if p == "claude" {
            let (sc, pc) = (sd.join(".credentials.json"), d.join("credentials.json"));
            if !exists(&sc) {
                let acc = read_json(&d.join("oauthAccount.json"))?;
                let mut st = if exists(&self.claude_state) { read_json(&self.claude_state)? } else { json!({"hasCompletedOnboarding": true}) };
                st["oauthAccount"] = acc;
                write_atomic(&sd.join(".claude.json"), serde_json::to_string_pretty(&st)?.as_bytes())?;
                let ms = self.claude_dir.join("settings.json");
                if exists(&ms) { copy_file(&ms, &sd.join("settings.json"))?; }
                copy_file(&pc, &sc)?;
            } else { if mtime(&pc) > mtime(&sc) { copy_file(&pc, &sc)?; } self.mirror_live(&sd); }
        } else {
            let sa = sd.join("auth.json");
            if !exists(&sa) { copy_file(&d.join("auth.json"), &sa)?; }
        }
        self.mark_used(p, name);
        Ok(sd)
    }

    // ======== Chế độ thư mục riêng (managed) ========
    // Bố cục: <store>/<tên>/{.meta.json (cfg: mã), identity.json}; thư mục cấu hình thật ở <store>/.cfg/<mã>, KHÔNG bao giờ đổi tên/di chuyển.
    fn cfg_root(&self) -> PathBuf { self.providers[0].store.join(".cfg") }
    fn cfg_path(&self, id: &str) -> R<PathBuf> {
        if !is_hex12(id) { return Err(fail("badSession", "Mã thư mục không hợp lệ")); }
        Ok(self.cfg_root().join(id))
    }
    fn cfg_id_of(&self, name: &str) -> Option<String> {
        let d = self.pdir("claude", name).ok()?;
        self.read_app_meta(&d).get("cfg").and_then(|x| x.as_str()).filter(|x| is_hex12(x)).map(String::from)
    }
    fn claude_resolved(&self) -> Option<crate::exec::Resolved> {
        resolve_bin("claude", "claude", &self.env)
    }
    fn claude_run_env(&self, cfg: &Path) -> HashMap<String, String> {
        let mut e = H::clean_env(&self.env); // làm sạch TRƯỚC rồi mới đặt CLAUDE_CONFIG_DIR
        e.insert("CLAUDE_CONFIG_DIR".into(), cfg.to_string_lossy().into_owned());
        e
    }
    /// Hỏi CLI ai đang đăng nhập trong thư mục cấu hình này. Không đọc token. None nếu không chạy được CLI.
    fn status_of(&self, cfg: &Path, timeout_ms: u64) -> Option<Value> {
        let r = self.claude_resolved()?;
        let res = run_cli(&r, &["auth".into(), "status".into(), "--json".into()], &self.claude_run_env(cfg), &std::env::temp_dir(), timeout_ms);
        if res.error.is_some() || res.timed_out { return None; }
        let v: Value = serde_json::from_str(res.stdout.trim()).ok()?;
        if v.is_object() { Some(v) } else { None }
    }
    fn identity_from(x: &Value) -> Value {
        let mut exp: Option<f64> = x.get("loginExpiresAt").and_then(|v| v.as_f64());
        if exp.is_none() { exp = x.get("loginExpiresAt").and_then(|v| v.as_str()).and_then(parse_iso_ms); }
        if let Some(e) = exp.as_mut() { if *e < 1e12 { *e *= 1000.0; } }
        let plan = { let a = s(x, "subscriptionType"); if a.is_empty() { s(x, "planTier") } else { a } };
        json!({
            "loggedIn": x.get("loggedIn").and_then(|v| v.as_bool()) == Some(true),
            "email": s(x, "email"),
            "plan": plan,
            "org": s(x, "orgName"), "orgId": s(x,"orgId"),
            "expiresAt": exp.map(|e| json!(e as i64)).unwrap_or(Value::Null),
            "at": now(),
        })
    }
    fn read_identity(&self, d: &Path) -> Option<Value> { read_json(&d.join("identity.json")).ok() }
    pub fn refresh_identity(&self, name: &str) -> R<Option<Value>> {
        self.check_name(name)?;
        let id = self.cfg_id_of(name).ok_or_else(|| fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name})))?;
        let d = self.pdir("claude", name)?;
        let Some(x) = self.status_of(&self.cfg_path(&id)?, 15000) else { return Ok(self.read_identity(&d)) };
        let ident = Self::identity_from(&x);
        write_atomic(&d.join("identity.json"), ident.to_string().as_bytes())?;
        Ok(Some(ident))
    }
    /// Làm mới danh tính của mọi profile (bỏ qua bản còn mới dưới max_age_sec). Gọi trước khi liệt kê.
    pub fn refresh_all(&self, max_age_sec: i64) {
        if !self.providers[0].managed { return; }
        let Ok(rd) = fs::read_dir(&self.providers[0].store) else { return };
        let mut names = vec![];
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if !e.path().is_dir() || n.starts_with('.') || self.cfg_id_of(&n).is_none() { continue; }
            let stale = match self.read_identity(&e.path()) { Some(i) => now() - i.get("at").and_then(|x| x.as_i64()).unwrap_or(0) >= max_age_sec, None => true };
            if stale { names.push(n); }
        }
        std::thread::scope(|sc| {
            for chunk in names.chunks(3) {
                let hs: Vec<_> = chunk.iter().map(|n| sc.spawn(move || { let _ = self.refresh_identity(n); })).collect();
                for h in hs { let _ = h.join(); }
            }
        });
    }
    fn identity_health(i: Option<&Value>) -> Health {
        let Some(i) = i else { return health("check", "unknown") };
        if i.get("loggedIn").and_then(|x| x.as_bool()) != Some(true) { return health("relogin", "loggedOut"); }
        if let Some(exp) = i.get("expiresAt").and_then(|x| x.as_i64()) {
            let days = (exp - now_ms()).div_euclid(86_400_000);
            if exp <= now_ms() { return Health { state: "relogin".into(), reason: "expired".into(), days: None, expires_at: Some(exp) }; }
            if days <= H::WARN_DAYS { return Health { state: "check".into(), reason: "expiring".into(), days: Some(days.max(0)), expires_at: Some(exp) }; }
            return Health { state: "ok".into(), reason: "ok".into(), days: Some(days), expires_at: Some(exp) };
        }
        health("ok", "ok")
    }
    fn list_managed(&self) -> R<Vec<Entry>> {
        let store = &self.providers[0].store;
        let mut out = vec![];
        let Ok(rd) = fs::read_dir(store) else { return Ok(out) };
        for e in rd.flatten() {
            let n = e.file_name().to_string_lossy().into_owned();
            if !e.path().is_dir() || n.starts_with('.') { continue; }
            let d = e.path();
            let am = self.read_app_meta(&d);
            if !am.contains_key("cfg") { continue; }
            let ident = self.read_identity(&d);
            let mut h = Self::identity_health(ident.as_ref());
            let ck = self.read_check(&d);
            let iat = ident.as_ref().and_then(|i| i.get("at")).and_then(|x| x.as_i64()).unwrap_or(0);
            let ck_ok = ck.as_ref().map(|c| { let at = c.get("at").and_then(|x| x.as_i64()).unwrap_or(0); now() - at < 24 * 3600 && at >= iat - 3600 }).unwrap_or(false);
            if ck_ok && ck.as_ref().and_then(|c| c.get("state")).and_then(|x| x.as_str()) == Some("relogin") && h.state != "relogin" { h = health("relogin", "rejected"); }
            let email = ident.as_ref().map(|i| s(i, "email")).unwrap_or_default();
            let (lim, usage) = (self.limited_age("claude", &n), self.read_usage("claude", &n));
            out.push(Entry {
                name: n, label: am.get("label").and_then(|x| x.as_str()).unwrap_or("").into(), note: am.get("note").and_then(|x| x.as_str()).unwrap_or("").into(),
                pinned: am.get("pinned").and_then(|x| x.as_bool()).unwrap_or(false), dir: am.get("dir").and_then(|x| x.as_str()).unwrap_or("").into(),
                last_used: am.get("lastUsed").and_then(|x| x.as_i64()), health: h,
                check: ck.map(|c| json!({"state": c.get("state"), "reason": c.get("reason"), "at": c.get("at")})),
                id: if email.is_empty() { None } else { Some(claude_key(&email.to_lowercase(),ident.as_ref().unwrap_or(&Value::Null))) }, email,
                plan: ident.as_ref().map(|i| s(i, "plan")).unwrap_or_default(), active: false, synced_at: iat, has_side: true, limited: lim, usage, use_first: false, in_use: false,
            });
        }
        out.sort_by(|a, b| name_cmp(&a.name, &b.name));
        usage::mark_use_first(&mut out, true);
        Ok(out)
    }
    /// Đăng xuất bằng CLI (xoá mục Keychain nếu có) rồi xoá thư mục cấu hình. Cố gắng hết sức, không chặn.
    fn drop_cfg(&self, id: &str) {
        if !is_hex12(id) { return; }
        let dir = self.cfg_root().join(id);
        if let Some(r) = self.claude_resolved() {
            let _ = run_cli(&r, &["auth".into(), "logout".into()], &self.claude_run_env(&dir), &std::env::temp_dir(), 8000);
        }
        let _ = fs::remove_dir_all(&dir);
    }
    fn cfg_in_use(&self, id: &str) -> bool {
        let Ok(rd) = fs::read_dir(&self.providers[0].store) else { return false };
        rd.flatten().any(|e| { let n = e.file_name().to_string_lossy().into_owned(); e.path().is_dir() && !n.starts_with('.') && self.read_app_meta(&e.path()).get("cfg").and_then(|x| x.as_str()) == Some(id) })
    }

    // ---------- đăng nhập tài khoản mới trong thư mục tạm ----------
    fn pending_root(&self, p: &str) -> R<PathBuf> { Ok(self.provider(p)?.store.join(".pending")) }
    fn pending_dir(&self, p: &str, id: &str) -> R<PathBuf> {
        if !is_hex12(id) { return Err(fail("badSession", "Mã phiên đăng nhập không hợp lệ")); }
        if self.managed(p) { Ok(self.cfg_root().join(id)) } else { Ok(self.pending_root(p)?.join(id)) }
    }
    pub fn pending_start(&self, p: &str) -> R<(String, PathBuf)> {
        let pr = self.provider(p)?;
        if pr.side_env.is_none() { return Err(fail_p("noOwnLogin", format!("{} chưa hỗ trợ đăng nhập riêng trong ứng dụng", pr.label), json!({"label": pr.label}))); }
        let id = rand_hex(6);
        let d = self.pending_dir(p, &id)?;
        fs::create_dir_all(&d)?;
        #[cfg(unix)]
        { use std::os::unix::fs::PermissionsExt; let _ = fs::set_permissions(&d, fs::Permissions::from_mode(0o700)); }
        Ok((id, d))
    }
    fn pending_account(&self, p: &str, id: &str) -> R<Option<Account>> {
        let d = self.pending_dir(p, id)?;
        if !exists(&d) { return Ok(None); }
        if p == "claude" {
            let (c, st) = (d.join(".credentials.json"), d.join(".claude.json"));
            if !exists(&c) || !exists(&st) { return Ok(None); }
            let a = read_json(&st)?.get("oauthAccount").cloned().unwrap_or(Value::Null);
            return Ok(a.get("accountUuid").and_then(|x| x.as_str()).filter(|x| !x.is_empty()).map(|id| Account { id: claude_key(id,&a), email: s(&a, "emailAddress"), plan: s(&a, "planDisplayName"), raw: a.clone() }));
        }
        Ok(self.codex_account_from(&d.join("auth.json")))
    }
    /// (email, gói) của đăng nhập mới, hoặc None nếu chưa hoàn tất.
    pub fn pending_status(&self, p: &str, id: &str) -> R<Option<(String, String)>> {
        if self.managed(p) {
            let d = self.pending_dir(p, id)?;
            if !exists(&d) { return Ok(None); }
            let Some(x) = self.status_of(&d, 15000) else { return Ok(None) };
            if x.get("loggedIn").and_then(|v| v.as_bool()) != Some(true) || s(&x, "email").is_empty() { return Ok(None); }
            let plan = { let a = s(&x, "subscriptionType"); if a.is_empty() { s(&x, "planTier") } else { a } };
            return Ok(Some((s(&x, "email"), plan)));
        }
        Ok(self.pending_account(p, id)?.map(|a| (a.email, a.plan)))
    }
    pub fn pending_cancel(&self, p: &str, id: &str) -> R<()> {
        if self.managed(p) {
            if !self.cfg_in_use(id) && is_hex12(id) { self.drop_cfg(id); }   // đã gắn với một profile thì giữ lại
            return Ok(());
        }
        let _ = fs::remove_dir_all(self.pending_dir(p, id)?);
        Ok(())
    }
    /// Trả (tên, email).
    pub fn pending_save(&self, p: &str, id: &str, name: &str, relogin: bool) -> R<(String, String)> {
        if self.managed(p) { return self.pending_save_managed(id, name, relogin); }
        self.check_name(name)?;
        let a = self.pending_account(p, id)?.ok_or_else(|| fail("noNewLogin", "Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở."))?;
        let credf = if p == "claude" { ".credentials.json" } else { "auth.json" };
        let proff = if p == "claude" { "credentials.json" } else { "auth.json" };
        if relogin {
            let d0 = self.pdir(p, name)?;
            if !exists(&d0) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); }
            let old = self.meta_of(p, &d0);
            if old.0.as_deref() != Some(a.id.as_str()) { return Err(fail_p("wrongAccount", format!("Bạn đã đăng nhập tài khoản khác ({}). Hãy đăng nhập đúng tài khoản {}.", a.email, old.1), json!({"got": a.email, "want": old.1}))); }
            copy_file(&self.pending_dir(p, id)?.join(credf), &d0.join(proff))?;
            self.write_meta(p, &d0, &a)?;
            self.touch(&d0);
            let _ = fs::remove_file(d0.join(".check.json"));
            self.pending_cancel(p, id)?;
            return Ok((name.into(), a.email));
        }
        for e in self.list(p)? {
            let m = self.meta_of(p, &self.pdir(p, &e.name)?);
            if same_saved_account(p,m.0.as_deref(),&m.1,&a) {
                return Err(fail_p("alreadySaved", format!("Tài khoản này đã được lưu thành '{}'.", e.name), json!({"name": e.name})));
            }
        }
        let d = self.pdir(p, name)?;
        if exists(&d) { return Err(fail_p("exists", format!("Profile '{name}' đã tồn tại"), json!({"name": name}))); }
        copy_file(&self.pending_dir(p, id)?.join(credf), &d.join(proff))?;
        self.write_meta(p, &d, &a)?;
        self.touch(&d);
        self.pending_cancel(p, id)?;   // xoá thư mục tạm có chứa token
        Ok((name.into(), a.email))
    }
    fn pending_save_managed(&self, id: &str, name: &str, relogin: bool) -> R<(String, String)> {
        self.check_name(name)?;
        let d = self.pending_dir("claude", id)?;
        let x = if exists(&d) { self.status_of(&d, 15000) } else { None };
        let Some(x) = x.filter(|x| x.get("loggedIn").and_then(|v| v.as_bool()) == Some(true) && !s(x, "email").is_empty()) else {
            return Err(fail("noNewLogin", "Chưa thấy đăng nhập mới. Hãy hoàn tất đăng nhập ở cửa sổ đã mở."));
        };
        let ident = Self::identity_from(&x);
        let email = s(&x, "email");
        let key = claude_key(&email.to_lowercase(),&ident);
        if relogin {
            let d0 = self.pdir("claude", name)?;
            if !exists(&d0) { return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name}))); }
            let old = self.read_identity(&d0).unwrap_or(json!({}));
            let oe = s(&old, "email");
            let same = if s(&old, "orgId").is_empty() { oe.eq_ignore_ascii_case(&email) } else { claude_key(&oe.to_lowercase(),&old) == key };   // bản lưu cũ chưa có mã tổ chức: so email
            if !oe.is_empty() && !same { return Err(fail_p("wrongAccount", format!("Bạn đã đăng nhập tài khoản khác ({email}). Hãy đăng nhập đúng tài khoản {oe}."), json!({"got": email, "want": oe}))); }
            let mut am = self.read_app_meta(&d0);
            let old_cfg = am.get("cfg").and_then(|x| x.as_str()).map(String::from);
            am.insert("cfg".into(), json!(id));
            self.write_app_meta(&d0, &am)?;
            write_atomic(&d0.join("identity.json"), ident.to_string().as_bytes())?;
            let _ = fs::remove_file(d0.join(".check.json"));
            if let Some(oc) = old_cfg { if oc != id { self.drop_cfg(&oc); } }
            return Ok((name.into(), email));
        }
        for e in self.list_managed()? {
            if e.id.as_deref() == Some(key.as_str()) { return Err(fail_p("alreadySaved", format!("Tài khoản này đã được lưu thành '{}'.", e.name), json!({"name": e.name}))); }
        }
        let d1 = self.pdir("claude", name)?;
        if exists(&d1) { return Err(fail_p("exists", format!("Profile '{name}' đã tồn tại"), json!({"name": name}))); }
        fs::create_dir_all(&d1)?;
        let mut m = Map::new();
        m.insert("cfg".into(), json!(id));
        self.write_app_meta(&d1, &m)?;
        write_atomic(&d1.join("identity.json"), ident.to_string().as_bytes())?;
        self.touch(&d1);
        Ok((name.into(), email))
    }

    /// Dọn thư mục đăng nhập dở dang quá 24 giờ và bản đã xoá quá hạn.
    pub fn pending_sweep(&self) {
        if let Ok(rd) = fs::read_dir(std::env::temp_dir()) {
            for e in rd.flatten() {
                let n = e.file_name().to_string_lossy().into_owned();
                if e.path().is_dir() && (n.starts_with("aisw-chk-") || n.starts_with("aisw-cwd-")) {
                    if let Some(t) = mtime(&e.path()) { if t.elapsed().map(|d| d.as_secs() > 600).unwrap_or(false) { let _ = fs::remove_dir_all(e.path()); } }
                }
            }
        }
        for pr in &self.providers {
            if let Ok(rd) = fs::read_dir(&pr.store) {
                for e in rd.flatten() {
                    let n = e.file_name().to_string_lossy().into_owned();
                    if e.path().is_dir() && n.starts_with(".trash-") { let _ = fs::remove_dir_all(e.path()); }
                }
            }
            self.trash_purge(pr.id, false);
            if let Ok(rd) = fs::read_dir(pr.store.join(".pending")) {
                for e in rd.flatten() {
                    if let Some(t) = mtime(&e.path()) { if t.elapsed().map(|d| d.as_secs() > 24 * 3600).unwrap_or(false) { let _ = fs::remove_dir_all(e.path()); } }
                }
            }
        }
    }

    // ---------- kiểm tra thật bằng một prompt ngắn ----------
    /// Trả (trạng thái, lý do). Ghi vào <profile>/.check.json. Không bao giờ trả nội dung trả lời hay token.
    pub fn health_check(&self, p: &str, name: &str, model: Option<&str>, timeout_ms: u64) -> R<(String, String)> {
        self.check_name(name)?;
        if p != "claude" { return Err(fail("noCheck", "Kiểm tra thật hiện chỉ hỗ trợ Claude Code")); }
        let d = self.pdir(p, name)?;
        let managed = self.managed(p);
        let mid = if managed { self.cfg_id_of(name) } else { None };
        if if managed { mid.is_none() } else { !exists(&d.join("credentials.json")) } {
            return Err(fail_p("noProfile", format!("Không có profile '{name}'"), json!({"name": name})));
        }
        if !managed { let _ = self.sync_from_side(p, name); }
        if CHECKING.swap(true, Ordering::SeqCst) { return Err(fail("checkBusy", "Đang kiểm tra một tài khoản khác, hãy đợi xong.")); }
        struct Guard(Vec<PathBuf>);
        impl Drop for Guard { fn drop(&mut self) { CHECKING.store(false, Ordering::SeqCst); for x in &self.0 { let _ = fs::remove_dir_all(x); } } }
        let mut guard = Guard(vec![]);
        let resolved = self.claude_resolved();
        let args = H::check_args(model.unwrap_or("haiku"));
        let active = if managed { false } else { self.active_profile(p).as_deref() == Some(name) };
        let mut run_env = H::clean_env(&self.env);
        let cwd = mkdtemp("aisw-cwd-")?;
        guard.0.push(cwd.clone());
        let mut tmp: Option<PathBuf> = None;
        if managed {
            run_env.insert("CLAUDE_CONFIG_DIR".into(), self.cfg_path(mid.as_deref().unwrap())?.to_string_lossy().into_owned());
        } else if !active {
            let t = mkdtemp("aisw-chk-")?;
            guard.0.push(t.clone());
            copy_file(&d.join("credentials.json"), &t.join(".credentials.json"))?;
            write_atomic(&t.join(".claude.json"), json!({"hasCompletedOnboarding": true, "oauthAccount": read_json(&d.join("oauthAccount.json"))?}).to_string().as_bytes())?;
            run_env.insert("CLAUDE_CONFIG_DIR".into(), t.to_string_lossy().into_owned());
            tmp = Some(t);
        }
        let res = match &resolved { Some(r) => run_cli(r, &args, &run_env, &cwd, timeout_ms), None => crate::health::RunResult { error: Some("ENOENT".into()), ..Default::default() } };
        let (state, reason) = H::classify_check(&res);
        // Kiểm tra thật cho biết tài khoản đang hết hạn mức thì ghi nhớ (giao diện báo, failover bỏ qua); dùng được lại thì xoá dấu cũ.
        let (wins, until, model_only) = usage::check_usage(&res.stdout);
        let _ = self.record_usage(p, name, &wins, "check", now());
        if state == "limited" && !model_only { let _ = self.mark_limited_until(p, name, until); } else if state == "ok" { let _ = self.limits_clear(p, Some(name)); }
        if managed { let _ = self.refresh_identity(name); }
        else if !active && tmp.is_some() && state != "relogin" {   // token có thể đã xoay: chép ngược nếu file mới hợp lệ và khác bản cũ
            let nc = tmp.as_ref().unwrap().join(".credentials.json");
            if self.cred_valid("claude", &nc) {
                if let (Ok(a), Ok(b)) = (fs::read(&nc), fs::read(d.join("credentials.json"))) { if a != b { let _ = copy_file(&nc, &d.join("credentials.json")); self.touch(&d); } }
            }
        } else if active { let _ = self.sync(p); }
        write_atomic(&d.join(".check.json"), json!({"state": state, "reason": reason, "at": now()}).to_string().as_bytes())?;
        Ok((state.into(), reason.into()))
    }

    pub fn login_command(&self, p: &str, email: &str, sso: bool) -> R<Vec<String>> {
        self.provider(p)?;
        Ok(H::login_argv(p, email, sso)?)
    }
    pub fn name_for(&self, p: &str, email: &str) -> R<String> {
        let taken: Vec<String> = self.list(p)?.into_iter().map(|e| e.name).collect();
        Ok(H::unique_name(email, &taken))
    }

    // ---------- tài khoản vừa hết limit (failover) ----------
    // <store>/.limits: mỗi dòng "tên<TAB>epoch" (chỉ tên và thời điểm, không có token).
    fn limits_file(&self, p: &str) -> R<PathBuf> {
        Ok(self.provider(p)?.store.join(".limits"))
    }
    pub fn cooldown_min(&self) -> i64 {
        for k in ["AISW_COOLDOWN_MIN", "CSWITCH_COOLDOWN_MIN"] {
            if let Some(n) = self.env.get(k).and_then(|v| leading_int(v)).filter(|n| *n > 0) { return n; }
            if self.env.get(k).map(|v| !v.is_empty()).unwrap_or(false) { break; }
        }
        60
    }
    /// Mỗi dòng "tên<TAB>epoch[<TAB>giờ reset]": có giờ reset thì tài khoản bị bỏ qua tới đúng lúc đó.
    fn read_limits(&self, p: &str) -> Vec<(String, i64, Option<i64>)> {
        let mut out: Vec<(String, i64, Option<i64>)> = vec![];
        let Ok(f) = self.limits_file(p) else { return out };
        let Ok(t) = fs::read_to_string(f) else { return out };
        for l in t.lines() {
            let c: Vec<&str> = l.split('\t').collect();
            let int = |i: usize| c.get(i).filter(|x| !x.is_empty() && x.chars().all(|c| c.is_ascii_digit())).and_then(|x| x.parse::<i64>().ok());
            let Some(at) = int(1).filter(|_| !c[0].is_empty()) else { continue };
            out.retain(|(k, _, _)| k != c[0]);
            out.push((c[0].to_string(), at, int(2)));
        }
        out
    }
    fn write_limits(&self, p: &str, rows: &[(String, i64, Option<i64>)]) -> R<()> {
        let f = self.limits_file(p)?;
        if rows.is_empty() { let _ = fs::remove_file(&f); return Ok(()); }
        let body: Vec<String> = rows.iter().map(|(n, t, u)| format!("{n}\t{t}{}", u.map(|u| format!("\t{u}")).unwrap_or_default())).collect();
        write_atomic(&f, format!("{}\n", body.join("\n")).as_bytes())
    }
    pub fn mark_limited(&self, p: &str, name: &str) -> R<()> { self.mark_limited_until(p, name, None) }
    /// until: giờ reset nếu biết; không thì suy từ khung đang gần đầy (>= 95%) trong số liệu đã lưu.
    pub fn mark_limited_until(&self, p: &str, name: &str, until: Option<i64>) -> R<()> {
        self.check_name(name)?;
        let until = until.or_else(|| self.read_usage(p, name)?.limit_until()).filter(|t| *t > now());
        let mut o = self.read_limits(p);
        o.retain(|(k, _, _)| k != name);
        o.push((name.to_string(), now(), until));
        fs::create_dir_all(&self.provider(p)?.store)?;
        self.write_limits(p, &o)
    }
    /// Biết giờ reset thật: chưa có dấu thì đánh dấu; đã có dấu tạm (60 phút) hoặc giờ sớm hơn thì kéo tới đó, giữ nguyên lúc bắt đầu.
    fn extend_limit(&self, p: &str, name: &str, until: i64) -> R<()> {
        if self.limited_age(p, name).is_none() { return self.mark_limited_until(p, name, Some(until)); }
        let mut o = self.read_limits(p);
        let Some(r) = o.iter_mut().find(|(k, _, u)| k == name && u.unwrap_or(0) < until) else { return Ok(()) };
        r.2 = Some(until);
        self.write_limits(p, &o)
    }
    fn limit_left(&self, at: i64, until: Option<i64>) -> i64 { match until { Some(u) => (u - now() + 59).div_euclid(60), None => self.cooldown_min() - (now() - at).div_euclid(60) } }
    /// Số phút kể từ lúc hết limit nếu còn trong thời gian chờ, ngược lại None.
    pub fn limited_age(&self, p: &str, name: &str) -> Option<i64> {
        let (_, at, until) = self.read_limits(p).into_iter().find(|(k, _, _)| k == name)?;
        if self.limit_left(at, until) > 0 { Some((now() - at).div_euclid(60)) } else { None }
    }
    pub fn limits_list(&self, p: &str) -> Vec<LimitRow> {
        let mut rows: Vec<LimitRow> = self.read_limits(p).into_iter().filter_map(|(name, at, until)| {
            let left = self.limit_left(at, until);
            if left > 0 { Some(LimitRow { name, at, minutes: (now() - at).div_euclid(60), left_minutes: left, until }) } else { None }
        }).collect();
        rows.sort_by(|a, b| name_cmp(&a.name, &b.name));
        rows
    }
    /// Tài khoản đã qua giờ reset kể từ lần gọi trước (để báo "dùng lại được"); xoá dấu của chúng. Quá 24 giờ thì xoá mà không báo.
    pub fn limits_expired(&self, p: &str) -> Vec<String> {
        let rows = self.read_limits(p);
        let (gone, keep): (Vec<_>, Vec<_>) = rows.into_iter().partition(|(_, _, u)| u.map(|t| t <= now()).unwrap_or(false));
        if gone.is_empty() || self.write_limits(p, &keep).is_err() { return vec![]; }
        gone.into_iter().filter(|(_, _, u)| now() - u.unwrap_or(0) < 86400).map(|x| x.0).collect()
    }
    pub fn limits_clear(&self, p: &str, name: Option<&str>) -> R<()> {
        let mut o = self.read_limits(p);
        match name { Some(n) if !n.is_empty() => o.retain(|(k, _, _)| k != n), _ => o.clear() }
        self.write_limits(p, &o)
    }
    /// Tài khoản kế tiếp khi hết limit: bỏ qua đã thử, đang trong thời gian chờ, cần đăng nhập lại.
    /// Nhiều profile có thể là cùng một tài khoản: một bản hết limit thì bỏ qua cả nhóm.
    pub fn next_account(&self, p: &str, tried: &[String]) -> R<Option<String>> {
        let all = self.list(p)?;
        let spent: HashSet<String> = all.iter().filter(|x| tried.contains(&x.name) || x.limited.is_some()).filter_map(|x| x.id.clone()).collect();
        let mut c: Vec<Entry> = all.into_iter().filter(|x| !tried.contains(&x.name) && x.limited.is_none() && !x.id.as_ref().map(|i| spent.contains(i)).unwrap_or(false) && x.health.state != "relogin").collect();
        c.sort_by(usage::order);
        Ok(c.into_iter().next().map(|e| e.name))
    }
    /// Profile lâu chưa đồng bộ (mặc định 30 ngày): (tên, email, số ngày).
    pub fn stale_profiles(&self, p: &str, days: i64) -> R<Vec<StaleRow>> {
        let n = now();
        Ok(self.list(p)?.into_iter().filter(|x| !x.active && x.synced_at != 0 && n - x.synced_at > days * 86400)
            .map(|x| StaleRow { name: x.name, email: x.email, days: (n - x.synced_at) / 86400 }).collect())
    }

    // ---------- hook của Claude Code (settings.json): tự lưu token + báo hết limit ----------
    fn settings_file(&self) -> PathBuf {
        self.claude_dir.join("settings.json")
    }
    pub fn hook_status(&self) -> HookStatus {
        let file = self.settings_file().to_string_lossy().into_owned();
        let Ok(st) = read_json(&self.settings_file()) else { return HookStatus { installed: false, events: vec![], file } };
        let mut events: Vec<String> = vec![];
        for (ev, _) in HOOK_EVENTS {
            for g in st.get("hooks").and_then(|h| h.get(ev)).and_then(|a| a.as_array()).into_iter().flatten() {
                for h in g.get("hooks").and_then(|a| a.as_array()).into_iter().flatten() {
                    if is_our_hook(h) && !events.iter().any(|e| e == ev) { events.push(ev.to_string()); }
                }
            }
        }
        HookStatus { installed: HOOK_EVENTS.iter().all(|(e, _)| events.iter().any(|x| x == e)), events, file }
    }
    /// exe: lệnh chạy hook (đủ để gọi "<exe> hook sync|flag"). Giữ nguyên mọi hook khác của người dùng.
    pub fn hook_install(&self, exe: &str) -> R<HookStatus> {
        if exe.is_empty() { return Err(fail("badArg", "Thiếu đường dẫn lệnh hook")); }
        let f = self.settings_file();
        let mut st = json!({});
        if exists(&f) { st = read_json(&f)?; fs::copy(&f, format!("{}.aisw.bak", f.display()))?; }
        if !st.is_object() { st = json!({}); }
        if !st.get("hooks").map(|h| h.is_object()).unwrap_or(false) { st["hooks"] = json!({}); }
        // Claude Code chạy lệnh hook qua bash (cả trên Windows): dấu \ trong đường dẫn bị nuốt (C:\Users\x -> C:Usersx). Luôn dùng dấu / cho phần đường dẫn.
        let cmd_exe = usage::shell_exe(exe);
        for (ev, mode) in HOOK_EVENTS {
            let mut arr: Vec<Value> = st["hooks"].get(ev).and_then(|a| a.as_array()).cloned().unwrap_or_default();
            for g in arr.iter_mut() {
                let kept: Vec<Value> = g.get("hooks").and_then(|a| a.as_array()).cloned().unwrap_or_default().into_iter().filter(|h| !is_our_hook(h)).collect();
                g["hooks"] = Value::Array(kept);
            }
            arr.retain(|g| g.get("hooks").and_then(|a| a.as_array()).map(|a| !a.is_empty()).unwrap_or(false));
            arr.push(json!({"hooks": [{"type": "command", "timeout": 10, "command": format!("{cmd_exe} hook {mode}")}]}));
            st["hooks"][ev] = Value::Array(arr);
        }
        write_atomic(&f, serde_json::to_string_pretty(&st)?.as_bytes())?;
        Ok(self.hook_status())
    }
    pub fn hook_uninstall(&self) -> R<HookStatus> {
        let f = self.settings_file();
        if !exists(&f) { return Ok(self.hook_status()); }
        let mut st = read_json(&f)?;
        fs::copy(&f, format!("{}.aisw.bak", f.display()))?;
        strip_hooks(&mut st);
        write_atomic(&f, serde_json::to_string_pretty(&st)?.as_bytes())?;
        Ok(self.hook_status())
    }
    pub fn all_ids() -> HashSet<&'static str> { ["claude", "codex", "gemini"].into_iter().collect() }
}

/// Hook của ứng dụng trong settings.json: (sự kiện, mục hook).
fn our_hooks(st: &Value) -> Vec<(&'static str, Value)> {
    let mut out = vec![];
    for (ev, _) in HOOK_EVENTS {
        for g in st.get("hooks").and_then(|h| h.get(ev)).and_then(|a| a.as_array()).into_iter().flatten() {
            for h in g.get("hooks").and_then(|a| a.as_array()).into_iter().flatten().filter(|h| is_our_hook(h)) { out.push((ev, h.clone())); }
        }
    }
    out
}
/// Gỡ hook của ứng dụng, giữ nguyên hook khác; mục rỗng thì bỏ.
fn strip_hooks(st: &mut Value) {
    let Some(hooks) = st.get_mut("hooks").and_then(|h| h.as_object_mut()) else { return };
    let keys: Vec<String> = hooks.keys().cloned().collect();
    for ev in keys {
        let mut arr: Vec<Value> = hooks[&ev].as_array().cloned().unwrap_or_default();
        for g in arr.iter_mut() {
            let kept: Vec<Value> = g.get("hooks").and_then(|a| a.as_array()).cloned().unwrap_or_default().into_iter().filter(|h| !is_our_hook(h)).collect();
            g["hooks"] = Value::Array(kept);
        }
        arr.retain(|g| g.get("hooks").and_then(|a| a.as_array()).map(|a| !a.is_empty()).unwrap_or(false));
        if arr.is_empty() { hooks.shift_remove(&ev); } else { hooks.insert(ev, Value::Array(arr)); }
    }
    if hooks.is_empty() { st.as_object_mut().unwrap().shift_remove("hooks"); }
}

#[derive(Debug, Clone)]
pub struct LimitRow {
    pub name: String,
    pub at: i64,
    pub minutes: i64,
    pub left_minutes: i64,
    pub until: Option<i64>,
}
#[derive(Debug, Clone)]
pub struct StaleRow {
    pub name: String,
    pub email: String,
    pub days: i64,
}
#[derive(Debug, Clone)]
pub struct HookStatus {
    pub installed: bool,
    pub events: Vec<String>,
    pub file: String,
}
const HOOK_EVENTS: [(&str, &str); 3] = [("SessionStart", "sync"), ("SessionEnd", "sync"), ("StopFailure", "flag")];
fn is_our_hook(h: &Value) -> bool {
    use std::sync::OnceLock;
    static A: OnceLock<Regex> = OnceLock::new();
    static B: OnceLock<Regex> = OnceLock::new();
    let c = h.get("command").and_then(|x| x.as_str()).unwrap_or("");
    A.get_or_init(|| Regex::new(r"\bhook (sync|flag)\s*$").unwrap()).is_match(c) && B.get_or_init(|| Regex::new(r"(?i)aisw|ai[- ]?switch").unwrap()).is_match(c)
}
/// Như parseInt(v, 10): số nguyên ở đầu chuỗi (bỏ khoảng trắng đầu, cho phép dấu).
fn leading_int(v: &str) -> Option<i64> {
    let t = v.trim_start();
    let (neg, d) = match t.strip_prefix('-') { Some(r) => (true, r), None => (false, t.strip_prefix('+').unwrap_or(t)) };
    let digits: String = d.chars().take_while(|c| c.is_ascii_digit()).collect();
    digits.parse::<i64>().ok().map(|n| if neg { -n } else { n })
}

/// Phân tích ngày giờ dạng RFC 3339 đơn giản (YYYY-MM-DDTHH:MM:SS[.fff]Z) ra mili giây; không hỗ trợ múi giờ khác Z.
fn parse_iso_ms(t: &str) -> Option<f64> {
    let t = t.trim().trim_end_matches('Z');
    let (d, tm) = t.split_once('T')?;
    let mut dp = d.split('-');
    let (y, m, dd): (i64, i64, i64) = (dp.next()?.parse().ok()?, dp.next()?.parse().ok()?, dp.next()?.parse().ok()?);
    let mut tp = tm.split(':');
    let (h, mi): (i64, i64) = (tp.next()?.parse().ok()?, tp.next()?.parse().ok()?);
    let sec: f64 = tp.next().unwrap_or("0").parse().ok()?;
    let (yy, mm) = if m <= 2 { (y - 1, m + 9) } else { (y, m - 3) };
    let era = yy.div_euclid(400);
    let yoe = yy - era * 400;
    let doy = (153 * mm + 2) / 5 + dd - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    let days = era * 146097 + doe - 719468;
    Some(((days * 86400 + h * 3600 + mi * 60) as f64 + sec) * 1000.0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn workspace_reporting_and_validation() {
        let h=tmp("workspace");
        let c=core(&h);
        seed(&h,"demo","fake","private@example.invalid",10);
        let today=now()/86400;
        let cost=json!({"day":today,"project":"repo","model":"v1","input":1000000,"output":500000,"input_rate":2,"output_rate":6});
        c.workspace_edit("costs","a",cost.clone()).unwrap();
        c.workspace_edit("costs","a",cost).unwrap();
        let p=vec!["claude".to_string()];
        let view=c.workspace_view(&p).unwrap();
        assert_eq!(view["report"]["usd"],5.0);
        assert_eq!(view["report"]["accounts"],1);
        assert!(!view.to_string().contains("private@"));
        let mut report=view["report"].clone();
        c.workspace_edit("team","alias",report.clone()).unwrap();
        report["email"]=json!("forbidden");
        assert!(c.workspace_edit("team","alias",report).is_err());
        c.workspace_edit("team","alias",Value::Null).unwrap();
        assert_eq!(c.workspace_view(&p).unwrap()["data"]["team"],json!({}));
        let mut w=json!({"dir":h,"provider":"claude","profile":"demo","standard":true,"mcp":{"docs":"https://example.org/mcp"}});
        c.workspace_edit("workspaces","repo",w.clone()).unwrap();
        assert!(c.workspace_launch("repo").is_err());
        let plugin=h.join("onex-claude-standard/plugins/onex-standard/.claude-plugin");
        fs::create_dir_all(&plugin).unwrap(); fs::write(plugin.join("plugin.json"),"{}").unwrap();
        let (cfg,args,env)=c.workspace_launch("repo").unwrap();
        assert_eq!(cfg.profile,"demo");
        assert!(args.contains(&"--plugin-dir".to_string())&&args.contains(&"--mcp-config".to_string()));
        assert!(env.contains_key("CLAUDE_CONFIG_DIR"));
        w["mcp"]["docs"]=json!("https://user:pw@host.example/api");
        assert!(c.workspace_edit("workspaces","repo",w.clone()).is_err());
        w["mcp"]=json!({});w["endpoint"]=json!("https://api.example.org");w["key_env"]=json!("AISW_TEST_KEY");
        assert!(c.workspace_edit("workspaces","repo",w.clone()).is_err());
        w["profile"]=json!("");
        c.workspace_edit("workspaces","repo",w).unwrap();
        assert!(c.workspace_launch("repo").is_err());
        assert!(c.workspace_edit("workspaces","../bad",Value::Null).is_err());
        let _=fs::remove_dir_all(h);
    }
    #[test]
    fn daily_peak_and_one_recommendation(){
        let h=tmp("daily");let c=core(&h);
        seed(&h,"demo","fake","demo@example.invalid",10);
        let t=now();
        let make=|pct:i64|claude_usage(&json!({"type":"rate_limit_event","rate_limit_info":{"unifiedWindows":{"seven_day":{"utilization":pct as f64/100.0,"resetsAt":t+20000}}}}).to_string()).0;
        let p=vec!["claude".to_string()];
        c.record_usage("claude","demo",&make(75),"test",t-9000).unwrap();
        for n in [60,30] {c.record_usage("claude","demo",&make(n),"test",t).unwrap();}
        c.workspace_edit("workspaces","best",json!({"dir":h,"profile":"@best","provider":"claude"})).unwrap();
        assert_eq!(c.workspace_launch("best").unwrap().0.profile,"demo");
        let row=c.workspace_view(&p).unwrap()["rows"][0].clone();
        assert_eq!(row["best"],true);
        // Hub, @best và gợi ý khi hết limit phải chỉ cùng một tài khoản.
        seed(&h,"other","fake2","other@example.invalid",10);
        c.record_usage("claude","other",&make(5),"test",t).unwrap();
        let next=c.next_account("claude",&[]).unwrap().unwrap();
        let rows=c.workspace_view(&p).unwrap()["rows"].as_array().unwrap().clone();
        assert_eq!(rows.iter().filter(|r|r["best"]==true).map(|r|r["name"].as_str().unwrap()).collect::<Vec<_>>(),vec![next.as_str()]);
        assert_eq!(rows[0]["name"],next.as_str());
        assert_eq!(c.workspace_launch("best").unwrap().0.profile,next);
        assert!(row["days"][(t/86400).to_string()]["seven_day"].as_f64().unwrap()>=60.);
        let _=fs::remove_dir_all(h);
    }
    #[test]
    fn team_members_and_separate_workspaces_do_not_collide() {
        let h=tmp("team"); let c=core(&h);
        // Synthetic payloads with email a@example.org, b@example.org, plan team.
        let a="eyJlbWFpbCI6ImFAZXhhbXBsZS5vcmciLCJodHRwczovL2FwaS5vcGVuYWkuY29tL2F1dGgiOnsiY2hhdGdwdF9wbGFuX3R5cGUiOiJ0ZWFtIn19";
        let b="eyJlbWFpbCI6ImJAZXhhbXBsZS5vcmciLCJodHRwczovL2FwaS5vcGVuYWkuY29tL2F1dGgiOnsiY2hhdGdwdF9wbGFuX3R5cGUiOiJ0ZWFtIn19";
        let pending=|user:&str,workspace:&str| {
            let (id,d)=c.pending_start("codex").unwrap();
            fs::write(d.join("auth.json"),json!({"tokens":{"id_token":format!("x.{user}.x"),"account_id":workspace,"refresh_token":"test"}}).to_string()).unwrap();
            id
        };
        c.pending_save("codex",&pending(a,"team"),"one",false).unwrap();
        c.pending_save("codex",&pending(b,"team"),"two",false).unwrap();
        c.pending_save("codex",&pending(a,"other"),"three",false).unwrap();
        assert_eq!(c.pending_save("codex",&pending(a,"team"),"four",false).unwrap_err().code,"alreadySaved");
        assert_eq!(c.pending_save("codex",&pending(b,"team"),"one",true).unwrap_err().code,"wrongAccount");
        assert_eq!(c.pending_save("codex",&pending(a,"other"),"one",true).unwrap_err().code,"wrongAccount");
        assert!(c.dup_plan("codex").unwrap().is_empty());
        for name in ["two","three","one"] {
            c.use_profile("codex",name).unwrap();
            assert_eq!(c.active_profile("codex").as_deref(),Some(name));
        }
        assert_eq!(codex_key("team","A@example.org"),codex_key("team","a@example.org"));
        assert_ne!(claude_key("u",&json!({"organizationUuid":"a"})),claude_key("u",&json!({"organizationUuid":"b"})));
        let _=fs::remove_dir_all(h);
    }
    fn tmp(tag: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("aisw-rt-{tag}-{}", rand_hex(4)));
        fs::create_dir_all(&d).unwrap();
        d
    }
    fn core(home: &Path) -> Core {
        Core::new(home.to_path_buf(), HashMap::from([("AI_SWITCH_MANAGED".to_string(), "0".to_string())]))
    }
    fn seed(home: &Path, name: &str, uuid: &str, email: &str, days: i64) {
        let d = home.join(".claude-profiles").join(name);
        fs::create_dir_all(&d).unwrap();
        fs::write(d.join("credentials.json"), json!({"claudeAiOauth": {"accessToken": "x", "refreshToken": format!("r-{name}"), "expiresAt": 1, "refreshTokenExpiresAt": now_ms() + days * 86_400_000}}).to_string()).unwrap();
        fs::write(d.join("oauthAccount.json"), json!({"accountUuid": uuid, "emailAddress": email, "planDisplayName": "Pro"}).to_string()).unwrap();
        fs::write(d.join(".synced"), now().to_string()).unwrap();
    }
    fn live(home: &Path, uuid: &str, email: &str) {
        fs::create_dir_all(home.join(".claude")).unwrap();
        fs::write(home.join(".claude").join(".credentials.json"), json!({"claudeAiOauth": {"accessToken": "x", "refreshToken": "live", "expiresAt": 1, "refreshTokenExpiresAt": now_ms() + 25 * 86_400_000}}).to_string()).unwrap();
        fs::write(home.join(".claude.json"), json!({"oauthAccount": {"accountUuid": uuid, "emailAddress": email, "planDisplayName": "Pro"}}).to_string()).unwrap();
    }

    #[test]
    fn name_rules() {
        assert!(name_ok("a.b_c-1") && !name_ok("..") && !name_ok(".x") && !name_ok("") && !name_ok("a b") && !name_ok(&"a".repeat(65)));
    }

    #[test]
    fn list_active_first_health_and_no_token_in_values() {
        let h = tmp("list");
        seed(&h, "a", "u1", "a@x.vn", 20); seed(&h, "b", "u2", "b@x.vn", 20); seed(&h, "c", "u3", "c@x.vn", 2);
        live(&h, "u2", "b@x.vn");
        let c = core(&h);
        let l = c.list("claude").unwrap();
        assert_eq!(l.iter().map(|e| e.name.as_str()).collect::<Vec<_>>(), vec!["a", "b", "c"]);
        assert!(l[1].active && !l[0].active);
        assert_eq!(l[2].health.state, "check");
        assert_eq!(c.active_profile("claude").as_deref(), Some("b"));
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn rename_returns_new_name_trash_roundtrip_and_duplicate_save() {
        let h = tmp("ops");
        seed(&h, "a", "u1", "a@x.vn", 20); live(&h, "u1", "a@x.vn");
        let c = core(&h);
        assert_eq!(c.rename("claude", "a", "a2").unwrap(), "a2");
        assert_eq!(c.rename("claude", "zz", "q").unwrap_err().code, "noProfile");
        assert_eq!(c.rename("claude", "a2", "..").unwrap_err().code, "badName");
        c.remove("claude", "a2").unwrap();
        let t = c.trash_list("claude").unwrap();
        assert_eq!(t[0].name, "a2");
        assert_eq!(c.trash_restore("claude", &t[0].id).unwrap(), "a2");
        assert_eq!(c.trash_restore("claude", &t[0].id).unwrap_err().code, "gone");
        assert_eq!(c.save("claude", "khac").unwrap_err().code, "alreadySaved");   // tài khoản này đã lưu thành a2
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn sync_from_side_copies_only_newer_valid_token() {
        let h = tmp("side");
        seed(&h, "a", "u1", "a@x.vn", 20);
        let c = core(&h);
        let side = c.side("claude", "a").unwrap();
        let sc = side.join(".credentials.json");
        std::thread::sleep(std::time::Duration::from_millis(1100));
        fs::write(&sc, json!({"claudeAiOauth": {"refreshToken": "DA-XOAY"}}).to_string()).unwrap();
        assert!(c.sync_from_side("claude", "a"));
        assert!(fs::read_to_string(h.join(".claude-profiles/a/credentials.json")).unwrap().contains("DA-XOAY"));
        fs::write(&sc, json!({"claudeAiOauth": {}}).to_string()).unwrap();   // thiếu refresh token: không chép
        assert!(!c.sync_from_side("claude", "a"));
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn managed_refuses_swap_and_has_no_current() {
        let h = tmp("mg");
        let c = Core::new(h.clone(), HashMap::from([("AI_SWITCH_MANAGED".to_string(), "1".to_string())]));
        for e in [c.use_profile("claude", "x").unwrap_err(), c.save("claude", "x").unwrap_err(), c.sync("claude").unwrap_err()] { assert_eq!(e.code, "macManaged"); }
        assert!(c.current("claude").is_none());
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn limits_mark_age_list_clear_and_next_account() {
        let h = tmp("lim");
        seed(&h, "a", "u1", "a@x.vn", 20); seed(&h, "b", "u2", "b@x.vn", 20); seed(&h, "c", "u3", "c@x.vn", 20);
        let c = core(&h);
        assert_eq!(c.limited_age("claude", "a"), None);
        c.write_limits("claude", &[("x".into(), 1, Some(now() - 5)), ("cu".into(), 1, Some(5)), ("y".into(), now(), Some(now() + 99))]).unwrap();
        assert_eq!(c.limits_expired("claude"), vec!["x".to_string()]);
        assert_eq!((c.limits_expired("claude").len(), c.limits_list("claude").len()), (0, 1));
        c.limits_clear("claude", None).unwrap();
        c.mark_limited("claude", "a").unwrap();
        assert_eq!(c.limited_age("claude", "a"), Some(0));
        assert_eq!(c.mark_limited("claude", "..").unwrap_err().code, "badName");
        let raw = fs::read_to_string(h.join(".claude-profiles/.limits")).unwrap();
        assert!(raw.starts_with("a\t") && raw.ends_with('\n') && !raw.contains("r-a"));
        assert_eq!(c.list("claude").unwrap().iter().find(|e| e.name == "a").unwrap().limited, Some(0));
        assert_eq!(c.next_account("claude", &["b".to_string()]).unwrap().as_deref(), Some("c"));
        assert_eq!(c.limits_list("claude").iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), vec!["a"]);
        fs::write(h.join(".claude-profiles/.limits"), format!("a\t{}\nb\t{}\nrac\n", now() - 7200, now())).unwrap();   // a đã quá hạn chờ
        assert_eq!(c.limited_age("claude", "a"), None);
        assert_eq!(c.limits_list("claude").iter().map(|r| r.name.as_str()).collect::<Vec<_>>(), vec!["b"]);
        c.limits_clear("claude", Some("b")).unwrap();
        c.limits_clear("claude", None).unwrap();
        assert!(!h.join(".claude-profiles/.limits").exists());
        assert_eq!(c.stale_profiles("claude", 30).unwrap().len(), 0);
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn hook_install_idempotent_keeps_user_hooks_and_uninstall() {
        let h = tmp("hook");
        let c = core(&h);
        let f = h.join(".claude").join("settings.json");
        fs::create_dir_all(f.parent().unwrap()).unwrap();
        fs::write(&f, json!({"theme": "dark", "hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}}).to_string()).unwrap();
        assert!(!c.hook_status().installed);
        c.hook_install("C:/Program Files/AI Switch/aisw.exe").unwrap();
        let st = c.hook_install("C:/Program Files/AI Switch/aisw.exe").unwrap();
        assert!(st.installed && st.events.len() == 3);
        let v: Value = serde_json::from_str(&fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(v["hooks"]["SessionStart"][0]["hooks"][0]["command"], "echo mine");
        assert_eq!(v["hooks"]["SessionStart"][1]["hooks"][0]["command"], "\"C:/Program Files/AI Switch/aisw.exe\" hook sync");
        assert_eq!(v["hooks"]["StopFailure"].as_array().unwrap().len(), 1);
        assert!(v["hooks"]["StopFailure"][0]["hooks"][0]["command"].as_str().unwrap().ends_with("hook flag"));
        assert!(h.join(".claude").join("settings.json.aisw.bak").exists());
        c.hook_uninstall().unwrap();
        let v: Value = serde_json::from_str(&fs::read_to_string(&f).unwrap()).unwrap();
        assert_eq!(v, json!({"theme": "dark", "hooks": {"SessionStart": [{"hooks": [{"type": "command", "command": "echo mine"}]}]}}));
        assert_eq!(c.hook_install("").unwrap_err().code, "badArg");
        assert!(is_our_hook(&json!({"command": "/Applications/AI Switch.app/Contents/MacOS/AI Switch hook sync"})));
        assert!(!is_our_hook(&json!({"command": "echo hook sync"})) && !is_our_hook(&json!({"command": "aisw hook sync now"})));
        let _ = fs::remove_dir_all(&h);
    }

    #[test]
    fn iso_and_jwt_helpers() {
        assert_eq!(parse_iso_ms("1970-01-02T00:00:00Z"), Some(86_400_000.0));
        assert_eq!(parse_iso_ms("2026-12-30T00:00:00.500Z"), Some(1_798_588_800_500.0));
        let payload = "eyJlbWFpbCI6ImFAeC52biJ9";   // {"email":"a@x.vn"}
        assert_eq!(jwt_payload(&json!(format!("h.{payload}.s")))["email"], "a@x.vn");
    }
}
