'use strict';
// Kiểm thử giao diện đi qua TỪNG NÚT trong ứng dụng thật (dữ liệu giả, CLI giả, không đụng tài khoản thật).
// Dùng: node scripts/e2e.js [--exe <file chạy>] [--app <thư mục ứng dụng>] [--only <kịch bản>]
//   Mặc định: bản đóng gói dist/win-unpacked (hoặc .app trên macOS); nếu không có thì dùng electron trong node_modules.
// Kịch bản nằm ở test/e2e/flows.js. Cần màn hình (cửa sổ ẩn nhưng vẫn dựng giao diện). Không thuộc `npm test` vì cần Electron.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const arg = n => { const i = process.argv.indexOf('--' + n); return i > 0 ? process.argv[i + 1] : null; };
function defaultExe() {
  const packaged = process.platform === 'win32' ? path.join(root, 'dist', 'win-unpacked', 'AI Switch.exe') : null;
  if (packaged && fs.existsSync(packaged)) return { exe: packaged, args: [] };
  try { const e = require('electron'); if (typeof e === 'string' && fs.existsSync(e)) return { exe: e, args: [root] }; } catch { /* chưa cài electron */ }
  return null;
}
const chosen = arg('exe') ? { exe: arg('exe'), args: arg('app') ? [arg('app')] : (/electron(\.exe)?$/i.test(arg('exe')) ? [root] : []) } : defaultExe();
if (!chosen || !fs.existsSync(chosen.exe)) { console.error('Không thấy file chạy. Hãy dựng bộ cài (npm run dist:win) hoặc truyền --exe.'); process.exit(2); }

const flowsSrc = fs.readFileSync(path.join(root, 'test', 'e2e', 'flows.js'), 'utf8');
const nodeBin = process.execPath;
const SCEN = {
  main: { env: { AI_SWITCH_CLAUDE_BIN: nodeBin, AI_SWITCH_CLAUDE_BASEARGS: JSON.stringify([path.join(root, 'test', 'fake-claude.js')]) } },
  addnew: { env: { AI_SWITCH_FAKE_LOGIN: 'moi@congty.vn', AI_SWITCH_FAKE_UUID: 'new-1' } },
  reloginOk: { env: { AI_SWITCH_FAKE_LOGIN: 'het.han@congty.vn', AI_SWITCH_FAKE_UUID: 'u3' } },
  reloginWrong: { env: { AI_SWITCH_FAKE_LOGIN: 'nguoi.la@x.vn', AI_SWITCH_FAKE_UUID: 'zzz' } },
  remote: { env: { AI_SWITCH_REMOTE_FAKE: path.join(root, 'test', 'fake-claude-remote.js') } },
  chrome: { env: {} },
};

function seed(home) {
  const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
  const now = Math.floor(Date.now() / 1000);
  const cred = days => ({ claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000, refreshTokenExpiresAt: Date.now() + days * 864e5 } });
  const profiles = [
    ['cong-ty', 'u1', 'minh@congty.vn', 'Max', 24, 0], ['ca-nhan', 'u2', 'ca.nhan@gmail.com', 'Pro', 20, 5 * 86400],
    ['het-han', 'u3', 'het.han@congty.vn', 'Pro', -1, 40 * 86400], ['sap-het', 'u4', 'sap.het@congty.vn', 'Pro', 2, 25 * 86400],
    ['khong-refresh', 'u5', 'khong.refresh@congty.vn', 'Pro', null, 19 * 86400], ['them-1', 'u6', 'them@congty.vn', 'Pro', 20, 2 * 86400],
    ['trung-lap', 'u1', 'minh@congty.vn', 'Max', 24, 9 * 86400],
  ];
  for (const [n, id, email, plan, days, age] of profiles) {
    const d = path.join(home, '.claude-profiles', n);
    w(path.join(d, 'credentials.json'), days == null ? { claudeAiOauth: { accessToken: 'x' } } : cred(days));
    w(path.join(d, 'oauthAccount.json'), { accountUuid: id, emailAddress: email, planDisplayName: plan });
    fs.writeFileSync(path.join(d, '.synced'), String(now - age));
  }
  w(path.join(home, '.claude', '.credentials.json'), cred(24));
  w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: 'u1', emailAddress: 'minh@congty.vn', planDisplayName: 'Max' } });
}

let failed = 0, total = 0;
const only = arg('only');
for (const [name, sc] of Object.entries(SCEN)) {
  if (only && only !== name) continue;
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aisw-e2e-'));
  try {
    seed(home);
    const shot = path.join(home, 'out.png');
    const src = '(function(){' + flowsSrc.replace("'__FLOW__'", JSON.stringify(name)) + '})()';
    const env = { ...process.env, AI_SWITCH_ALLOW_TEST_HOOKS: '1', AI_SWITCH_HOME: home, AI_SWITCH_SHOT: shot, AI_SWITCH_NO_TERMINAL: '1', AI_SWITCH_W: '1000', AI_SWITCH_H: '760', AI_SWITCH_EVAL: src, ...sc.env };
    delete env.ELECTRON_RUN_AS_NODE;
    for (const k of Object.keys(env)) if (/^(ANTHROPIC_|CLAUDE_CODE_OAUTH)/.test(k)) delete env[k];
    // Chạy tối đa 2 lần: lần đầu sau khi dựng có thể chậm vì quét virus, hoặc máy đang bận. Lỗi chuẩn của ứng dụng được ghi để chẩn đoán.
    let res = null, r = null, attempt = 0;
    while (!Array.isArray(res) && attempt < 2) {
      attempt++; fs.rmSync(shot + '.txt', { force: true });
      const errFd = fs.openSync(path.join(home, 'stderr.txt'), 'w');
      r = spawnSync(chosen.exe, chosen.args, { env, timeout: 240000, windowsHide: true, stdio: ['ignore', 'ignore', errFd] });
      fs.closeSync(errFd);
      try { res = JSON.parse(fs.readFileSync(shot + '.txt', 'utf8')); } catch { /* không có kết quả */ }
      if (!Array.isArray(res) && attempt < 2) console.log('  (' + name + ': không có kết quả ở lần 1, mã thoát ' + r.status + ', thử lại)');
    }
    console.log('\n== ' + name);
    if (!Array.isArray(res)) { let se = ''; try { se = fs.readFileSync(path.join(home, 'stderr.txt'), 'utf8').trim().split('\n').slice(-3).join(' | ').slice(0, 300); } catch { /* không có */ } console.log('  KHÔNG CÓ KẾT QUẢ sau 2 lần (mã thoát ' + r.status + ')' + (se ? ' lỗi: ' + se : '')); failed++; total++; continue; }
    for (const s of res) { total++; if (!s.ok) failed++; console.log('  ' + (s.ok ? 'ĐẠT ' : 'HỎNG ') + s.n + (s.x && !s.ok ? '  → ' + s.x : '')); }
  } finally { try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* dọn sau */ } }
}
console.log('\n' + (total - failed) + '/' + total + ' bước đạt' + (failed ? ', ' + failed + ' HỎNG' : ''));
process.exitCode = failed ? 1 : 0;
