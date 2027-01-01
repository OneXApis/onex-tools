'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const tmp = require('./tmp');
// Có test đếm thư mục aisw-* trong thư mục tạm: dùng thư mục tạm riêng để không lẫn với file test khác chạy song song.
process.env.TMPDIR = process.env.TEMP = process.env.TMP = tmp.mk('aisw-health-');
const { makeCore } = require('../core');
const H = require('../health');

const FAKE = path.join(__dirname, 'fake-claude.js');
const DAY = 864e5;
const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };
const r = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const cred = (refresh, expiresInMs) => ({ claudeAiOauth: { accessToken: 'ACCESS_SECRET', refreshToken: refresh, expiresAt: Date.now() - 1000, ...(expiresInMs == null ? {} : { refreshTokenExpiresAt: Date.now() + expiresInMs }) } });
const setup = () => { const home = tmp.mk('aisw-h-'); return { home, core: makeCore(home, { AI_SWITCH_MANAGED: '0' }) }; };
// Đăng nhập tài khoản "đang dùng" trên máy giả.
const login = (home, uuid, email, c) => { w(path.join(home, '.claude', '.credentials.json'), c); w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: uuid, emailAddress: email } }); };
const tmpDirs = () => fs.readdirSync(os.tmpdir()).filter(n => /^aisw-(chk|cwd)-/.test(n)).sort();
const opts = (home, extra = {}) => ({ bin: process.execPath, baseArgs: [FAKE], env: { FAKE_HOME: home, ANTHROPIC_API_KEY: 'sk-should-be-stripped', CLAUDE_CODE_OAUTH_TOKEN: 'tok-should-be-stripped', ...extra }, timeoutMs: 8000 });

// ---------- phần thuần ----------
test('claudeExpiry: đọc hạn đăng nhập thật (ms hoặc ISO), không có thì null', () => {
  const now = Date.now();
  const d10 = H.claudeExpiry(cred('r', 10 * DAY), now).days; assert.ok(d10 === 9 || d10 === 10, 'còn ~10 ngày, nhận ' + d10);
  assert.strictEqual(H.claudeExpiry(cred('r', -1000), now).expired, true);
  assert.strictEqual(H.claudeExpiry({ claudeAiOauth: { refreshTokenExpiresAt: new Date(now + 3 * DAY).toISOString() } }, now).days, 3);
  assert.strictEqual(H.claudeExpiry(cred('r'), now), null);
  assert.strictEqual(H.claudeExpiry({ mcpOAuth: {} }, now), null);
});

test('classifyCheck: ok / từ chối / hết hạn mức / mạng / quá giờ / không có CLI', () => {
  const j = o => JSON.stringify(o);
  const c = H.classifyCheck;
  assert.deepStrictEqual(c({ code: 0, stdout: j({ is_error: false, result: 'Hi' }) }), { state: 'ok', reason: 'ok' });
  assert.strictEqual(c({ code: 1, stdout: j({ is_error: true, result: 'Invalid API key · Please run /login' }) }).state, 'relogin');
  assert.strictEqual(c({ code: 1, stdout: j({ is_error: true, result: 'OAuth token has expired' }) }).state, 'relogin');
  assert.strictEqual(c({ code: 1, stderr: 'API Error: 401 {"error":{"type":"authentication_error"}}' }).state, 'relogin');
  assert.strictEqual(c({ code: 1, stdout: j({ is_error: true, result: 'Claude usage limit reached' }) }).state, 'limited');
  assert.strictEqual(c({ code: 1, stderr: 'getaddrinfo ENOTFOUND api.anthropic.com' }).reason, 'network');
  assert.deepStrictEqual(c({ timedOut: true }), { state: 'unknown', reason: 'timeout' });
  assert.deepStrictEqual(c({ error: { code: 'ENOENT' } }), { state: 'unknown', reason: 'noCli' });
  assert.strictEqual(c({ code: 3, stderr: 'điều gì đó lạ' }).state, 'unknown');           // không kết luận hỏng khi không chắc
  assert.strictEqual(c({ code: 0, stdout: 'không phải json' }).state, 'ok');              // thoát 0 và không báo lỗi
});

