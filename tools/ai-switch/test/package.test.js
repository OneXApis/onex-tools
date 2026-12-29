'use strict';
// Bản chạy từ mã nguồn không phát hiện được file thiếu trong gói cài. Test này chặn đúng lỗi đó:
// mọi require('./x') ở thư mục gốc phải nằm trong build.files của electron-builder.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const files = pkg.build.files;
const covered = name => files.includes('*.js') || files.includes(name + '.js') || files.includes(name);

test('mọi module cục bộ được require ở thư mục gốc đều có trong gói cài', () => {
  const rootJs = fs.readdirSync(root).filter(f => f.endsWith('.js'));
  const missing = [];
  for (const f of rootJs) {
    for (const m of fs.readFileSync(path.join(root, f), 'utf8').matchAll(/require\('\.\/([\w-]+)'\)/g)) {
      if (!fs.existsSync(path.join(root, m[1] + '.js'))) missing.push(`${f}: không có file ${m[1]}.js`);
      else if (!covered(m[1])) missing.push(`${f}: ${m[1]}.js không nằm trong build.files`);
    }
  }
  assert.deepStrictEqual(missing, []);
});

test('mọi file trong renderer được nạp bằng thẻ script/link đều nằm trong gói cài (renderer/**/*)', () => {
  assert.ok(files.includes('renderer/**/*'));
  const html = fs.readFileSync(path.join(root, 'renderer', 'index.html'), 'utf8');
  for (const m of html.matchAll(/(?:src|href)="([^"#]+\.(?:js|css))"/g)) assert.ok(fs.existsSync(path.join(root, 'renderer', m[1])), 'thiếu ' + m[1]);
});

test('ảnh logo của giao diện (assets/icon.svg) và icon cửa sổ (assets/icon.png) nằm trong gói cài', () => {
  assert.ok(files.includes('assets/icon.svg') && files.includes('assets/icon.png'));
  assert.ok(fs.existsSync(path.join(root, 'assets', 'icon.svg')) && fs.existsSync(path.join(root, 'assets', 'icon.png')));
});
