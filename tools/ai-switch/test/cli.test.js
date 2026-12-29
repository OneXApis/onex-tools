'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { mk } = require('./tmp');

const AISW = path.join(__dirname, '..', 'bin', 'aisw.js');
function seed(home, name, id, email, days = 20) {
  const d = path.join(home, '.claude-profiles', name); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r-' + name, expiresAt: 1, refreshTokenExpiresAt: Date.now() + days * 864e5 } }));
  fs.writeFileSync(path.join(d, 'oauthAccount.json'), JSON.stringify({ accountUuid: id, emailAddress: email, planDisplayName: 'Pro' }));
  fs.writeFileSync(path.join(d, '.synced'), String(Math.floor(Date.now() / 1000)));
}
function live(home, id, email) {
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.writeFileSync(path.join(home, '.claude', '.credentials.json'), JSON.stringify({ claudeAiOauth: { accessToken: 'x', refreshToken: 'live', expiresAt: 1, refreshTokenExpiresAt: Date.now() + 25 * 864e5 } }));
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ oauthAccount: { accountUuid: id, emailAddress: email, planDisplayName: 'Pro' } }));
}
const fakeEnv = (script, extra = {}) => ({ AI_SWITCH_CLAUDE_BIN: process.execPath, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(__dirname, script)]), ...extra });
function aisw(home, args, env = {}) {
  const e = { ...process.env, AI_SWITCH_HOME: home, ...env }; for (const k of Object.keys(e)) if (/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)/.test(k)) delete e[k];
  const NATIVE = process.env.AISW_NATIVE;   // chạy cùng bộ test với bản Rust: AISW_NATIVE=<đường dẫn aisw.exe>
  const r = NATIVE ? spawnSync(NATIVE, args, { env: e, encoding: 'utf8', timeout: 60000 }) : spawnSync(process.execPath, [AISW, ...args], { env: e, encoding: 'utf8', timeout: 60000 });
  return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() };
}

test('aisw: --version, --help, lệnh không có và thiếu tham số trả mã 2 (JSON khi --json)', () => {
  const home = mk('aisw-c0-');
  assert.match(aisw(home, ['--version']).out, /^\d+\.\d+\.\d+/);
  assert.ok(aisw(home, ['--help']).out.includes('Mã thoát'));
  assert.strictEqual(aisw(home, ['khong-co']).code, 2);
  const e = aisw(home, ['use', '--json']); assert.strictEqual(e.code, 2); assert.deepStrictEqual([e.json.ok, e.json.error.code], [false, 'usage']);
  assert.strictEqual(aisw(home, ['list', '-p', 'sai']).code, 2);
});

