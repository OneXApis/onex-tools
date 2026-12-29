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

// ---- Chọn giao diện sáng/tối/theo thiết bị và ngôn ngữ ----
function renderPrefs() {
  const seg = (host, items, current, onPick) => {
    host.textContent = '';
    for (const it of items) host.append(el('button', { type: 'button', role: 'radio', 'aria-checked': String(current === it.id), tabindex: current === it.id ? '0' : '-1', 'aria-label': it.label, onclick: () => onPick(it.id) }, it.icon ? window.icon(it.icon, 16) : '', it.icon ? '' : it.text));
  };
  seg($('segTheme'), [{ id: 'auto', icon: 'monitor', label: t('theme.auto') }, { id: 'light', icon: 'sun', label: t('theme.light') }, { id: 'dark', icon: 'moon', label: t('theme.dark') }], window.I18N.theme, id => { window.I18N.setTheme(id); renderPrefs(); });
  seg($('segLang'), [{ id: 'vi', text: 'VI', label: 'Tiếng Việt' }, { id: 'en', text: 'EN', label: 'English' }], window.I18N.lang, id => { window.I18N.setLang(id); relabel(); });
  for (const h of [$('segTheme'), $('segLang')]) h.setAttribute('aria-label', t(h.id === 'segTheme' ? 'set.theme' : 'set.lang'));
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
  $('accounts').hidden = id === 'ui'; $('sync').hidden = id !== 'ui';
  if (id !== 'ui') { fillStatic(); await refresh(); }
}

function skeleton() { const l = $('list'); l.textContent = ''; l.append(el('li', { class: 'skel', 'aria-hidden': 'true' }), el('li', { class: 'skel', 'aria-hidden': 'true' })); l.setAttribute('aria-busy', 'true'); $('empty').hidden = true; }

async function refresh() {
  const p = cur, my = ++token;
  skeleton();
  const d = await run(window.api.overview(p)); if (!d || cur !== p || my !== token) return;
  lastOverview = d; renderOverview();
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
  if (d.current && !d.profiles.some(x => x.active)) {
    now.append(el('button', { type: 'button', class: 'strong callout', onclick: () => { const i = $('newName'); i.value = suggest(d.current.email); i.scrollIntoView({ block: 'center' }); i.focus(); i.select(); } }, t('now.unsaved')));
  }
  $('btnSave').disabled = !d.current; $('btnSync').disabled = !d.current;
  const list = $('list'); list.textContent = '';
  $('empty').hidden = d.profiles.length > 0;
  for (const pr of d.profiles) list.append(card(pr, prov));
}

// CSP chặn thuộc tính style: đặt màu bằng CSSOM (el.style) thì được phép.
function avatar(pr, initial) { const n = el('div', { class: 'avatar', 'aria-hidden': 'true' }, initial); n.style.background = hue(pr.email || pr.name); return n; }

function card(pr, prov) {
  const acts = el('div', { class: 'acts' },
    pr.active ? withIcon('check', t('act.inuse'), '', { disabled: true }) : withIcon('switch', t('act.switch'), 'strong', { onclick: e => doUse(pr.name, e.currentTarget) }),
    withIcon('play', t('act.launch', { label: prov.label }), '', { onclick: e => doLaunch(pr.name, false, e.currentTarget) }),
    prov.parallel ? withIcon('parallel', t('act.parallel'), '', { onclick: e => doLaunch(pr.name, true, e.currentTarget) }) : '',
    el('span', { class: 'spacer' }),
    withIcon('edit', t('act.rename'), '', { 'aria-label': t('aria.rename', { name: pr.name }), onclick: e => doRename(pr.name, e.currentTarget.closest('.card')) }),
    withIcon('trash', t('act.delete'), 'danger', { 'aria-label': t('aria.delete', { name: pr.name }), onclick: e => doRemove(pr.name, e.currentTarget) }));
  const initial = (pr.email || pr.name).trim()[0].toUpperCase();
  return el('li', { class: 'card' + (pr.active ? ' active' : '') },
    avatar(pr, initial),
    el('div', { class: 'info' },
      el('div', { class: 'title' }, el('span', { class: 'name' }, pr.name), pr.active ? el('span', { class: 'badge' }, t('card.badge')) : ''),
      el('div', { class: 'meta' }, [pr.email, pr.plan ? t('card.plan', { plan: pr.plan }) : '', t('card.saved', { age: age(pr.syncedAt) })].filter(Boolean).join(' · '))),
    acts);
}

