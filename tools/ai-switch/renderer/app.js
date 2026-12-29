'use strict';
// Không dùng innerHTML với dữ liệu: mọi chuỗi đi qua textContent / DOM API.
const { t } = window.I18N;
const $ = id => document.getElementById(id);
let providers = [], cur = null, toastTimer, token = 0, lastOverview = null;
const PALETTE = ['#2563eb', '#7c3aed', '#db2777', '#0d9488', '#c2410c', '#4d7c0f', '#0369a1', '#a21caf'];

function el(tag, props = {}, ...kids) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v === true) n.setAttribute(k, '');
    else if (v !== false && v != null) n.setAttribute(k, v);
  }
  for (const c of kids) if (c !== '' && c != null) n.append(c);
  return n;
}
const withIcon = (name, text, cls, props = {}) => el('button', { type: 'button', class: cls || '', ...props }, window.icon(name, 16), ' ', text);

function toast(msg, err) {
  const n = $('toast'); n.textContent = ''; n.append(window.icon(err ? 'warning' : 'check', 16), ' ', msg);
  n.className = 'show' + (err ? ' err' : ''); n.setAttribute('role', err ? 'alert' : 'status');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { n.className = ''; }, err ? 8000 : 3500);
}
const errText = r => { const k = 'err.' + r.code; const s = r.code && t(k, r.params); return s && s !== k ? s : r.error; };
// Chạy một thao tác: khoá nút đang bấm, báo lỗi theo ngôn ngữ đang chọn, trả dữ liệu.
async function run(promise, okMsg, btn) {
  if (btn) { btn.disabled = true; btn.setAttribute('aria-busy', 'true'); }
  try {
    const r = await promise;
    if (!r.ok) { toast(errText(r), true); return null; }
    if (okMsg) toast(okMsg);
    return r.data;
  } finally { if (btn && btn.isConnected) { btn.disabled = false; btn.removeAttribute('aria-busy'); } }
}
function age(ts) {
  if (!ts) return t('age.unknown');
  const s = Math.floor(Date.now() / 1000) - ts;
  return s < 60 ? t('age.now') : s < 3600 ? t('age.min', { n: Math.floor(s / 60) }) : s < 86400 ? t('age.hour', { n: Math.floor(s / 3600) }) : t('age.day', { n: Math.floor(s / 86400) });
}
const hue = s => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0; return PALETTE[h % PALETTE.length]; };
const suggest = email => (String(email || 'tai-khoan').split('@')[0].replace(/[^\w.-]/g, '_').replace(/^\.+/, '') || 'tai-khoan').slice(0, 64);

// ---- Hộp xác nhận trong ứng dụng (theo theme và ngôn ngữ, Esc để huỷ, trả focus về nút mở) ----
function confirmBox({ title, body, lines, okLabel, danger, check }) {
  return new Promise(resolve => {
    const d = $('dlg'), ok = $('dlgOk'), cancel = $('dlgCancel');
    $('dlgTitle').textContent = title;
    const b = $('dlgBody'); b.textContent = '';
    if (body) b.append(el('p', {}, body));
    if (lines && lines.length) b.append(el('ul', {}, ...lines.map(l => el('li', {}, l))));
    const row = $('dlgCheckRow'); row.hidden = !check; if (check) { $('dlgCheckText').textContent = check; $('dlgCheck').checked = false; }
    ok.textContent = okLabel; ok.className = danger ? 'danger-solid primary' : 'primary'; cancel.textContent = t('act.cancel');
    let done = false;
    const finish = v => { if (done) return; done = true; ok.onclick = cancel.onclick = null; d.removeEventListener('close', onClose); if (d.open) d.close(); resolve(v); };
    const onClose = () => finish({ ok: false, checked: false });
    ok.onclick = () => finish({ ok: true, checked: $('dlgCheck').checked });
    cancel.onclick = () => finish({ ok: false, checked: false });
    d.addEventListener('close', onClose);
    d.showModal(); cancel.focus();
  });
}

