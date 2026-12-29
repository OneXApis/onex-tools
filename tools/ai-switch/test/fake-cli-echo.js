'use strict';
// CLI giả cho test `aisw run`: in thư mục cấu hình, thư mục làm việc và đối số, rồi thoát với mã FAKE_EXIT (mặc định 0).
// Nếu FAKE_ROTATE: ghi token mới vào thư mục cấu hình (giả lập CLI tự làm mới token).
const fs = require('fs');
const path = require('path');
const dir = process.env.CLAUDE_CONFIG_DIR || process.env.CODEX_HOME || '';
if (process.env.FAKE_ROTATE && dir) fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'n', refreshToken: 'DA-XOAY', expiresAt: 1, refreshTokenExpiresAt: Date.now() + 28 * 864e5 } }));
console.log(JSON.stringify({ configDir: dir, cwd: process.cwd(), args: process.argv.slice(2), hasApiKey: !!process.env.ANTHROPIC_API_KEY }));
process.exit(Number(process.env.FAKE_EXIT || 0));
