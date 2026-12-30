'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { mk } = require('./tmp');
const { makeCore } = require('../core');
const { makeRemote, extractUrl, isAllowedLoginUrl, validCode } = require('../remote-login');

const FAKE = path.join(__dirname, 'fake-claude-remote.js');
const setup = (mode = 'ok', extraEnv = {}) => {
  const home = mk('aisw-r-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' });
  const remote = makeRemote({ core, env: { ...process.env, FAKE_MODE: mode, ANTHROPIC_API_KEY: 'sk-secret', CLAUDE_CODE_OAUTH_TOKEN: 'tok', ...extraEnv }, urlTimeoutMs: 5000, launch: (_argv, { env }) => spawn(process.execPath, [FAKE], { env, stdio: ['pipe', 'pipe', 'pipe'] }) });
  return { home, core, remote };
};
const until = async (fn, ms = 5000) => { const t = Date.now(); while (Date.now() - t < ms) { const v = fn(); if (v) return v; await new Promise(r => setTimeout(r, 50)); } return null; };

test('liên kết: chỉ nhận https của claude.ai / claude.com / anthropic.com, bỏ mã màu, từ chối tên miền giả', () => {
  assert.strictEqual(extractUrl('x\n\x1b[4mhttps://claude.ai/oauth/authorize?a=1\x1b[0m\n>'), 'https://claude.ai/oauth/authorize?a=1');
  assert.ok(extractUrl('visit https://platform.claude.com/oauth/authorize?x=1 now'));
  for (const bad of ['http://claude.ai/x', 'https://claude.ai.evil.example/x', 'https://evilclaude.ai/x', 'https://user:pw@claude.ai/x', 'https://claude.com.evil.io/x', 'javascript:alert(1)', 'https://example.com/claude.ai']) assert.strictEqual(isAllowedLoginUrl(bad), false, bad);
  assert.strictEqual(extractUrl('không có liên kết'), null);
  assert.ok(validCode('abc123-_#.~+/=:XYZ') && !validCode('ab') && !validCode('a b c d e f') && !validCode('x'.repeat(601)) && !validCode('code;rm -rf') && !validCode(5));
});

test('đăng nhập từ xa: lấy liên kết, từ chối mã sai định dạng, nhận mã đúng, tài khoản hiện ra và lưu được; biến nhạy cảm không lọt vào CLI', async () => {
  const { core, remote, home } = setup('ok');
  const { id, url } = await remote.start('claude', { email: '' });
  assert.ok(url.startsWith('https://claude.ai/oauth/authorize'));
  const pend = path.join(home, '.claude-profiles', '.pending', id);
  assert.ok(fs.existsSync(pend));
  const seen = await until(() => { try { return JSON.parse(fs.readFileSync(path.join(pend, '.env-seen.json'), 'utf8')); } catch { return null; } });
  assert.deepStrictEqual(seen, { hasApiKey: false, hasOauthToken: false });
  assert.throws(() => remote.code(id, 'sai mã!'), e => e.code === 'badCode');
  assert.strictEqual(core.pendingStatus('claude', id), null);
  remote.code(id, '  GOODCODE-12345  ');
  const st = await until(() => core.pendingStatus('claude', id));
  assert.strictEqual(st.email, 'chu.tai.khoan@congty.vn');
  assert.deepStrictEqual(core.pendingSave('claude', id, 'chu-tai-khoan'), { name: 'chu-tai-khoan', email: 'chu.tai.khoan@congty.vn' });
  assert.ok(core.list('claude').some(x => x.name === 'chu-tai-khoan'));
  assert.ok(!fs.existsSync(pend));
});

test('đăng nhập từ xa: không có liên kết hoặc liên kết lạ thì báo lỗi và dọn thư mục tạm', async () => {
  for (const mode of ['nolink', 'evil']) {
    const { remote, home } = setup(mode);
    await assert.rejects(remote.start('claude', {}), e => e.code === 'noLink');
    const root = path.join(home, '.claude-profiles', '.pending');
    assert.deepStrictEqual(fs.existsSync(root) ? fs.readdirSync(root) : [], [], mode);
    assert.strictEqual(remote._sessions.size, 0);
  }
});

test('đăng nhập từ xa: huỷ dừng tiến trình CLI; mã cho phiên không có thì bị từ chối; chỉ hỗ trợ Claude', async () => {
  const { remote } = setup('ok');
  await assert.rejects(remote.start('codex', {}), e => e.code === 'noRemote');
  const { id } = await remote.start('claude', {});
  const child = remote._sessions.get(id).child;
  remote.cancel(id);
  const exited = await until(() => child.exitCode !== null || child.signalCode !== null);
  assert.ok(exited, 'tiến trình CLI phải dừng');
  assert.throws(() => remote.code(id, 'GOODCODE-12345'), e => e.code === 'badSession');
  assert.throws(() => remote.code('khong-co', 'GOODCODE-12345'), e => e.code === 'badSession');
});

test('đăng nhập từ xa: phiên hết hạn tự dọn (tiến trình và thư mục tạm)', async () => {
  const home = mk('aisw-r2-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' });
  const remote = makeRemote({ core, env: { ...process.env, FAKE_MODE: 'ok' }, lifeMs: 2500,   // đủ dài để khởi động tiến trình giả kịp trên máy bận, đủ ngắn để test không lâu
     launch: (_a, { env }) => spawn(process.execPath, [FAKE], { env, stdio: ['pipe', 'pipe', 'pipe'] }) });
  const { id } = await remote.start('claude', {});
  const child = remote._sessions.get(id).child;
  assert.ok(await until(() => remote._sessions.size === 0 && (child.exitCode !== null || child.signalCode !== null), 15000));
  assert.ok(!fs.existsSync(path.join(home, '.claude-profiles', '.pending', id)));
});
