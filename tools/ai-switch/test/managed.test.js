'use strict';
// Chế độ thư mục riêng (macOS): token do CLI tự giữ (ở đây: tệp giả .fake-keychain.json, KHÔNG phải .credentials.json), ứng dụng chỉ hỏi `auth status --json`.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeCore } = require('../core');
const { mk } = require('./tmp');

const FAKE = path.join(__dirname, 'fake-claude-managed.js');
const mkEnv = (extra = {}) => ({ AI_SWITCH_MANAGED: '1', AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([FAKE]), ...extra });
// Giả lập "người dùng đăng nhập trong terminal": chạy chính CLI giả với CLAUDE_CONFIG_DIR của phiên.
function fakeLogin(dir, email, days) {
  const r = spawnSync(process.execPath, [FAKE, 'auth', 'login'], { env: { ...process.env, CLAUDE_CONFIG_DIR: dir, FAKE_EMAIL: email, ...(days ? { FAKE_EXPIRES: String(days) } : {}) }, encoding: 'utf8' });
  assert.strictEqual(r.status, 0);
}
async function addAccount(core, name, email, days) {
  const { id, dir } = core.pendingStart('claude'); fakeLogin(dir, email, days);
  const r = await core.pendingSave('claude', id, name); core.pendingCancel('claude', id);   // pendingCancel sau khi lưu không được xoá thư mục
  return { r, id, dir };
}
const listAll = async core => { await core.refreshAll(0); return core.list('claude'); };
const allText = dir => { let t = ''; (function w(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) w(f); else t += e.name + '\n' + fs.readFileSync(f, 'utf8') + '\n'; } })(dir); return t; };

test('managed: lưu tài khoản bằng đăng nhập của CLI; email/gói/hạn từ auth status; không có file token nào trong kho', async () => {
  const home = mk('mg1-'), core = makeCore(home, mkEnv());
  assert.strictEqual(core.providers.claude.managed, true);
  const { r } = await addAccount(core, 'an', 'An@Cty.vn', 20);
  assert.deepStrictEqual(r, { name: 'an', email: 'An@Cty.vn' });
  const l = await listAll(core);
  assert.strictEqual(l.length, 1);
  assert.strictEqual(l[0].email, 'An@Cty.vn'); assert.strictEqual(l[0].plan, 'pro'); assert.strictEqual(l[0].active, false);
  assert.strictEqual(l[0].health.state, 'ok'); assert.ok(l[0].health.days >= 19 && l[0].health.days <= 20);
  const store = path.join(home, '.claude-profiles');
  assert.ok(!fs.existsSync(path.join(store, 'an', 'credentials.json')));
  assert.ok(!/refreshToken|accessToken|credentials\.json/.test(allText(path.join(store, 'an'))), 'profile không chứa token');
});

test('managed: use/save/sync bị từ chối rõ ràng (macManaged); current = null', async () => {
  const core = makeCore(mk('mg2-'), mkEnv());
  for (const f of [() => core.use('claude', 'x'), () => core.save('claude', 'x'), () => core.sync('claude')]) assert.throws(f, e => e.code === 'macManaged');
  assert.strictEqual(core.current('claude'), null);
});

test('managed: không lưu trùng cùng email (khác hoa thường); đăng nhập lại đúng tài khoản thì đổi thư mục, sai tài khoản thì từ chối', async () => {
  const core = makeCore(mk('mg3-'), mkEnv());
  await addAccount(core, 'an', 'an@cty.vn');
  await assert.rejects(addAccount(core, 'an2', 'AN@cty.vn'), e => e.code === 'alreadySaved' && e.params.name === 'an');
  const s2 = core.pendingStart('claude'); fakeLogin(s2.dir, 'khac@cty.vn');
  await assert.rejects(core.pendingSave('claude', s2.id, 'an', true), e => e.code === 'wrongAccount');
  core.pendingCancel('claude', s2.id);
  const s3 = core.pendingStart('claude'); fakeLogin(s3.dir, 'AN@cty.vn', 27);
  assert.deepStrictEqual(await core.pendingSave('claude', s3.id, 'an', true), { name: 'an', email: 'AN@cty.vn' });
  core.pendingCancel('claude', s3.id);
  const l = await listAll(core); assert.strictEqual(l.length, 1); assert.ok(l[0].health.days >= 26);
  assert.strictEqual(core.side('claude', 'an'), s3.dir, 'profile trỏ tới thư mục đăng nhập mới');
});

