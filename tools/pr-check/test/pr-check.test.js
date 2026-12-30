'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const P = require('../pr-check');

const CLI = path.join(__dirname, '..', 'pr-check.js');
const rules = a => a.map(x => x.rule);

test('nhánh: chuẩn <type>/EOS-n-slug đạt; sai chuẩn, nhánh bảo vệ, detached bị chặn', () => {
  assert.deepStrictEqual(P.checkBranch('feat/EOS-1421-pipeline-drag-drop'), []);
  assert.deepStrictEqual(P.checkBranch('hotfix/OX-12-fix-login'), []);
  for (const bad of ['EOS-1421', 'feature/EOS-1421-x', 'feat/EOS-1421', 'feat/EOS-1421-Có-Dấu', 'feat/eos-1421-x', 'fix/EOS-9-Slug_Hoa']) assert.deepStrictEqual(rules(P.checkBranch(bad)), ['branch-name'], bad);
  for (const b of ['dev', 'staging', 'main']) assert.deepStrictEqual(rules(P.checkBranch(b)), ['branch-protected']);
  assert.deepStrictEqual(rules(P.checkBranch('HEAD')), ['branch']);
  assert.strictEqual(P.ticketOf('fix/EOS-8528-x'), 'EOS-8528');
});

const c = (subject, body = '') => ({ hash: 'abcdef1234', subject, body });

test('commit: Conventional Commits, Refs, Release-Note cho feat, thứ tự Refs/Co-Authored-By', () => {
  const br = 'feat/EOS-7-xuat-bang-luong';
  assert.deepStrictEqual(P.checkCommits([c('feat(hr): xuất bảng lương', 'Refs: EOS-7\nRelease-Note: Xuất bảng lương ra Excel theo từng phòng ban')], br), []);
  assert.deepStrictEqual(rules(P.checkCommits([c('thêm tính năng', 'Refs: EOS-7')], br)), ['commit-format']);
  assert.deepStrictEqual(rules(P.checkCommits([c('feat(hr): xuất', 'Refs: EOS-7')], br)), ['release-note']);
  assert.deepStrictEqual(rules(P.checkCommits([c('fix(hr): sửa lỗi', 'Refs: EOS-7')], br)), []);          // fix không cần Release-Note
  assert.deepStrictEqual(rules(P.checkCommits([c('feat(hr)!: đổi API', 'Refs: EOS-7')], br)), ['release-note']);   // breaking cũng cần
  assert.deepStrictEqual(rules(P.checkCommits([c('fix: a')], br)), ['refs']);
  assert.deepStrictEqual(rules(P.checkCommits([c('fix: a', 'Refs: EOS-9')], br)), ['refs-ticket']);
  assert.deepStrictEqual(rules(P.checkCommits([c('fix: a', 'Co-Authored-By: X <x@y>\nRefs: EOS-7')], br)), ['commit-footer-order']);
  assert.deepStrictEqual(rules(P.checkCommits([c('weird: a', 'Refs: EOS-7')], br)), ['commit-type']);
  assert.deepStrictEqual(rules(P.checkCommits([], br)), ['commits']);
  assert.deepStrictEqual(rules(P.checkCommits([c('Merge branch x'), c('fix: a', 'Closes: EOS-7')], br)), []);   // commit merge bị bỏ qua; Closes cũng được
});

test('tiêu đề PR: [TICKET] type(scope): mô tả; gợi ý lấy từ commit đầu', () => {
  assert.deepStrictEqual(P.checkTitle('[EOS-7] feat(hr): xuất bảng lương', 'feat/EOS-7-x'), []);
  assert.deepStrictEqual(rules(P.checkTitle('feat(hr): xuất', 'feat/EOS-7-x')), ['pr-title']);
  assert.deepStrictEqual(rules(P.checkTitle('[EOS-8] feat: a', 'feat/EOS-7-x')), ['pr-title-ticket']);
  assert.deepStrictEqual(P.checkTitle(null, 'x'), []);
  assert.strictEqual(P.suggestTitle('feat/EOS-7-x', [c('feat(hr): xuất bảng lương')]), '[EOS-7] feat(hr): xuất bảng lương');
  assert.strictEqual(P.suggestTitle('main', [c('feat: a')]), null);
});

