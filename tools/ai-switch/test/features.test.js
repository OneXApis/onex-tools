'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { mk } = require('./tmp');
const { makeCore } = require('../core');
const { loadPolicy, policyPath } = require('../policy');
const { newer, latestFrom, safeReleaseUrl, checkUpdate } = require('../update');
const { dueReminders, detectCswitchHook } = require('../watch');
const { requiredFlags, missingFlags } = require('../scripts/check-cli-flags');

function seed(home, name, id, email, days = 20) {
  const d = path.join(home, '.claude-profiles', name); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: 1, refreshTokenExpiresAt: Date.now() + days * 864e5 } }));
  fs.writeFileSync(path.join(d, 'oauthAccount.json'), JSON.stringify({ accountUuid: id, emailAddress: email, planDisplayName: 'Pro' }));
}

test('nhãn, ghi chú, ghim, thư mục mặc định: lưu, kiểm tra giới hạn, xoá bằng chuỗi rỗng, theo profile khi đổi tên', () => {
  const home = mk('aisw-f1-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn');
  const dir = mk('aisw-f1d-');
  core.setAppMeta('claude', 'a', { label: ' Công ty ', note: 'dùng cho khách A', pinned: true, dir });
  let e = core.list('claude')[0];
  assert.deepStrictEqual([e.label, e.note, e.pinned, e.dir], ['Công ty', 'dùng cho khách A', true, dir]);
  assert.throws(() => core.setAppMeta('claude', 'a', { label: 'x'.repeat(41) }), /Nhãn/);
  assert.throws(() => core.setAppMeta('claude', 'a', { note: 'x'.repeat(201) }), /Ghi chú/);
  assert.throws(() => core.setAppMeta('claude', 'a', { dir: path.join(dir, 'khong-co') }), /Thư mục/);
  assert.throws(() => core.setAppMeta('claude', 'a', { dir: 'tuong-doi' }), /Thư mục/);
  assert.throws(() => core.setAppMeta('claude', '..', { label: 'x' }));
  core.rename('claude', 'a', 'b');
  e = core.list('claude')[0]; assert.strictEqual(e.name, 'b'); assert.strictEqual(e.label, 'Công ty');
  core.setAppMeta('claude', 'b', { label: '', note: '', pinned: false, dir: '' });
  e = core.list('claude')[0]; assert.deepStrictEqual([e.label, e.note, e.pinned, e.dir], ['', '', false, '']);
});

test('dùng lần cuối: ghi khi chuyển tài khoản; file meta hỏng không làm hỏng danh sách', () => {
  const home = mk('aisw-f2-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn');
  assert.strictEqual(core.list('claude').find(x => x.name === 'a').lastUsed, null);
  core.use('claude', 'a');
  const t = core.list('claude').find(x => x.name === 'a').lastUsed; assert.ok(t > 1e9);
  fs.writeFileSync(path.join(home, '.claude-profiles', 'b', '.meta.json'), '{hỏng');
  assert.strictEqual(core.list('claude').find(x => x.name === 'b').label, '');
});

test('xoá có thể hoàn tác: vào thùng rác, khôi phục đúng tên, không đè profile trùng tên, quá hạn thì bị dọn', () => {
  const home = mk('aisw-f3-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn');
  core.setAppMeta('claude', 'a', { label: 'giữ nhãn' });
  core.remove('claude', 'a');
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['b']);
  const tr = core.trashList('claude'); assert.strictEqual(tr.length, 1); assert.strictEqual(tr[0].name, 'a'); assert.strictEqual(tr[0].email, 'a@x.vn');
  assert.ok(tr[0].expiresAt > tr[0].at);
  seed(home, 'a', 'u9', 'khac@x.vn');   // tạo mới trùng tên
  assert.throws(() => core.trashRestore('claude', tr[0].id), /đã tồn tại/);
  core.remove('claude', 'a');           // xoá bản mới để trống tên
  const id = core.trashList('claude').find(x => x.email === 'a@x.vn').id;   // chọn đúng bản gốc (có nhãn) theo email, không dựa vào thứ tự
  assert.strictEqual(core.trashRestore('claude', id).name, 'a');
  assert.strictEqual(core.list('claude').find(x => x.name === 'a').label, 'giữ nhãn');
  assert.throws(() => core.trashRestore('claude', '../b'), /không hợp lệ/);
  assert.throws(() => core.trashRestore('claude', '.deleted-1234567890123-zz'), /không còn/);
  // quá hạn
  core.remove('claude', 'b');
  const old = path.join(home, '.claude-profiles', `.deleted-${Date.now() - 31 * 60 * 1000}-cu`); fs.mkdirSync(old, { recursive: true });
  assert.ok(!core.trashList('claude').some(x => x.name === 'cu')); assert.ok(!fs.existsSync(old));
  assert.ok(core.trashList('claude').some(x => x.name === 'b'));
});