test('loginArgv: email điền sẵn, chặn chèn lệnh, SSO, legacy; terminalSpawn từ chối tham số không an toàn', () => {
  assert.deepStrictEqual(H.loginArgv('claude'), ['claude', 'auth', 'login']);
  assert.deepStrictEqual(H.loginArgv('claude', { email: 'an@congty.vn', sso: true }), ['claude', 'auth', 'login', '--email', 'an@congty.vn', '--sso']);
  for (const bad of ['a@b.com & calc', 'a@b.com" && x', 'x y@z.com', 'a@b.com\nx', '$(whoami)@b.com', 'a@b.com|x']) assert.throws(() => H.loginArgv('claude', { email: bad }), /Email/);
  assert.deepStrictEqual(H.loginArgv('codex'), ['codex', 'login']);
  const t = H.terminalSpawn('win32', 'Claude Code', ['claude', 'auth', 'login', '--email', 'an@congty.vn'], { CLAUDE_CONFIG_DIR: 'C:\\x' }, 'C:\\');
  assert.strictEqual(t.file, 'cmd.exe');
  assert.ok(t.args[2].includes('claude auth login --email an@congty.vn & if errorlevel 1 pause'));
  assert.strictEqual(t.options.windowsVerbatimArguments, true);
  assert.throws(() => H.terminalSpawn('win32', 'x', ['claude', 'a b'], {}, '.'), /không an toàn/);
  assert.throws(() => H.terminalSpawn('win32', 'x', ['claude', 'a&b'], {}, '.'), /không an toàn/);
});

test('uniqueName: gợi ý tên từ email và tránh trùng', () => {
  assert.strictEqual(H.uniqueName('An.Nguyen+x@congty.vn', []), 'An.Nguyen_x');
  assert.strictEqual(H.uniqueName('an@x.com', ['an']), 'an-2');
  assert.strictEqual(H.uniqueName('an@x.com', ['AN', 'an-2']), 'an-3');
  assert.strictEqual(H.uniqueName('.ẩn@x.com', []).startsWith('.'), false);
});

// ---------- hạn thật trong list() ----------
test('health theo hạn thật: hết hạn → cần đăng nhập lại, còn ≤ 7 ngày → sắp hết, tài khoản đang dùng đọc file thật', () => {
  const { home, core } = setup();
  const save = (name, uuid, email, c) => { login(home, uuid, email, c); core.save('claude', name); };
  save('het', 'u1', 'het@x.com', cred('r', -2 * DAY));
  save('sap', 'u2', 'sap@x.com', cred('r', 3 * DAY));
  save('tot', 'u3', 'tot@x.com', cred('r', 20 * DAY));
  save('dang-dung', 'u4', 'dung@x.com', cred('r', 2 * DAY));           // bản lưu sắp hết...
  login(home, 'u4', 'dung@x.com', cred('r', 27 * DAY));                // ...nhưng bản thật CLI đã làm mới
  const h = Object.fromEntries(core.list('claude').map(x => [x.name, x.health]));
  assert.deepStrictEqual([h.het.state, h.het.reason], ['relogin', 'expired']);
  assert.deepStrictEqual([h.sap.state, h.sap.reason, h.sap.days], ['check', 'expiring', 2]);
  assert.deepStrictEqual([h.tot.state, h.tot.reason], ['ok', 'ok']);
  assert.ok(h.tot.days >= 19);
  assert.deepStrictEqual([h['dang-dung'].state], ['ok']);
  assert.ok(!JSON.stringify(core.list('claude')).includes('ACCESS_SECRET'));
});