// ---- Chọn giao diện sáng/tối/theo thiết bị và ngôn ngữ ----
function renderPrefs() {
  const seg = (host, items, current, onPick) => {
    host.textContent = '';
    for (const it of items) host.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(current === it.id), tabindex: current === it.id ? '0' : '-1', 'aria-label': it.label, onclick: () => onPick(it.id) }, it.icon ? window.icon(it.icon, 16) : '', it.icon ? '' : it.text));
  };
  seg($('segTheme'), [{ id: 'auto', icon: 'monitor', label: t('theme.auto') }, { id: 'light', icon: 'sun', label: t('theme.light') }, { id: 'dark', icon: 'moon', label: t('theme.dark') }], window.I18N.theme, id => { window.I18N.setTheme(id); renderPrefs(); });
  seg($('segLang'), [{ id: 'vi', text: 'VI', label: 'Tiếng Việt' }, { id: 'en', text: 'EN', label: 'English' }], window.I18N.lang, id => { window.I18N.setLang(id); relabel(); });
  $('segTheme').setAttribute('aria-label', t('set.theme')); $('segLang').setAttribute('aria-label', t('set.lang'));
}
function keyNav(host) {
  host.addEventListener('keydown', e => {
    const bs = [...host.querySelectorAll('button')], i = bs.indexOf(document.activeElement); if (i < 0) return;
    const to = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % bs.length : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + bs.length) % bs.length : -1;
    if (to >= 0) { e.preventDefault(); bs[to].focus(); bs[to].click(); setTimeout(() => host.querySelectorAll('button')[to].focus(), 0); }
  });
}
// Đổi ngôn ngữ: dịch lại chữ tĩnh và vẽ lại phần động mà không mất trạng thái.
function relabel() {
  window.I18N.applyStatic(); renderPrefs(); renderTabs(); fillStatic();
  if (cur && cur !== 'ui') { renderOverview(); if (loginState) rerenderLogin(); }
}

const PROV_ICON = { claude: 'claude', codex: 'codex', gemini: 'gemini' };
function renderTabs() {
  const nav = $('tabs'); nav.textContent = '';
  const tabs = [...providers.map(p => ({ id: p.id, label: p.label, ic: PROV_ICON[p.id] })), { id: 'ui', label: t('tabs.sync'), ic: 'palette' }];
  tabs.forEach(x => {
    const sel = cur === x.id;
    nav.append(el('button', { type: 'button', role: 'tab', id: 'tab-' + x.id, 'aria-selected': String(sel), tabindex: sel ? '0' : '-1', 'aria-controls': 'panel', onclick: () => select(x.id) }, window.icon(x.ic, 16), ' ', x.label));
  });
}
keyNav($('tabs')); keyNav($('segTheme')); keyNav($('segLang'));

function fillStatic() {
  const prov = providers.find(x => x.id === cur);
  $('hint').textContent = prov ? t(cur === 'gemini' ? 'hint.gemini' : 'hint.parallel') : '';
  $('empty1').textContent = prov ? t('empty.1', { name: prov.label }) : '';
}

async function select(id) {
  stopLogin(); cur = id; lastOverview = null; renderTabs();
  $('panel').setAttribute('aria-labelledby', 'tab-' + id);
  const ui = id === 'ui';
  $('accounts').hidden = ui; $('sync').hidden = !ui; $('toolbar').hidden = ui;
  if (!ui) { fillStatic(); await refresh(); }
}

function skeleton() { const l = $('list'); l.textContent = ''; l.append(el('li', { class: 'skel', 'aria-hidden': 'true' }), el('li', { class: 'skel', 'aria-hidden': 'true' })); l.setAttribute('aria-busy', 'true'); $('empty').hidden = true; }

async function refresh() {
  const p = cur, my = ++token;
  skeleton();
  const d = await run(window.api.overview(p)); if (!d || cur !== p || my !== token) return;
  lastOverview = d; renderOverview();
}

