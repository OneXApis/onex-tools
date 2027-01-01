'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { mk } = require('./tmp');
const H = require('../health');

const AISW = path.join(__dirname, '..', 'bin', 'aisw.js');
const T = () => Math.floor(Date.now() / 1000);
const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, typeof o === 'string' ? o : JSON.stringify(o)); };
const r = f => JSON.parse(fs.readFileSync(f, 'utf8'));
function seed(home, name, id, email) {
  const d = path.join(home, '.claude-profiles', name);
  w(path.join(d, 'credentials.json'), { claudeAiOauth: { accessToken: 'x', refreshToken: 'SECRET-' + name, expiresAt: 1, refreshTokenExpiresAt: Date.now() + 20 * 864e5 } });
  w(path.join(d, 'oauthAccount.json'), { accountUuid: id, emailAddress: email, planDisplayName: 'Max' });
  w(path.join(d, '.synced'), String(T()));
}
const active = (home, id, email) => { w(path.join(home, '.claude', '.credentials.json'), { claudeAiOauth: { accessToken: 'x', refreshToken: 'live', expiresAt: 1 } }); w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: id, emailAddress: email } }); };
function aisw(home, args, env = {}, input) {
  const e = { ...process.env, AI_SWITCH_HOME: home, AISW_FAILOVER_WAIT_MS: '0', TEMP: home, TMP: home, TMPDIR: home, ...env };   // thư mục tạm riêng: health.test.js đếm aisw-chk-* trong thư mục tạm chung khi chạy song song
  for (const k of Object.keys(e)) if (/^(ANTHROPIC_|CLAUDE_)/.test(k) && !(k in env)) delete e[k];
  const N = process.env.AISW_NATIVE;
  const x = N ? spawnSync(N, args, { env: e, encoding: 'utf8', timeout: 30000, input }) : spawnSync(process.execPath, [AISW, ...args], { env: e, encoding: 'utf8', timeout: 30000, input });
  return { code: x.status, out: x.stdout, err: x.stderr, json: (() => { try { return JSON.parse(x.stdout); } catch { return null; } })() };
}
const usageOf = (home, name, p = 'claude') => aisw(home, ['usage', '-p', p, '--json']).json.accounts.find(x => x.name === name);
const fake = { AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-usage.js')]) };

test('đọc mức đã dùng từ stream-json, status line và file phiên Codex; dữ liệu lạ bị bỏ', () => {
  const ev = o => JSON.stringify({ type: 'rate_limit_event', rate_limit_info: o });
  const a = H.claudeUsage([ev({ status: 'allowed', resetsAt: 200, rateLimitType: 'seven_day', unifiedWindows: { seven_day: { utilization: 0.49, resetsAt: 200 }, five_hour: { utilization: 0.1234, resetsAt: 100 }, 'x y': { utilization: 1, resetsAt: 1 }, bad: { utilization: 'a', resetsAt: 1 } } }), 'rác', '{"type":"result"}'].join('\n'));
  assert.deepStrictEqual(a, { windows: [{ key: 'five_hour', pct: 12.3, resetsAt: 100 }, { key: 'seven_day', pct: 49, resetsAt: 200 }], rejectedUntil: null });
  assert.deepStrictEqual(H.claudeUsage(ev({ status: 'rejected', resetsAt: 300, rateLimitType: 'seven_day' })), { windows: [{ key: 'seven_day', pct: 100, resetsAt: 300 }], rejectedUntil: 300 });
  assert.deepStrictEqual(H.claudeUsage('{"type":"result"}'), { windows: [], rejectedUntil: null });
  assert.deepStrictEqual(H.statuslineUsage({ rate_limits: { seven_day: { used_percentage: 49, resets_at: 200 } } }), [{ key: 'seven_day', pct: 49, resetsAt: 200 }]);
  assert.deepStrictEqual(H.statuslineUsage({}), []);
  assert.deepStrictEqual(H.codexUsage({ limit_id: 'codex', primary: { used_percent: 9, window_minutes: 300, resets_at: 1 }, secondary: { used_percent: 3, window_minutes: 10080, resets_at: 2 } }).map(x => x.key), ['five_hour', 'seven_day']);
  assert.deepStrictEqual(H.codexUsage({ limit_id: 'codex_khac', primary: { used_percent: 9, window_minutes: 300, resets_at: 1 } }), []);
  // stream-json: phân loại theo sự kiện result, không phải dòng cuối
  assert.strictEqual(H.classifyCheck({ code: 1, stdout: '{"type":"result","is_error":true,"result":"Please run /login"}\n{"type":"khac"}', stderr: '' }).state, 'relogin');
});

test('aisw usage --refresh: lưu mức đã dùng từng tài khoản; hết limit thì chờ tới giờ reset thật; không lộ token', () => {
  const home = mk('aisw-u1-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b-limit@x.vn');
  assert.strictEqual(usageOf(home, 'a').usage, null);
  const x = aisw(home, ['usage', '--refresh', '--json'], fake); assert.strictEqual(x.code, 0, x.err);
  const a = x.json.accounts.find(y => y.name === 'a'), b = x.json.accounts.find(y => y.name === 'b');
  assert.deepStrictEqual(a.usage.windows.map(y => [y.key, y.pct]), [['five_hour', 20], ['seven_day', 49]]); assert.strictEqual(a.limited, false); assert.strictEqual(a.usage.source, 'check');
  assert.deepStrictEqual(b.usage.windows.map(y => [y.key, y.pct]), [['seven_day', 100]]); assert.strictEqual(b.limited, true);
  const lim = aisw(home, ['limits', '--json']).json.limited; assert.deepStrictEqual(lim.map(y => y.name), ['b']);
  assert.ok(lim[0].leftMinutes > 24 * 60 && lim[0].until > T() + 86400, JSON.stringify(lim));   // không phải 60 phút
  assert.ok(!/SECRET/.test(x.out + fs.readFileSync(path.join(home, '.claude-profiles', 'a', '.usage.json'), 'utf8')));
  assert.match(aisw(home, ['usage']).out, /tuần: 49% \(reset \d\d:\d\d \d\d\/\d\d/); assert.match(aisw(home, ['list']).out, /tuần 49%/);
  assert.match(aisw(home, ['limits']).out, /reset lúc/);
  assert.strictEqual(aisw(home, ['usage', 'khong-co']).code, 3); const codex = aisw(home, ['usage', '--refresh', '-p', 'codex', '--json']);
  if (process.env.AISW_NATIVE) {
    assert.strictEqual(codex.code, 0);
    assert.deepStrictEqual(codex.json.accounts, []);
    assert.deepStrictEqual(codex.json.refreshErrors, {});
  } else {
    assert.strictEqual(codex.code, 2);
  }
});

test('khung đã qua giờ reset thành 0% (đã reset); dấu hết limit hết đúng lúc reset; định dạng .limits cũ vẫn đọc được', () => {
  const home = mk('aisw-u2-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); seed(home, 'c', 'u3', 'c@x.vn');
  const st = path.join(home, '.claude-profiles');
  w(path.join(st, 'a', '.usage.json'), { source: 'check', windows: [{ key: 'five_hour', pct: 90, resetsAt: T() - 5, at: T() - 99 }, { key: 'seven_day', pct: 40, resetsAt: T() + 999, at: T() - 99 }] });
  assert.deepStrictEqual(usageOf(home, 'a').usage.windows.map(x => [x.key, x.pct, x.reset]), [['five_hour', 0, true], ['seven_day', 40, false]]);
  assert.match(aisw(home, ['usage', 'a']).out, /5 giờ: 0% \(đã reset lúc/);
  w(path.join(st, '.limits'), `a\t${T() - 7200}\t${T() + 3600}\nb\t${T() - 60}\t${T() - 1}\nc\t${T() - 120}\n`);   // a: còn chờ tới reset dù đã 2 giờ; b: đã reset; c: định dạng cũ
  assert.deepStrictEqual(aisw(home, ['limits', '--json']).json.limited.map(x => [x.name, x.minutes]), [['a', 120], ['c', 2]]);
});

test('failover chọn tài khoản còn nhiều hạn mức nhất; tài khoản hết limit tuần bị bỏ qua', () => {
  const home = mk('aisw-u3-'); seed(home, 'a', 'u1', 'a-limit@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); seed(home, 'c', 'u3', 'c@x.vn'); seed(home, 'd', 'u4', 'd@x.vn');
  const R = T() + 5 * 86400, u = (n, pct) => w(path.join(home, '.claude-profiles', n, '.usage.json'), { source: 'check', windows: [{ key: 'seven_day', pct, resetsAt: R, at: T() }] });
  u('b', 80); u('c', 15); u('a', 97);
  const log = path.join(home, 'fake.log');
  const x = aisw(home, ['claude', 'a'], { AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-failover.js')]), FAKE_LOG: log });
  assert.strictEqual(x.code, 0, x.err);
  assert.deepStrictEqual(fs.readFileSync(log, 'utf8').trim().split('\n').map(l => JSON.parse(l).email), ['a-limit@x.vn', 'c@x.vn']);
  assert.ok(aisw(home, ['limits', '--json']).json.limited[0].until > T() + 9000);   // suy giờ reset từ khung 97%
});

test('live: chen vào status line đang có, chuyển nguyên dữ liệu, gỡ thì trả lại y nguyên; chưa có status line thì tự in một dòng', () => {
  const home = mk('aisw-u4-'), f = path.join(home, '.claude', 'settings.json'), orig = { type: 'command', command: 'C:/x/smooth.exe --claude-statusline; echo "a | b"', padding: 0 };
  w(f, { theme: 'dark', statusLine: orig });
  assert.strictEqual(aisw(home, ['live', 'status', '--json']).json.live.installed, false);
  assert.strictEqual(aisw(home, ['live', 'install', '--exe', 'C:\\Program Files\\AI Switch\\aisw.exe', '--json']).json.live.installed, true);
  const want = '{ "C:/Program Files/AI Switch/aisw.exe" statusline --tee || cat; } | ( ' + orig.command + ' )';
  assert.deepStrictEqual(r(f).statusLine, { type: 'command', command: want, padding: 0 });
  aisw(home, ['live', 'install', '--exe', 'C:\\Program Files\\AI Switch\\aisw.exe']); assert.strictEqual(r(f).statusLine.command, want);   // không lồng hai lần
  aisw(home, ['live', 'uninstall']); assert.deepStrictEqual(r(f), { theme: 'dark', statusLine: orig });
  w(f, {}); aisw(home, ['live', 'install', '--exe', '/usr/bin/aisw']); assert.strictEqual(r(f).statusLine.command, '/usr/bin/aisw statusline --line');
  aisw(home, ['live', 'uninstall']); assert.deepStrictEqual(r(f), {});
});

test('Claude health check keeps model-only rejections out of account cooldown', () => {
  const home=mk('aisw-model-only-');
  seed(home,'a','u1','a@example.org');
  const file=path.join(home,'mock.cjs');
  w(file, `console.log(JSON.stringify({type:'rate_limit_event',rate_limit_info:{status:'rejected',rateLimitType:'seven_day_opus',resetsAt:Math.floor(Date.now()/1000)+86400}}));
    console.log(JSON.stringify({type:'result',is_error:true,result:"You've hit your weekly limit"}));process.exitCode=1;`);
  const x=aisw(home,['usage','--refresh','--json'],{...fake,AI_SWITCH_CLAUDE_BASEARGS:JSON.stringify([file])});
  const a=x.json.accounts[0];
  assert.strictEqual(a.usage.windows[0].key,'seven_day_opus');
  assert.strictEqual(a.limited,false);
});

test('statusline: ghi mức đã dùng cho đúng tài khoản; đổi tài khoản giữa phiên thì không gán nhầm; đầu vào hỏng vẫn chuyển tiếp và thoát 0', () => {
  const home = mk('aisw-u5-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); active(home, 'u1', 'a@x.vn');
  const msg = (sid, pct) => JSON.stringify({ session_id: sid, note: 'tiếng Việt', rate_limits: { seven_day: { used_percentage: pct, resets_at: T() + 9999 } } });
  const m1 = msg('s1', 30); let x = aisw(home, ['statusline', '--tee'], {}, m1); assert.strictEqual(x.code, 0); assert.strictEqual(x.out, m1);
  assert.deepStrictEqual([usageOf(home, 'a').usage.windows[0].pct, usageOf(home, 'a').usage.source, usageOf(home, 'b').usage], [30, 'live', null]);
  active(home, 'u2', 'b@x.vn');   // đổi tài khoản chính, phiên s1 vẫn chạy bằng tài khoản cũ
  aisw(home, ['statusline', '--tee'], {}, msg('s1', 77)); assert.strictEqual(usageOf(home, 'b').usage, null); assert.strictEqual(usageOf(home, 'a').usage.windows[0].pct, 30);
  aisw(home, ['hook','flag'], { AISW_FLAG:'' }, JSON.stringify({session_id:'s1',error:'rate_limit'}));
  assert.strictEqual(usageOf(home,'b').limited,false);
  x = aisw(home, ['statusline', '--line'], {}, msg('s2', 5)); assert.strictEqual(x.out.trim(), 'b · tuần 5%'); assert.strictEqual(usageOf(home, 'b').usage.windows[0].pct, 5);
  aisw(home, ['statusline', '--tee'], {}, msg('s2', 100)); assert.strictEqual(usageOf(home, 'b').limited, true);
  x = aisw(home, ['statusline', '--tee'], {}, 'không phải json'); assert.deepStrictEqual([x.code, x.out, x.err], [0, 'không phải json', '']);
  // phiên chạy trong thư mục riêng của tài khoản a
  const side = path.join(home, '.claude-profiles', 'a', 'side'); w(path.join(side, '.claude.json'), { oauthAccount: { accountUuid: 'u1', emailAddress: 'a@x.vn' } });
  aisw(home, ['statusline', '--tee'], { CLAUDE_CONFIG_DIR: side }, msg('s3', 44)); assert.strictEqual(usageOf(home, 'a').usage.windows[0].pct, 44);
});

test('statusline: status line gốc vẫn chạy trong bash thật, kể cả khi file chạy của ứng dụng đã bị xoá', { skip: spawnSync('bash', ['-c', 'echo ok'], { encoding: 'utf8' }).stdout !== 'ok\n' }, () => {
  const home = mk('aisw-u6-'), f = path.join(home, '.claude', 'settings.json'); w(f, { statusLine: { type: 'command', command: 'cat; echo; echo HET' } });
  aisw(home, ['live', 'install', '--exe', '/khong/co/aisw']);
  const x = spawnSync('bash', ['-c', r(f).statusLine.command], { encoding: 'utf8', input: '{"a":1}' }); assert.strictEqual(x.stdout, '{"a":1}\nHET\n');
});

test('Codex: đọc mức đã dùng từ file phiên; phiên có trước lần chuyển tài khoản không được tính', () => {
  const home = mk('aisw-u7-'), jwt = e => 'h.' + Buffer.from(JSON.stringify({ email: e })).toString('base64url') + '.s';
  const auth = (e, id) => ({ tokens: { id_token: jwt(e), refresh_token: 'SECRET', account_id: id } }), iso = t => new Date(t * 1000).toISOString();
  w(path.join(home, '.codex', 'auth.json'), auth('c@x.vn', 'c1')); w(path.join(home, '.codex-profiles', 'c', 'auth.json'), auth('c@x.vn', 'c1')); w(path.join(home, '.codex-profiles', 'c', 'account.json'), { id: 'c1', email: 'c@x.vn' });
  const ses = (start, pct, name) => w(path.join(home, '.codex', 'sessions', '2026', '12', '30', `rollout-${name}.jsonl`), [{ timestamp: iso(start), type: 'session_meta', payload: {} }, { timestamp: iso(start + 60), type: 'event_msg', payload: { type: 'token_count', rate_limits: { limit_id: 'codex', primary: { used_percent: pct, window_minutes: 300, resets_at: T() + 5000 }, secondary: { used_percent: 3, window_minutes: 10080, resets_at: T() + 9999 } } } }].map(x => JSON.stringify(x)).join('\n') + '\n');
  ses(T() - 3000, 9, 'a');
  w(path.join(home, '.codex-profiles', 'c', '.meta.json'), { lastUsed: T() - 1000 }); assert.strictEqual(usageOf(home, 'c', 'codex').usage, null);   // phiên cũ hơn lần chuyển
  ses(T() - 500, 22, 'b');
  assert.deepStrictEqual(usageOf(home, 'c', 'codex').usage.windows.map(x => [x.key, x.pct]), [['five_hour', 22], ['seven_day', 3]]);
});

test('dự báo lúc hết limit từ nhịp dùng trực tiếp; đủ dùng thì nói đủ; ít số liệu thì im lặng', () => {
  const home = mk('aisw-u8-'); seed(home, 'a', 'u1', 'a@x.vn'); active(home, 'u1', 'a@x.vn'); const f = path.join(home, '.claude-profiles', 'a', '.usage.json'), t = T();
  const run = (hist, pct, reset) => { w(f, { source: 'live', windows: [{ key: 'seven_day', pct, resetsAt: reset, at: t, hist }] }); return usageOf(home, 'a').usage.windows[0].forecast; };
  assert.deepStrictEqual(run([[t - 3000, 50]], 53, t + 300000), { hitAt: t + 47000 });
  assert.match(aisw(home, ['usage']).out, /nhịp này thì hết khoảng \d\d:00 \d\d\/\d\d/);
  assert.deepStrictEqual(run([[t - 3000, 50]], 53, t + 20000), { hitAt: null }); assert.match(aisw(home, ['usage']).out, /đủ dùng tới lúc reset/);
  assert.strictEqual(run([[t - 3000, 52]], 53, t + 300000), null); assert.strictEqual(run([], 53, t + 300000), null);
  // ghi nối lịch sử trong cùng kỳ, làm lại khi sang kỳ mới
  const msg = (pct, reset) => JSON.stringify({ session_id: 's', rate_limits: { seven_day: { used_percentage: pct, resets_at: reset } } });
  w(f, { source: 'live', windows: [{ key: 'seven_day', pct: 50, resetsAt: t + 9000, at: t - 3000 }] });
  aisw(home, ['statusline', '--tee'], {}, msg(54, t + 9001)); assert.deepStrictEqual(r(f).windows[0].hist.map(x => x[1]), [50, 54]);
  aisw(home, ['statusline', '--tee'], {}, msg(1, t + 700000)); assert.deepStrictEqual(r(f).windows[0].hist.map(x => x[1]), [1]);
});

test('nên dùng trước: limit tuần sắp reset mà còn dư thì được ưu tiên hơn tài khoản còn nhiều %; tài khoản vừa reset coi như trống', () => {
  const home = mk('aisw-u9-'); for (const [n, i] of [['a', 1], ['b', 2], ['c', 3], ['d', 4], ['e', 5]]) seed(home, n, 'u' + i, n + (n === 'a' ? '-limit' : '') + '@x.vn'); active(home, 'u1', 'a-limit@x.vn');
  const t = T(), u = (n, pct, reset) => w(path.join(home, '.claude-profiles', n, '.usage.json'), { source: 'check', windows: [{ key: 'seven_day', pct, resetsAt: reset, at: t }] });
  u('b', 10, t + 5 * 86400); u('c', 75, t + 20 * 3600); u('d', 95, t + 3600); u('e', 99, t - 60);
  const L = aisw(home, ['list', '--json']).json.accounts; assert.deepStrictEqual(L.filter(x => x.useFirst).map(x => x.name), ['c']); assert.match(aisw(home, ['list']).out, /nên dùng trước/);
  const go = () => { const log = path.join(home, 'f.log'); fs.rmSync(log, { force: true }); aisw(home, ['limits', '--clear']); aisw(home, ['claude', 'a'], { AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-failover.js')]), FAKE_LOG: log }); return JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[1]).email; };
  assert.strictEqual(go(), 'c@x.vn'); u('c', 75, t + 3 * 86400); assert.strictEqual(go(), 'e@x.vn');   // e vừa reset: 0%
});

// ---- 0.7.4 ----
const putUsage = (home, name, wins, source = 'check', ago = 60) => w(path.join(home, '.claude-profiles', name, '.usage.json'), { source, windows: wins.map(([key, pct, inSec]) => ({ key, pct, resetsAt: T() + inSec, at: T() - ago })) });
const limitOf = (home, name) => aisw(home, ['limits', '--json']).json.limited.find(x => x.name === name);
const flagHook = (home, env = {}) => aisw(home, ['hook', 'flag'], env, JSON.stringify({ error: 'rate_limit' }));
const hours = x => (x.until - T()) / 3600;

test('khoá đúng khung đang chặn: 5 giờ đầy thì chờ 5 giờ, không chờ tuần; số thật đến sau thì kéo dấu tạm tới giờ reset', () => {
  let home = mk('aisw-v1-'); seed(home, 'a', 'u1', 'a@x.vn'); active(home, 'u1', 'a@x.vn');
  putUsage(home, 'a', [['five_hour', 100, 3600], ['seven_day', 96, 5 * 86400]]); flagHook(home); assert.ok(hours(limitOf(home, 'a')) <= 1, JSON.stringify(limitOf(home, 'a')));
  putUsage(home, 'a', [['five_hour', 100, 3600], ['seven_day', 100, 5 * 86400]]); flagHook(home); assert.ok(hours(limitOf(home, 'a')) > 100);   // cả hai đầy: chờ khung muộn nhất
  putUsage(home, 'a', [['five_hour', 96, 3600], ['seven_day', 97, 5 * 86400]]); flagHook(home); assert.ok(hours(limitOf(home, 'a')) <= 1);      // chưa chắc khung nào: lấy khung sớm nhất
  home = mk('aisw-v1b-'); seed(home, 'a', 'u1', 'a@x.vn'); active(home, 'u1', 'a@x.vn');
  w(path.join(home, '.claude-profiles', '.limits'), `a\t${T() - 600}\n`); assert.strictEqual(limitOf(home, 'a').until, null);
  aisw(home, ['statusline', '--tee'], {}, JSON.stringify({ session_id: 's', rate_limits: { seven_day: { used_percentage: 100, resets_at: T() + 3 * 86400 } } }));
  assert.ok(hours(limitOf(home, 'a')) > 70); assert.strictEqual(limitOf(home, 'a').minutes, 10);   // vẫn tính từ lúc hết limit
});

test('khung riêng một model đầy thì không khoá cả tài khoản và không bị xếp sau', () => {
  const home = mk('aisw-v2-'); for (const [n, i] of [['a', 1], ['b', 2], ['c', 3]]) seed(home, n, 'u' + i, n + (n === 'a' ? '-limit' : '') + '@x.vn'); active(home, 'u1', 'a-limit@x.vn');
  aisw(home, ['statusline', '--tee'], {}, JSON.stringify({ session_id: 's', rate_limits: { seven_day: { used_percentage: 20, resets_at: T() + 9e4 * 3 }, seven_day_opus: { used_percentage: 100, resets_at: T() + 9e4 * 3 } } }));
  assert.strictEqual(usageOf(home, 'a').limited, false);
  putUsage(home, 'b', [['seven_day', 20, 3 * 86400], ['seven_day_opus', 100, 3 * 86400]]); putUsage(home, 'c', [['seven_day', 90, 4 * 86400]]);
  const log = path.join(home, 'f.log'); aisw(home, ['claude', 'a'], { AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, 'fake-claude-failover.js')]), FAKE_LOG: log });
  assert.strictEqual(JSON.parse(fs.readFileSync(log, 'utf8').trim().split('\n')[1]).email, 'b@x.vn');
});

test('nên dùng trước: không gợi ý khi khung 5 giờ gần đầy hoặc số liệu cũ hơn một ngày', () => {
  const home = mk('aisw-v3-'); for (const [n, i] of [['a', 1], ['b', 2], ['c', 3]]) seed(home, n, 'u' + i, n + '@x.vn');
  putUsage(home, 'a', [['five_hour', 88, 9000], ['seven_day', 30, 20 * 3600]]); putUsage(home, 'b', [['seven_day', 5, 20 * 3600]], 'check', 2 * 86400); putUsage(home, 'c', [['five_hour', 20, 9000], ['seven_day', 30, 20 * 3600]]);
  assert.deepStrictEqual(aisw(home, ['usage', '--json']).json.accounts.filter(x => x.useFirst).map(x => x.name), ['c']);
});

test('đổi tài khoản rồi mở lại đúng phiên cũ (--continue): số liệu tính cho tài khoản mới; phiên cũ chưa mở lại thì vẫn không gán nhầm', () => {
  const home = mk('aisw-v4-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); active(home, 'u1', 'a@x.vn');
  const line = pct => aisw(home, ['statusline', '--line'], {}, JSON.stringify({ session_id: 's1', rate_limits: { seven_day: { used_percentage: pct, resets_at: T() + 9999 } } })).out.trim();
  const hook = source => aisw(home, ['hook', 'sync'], {}, JSON.stringify({ hook_event_name: 'SessionStart', source, session_id: 's1' }));
  assert.strictEqual(line(10), 'a · tuần 10%'); active(home, 'u2', 'b@x.vn'); assert.strictEqual(line(33), 'AI Switch');
  hook('compact'); assert.strictEqual(line(33), 'AI Switch');
  const x = hook('resume'); assert.deepStrictEqual([x.code, x.out + x.err], [0, '']); assert.strictEqual(line(33), 'b · tuần 33%');
  assert.strictEqual(usageOf(home, 'a').usage.windows[0].pct, 10);
});

test('dự báo: sắp hết trong một giờ thì không nêu mốc giờ đã qua; đang hết limit thì không dự báo nữa', () => {
  const home = mk('aisw-v5-'); seed(home, 'a', 'u1', 'a@x.vn'); const t = T(), f = path.join(home, '.claude-profiles', 'a', '.usage.json');
  const five = { key: 'five_hour', pct: 97, resetsAt: t + 14400, at: t - 10, hist: [[t - 1800, 70]] };
  w(f, { source: 'live', windows: [five] }); assert.match(aisw(home, ['usage']).out, /nhịp này thì hết trong chưa tới 1 giờ nữa/);
  w(f, { source: 'live', windows: [five, { key: 'seven_day', pct: 100, resetsAt: t + 90000, at: t }] }); assert.ok(usageOf(home, 'a').usage.windows.every(x => x.forecast === null));
});

test('mọi lý do đăng nhập của lõi đều có câu chữ ở cả hai ngôn ngữ', () => {
  const read = f => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');
  const reasons = new Set([...(read('core.js') + read('health.js')).matchAll(/state: '(?:relogin|check)', reason: '(\w+)'/g), ...(read('rust/core/src/store.rs') + read('rust/core/src/health.rs')).matchAll(/health\("(?:relogin|check)", "(\w+)"\)/g)].map(m => m[1]));
  assert.ok(reasons.has('loggedOut') && reasons.size >= 5, [...reasons].join());
  for (const k of reasons) assert.strictEqual(read('renderer/i18n.js').split(`'health.reason.${k}':`).length - 1, 2, 'thiếu câu chữ: ' + k);
});
