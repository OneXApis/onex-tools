'use strict';
// Nhật ký có che dữ liệu nhạy cảm. Mọi dòng đều đi qua redact() TRƯỚC khi ghi ra đĩa, nên file nhật ký (và báo cáo chẩn đoán)
// không chứa token, khoá, email đầy đủ hay đường dẫn thư mục người dùng.
const fs = require('fs');
const path = require('path');

const RULES = [
  [/sk-ant-[\w-]{6,}/g, 'sk-ant-***'],
  [/\b(?:ghp|gho|ghs|ghu|github_pat)_\w{10,}/g, '***'],
  [/eyJ[\w-]{6,}\.[\w-]{6,}\.[\w-]{3,}/g, '***jwt***'],
  [/\b(Bearer|Basic)\s+[\w.~+/=-]{10,}/gi, '$1 ***'],
  [/("?(?:access|refresh|id)[_-]?token"?\s*[:=]\s*)"?[^"\s,}]{6,}"?/gi, '$1"***"'],
  [/("?(?:api[_-]?key|secret|password|passwd|authorization|credential)s?"?\s*[:=]\s*)"?[^"\s,}]{4,}"?/gi, '$1"***"'],
  [/([\w.%+-])[\w.%+-]*@([\w-]+(?:\.[\w-]+)+)/g, '$1***@$2'],   // a***@congty.vn
  [/\b[A-Za-z0-9_-]{32,}\b/g, '***'],                           // chuỗi dài giống khoá
];

function redact(text, home) {
  let s = String(text == null ? '' : text);
  if (home && home.length > 3) for (const h of new Set([home, home.replace(/\\/g, '/'), home.replace(/\\/g, '\\\\')])) s = s.split(h).join('~');
  for (const [re, to] of RULES) s = s.replace(re, to);
  return s;
}

function createLogger({ dir, home, maxBytes = 512 * 1024, keep = 3 }) {
  const file = path.join(dir, 'ai-switch.log');
  const num = i => path.join(dir, `ai-switch.${i}.log`);
  function rotate() {
    try { if (fs.statSync(file).size < maxBytes) return; } catch { return; }
    try { fs.rmSync(num(keep), { force: true }); } catch { /* chưa có */ }
    for (let i = keep - 1; i >= 1; i--) { try { if (fs.existsSync(num(i))) fs.renameSync(num(i), num(i + 1)); } catch { /* bỏ qua */ } }
    try { fs.renameSync(file, num(1)); } catch { /* bỏ qua */ }
  }
  function write(level, msg, meta) {
    try {
      fs.mkdirSync(dir, { recursive: true }); rotate();
      let m = ''; if (meta !== undefined) { try { m = ' ' + JSON.stringify(meta); } catch { m = ' [không ghi được dữ liệu kèm theo]'; } }
      fs.appendFileSync(file, redact(`${new Date().toISOString()} ${level} ${msg}${m}`, home) + '\n');
    } catch { /* nhật ký không bao giờ được làm hỏng ứng dụng */ }
  }
  function tail(n = 200) {
    const read = f => { try { return fs.readFileSync(f, 'utf8').split('\n').filter(Boolean); } catch { return []; } };
    const lines = read(file);
    return (lines.length >= n ? lines : [...read(num(1)), ...lines]).slice(-n).map(l => redact(l, home));
  }
  return { file, info: (m, x) => write('INFO', m, x), warn: (m, x) => write('WARN', m, x), error: (m, x) => write('ERROR', m, x), tail };
}

module.exports = { redact, createLogger };
