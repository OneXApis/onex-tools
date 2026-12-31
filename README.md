# onex-tools

Các công cụ nhỏ của team OneX, mở cho mọi người dùng (giấy phép MIT). Mỗi tool nằm trong `tools/<tên>/`.

| Tool | Mô tả |
|------|-------|
| [ai-switch](tools/ai-switch/README.md) | Ứng dụng desktop chuyển nhanh tài khoản Claude Code, Codex, Gemini CLI, báo tài khoản nào cần đăng nhập lại, đăng nhập tài khoản mới chỉ một lần bấm (Windows; macOS chưa có bản dựng sẵn). **Tải bản cài Windows: [AI-Switch-Setup-0.6.1-x64.exe](https://github.com/OneXApis/onex-tools/releases/download/ai-switch-v0.6.1/AI-Switch-Setup-0.6.1-x64.exe) (không cần clone hay build)** |

Quy ước: tool không chứa secret, không đụng vào repo sản phẩm, có README riêng. Tool mới theo [chuẩn xây dựng tool](docs/TOOL-STANDARD.md) (kiến trúc lõi + CLI + GUI, kiểm thử, phát hành, đa nền tảng).

## Tải bản cài sẵn (không cần clone, không cần build)

Tool có giao diện (hiện là [ai-switch](tools/ai-switch/README.md)) được phát hành dưới dạng file cài ở trang **[Releases](https://github.com/OneXApis/onex-tools/releases)**. Trạng thái hiện tại: **Windows có bản cài (chưa ký số); macOS chưa có bản dựng sẵn** (cần máy Mac hoặc Codemagic, xem [tools/ai-switch/docs/RELEASE.md](tools/ai-switch/docs/RELEASE.md)). Nếu trang Releases chưa có bản nào thì bản cài chưa được phát hành: lúc đó hãy chạy từ mã nguồn theo README của tool.

## Chuyển từ cswitch (claude-switch) sang AI Switch

`claude-switch` (`cswitch`, `cc`) đã được gỡ khỏi repo; team thống nhất dùng **AI Switch**. Cả hai dùng chung kho profile `~/.claude-profiles` nên tài khoản đã lưu không mất. Cách chuyển (Windows):

1. Tải `aisw-<phiên bản>-x64.exe` ở trang [Releases](https://github.com/OneXApis/onex-tools/releases) (bản `ai-switch-v…` mới nhất), đổi tên thành `aisw.exe`, đặt vào một thư mục có trong `PATH` (ví dụ `C:\Users\<bạn>\bin`). Cũng cài được ứng dụng giao diện `AI-Switch-Setup-*.exe`.
2. Gỡ plugin cũ: trong Claude Code gõ `/plugin`, gỡ hoặc tắt `cswitch@onex-tools`; nếu từng dán hook `cswitch sync` / `hook.mjs flag` vào `~/.claude/settings.json` thì xoá các dòng đó.
3. Chạy `aisw hook install` (hoặc **Cài đặt → Gắn hook** trong ứng dụng): tự lưu token khi mở/đóng phiên và báo hết limit. Dùng `aisw claude <tên>` thay `cc` để tự chuyển khi hết limit.

Đối chiếu lệnh: `cswitch list/use/save/sync/rename/prune` ↔ `aisw list/use/save/sync/rename/prune`; `cc <tên>` ↔ `aisw claude <tên>` (hoặc `aisw run <tên>` để chạy ở thư mục cấu hình riêng). Chi tiết: [tools/ai-switch/README.md](tools/ai-switch/README.md).

**Chưa có bản dựng sẵn cho Linux và Mac Intel.** Máy Linux hoặc Mac Intel chạy `aisw` từ mã nguồn (cần Node 20+): `node tools/ai-switch/bin/aisw.js <lệnh>`. Bản cuối của `claude-switch` vẫn xem được trong lịch sử git (trước PR gỡ bỏ).

## Dùng AI Switch với Claude

Mở Claude Code trong thư mục repo và nói: **"cài ai-switch"** hoặc **"chuyển từ cswitch sang aisw"**. Claude đọc `CLAUDE.md` và `tools/ai-switch/README.md`, rồi làm theo các bước trên, hỏi bạn ở chỗ cần quyết định. Bước đăng nhập tài khoản vẫn là bạn tự làm trên trình duyệt.
