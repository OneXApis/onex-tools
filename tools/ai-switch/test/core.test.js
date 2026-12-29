'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeCore } = require('../core');

const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };
const r = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const jwt = email => 'h.' + Buffer.from(JSON.stringify({ email, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } })).toString('base64url') + '.s';

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aisw-'));
  return { home, core: makeCore(home, {}) };
}
const loginClaude = (home, uuid, email, tok) => {
  w(path.join(home, '.claude', '.credentials.json'), { tok });
  w(path.join(home, '.claude.json'), { theme: 'x', oauthAccount: { accountUuid: uuid, emailAddress: email, planDisplayName: 'Max' } });
};

test('claude: lưu, chuyển, ghi ngược token, giữ phần còn lại của .claude.json', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'A1');
  assert.strictEqual(core.save('claude', 'a').name, 'a');
  loginClaude(home, 'u2', 'b@x.com', 'B1');
  core.save('claude', 'b');
  // token của b đã xoay trước khi chuyển
  w(path.join(home, '.claude', '.credentials.json'), { tok: 'B2' });
  const cur = core.use('claude', 'a');
  assert.strictEqual(cur.email, 'a@x.com');
  assert.strictEqual(r(path.join(home, '.claude', '.credentials.json')).tok, 'A1');
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'b', 'credentials.json')).tok, 'B2');
  assert.strictEqual(r(path.join(home, '.claude.json')).theme, 'x');
  assert.strictEqual(core.activeProfile('claude'), 'a');
  const l = core.list('claude');
  assert.deepStrictEqual(l.map(x => [x.name, x.active]), [['a', true], ['b', false]]);
});

test('list không bao giờ chứa token', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'SECRET_TOKEN');
  core.save('claude', 'a');
  assert.ok(!JSON.stringify(core.list('claude')).includes('SECRET_TOKEN'));
  assert.ok(!JSON.stringify(core.current('claude')).includes('SECRET_TOKEN'));
});

test('sync: tạo profile mới từ email, rồi cập nhật', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'an.nguyen@x.com', 'T1');
  assert.deepStrictEqual(core.sync('claude'), { action: 'created', name: 'an.nguyen' });
  w(path.join(home, '.claude', '.credentials.json'), { tok: 'T2' });
  assert.strictEqual(core.sync('claude').action, 'updated');
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'an.nguyen', 'credentials.json')).tok, 'T2');
});

test('tên profile không hợp lệ bị chặn (path traversal)', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'T');
  for (const bad of ['../x', 'a/b', '', 'a b', '..', 'x'.repeat(65)]) assert.throws(() => core.save('claude', bad));
  assert.throws(() => core.use('claude', '../x'));
  assert.throws(() => core.remove('claude', '..'));
  assert.throws(() => core.list('nope'));
});

test('chưa đăng nhập: save báo lỗi rõ ràng', () => {
  const { core } = setup();
  assert.throws(() => core.save('claude', 'a'), /Chưa đăng nhập/);
  assert.strictEqual(core.current('claude'), null);
  assert.deepStrictEqual(core.list('claude'), []);
});

test('đổi tên và xoá', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'T');
  core.save('claude', 'a'); core.save('claude', 'b');
  assert.throws(() => core.rename('claude', 'a', 'b'), /đã tồn tại/);
  core.rename('claude', 'a', 'c');
  core.remove('claude', 'b');
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['c']);
});

test('claude side: tạo thư mục config riêng', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'T');
  core.save('claude', 'a');
  const s = core.side('claude', 'a');
  assert.ok(fs.existsSync(path.join(s, '.credentials.json')));
  assert.strictEqual(r(path.join(s, '.claude.json')).oauthAccount.accountUuid, 'u1');
});

test('codex: đọc email từ id_token, lưu và chuyển', () => {
  const { home, core } = setup();
  const login = (email, rt) => w(path.join(home, '.codex', 'auth.json'), { OPENAI_API_KEY: null, tokens: { id_token: jwt(email), refresh_token: rt, account_id: email } });
  login('c1@x.com', 'R1'); core.save('codex', 'one');
  login('c2@x.com', 'R2'); core.save('codex', 'two');
  assert.strictEqual(core.current('codex').email, 'c2@x.com');
  assert.strictEqual(core.current('codex').plan, 'plus');
  core.use('codex', 'one');
  assert.strictEqual(core.current('codex').email, 'c1@x.com');
  assert.strictEqual(core.activeProfile('codex'), 'one');
  assert.ok(fs.existsSync(core.side('codex', 'two') + path.sep + 'auth.json'));
});

