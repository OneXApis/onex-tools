'use strict';
// Lỗi có mã + tham số: giao diện dịch theo mã, message tiếng Việt giữ làm mặc định.
function fail(code, message, params = {}) { const e = new Error(message); e.code = code; e.params = params; return e; }
module.exports = { fail };