test('managed: đổi tên chỉ đổi nhãn kho, thư mục cấu hình (khoá Keychain) giữ nguyên; side() trả đúng thư mục và CLI chạy ở đó vẫn đăng nhập', async () => {
  const core = makeCore(mk('mg4-'), mkEnv());
  const { dir } = await addAccount(core, 'an', 'an@cty.vn');
  const before = core.side('claude', 'an'); assert.strictEqual(before, dir);
  core.rename('claude', 'an', 'binh');
  assert.strictEqual(core.side('claude', 'binh'), dir);
  assert.ok(fs.existsSync(dir));
  const l = await listAll(core); assert.deepStrictEqual(l.map(x => [x.name, x.email]), [['binh', 'an@cty.vn']]);
});

test('managed: đăng xuất ngoài ứng dụng -> cần đăng nhập lại; hết hạn -> cần đăng nhập lại; sắp hết hạn -> chú ý', async () => {
  const core = makeCore(mk('mg5-'), mkEnv());
  const a = await addAccount(core, 'a', 'a@x.vn', 20), b = await addAccount(core, 'b', 'b@x.vn', 3), c = await addAccount(core, 'c', 'c@x.vn', 20);
  fs.rmSync(path.join(a.dir, '.fake-keychain.json'));
  fs.writeFileSync(path.join(c.dir, '.fake-keychain.json'), JSON.stringify({ email: 'c@x.vn', exp: Date.now() - 1000 }));
  const m = Object.fromEntries((await listAll(core)).map(x => [x.name, x.health]));
  assert.deepStrictEqual([m.a.state, m.a.reason], ['relogin', 'loggedOut']);
  assert.strictEqual(m.b.state, 'check'); assert.strictEqual(m.b.reason, 'expiring');
  assert.deepStrictEqual([m.c.state, m.c.reason], ['relogin', 'expired']);
});

test('managed: kiểm tra thật (hi) chạy trong thư mục riêng và không đụng tài khoản khác; kết quả ghi .check.json', async () => {
  const log = path.join(mk('mg6l-'), 'log.jsonl');
  process.env.FAKE_LOG = log;
  const core = makeCore(mk('mg6-'), mkEnv());
  const a = await addAccount(core, 'a', 'a@x.vn'), b = await addAccount(core, 'b', 'b@x.vn');
  fs.rmSync(path.join(b.dir, '.fake-keychain.json'));
  fs.writeFileSync(log, '');
  assert.strictEqual((await core.healthCheck('claude', 'a')).state, 'ok');
  assert.strictEqual((await core.healthCheck('claude', 'b')).state, 'relogin');
  const rows = fs.readFileSync(log, 'utf8').trim().split('\n').map(x => JSON.parse(x)).filter(x => x.args.includes('-p'));
  delete process.env.FAKE_LOG;
  assert.deepStrictEqual(rows.map(x => x.configDir), [a.dir, b.dir]);
});

test('managed: xoá hoàn tác được trong 30 phút (thư mục cấu hình còn); xoá hẳn thì đăng xuất và dọn thư mục', async () => {
  const home = mk('mg7-'), core = makeCore(home, mkEnv());
  const { dir } = await addAccount(core, 'an', 'an@cty.vn');
  core.remove('claude', 'an');
  assert.ok(fs.existsSync(dir), 'thư mục cấu hình giữ trong thời gian hoàn tác');
  const t = core.trashList('claude'); assert.strictEqual(t.length, 1);
  assert.deepStrictEqual(core.trashRestore('claude', t[0].id), { name: 'an' });
  assert.strictEqual(core.side('claude', 'an'), dir);
  core.remove('claude', 'an');
  core.pendingSweep();   // chưa quá hạn: không xoá
  assert.ok(fs.existsSync(dir));
  const store = path.join(home, '.claude-profiles'), tr = fs.readdirSync(store).find(x => x.startsWith('.deleted-'));
  const old = path.join(store, tr.replace(/^\.deleted-\d+/, '.deleted-' + (Date.now() - 31 * 60e3)));
  fs.renameSync(path.join(store, tr), old);
  core.pendingSweep();
  await new Promise(r => setTimeout(r, 1500));
  assert.ok(!fs.existsSync(dir), 'thư mục cấu hình đã dọn sau khi hết hạn');
});