test('dọn bản trùng cũng vào thùng rác (hoàn tác được)', () => {
  const home = mk('aisw-f4-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'a2', 'u1', 'a@x.vn');
  const r = core.dedupe('claude'); assert.strictEqual(r.removed.length, 1);
  assert.strictEqual(core.trashList('claude').length, 1);
});

test('chính sách công ty: không có file = không hạn chế; đọc đúng; khoá lạ và sai kiểu bị bỏ qua; không cho tắt cả ba', () => {
  assert.deepStrictEqual(loadPolicy(null).policy.disableProviders, []);
  assert.strictEqual(loadPolicy(path.join(mk('aisw-p0-'), 'khong-co.json')).source, null);
  const d = mk('aisw-p1-'), f = path.join(d, 'policy.json');
  fs.writeFileSync(f, '\uFEFF' + JSON.stringify({ disableProviders: ['gemini'], disableHealthCheck: true, lockLanguage: 'en', x: 1, disableUpdateCheck: 'có' }));
  const r = loadPolicy(f);
  assert.deepStrictEqual([r.policy.disableProviders, r.policy.disableHealthCheck, r.policy.lockLanguage, r.policy.disableUpdateCheck], [['gemini'], true, 'en', false]);
  assert.strictEqual(r.problems.length, 2);
  fs.writeFileSync(f, '{hỏng'); assert.ok(loadPolicy(f).problems.length === 1);
  fs.writeFileSync(f, JSON.stringify({ disableProviders: ['claude', 'codex', 'gemini'] })); assert.deepStrictEqual(loadPolicy(f).policy.disableProviders, []);
  assert.strictEqual(policyPath('win32', { AI_SWITCH_POLICY: 'C:/p.json' }), 'C:/p.json');
  assert.ok(/AI Switch/.test(policyPath('win32', { ProgramData: 'C:\\PD' })));
});

test('báo bản mới: so sánh phiên bản, chọn đúng thẻ ai-switch, bỏ bản nháp và thẻ của công cụ khác, liên kết chỉ thuộc repo', async () => {
  assert.ok(newer('0.3.0', '0.2.9') && newer('1.0.0', '0.99.99') && !newer('0.2.0', '0.2.0') && !newer('x', '0.1.0'));
  const rel = [{ tag_name: 'claude-switch-v9.0.0', html_url: 'https://github.com/OneXApis/onex-tools/releases/x' }, { tag_name: 'ai-switch-v0.3.0', draft: true }, { tag_name: 'ai-switch-v0.2.5', html_url: 'https://github.com/OneXApis/onex-tools/releases/tag/ai-switch-v0.2.5' }, { tag_name: 'ai-switch-v0.2.1' }];
  assert.strictEqual(latestFrom(rel).version, '0.2.5');
  assert.strictEqual(safeReleaseUrl('https://evil.example/x'), 'https://github.com/OneXApis/onex-tools/releases');
  const ok = body => async () => ({ ok: true, json: async () => body });
  assert.strictEqual((await checkUpdate({ current: '0.2.0', fetchFn: ok(rel) })).state, 'available');
  assert.strictEqual((await checkUpdate({ current: '0.2.5', fetchFn: ok(rel) })).state, 'current');
  assert.strictEqual((await checkUpdate({ current: '0.2.0', fetchFn: ok([]) })).state, 'none');
  assert.strictEqual((await checkUpdate({ current: '0.2.0', fetchFn: async () => ({ ok: false }) })).state, 'unknown');
  assert.strictEqual((await checkUpdate({ current: '0.2.0', fetchFn: async () => { throw new Error('mạng'); } })).state, 'unknown');
  let seen; await checkUpdate({ current: '0.2.0', fetchFn: async (u, o) => { seen = { u, o }; return { ok: true, json: async () => [] }; } });
  assert.ok(seen.u.startsWith('https://api.github.com/repos/OneXApis/onex-tools/') && !('Authorization' in seen.o.headers));
});

test('nhắc hết hạn: chỉ hết hạn hoặc còn <=3 ngày, mỗi tài khoản một lần mỗi ngày', () => {
  const all = [{ provider: 'claude', profiles: [
    { name: 'ok', health: { state: 'ok', days: 20 } }, { name: 'sap', email: 's@x', health: { state: 'check', reason: 'expiring', days: 2 } },
    { name: 'xa', health: { state: 'check', reason: 'expiring', days: 6 } }, { name: 'het', health: { state: 'relogin', reason: 'expired' } },
    { name: 'thieu', health: { state: 'relogin', reason: 'missing' } }] }];
  assert.deepStrictEqual(dueReminders(all, {}, '2026-12-29').map(x => x.name), ['sap', 'het']);
  assert.deepStrictEqual(dueReminders(all, { 'claude/sap': '2026-12-29' }, '2026-12-29').map(x => x.name), ['het']);
  assert.strictEqual(dueReminders(all, { 'claude/sap': '2026-12-28' }, '2026-12-29').length, 2);
});

test('xung đột cswitch: hook nhắc cswitch trong settings.json', () => {
  assert.deepStrictEqual(detectCswitchHook(JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'cswitch sync' }] }], PreToolUse: [] } })), { conflict: true, events: ['Stop'] });
  assert.strictEqual(detectCswitchHook(JSON.stringify({ hooks: { Stop: [{ hooks: [{ command: 'echo' }] }] } })).conflict, false);
  assert.strictEqual(detectCswitchHook('{hỏng').conflict, false);
  assert.strictEqual(detectCswitchHook('{}').conflict, false);
});

