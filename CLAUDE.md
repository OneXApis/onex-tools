# onex-tools (hướng dẫn cho Claude)

Repo chứa các công cụ nhỏ của team OneX trong `tools/<tên>/`. Không chứa secret.

- Người dùng muốn **cài hoặc dùng AI Switch** (lưu/chuyển nhiều tài khoản Claude Code, Codex, Gemini CLI; lệnh `aisw`): đọc `tools/ai-switch/README.md` và `tools/ai-switch/docs/GUIDE.md`.
  Người đang dùng `cswitch`/`cc` (đã gỡ khỏi repo) thì làm theo mục "Chuyển từ cswitch sang AI Switch" trong `README.md` gốc.
- **Tuyệt đối không đọc, in hay commit token** (`~/.claude/.credentials.json`, `~/.claude-profiles/**`, `~/.codex-profiles/**`, `~/.gemini-profiles/**`).
- Chỉ sửa `~/.claude/settings.json` khi người dùng yêu cầu (gắn/gỡ hook bằng `aisw hook install|uninstall`); luôn giữ bản sao lưu và không đụng hook khác.
- Quy ước khi sửa code ai-switch: xem `tools/ai-switch/docs/HANDOVER.md` và `docs/TOOL-STANDARD.md`.
- Tool này chỉ để mỗi người dùng cho tài khoản của chính mình.