test('managed: huỷ đăng nhập dở dang dọn thư mục; huỷ sau khi đã lưu thì KHÔNG xoá thư mục của profile', async () => {
  const core = makeCore(mk('mg8-'), mkEnv());
  const s = core.pendingStart('claude'); fakeLogin(s.dir, 'x@x.vn'); core.pendingCancel('claude', s.id);
  await new Promise(r => setTimeout(r, 1500)); assert.ok(!fs.existsSync(s.dir));
  const k = await addAccount(core, 'keep', 'keep@x.vn');   // addAccount đã gọi pendingCancel sau khi lưu
  await new Promise(r => setTimeout(r, 1500)); assert.ok(fs.existsSync(k.dir));
  assert.strictEqual((await listAll(core))[0].health.state, 'ok');
});

test('managed: chưa đăng nhập xong thì pendingStatus = null và pendingSave báo noNewLogin', async () => {
  const core = makeCore(mk('mg9-'), mkEnv());
  const s = core.pendingStart('claude');
  assert.strictEqual(await core.pendingStatus('claude', s.id), null);
  await assert.rejects(core.pendingSave('claude', s.id, 'x'), e => e.code === 'noNewLogin');
  fakeLogin(s.dir, 'Dang.Nhap@x.vn');
  assert.deepStrictEqual(await core.pendingStatus('claude', s.id), { email: 'Dang.Nhap@x.vn', plan: 'pro' });
});

test('không managed (Windows/Linux mặc định): hành vi cũ không đổi, Codex/Gemini luôn dùng cách cũ', () => {
  const core = makeCore(mk('mg10-'), { AI_SWITCH_MANAGED: '0' });
  assert.strictEqual(core.providers.claude.managed, false);
  assert.ok(!core.providers.codex.managed && !core.providers.gemini.managed);
});

test('aisw (managed): login lưu tài khoản, list --json không có token, use/save/sync trả mã 2, run chạy CLI trong thư mục của tài khoản', () => {
  const home = mk('mg11-'), AISW = path.join(__dirname, '..', 'bin', 'aisw.js');
  const env = { ...process.env, AI_SWITCH_HOME: home, ...mkEnv(), FAKE_EMAIL: 'cli@x.vn' };
  const run = (args, e = env) => { const r = process.env.AISW_NATIVE ? spawnSync(process.env.AISW_NATIVE, args, { env: e, encoding: 'utf8', timeout: 60000 }) : spawnSync(process.execPath, [AISW, ...args], { env: e, encoding: 'utf8', timeout: 60000 }); return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() }; };
  const lg = run(['login', '--name', 'cli', '--json']); assert.strictEqual(lg.code, 0, lg.err + lg.out);
  const l = run(['list', '--json']); assert.strictEqual(l.code, 0);
  assert.deepStrictEqual(l.json.accounts.map(x => [x.name, x.email, x.state]), [['cli', 'cli@x.vn', 'ok']]);
  assert.ok(!/token|credentials/i.test(l.out));
  for (const a of [['use', 'cli'], ['save', 'cli'], ['sync']]) { const r = run([...a, '--json']); assert.strictEqual(r.code, 2, a.join(' ')); assert.strictEqual(r.json.error.code, 'macManaged'); }
  const log = path.join(home, 'run.log');
  const r = run(['run', 'cli', '--', 'auth', 'status', '--json'], { ...env, FAKE_LOG: log }); assert.strictEqual(r.code, 0, r.err);
  const row = JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n').pop());
  assert.ok(row.configDir.startsWith(path.join(home, '.claude-profiles', '.cfg')));
});