// ---------- health check thật (với Claude giả) ----------
test('healthCheck ok + token xoay: chép ngược vào profile, tài khoản chính nguyên vẹn, dọn thư mục tạm, môi trường sạch', async () => {
  const { home, core } = setup();
  login(home, 'u1', 'a@x.com', cred('OLD', 20 * DAY)); core.save('claude', 'a');
  login(home, 'u2', 'b@x.com', cred('MAIN', 20 * DAY));                  // đang dùng tài khoản khác
  const before = tmpDirs(), log = path.join(home, 'log.json');
  const res = await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'ok', FAKE_ROTATE: '1', FAKE_LOG: log }));
  assert.deepStrictEqual([res.state, res.reason], ['ok', 'ok']);
  const L = r(log);
  assert.deepStrictEqual(L.args.slice(0, 2), ['-p', 'hi']);
  for (const f of ['--tools', '--no-session-persistence', '--disable-slash-commands', '--strict-mcp-config', '--setting-sources']) assert.ok(L.args.includes(f), f);
  assert.strictEqual(L.hasApiKey, false); assert.strictEqual(L.hasOauthEnv, false);
  assert.ok(L.configDir && L.configDir.includes('aisw-chk-') && !L.configDir.startsWith(path.join(home, '.claude')));
  assert.ok(L.cwd.includes('aisw-cwd-'));
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', 'credentials.json')).claudeAiOauth.refreshToken, 'ROTATED');
  assert.strictEqual(r(path.join(home, '.claude', '.credentials.json')).claudeAiOauth.refreshToken, 'MAIN');
  assert.deepStrictEqual(tmpDirs(), before);
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', '.check.json')).state, 'ok');
  assert.ok(!JSON.stringify(res).includes('Hi!'));
});

test('healthCheck bị từ chối: đánh dấu cần đăng nhập lại, giữ nguyên file đăng nhập', async () => {
  const { home, core } = setup();
  login(home, 'u1', 'a@x.com', cred('OLD', 20 * DAY)); core.save('claude', 'a');
  login(home, 'u2', 'b@x.com', cred('MAIN', 20 * DAY));
  const res = await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'auth', FAKE_ROTATE: '1' }));
  assert.deepStrictEqual([res.state, res.reason], ['relogin', 'rejected']);
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', 'credentials.json')).claudeAiOauth.refreshToken, 'OLD');   // không chép khi bị từ chối
  const a = core.list('claude').find(x => x.name === 'a');
  assert.deepStrictEqual([a.health.state, a.health.reason, a.check.state], ['relogin', 'rejected', 'relogin']);
});

test('healthCheck: hết hạn mức, lỗi mạng, quá giờ KHÔNG bị kết luận là hỏng; quá giờ dọn thư mục tạm', async () => {
  const { home, core } = setup();
  login(home, 'u1', 'a@x.com', cred('R', 20 * DAY)); core.save('claude', 'a');
  login(home, 'u2', 'b@x.com', cred('M', 20 * DAY));
  assert.strictEqual((await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'limit' }))).state, 'limited');
  assert.ok(core.limitedAge('claude', 'a') != null, 'kiểm tra thật thấy hết hạn mức thì ghi nhớ tài khoản');
  assert.deepStrictEqual((await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'net' }))).reason, 'network');
  const before = tmpDirs();
  const t = await core.healthCheck('claude', 'a', { ...opts(home, { FAKE_MODE: 'hang' }), timeoutMs: 400 });
  assert.deepStrictEqual([t.state, t.reason], ['unknown', 'timeout']);
  assert.deepStrictEqual(tmpDirs(), before);
  assert.strictEqual(core.list('claude').find(x => x.name === 'a').health.state, 'ok');       // sức khoẻ không bị đổi
  const none = await core.healthCheck('claude', 'a', { bin: path.join(home, 'khong-co-lenh'), timeoutMs: 3000 });
  assert.deepStrictEqual([none.state, none.reason], ['unknown', 'noCli']);
});

test('healthCheck tài khoản đang dùng: chạy trên cấu hình thật (không đặt CLAUDE_CONFIG_DIR) rồi đồng bộ về profile', async () => {
  const { home, core } = setup();
  login(home, 'u1', 'a@x.com', cred('OLD', 20 * DAY)); core.save('claude', 'a');          // a đang dùng
  const log = path.join(home, 'log.json');
  const res = await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'ok', FAKE_ROTATE: '1', FAKE_LOG: log }));
  assert.strictEqual(res.state, 'ok'); assert.strictEqual(r(log).configDir, null);
  assert.strictEqual(r(path.join(home, '.claude-profiles', 'a', 'credentials.json')).claudeAiOauth.refreshToken, 'ROTATED');
});

