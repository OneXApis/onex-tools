//! Báo có bản mới (phần thuần, giống update.js): chọn bản mới nhất cho AI Switch và chỉ cho mở liên kết thuộc repo này.
use serde_json::Value;

pub const REPO: &str = "OneXApis/onex-tools";

fn parse_ver(s: &str) -> Option<[u64; 3]> {
    let p: Vec<&str> = s.split('.').collect();
    if p.len() != 3 { return None; }
    Some([p[0].parse().ok()?, p[1].parse().ok()?, p[2].parse().ok()?])
}
/// a mới hơn b?
pub fn newer(a: &str, b: &str) -> bool {
    match (parse_ver(a), parse_ver(b)) { (Some(x), Some(y)) => x > y, _ => false }
}
pub struct Release { pub version: String, pub url: String }
/// Thẻ ai-switch-vX.Y.Z mới nhất, bỏ bản nháp (bản tiền phát hành vẫn tính).
pub fn latest_from(releases: &Value) -> Option<Release> {
    let mut best: Option<Release> = None;
    for r in releases.as_array().map(|a| a.as_slice()).unwrap_or(&[]) {
        if r.get("draft").and_then(|x| x.as_bool()) == Some(true) { continue; }
        let Some(tag) = r.get("tag_name").and_then(|x| x.as_str()) else { continue };
        let Some(v) = tag.strip_prefix("ai-switch-v") else { continue };
        if parse_ver(v).is_none() { continue; }
        if best.as_ref().map(|b| newer(v, &b.version)).unwrap_or(true) {
            best = Some(Release { version: v.into(), url: r.get("html_url").and_then(|x| x.as_str()).map(String::from).unwrap_or_else(|| format!("https://github.com/{REPO}/releases")) });
        }
    }
    best
}
pub fn safe_release_url(u: &str) -> String {
    if u.starts_with(&format!("https://github.com/{REPO}/")) { u.to_string() } else { format!("https://github.com/{REPO}/releases") }
}
/// Quyết định cuối cùng từ danh sách bản phát hành. Trả JSON { state, version?, url? } giống bản JS.
pub fn decide(releases: &Value, current: &str) -> Value {
    use serde_json::json;
    match latest_from(releases) {
        None => json!({"state": "none"}),
        Some(b) => if newer(&b.version, current) { json!({"state": "available", "version": b.version, "url": safe_release_url(&b.url)}) } else { json!({"state": "current", "version": b.version}) },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn picks_ai_switch_tags_only() {
        let r = json!([{"tag_name": "claude-switch-v99.0.0"}, {"tag_name": "ai-switch-v0.4.0", "html_url": "https://github.com/OneXApis/onex-tools/releases/tag/ai-switch-v0.4.0"}, {"tag_name": "ai-switch-v9.9.9", "draft": true}, {"tag_name": "ai-switch-v0.10.0"}]);
        assert_eq!(latest_from(&r).unwrap().version, "0.10.0");
        assert_eq!(decide(&r, "0.4.0")["state"], "available");
        assert_eq!(decide(&r, "0.10.0")["state"], "current");
        assert!(safe_release_url("https://evil.example/x").ends_with("/releases"));
    }
}
