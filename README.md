# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [claude-switch](tools/claude-switch/README.md) | Lưu và chuyển nhanh giữa nhiều tài khoản Claude Code, không cần login lại (Windows, macOS, Linux) |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng.

## Cài nhanh bằng Claude

Clone repo, mở Claude Code trong thư mục repo rồi nói: **"cài claude-switch"**. Claude đọc `CLAUDE.md` và `tools/claude-switch/SETUP.md` rồi cài từng bước
(PATH, lưu tài khoản, hook tự lưu), hỏi bạn ở những chỗ cần quyết định và báo rõ cái gì đã kiểm chứng. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.
