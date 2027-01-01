'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { mk } = require('./tmp');

const AISW = path.join(__dirname, '..', 'bin', 'aisw.js');
function seed(home, name, id, email, syncedDaysAgo = 0) {
  const d = path.join(home, '.claude-profiles', name); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r-' + name, expiresAt: 1, refreshTokenExpiresAt: Date.now() + 20 * 864e5 } }));
  fs.writeFileSync(path.join(d, 'oauthAccount.json'), JSON.stringify({ accountUuid: id, emailAddress: email, planDisplayName: 'Pro' }));
  fs.writeFileSync(path.join(d, '.synced'), String(Math.floor(Date.now() / 1000) - syncedDaysAgo * 86400));
}
function aisw(home, args, env = {}, input) {
  const e = { ...process.env, AI_SWITCH_HOME: home, AISW_FAILOVER_WAIT_MS: '0', ...env }; for (const k of Object.keys(e)) if (/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)/.test(k)) delete e[k];
  const NATIVE = process.env.AISW_NATIVE;
  const r = NATIVE ? spawnSync(NATIVE, args, { env: e, encoding: 'utf8', timeout: 60000, input }) : spawnSync(process.execPath, [AISW, ...args], { env: e, encoding: 'utf8', timeout: 60000, input });
  return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() };
}
const fake = (log) => ({ AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-failover.js')]), FAKE_LOG: log });
const lines = f => fs.readFileSync(f, 'utf8').trim().split('\n').map(l => JSON.parse(l));

test('failover: hết limit ở tài khoản đầu thì tự chuyển sang tài khoản kế tiếp, nối lại bằng --continue và nhớ tài khoản hết limit', () => {
  const home = mk('aisw-f1-'); seed(home, 'a', 'u1', 'a-limit@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); seed(home, 'c', 'u3', 'c@x.vn');
  const log = path.join(home, 'fake.log');
  const r = aisw(home, ['claude', 'a', '--', 'chao'], fake(log));
  assert.strictEqual(r.code, 0, r.err);
  const L = lines(log);
  assert.deepStrictEqual(L.map(x => x.email), ['a-limit@x.vn', 'b@x.vn']);
  assert.deepStrictEqual(L[0].args, ['chao']);
  assert.deepStrictEqual(L[1].args, ['--continue', 'chao']);
  assert.ok(/ok b@x\.vn/.test(r.out));
  assert.strictEqual(aisw(home, ['current', '--json']).json.current.profile, 'b');
  const lim = aisw(home, ['limits', '--json']).json;
  assert.deepStrictEqual(lim.limited.map(x => x.name), ['a']);
  assert.ok(!fs.readFileSync(path.join(home, '.claude-profiles', '.limits'), 'utf8').includes('r-a'));   // chỉ tên và thời điểm
  assert.strictEqual(aisw(home, ['list', '--json']).json.accounts.find(x => x.name === 'a').limited, true);
});

test('failover: tài khoản vừa hết limit bị bỏ qua trong thời gian chờ; hết lựa chọn thì dừng mã 5 và nói rõ', () => {
  const home = mk('aisw-f2-'); seed(home, 'a', 'u1', 'a-limit@x.vn'); seed(home, 'b', 'u2', 'b-limit@x.vn');
  const log = path.join(home, 'fake.log');
  const r = aisw(home, ['claude', 'a'], fake(log));
  assert.strictEqual(r.code, 5);
  assert.match(r.err, /đều đang hết limit/);
  assert.deepStrictEqual(lines(log).map(x => x.email), ['a-limit@x.vn', 'b-limit@x.vn']);
  const c = aisw(home, ['limits', '--clear', 'a']); assert.strictEqual(c.code, 0);
  assert.deepStrictEqual(aisw(home, ['limits', '--json']).json.limited.map(x => x.name), ['b']);
  aisw(home, ['limits', '--clear']); assert.deepStrictEqual(aisw(home, ['limits', '--json']).json.limited, []);
});

test('failover: tài khoản cần đăng nhập lại không được chọn làm tài khoản kế tiếp', () => {
  const home = mk('aisw-f3-'); seed(home, 'a', 'u1', 'a-limit@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); seed(home, 'c', 'u3', 'c@x.vn');
  fs.writeFileSync(path.join(home, '.claude-profiles', 'b', 'credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x' } }));   // không còn refresh token
  const log = path.join(home, 'fake.log');
  const r = aisw(home, ['claude', 'a'], fake(log));
  assert.strictEqual(r.code, 0, r.err);
  assert.deepStrictEqual(lines(log).map(x => x.email), ['a-limit@x.vn', 'c@x.vn']);
});

test('hook: install thêm đúng 3 hook, giữ hook của người dùng, chạy lại không nhân đôi; uninstall chỉ gỡ hook của aisw', () => {
  const home = mk('aisw-f4-'); const f = path.join(home, '.claude', 'settings.json'); fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, JSON.stringify({ theme: 'dark', hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } }));
  assert.strictEqual(aisw(home, ['hook', 'status', '--json']).json.hook.installed, false);
  const i1 = aisw(home, ['hook', 'install', '--exe', 'C:/Program Files/AI Switch/aisw.exe', '--json']); assert.strictEqual(i1.code, 0, i1.err);
  aisw(home, ['hook', 'install', '--exe', 'C:/Program Files/AI Switch/aisw.exe']);
  const st = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.strictEqual(st.theme, 'dark');
  assert.deepStrictEqual(st.hooks.SessionStart.map(g => g.hooks[0].command), ['echo mine', '"C:/Program Files/AI Switch/aisw.exe" hook sync']);
  assert.strictEqual(st.hooks.StopFailure.length, 1);
  assert.ok(st.hooks.StopFailure[0].hooks[0].command.endsWith('hook flag'));
  assert.strictEqual(aisw(home, ['hook', 'status', '--json']).json.hook.installed, true);
  assert.ok(fs.existsSync(f + '.aisw.bak'));
  aisw(home, ['hook', 'uninstall']);
  assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')), { theme: 'dark', hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo mine' }] }] } });
});

