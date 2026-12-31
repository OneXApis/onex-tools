//! Quy tắc do công ty đặt (giống policy.js): file JSON ở nơi người dùng thường không sửa được. Sai định dạng thì bỏ qua và ghi cảnh báo.
use serde_json::Value;
use std::collections::HashMap;
use std::path::PathBuf;

pub const KNOWN: [&str; 3] = ["claude", "codex", "gemini"];

#[derive(Debug, Clone, Default)]
pub struct Policy {
    pub disable_providers: Vec<String>,
    pub disable_health_check: bool,
    pub lock_language: Option<String>,
    pub disable_update_check: bool,
    pub disable_issue_button: bool,
    pub disable_remote_login: bool,
}

pub struct Loaded { pub policy: Policy, pub source: Option<String>, pub problems: Vec<String> }

pub fn policy_path(env: &HashMap<String, String>) -> Option<PathBuf> {
    if let Some(p) = env.get("AI_SWITCH_POLICY").filter(|p| !p.is_empty()) { return Some(PathBuf::from(p)); }
    if cfg!(windows) { return Some(PathBuf::from(env.get("ProgramData").cloned().unwrap_or_else(|| "C:\\ProgramData".into())).join("AI Switch").join("policy.json")); }
    if cfg!(target_os = "macos") { return Some(PathBuf::from("/Library/Application Support/AI Switch/policy.json")); }
    if cfg!(target_os = "linux") { return Some(PathBuf::from("/etc/ai-switch/policy.json")); }
    None
}

pub fn load_policy(file: Option<PathBuf>) -> Loaded {
    let mut out = Loaded { policy: Policy::default(), source: None, problems: vec![] };
    let Some(file) = file else { return out };
    let Ok(raw) = std::fs::read_to_string(&file) else { return out };   // không có file là bình thường
    out.source = Some(file.to_string_lossy().into_owned());
    let Ok(j) = serde_json::from_str::<Value>(raw.trim_start_matches('\u{feff}')) else { out.problems.push("không đọc được JSON".into()); return out };
    let Some(o) = j.as_object() else { out.problems.push("gốc phải là một đối tượng".into()); return out };
    for (k, v) in o {
        match k.as_str() {
            "disableProviders" => match v.as_array().map(|a| a.iter().map(|x| x.as_str().map(String::from)).collect::<Option<Vec<_>>>()) {
                Some(Some(list)) if list.iter().all(|x| KNOWN.contains(&x.as_str())) => { let mut u: Vec<String> = vec![]; for x in list { if !u.contains(&x) { u.push(x); } } out.policy.disable_providers = u; }
                _ => out.problems.push(format!("disableProviders: chỉ nhận {}", KNOWN.join(", "))),
            },
            "lockLanguage" => match v { Value::Null => out.policy.lock_language = None, Value::String(s) if s == "vi" || s == "en" => out.policy.lock_language = Some(s.clone()), _ => out.problems.push("lockLanguage: 'vi', 'en' hoặc null".into()) },
            "disableHealthCheck" | "disableUpdateCheck" | "disableIssueButton" | "disableRemoteLogin" => match v.as_bool() {
                Some(b) => match k.as_str() { "disableHealthCheck" => out.policy.disable_health_check = b, "disableUpdateCheck" => out.policy.disable_update_check = b, "disableIssueButton" => out.policy.disable_issue_button = b, _ => out.policy.disable_remote_login = b },
                None => out.problems.push(format!("{k}: true hoặc false")),
            },
            _ => out.problems.push(format!("khoá lạ: {k}")),
        }
    }
    if out.policy.disable_providers.len() >= KNOWN.len() { out.policy.disable_providers.clear(); out.problems.push("không được tắt cả ba công cụ; bỏ qua disableProviders".into()); }
    out
}
