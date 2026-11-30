# onex-tools (hướng dẫn cho Claude)

Repo chứa các công cụ nhỏ của team OneX trong `tools/<tên>/`. Không chứa secret.

- Người dùng muốn **cài hoặc dùng claude-switch** (lưu/chuyển nhiều tài khoản Claude Code, `cswitch`, `cc`): đọc và làm theo `tools/claude-switch/SETUP.md`.
  Giải thích đầy đủ ở `tools/claude-switch/README.md`.
- **Tuyệt đối không đọc, in hay commit token** (`~/.claude/.credentials.json`, `~/.claude-profiles/**`).
- Quy ước khi sửa code claude-switch: `.ps1` lưu UTF-8 **có BOM** (PowerShell 5.1 cần cho tiếng Việt); `cswitch`, `cc`, `*.sh` dùng LF và có quyền thực thi
  (`git update-index --chmod=+x`); không dùng `-q` làm tham số (dùng `quiet`).
- Tool này chỉ để mỗi người dùng cho tài khoản của chính mình.
