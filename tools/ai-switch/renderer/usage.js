'use strict';
// Thanh "đã dùng" của một tài khoản, dùng chung cho cửa sổ chính và bảng ở khay. Chỉ nhận { at, windows: [{ key, pct, resetsAt }] }.
(function () {
  const t = (k, v) => window.I18N.t(k, v);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const name = k => k === 'five_hour' ? t('usage.five_hour') : k === 'seven_day' ? t('usage.seven_day') : k.startsWith('seven_day_') ? t('usage.seven_day') + ' ' + k.slice(10) : k.startsWith('min_') ? t('usage.min', { n: k.slice(4) }) : k;
  function left(ts) { const m = Math.max(1, Math.ceil((ts * 1000 - Date.now()) / 60000)), h = Math.floor(m / 60), d = Math.floor(h / 24); return d ? t('usage.left.d', { d, h: h % 24 }) : h ? t('usage.left.h', { h, m: m % 60 }) : t('usage.left.m', { m }); }
  const when = ts => new Date(ts * 1000).toLocaleString(window.I18N.lang === 'vi' ? 'vi-VN' : 'en-GB', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' });
  // Dự báo là ước lượng nên chỉ nói tới giờ.
  function around(ts) { const d = new Date(Math.round(ts / 3600) * 3600000), n = new Date(), k = x => x.toDateString(), m = new Date(n); m.setDate(n.getDate() + 1); return t('usage.around', { h: d.getHours(), day: k(d) === k(n) ? t('usage.today') : k(d) === k(m) ? t('usage.tomorrow') : d.toLocaleDateString(window.I18N.lang === 'vi' ? 'vi-VN' : 'en-GB', { day: '2-digit', month: '2-digit' }) }); }
  function ago(ts) { const m = Math.floor((Date.now() / 1000 - ts) / 60); return m < 1 ? t('usage.now') : m < 60 ? t('usage.ago.m', { n: m }) : m < 1440 ? t('usage.ago.h', { n: Math.floor(m / 60) }) : t('usage.ago.d', { n: Math.floor(m / 1440) }); }
  // who: tên tài khoản (cho trình đọc màn hình); emptyText: chữ khi chưa có số liệu ('' thì để trống).
  function bars(u, who, emptyText) {
    const box = el('div', 'usage');
    if (!u || !u.windows.length) { if (emptyText) box.append(el('span', 'uempty', emptyText)); return box; }
    for (const w of u.windows) {
      const line = el('div', 'uline'), m = el('div', 'ubar' + (w.pct >= 95 ? ' bad' : w.pct >= 80 ? ' warn' : '')), fill = el('i');
      fill.style.width = Math.max(w.pct, w.pct > 0 ? 2 : 0) + '%'; m.append(fill);
      m.setAttribute('role', 'meter'); m.setAttribute('aria-valuemin', '0'); m.setAttribute('aria-valuemax', '100'); m.setAttribute('aria-valuenow', String(w.pct)); m.setAttribute('aria-label', t('usage.aria', { name: who, win: name(w.key) }));
      line.append(el('span', 'uname', name(w.key)), m, el('span', 'upct', Math.round(w.pct) + '%'), el('span', 'ureset', w.reset ? t('usage.gone', { at: when(w.resetsAt) }) : t('usage.reset', { left: left(w.resetsAt), at: when(w.resetsAt) })));
      box.append(line);
      if (w.forecast) box.append(el('div', 'ufore' + (w.forecast.hitAt ? ' warn' : ''), w.forecast.hitAt ? t('usage.hit', { when: around(w.forecast.hitAt) }) : t('usage.enough')));
    }
    box.append(el('span', 'uat', t('usage.at', { ago: ago(u.at) })));
    return box;
  }
  window.usageBars = bars;
})();
