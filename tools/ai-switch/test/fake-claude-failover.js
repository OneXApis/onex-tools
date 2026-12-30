'use strict';
// Claude Code giả cho test failover: đọc tài khoản chính từ <AI_SWITCH_HOME>/.claude.json (do `aisw use` ghi), ghi một dòng vào FAKE_LOG.
// Email chứa "limit": báo hết limit bằng cách ghi file cờ (AISW_FLAG) như hook StopFailure rồi treo, chờ bị giám sát tắt.
const fs = require('fs');
const path = require('path');
let email = '';
try {
  const dir = process.env.CLAUDE_CONFIG_DIR;
  const f = dir ? path.join(dir, '.claude.json') : path.join(process.env.AI_SWITCH_HOME, '.claude.json');
  email = JSON.parse(fs.readFileSync(f, 'utf8')).oauthAccount.emailAddress || '';
} catch { /* chưa đăng nhập */ }
if (process.env.FAKE_LOG) fs.appendFileSync(process.env.FAKE_LOG, JSON.stringify({ email, args: process.argv.slice(2) }) + '\n');
if (/limit/.test(email)) {
  if (process.env.AISW_FLAG) fs.writeFileSync(process.env.AISW_FLAG, 'rate_limit fake\n');
  setTimeout(() => {}, 60000);
} else {
  console.log('ok ' + email);
}