// Gom các profile cùng một tài khoản thành một thẻ: giữ bản đang dùng, nếu không thì bản lưu mới nhất.
function groupProfiles(profiles) {
  const groups = new Map();
  for (const pr of profiles) { const k = pr.id || ('n:' + pr.name); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(pr); }
  return [...groups.values()].map(g => {
    const sorted = g.slice().sort((a, b) => (b.active - a.active) || (b.syncedAt - a.syncedAt) || a.name.localeCompare(b.name));
    return { main: sorted[0], also: sorted.slice(1).map(x => x.name) };
  });
}

function renderOverview() {
  const d = lastOverview, p = cur, prov = providers.find(x => x.id === p); if (!d || !prov) return;
  $('list').removeAttribute('aria-busy');
  const now = $('now'); now.textContent = ''; now.className = 'now' + (d.current ? ' on' : '');
  now.append(el('span', { class: 'dot', 'aria-hidden': 'true' }),
    d.current ? el('span', {}, t('now.in'), ' ', el('b', {}, d.current.email), d.current.plan ? ' ' + t('now.plan', { plan: d.current.plan }) : '')
              : el('span', { class: 'muted' }, t('now.none', { label: prov.label })));
  const w = $('warn'); w.hidden = !d.claudeRunning; w.textContent = '';
  if (d.claudeRunning) w.append(window.icon('warning', 16), ' ', t('warn.claude'));
  $('btnSync').disabled = !d.current;

  const groups = groupProfiles(d.profiles);
  const relogin = groups.filter(g => g.main.health && g.main.health.state === 'relogin').length;
  const check = groups.filter(g => g.main.health && g.main.health.state === 'check').length;
  const dupCount = groups.reduce((n, g) => n + g.also.length, 0);
  // Một dải tóm tắt duy nhất (không xếp chồng nhiều dải), tài khoản cần chú ý được đưa lên đầu danh sách.
  const bn = $('banners'); bn.textContent = '';
  if (relogin || check || dupCount) {
    const chips = el('div', { class: 'chips' });
    if (relogin) chips.append(el('span', { class: 'chip bad' }, t('health.chip.relogin', { n: relogin })));
    if (check) chips.append(el('span', { class: 'chip' }, t('health.chip.check', { n: check })));
    if (dupCount) chips.append(el('span', { class: 'chip' }, t('dups.chip', { n: dupCount })));
    bn.append(el('div', { class: 'banner' + (relogin ? ' bad' : ''), role: 'status' }, window.icon('warning', 18), chips, dupCount ? withIcon('trash', t('dups.btn'), 'strong', { onclick: e => doDedupe(e.currentTarget) }) : ''));
  }
  if (d.current && !d.profiles.some(x => x.active)) bn.append(unsavedBox(d.current));
  const rank = g => g.main.active ? 0 : g.main.health && g.main.health.state === 'relogin' ? 1 : g.main.health && g.main.health.state === 'check' ? 2 : 3;
  groups.sort((x, y) => rank(x) - rank(y) || x.main.name.localeCompare(y.main.name));

  const list = $('list'); list.textContent = '';
  $('empty').hidden = groups.length > 0;
  for (const g of groups) list.append(card(g, prov));
}

function unsavedBox(cu) {
  const inp = el('input', { id: 'newName', type: 'text', maxlength: '64', value: suggest(cu.email), autocomplete: 'off', spellcheck: 'false', 'aria-label': t('save.placeholder'), 'aria-describedby': 'nameHelp' });
  const err = el('p', { class: 'err', id: 'nameErr', role: 'alert', hidden: true });
  const save = withIcon('save', t('save.btn'), 'strong', { onclick: async e => {
    const n = inp.value.trim();
    if (!n) { err.textContent = t('save.needname'); err.hidden = false; inp.setAttribute('aria-invalid', 'true'); inp.focus(); return; }
    err.hidden = true; inp.removeAttribute('aria-invalid');
    if (await run(window.api.save(cur, n), t('toast.saved', { name: n }), e.currentTarget)) refresh();
  } });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') save.click(); });
  return el('div', { class: 'banner' }, window.icon('user', 18), el('span', { class: 'txt' }, t('unsaved.text', { email: cu.email })),
    el('div', { class: 'bar' }, inp, save), el('p', { class: 'help', id: 'nameHelp', style: null }, t('save.help.name')), err);
}