test('kiểm tra tuỳ chọn CLI: tìm đúng tuỳ chọn thiếu, không nhầm tiền tố', () => {
  const need = requiredFlags(); assert.ok(need.includes('--tools') && need.includes('--output-format'));
  const help = need.filter(f => f !== '--tools').map(f => '  ' + f + ' <x>  mô tả').join('\n') + '\n  --tools-extra  khác';
  assert.deepStrictEqual(missingFlags(help, need), ['--tools']);
});

test('mở terminal ở thư mục chọn: macOS thêm cd, từ chối ký tự nguy hiểm; Windows dùng cwd', () => {
  const { terminalSpawn } = require('../health');
  const mac = terminalSpawn('darwin', 'Claude', ['claude'], {}, '/Users/a/du an');
  assert.match(mac.args[1], /cd '\/Users\/a\/du an'; +claude/);
  for (const bad of ["/x'; rm -rf ~; '", '/x"y', '/x`y', '/x$(y)', '/x\ny']) assert.throws(() => terminalSpawn('darwin', 'Claude', ['claude'], {}, bad), /không an toàn/);
  assert.strictEqual(terminalSpawn('win32', 'Claude', ['claude'], {}, 'C:\\du an').options.cwd, 'C:\\du an');
});

test('đổi tên: trả về tên mới (để giao diện làm mới), từ chối tên trùng/không hợp lệ/không tồn tại, giữ nhãn và thùng rác độc lập', () => {
  const home = mk('aisw-rn-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn');
  core.setAppMeta('claude', 'a', { label: 'Giữ', pinned: true });
  assert.deepStrictEqual(core.rename('claude', 'a', 'a2'), { name: 'a2' });
  assert.deepStrictEqual(core.rename('claude', 'a2', 'a3'), { name: 'a3' });   // đổi tên liên tiếp
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['a3', 'b']);
  assert.strictEqual(core.list('claude')[0].label, 'Giữ');
  assert.throws(() => core.rename('claude', 'a3', 'b'), e => e.code === 'exists');
  assert.throws(() => core.rename('claude', 'a3', '..'));
  assert.throws(() => core.rename('claude', 'a3', 'x/y'));
  assert.throws(() => core.rename('claude', 'a', 'z'), e => e.code === 'noProfile');   // dòng cũ sau khi đổi tên từ bên ngoài
  assert.deepStrictEqual(core.list('claude').map(x => x.name), ['a3', 'b']);            // lỗi không làm hỏng gì
});

