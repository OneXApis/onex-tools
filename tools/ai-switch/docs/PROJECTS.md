# Dự án: mở đúng thư mục với đúng tài khoản

> Có từ bản 0.8.1 (chưa phát hành). Chỉ có ở ứng dụng và lệnh `aisw`, không có ở bản Electron dùng để phát triển.

Mỗi dự án lưu một thư mục và một tài khoản. Bấm **Mở** là terminal chạy Claude Code hoặc Codex ngay trong thư mục đó, bằng tài khoản đó, trong một phiên riêng. Tài khoản chính của máy giữ nguyên.

## Dùng hằng ngày

1. Bấm **Dự án** ở thanh bên → **Thêm dự án**. Hoặc trong menu ⋯ của một tài khoản, chọn **Tạo dự án với tài khoản này**.
2. Chọn thư mục. Tên dự án tự lấy theo tên thư mục, bạn đổi được trước khi lưu.
3. Chọn công cụ và tài khoản rồi bấm **Lưu dự án**.

**Tự chọn tài khoản nên dùng** (mặc định): mỗi lần mở, app lấy tài khoản đã ghim trước, rồi tài khoản có limit tuần sắp reset, rồi tài khoản đã dùng ít nhất. Tài khoản hết limit hoặc cần đăng nhập lại bị bỏ qua. Danh sách chính và Auto Switch cũng theo thứ tự này. Phiên đã mở không tự đổi tài khoản.

Mở phiên dùng lệnh `aisw` đi kèm ứng dụng trên Windows, macOS và gói `.deb`. Bản AppImage cần [cài `aisw`](../README.md#dòng-lệnh-aisw-cùng-lõi-cùng-kho-profile-với-ứng-dụng) cùng phiên bản.

Gemini CLI chưa có chế độ phiên riêng nên không dùng được ở đây.

## Nâng cao

- **Model:** để trống thì theo mặc định của công cụ.

Các mục sau chỉ dành cho Claude Code:

- **OneX Standard** (chỉ hiện khi máy có `~/onex-claude-standard`): nạp đủ skill, hook và agent cho phiên đó. Nếu plugin đã cài cho toàn máy thì không cần bật, tránh nạp trùng. Chỉ chọn vài skill thì app nạp riêng phần hướng dẫn, không kèm hook và script.
- **Máy chủ MCP:** mỗi dòng `tên=https://địa-chỉ`, thêm vào cấu hình sẵn có. Không ghi mật khẩu, khoá hay tham số trong địa chỉ.
- **API riêng tương thích Claude:** địa chỉ `https://` và tên biến môi trường chứa khoá, dạng `AISW_TEAM_KEY`. Không dán khoá vào ứng dụng. Khi dùng API riêng thì không cần tài khoản. Nội dung bạn gửi sẽ tới địa chỉ đó nên chỉ dùng nơi bạn tin tưởng.

## Dòng lệnh

```sh
aisw projects                      # danh sách dự án đã lưu
aisw projects save web web.json    # lưu từ file
aisw work web                      # mở
aisw projects rm web               # xoá mục đã lưu, không đụng thư mục
```

```json
{"dir":"C:\\du-an\\web","provider":"claude","profile":"@best"}
```

`"@best"` là tự chọn tài khoản. Dữ liệu nằm ở `~/.ai-switch/workspace.json` trên máy bạn.
