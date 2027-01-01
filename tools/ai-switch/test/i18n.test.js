'use strict';
// Hai ngôn ngữ phải cùng bộ khoá và cùng tham số; mọi mã lỗi trong core/uisync/main có bản dịch.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', 'renderer', 'i18n.js'), 'utf8').replace(/\r\n/g, '\n');   // checkout kiểu Windows có thể là CRLF
const DICT = eval('(' + src.match(/const DICT = (\{[\s\S]*?\n\});\nconst PREFS_KEY/)[1] + ')');
const ph = s => (s.match(/\{\w+\}/g) || []).sort().join();

test('vi và en cùng bộ khoá', () => {
  assert.deepStrictEqual(Object.keys(DICT.vi).sort(), Object.keys(DICT.en).sort());
});
test('vi và en cùng tham số {x}', () => {
  for (const k of Object.keys(DICT.vi)) assert.strictEqual(ph(DICT.en[k]), ph(DICT.vi[k]), 'lệch tham số: ' + k);
});
test('không có bản dịch rỗng', () => {
  for (const l of ['vi', 'en']) for (const [k, v] of Object.entries(DICT[l])) assert.ok(v.trim(), `${l}:${k} rỗng`);
});
test('mọi mã lỗi fail(...) đều có err.<mã> trong cả hai ngôn ngữ', () => {
  const codes = new Set();
  for (const f of ['core.js', 'uisync.js', 'main.js']) {
    for (const m of fs.readFileSync(path.join(__dirname, '..', f), 'utf8').matchAll(/fail\('(\w+)'/g)) codes.add(m[1]);
  }
  assert.ok(codes.size >= 15);
  for (const c of codes) for (const l of ['vi', 'en']) assert.ok(DICT[l]['err.' + c], `thiếu err.${c} (${l})`);
});
test('mọi khoá t(...) và data-i18n trong giao diện đều tồn tại', () => {
  const files = ['app.js', 'projects.js', 'index.html'].map(f => fs.readFileSync(path.join(__dirname, '..', 'renderer', f), 'utf8')).join('\n');
  const used = new Set([...files.matchAll(/\bt\('([\w.]+)'/g)].map(m => m[1]));
  for (const m of files.matchAll(/data-i18n(?:-attr)?="([^"]+)"/g)) for (const part of m[1].split(';')) used.add(part.includes(':') ? part.split(':')[1] : part);
  for (const k of used) if (!/^(err|login\.steps)\.$/.test(k) && !k.endsWith('.')) assert.ok(DICT.vi[k], 'thiếu khoá ' + k);
});
