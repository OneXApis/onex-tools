//! Nhật ký có che dữ liệu nhạy cảm (giống log.js). Mọi dòng đi qua `redact` TRƯỚC khi ghi ra đĩa.
use regex::Regex;
use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::OnceLock;

fn rules() -> &'static Vec<(Regex, &'static str)> {
    static R: OnceLock<Vec<(Regex, &'static str)>> = OnceLock::new();
    R.get_or_init(|| {
        let w = "[A-Za-z0-9_]";
        [
            (r"sk-ant-[A-Za-z0-9_-]{6,}".to_string(), "sk-ant-***"),
            (format!(r"\b(?:ghp|gho|ghs|ghu|github_pat)_{w}{{10,}}"), "***"),
            (r"eyJ[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{6,}\.[A-Za-z0-9_-]{3,}".to_string(), "***jwt***"),
            (r"(?i)\b(Bearer|Basic)\s+[A-Za-z0-9_.~+/=-]{10,}".to_string(), "${1} ***"),
            (r#"(?i)("?(?:access|refresh|id)[_-]?token"?\s*[:=]\s*)"?[^"\s,}]{6,}"?"#.to_string(), "${1}\"***\""),
            (r#"(?i)("?(?:api[_-]?key|secret|password|passwd|authorization|credential)s?"?\s*[:=]\s*)"?[^"\s,}]{4,}"?"#.to_string(), "${1}\"***\""),
            (r"([A-Za-z0-9_.%+-])[A-Za-z0-9_.%+-]*@([A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+)".to_string(), "${1}***@${2}"),
            (r"\b[A-Za-z0-9_-]{32,}\b".to_string(), "***"),
        ].into_iter().map(|(p, to)| (Regex::new(&p).unwrap(), to)).collect()
    })
}

pub fn redact(text: &str, home: &str) -> String {
    let mut s = text.to_string();
    if home.chars().count() > 3 {
        for h in [home.to_string(), home.replace('\\', "/"), home.replace('\\', "\\\\")] {
            if !h.is_empty() { s = s.replace(&h, "~"); }
        }
    }
    for (re, to) in rules() { s = re.replace_all(&s, *to).into_owned(); }
    s
}

#[derive(Clone)]
pub struct Logger {
    pub dir: PathBuf,
    home: String,
    max_bytes: u64,
    keep: usize,
}

impl Logger {
    pub fn new(dir: PathBuf, home: &str) -> Logger { Logger { dir, home: home.into(), max_bytes: 512 * 1024, keep: 3 } }
    pub fn file(&self) -> PathBuf { self.dir.join("ai-switch.log") }
    fn num(&self, i: usize) -> PathBuf { self.dir.join(format!("ai-switch.{i}.log")) }
    fn rotate(&self) {
        let f = self.file();
        match fs::metadata(&f) { Ok(m) if m.len() >= self.max_bytes => {} _ => return }
        let _ = fs::remove_file(self.num(self.keep));
        for i in (1..self.keep).rev() { if self.num(i).exists() { let _ = fs::rename(self.num(i), self.num(i + 1)); } }
        let _ = fs::rename(&f, self.num(1));
    }
    fn write(&self, level: &str, msg: &str, meta: Option<&serde_json::Value>) {
        let _ = fs::create_dir_all(&self.dir);
        self.rotate();
        let m = meta.map(|x| format!(" {x}")).unwrap_or_default();
        let line = redact(&format!("{} {level} {msg}{m}", iso_now()), &self.home);
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(self.file()) { let _ = writeln!(f, "{line}"); }
    }
    pub fn info(&self, m: &str, x: Option<&serde_json::Value>) { self.write("INFO", m, x) }
    pub fn warn(&self, m: &str, x: Option<&serde_json::Value>) { self.write("WARN", m, x) }
    pub fn error(&self, m: &str) { self.write("ERROR", m, None) }
    pub fn tail(&self, n: usize) -> Vec<String> {
        let read = |f: PathBuf| fs::read_to_string(f).map(|t| t.lines().filter(|l| !l.is_empty()).map(String::from).collect::<Vec<_>>()).unwrap_or_default();
        let lines = read(self.file());
        let all = if lines.len() >= n { lines } else { let mut a = read(self.num(1)); a.extend(lines); a };
        let skip = all.len().saturating_sub(n);
        all.into_iter().skip(skip).map(|l| redact(&l, &self.home)).collect()
    }
}

/// Ngày giờ UTC dạng ISO 8601 (YYYY-MM-DDTHH:MM:SS.mmmZ).
pub fn iso_now() -> String {
    let ms = crate::now_ms();
    let (secs, milli) = (ms.div_euclid(1000), ms.rem_euclid(1000));
    let (days, rem) = (secs.div_euclid(86400), secs.rem_euclid(86400));
    let (y, m, d) = civil(days);
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}.{milli:03}Z", rem / 3600, rem % 3600 / 60, rem % 60)
}
pub fn today() -> String { iso_now()[..10].to_string() }
fn civil(z: i64) -> (i64, i64, i64) {
    let z = z + 719468;
    let era = z.div_euclid(146097);
    let doe = z - era * 146097;
    let yoe = (doe - doe / 1460 + doe / 36524 - doe / 146096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    (if m <= 2 { y + 1 } else { y }, m, d)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn redacts_secrets_emails_and_home() {
        let s = redact("tok sk-ant-abcdef123456 mail minh@congty.vn dir C:\\Users\\x\\f Bearer abcdefghij1234 \"refresh_token\": \"abcdefgh\"", "C:\\Users\\x");
        assert!(!s.contains("abcdef123456") && !s.contains("minh@") && !s.contains("C:\\Users\\x") && !s.contains("abcdefghij1234") && !s.contains("abcdefgh\""), "{s}");
        assert!(s.contains("m***@congty.vn") && s.contains("~\\f"), "{s}");
    }
    #[test]
    fn iso_date() { assert_eq!(&iso_now()[..2], "20"); assert_eq!(civil(0), (1970, 1, 1)); assert_eq!(civil(20_817), (2026, 12, 30)); }
}
