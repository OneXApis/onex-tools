# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [ai-switch](tools/ai-switch/README.md) | Ứng dụng desktop cho Windows, macOS và Linux: chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI, xem mức đã dùng và giờ reset, báo tài khoản cần đăng nhập lại. **Tải: [Windows](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.4/AI-Switch-Setup-0.7.4-x64.exe) · [macOS](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.4/AI-Switch-0.7.4-universal.zip) · [Ubuntu/Debian](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.4/AI-Switch-0.7.4-linux-x64.deb) · [Linux khác](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.4/AI-Switch-0.7.4-linux-x64.AppImage)** |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng. Tool mới theo [chuẩn xây dựng tool](docs/TOOL-STANDARD.md) (kiến trúc lõi + CLI + GUI, kiểm thử, phát hành, đa nền tảng).

## Tải bản cài sẵn (không cần clone, không cần build)

Bấm link trong bảng trên, hoặc vào trang **[Releases](https://github.com/OneXApis/onex-tools/releases)** để lấy mọi phiên bản. Cách cài từng bước: [tools/ai-switch/README.md](tools/ai-switch/README.md#tải-và-cài).

## Dùng AI Switch với Claude

Mở Claude Code trong thư mục repo và nói: **"cài ai-switch"**. Claude đọc `CLAUDE.md` và `tools/ai-switch/README.md`, rồi cài từng bước (bản cài hoặc dòng lệnh `aisw`, gắn hook tự lưu token), hỏi bạn ở những chỗ cần quyết định. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.
