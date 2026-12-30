# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [claude-switch](tools/claude-switch/README.md) | Lưu và chuyển nhanh giữa nhiều tài khoản Claude Code, không cần login lại (Windows, macOS, Linux) |
| [ai-switch](tools/ai-switch/README.md) | Ứng dụng desktop chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI, báo tài khoản nào cần đăng nhập lại, đăng nhập tài khoản mới chỉ một lần bấm (Windows; macOS chưa có bản dựng sẵn). **Tải bản cài Windows: [AI-Switch-Setup-0.6.0-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.6.0/AI-Switch-Setup-0.6.0-x64.exe) (không cần clone hay build)** |
| [pr-check](tools/pr-check/README.md) | Kiểm tra nhánh, commit, tiêu đề PR và 5 ngôn ngữ theo quy trình OneX **trước khi mở PR** (không chạy build, chỉ đọc git) |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng. Tool mới theo [chuẩn xây dựng tool](docs/TOOL-STANDARD.md) (kiến trúc lõi + CLI + GUI, kiểm thử, phát hành, đa nền tảng).

## Tải bản cài sẵn (không cần clone, không cần build)

Tool có giao diện (hiện là [ai-switch](tools/ai-switch/README.md)) được phát hành dưới dạng file cài ở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)**. Trạng thái hiện tại: **Windows có bản cài (chưa ký số); macOS chưa có bản dựng sẵn** (cần máy Mac hoặc Codemagic, xem [tools/ai-switch/docs/RELEASE.md](tools/ai-switch/docs/RELEASE.md)). Nếu trang Releases chưa có bản nào thì bản cài chưa được phát hành: lúc đó hãy chạy từ mã nguồn theo README của tool.

## claude-switch và ai-switch: khác nhau thế nào?

- **claude-switch** (`cswitch`, `cc`): dòng lệnh (PowerShell/bash), chạy cả Linux và máy chủ không có giao diện; có hook tự lưu token và tự chuyển tài khoản khi hết limit.
- **ai-switch**: ứng dụng desktop (Windows; macOS chưa dựng được); thêm kiểm tra hạn đăng nhập, đăng nhập một lần bấm, nhãn/ghim/hoàn tác xoá, hỗ trợ cả Codex và Gemini CLI.
- Hai tool **dùng chung kho profile `~/.claude-profiles`**, nên có thể dùng song song. Nếu bật hook `cswitch sync`, ai-switch sẽ cảnh báo vì hai bên cùng ghi vào kho đó. ai-switch nay có cả dòng lệnh `aisw` (cùng lõi và cùng kho profile, chạy cả máy chủ không có giao diện); mục tiêu là `aisw` thay dần `cswitch`. Hiện `cswitch` vẫn giữ để dùng hook tự lưu token và tự chuyển khi hết limit, những phần `aisw` chưa có.

## Cài nhanh bằng Claude

Clone repo, mở Claude Code trong thư mục repo rồi nói: **"cài claude-switch"**. Claude đọc `CLAUDE.md` và `tools/claude-switch/SETUP.md` rồi cài từng bước
(PATH, lưu tài khoản, hook tự lưu), hỏi bạn ở những chỗ cần quyết định và báo rõ cái gì đã kiểm chứng. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.
