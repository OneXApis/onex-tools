'use strict';
// Giả lập `claude auth login` khi không có trình duyệt: in liên kết, chờ mã ở stdin, rồi ghi đăng nhập vào CLAUDE_CONFIG_DIR.
const fs = require('fs');
const path = require('path');
const mode = process.env.FAKE_MODE || 'ok';
const dir = process.env.CLAUDE_CONFIG_DIR;
fs.writeFileSync(path.join(dir, '.env-seen.json'), JSON.stringify({ hasApiKey: !!process.env.ANTHROPIC_API_KEY, hasOauthToken: !!process.env.CLAUDE_CODE_OAUTH_TOKEN }));
if (mode === 'nolink') { console.log('Opening browser to sign in…'); process.exit(1); }
const url = mode === 'evil' ? 'https://claude.ai.evil.example/oauth/authorize?code=true' : 'https://claude.ai/oauth/authorize?code=true&client_id=x&state=s';
process.stdout.write('Opening browser to sign in…\nIf the browser didn\'t open, visit:\n\x1b[4m' + url + '\x1b[0m\nPaste code here if prompted > ');
let got = '';
process.stdin.on('data', b => {
  got += b; if (!got.includes('\n')) return;
  const code = got.trim();
  if (code !== 'GOODCODE-12345') { process.stdout.write('Invalid code\nPaste code here if prompted > '); got = ''; return; }
  fs.writeFileSync(path.join(dir, '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'a', refreshToken: 'r', expiresAt: Date.now() + 3600e3, refreshTokenExpiresAt: Date.now() + 28 * 864e5 } }));
  fs.writeFileSync(path.join(dir, '.claude.json'), JSON.stringify({ hasCompletedOnboarding: true, oauthAccount: { accountUuid: 'remote-uuid-1', emailAddress: 'chu.tai.khoan@congty.vn', planDisplayName: 'Pro' } }));
  process.stdout.write('Login successful\n'); process.exit(0);
});
