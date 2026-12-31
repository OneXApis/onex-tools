//! Phần thuần của kiểm tra đăng nhập và lệnh đăng nhập (giống health.js).
use crate::err::{fail, Fail};
use regex::Regex;
use serde_json::Value;
use std::collections::HashMap;

pub const WARN_DAYS: i64 = 7;
const DAY_MS: i64 = 86_400_000;

pub struct Expiry {
    pub at: i64,
    pub days: i64,
    pub expired: bool,
}

/// Hạn đăng nhập THẬT của Claude Code: refreshTokenExpiresAt (ms).
pub fn claude_expiry(creds: &Value, now_ms: i64) -> Option<Expiry> {
    let o = creds.get("claudeAiOauth")?;
    let t = o.get("refreshTokenExpiresAt")?.as_f64()? as i64;
    Some(Expiry { at: t, days: (t - now_ms).div_euclid(DAY_MS), expired: t <= now_ms })
}

#[derive(Default, Debug, Clone)]
pub struct RunResult {
    pub code: Option<i32>,
    pub stdout: String,
    pub stderr: String,
    pub timed_out: bool,
    pub error: Option<String>, // "ENOENT" | "spawn"
}

/// Phân loại một lần chạy `claude -p "hi"`. Không bao giờ trả nội dung trả lời, chỉ trạng thái.
pub fn classify_check(r: &RunResult) -> (&'static str, &'static str) {
    if r.timed_out {
        return ("unknown", "timeout");
    }
    if let Some(e) = &r.error {
        return ("unknown", if e == "ENOENT" { "noCli" } else { "spawn" });
    }
    // stream-json: lấy sự kiện "result"; CLI cũ chỉ in một dòng thì lấy dòng JSON cuối.
    let rows: Vec<Value> = r.stdout.lines().filter_map(|l| serde_json::from_str(l.trim()).ok()).collect();
    let parsed: Option<Value> = rows.iter().rev().find(|x| x.get("type").and_then(|t| t.as_str()) == Some("result")).or(rows.last()).cloned();
    let is_err = parsed.as_ref().and_then(|p| p.get("is_error")).and_then(|x| x.as_bool()).unwrap_or(false);
    if r.code == Some(0) && !is_err {
        return ("ok", "ok");
    }
    let mut text = String::new();
    for k in ["result", "error"] {
        if let Some(s) = parsed.as_ref().and_then(|p| p.get(k)).and_then(|x| x.as_str()) {
            text.push_str(s);
            text.push(' ');
        }
    }
    text.push_str(&r.stderr);
    let text: String = text.chars().take(4000).collect();
    let re = |p: &str| Regex::new(&format!("(?i){p}")).unwrap().is_match(&text);
    if re(r"please run /login|invalid api key|(oauth )?token (has )?(expired|been revoked)|authentication[_ ]error|not logged in|invalid[_ ]bearer|\b401\b|unauthorized|refresh token") {
        return ("relogin", "rejected");
    }
    if re(r"usage limit|rate[ _]limit|limit reached|(hit|reached) (your )?([\w-]+ )?limit|weekly limit|\b429\b|overloaded|credit balance|quota") {
        return ("limited", "limited");
    }
    if re(r"ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|network|fetch failed|getaddrinfo|socket hang up") {
        return ("unknown", "network");
    }
    ("unknown", "other")
}

/// Môi trường sạch: khoá API / token / nhà cung cấp khác sẽ che mất trạng thái đăng nhập thật.
pub fn clean_env(env: &HashMap<String, String>) -> HashMap<String, String> {
    let strip = Regex::new(r"^(ANTHROPIC_API_KEY|ANTHROPIC_AUTH_TOKEN|ANTHROPIC_BASE_URL|CLAUDE_CODE_OAUTH_TOKEN|CLAUDE_CODE_USE_BEDROCK|CLAUDE_CODE_USE_VERTEX|CLAUDE_CODE_USE_FOUNDRY|CLAUDE_CONFIG_DIR)$").unwrap();
    env.iter().filter(|(k, _)| !strip.is_match(k)).map(|(k, v)| (k.clone(), v.clone())).collect()
}

/// Tham số cho `claude -p "hi"`: không công cụ, không MCP, không lệnh/skill, không đọc cài đặt người dùng, không lưu phiên.
pub fn check_args(model: &str) -> Vec<String> {
    ["-p", "hi", "--output-format", "stream-json", "--verbose", "--model", model, "--tools", "", "--no-session-persistence", "--disable-slash-commands", "--strict-mcp-config", "--setting-sources", "project"].iter().map(|s| s.to_string()).collect()
}

fn email_ok(e: &str) -> bool {
    let bad = |c: char| c.is_whitespace() || "\"'&|<>^%`$()".contains(c);
    match e.split_once('@') {
        Some((l, d)) => !l.is_empty() && l.chars().count() <= 64 && !d.is_empty() && d.chars().count() <= 190 && !l.chars().any(bad) && !d.chars().any(bad) && !d.contains('@'),
        None => false,
    }
}

