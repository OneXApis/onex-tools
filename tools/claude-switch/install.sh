#!/usr/bin/env bash
# Cài claude-switch trên macOS / Linux (chạy lại nhiều lần vẫn an toàn):
#   - chmod +x, tạo symlink cswitch và cc vào ~/.local/bin
#   - thêm ~/.local/bin vào PATH trong file rc của shell (nếu chưa có)
set -euo pipefail
DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BIN="$HOME/.local/bin"
command -v python3 >/dev/null 2>&1 || echo "Cảnh báo: cần python3 cho cswitch (macOS: xcode-select --install)" >&2
command -v node >/dev/null 2>&1 || echo "Cảnh báo: plugin hook cần node." >&2
command -v claude >/dev/null 2>&1 || echo "Cảnh báo: chưa thấy lệnh 'claude' trong PATH." >&2
chmod +x "$DIR/cswitch" "$DIR/cc"
mkdir -p "$BIN"
ln -sf "$DIR/cswitch" "$BIN/cswitch"
ln -sf "$DIR/cc" "$BIN/cc"
echo "Đã tạo: $BIN/cswitch, $BIN/cc"

case ":$PATH:" in *":$BIN:"*) echo "PATH đã có $BIN" ;; *)
    case "${SHELL:-}" in */zsh) rc="$HOME/.zshrc" ;; *) rc="$HOME/.bashrc" ;; esac
    if grep -qs 'claude-switch' "$rc" 2>/dev/null; then echo "$rc đã có dòng PATH"
    else printf '\n# claude-switch\nexport PATH="$HOME/.local/bin:$PATH"\n' >> "$rc"; echo "Đã thêm PATH vào $rc"; fi ;;
esac

cat <<TXT

Việc còn lại:
  1. Mở terminal mới, kiểm tra:  cswitch doctor
  2. Lưu từng tài khoản (mỗi tài khoản đăng nhập một lần):
       cswitch save a          # tài khoản đang login
       claude                  # /login tài khoản khác, rồi thoát
       cswitch save b
  3. Bật tự lưu + failover bằng plugin (trong Claude Code):
       /plugin marketplace add OneXApis/onex-tools
       /plugin install claude-switch@onex-tools
  4. Mở Claude bằng 'cc' thay vì 'claude'.
TXT
