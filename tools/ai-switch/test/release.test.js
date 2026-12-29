'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { check } = require('../scripts/check-release');

const CL = '# Nhật ký\n\n## 0.2.0 - 2026-12-29\n- x\n\n## 0.1.0\n- y\n';

test('check-release: đạt khi thẻ khớp phiên bản và CHANGELOG có mục', () => {
  assert.deepStrictEqual(check({ version: '0.2.0', tag: 'ai-switch-v0.2.0', changelog: CL }), []);
  assert.deepStrictEqual(check({ version: '0.2.0', tag: '', changelog: CL }), []);
  assert.deepStrictEqual(check({ version: '0.1.0', tag: 'ai-switch-v0.1.0', changelog: CL }), []);
});

test('check-release: bắt thẻ sai dạng, thẻ lệch phiên bản, thiếu mục CHANGELOG, phiên bản sai dạng', () => {
  assert.match(check({ version: '0.2.0', tag: 'v0.2.0', changelog: CL })[0], /không đúng dạng/);
  assert.match(check({ version: '0.2.0', tag: 'ai-switch-v0.3.0', changelog: CL })[0], /không khớp/);
  assert.match(check({ version: '0.3.0', tag: 'ai-switch-v0.3.0', changelog: CL })[0], /chưa có mục "## 0\.3\.0"/);
  assert.match(check({ version: '0.20', tag: '', changelog: CL })[0], /không đúng dạng x\.y\.z/);
  assert.match(check({ version: '0.2.0', tag: '', changelog: '## 0.2.01\n' })[0], /chưa có mục/);   // 0.2.01 không phải 0.2.0
});

test('phiên bản hiện tại trong package.json và CHANGELOG.md của repo khớp nhau', () => {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  assert.deepStrictEqual(check({ version: pkg.version, tag: '', changelog: fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8') }), []);
});
