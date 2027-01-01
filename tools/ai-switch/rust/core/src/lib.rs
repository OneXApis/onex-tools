//! Lõi AI Switch bằng Rust: dùng chung cho CLI (`aisw`) và giao diện. Không bao giờ trả token ra ngoài:
//! mọi hàm công khai chỉ trả email/gói/tên profile/trạng thái.
pub mod autostart;
pub mod compat;
pub mod diagnostics;
pub mod err;
pub mod exec;
pub mod health;
pub mod log;
pub mod policy;
pub mod remote;
pub mod terminal;
pub mod uisync;
pub mod update;
pub mod signed;
pub mod watch;
mod store;
pub use store::*;
