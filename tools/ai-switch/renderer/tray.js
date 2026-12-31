'use strict';
// Bảng thao tác nhanh ở khay: mức đã dùng của mọi tài khoản, chuyển hoặc mở bằng một lần bấm. Tự cập nhật mỗi 3 giây khi đang mở (chỉ đọc số liệu trên máy, không gọi mạng).
(function () {
  const $ = id => document.getElementById(id), t = (k, v) => window.I18N.t(k, v), api = window.api;
  let busy = false, last = '';
  const el = (tag, cls, ...kids) => { const n = document.createElement(tag); if (cls) n.className = cls; n.append(...kids.filter(k => k != null && k !== '')); return n; };
  const say = (msg, bad) => { $('tpMsg').textContent = msg; $('tpMsg').classList.toggle('err', !!bad); fit(); };
  const errText = r => { const k = 'err.' + r.code, m = r.code ? t(k, r.params || {}) : ''; return m && m !== k ? m : r.error || t('err.generic'); };
  const fit = () => { api.panelSize(Math.ceil($('tp').getBoundingClientRect().height)); };
  async function act(fn, okMsg) {
    if (busy) return; busy = true; document.body.classList.add('busy');
    try { const r = await fn(); say(r.ok ? okMsg : errText(r), !r.ok); } finally { busy = false; document.body.classList.remove('busy'); last = ''; await load(); }
  }
  function row(p, x) {
    const bad = x.health && x.health.state === 'relogin';
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn';
    let action = b;
    if (bad) { b.textContent = t('act.relogin'); b.onclick = () => api.openMain(); }
    else if (p.managed) { b.textContent = t('tray.open'); b.onclick = () => act(() => api.launch(p.id, x.name, true), t('toast.parallel', { name: x.name })); }
    else if (x.active) action = el('span', 'chip ok', window.icon('check', 12), t('card.badge'));
    else { b.textContent = t('act.switch'); b.onclick = () => act(() => api.use(p.id, x.name), t('toast.switched', { name: x.name })); }
    if (action === b) b.setAttribute('aria-label', b.textContent + ' ' + x.name);
    const chips = [];
    if (x.limited != null) chips.push(el('span', 'chip warn', t('tray.limited')));
    if (x.useFirst) { const c = el('span', 'chip ok', t('usage.first')); chips.push(c); }
    if (bad) chips.push(el('span', 'chip bad', t('health.relogin')));
    const n = el('div', 'tpacct' + (x.active ? ' active' : ''), el('div', 'tptop', el('b', 'name', x.label || x.name), ...chips, el('span', 'grow'), action), window.usageBars(x.usage, x.name, t('usage.none')));
    n.setAttribute('role', 'group'); n.setAttribute('aria-label', x.name); n.dataset.name = x.name; n.dataset.provider = p.id; return n;
  }
  function draw(d) {
    const list = $('tpList'), focus = document.activeElement && document.activeElement.closest && document.activeElement.closest('.tpacct');
    const keep = focus ? [focus.dataset.provider, focus.dataset.name] : null;
    list.textContent = '';
    const provs = d.providers.filter(p => p.profiles.length);
    for (const p of provs) {
      const seen = new Set();   // gom bản trùng: giữ bản đang dùng, nếu không thì bản đầu
      const rows = [...p.profiles].sort((a, b) => (b.active - a.active) || (b.pinned - a.pinned) || a.name.localeCompare(b.name)).filter(x => !x.id || (!seen.has(x.id) && seen.add(x.id)));
      list.append(el('h2', 'tph', p.label), ...rows.map(x => row(p, x)));
    }
    if (!provs.length) list.append(el('p', 'help', t('tray.empty')));
    $('tpLive').textContent = d.live ? t('tray.live.on') : t('tray.live.off'); $('tpLive').className = 'chip' + (d.live ? ' ok' : '');
    $('tpLiveRow').hidden = d.live || !provs.some(p => p.id === 'claude');
    $('tpRefresh').hidden = d.noCheck || !provs.some(p => p.id === 'claude');
    if (keep) { const n = [...list.querySelectorAll('.tpacct')].find(x => x.dataset.provider === keep[0] && x.dataset.name === keep[1]); const b = n && n.querySelector('button'); if (b) b.focus(); }
    fit();
  }
  async function load() {
    const r = await api.quick(); if (!r.ok) { say(errText(r), true); return; }
    const sig = JSON.stringify(r.data) + Math.floor(Date.now() / 60000);   // vẽ lại khi số liệu đổi hoặc mỗi phút (để "còn bao lâu" đúng)
    if (sig !== last) { last = sig; draw(r.data); }
  }
  async function refreshAll() {
    if (busy) return; busy = true; document.body.classList.add('busy');
    const d = await api.quick(), rows = d.ok ? (d.data.providers.find(p => p.id === 'claude') || { profiles: [] }).profiles.filter(x => !(x.health && x.health.state === 'relogin' && x.health.reason !== 'rejected')) : [];
    let fails = 0, i = 0;
    for (const x of rows) { say(t('check.running', { name: x.name, i: ++i, n: rows.length })); const r = await api.healthCheck('claude', x.name); if (!r.ok || r.data.state === 'unknown') fails++; await load(); }
    busy = false; document.body.classList.remove('busy'); say(fails ? t('tray.refreshed.fail', { n: fails }) : t('tray.refreshed'), !!fails); load();
  }
  window.I18N.applyStatic();
  $('tpRefresh').append(window.icon('refresh', 16), ' ', t('tray.refresh')); $('tpRefresh').onclick = refreshAll;
  $('tpOpen').textContent = t('tray.openApp'); $('tpOpen').onclick = () => api.openMain();
  $('tpLiveBtn').onclick = () => act(() => api.liveSet(true), t('toast.liveOn'));
  document.addEventListener('keydown', e => { if (e.key === 'Escape') api.panelClose(); });
  load(); setInterval(() => { if (!busy) load(); }, 3000);
})();