// CSP chặn thuộc tính style: đặt màu bằng CSSOM (el.style) thì được phép.
function avatar(pr, initial) { const n = el('div', { class: 'avatar', 'aria-hidden': 'true' }, initial); n.style.background = hue(pr.email || pr.name); return n; }

function healthBlock(h) {
  if (!h || h.state === 'ok') return [null, null];
  const bad = h.state === 'relogin';
  const badge = el('span', { class: 'badge ' + (bad ? 'bad' : 'warn') }, window.icon('warning', 12), t(bad ? 'health.relogin' : 'health.check'));
  const reason = el('div', { class: 'reason ' + (bad ? 'bad' : 'warn') }, t('health.reason.' + h.reason, { days: h.days }));
  return [badge, reason];
}

function card({ main: pr, also }, prov) {
  const h = pr.health || { state: 'ok' }, needs = h.state === 'relogin';
  const [badge, reason] = healthBlock(h);
  const acts = el('div', { class: 'acts' },
    needs ? withIcon('user', t('act.relogin'), 'primary', { onclick: e => startLogin(e.currentTarget, pr) })
          : (pr.active ? withIcon('check', t('act.inuse'), '', { disabled: true }) : withIcon('switch', t('act.switch'), 'strong', { onclick: e => doUse(pr.name, e.currentTarget) })),
    needs ? '' : withIcon('play', t('act.launch', { label: prov.label }), '', { onclick: e => doLaunch(pr.name, false, e.currentTarget) }),
    needs || !prov.parallel ? '' : withIcon('parallel', t('act.parallel'), '', { onclick: e => doLaunch(pr.name, true, e.currentTarget) }),
    !needs && h.state === 'check' ? withIcon('user', t('act.relogin'), '', { onclick: e => startLogin(e.currentTarget, pr) }) : '',
    el('span', { class: 'spacer' }),
    withIcon('edit', t('act.rename'), '', { 'aria-label': t('aria.rename', { name: pr.name }), onclick: e => doRename(pr.name, e.currentTarget.closest('.card')) }),
    withIcon('trash', t('act.delete'), 'danger', { 'aria-label': t('aria.delete', { name: pr.name }), onclick: e => doRemove(pr.name, e.currentTarget) }));
  const initial = (pr.email || pr.name).trim()[0].toUpperCase();
  return el('li', { class: 'card' + (pr.active ? ' active' : '') + (needs ? ' relogin' : '') },
    avatar(pr, initial),
    el('div', { class: 'info' },
      el('div', { class: 'title' }, el('span', { class: 'name' }, pr.name), pr.active ? el('span', { class: 'badge' }, window.icon('check', 12), t('card.badge')) : '', badge),
      el('div', { class: 'meta' }, [pr.email, pr.plan ? t('card.plan', { plan: pr.plan }) : '', t('card.saved', { age: age(pr.syncedAt) })].filter(Boolean).join(' · ')),
      reason, also.length ? el('div', { class: 'meta' }, t('card.also', { names: also.join(', ') })) : ''),
    acts);
}

