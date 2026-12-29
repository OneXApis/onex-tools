'use strict';
// Claude Code giả kiểu macOS: KHÔNG ghi file đăng nhập vào thư mục cấu hình (giống Keychain), chỉ một tệp trạng thái giả
// .fake-keychain.json. Hỗ trợ: auth status --json | auth login | auth logout | -p hi.
//   FAKE_EMAIL    email dùng khi đăng nhập (mặc định moi@congty.vn)
//   FAKE_EXPIRES  số ngày còn lại của đăng nhập (mặc định 28)
//   FAKE_LOG      ghi tham số + CLAUDE_CONFIG_DIR của lần chạy cuối vào file này
const fs = require('fs');
const path = require('path');
const dir = process.env.CLAUDE_CONFIG_DIR || path.join(process.env.FAKE_HOME || '.', '.claude');
const st = path.join(dir, '.fake-keychain.json');
const a = process.argv.slice(2);
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ args: a, configDir: process.env.CLAUDE_CONFIG_DIR || null }) + '\n');
const read = () => { try { return JSON.parse(fs.readFileSync(st, 'utf8')); } catch { return null; } };
if (a[0] === 'auth' && a[1] === 'status') {
  const s = read();
  console.log(JSON.stringify(s ? { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', configDirectory: dir, loginExpiresAt: s.exp, email: s.email, orgName: 'Org', subscriptionType: 'pro' } : { loggedIn: false, authMethod: 'none', apiProvider: 'firstParty', configDirectory: dir }));
  process.exit(s ? 0 : 1);
}
if (a[0] === 'auth' && a[1] === 'login') {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(st, JSON.stringify({ email: process.env.FAKE_EMAIL || 'moi@congty.vn', exp: Date.now() + Number(process.env.FAKE_EXPIRES || 28) * 864e5 }));
  console.log('Login successful'); process.exit(0);
}
if (a[0] === 'auth' && a[1] === 'logout') { try { fs.rmSync(st); } catch {} console.log('Logged out'); process.exit(0); }
if (a.includes('-p')) {
  if (!read()) { console.log(JSON.stringify({ type: 'result', is_error: true, result: 'Please run /login' })); process.exit(1); }
  console.log(JSON.stringify({ type: 'result', is_error: false, result: 'Hi!' })); process.exit(0);
}
console.error('lệnh giả không hỗ trợ: ' + a.join(' ')); process.exit(2);
