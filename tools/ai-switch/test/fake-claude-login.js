'use strict';
// Giả lập `claude auth login` trong terminal: ghi đăng nhập vào CLAUDE_CONFIG_DIR rồi thoát.
const fs = require('fs');
const path = require('path');
const dir = process.env.CLAUDE_CONFIG_DIR;
if (process.env.FAKE_LOGIN_FAIL) { console.error('đăng nhập bị huỷ'); process.exit(1); }
fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600e3, refreshTokenExpiresAt: Date.now() + 28 * 864e5 } }));
fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, oauthAccount: { accountUuid: 'cli-' + (process.env.FAKE_EMAIL || 'moi.dang.nhap@congty.vn'), emailAddress: process.env.FAKE_EMAIL || 'moi.dang.nhap@congty.vn', planDisplayName: 'Pro' } }));
console.log('Login successful');
