// Launcher dùng chung cho hook của plugin cswitch (Windows / macOS / Linux).
// Dùng: node hook.mjs sync   -> cswitch sync quiet
//       node hook.mjs flag   -> nếu hook StopFailure báo rate_limit và đang có `cc` giám sát (CSWITCH_FLAG) thì ghi file cờ
// Không in gì ra stdout/stderr và luôn thoát 0 để không bao giờ làm hỏng phiên Claude.
// `flag` tự xử lý trong node (không bật PowerShell) để kịp ghi cờ trước khi claude thoát (vd. chế độ -p).
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const mode = process.argv[2];
try {
  if (mode === 'flag') {
    const file = process.env.CSWITCH_FLAG;
    if (file) {
      let j = {};
      try { j = JSON.parse(readFileSync(0, 'utf8')); } catch { /* stdin rỗng hoặc không phải JSON */ }
      if (j.error === 'rate_limit') writeFileSync(file, `rate_limit ${new Date().toISOString()}\n`);
    }
  } else if (mode === 'sync') {
    const win = process.platform === 'win32';
    const cmd = win ? 'powershell.exe' : join(root, 'cswitch');
    const args = win
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', join(root, 'cswitch.ps1'), 'sync', 'quiet']
      : ['sync', 'quiet'];
    spawnSync(cmd, args, { stdio: ['ignore', 'ignore', 'ignore'], timeout: 8000, windowsHide: true });
  }
} catch { /* nuốt lỗi */ }
process.exit(0);
