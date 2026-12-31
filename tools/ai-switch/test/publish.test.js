'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const tmp = require('./tmp');
const { publish, buildNotes, changelogSection, collectFiles } = require('../scripts/publish-release');

const CL = '# Nhật ký\n\n## 0.2.0 - 2026-12-29\n\n### Thêm\n- A\n- B\n\n## 0.1.0\n- cũ\n';
const TOKEN = 'ghp_SuperSecretTokenValue1234567890';

// GitHub giả: ghi lại mọi lời gọi, trả theo kịch bản.
function fakeGitHub({ existing = null, failOn = null } = {}) {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ method: init.method, url, headers: init.headers, body: init.body });
    const id = x => ({ ok: true, status: 200, json: async () => x });
    if (failOn && failOn(init.method, url)) return { ok: false, status: 500, json: async () => ({ message: 'chi tiết nội bộ ' + TOKEN }) };
    if (init.method === 'GET') return existing ? id(existing) : { ok: false, status: 404, json: async () => ({}) };
    if (init.method === 'POST' && url.includes('/releases?') === false && url.endsWith('/releases')) return id({ id: 77, assets: [] });
    return id({});
  };
  return { fetch, calls };
}
const f = (name, text) => ({ name, data: Buffer.from(text), sha256: crypto.createHash('sha256').update(text).digest('hex') });

test('changelogSection: lấy đúng mục của phiên bản, không lẫn mục khác', () => {
  assert.strictEqual(changelogSection(CL, '0.2.0'), '### Thêm\n- A\n- B');
  assert.strictEqual(changelogSection(CL, '0.1.0'), '- cũ');
  assert.strictEqual(changelogSection(CL, '0.3.0'), '');
  assert.strictEqual(changelogSection(CL, '0.2'), '');
});

test('buildNotes: có CHANGELOG, hướng dẫn cài, cảnh báo chưa ký số và trỏ tới file SHA256 theo hệ điều hành', () => {
  const n = buildNotes({ version: '0.2.0', changelog: CL });
  for (const s of ['# AI Switch 0.2.0', '- A', 'Thông tin thêm → Vẫn chạy', 'chưa ký số', 'SHA256SUMS-windows.txt', 'SHA256SUMS-macos.txt']) assert.ok(n.includes(s), 'thiếu: ' + s);
  assert.ok(!n.includes('- cũ'));
});

test('publish: chưa có release thì tạo (tiền phát hành), tải file, token chỉ nằm trong tiêu đề Authorization', async () => {
  const gh = fakeGitHub();
  const r = await publish({ repo: 'OneXApis/onex-tools', tag: 'ai-switch-v0.2.0', token: TOKEN, files: [f('a.exe', 'AAA'), f('SHA256SUMS-windows.txt', 'sums')], notes: { title: 'AI Switch 0.2.0', body: 'ghi chú' }, fetch: gh.fetch });
  assert.deepStrictEqual([r.created, r.uploaded], [true, ['a.exe', 'SHA256SUMS-windows.txt']]);
  const create = gh.calls.find(c => c.method === 'POST' && c.url.endsWith('/releases'));
  assert.deepStrictEqual([JSON.parse(create.body).tag_name, JSON.parse(create.body).prerelease, JSON.parse(create.body).draft], ['ai-switch-v0.2.0', true, false]);
  const ups = gh.calls.filter(c => c.url.includes('uploads.github.com'));
  assert.deepStrictEqual(ups.map(u => decodeURIComponent(u.url.split('name=')[1])), ['a.exe', 'SHA256SUMS-windows.txt']);
  assert.ok(ups.every(u => u.url.includes('/releases/77/assets') && u.headers['Content-Type'] === 'application/octet-stream'));
  for (const c of gh.calls) {
    assert.strictEqual(c.headers.Authorization, 'Bearer ' + TOKEN);
    assert.ok(!c.url.includes('SuperSecret') && !String(c.body && c.body.toString && c.body.toString()).includes('SuperSecret'), 'token lọt vào URL hoặc nội dung');
  }
});

