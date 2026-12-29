'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const tmp = require('./tmp');
const { redact, createLogger } = require('../log');
const { parseVersion, compatState } = require('../compat');
const { buildReport, summarize } = require('../diagnostics');
const { stripTestEnv } = require('../hooks');

const SECRETS = [
  'sk-ant-oat01-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789',
  'ghp_1234567890abcdefghijklmnop',
  'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r',
  'Bearer abcdefghijklmnopqrstuvwxyz123456',
  '0123456789abcdef0123456789abcdef0123',
];

test('redact: che token, khoá, JWT, email và thư mục người dùng', () => {
  for (const s of SECRETS) assert.ok(!redact('lỗi ' + s + ' xong').includes(s.slice(8, 30)), 'lộ: ' + s.slice(0, 12));
  assert.ok(!redact('{"accessToken":"abc123def456ghi789"}').includes('abc123def456ghi789'));
  assert.ok(!redact('refresh_token=zzzzzzzzzzzzzz').includes('zzzzzzzzzzzz'));
  assert.ok(!redact('api_key: "supersecretvalue"').includes('supersecretvalue'));
  assert.strictEqual(redact('gửi cho minh.nguyen@congty.vn nhé'), 'gửi cho m***@congty.vn nhé');
  assert.strictEqual(redact('mở C:\\Users\\onexapis\\.claude\\x', 'C:\\Users\\onexapis'), 'mở ~\\.claude\\x');
  assert.strictEqual(redact('mở C:/Users/onexapis/.claude/x', 'C:\\Users\\onexapis'), 'mở ~/.claude/x');
  assert.strictEqual(redact('Profile cong-ty đã lưu 3 ngày'), 'Profile cong-ty đã lưu 3 ngày');   // không che nhầm chữ thường
  assert.strictEqual(redact(undefined), '');
});

test('createLogger: ghi đã che, không bao giờ để token trên đĩa, xoay vòng giới hạn dung lượng, tail', () => {
  const dir = tmp.mk('aisw-log-');
  const log = createLogger({ dir, home: 'C:\\Users\\onexapis', maxBytes: 600, keep: 3 });
  log.info('đăng nhập', { token: SECRETS[0], email: 'an@congty.vn', dir: 'C:\\Users\\onexapis\\.claude' });
  log.error('lỗi ' + SECRETS[2]);
  const all = () => fs.readdirSync(dir).map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  for (const s of SECRETS) assert.ok(!all().includes(s.slice(10, 30)), 'token nằm trên đĩa');
  assert.ok(!all().includes('an@congty.vn') && !all().includes('C:\\\\Users\\\\onexapis'));
  assert.ok(log.tail(10).some(l => l.includes('INFO đăng nhập')));
  for (let i = 0; i < 60; i++) log.warn('dòng số ' + i + ' ' + 'x'.repeat(20));
  const files = fs.readdirSync(dir).sort();
  assert.ok(files.length <= 4 && files.includes('ai-switch.log'), 'xoay vòng (giữ 3 bản cũ + bản hiện tại): ' + files.join(','));
  assert.ok(files.every(f => fs.statSync(path.join(dir, f)).size < 1500));
  assert.ok(log.tail(5).length === 5);
  assert.ok(log.tail(5).at(-1).includes('dòng số 59'));
});

test('createLogger không ném lỗi dù thư mục không ghi được hoặc dữ liệu vòng tròn', () => {
  const dir = tmp.mk('aisw-log-'); const blocker = path.join(dir, 'file'); fs.writeFileSync(blocker, 'x');
  const bad = createLogger({ dir: path.join(blocker, 'con') });   // dir nằm dưới một file: không tạo được
  assert.doesNotThrow(() => bad.info('x'));
  const ok = createLogger({ dir }); const circ = {}; circ.self = circ;
  assert.doesNotThrow(() => ok.info('vòng', circ));
  assert.deepStrictEqual(bad.tail(), []);
});

test('compat: đọc phiên bản và phân loại', () => {
  assert.strictEqual(parseVersion('2.1.358 (Claude Code)').text, '2.1.358');
  assert.strictEqual(parseVersion('codex-cli 0.9.1').major, 0);
  assert.strictEqual(parseVersion('không có số'), null);
  assert.deepStrictEqual(compatState('claude', '2.1.358 (Claude Code)'), { state: 'ok', version: '2.1.358' });
  assert.strictEqual(compatState('claude', '2.2.0').state, 'untested');
  assert.strictEqual(compatState('claude', '3.0.1').state, 'untested');
  assert.strictEqual(compatState('claude', 'lạ').state, 'unknown');
  assert.strictEqual(compatState('claude', '', false).state, 'missing');
  assert.strictEqual(compatState('codex', '0.9.1').state, 'untested');   // chưa có bảng đã thử cho codex
});

test('diagnostics: báo cáo không chứa email, token hay thư mục người dùng; summarize chỉ đếm', () => {
  const profiles = [{ health: { state: 'ok' } }, { health: { state: 'check' } }, { health: { state: 'relogin' } }, { health: { state: 'ok' } }];
  const s = summarize('claude', profiles, { email: 'an@congty.vn' });
  assert.deepStrictEqual(s, { id: 'claude', total: 4, ok: 2, check: 1, relogin: 1, signedIn: true });
  assert.ok(!JSON.stringify(s).includes('an@congty.vn'));
  const text = buildReport({
    app: { version: '0.2.0', packaged: true, electron: '45', chrome: '130', node: '22', platform: 'win32', arch: 'x64', osVersion: '10.0', locale: 'vi' },
    clis: { claude: { version: '2.1.358', state: 'ok' }, codex: { version: null, state: 'missing' } },
    providers: [s],
    logTail: ['2026-12-29T10:00:00Z ERROR lỗi cho an@congty.vn ở C:\\Users\\onexapis\\x token ' + SECRETS[0]],
  }, 'C:\\Users\\onexapis');
  for (const bad of ['an@congty.vn', 'C:\\Users\\onexapis', SECRETS[0].slice(10, 30)]) assert.ok(!text.includes(bad), 'lộ ' + bad);
  assert.ok(text.includes('0.2.0') && text.includes('claude: 2.1.358 (ok)') && text.includes('codex: không tìm thấy'));
  assert.ok(text.includes('4 profile'));
});

test('stripTestEnv: bản cài xoá AI_SWITCH_*, trừ khi cho phép rõ ràng; chạy từ mã nguồn giữ nguyên', () => {
  const mk = () => ({ AI_SWITCH_HOME: 'x', AI_SWITCH_FAKE_LOGIN: 'y', AI_SWITCH_CLAUDE_BIN: 'z', PATH: 'p' });
  const a = mk(); assert.deepStrictEqual(stripTestEnv(a, true).sort(), ['AI_SWITCH_CLAUDE_BIN', 'AI_SWITCH_FAKE_LOGIN', 'AI_SWITCH_HOME']); assert.deepStrictEqual(a, { PATH: 'p' });
  const b = mk(); b.AI_SWITCH_ALLOW_TEST_HOOKS = '1'; assert.deepStrictEqual(stripTestEnv(b, true), []); assert.strictEqual(b.AI_SWITCH_HOME, 'x');
  const c = mk(); assert.deepStrictEqual(stripTestEnv(c, false), []); assert.strictEqual(c.AI_SWITCH_HOME, 'x');
  const d = mk(); d.AI_SWITCH_ALLOW_TEST_HOOKS = '0'; assert.strictEqual(stripTestEnv(d, true).length, 4);
});