test('hook flag: chỉ ghi cờ khi lỗi là rate_limit và có AISW_FLAG; luôn thoát 0 và không in gì; hook sync lưu token', () => {
  const home = mk('aisw-f5-'); const flag = path.join(home, 'flag');
  let r = aisw(home, ['hook', 'flag'], { AISW_FLAG: flag }, JSON.stringify({ error: 'rate_limit' })); assert.strictEqual(r.code, 0); assert.strictEqual(r.out + r.err, ''); assert.ok(fs.existsSync(flag));
  fs.unlinkSync(flag);
  r = aisw(home, ['hook', 'flag'], { AISW_FLAG: flag }, JSON.stringify({ error: 'server_error' })); assert.strictEqual(r.code, 0); assert.ok(!fs.existsSync(flag));
  // không có giám sát: đánh dấu tài khoản đang dùng là hết limit
  seed(home, 'a', 'u1', 'a@x.vn'); fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: 'u1', emailAddress: 'a@x.vn' } }));
  r = aisw(home, ['hook', 'flag'], {}, JSON.stringify({ error: 'rate_limit' })); assert.strictEqual(r.code, 0);
  assert.deepStrictEqual(aisw(home, ['limits', '--json']).json.limited.map(x => x.name), ['a']);
  r = aisw(home, ['hook', 'flag'], {}, 'không phải json'); assert.strictEqual(r.code, 0); assert.strictEqual(r.out + r.err, '');
  r = aisw(home, ['hook', 'sync']); assert.strictEqual(r.code, 0); assert.strictEqual(r.out + r.err, '');   // chưa đăng nhập: im lặng
});

test('prune: chỉ liệt kê profile quá hạn; --yes xoá vào thùng rác (khôi phục được), không xoá profile mới', () => {
  const home = mk('aisw-f6-'); seed(home, 'moi', 'u1', 'm@x.vn', 1); seed(home, 'cu', 'u2', 'c@x.vn', 45);
  const dry = aisw(home, ['prune', '--json']); assert.strictEqual(dry.code, 0);
  assert.deepStrictEqual(dry.json.stale.map(x => x.name), ['cu']); assert.deepStrictEqual(dry.json.removed, []);
  assert.ok(fs.existsSync(path.join(home, '.claude-profiles', 'cu')));
  const yes = aisw(home, ['prune', '--yes', '--json']); assert.deepStrictEqual(yes.json.removed, ['cu']);
  assert.ok(!fs.existsSync(path.join(home, '.claude-profiles', 'cu')) && fs.existsSync(path.join(home, '.claude-profiles', 'moi')));
  assert.strictEqual(aisw(home, ['trash', '--json']).json.trash.length, 1);
});

