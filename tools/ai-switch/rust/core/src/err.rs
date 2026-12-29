//! Lỗi có mã + tham số: giao diện dịch theo mã, message tiếng Việt giữ làm mặc định (giống errors.js).
use serde_json::{json, Value};

#[derive(Debug, Clone)]
pub struct Fail {
    pub code: String,
    pub message: String,
    pub params: Value,
}

pub type R<T> = Result<T, Fail>;

pub fn fail(code: &str, message: impl Into<String>) -> Fail {
    Fail { code: code.into(), message: message.into(), params: json!({}) }
}
pub fn fail_p(code: &str, message: impl Into<String>, params: Value) -> Fail {
    Fail { code: code.into(), message: message.into(), params }
}

impl std::fmt::Display for Fail {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "{}", self.message)
    }
}
impl std::error::Error for Fail {}
impl From<std::io::Error> for Fail {
    fn from(e: std::io::Error) -> Self {
        fail("io", e.to_string())
    }
}
impl From<serde_json::Error> for Fail {
    fn from(e: serde_json::Error) -> Self {
        fail("json", e.to_string())
    }
}
