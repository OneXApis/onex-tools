'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

let yaml = null; try { yaml = require('js-yaml'); } catch { /* chỉ có khi đã npm ci (phụ thuộc của electron-builder) */ }
const FILE = path.join(__dirname, '..', '..', '..', 'codemagic.yaml');

test('codemagic.yaml phân tích được và mỗi quy trình đủ trường bắt buộc; quy trình kiểm chứng macOS không phát hành', { skip: !yaml && 'chưa có js-yaml' }, () => {
  const d = yaml.load(fs.readFileSync(FILE, 'utf8').replace(/\r\n/g, '\n'));
  assert.ok(d && d.workflows);
  for (const [k, w] of Object.entries(d.workflows)) {
    assert.ok(w.name && w.instance_type && Array.isArray(w.scripts) && w.scripts.length, k + ': thiếu name/instance_type/scripts');
    for (const s of w.scripts) assert.ok(s.name && s.script, k + ': bước thiếu name hoặc script');
  }
  for (const k of ['ai-switch-win', 'ai-switch-mac']) {
    assert.ok(JSON.stringify(d.workflows[k]).includes('release:publish'), k + ' phải đưa file cài lên Releases');
    assert.ok(d.workflows[k].triggering.tag_patterns.some(p => p.pattern === 'ai-switch-v*'), k + ' phải kích hoạt theo thẻ ai-switch-v*');
  }
  const v = d.workflows['ai-switch-mac-verify'];
  assert.strictEqual(v.instance_type.startsWith('mac_'), true);
  assert.ok(!JSON.stringify(v).includes('release:publish') && !JSON.stringify(v).includes('GITHUB_TOKEN'), 'quy trình kiểm chứng không được phát hành hay dùng token');
  assert.ok(!v.triggering, 'quy trình kiểm chứng chỉ chạy tay');
});
