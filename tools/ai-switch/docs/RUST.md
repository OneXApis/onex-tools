# Lõi Rust của AI Switch (đang chuyển dần)

Mục tiêu: thay lõi JavaScript bằng Rust để có một lõi dùng chung cho CLI và giao diện, file nhỏ và mở nhanh (xem số đo ở `docs/TOOL-STANDARD.md` mục 2). Làm từng giai đoạn; bản Electron hiện tại vẫn là bản phát hành chính cho đến khi giai đoạn cuối xong.

## Hiện trạng

| Giai đoạn | Trạng thái |
|---|---|
| 1. Lõi `aisw-core` (`rust/core`): kho profile, lưu/chuyển/đổi tên/xoá, thùng rác, siêu dữ liệu, đồng bộ token xoay, đăng nhập dở dang và đăng nhập hộ, kiểm tra thật (`hi`), chế độ thư mục riêng (macOS), nhật ký che dữ liệu, chính sách, nhắc hạn, chẩn đoán, xuất/nhập giao diện | Xong, có test |
| 2. CLI `aisw` (`rust/cli`) | Xong; qua cùng bộ test CLI của bản JS |
| 3. Vỏ Tauri 2 (`rust/app`): một lệnh `ipc` thay các handler của `main.js`, khay, thông báo, hộp thoại, chế độ kiểm thử | Xong; e2e 132/132 bước trên bản chạy thẳng và bản đã cài |
| 4. Bộ cài Windows thay Electron | Xong từ 0.5.0 (`npm run tauri:build` → `dist-tauri/`) |
| 5. Bản macOS bằng Tauri | Chưa làm; macOS vẫn dùng Electron cho đến khi kiểm chứng trên Mac |

Giao diện web (`renderer/`) dùng chung cho cả hai vỏ. `scripts/prepare-tauri-ui.js` sinh cầu nối `tauri-api.js` từ chính `preload.js` (nên không lệch) và nới CSP đúng một chỗ.

Khác biệt đã biết so với Electron: bản Tauri không có API chụp cửa sổ nên `smoke:tauri` bỏ qua kiểm tra ảnh (vẫn kiểm giao diện qua DOM); thông báo hết hạn chưa có hành vi "bấm vào thông báo mở cửa sổ" (plugin thông báo trên máy tính chưa hỗ trợ); khay và thông báo mới được kiểm là không lỗi khi bật, chưa có e2e riêng.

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

`aisw.exe` (CLI Rust): 1,5 MB, không cần Node.js. Bộ cài Tauri: 2,3 MiB; cài xong 6,3 MB; cửa sổ hiện sau 0,2 giây; RAM riêng thực khoảng 78 MB (Electron khoảng 79 MB, vì cả hai dùng Chromium).
