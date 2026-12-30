#!/usr/bin/env node
'use strict';
// pr-check: kiểm tra nhánh, commit và tiêu đề PR theo quy trình OneX TRƯỚC khi mở PR (CI không chặn được vì PR thường merge ngay).
// Mặc định chỉ đọc git, không chạy build/test nặng. `--run` mới chạy thêm các lệnh của repo (lint, check:rules, locale).
// Quy tắc mặc định lấy từ CLAUDE.md của onex-erp; ghi đè bằng file .pr-check.json ở gốc repo.
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const DEFAULTS = {
  ticketPrefixes: ['EOS', 'OX'],                       // tiền tố mã ticket
  types: ['feat', 'fix', 'hotfix', 'chore', 'docs', 'refactor', 'perf', 'test', 'ci'],
  protectedBranches: ['dev', 'staging', 'main'],
  base: 'origin/dev',                                   // hotfix: origin/main (tự nhận khi nhánh là hotfix/…)
  releaseNoteFor: ['feat'],                             // loại commit bắt buộc có Release-Note
  run: ['pnpm lint', 'pnpm check:rules', 'node scripts/locale-manager.mjs validate'],   // chỉ chạy khi --run
};

function loadConfig(cwd) {
  try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(path.join(cwd, '.pr-check.json'), 'utf8')) }; } catch { return { ...DEFAULTS }; }
}

const res = (level, rule, message, fix) => ({ level, rule, message, fix: fix || '' });   // level: error | warn

// ---- Tên nhánh: <type>/<TICKET>-<số>-<slug> ----
function checkBranch(branch, cfg = DEFAULTS) {
  const out = [];
  if (!branch || branch === 'HEAD') return [res('error', 'branch', 'Đang ở trạng thái detached HEAD, chưa có nhánh.', 'git switch -c <type>/EOS-<số>-<slug>')];
  if (cfg.protectedBranches.includes(branch)) return [res('error', 'branch-protected', `Không commit trực tiếp vào '${branch}'.`, 'Tạo nhánh chủ đề từ origin/dev (hotfix: từ origin/main).')];
  const re = new RegExp(`^(${cfg.types.join('|')})/(${cfg.ticketPrefixes.join('|')})-(\\d+)-([a-z0-9]+(?:-[a-z0-9]+)*)$`);
  const m = re.exec(branch);
  if (!m) {
    out.push(res('error', 'branch-name', `Tên nhánh '${branch}' sai chuẩn <type>/<TICKET>-<số>-<slug> (slug ASCII, chữ thường, gạch nối).`, `Ví dụ: feat/${cfg.ticketPrefixes[0]}-1421-pipeline-drag-drop`));
  }
  return out;
}

function ticketOf(branch, cfg = DEFAULTS) {
  const m = new RegExp(`/(${cfg.ticketPrefixes.join('|')})-(\\d+)-`).exec(branch || '');
  return m ? `${m[1]}-${m[2]}` : null;
}

// ---- Commit: Conventional Commits, Refs/Closes, Release-Note cho feat, Refs đứng trên Co-Authored-By ----
const CC_RE = /^(?:\[[A-Z]+-\d+\]\s+)?(\w+)(\([^)]+\))?(!)?: .+/;   // cho phép tiền tố [EOS-n] (commit squash mang tiêu đề PR)
function parseCommit(raw) {
  const [hash, subject, ...rest] = raw.split('\x1f');
  return { hash: (hash || '').trim(), subject: (subject || '').trim(), body: (rest.join('\x1f') || '').replace(/\r/g, '') };
}
function checkCommits(commits, branch, cfg = DEFAULTS) {
  const out = [];
  if (!commits.length) return [res('error', 'commits', 'Chưa có commit nào so với nhánh gốc.', 'Commit thay đổi trước khi mở PR.')];
  const ticket = ticketOf(branch, cfg);
  let hasRefs = false;
  for (const c of commits) {
    const short = c.hash.slice(0, 7), subj = c.subject;
    if (/^Merge /.test(subj)) continue;
    if (c.body.split('\n').some(l => /^(Refs|Closes):\s*[A-Z]+-\d+/.test(l.trim()))) hasRefs = true;   // đếm Refs kể cả khi tiêu đề commit sai chuẩn, tránh báo lỗi kép
    const m = CC_RE.exec(subj);
    if (!m) { out.push(res('error', 'commit-format', `${short} "${subj}" không theo Conventional Commits (type(scope): mô tả).`, 'Ví dụ: feat(crm): thêm kéo thả pipeline')); continue; }
    const type = m[1];
    if (!cfg.types.includes(type)) out.push(res('error', 'commit-type', `${short} loại '${type}' không nằm trong: ${cfg.types.join(', ')}.`));
    const lines = c.body.split('\n');
    const refIdx = lines.findIndex(l => /^(Refs|Closes):\s*[A-Z]+-\d+/.test(l.trim()));
    if (refIdx >= 0) {
      hasRefs = true;
      const coIdx = lines.findIndex(l => /^(Co-Authored-By|Claude-Session):/i.test(l.trim()));
      if (coIdx >= 0 && coIdx < refIdx) out.push(res('warn', 'commit-footer-order', `${short}: Refs/Closes phải nằm TRÊN dòng Co-Authored-By/Claude-Session.`));
    }
    const mustNote = cfg.releaseNoteFor.includes(type) || m[3] === '!';
    if (mustNote) {
      const note = lines.find(l => /^Release-Note:\s*\S/.test(l.trim()));
      if (!note) out.push(res('error', 'release-note', `${short} (${type}${m[3] || ''}) thiếu 'Release-Note: <một câu tiếng Việt>' (người dùng cuối sẽ đọc).`, 'Nói người dùng giờ LÀM ĐƯỢC gì, ví dụ: Release-Note: Xuất bảng lương ra Excel theo từng phòng ban'));
      else if (!/[a-zà-ỹ]/i.test(note.replace(/^Release-Note:\s*/, '')) || note.replace(/^Release-Note:\s*/, '').length < 12) out.push(res('warn', 'release-note-short', `${short}: Release-Note quá ngắn hoặc chưa rõ.`));
    }
  }
  if (!hasRefs) out.push(res('error', 'refs', `Không commit nào có dòng 'Refs: ${ticket || 'EOS-<số>'}' (hoặc Closes:).`, `Thêm vào cuối một commit: Refs: ${ticket || 'EOS-<số>'}`));
  else if (ticket) {
    const all = commits.map(c => c.body).join('\n');
    if (!new RegExp(`^(Refs|Closes):\\s*${ticket}\\b`, 'm').test(all)) out.push(res('warn', 'refs-ticket', `Refs/Closes không nhắc mã ticket của nhánh (${ticket}).`));
  }
  return out;
}