test('aisw list/current --json: không bao giờ chứa token; sắp xếp tài khoản đang dùng lên đầu; --names', () => {
  const home = mk('aisw-c1-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); seed(home, 'c', 'u3', 'c@x.vn', 2); live(home, 'u2', 'b@x.vn');
  const r = aisw(home, ['list', '--json']); assert.strictEqual(r.code, 0);
  assert.deepStrictEqual(r.json.accounts.map(x => x.name), ['b', 'a', 'c']);
  assert.strictEqual(r.json.accounts[0].active, true); assert.strictEqual(r.json.accounts[2].state, 'check');   // c: còn 2 ngày
  assert.ok(!/r-a|r-b|refreshToken|accessToken|live/.test(r.out), 'đầu ra không được chứa token');
  assert.strictEqual(aisw(home, ['list', '--names']).out.trim(), 'b\na\nc');   // đang dùng lên đầu, rồi theo tên
  const c = aisw(home, ['current', '--json']); assert.deepStrictEqual([c.json.current.email, c.json.current.profile], ['b@x.vn', 'b']);
  assert.ok(aisw(home, ['list']).out.includes('TRẠNG THÁI'));
});

test('aisw use/save/rename/rm/trash/restore: mã thoát và kết quả đúng', () => {
  const home = mk('aisw-c2-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); live(home, 'u1', 'a@x.vn');
  assert.strictEqual(aisw(home, ['use', 'b']).code, 0);
  assert.strictEqual(aisw(home, ['current', '--json']).json.current.email, 'b@x.vn');
  assert.strictEqual(aisw(home, ['use', 'khong-co']).code, 3);
  assert.strictEqual(aisw(home, ['rename', 'a', 'a2']).code, 0);
  assert.strictEqual(aisw(home, ['rename', 'a2', 'b']).code, 1);                       // trùng tên
  assert.strictEqual(aisw(home, ['rename', 'a2', '..']).code, 2);                      // tên không hợp lệ
  const rm = aisw(home, ['rm', 'a2', '--json']); assert.strictEqual(rm.code, 0); assert.ok(rm.json.trashId);
  assert.deepStrictEqual(aisw(home, ['list', '--names']).out.trim(), 'b');
  assert.strictEqual(aisw(home, ['trash', '--json']).json.trash[0].name, 'a2');
  assert.strictEqual(aisw(home, ['restore', rm.json.trashId]).code, 0);
  assert.deepStrictEqual(aisw(home, ['list', '--names']).out.trim().split('\n'), ['b', 'a2']);   // b đang dùng nên ở đầu
  assert.strictEqual(aisw(home, ['restore', rm.json.trashId]).code, 3);                // đã khôi phục rồi
  live(home, 'u9', 'moi@x.vn'); assert.strictEqual(aisw(home, ['save', 'moi']).code, 0);
  assert.strictEqual(aisw(home, ['save', 'moi-2']).code, 1);                           // tài khoản này đã lưu
});

test('aisw sync --quiet: im lặng, tạo profile cho tài khoản mới, không lỗi khi chưa đăng nhập', () => {
  const home = mk('aisw-c3-');
  const none = aisw(home, ['sync', '--quiet']); assert.strictEqual(none.code, 0); assert.strictEqual(none.out.trim(), '');
  live(home, 'u5', 'nam@x.vn'); const r = aisw(home, ['sync', '--json']);
  assert.deepStrictEqual([r.code, r.json.action, r.json.profile], [0, 'created', 'nam']);
});

test('aisw run: dùng thư mục cấu hình RIÊNG, không đổi tài khoản chính, truyền đối số sau --, giữ mã thoát, bỏ khoá API, chép ngược token xoay', () => {
  const home = mk('aisw-c4-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'b', 'u2', 'b@x.vn'); live(home, 'u1', 'a@x.vn');
  const wd = mk('aisw-c4w-');
  const r = aisw(home, ['run', 'b', '--dir', wd, '--', '-p', 'xin chao', '--flag'], fakeEnv('fake-cli-echo.js', { FAKE_EXIT: '7', ANTHROPIC_API_KEY: 'sk-bi-mat', FAKE_ROTATE: '1' }));
  assert.strictEqual(r.code, 7, 'mã thoát của CLI phải được giữ: ' + r.err);
  const info = JSON.parse(r.out.trim().split('\n').pop());
  assert.strictEqual(info.configDir, path.join(home, '.claude-profiles', 'b', 'side'));
  assert.strictEqual(fs.realpathSync(info.cwd), fs.realpathSync(wd));
  assert.deepStrictEqual(info.args, ['-p', 'xin chao', '--flag']);
  assert.strictEqual(aisw(home, ['current', '--json']).json.current.email, 'a@x.vn', 'tài khoản chính không được đổi');
  assert.ok(fs.readFileSync(path.join(home, '.claude-profiles', 'b', 'credentials.json'), 'utf8').includes('DA-XOAY'), 'token xoay phải được chép ngược về profile');
  assert.strictEqual(aisw(home, ['run', 'khong-co'], fakeEnv('fake-cli-echo.js')).code, 3);
  assert.strictEqual(aisw(home, ['run', 'b', '--dir', path.join(wd, 'khong-co')], fakeEnv('fake-cli-echo.js')).code, 2);
  assert.strictEqual(aisw(home, ['run', 'b'], { AI_SWITCH_CLAUDE_BIN: path.join(home, 'khong-co.exe') }).code, 3);
});

test('aisw login: đăng nhập trong terminal vào thư mục tạm, tự đặt tên từ email, không đụng tài khoản chính, dọn thư mục tạm', () => {
  const home = mk('aisw-c5-'); live(home, 'u1', 'chinh@x.vn');
  const r = aisw(home, ['login', '--json'], fakeEnv('fake-claude-login.js')); assert.strictEqual(r.code, 0, r.err + r.out);
  assert.deepStrictEqual([r.json.profile, r.json.email], ['moi.dang.nhap', 'moi.dang.nhap@congty.vn']);
  assert.strictEqual(aisw(home, ['current', '--json']).json.current.email, 'chinh@x.vn');
  const pend = path.join(home, '.claude-profiles', '.pending'); assert.deepStrictEqual(fs.existsSync(pend) ? fs.readdirSync(pend) : [], []);
  assert.strictEqual(aisw(home, ['login'], fakeEnv('fake-claude-login.js')).code, 1, 'đăng nhập lại cùng tài khoản phải bị từ chối');
  const named = aisw(home, ['login', '--name', 'cong-ty'], fakeEnv('fake-claude-login.js', { FAKE_EMAIL: 'khac@x.vn' })); assert.strictEqual(named.code, 0);
  assert.ok(aisw(home, ['list', '--names']).out.includes('cong-ty'));
  assert.strictEqual(aisw(home, ['login'], fakeEnv('fake-claude-login.js', { FAKE_LOGIN_FAIL: '1' })).code, 1);
  assert.strictEqual(aisw(home, ['login', '-p', 'gemini']).code, 2);
});

test('aisw health: mã thoát 0 khi ổn, 4 khi cần đăng nhập lại, 2 với Codex; doctor và completions chạy được', () => {
  const home = mk('aisw-c6-'); seed(home, 'a', 'u1', 'a@x.vn'); seed(home, 'tu-choi', 'u2', 'reject@x.vn'); live(home, 'u1', 'a@x.vn');
  const env = fakeEnv('fake-claude.js');
  assert.strictEqual(aisw(home, ['health', 'a'], env).code, 0);
  const bad = aisw(home, ['health', 'tu-choi', '--json'], env); assert.strictEqual(bad.code, 4); assert.strictEqual(bad.json.results[0].state, 'relogin');
  assert.strictEqual(aisw(home, ['health', '--all', '--json'], env).code, 4);
  assert.strictEqual(aisw(home, ['health', 'a', '-p', 'codex'], env).code, 2);
  const d = aisw(home, ['doctor', '--json'], env); assert.strictEqual(d.code, 0); assert.strictEqual(d.json.providers.length, 3);
  for (const sh of ['bash', 'zsh', 'fish', 'powershell']) { const c = aisw(home, ['completions', sh]); assert.strictEqual(c.code, 0, sh); assert.ok(c.out.includes('aisw list --names'), sh); }
  assert.strictEqual(aisw(home, ['completions', 'csh']).code, 2);
});

test('aisw doctor: đọc được phiên bản CLI kể cả khi trong PATH có file không đuôi lẫn .cmd (Windows) hoặc script thường', () => {
  const home = mk('aisw-c7-'), bin = mk('aisw-c7b-');
  if (process.platform === 'win32') {
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "SAI: file không đuôi không chạy được"\n');   // giống npm: có cả file không đuôi
    fs.writeFileSync(path.join(bin, 'claude.cmd'), '@echo off\r\necho 9.9.9 (Claude Code)\r\n');
  } else {
    fs.writeFileSync(path.join(bin, 'claude'), '#!/bin/sh\necho "9.9.9 (Claude Code)"\n', { mode: 0o755 });
  }
  const r = aisw(home, ['doctor', '--json'], { PATH: bin + path.delimiter + process.env.PATH });
  const c = r.json.providers.find(x => x.provider === 'claude');
  assert.strictEqual(c.version, '9.9.9 (Claude Code)');
});
