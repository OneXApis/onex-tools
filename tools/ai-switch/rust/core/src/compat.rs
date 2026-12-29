//! Tương thích với CLI bên ngoài (giống compat.js): chỉ CẢNH BÁO khi gặp phiên bản chưa từng thử.
use regex::Regex;

pub struct Compat {
    pub state: &'static str, // ok | untested | unknown | missing
    pub version: Option<String>,
}

fn parse_version(text: &str) -> Option<(u32, u32, String)> {
    let re = Regex::new(r"(\d+)\.(\d+)\.(\d+)").unwrap();
    let c = re.captures(text)?;
    Some((c[1].parse().ok()?, c[2].parse().ok()?, c[0].to_string()))
}

/// Đã thử với Claude Code 2.1.x.
pub fn compat_state(provider: &str, version_text: &str, found: bool) -> Compat {
    if !found {
        return Compat { state: "missing", version: None };
    }
    let Some((major, minor, text)) = parse_version(version_text) else {
        return Compat { state: "unknown", version: None };
    };
    if provider != "claude" {
        return Compat { state: "untested", version: Some(text) };
    }
    Compat { state: if major == 2 && minor == 1 { "ok" } else { "untested" }, version: Some(text) }
}

/// Hook của cswitch trong settings.json của Claude Code (cùng ghi vào thư mục profile).
pub fn detect_cswitch_hook(settings_text: &str) -> (bool, Vec<String>) {
    let t = settings_text.trim_start_matches('\u{feff}');
    let Ok(j) = serde_json::from_str::<serde_json::Value>(t) else { return (false, vec![]) };
    let Some(h) = j.get("hooks").and_then(|x| x.as_object()) else { return (false, vec![]) };
    let events: Vec<String> = h.iter().filter(|(_, v)| v.to_string().to_lowercase().contains("cswitch")).map(|(k, _)| k.clone()).collect();
    (!events.is_empty(), events)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn states() {
        assert_eq!(compat_state("claude", "2.1.358 (Claude Code)", true).state, "ok");
        assert_eq!(compat_state("claude", "2.2.0", true).state, "untested");
        assert_eq!(compat_state("codex", "codex-cli 0.180.0", true).state, "untested");
        assert_eq!(compat_state("claude", "không có số", true).state, "unknown");
        assert_eq!(compat_state("claude", "", false).state, "missing");
    }
    #[test]
    fn cswitch_hook() {
        assert_eq!(detect_cswitch_hook(r#"{"hooks":{"Stop":[{"command":"cswitch sync"}],"Other":[]}}"#), (true, vec!["Stop".to_string()]));
        assert!(!detect_cswitch_hook("không phải json").0);
    }
}
