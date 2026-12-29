//! Xuất/nhập cấu hình giao diện Claude Code (status line, mod panel, theme) qua một file JSON (giống uisync.js).
//! Không chứa token, không chứa settings.json nguyên bản, không chứa dữ liệu ticket.
use crate::err::{fail, fail_p, R};
use regex::Regex;
use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

const TOKEN: &str = "%HOME%";
const MAX_BYTES: usize = 1024 * 1024;
const TEXT_EXT: [&str; 6] = ["js", "json", "ts", "tsx", "md", "txt"];

pub struct UiSync { home: PathBuf, cdir: PathBuf }

fn fwd(s: &str) -> String { s.replace('\\', "/") }

impl UiSync {
    pub fn new(home: &Path) -> UiSync { UiSync { home: home.to_path_buf(), cdir: home.join(".claude") } }
    fn variants(&self) -> Vec<String> {
        let h = self.home.to_string_lossy().into_owned();
        vec![fwd(&h), h.clone(), h.replace('\\', "\\\\")]
    }
    pub fn to_token(&self, text: &str) -> String { let mut t = text.to_string(); for v in self.variants() { if !v.is_empty() { t = t.replace(&v, TOKEN); } } t }
    pub fn from_token(&self, text: &str) -> String { text.replace(TOKEN, &fwd(&self.home.to_string_lossy())) }

    fn walk(&self, dir: &Path, base: &str, out: &mut Map<String, Value>) {
        let Ok(rd) = fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            let rel = if base.is_empty() { name.clone() } else { format!("{base}/{name}") };
            let p = e.path();
            if p.is_dir() {
                if name == "node_modules" || name == ".git" || rel.ends_with(".claude-plugin/types") { continue; }
                self.walk(&p, &rel, out);
            } else if p.extension().map(|x| TEXT_EXT.contains(&x.to_string_lossy().to_lowercase().as_str())).unwrap_or(false) {
                if let Ok(t) = fs::read_to_string(&p) { out.insert(rel, json!(t)); }
            }
        }
    }

    pub fn export_bundle(&self) -> Value {
        let mut files = Map::new();
        let sl = self.cdir.join("statusline.js");
        if sl.exists() { if let Ok(t) = fs::read_to_string(&sl) { files.insert("statusline.js".into(), json!(self.to_token(&t))); } }
        let m = self.cdir.join("mods").join("status-panel");
        if m.exists() {
            let mut found = Map::new();
            self.walk(&m, "", &mut found);
            for (k, v) in found { files.insert(format!("mods/status-panel/{k}"), json!(self.to_token(v.as_str().unwrap_or("")))); }
        }
        let theme = fs::read_to_string(self.cdir.join("settings.json")).ok().and_then(|t| serde_json::from_str::<Value>(t.trim_start_matches('\u{feff}')).ok()).and_then(|j| j.get("theme").cloned()).unwrap_or(Value::Null);
        json!({"kind": "ai-switch-ui", "version": 1, "createdAt": crate::log::iso_now(), "theme": theme, "files": files})
    }

    pub fn validate(&self, b: &Value) -> R<()> {
        let files = b.get("files").and_then(|f| f.as_object());
        if b.get("kind").and_then(|x| x.as_str()) != Some("ai-switch-ui") || b.get("version").and_then(|x| x.as_i64()) != Some(1) || files.is_none() {
            return Err(fail("badBundle", "File không phải bản xuất giao diện hợp lệ"));
        }
        let allowed = Regex::new(r"^(?:statusline\.js|mods/status-panel/(?:[A-Za-z0-9_.-]+/)*[A-Za-z0-9_.-]+)$").unwrap();
        let mut total = 0usize;
        for (k, v) in files.unwrap() {
            if !allowed.is_match(k) || k.contains("..") { return Err(fail_p("badPath", format!("Đường dẫn không được phép: {k}"), json!({"path": k}))); }
            let Some(s) = v.as_str() else { return Err(fail_p("badContent", format!("Nội dung không hợp lệ: {k}"), json!({"path": k}))) };
            total += s.chars().count();
            if total > MAX_BYTES { return Err(fail("tooBig", "File quá lớn")); }
        }
        if let Some(t) = b.get("theme").filter(|t| !t.is_null()) {
            if !t.as_str().map(|s| Regex::new(r"^[A-Za-z0-9_-]{1,40}$").unwrap().is_match(s)).unwrap_or(false) { return Err(fail("badTheme", "Theme không hợp lệ")); }
        }
        Ok(())
    }

    /// Danh sách việc sẽ làm để người dùng xác nhận trước khi ghi.
    pub fn plan(&self, b: &Value) -> R<(Vec<String>, Value)> {
        self.validate(b)?;
        Ok((b["files"].as_object().unwrap().keys().cloned().collect(), b.get("theme").cloned().unwrap_or(Value::Null)))
    }

    pub fn import_bundle(&self, b: &Value, set_status_line: bool) -> R<Value> {
        self.validate(b)?;
        let stamp = crate::log::iso_now().replace([':', '.'], "-");
        let mut written = vec![];
        let root = self.cdir.clone();
        for (k, v) in b["files"].as_object().unwrap() {
            let dest = k.split('/').fold(root.clone(), |p, s| p.join(s));
            if !dest.starts_with(&root) { return Err(fail("outside", "Đường dẫn ra ngoài thư mục .claude")); }
            if let Some(d) = dest.parent() { fs::create_dir_all(d)?; }
            if dest.exists() { fs::copy(&dest, format!("{}.bak-{stamp}", dest.display()))?; }
            fs::write(&dest, self.from_token(v.as_str().unwrap_or("")))?;
            written.push(k.clone());
        }
        // settings.json: chỉ động tới theme (và statusLine nếu người dùng chọn và chưa có)
        let sf = self.cdir.join("settings.json");
        let mut s: Value = json!({});
        match fs::read_to_string(&sf) {
            Ok(t) => match serde_json::from_str(t.trim_start_matches('\u{feff}')) { Ok(v) => s = v, Err(_) => return Err(fail("settingsUnreadable", "settings.json không đọc được, không ghi đè")) },
            Err(_) => {}
        }
        let mut changed = false;
        let theme = b.get("theme").and_then(|t| t.as_str()).filter(|t| !t.is_empty());
        if let Some(t) = theme { if s.get("theme").and_then(|x| x.as_str()) != Some(t) { s["theme"] = json!(t); changed = true; } }
        if set_status_line && b["files"].get("statusline.js").is_some() && s.get("statusLine").map(|x| x.is_null() || x == false).unwrap_or(true) {
            s["statusLine"] = json!({"type": "command", "command": format!("node {}", fwd(&self.cdir.join("statusline.js").to_string_lossy()))});
            changed = true;
        }
        if changed {
            if sf.exists() { fs::copy(&sf, format!("{}.bak-{stamp}", sf.display()))?; }
            fs::write(&sf, serde_json::to_string_pretty(&s)?)?;
        }
        Ok(json!({"written": written, "theme": theme, "statusLineSet": changed && set_status_line}))
    }
}