// ---- Tiêu đề PR: [TICKET] type(scope): mô tả ----
function suggestTitle(branch, commits, cfg = DEFAULTS) {
  const t = ticketOf(branch, cfg); const first = commits.find(c => CC_RE.test(c.subject) && !/^Merge /.test(c.subject));
  if (!t || !first) return null;
  return `[${t}] ${first.subject}`;
}
function checkTitle(title, branch, cfg = DEFAULTS) {
  if (title == null) return [];
  const t = ticketOf(branch, cfg);
  const re = new RegExp(`^\\[(${cfg.ticketPrefixes.join('|')})-\\d+\\] \\w+(\\([^)]+\\))?!?: .+`);
  if (!re.test(title)) return [res('error', 'pr-title', `Tiêu đề PR '${title}' sai chuẩn [TICKET] type(scope): mô tả.`, `Ví dụ: [${t || 'EOS-1421'}] feat(crm): pipeline drag-and-drop`)];
  if (t && !title.startsWith(`[${t}]`)) return [res('warn', 'pr-title-ticket', `Tiêu đề PR không bắt đầu bằng [${t}] như nhánh.`)];
  return [];
}

// ---- Git ----
function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
function readCommits(base, cwd) {
  const r = git(['log', `${base}..HEAD`, '--no-merges', '--format=%H%x1f%s%x1f%b%x1e'], cwd);
  if (!r.ok) return { error: r.err || 'git log lỗi' };
  return { commits: r.out.split('\x1e').map(s => s.trim()).filter(Boolean).map(parseCommit) };
}
function pickBase(branch, cfg, argBase) {
  if (argBase) return argBase;
  return branch && branch.startsWith('hotfix/') ? 'origin/main' : cfg.base;
}

