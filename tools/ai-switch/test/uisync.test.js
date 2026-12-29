'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeUiSync } = require('../uisync');

const mk = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aiui-'));
const w = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

test('xuất rồi nhập sang máy khác: viết lại đường dẫn home, không mang dữ liệu ticket/token', () => {
  const a = mk(), b = mk();
  const A = a.replace(/\\/g, '/');
  w(path.join(a, '.claude', 'statusline.js'), `const f='${A}/.claude/panel-status.json'`);
  w(path.join(a, '.claude', 'mods', 'status-panel', 'hooks', 'register.tsx'), `const FILE='${A}/.claude/panel-status.json'`);
  w(path.join(a, '.claude', 'mods', 'status-panel', '.claude-plugin', 'plugin.json'), '{"name":"status-panel"}');
  w(path.join(a, '.claude', 'mods', 'status-panel', '.claude-plugin', 'types', 'big.d.ts'), 'x'.repeat(100));
  w(path.join(a, '.claude', 'panel-status.json'), '{"tickets":[{"id":"EOS-1"}]}');
  w(path.join(a, '.claude', '.credentials.json'), 'TOKEN');
  w(path.join(a, '.claude', 'settings.json'), '{"theme":"dark-daltonized","env":{"SECRET":"s3"}}');
  const out = makeUiSync(a).exportBundle();
  const text = JSON.stringify(out);
  for (const bad of ['EOS-1', 'TOKEN', 's3', 'big.d.ts']) assert.ok(!text.includes(bad), 'lộ ' + bad);
  assert.ok(text.includes('%HOME%/.claude/panel-status.json'));
  assert.strictEqual(out.theme, 'dark-daltonized');

  const ui = makeUiSync(b);
  assert.deepStrictEqual(ui.plan(out).files.sort(), ['mods/status-panel/.claude-plugin/plugin.json', 'mods/status-panel/hooks/register.tsx', 'statusline.js']);
  w(path.join(b, '.claude', 'settings.json'), '{"keep":1}');
  const r = ui.importBundle(out, { setStatusLine: true });
  const B = b.replace(/\\/g, '/');
  assert.ok(fs.readFileSync(path.join(b, '.claude', 'statusline.js'), 'utf8').includes(B + '/.claude/panel-status.json'));
  const s = JSON.parse(fs.readFileSync(path.join(b, '.claude', 'settings.json'), 'utf8'));
  assert.strictEqual(s.keep, 1); assert.strictEqual(s.theme, 'dark-daltonized'); assert.ok(s.statusLine.command.includes('statusline.js'));
  assert.ok(r.statusLineSet);
});

test('không ghi đè statusLine đã có, và sao lưu file bị đổi', () => {
  const a = mk(), b = mk();
  w(path.join(a, '.claude', 'statusline.js'), 'new');
  const out = makeUiSync(a).exportBundle();
  w(path.join(b, '.claude', 'statusline.js'), 'old');
  w(path.join(b, '.claude', 'settings.json'), '{"statusLine":{"type":"command","command":"smooth"}}');
  makeUiSync(b).importBundle(out, { setStatusLine: true });
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(b, '.claude', 'settings.json'), 'utf8')).statusLine.command, 'smooth');
  assert.ok(fs.readdirSync(path.join(b, '.claude')).some(f => f.startsWith('statusline.js.bak-')));
});

test('từ chối file độc hại: đường dẫn lạ, traversal, kiểu sai', () => {
  const ui = makeUiSync(mk());
  const bad = files => ({ kind: 'ai-switch-ui', version: 1, theme: null, files });
  for (const f of [{ '../evil.js': 'x' }, { 'mods/status-panel/../../x.js': 'x' }, { 'settings.json': '{}' }, { '.credentials.json': 'x' }, { 'statusline.js': 5 }])
    assert.throws(() => ui.importBundle(bad(f)), /không được phép|không hợp lệ|Đường dẫn/);
  assert.throws(() => ui.importBundle({ kind: 'khac' }), /hợp lệ/);
  assert.throws(() => ui.importBundle({ kind: 'ai-switch-ui', version: 1, theme: 'a b;rm', files: {} }), /Theme/);
});