async function doUse(name, btn) { if (await run(window.api.use(cur, name), t('toast.switched', { name }), btn)) refresh(); }
async function doLaunch(name, parallel, btn) { if (await run(window.api.launch(cur, name, parallel), t(parallel ? 'toast.parallel' : 'toast.launched'), btn)) refresh(); }
async function doRemove(name, btn) {
  const c = await confirmBox({ title: t('del.title', { name }), body: t('del.body'), okLabel: t('act.delete'), danger: true });
  if (!c.ok) { btn.focus(); return; }
  if (await run(window.api.remove(cur, name), t('toast.removed', { name }), btn)) refresh();
}
async function doDedupe(btn) {
  const plan = await run(window.api.dedupePlan(cur)); if (!plan || !plan.length) return;
  const n = plan.reduce((a, g) => a + g.remove.length, 0);
  const c = await confirmBox({ title: t('dups.title', { n }), body: t('dups.body'), lines: plan.map(g => t('dups.line', { email: g.email, keep: g.keep, remove: g.remove.join(', ') })), okLabel: t('dups.btn'), danger: true });
  if (!c.ok) { btn.focus(); return; }
  const r = await run(window.api.dedupe(cur), '', btn); if (r) { toast(t('toast.deduped', { n: r.removed.length })); refresh(); }
}
function doRename(name, cardEl) {
  const old = cardEl.querySelector('.acts');
  const inp = el('input', { type: 'text', maxlength: '64', value: name, 'aria-label': t('aria.newname', { name }), autocomplete: 'off' });
  const ok = withIcon('save', t('act.savename'), 'primary', { onclick: async e => { if (await run(window.api.rename(cur, name, inp.value.trim()), t('toast.renamed'), e.currentTarget)) refresh(); } });
  const no = el('button', { type: 'button', onclick: renderOverview }, t('act.cancel'));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') renderOverview(); });
  old.replaceWith(el('div', { class: 'acts' }, inp, ok, no)); inp.focus(); inp.select();
}

$('btnSync').addEventListener('click', async e => {
  const r = await run(window.api.sync(cur), '', e.currentTarget); if (!r) return;
  toast(r.action === 'updated' ? t('toast.updated', { name: r.name }) : r.action === 'created' ? t('toast.created', { name: r.name }) : t('toast.skipped')); refresh();
});
$('btnExport').addEventListener('click', async e => { const r = await run(window.api.uiExport(window.I18N.lang), '', e.currentTarget); if (r && !r.cancelled) toast(t('toast.exported', { n: r.count, file: r.file })); });
$('btnImport').addEventListener('click', async e => {
  const pick = await run(window.api.uiImportPick(window.I18N.lang), '', e.currentTarget); if (!pick || pick.cancelled) return;
  const c = await confirmBox({ title: t('import.title', { n: pick.files.length }), body: [pick.theme ? t('import.theme', { theme: pick.theme }) : '', t('import.backup')].filter(Boolean).join(' '), lines: pick.files, okLabel: t('act.import'), check: t('import.statusline') });
  if (!c.ok) return;
  const r = await run(window.api.uiImportApply(pick.id, c.checked)); if (r) toast(t('toast.imported', { n: r.written.length, theme: r.theme ? t('toast.themepart', { theme: r.theme }) : '' }));
});

