'use strict';
// Tự kiểm tra bản ĐÓNG GÓI: chạy file thực thi với dữ liệu giả, chụp cửa sổ và đọc lại giao diện.
// Chặn lỗi mà chạy từ mã nguồn không thấy (ví dụ thiếu file trong gói cài làm ứng dụng chết ngay khi mở).
// Dùng: node scripts/smoke.js [đường dẫn tới file chạy]   (mặc định theo hệ điều hành, trong dist/)
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
function defaultExe() {
  if (process.platform === 'win32') return path.join(root, 'dist', 'win-unpacked', 'AI Switch.exe');
  if (process.platform === 'darwin') {
    for (const d of fs.existsSync(path.join(root, 'dist')) ? fs.readdirSync(path.join(root, 'dist')) : []) { const p = path.join(root, 'dist', d, 'AI Switch.app', 'Contents', 'MacOS', 'AI Switch'); if (fs.existsSync(p)) return p; }
  }
  return path.join(root, 'dist', 'linux-unpacked', 'ai-switch');
}
const fail = m => { console.error('SMOKE THẤT BẠI: ' + m); process.exitCode = 1; };

const tauriDefault = process.argv.includes('--tauri');   // dùng file chạy của bản Tauri vừa dựng (rust/target/release/ai-switch[.exe]) và bỏ qua kiểm tra ảnh
const noImage = process.argv.includes('--no-image') || tauriDefault;   // bản Tauri không có API chụp cửa sổ: bỏ qua kiểm tra ảnh, vẫn kiểm tra giao diện qua DOM
const exe = process.argv.slice(2).find(a => !a.startsWith('--')) || (tauriDefault ? path.join(root, 'rust', 'target', 'release', process.platform === 'win32' ? 'ai-switch.exe' : 'ai-switch') : defaultExe());
if (!fs.existsSync(exe)) { fail('không thấy file chạy: ' + exe + ' (hãy dựng bộ cài trước)'); return; }

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'aisw-smoke-'));
try {
  const w = (f, o) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, JSON.stringify(o)); };
  const cred = { claudeAiOauth: { accessToken: 'x', refreshToken: 'r', expiresAt: Date.now() - 1000, refreshTokenExpiresAt: Date.now() + 20 * 864e5 } };
  const now = Math.floor(Date.now() / 1000);
  for (const [n, uuid, email] of [['cong-ty', 'u1', 'minh@congty.vn'], ['ca-nhan', 'u2', 'ca.nhan@gmail.com']]) {
    const d = path.join(home, '.claude-profiles', n);
    w(path.join(d, 'credentials.json'), cred); w(path.join(d, 'oauthAccount.json'), { accountUuid: uuid, emailAddress: email, planDisplayName: 'Pro' });
    fs.writeFileSync(path.join(d, '.synced'), String(now));
  }
  w(path.join(home, '.claude', '.credentials.json'), cred);
  w(path.join(home, '.claude.json'), { oauthAccount: { accountUuid: 'u1', emailAddress: 'minh@congty.vn', planDisplayName: 'Pro' } });

  const shot = path.join(home, 'shot.png');
  const probe = "new Promise(r => setTimeout(() => r(JSON.stringify({ title: document.title, h1: document.getElementById('pageTitle').textContent, rows: document.querySelectorAll('.acct').length, names: [...document.querySelectorAll('.acct .name')].map(n => n.textContent), add: !!document.getElementById('btnAdd') && !document.getElementById('btnAdd').hidden, lang: document.documentElement.lang })), 800))";
  const t0 = Date.now();
  const r = spawnSync(exe, [], {
    timeout: 45000, windowsHide: true,
    env: { ...process.env, AI_SWITCH_MANAGED: '0', AI_SWITCH_ALLOW_TEST_HOOKS: '1', AI_SWITCH_HOME: home, AI_SWITCH_SHOT: shot, AI_SWITCH_NO_TERMINAL: '1', AI_SWITCH_THEME: 'dark', AI_SWITCH_W: '1000', AI_SWITCH_H: '700', AI_SWITCH_EVAL: probe },
  });
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (r.error) { fail(`không chạy được / quá thời gian (${r.error.code || r.error.message}). Nếu quá thời gian, nhiều khả năng ứng dụng chết ngay khi mở (thiếu file trong gói?)`); return; }
  if (r.status !== 0) { fail('thoát với mã ' + r.status); return; }
  if (!noImage && (!fs.existsSync(shot) || fs.statSync(shot).size < 8000)) { fail('không có ảnh chụp cửa sổ hoặc ảnh quá nhỏ (cửa sổ không vẽ được)'); return; }
  let p; try { p = JSON.parse(fs.readFileSync(shot + '.txt', 'utf8')); } catch { fail('không đọc được kết quả kiểm tra giao diện'); return; }
  const problems = [];
  if (p.title !== 'AI Switch') problems.push('tiêu đề cửa sổ: ' + p.title);
  if (p.h1 !== 'Claude Code') problems.push('tiêu đề trang: ' + p.h1);
  if (p.rows !== 2) problems.push('số dòng tài khoản: ' + p.rows + ' (cần 2)');
  for (const n of ['cong-ty', 'ca-nhan']) if (!p.names.includes(n)) problems.push('thiếu tài khoản ' + n);
  if (!p.add) problems.push('không thấy nút Thêm tài khoản');
  const logFile = ['.electron-data', '.app-data'].map(d => path.join(home, d, 'logs', 'ai-switch.log')).find(f => fs.existsSync(f)) || path.join(home, '.electron-data', 'logs', 'ai-switch.log');
  if (!fs.existsSync(logFile) || !fs.readFileSync(logFile, 'utf8').includes('khởi động')) problems.push('không có dòng "khởi động" trong nhật ký');
  if (/accessToken|refreshToken|sk-ant/.test(fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '')) problems.push('nhật ký chứa token');
  if (problems.length) { fail(problems.join('; ')); return; }
  console.log(`SMOKE ĐẠT: ${path.basename(exe)} mở trong ${secs}s, hiện đúng ${p.rows} tài khoản (${p.names.join(', ')}), nhật ký được ghi và không chứa token.`);
} finally {
  try { fs.rmSync(home, { recursive: true, force: true }); } catch { /* bỏ qua */ }
}