test('publish: release đã có thì bổ sung (macOS thêm vào release của Windows), xoá file trùng tên trước khi tải lại', async () => {
  const gh = fakeGitHub({ existing: { id: 5, assets: [{ id: 901, name: 'a.exe' }, { id: 902, name: 'khac.dmg' }] } });
  const r = await publish({ repo: 'o/r', tag: 'ai-switch-v0.2.0', token: TOKEN, files: [f('a.exe', 'AAA'), f('b.dmg', 'BBB')], notes: { title: 't', body: 'b' }, fetch: gh.fetch });
  assert.deepStrictEqual([r.created, r.releaseId], [false, 5]);
  assert.ok(!gh.calls.some(c => c.method === 'POST' && c.url.endsWith('/releases')), 'không được tạo release mới');
  const del = gh.calls.filter(c => c.method === 'DELETE');
  assert.deepStrictEqual(del.map(d => d.url.split('/').pop()), ['901']);   // chỉ xoá a.exe trùng tên, giữ khac.dmg
  const order = gh.calls.map(c => c.method + (c.url.includes('name=') ? ':' + decodeURIComponent(c.url.split('name=')[1]) : ''));
  assert.ok(order.indexOf('DELETE') < order.indexOf('POST:a.exe'), 'phải xoá bản cũ trước khi tải lại');
});

test('publish: lỗi HTTP bị báo nhưng thông báo KHÔNG chứa token hay nội dung phản hồi; thiếu token bị từ chối', async () => {
  const gh = fakeGitHub({ failOn: (m, u) => u.includes('uploads.github.com') });
  await assert.rejects(publish({ repo: 'o/r', tag: 't', token: TOKEN, files: [f('a.exe', 'A')], notes: { title: 't', body: 'b' }, fetch: gh.fetch }), e => {
    assert.match(e.message, /HTTP 500/); assert.ok(!e.message.includes('SuperSecret') && !e.message.includes('chi tiết nội bộ')); return true;
  });
  await assert.rejects(publish({ repo: 'o/r', tag: 't', token: '', files: [], notes: {}, fetch: async () => {} }), /thiếu token/);
});

test('collectFiles: chỉ lấy file cài, tính SHA256; scripts/publish-release.js chạy không token thì bỏ qua và thoát 0', () => {
  const dir = tmp.mk('aisw-pub-');
  for (const n of ['AI-Switch-Setup-0.2.0.exe', 'AI-Switch-0.2.0-universal.dmg', 'AI-Switch-0.2.0-universal.zip', 'AI-Switch-Setup-0.2.0.exe.blockmap', 'aisw-0.2.0-x64.exe', 'aisw-0.2.0-linux-arm64', 'AI-Switch-0.2.0-linux-x64.deb', 'app-de-ky.tar.gz', 'aisw-notes.txt', 'latest.yml', 'builder-debug.yml']) fs.writeFileSync(path.join(dir, n), 'noi dung ' + n);
  const got = collectFiles(dir).map(x => x.name).sort();
  assert.deepStrictEqual(got, ['AI-Switch-0.2.0-linux-x64.deb', 'AI-Switch-0.2.0-universal.dmg', 'AI-Switch-0.2.0-universal.zip', 'AI-Switch-Setup-0.2.0.exe', 'aisw-0.2.0-linux-arm64', 'aisw-0.2.0-x64.exe']);
  assert.strictEqual(collectFiles(dir).find(x => x.name.endsWith('.exe')).sha256, crypto.createHash('sha256').update('noi dung AI-Switch-Setup-0.2.0.exe').digest('hex'));
  assert.deepStrictEqual(collectFiles(path.join(dir, 'khong-co')), []);
  const r = require('child_process').spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'publish-release.js'), 'ai-switch-v0.2.0'], { env: { PATH: process.env.PATH }, encoding: 'utf8' });
  assert.strictEqual(r.status, 0); assert.match(r.stdout, /Bỏ qua đưa lên Releases/);
});