test('gemini: lưu và chuyển 2 file, không hỗ trợ chạy song song', () => {
  const { home, core } = setup();
  const login = (email, t) => { w(path.join(home, '.gemini', 'oauth_creds.json'), { t }); w(path.join(home, '.gemini', 'google_accounts.json'), { active: email, old: [] }); };
  login('g1@x.com', 'A'); core.save('gemini', 'g1');
  login('g2@x.com', 'B'); core.save('gemini', 'g2');
  core.use('gemini', 'g1');
  assert.strictEqual(r(path.join(home, '.gemini', 'oauth_creds.json')).t, 'A');
  assert.strictEqual(core.current('gemini').email, 'g1@x.com');
  assert.throws(() => core.side('gemini', 'g1'), /song song/);
});

test('đăng nhập mới (claude): thư mục tạm, lưu thành profile, xoá thư mục tạm, không đụng tài khoản chính', () => {
  const { home, core } = setup();
  loginClaude(home, 'main', 'chinh@x.com', 'MAIN_TOKEN');
  core.save('claude', 'chinh');
  const { id, dir } = core.pendingStart('claude');
  assert.strictEqual(core.pendingStatus('claude', id), null);           // chưa đăng nhập
  w(path.join(dir, '.credentials.json'), { tok: 'NEW_TOKEN' });
  w(path.join(dir, '.claude.json'), { oauthAccount: { accountUuid: 'new', emailAddress: 'moi@x.com', planDisplayName: 'Pro' } });
  assert.deepStrictEqual(core.pendingStatus('claude', id), { email: 'moi@x.com', plan: 'Pro' });
  assert.ok(!JSON.stringify(core.pendingStatus('claude', id)).includes('NEW_TOKEN'));
  core.pendingSave('claude', id, 'moi');
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'moi', 'credentials.json')).tok, 'NEW_TOKEN');
  assert.ok(!fs.existsSync(dir), 'thư mục tạm phải bị xoá');
  assert.strictEqual(r(path.join(home, '.claude', '.credentials.json')).tok, 'MAIN_TOKEN');   // tài khoản chính nguyên vẹn
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['chinh', 'moi']);              // .pending không lọt vào danh sách
});

test('đăng nhập mới: chặn lưu trùng tài khoản, tên trùng, mã phiên giả, và chưa đăng nhập', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'T');
  core.save('claude', 'a');
  const mk = (uuid) => { const { id, dir } = core.pendingStart('claude'); w(path.join(dir, '.credentials.json'), { t: 1 }); w(path.join(dir, '.claude.json'), { oauthAccount: { accountUuid: uuid, emailAddress: uuid + '@x.com' } }); return id; };
  assert.throws(() => core.pendingSave('claude', mk('u1'), 'b'), /đã được lưu thành 'a'/);
  assert.throws(() => core.pendingSave('claude', mk('u2'), 'a'), /đã tồn tại/);
  for (const bad of ['../x', '', 'zz', 'a'.repeat(12) + '/..']) assert.throws(() => core.pendingStatus('claude', bad), /không hợp lệ/);
  const { id } = core.pendingStart('claude');
  assert.throws(() => core.pendingSave('claude', id, 'c'), /Chưa thấy đăng nhập mới/);
  core.pendingCancel('claude', id);
  assert.throws(() => core.pendingStart('gemini'), /chưa hỗ trợ/);
});

test('đăng nhập mới (codex) và dọn thư mục tạm quá hạn', () => {
  const { home, core } = setup();
  const { id, dir } = core.pendingStart('codex');
  w(path.join(dir, 'auth.json'), { OPENAI_API_KEY: null, tokens: { id_token: jwt('cx@x.com'), account_id: 'cx' } });
  assert.strictEqual(core.pendingStatus('codex', id).email, 'cx@x.com');
  core.pendingSave('codex', id, 'cx');
  assert.ok(fs.existsSync(path.join(home, '.codex-profiles', 'cx', 'auth.json')));
  const old = core.pendingStart('codex'); const t = (Date.now() - 48 * 3600 * 1000) / 1000;
  fs.utimesSync(old.dir, t, t); core.pendingSweep();
  assert.ok(!fs.existsSync(old.dir));
});
