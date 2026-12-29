//! Lõi AI Switch bằng Rust: dùng chung cho CLI (`aisw`) và giao diện. Không bao giờ trả token ra ngoài:
//! mọi hàm công khai chỉ trả email/gói/tên profile/trạng thái.
pub mod compat;
pub mod err;
pub mod exec;
pub mod health;
mod store;
pub use store::*;
