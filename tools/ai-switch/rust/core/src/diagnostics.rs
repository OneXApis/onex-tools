//! Báo cáo chẩn đoán (giống diagnostics.js): không bao giờ chứa token; email và thư mục người dùng bị che.
use crate::log::redact;
use crate::Entry;

pub struct AppInfo { pub version: String, pub packaged: bool, pub runtime: String, pub platform: String, pub arch: String, pub os_version: String, pub locale: String }
pub struct CliInfo { pub id: String, pub version: Option<String>, pub state: String }
pub struct Summary { pub id: String, pub total: usize, pub ok: usize, pub check: usize, pub relogin: usize, pub signed_in: bool }

pub fn summarize(id: &str, profiles: &[Entry], signed_in: bool) -> Summary {
    let c = |s: &str| profiles.iter().filter(|x| x.health.state == s).count();
    Summary { id: id.into(), total: profiles.len(), ok: c("ok"), check: c("check"), relogin: c("relogin"), signed_in }
}

pub fn build_report(app: &AppInfo, clis: &[CliInfo], providers: &[Summary], log_tail: &[String], home: &str) -> String {
    let mut l: Vec<String> = vec![
        "AI Switch: báo cáo chẩn đoán".into(),
        format!("Phiên bản: {} ({})", app.version, if app.packaged { "bản cài" } else { "chạy từ mã nguồn" }),
        format!("Giao diện: {}", app.runtime),
        format!("Hệ điều hành: {} {} {}", app.platform, app.arch, app.os_version).trim().to_string(),
        format!("Ngôn ngữ hệ thống: {}", app.locale),
        String::new(),
        "Công cụ dòng lệnh:".into(),
    ];
    for c in clis { l.push(format!("  {}: {} ({})", c.id, c.version.clone().unwrap_or_else(|| "không tìm thấy hoặc không đọc được phiên bản".into()), c.state)); }
    l.push(String::new());
    l.push("Tài khoản đã lưu (chỉ đếm, không kèm email hay token):".into());
    for p in providers {
        l.push(format!("  {}: {} profile, bình thường {}, cần chú ý {}, cần đăng nhập lại {}; {}", p.id, p.total, p.ok, p.check, p.relogin, if p.signed_in { "đang đăng nhập trên máy" } else { "chưa đăng nhập trên máy" }));
    }
    l.push(String::new());
    l.push("Nhật ký gần đây:".into());
    if log_tail.is_empty() { l.push("  (trống)".into()); } else { l.extend(log_tail.iter().map(|x| format!("  {x}"))); }
    redact(&l.join("\n"), home)
}
