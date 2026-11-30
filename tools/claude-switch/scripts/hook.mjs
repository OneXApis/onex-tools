// Launcher dùng chung cho hook của plugin claude-switch (Windows / macOS / Linux).
// Dùng: node hook.mjs sync   -> cswitch sync quiet
//       node hook.mjs flag   -> cswitch flag (đọc JSON của hook từ stdin)
// Không in gì ra stdout/stderr và luôn thoát 0 để không bao giờ làm hỏng phiên Claude.
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
const args = mode === 'sync' ? ['sync', 'quiet'] : mode === 'flag' ? ['flag'] : null;
if (args) {
  try {
    const win = process.platform === 'win32';
    const cmd = win ? 'powershell.exe' : join(root, 'cswitch');
    const full = win
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'cswitch.ps1'), ...args]
      : args;
    spawnSync(cmd, full, { stdio: ['inherit', 'ignore', 'ignore'], timeout: 8000, windowsHide: true });
  } catch { /* nuốt lỗi */ }
}
process.exit(0);
