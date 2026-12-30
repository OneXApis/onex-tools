'use strict';
// Thư mục tạm cho test: tự xoá khi tiến trình test kết thúc, để không để rác trong %TEMP%.
const fs = require('fs');
const os = require('os');
const path = require('path');
// Các test (trừ managed.test.js tự đặt =1) viết cho chế độ chép file; macOS mặc định chế độ thư mục riêng nên phải đặt rõ để chạy được trên mọi hệ điều hành.
if (process.env.AI_SWITCH_MANAGED === undefined) process.env.AI_SWITCH_MANAGED = '0';
const made = [];
process.on('exit', () => { for (const d of made) { try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* bỏ qua */ } } });
module.exports = { mk: prefix => { const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix)); made.push(d); return d; } };