test('diff: bắt alert/confirm gốc, min-h-screen, zodResolver, queryKey viết tay; bỏ qua dòng bị xoá và file không phải code', () => {
  const diff = ['+++ b/src/a.tsx', '+  if (window.confirm("x")) go();', '+  <div className="min-h-screen">', '-  window.alert(1)', '+  resolver: zodResolver(s)', '+  queryKey: ["a"],', '+++ b/README.md', '+  alert(1)'].join('\n');
  assert.deepStrictEqual(rules(P.checkDiff(diff)).sort(), ['inline-query-key', 'native-dialog', 'viewport-height', 'zod-resolver']);
  assert.deepStrictEqual(P.checkDiff('+++ b/src/a.tsx\n+  const x = 1;'), []);
});

test('locales: chỉ đụng một phần ngôn ngữ là lỗi; đủ 5 hoặc không đụng thì sạch', () => {
  const all = ['en', 'vi', 'ja', 'cn', 'kr'].map(l => `src/i18n/locales/${l}/crm.json`);
  assert.deepStrictEqual(P.checkLocales(all), []);
  assert.deepStrictEqual(P.checkLocales(['src/app/page.tsx']), []);
  const r = P.checkLocales(all.slice(0, 2)); assert.deepStrictEqual(rules(r), ['locales']); assert.match(r[0].message, /ja, cn, kr/);
});

// ---- chạy thật trên repo git tạm ----
function sh(cwd, args) { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' }); assert.strictEqual(r.status, 0, args.join(' ') + ' ' + r.stderr); return r.stdout; }
function cli(cwd, args) { const r = spawnSync(process.execPath, [CLI, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; }
function repo() {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'prchk-'));
  sh(d, ['init', '-q', '-b', 'dev']); fs.writeFileSync(path.join(d, 'a.txt'), '1'); sh(d, ['add', '.']); sh(d, ['commit', '-q', '-m', 'chore: init']);
  sh(d, ['update-ref', 'refs/remotes/origin/dev', 'HEAD']);   // giả lập origin/dev
  return d;
}

test('CLI: nhánh đúng chuẩn đạt mã 0 và gợi ý tiêu đề; --json hợp lệ', () => {
  const d = repo(); sh(d, ['switch', '-q', '-c', 'feat/EOS-7-xuat-bang-luong']);
  fs.writeFileSync(path.join(d, 'b.txt'), '2'); sh(d, ['add', '.']);
  sh(d, ['commit', '-q', '-m', 'feat(hr): xuất bảng lương', '-m', 'Refs: EOS-7\nRelease-Note: Xuất bảng lương ra Excel theo từng phòng ban']);
  const r = cli(d, []); assert.strictEqual(r.code, 0, r.out); assert.match(r.out, /\[EOS-7\] feat\(hr\): xuất bảng lương/); assert.match(r.out, /Có thể mở PR/);
  const j = JSON.parse(cli(d, ['--json']).out); assert.deepStrictEqual([j.ok, j.errors, j.base], [true, 0, 'origin/dev']);
  fs.rmSync(d, { recursive: true, force: true });
});

test('CLI: nhánh sai tên, commit thiếu Refs và Release-Note đạt mã 1 và nêu cách sửa; không commit trên dev', () => {
  const d = repo(); sh(d, ['switch', '-q', '-c', 'my-branch']);
  fs.writeFileSync(path.join(d, 'b.txt'), '2'); sh(d, ['add', '.']); sh(d, ['commit', '-q', '-m', 'feat: thêm']);
  const r = cli(d, []); assert.strictEqual(r.code, 1); assert.match(r.out, /branch-name/); assert.match(r.out, /release-note/); assert.match(r.out, /\[refs\]/);
  sh(d, ['switch', '-q', 'dev']); const p = cli(d, []); assert.strictEqual(p.code, 1); assert.match(p.out, /branch-protected/);
  fs.rmSync(d, { recursive: true, force: true });
});

test('CLI: ngoài repo git trả mã 2; --help in hướng dẫn; .pr-check.json đổi tiền tố ticket', () => {
  const none = fs.mkdtempSync(path.join(os.tmpdir(), 'prchk-n-')); assert.strictEqual(cli(none, []).code, 2);
  assert.match(cli(none, ['--help']).out, /--run/);
  const d = repo(); fs.writeFileSync(path.join(d, '.pr-check.json'), JSON.stringify({ ticketPrefixes: ['ABC'] }));
  sh(d, ['switch', '-q', '-c', 'fix/ABC-5-sua-loi']); fs.writeFileSync(path.join(d, 'b.txt'), '2'); sh(d, ['add', '.']); sh(d, ['commit', '-q', '-m', 'fix: sửa', '-m', 'Refs: ABC-5']);
  const r = cli(d, []); assert.strictEqual(r.code, 0, r.out);
  fs.rmSync(d, { recursive: true, force: true }); fs.rmSync(none, { recursive: true, force: true });
});