// Quy tắc của repo (CLAUDE.md) mà máy kiểm được ngay trên diff: các lỗi hay gặp nhất. Chỉ cảnh báo, không chặn.
function checkDiff(diffText) {
  const out = []; let file = '';
  for (const l of diffText.split('\n')) {
    if (l.startsWith('+++ b/')) { file = l.slice(6); continue; }
    if (!l.startsWith('+') || l.startsWith('+++')) continue;
    if (/\b(window\.)?(alert|confirm|prompt)\s*\(/.test(l) && /\.(tsx?|jsx?)$/.test(file)) out.push(res('warn', 'native-dialog', `${file}: dùng alert/confirm/prompt gốc (cấm). Dùng ConfirmDialog, toast hoặc hộp thoại có style.`));
    if (/min-h-screen|h-\[calc\(100vh/.test(l) && /\.(tsx|jsx)$/.test(file)) out.push(res('warn', 'viewport-height', `${file}: min-h-screen / h-[calc(100vh…)] không dùng cho trang danh sách (xem docs/layout-standard.md).`));
    if (/\bzodResolver\b/.test(l) && /\.(tsx?|jsx?)$/.test(file)) out.push(res('warn', 'zod-resolver', `${file}: dùng createI18nResolver(schema, t) thay cho zodResolver.`));
    if (/queryKey:\s*\[/.test(l) && /\.(tsx?|jsx?)$/.test(file)) out.push(res('warn', 'inline-query-key', `${file}: queryKey viết tay; dùng query key factory.`));
  }
  const seen = new Set(); return out.filter(x => !seen.has(x.rule + x.message) && seen.add(x.rule + x.message));
}
function changedLocales(names) {
  const hit = new Set(); for (const n of names) { const m = /(?:^|\/)i18n\/(?:locales\/)?(en|vi|ja|cn|kr)(?:[\/.])/.exec(n); if (m) hit.add(m[1]); }
  return hit;
}
function checkLocales(names) {
  const hit = changedLocales(names), all = ['en', 'vi', 'ja', 'cn', 'kr'];
  if (!hit.size || hit.size === all.length) return [];
  return [res('error', 'locales', `Sửa chuỗi giao diện nhưng chỉ đụng ${[...hit].join(', ')}; thiếu: ${all.filter(l => !hit.has(l)).join(', ')} (bắt buộc đủ 5 ngôn ngữ trong cùng PR).`, 'Thêm khoá vào đủ en, vi, ja, cn, kr rồi chạy: node scripts/locale-manager.mjs validate')];
}

function runCmds(cmds, cwd) {
  const out = [];
  for (const c of cmds) {
    const r = spawnSync(c, { cwd, shell: true, encoding: 'utf8', windowsHide: true, timeout: 20 * 60 * 1000 });
    if (r.status !== 0) out.push(res('error', 'run', `'${c}' thất bại (mã ${r.status}).`, (r.stdout + r.stderr).trim().split('\n').slice(-6).join('\n')));
  }
  return out;
}

function main(argv) {
  const get = n => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : null; };
  if (argv.includes('-h') || argv.includes('--help')) {
    console.log('pr-check [--base <ref>] [--title "<tiêu đề PR>"] [--run] [--json] [--dir <thư mục>]\n  Kiểm tra nhánh, commit, tiêu đề PR và vài quy tắc trên diff. Mã thoát 0 = sạch hoặc chỉ cảnh báo, 1 = có lỗi, 2 = không đọc được git.\n  --run chạy thêm các lệnh của repo (lint, check:rules, locale-manager).');
    return 0;
  }
  const cwd = path.resolve(get('dir') || process.cwd());
  const cfg = loadConfig(cwd);
  const b = git(['rev-parse', '--abbrev-ref', 'HEAD'], cwd);
  if (!b.ok) { console.error('Không đọc được git: ' + b.err); return 2; }
  const branch = b.out;
  const base = pickBase(branch, cfg, get('base'));
  let items = checkBranch(branch, cfg);
  const rc = readCommits(base, cwd);
  if (rc.error) { items.push(res('error', 'base', `Không so được với '${base}': ${rc.error}`, 'git fetch origin, hoặc truyền --base <ref>')); }
  const commits = rc.commits || [];
  if (!rc.error) {
    items = items.concat(checkCommits(commits, branch, cfg));
    const names = git(['diff', '--name-only', `${base}...HEAD`], cwd);
    items = items.concat(checkLocales(names.ok ? names.out.split('\n').filter(Boolean) : []));
    const diff = git(['diff', '-U0', `${base}...HEAD`], cwd);
    if (diff.ok) items = items.concat(checkDiff(diff.out));
  }
  items = items.concat(checkTitle(get('title'), branch, cfg));
  if (argv.includes('--run')) items = items.concat(runCmds(cfg.run, cwd));
  const sug = suggestTitle(branch, commits, cfg);
  const errors = items.filter(i => i.level === 'error').length, warns = items.length - errors;
  if (argv.includes('--json')) { console.log(JSON.stringify({ ok: errors === 0, branch, base, errors, warnings: warns, items, suggestedTitle: sug })); return errors ? 1 : 0; }
  console.log(`pr-check: ${branch} so với ${base} (${commits.length} commit)`);
  for (const i of items) console.log(`${i.level === 'error' ? 'LỖI ' : 'CẢNH BÁO'} [${i.rule}] ${i.message}${i.fix ? '\n         → ' + i.fix : ''}`);
  if (sug) console.log(`Tiêu đề PR gợi ý: ${sug}`);
  console.log(errors ? `Có ${errors} lỗi, ${warns} cảnh báo. Sửa trước khi mở PR.` : `Sạch${warns ? ` (${warns} cảnh báo)` : ''}. Có thể mở PR.`);
  return errors ? 1 : 0;
}

module.exports = { DEFAULTS, checkBranch, checkCommits, checkTitle, suggestTitle, ticketOf, parseCommit, checkDiff, checkLocales, changedLocales, pickBase };
if (require.main === module) process.exit(main(process.argv.slice(2)));
