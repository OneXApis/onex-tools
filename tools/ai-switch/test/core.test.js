'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = require('./tmp');
const { makeCore } = require('../core');

const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };
const r = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const jwt = email => 'h.' + Buffer.from(JSON.stringify({ email, 'https://api.openai.com/auth': { chatgpt_plan_type: 'plus' } })).toString('base64url') + '.s';

function setup() {
  const home = tmp.mk('aisw-');
  return { home, core: makeCore(home, { AI_SWITCH_MANAGED: '0' }) };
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
  core.save('claude', 'a'); loginClaude(home, 'u2', 'b@x.com', 'T2'); core.save('claude', 'b');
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

test('codex: shared team, distinct members and workspaces', () => {
  const { home, core } = setup();
  const login = (email, account_id) => w(path.join(home, '.codex', 'auth.json'), { tokens: { id_token: jwt(email), refresh_token: 'fake', account_id } });
  login('a@x.com','team'); core.save('codex','first');
  login('b@x.com','team'); core.save('codex','second');
  login('a@x.com','personal'); core.save('codex','third');
  assert.deepEqual(core.dupPlan('codex'),[]);
  assert.equal(core.activeProfile('codex'),'third');
  login('A@x.com','team');
  assert.equal(core.activeProfile('codex'),'first');
  assert.throws(()=>core.save('codex','fourth'),e=>e.code==='alreadySaved');
  core.use('codex','second');
  assert.equal(core.current('codex').email,'b@x.com');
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

test('lưu trùng: cùng một tài khoản không được lưu thành hai tên; gom và dọn bản trùng', () => {
  const { home, core } = setup();
  loginClaude(home, 'same', 'p@x.com', 'T1');
  core.save('claude', 'a');
  assert.throws(() => core.save('claude', 'b'), /đã được lưu thành 'a'/);
  core.save('claude', 'a');                                   // cùng tên: cập nhật, không lỗi
  // tạo bản trùng như công cụ dòng lệnh cũ từng làm (hai thư mục, cùng mã tài khoản)
  fs.cpSync(path.join(home, '.claude-profiles', 'a'), path.join(home, '.claude-profiles', 'b'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude-profiles', 'b', '.synced'), '1');   // b cũ hơn
  loginClaude(home, 'other', 'o@x.com', 'T2'); core.save('claude', 'o');
  loginClaude(home, 'same', 'p@x.com', 'T1');
  const plan = core.dupPlan('claude');
  assert.deepStrictEqual(plan.map(g => [g.keep, g.remove]), [['a', ['b']]]);     // giữ bản đang dùng
  assert.deepStrictEqual(core.dedupe('claude').removed, ['b']);
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['a', 'o']);
  assert.deepStrictEqual(core.dupPlan('claude'), []);
});

test('dọn trùng giữ bản mới nhất khi không bản nào đang dùng', () => {
  const { home, core } = setup();
  loginClaude(home, 'same', 'p@x.com', 'T1'); core.save('claude', 'cu');
  fs.cpSync(path.join(home, '.claude-profiles', 'cu'), path.join(home, '.claude-profiles', 'moi'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude-profiles', 'cu', '.synced'), '100');
  fs.writeFileSync(path.join(home, '.claude-profiles', 'moi', '.synced'), '999');
  loginClaude(home, 'khac', 'k@x.com', 'T9');                                  // đang dùng tài khoản khác
  assert.deepStrictEqual(core.dupPlan('claude').map(g => g.keep), ['moi']);
});

test('sức khoẻ đăng nhập: báo cần đăng nhập lại khi thiếu/hỏng, cảnh báo khi lưu quá lâu, không lộ token', () => {
  const { home, core } = setup();
  const cred = (email, uuid, extra) => { w(path.join(home, '.claude', '.credentials.json'), { claudeAiOauth: { accessToken: 'ACCESS_SECRET', refreshToken: 'REFRESH_SECRET', expiresAt: Date.now() + 3600e3, ...extra } }); w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: uuid, emailAddress: email } }); };
  cred('a@x.com', 'ua'); core.save('claude', 'ok');
  cred('b@x.com', 'ub'); core.save('claude', 'cu');
  cred('c@x.com', 'uc', { refreshToken: undefined }); core.save('claude', 'thieu');
  cred('d@x.com', 'ud'); core.save('claude', 'hong');
  fs.writeFileSync(path.join(home, '.claude-profiles', 'hong', 'credentials.json'), '{khong phai json');
  fs.writeFileSync(path.join(home, '.claude-profiles', 'cu', '.synced'), String(Math.floor(Date.now() / 1000) - 45 * 86400));
  cred('z@x.com', 'uz');                                           // đang dùng một tài khoản khác
  const h = Object.fromEntries(core.list('claude').map(x => [x.name, x.health]));
  assert.strictEqual(h.ok.state, 'ok');
  assert.deepStrictEqual([h.cu.state, h.cu.reason, h.cu.days], ['check', 'stale', 45]);
  assert.deepStrictEqual([h.thieu.state, h.thieu.reason], ['relogin', 'noRefresh']);
  assert.deepStrictEqual([h.hong.state, h.hong.reason], ['relogin', 'corrupt']);
  const out = JSON.stringify(core.list('claude'));
  assert.ok(!out.includes('ACCESS_SECRET') && !out.includes('REFRESH_SECRET'));
});

test('đăng nhập lại: ghi đè đúng profile, từ chối khi đăng nhập nhầm tài khoản', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'OLD'); core.save('claude', 'a');
  const mk = (uuid, email, tok) => { const { id, dir } = core.pendingStart('claude'); w(path.join(dir, '.credentials.json'), { tok }); w(path.join(dir, '.claude.json'), { oauthAccount: { accountUuid: uuid, emailAddress: email } }); return id; };
  assert.throws(() => core.pendingSave('claude', mk('u2', 'khac@x.com', 'X'), 'a', true), /tài khoản khác/);
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', 'credentials.json')).tok, 'OLD');   // không bị ghi đè
  core.pendingSave('claude', mk('u1', 'a@x.com', 'NEW'), 'a', true);
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', 'credentials.json')).tok, 'NEW');
  assert.throws(() => core.pendingSave('claude', mk('u1', 'a@x.com', 'N2'), 'khong-co', true), /Không có profile/);
});

test('xoá profile nguyên khối: không để lại thư mục .trash, danh sách bỏ qua thư mục ẩn, sweep dọn phần sót', () => {
  const { home, core } = setup();
  loginClaude(home, 'u1', 'a@x.com', 'T'); core.save('claude', 'a');
  fs.mkdirSync(path.join(home, '.claude-profiles', 'a', 'side', 'projects'), { recursive: true });
  loginClaude(home, 'u2', 'b@x.com', 'T2'); core.save('claude', 'b');
  core.remove('claude', 'a');
  const left = fs.readdirSync(path.join(home, '.claude-profiles'));
  assert.deepStrictEqual(left.filter(n => n.startsWith('.trash-')), []);
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['b']);
  // phần sót của lần xoá trước (tiến trình bị tắt giữa chừng) được dọn khi khởi động
  fs.mkdirSync(path.join(home, '.claude-profiles', '.trash-deadbeef0000', 'side'), { recursive: true });
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['b']);
  core.pendingSweep();
  assert.ok(!fs.existsSync(path.join(home, '.claude-profiles', '.trash-deadbeef0000')));
});
