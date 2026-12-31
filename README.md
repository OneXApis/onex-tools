# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [ai-switch](tools/ai-switch/README.md) | Ứng dụng desktop chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI, báo tài khoản nào cần đăng nhập lại, đăng nhập tài khoản mới chỉ một lần bấm (Windows; macOS chưa có bản dựng sẵn). **Tải bản cài Windows: [AI-Switch-Setup-0.7.0-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.7.0/AI-Switch-Setup-0.7.0-x64.exe) (không cần clone hay build)** |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng. Tool mới theo [chuẩn xây dựng tool](docs/TOOL-STANDARD.md) (kiến trúc lõi + CLI + GUI, kiểm thử, phát hành, đa nền tảng).

## Tải bản cài sẵn (không cần clone, không cần build)

Tool có giao diện (hiện là [ai-switch](tools/ai-switch/README.md)) được phát hành dưới dạng file cài ở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)**. Trạng thái hiện tại: **Windows có bản cài (chưa ký số); macOS chưa có bản dựng sẵn** (cần máy Mac hoặc Codemagic, xem [tools/ai-switch/docs/RELEASE.md](tools/ai-switch/docs/RELEASE.md)). Nếu trang Releases chưa có bản nào thì bản cài chưa được phát hành: lúc đó hãy chạy từ mã nguồn theo README của tool.

## Dùng AI Switch với Claude

Mở Claude Code trong thư mục repo và nói: **"cài ai-switch"**. Claude đọc `CLAUDE.md` và `tools/ai-switch/README.md`, rồi cài từng bước (bản cài hoặc dòng lệnh `aisw`, gắn hook tự lưu token), hỏi bạn ở những chỗ cần quyết định. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.

Chưa có bản dựng sẵn cho Linux và Mac Intel: chạy `aisw` từ mã nguồn bằng Node 20+ (`node tools/ai-switch/bin/aisw.js <lệnh>`).