/// Lệnh đăng nhập (argv đã kiểm tra).
pub fn login_argv(provider: &str, email: &str, sso: bool) -> Result<Vec<String>, Fail> {
    match provider {
        "claude" => {
            let mut a: Vec<String> = ["claude", "auth", "login"].iter().map(|s| s.to_string()).collect();
            if !email.is_empty() {
                if !email_ok(email) {
                    return Err(fail("badEmail", "Email không hợp lệ"));
                }
                a.push("--email".into());
                a.push(email.into());
            }
            if sso {
                a.push("--sso".into());
            }
            Ok(a)
        }
        "codex" => Ok(vec!["codex".into(), "login".into()]),
        "gemini" => Ok(vec!["gemini".into()]),
        _ => Err(fail("badProvider", "Nhà cung cấp không hợp lệ")),
    }
}

/// Gợi ý tên profile duy nhất từ email: an, an-2, an-3...
pub fn unique_name(email: &str, taken: &[String]) -> String {
    let local = if email.is_empty() { "tai-khoan" } else { email.split('@').next().unwrap_or("tai-khoan") };
    let mut base: String = local.chars().map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '.' || c == '-' { c } else { '_' }).collect();
    base = base.trim_start_matches('.').to_string();
    if base.is_empty() {
        base = "tai-khoan".into();
    }
    let base: String = base.chars().take(60).collect();
    let set: std::collections::HashSet<String> = taken.iter().map(|s| s.to_lowercase()).collect();
    let (mut n, mut i) = (base.clone(), 2);
    while set.contains(&n.to_lowercase()) {
        n = format!("{base}-{i}");
        i += 1;
    }
    n
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn r(code: i32, out: &str, err: &str) -> RunResult { RunResult { code: Some(code), stdout: out.into(), stderr: err.into(), ..Default::default() } }

    #[test]
    fn classify_ok_rejected_limited_network_other() {
        assert_eq!(classify_check(&r(0, r#"{"is_error":false,"result":"Hi"}"#, "")), ("ok", "ok"));
        assert_eq!(classify_check(&r(1, r#"{"is_error":true,"result":"Please run /login"}"#, "")), ("relogin", "rejected"));
        assert_eq!(classify_check(&r(1, "", "HTTP 401 Unauthorized")), ("relogin", "rejected"));
        assert_eq!(classify_check(&r(1, r#"{"is_error":true,"result":"Usage limit reached"}"#, "")), ("limited", "limited"));
        assert_eq!(classify_check(&r(1, r#"{"is_error":true,"result":"You've hit your weekly limit · resets Jan 2, 2027, 9pm"}"#, "")), ("limited", "limited"));
        assert_eq!(classify_check(&r(1, "", "getaddrinfo ENOTFOUND")), ("unknown", "network"));
        assert_eq!(classify_check(&r(1, "", "boom")), ("unknown", "other"));
        assert_eq!(classify_check(&RunResult { timed_out: true, ..Default::default() }), ("unknown", "timeout"));
        assert_eq!(classify_check(&RunResult { error: Some("ENOENT".into()), ..Default::default() }), ("unknown", "noCli"));
        // "4010" không phải 401
        assert_eq!(classify_check(&r(1, "", "code 4010")), ("unknown", "other"));
    }

    #[test]
    fn expiry_days() {
        let now = 1_000_000_000_000i64;
        let c = json!({"claudeAiOauth": {"refreshTokenExpiresAt": now + 3 * 86_400_000 + 5}});
        let e = claude_expiry(&c, now).unwrap();
        assert_eq!((e.days, e.expired), (3, false));
        assert!(claude_expiry(&json!({"claudeAiOauth": {"refreshTokenExpiresAt": now - 1}}), now).unwrap().expired);
        assert!(claude_expiry(&json!({}), now).is_none());
    }

    #[test]
    fn clean_env_strips_credentials_and_config_dir() {
        let mut e = HashMap::new();
        for k in ["ANTHROPIC_API_KEY", "CLAUDE_CONFIG_DIR", "CLAUDE_CODE_OAUTH_TOKEN", "PATH"] { e.insert(k.to_string(), "x".to_string()); }
        let c = clean_env(&e);
        assert_eq!(c.keys().cloned().collect::<Vec<_>>(), vec!["PATH".to_string()]);
    }

    #[test]
    fn login_argv_validates_email() {
        assert_eq!(login_argv("claude", "a@x.vn", false).unwrap(), vec!["claude", "auth", "login", "--email", "a@x.vn"]);
        assert_eq!(login_argv("claude", "bad@x.vn&calc", false).unwrap_err().code, "badEmail");
        assert_eq!(login_argv("claude", "no-at", false).unwrap_err().code, "badEmail");
        assert_eq!(login_argv("codex", "", false).unwrap(), vec!["codex", "login"]);
        assert_eq!(login_argv("zzz", "", false).unwrap_err().code, "badProvider");
    }

    #[test]
    fn unique_names() {
        assert_eq!(unique_name("An.Nguyen@x.vn", &[]), "An.Nguyen");
        assert_eq!(unique_name("an@x.vn", &["AN".into(), "an-2".into()]), "an-3");
        assert_eq!(unique_name("", &[]), "tai-khoan");
        assert_eq!(unique_name("..@x.vn", &[]), "tai-khoan");
    }
}
