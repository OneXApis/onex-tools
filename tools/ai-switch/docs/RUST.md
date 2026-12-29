# Lõi Rust của AI Switch (đang chuyển dần)

Mục tiêu: thay lõi JavaScript bằng Rust để có một lõi dùng chung cho CLI và giao diện, file nhỏ và mở nhanh (xem số đo ở `docs/TOOL-STANDARD.md` mục 2). Làm từng giai đoạn; bản Electron hiện tại vẫn là bản phát hành chính cho đến khi giai đoạn cuối xong.

## Hiện trạng

| Giai đoạn | Trạng thái |
|---|---|
| 1. Lõi `aisw-core` (`rust/core`): kho profile, lưu/chuyển/đổi tên/xoá, thùng rác, siêu dữ liệu, đồng bộ token xoay, đăng nhập dở dang, kiểm tra thật (`hi`), **chế độ thư mục riêng (macOS)** | Xong, có test |
| 2. CLI `aisw` (`rust/cli`): list, current, use, run, save, sync, login, rename, rm, trash, restore, health, doctor, completions | Xong; qua **cùng bộ test** CLI của bản JS |
| 3. Vỏ Tauri 2 dùng lõi qua lệnh Tauri (giao diện web giữ nguyên) | **Chưa làm**: cần chuyển các lệnh IPC còn lại (cài đặt, cập nhật, đăng nhập hộ, báo cáo chẩn đoán, đồng bộ giao diện, khay, nhắc hạn) |
| 4. Bộ cài Tauri thay Electron, e2e 132 bước chạy trên Tauri | Chưa làm |

Chưa có trong Rust: `remote-login.js` (đăng nhập hộ), `uisync.js`, `diagnostics.js`, `policy.js`, `update.js`, `watch.js`, tray. Các phần này chỉ cần khi có vỏ giao diện (giai đoạn 3).

## Cách kiểm chứng (đối chiếu với bản JS)

```
npm run rust:parity        # dựng, chạy test Rust, rồi chạy cli.test.js + managed.test.js vào file aisw của Rust
cargo test --release --manifest-path rust/Cargo.toml     # chỉ test Rust
AISW_NATIVE=<đường dẫn aisw> node --test test/cli.test.js  # chạy tay một bộ test với file Rust
```

Bộ test của bản JS là đặc tả: bản Rust phải cho cùng mã thoát và cùng JSON. `AISW_NATIVE` chọn file chạy; không đặt thì test chạy bản JS.

## Quy ước

- Lõi không biết giao diện, không import Tauri. Lỗi là mã (`fail("noProfile", ...)`), giống `errors.js`.
- Không bao giờ trả token: hàm công khai chỉ trả tên, email, gói, trạng thái.
- Chỉ phụ thuộc `serde_json` và `regex` (cố ý ít).
- Chế độ thư mục riêng (`managed`) bật mặc định trên macOS, đổi bằng `AI_SWITCH_MANAGED=0|1`. Chưa kiểm chứng trên Mac thật (xem `docs/MAC-CHECKLIST.md`).

## Số đo (Windows 11, bản release)

`aisw.exe` (CLI Rust): khoảng 1,5 MB. Bản JS cần Node.js để chạy CLI.
