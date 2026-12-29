// Đo tương phản bảng màu của renderer/style.css (WCAG). Khi đổi màu, sửa bảng T cho khớp rồi chạy: node scripts/contrast.js
'use strict';
const L = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
const R = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); };
const mix = (fg, bg, a) => '#' + [1, 3, 5].map(i => Math.round(parseInt(fg.slice(i, i + 2), 16) * a + parseInt(bg.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, '0')).join('');
const T = {
  dark: { bg: '#0f1115', s1: '#151820', s2: '#1b1f29', s3: '#232834', field: '#7a8499', text: '#e8eaf0', muted: '#98a0b0', accent: '#ff910b', ink: '#ff910b', on: '#1a1204', ok: '#4ade80', warn: '#fbbf24', bad: '#f87171', focus: '#93c5fd' },
  light: { bg: '#f5f6f9', s1: '#ffffff', s2: '#eef0f5', s3: '#e3e6ee', field: '#6b7486', text: '#161a22', muted: '#566074', accent: '#ff910b', ink: '#b45309', on: '#1a1204', ok: '#166534', warn: '#854d0e', bad: '#b91c1c', focus: '#1d4ed8' },
};
const AV = ['#1d4ed8', '#6d28d9', '#be185d', '#0f766e', '#b45309', '#3f6212', '#0369a1', '#86198f'];
let bad = 0;
for (const [n, t] of Object.entries(T)) {
  console.log('== ' + n);
  const chipBg = c => mix('#808080', c, .14);   // nền chip rgba(127,127,127,.14)
  const rows = [
    ['chữ / nền', t.text, t.bg, 4.5], ['chữ / thẻ s1', t.text, t.s1, 4.5], ['chữ / dòng đang dùng s2', t.text, t.s2, 4.5],
    ['chữ phụ / nền', t.muted, t.bg, 4.5], ['chữ phụ / s1', t.muted, t.s1, 4.5], ['chữ phụ / s2', t.muted, t.s2, 4.5], ['chữ phụ / s3 (nút)', t.muted, t.s3, 4.5],
    ['chữ nút chính / cam', t.on, t.accent, 4.5],
    ['ok / chip trên s2', t.ok, chipBg(t.s2), 4.5], ['warn / chip trên s1', t.warn, chipBg(t.s1), 4.5], ['bad / chip trên s1', t.bad, chipBg(t.s1), 4.5],
    ['bad (lý do) / nền', t.bad, t.bg, 4.5], ['warn (lý do) / nền', t.warn, t.bg, 4.5],
    ['viền ô nhập / s1', t.field, t.s1, 3], ['viền ô nhập / nền', t.field, t.bg, 3], ['focus / nền', t.focus, t.bg, 3], ['focus / s2', t.focus, t.s2, 3],
    ['cam dùng làm viền, vạch / nền', t.ink, t.bg, 3], ['cam dùng làm viền / s1', t.ink, t.s1, 3],
  ];
  for (const [k, a, b, min] of rows) { const r = R(a, b); const ok = r >= min; if (!ok) bad++; console.log((ok ? 'đạt   ' : 'KHÔNG ') + r.toFixed(2).padStart(6) + '  (cần ' + min + ')  ' + k); }
  AV.forEach(c => { const r = R('#ffffff', c); if (r < 4.5) { bad++; console.log('KHÔNG ' + r.toFixed(2) + '  chữ trắng / avatar ' + c); } });
}
console.log(bad ? '\nCÓ ' + bad + ' mục không đạt' : '\nTất cả đạt (avatar chữ trắng cũng ≥ 4,5:1)');