test('healthCheck: chỉ một lượt một lúc, chỉ hỗ trợ Claude, tên hợp lệ; kết quả cũ hết hiệu lực sau khi đăng nhập lại', async () => {
  const { home, core } = setup();
  login(home, 'u1', 'a@x.com', cred('R', 20 * DAY)); core.save('claude', 'a');
  login(home, 'u2', 'b@x.com', cred('M', 20 * DAY));
  const slow = core.healthCheck('claude', 'a', { ...opts(home, { FAKE_MODE: 'hang' }), timeoutMs: 600 });
  await assert.rejects(core.healthCheck('claude', 'a', opts(home)), /đang kiểm tra/i);
  await slow;
  await assert.rejects(core.healthCheck('codex', 'a'), /chỉ hỗ trợ Claude/);
  await assert.rejects(core.healthCheck('claude', '../x'), /Tên chỉ gồm/);
  await core.healthCheck('claude', 'a', opts(home, { FAKE_MODE: 'auth' }));
  assert.strictEqual(core.list('claude').find(x => x.name === 'a').health.reason, 'rejected');
  fs.writeFileSync(path.join(home, '.claude-profiles', 'a', '.synced'), String(Math.floor(Date.now() / 1000) + 5));   // lưu lại sau lần kiểm tra
  assert.strictEqual(core.list('claude').find(x => x.name === 'a').health.state, 'ok');
});

test('lưu trùng theo email (không phân biệt hoa thường) bị chặn kể cả khác mã tài khoản', () => {
  const { home, core } = setup();
  login(home, 'u1', 'An@X.com', cred('R', 20 * DAY)); core.save('claude', 'a');
  login(home, 'u-khac', 'an@x.com', cred('R2', 20 * DAY));
  assert.throws(() => core.save('claude', 'b'), /đã được lưu thành 'a'/);
});

test('Claude allows the same email across organizations, rejects duplicates inside one',()=>{
 const {home,core}=setup();
 for(const [id,org] of [['a','org1'],['b','org2'],['c','org2']]){
 login(home,id,'member@example.org',cred('R',20*DAY));
 w(path.join(home,'.claude.json'),{oauthAccount:{accountUuid:id,emailAddress:'member@example.org',organizationUuid:org}});
 if(id==='c')assert.throws(()=>core.save('claude',id),e=>e.code==='alreadySaved');
 else core.save('claude',id);
 }
});
test('loginCommand: lệnh nhanh, điền sẵn email, chế độ tương tác dự phòng', () => {
  const { core } = setup();
  assert.deepStrictEqual(core.loginCommand('claude', { email: 'an@x.com' }), ['claude', 'auth', 'login', '--email', 'an@x.com']);
  assert.deepStrictEqual(core.loginCommand('claude', { legacy: true }), ['claude']);
  assert.deepStrictEqual(core.loginCommand('codex'), ['codex', 'login']);
  assert.strictEqual(core.nameFor('claude', 'an@x.com'), 'an');
  assert.throws(() => core.loginCommand('nope'), /không hợp lệ/);
});

test('sweepTemp (qua pendingSweep): dọn thư mục kiểm tra bị sót quá 10 phút, giữ thư mục mới', () => {
  const { core } = setup();
  const old = tmp.mk('aisw-chk-'), fresh = tmp.mk('aisw-cwd-');
  fs.writeFileSync(path.join(old, '.credentials.json'), '{}');
  const t0 = (Date.now() - 30 * 60 * 1000) / 1000; fs.utimesSync(old, t0, t0);
  core.pendingSweep();
  assert.ok(!fs.existsSync(old), 'thư mục cũ phải bị dọn');
  assert.ok(fs.existsSync(fresh), 'thư mục mới phải được giữ');
  fs.rmSync(fresh, { recursive: true, force: true });
});

test('hết hạn mức kiểu mới ("You\'ve hit your weekly limit") được nhận là limited, không phải unknown', () => {
  const r = result => ({ code: 1, stdout: JSON.stringify({ is_error: true, result }), stderr: '' });
  assert.deepStrictEqual(H.classifyCheck(r("You've hit your weekly limit · resets Jan 2, 2027, 9pm (Asia/Ho_Chi_Minh)")), { state: 'limited', reason: 'limited' });
  assert.deepStrictEqual(H.classifyCheck(r('You have reached your 5-hour limit')), { state: 'limited', reason: 'limited' });
  assert.strictEqual(H.classifyCheck(r('something odd happened')).state, 'unknown');
});
