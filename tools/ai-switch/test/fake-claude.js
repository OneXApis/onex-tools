'use strict';
// Claude Code giả cho test health check. Điều khiển bằng biến môi trường:
//   FAKE_MODE   ok | auth | limit | net | hang
//   FAKE_ROTATE nếu đặt: ghi file đăng nhập mới (giả lập xoay refresh token) vào thư mục cấu hình
//   FAKE_HOME   thư mục home giả khi không có CLAUDE_CONFIG_DIR
//   FAKE_LOG    ghi lại tham số, biến môi trường quan trọng và cwd vào file này
const fs = require('fs');
const path = require('path');
// Không đặt FAKE_MODE: chọn theo email của tài khoản (chứa 'reject' → từ chối, 'limit' → hết hạn mức, 'net' → lỗi mạng).
let mode = process.env.FAKE_MODE;
if (!mode) {
  mode = 'ok';
  try { const st = process.env.CLAUDE_CONFIG_DIR ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json') : path.join(process.env.FAKE_HOME || '', '.claude.json'); const em = JSON.parse(fs.readFileSync(st, 'utf8')).oauthAccount.emailAddress || ''; mode = /reject/.test(em) ? 'auth' : /limit/.test(em) ? 'limit' : /net/.test(em) ? 'net' : 'ok'; } catch { /* mặc định ok */ }
}
const cfg = process.env.CLAUDE_CONFIG_DIR || path.join(process.env.FAKE_HOME || '', '.claude');
if (process.env.FAKE_LOG) {
  fs.writeFileSync(process.env.FAKE_LOG, JSON.stringify({
    args: process.argv.slice(2), hasApiKey: !!process.env.ANTHROPIC_API_KEY, hasOauthEnv: !!process.env.CLAUDE_CODE_OAUTH_TOKEN,
    configDir: process.env.CLAUDE_CONFIG_DIR || null, cwd: process.cwd(),
  }));
}
if (process.env.FAKE_ROTATE && fs.existsSync(cfg)) {
  fs.writeFileSync(path.join(cfg, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'A2', refreshToken: 'ROTATED', expiresAt: Date.now() + 3600e3, refreshTokenExpiresAt: Date.now() + 28 * 864e5 } }));
}
if (mode === 'ok') console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Hi!' }));
else if (mode === 'auth') { console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Invalid API key · Please run /login' })); process.exit(1); }
else if (mode === 'limit') { console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Claude usage limit reached. Your limit will reset at 5pm.' })); process.exit(1); }
else if (mode === 'net') { console.error('getaddrinfo ENOTFOUND api.anthropic.com'); process.exit(1); }
else if (mode === 'hang') setTimeout(() => {}, 60000);
