//! Nhắc trước khi hết hạn đăng nhập (giống watch.js). Hàm thuần.
use crate::Entry;
use std::collections::HashMap;

pub struct Due { pub key: String, pub provider: String, pub name: String, pub expired: bool, pub days: Option<i64> }

/// Cần nhắc: đã hết hạn hoặc còn <= `within` ngày. Mỗi tài khoản tối đa một lần mỗi ngày.
pub fn due_reminders(all: &[(String, Vec<Entry>)], notified: &HashMap<String, String>, today: &str, within: i64) -> Vec<Due> {
    let mut out = vec![];
    for (provider, profiles) in all {
        for pr in profiles {
            let h = &pr.health;
            let key = format!("{provider}/{}", pr.name);
            let expired = h.state == "relogin" && (h.reason == "expired" || h.reason == "rejected");
            let soon = h.state == "check" && h.reason == "expiring" && h.days.map(|d| d <= within).unwrap_or(false);
            if !(expired || soon) || notified.get(&key).map(|d| d == today).unwrap_or(false) { continue; }
            out.push(Due { key, provider: provider.clone(), name: pr.name.clone(), expired, days: h.days });
        }
    }
    out
}