async function doUse(name, btn) { if (await run(window.api.use(cur, name), t('toast.switched', { name }), btn)) refresh(); }
async function doLaunch(name, parallel, btn) { if (await run(window.api.launch(cur, name, parallel), t(parallel ? 'toast.parallel' : 'toast.launched'), btn)) refresh(); }
async function doRemove(name, btn) { const r = await run(window.api.remove(cur, name, window.I18N.lang), '', btn); if (r && !r.cancelled) { toast(t('toast.removed', { name })); refresh(); } }
function doRename(name, cardEl) {
  const old = cardEl.querySelector('.acts');
  const inp = el('input', { type: 'text', maxlength: '64', value: name, 'aria-label': t('aria.newname', { name }), autocomplete: 'off' });
  const ok = withIcon('save', t('act.savename'), 'primary', { onclick: async e => { if (await run(window.api.rename(cur, name, inp.value.trim()), t('toast.renamed'), e.currentTarget)) refresh(); } });
  const no = el('button', { type: 'button', onclick: renderOverview }, t('act.cancel'));
  inp.addEventListener('keydown', e => { if (e.key === 'Enter') ok.click(); if (e.key === 'Escape') renderOverview(); });
  old.replaceWith(el('div', { class: 'acts' }, inp, ok, no)); inp.focus(); inp.select();
}

$('btnSave').addEventListener('click', async e => {
  const n = $('newName').value.trim();
  if (!n) { toast(t('save.needname'), true); $('newName').focus(); return; }
  if (await run(window.api.save(cur, n), t('toast.saved', { name: n }), e.currentTarget)) { $('newName').value = ''; refresh(); }
});
$('newName').addEventListener('keydown', e => { if (e.key === 'Enter') $('btnSave').click(); });
$('btnSync').addEventListener('click', async e => {
  const r = await run(window.api.sync(cur), '', e.currentTarget); if (!r) return;
  toast(r.action === 'updated' ? t('toast.updated', { name: r.name }) : r.action === 'created' ? t('toast.created', { name: r.name }) : t('toast.skipped')); refresh();
});
$('btnExport').addEventListener('click', async e => { const r = await run(window.api.uiExport(window.I18N.lang), '', e.currentTarget); if (r && !r.cancelled) toast(t('toast.exported', { n: r.count, file: r.file })); });
$('btnImport').addEventListener('click', async e => { const r = await run(window.api.uiImport(window.I18N.lang), '', e.currentTarget); if (r && !r.cancelled) toast(t('toast.imported', { n: r.written.length, theme: r.theme ? t('toast.themepart', { theme: r.theme }) : '' })); });

// ---- Đăng nhập tài khoản mới (OAuth trong trình duyệt, chạy trong thư mục tạm) ----
let loginState = null;   // { p, id, timer, view: 'wait' | 'done', manual, acc }
function stopLogin(cancelRemote = true) {
  if (!loginState) return;
  const s = loginState; loginState = null; clearInterval(s.timer);
  if (cancelRemote && s.id) window.api.loginCancel(s.p, s.id);
  $('login').hidden = true; $('login').textContent = ''; $('btnAdd').disabled = false;
}
function loginPanel(...kids) { const l = $('login'); l.textContent = ''; l.append(...kids); l.hidden = false; }
function rerenderLogin() { const s = loginState; if (!s) return; if (s.view === 'done') showDone(s.p, s.id, s.acc, $('loginName') ? $('loginName').value : ''); else showWaiting(s.p, s.manual); }
function showWaiting(p, manual) {
  const prov = providers.find(x => x.id === p);
  if (loginState) loginState.view = 'wait';
  loginPanel(el('h3', {}, manual ? t('login.manual', { label: prov.label }) : el('span', {}, el('span', { class: 'spin', 'aria-hidden': 'true' }), t('login.waiting', { label: prov.label }))),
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
$('btnAdd').addEventListener('click', async e => {
  const p = cur; stopLogin();
  const d = await run(window.api.loginStart(p), '', e.currentTarget); if (!d || cur !== p) return;
  $('btnAdd').disabled = true; loginState = { p, id: d.id, manual: d.manual, timer: null, view: 'wait' }; showWaiting(p, d.manual);
  if (d.manual) return;
  let ticks = 0;
  loginState.timer = setInterval(async () => {
    if (!loginState || loginState.id !== d.id) return;
    if (++ticks > 300) { stopLogin(); toast(t('login.timeout'), true); return; }
    const s = await window.api.loginStatus(p, d.id);
    if (s.ok && s.data && loginState && loginState.id === d.id) { clearInterval(loginState.timer); showDone(p, d.id, s.data); }
  }, 2000);
});

// ---- Khởi động ----
$('btnAdd').prepend(window.icon('user', 16), ' ');
$('btnSave').prepend(window.icon('save', 16), ' ');
$('btnSync').prepend(window.icon('refresh', 16), ' ');
$('btnExport').prepend(window.icon('export', 16), ' ');
$('btnImport').prepend(window.icon('import', 16), ' ');
(async () => {
  window.I18N.applyStatic(); renderPrefs();
  const p = await run(window.api.providers()); if (!p) return;
  providers = p; await select(providers[0].id);
})();
