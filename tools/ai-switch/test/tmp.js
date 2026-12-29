'use strict';
// Thư mục tạm cho test: tự xoá khi tiến trình test kết thúc, để không để rác trong %TEMP%.
const fs = require('fs');
const os = require('os');
const path = require('path');
const made = [];
process.on('exit', () => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* bỏ qua */ } } });
module.exports = { mk: prefix => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; } };
