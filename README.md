# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [claude-switch](tools/claude-switch/README.md) | Lưu và chuyển nhanh giữa nhiều tài khoản Claude Code, không cần login lại (Windows, macOS, Linux) |
| [ai-switch](tools/ai-switch/README.md) | Ứng dụng desktop chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI, báo tài khoản nào cần đăng nhập lại, đăng nhập tài khoản mới chỉ một lần bấm (Windows; macOS chưa có bản dựng sẵn). **Tải bản cài ở [Releases](https://github.com/OneXApis/onex-tools/releases), không cần clone hay build** |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng.

## Tải bản cài sẵn (không cần clone, không cần build)

Tool có giao diện (hiện là [ai-switch](tools/ai-switch/README.md)) được phát hành dưới dạng file cài ở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)**: tải đúng file cho hệ điều hành của bạn rồi chạy. Mỗi bản kèm file băm SHA256 (`SHA256SUMS-<hệ điều hành>.txt`) để kiểm tra file. Bản dựng sẵn **chưa ký số** nên Windows/macOS sẽ cảnh báo lần đầu; hướng dẫn nằm trong README của từng tool.

## Cài nhanh bằng Claude

Clone repo, mở Claude Code trong thư mục repo rồi nói: **"cài claude-switch"**. Claude đọc `CLAUDE.md` và `tools/claude-switch/SETUP.md` rồi cài từng bước
(PATH, lưu tài khoản, hook tự lưu), hỏi bạn ở những chỗ cần quyết định và báo rõ cái gì đã kiểm chứng. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.