test('thùng rác: hai lần xoá cùng tên liên tiếp (cùng mili giây) không đè nhau; khôi phục lấy bản MỚI NHẤT', () => {
  const home = mk('aisw-tr2-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }), realNow = Date.now;
  try {
    Date.now = () => 1800000000000;   // cố ý cùng một mili giây
    seed(home, 'a', 'u1', 'cu@x.vn'); core.setAppMeta('claude', 'a', { label: 'bản cũ' }); core.remove('claude', 'a');
    seed(home, 'a', 'u2', 'moi@x.vn'); core.setAppMeta('claude', 'a', { label: 'bản mới' }); core.remove('claude', 'a');
    const tr = core.trashList('claude');
    assert.strictEqual(tr.length, 2); assert.notStrictEqual(tr[0].id, tr[1].id);
    assert.strictEqual(tr[0].email, 'moi@x.vn', 'bản mới nhất phải đứng đầu');
  } finally { Date.now = realNow; }
});

test('token xoay trong thư mục riêng (side/) được chép ngược về profile; bản cũ/hỏng/không có refresh token thì không', () => {
  const home = mk('aisw-sd-'), core = makeCore(home, { AI_SWITCH_MANAGED: '0' }); seed(home, 'a', 'u1', 'a@x.vn');
  const pd = path.join(home, '.claude-profiles', 'a'), sf = path.join(pd, 'side', '.credentials.json'), pf = path.join(pd, 'credentials.json');
  const cred = rt => JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: rt, expiresAt: 1, refreshTokenExpiresAt: Date.now() + 27 * 864e5 } });
  const setTime = (f, secs) => { const t = new Date(Date.now() + secs * 1000); fs.utimesSync(f, t, t); };
  fs.mkdirSync(path.dirname(sf), { recursive: true });
  fs.writeFileSync(sf, cred('XOAY-1')); setTime(sf, 60);
  assert.strictEqual(core.list('claude')[0].name, 'a');
  assert.ok(fs.readFileSync(pf, 'utf8').includes('XOAY-1'), 'bản mới hơn ở side phải được chép về');
  // cũ hơn: không chép
  fs.writeFileSync(sf, cred('CU')); setTime(sf, -600); core.list('claude');
  assert.ok(!fs.readFileSync(pf, 'utf8').includes('CU'));
  // hỏng hoặc thiếu refresh token: không chép dù mới hơn
  fs.writeFileSync(sf, '{hỏng'); setTime(sf, 120); core.list('claude');
  assert.ok(fs.readFileSync(pf, 'utf8').includes('XOAY-1'));
  fs.writeFileSync(sf, JSON.stringify({ claudeAiOauth: { accessToken: 'x' } })); setTime(sf, 180); core.list('claude');
  assert.ok(fs.readFileSync(pf, 'utf8').includes('XOAY-1'));
  // use() cũng chép trước khi áp profile lên tài khoản chính
  fs.writeFileSync(sf, cred('XOAY-2')); setTime(sf, 240); core.use('claude', 'a');
  assert.ok(JSON.parse(fs.readFileSync(path.join(home, '.claude', '.credentials.json'), 'utf8')).claudeAiOauth.refreshToken === 'XOAY-2');
});