test('hook: đường dẫn Windows có dấu \\ được đổi thành / (Claude Code chạy hook qua bash, dấu \\ bị nuốt)', () => {
  const home = mk('aisw-f7-');
  aisw(home, ['hook', 'install', '--exe', 'C:\\Users\\x\\bin\\aisw.exe']);
  const st = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
  assert.strictEqual(st.hooks.SessionStart[0].hooks[0].command, 'C:/Users/x/bin/aisw.exe hook sync');
  assert.strictEqual(st.hooks.StopFailure[0].hooks[0].command, 'C:/Users/x/bin/aisw.exe hook flag');
  aisw(home, ['hook', 'install', '--exe', 'C:\\Program Files\\AI Switch\\aisw.exe']);   // chạy lại: thay, không nhân đôi
  const s2 = JSON.parse(fs.readFileSync(path.join(home, '.claude', 'settings.json'), 'utf8'));
  assert.deepStrictEqual(s2.hooks.SessionStart.map(g => g.hooks[0].command), ['"C:/Program Files/AI Switch/aisw.exe" hook sync']);
});

test('failover: bản lưu trùng của chính tài khoản vừa hết limit bị bỏ qua', () => {
  const home = mk('aisw-f8-'); seed(home, 'a', 'u1', 'a-limit@x.vn'); seed(home, 'a-cu', 'u1', 'a-limit@x.vn'); seed(home, 'b', 'u2', 'b@x.vn');
  const log = path.join(home, 'fake.log');
  const r = aisw(home, ['claude', 'a'], fake(log)); assert.strictEqual(r.code, 0, r.err);
  assert.deepStrictEqual(lines(log).map(x => x.email), ['a-limit@x.vn', 'b@x.vn']);
});

test('thư mục riêng từng tài khoản (macOS): hook của ứng dụng theo vào thư mục đó, đánh dấu đúng tài khoản, hook riêng của người dùng còn nguyên', () => {
  const home = mk('aisw-f9-'), env = { AI_SWITCH_MANAGED: '1', AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-managed.js')]) };
  const put = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); }, get = f => JSON.parse(fs.readFileSync(f, 'utf8'));
  const cfg = path.join(home, '.claude-profiles', '.cfg', 'aaaaaaaaaaaa'), f = path.join(cfg, 'settings.json'), mine = { hooks: [{ type: 'command', command: 'echo mine' }] };
  put(path.join(home, '.claude-profiles', 'an', '.meta.json'), { cfg: 'aaaaaaaaaaaa' }); put(path.join(cfg, '.fake-keychain.json'), { email: 'an@x.vn', exp: Date.now() + 20 * 864e5 });
  put(path.join(home, '.claude', 'settings.json'), { theme: 'dark' }); put(f, { model: 'opus', hooks: { SessionStart: [mine] } });
  const open = () => aisw(home, ['claude', 'an', '--', '-p', 'hi'], env);
  open(); assert.deepStrictEqual(get(f), { model: 'opus', hooks: { SessionStart: [mine] } });   // chưa gắn hook: không đụng
  aisw(home, ['hook', 'install', '--exe', '/x/aisw'], env); open(); const a = get(f);
  assert.deepStrictEqual(a.hooks.SessionStart.map(g => g.hooks[0].command), ['echo mine', '/x/aisw hook sync']); assert.strictEqual(a.hooks.StopFailure[0].hooks[0].command, '/x/aisw hook flag'); assert.strictEqual(a.model, 'opus');
  open(); assert.deepStrictEqual(get(f), a);   // chạy lại không nhân đôi
  aisw(home, ['hook', 'flag'], { ...env, CLAUDE_CONFIG_DIR: cfg }, JSON.stringify({ error: 'rate_limit' }));
  assert.deepStrictEqual(aisw(home, ['limits', '--json'], env).json.limited.map(x => x.name), ['an']);
  aisw(home, ['hook', 'uninstall'], env); open(); assert.deepStrictEqual(get(f), { model: 'opus', hooks: { SessionStart: [mine] } });
  fs.writeFileSync(f, '{hỏng'); aisw(home, ['hook', 'install', '--exe', '/x/aisw'], env); open(); assert.strictEqual(fs.readFileSync(f, 'utf8'), '{hỏng');   // file hỏng: không ghi đè
});
