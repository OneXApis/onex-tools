'use strict';
// Kiểm tra định kỳ: các tuỳ chọn của `claude` mà "kiểm tra thật" (health check) dựa vào còn tồn tại không.
// Không cần token. Chạy: node scripts/check-cli-flags.js   (thoát 1 nếu thiếu tuỳ chọn, 0 nếu đủ hoặc không có lệnh claude để thử)
const { execFileSync } = require('child_process');
const H = require('../health');

// Mọi tuỳ chọn dạng --xxx mà checkArgs() và đăng nhập đang dùng.
function requiredFlags() {
  const flags = new Set();
  for (const a of [...H.checkArgs('haiku'), ...H.loginArgv('claude', { email: 'a@b.co', sso: true })]) if (/^--[\w-]+$/.test(a)) flags.add(a);
  return [...flags].sort();
}
function missingFlags(helpText, flags) { return flags.filter(f => !new RegExp('(^|[\\s,\\[])' + f.replace(/[-]/g, '\\-') + '(?![\\w-])').test(helpText)); }

if (require.main === module) {
  const need = requiredFlags();
  let help = '';
  try {
    const bin = process.env.AI_SWITCH_CLAUDE_BIN || 'claude';
    const run = a => process.platform === 'win32' ? execFileSync(process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', [bin, ...a].join(' ')], { encoding: 'utf8', timeout: 20000, windowsVerbatimArguments: true }) : execFileSync(bin, a, { encoding: 'utf8', timeout: 20000 });
    help = run(['--help']) + '\n' + (() => { try { return run(['auth', 'login', '--help']); } catch { return ''; } })();
  } catch { console.log('Không chạy được `claude --help`; bỏ qua.'); process.exit(0); }
  const miss = missingFlags(help, need);
  if (miss.length) { console.error('THIẾU tuỳ chọn trong bản claude hiện tại: ' + miss.join(', ') + '\nHealth check hoặc đăng nhập có thể hỏng; xem scripts/check-cli-flags.js và health.js.'); process.exit(1); }
  console.log('Đủ ' + need.length + ' tuỳ chọn cần dùng: ' + need.join(' '));
}
module.exports = { requiredFlags, missingFlags };