// ---- Đăng nhập tài khoản mới / đăng nhập lại (OAuth trong trình duyệt, chạy trong thư mục tạm) ----
let loginState = null;   // { p, id, timer, view, manual, acc, relogin: {name,email}|null }
function stopLogin(cancelRemote = true) {
  if (!loginState) return;
  const s = loginState; loginState = null; clearInterval(s.timer);
  if (cancelRemote && s.id) window.api.loginCancel(s.p, s.id);
  $('login').textContent = ''; $('loginWrap').hidden = true; $('btnAdd').disabled = false;
}
function loginPanel(...kids) { const l = $('login'); l.textContent = ''; l.append(...kids); $('loginWrap').hidden = false; }
function rerenderLogin() { const s = loginState; if (!s) return; if (s.view === 'done') showDone(s.p, s.id, s.acc, $('loginName') ? $('loginName').value : ''); else showWaiting(s.p, s.manual, s.relogin); }
function showWaiting(p, manual, relogin) {
  const prov = providers.find(x => x.id === p);
  if (loginState) loginState.view = 'wait';
  const heading = relogin ? t('relogin.title', { name: relogin.name }) : manual ? t('login.manual', { label: prov.label }) : null;
  loginPanel(el('h3', {}, manual && heading ? heading : el('span', {}, el('span', { class: 'spin', 'aria-hidden': 'true' }), heading ? heading + ' · ' + t('login.waiting', { label: prov.label }) : t('login.waiting', { label: prov.label }))),
    relogin ? el('p', { class: 'help' }, t('relogin.want', { email: relogin.email })) : '',
    el('ol', {}, el('li', {}, t('login.steps.' + p + '.1')), el('li', {}, t('login.steps.' + p + '.2'))),
    manual ? '' : el('p', { class: 'help' }, t('login.isolated')),
    el('div', { class: 'bar' },
      manual ? withIcon('check', t('login.finished'), 'primary', { onclick: async e => { const r = await run(window.api.sync(p), '', e.currentTarget); if (r) { stopLogin(false); toast(r.action === 'skipped' ? t('login.nonew') : t('toast.savedSync', { name: r.name })); refresh(); } } }) : '',
      el('button', { type: 'button', onclick: () => stopLogin() }, t('act.cancel'))));
}
function showDone(p, id, acc, keepName) {
  if (loginState) { loginState.view = 'done'; loginState.acc = acc; }
  const inp = el('input', { id: 'loginName', type: 'text', maxlength: '64', value: keepName || suggest(acc.email), autocomplete: 'off', spellcheck: 'false' });
  const ok = withIcon('save', t('save.btn'), 'primary', { onclick: async e => { const r = await run(window.api.loginSave(p, id, inp.value.trim()), '', e.currentTarget); if (r) { stopLogin(false); toast(t('toast.savedFull', { name: r.name, email: r.email })); refresh(); } } });
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); });
  loginPanel(el('h3', {}, window.icon('check', 18), ' ', t('login.signedin'), ' ', el('b', {}, acc.email), acc.plan ? ' ' + t('now.plan', { plan: acc.plan }) : ''),
    el('label', { for: 'loginName' }, t('login.namelabel')), el('div', { class: 'bar' }, inp, ok, el('button', { type: 'button', onclick: () => stopLogin() }, t('act.cancel'))));
  if (!keepName) { inp.focus(); inp.select(); }
}
async function startLogin(btn, relogin) {
  const p = cur; stopLogin();
  const d = await run(window.api.loginStart(p), '', btn); if (!d || cur !== p) return;
  $('btnAdd').disabled = true;
  const rl = relogin ? { name: relogin.name, email: relogin.email } : null;
  loginState = { p, id: d.id, manual: d.manual, timer: null, view: 'wait', relogin: rl }; showWaiting(p, d.manual, rl);
  $('loginWrap').scrollIntoView({ block: 'nearest' });
  if (d.manual) return;
  let ticks = 0;
  loginState.timer = setInterval(async () => {
    if (!loginState || loginState.id !== d.id) return;
    if (++ticks > 300) { stopLogin(); toast(t('login.timeout'), true); return; }
    const s = await window.api.loginStatus(p, d.id);
    if (!(s.ok && s.data && loginState && loginState.id === d.id)) return;
    clearInterval(loginState.timer);
    if (!rl) { showDone(p, d.id, s.data); return; }
    // Đăng nhập lại: ghi đè đúng profile, từ chối nếu nhầm tài khoản.
    const r = await run(window.api.loginSave(p, d.id, rl.name, true));
    stopLogin(!r); if (r) { toast(t('toast.relogged', { name: rl.name })); refresh(); }
  }, 2000);
}
$('btnAdd').addEventListener('click', e => startLogin(e.currentTarget, null));

// ---- Khởi động ----
$('btnAdd').prepend(window.icon('user', 16), ' ');
$('btnSync').prepend(window.icon('refresh', 16), ' ');
$('btnExport').prepend(window.icon('export', 16), ' ');
$('btnImport').prepend(window.icon('import', 16), ' ');
(async () => {
  window.I18N.applyStatic(); renderPrefs();
  const p = await run(window.api.providers()); if (!p) return;
  providers = p; await select(providers[0].id);
})();
