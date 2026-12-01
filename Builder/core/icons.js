// Inline icon set. Stroke icons on a 24x24 grid; stroke/fill live in one CSS rule
// (.icon) in the generated stylesheet, so the markup stays tiny.

const R = (x, y, w, h, rx = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}"/>`;
const C = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}"/>`;
const P = (d) => `<path d="${d}"/>`;

export const ICONS = {
  'arrow-right': P('M5 12h14') + P('m12 5 7 7-7 7'),
  'arrow-left': P('M19 12H5') + P('m12 19-7-7 7-7'),
  'arrow-up': P('M12 19V5') + P('m5 12 7-7 7 7'),
  'arrow-down': P('M12 5v14') + P('m19 12-7 7-7-7'),
  'arrow-up-right': P('M7 17 17 7') + P('M7 7h10v10'),
  check: P('M20 6 9 17l-5-5'),
  x: P('M18 6 6 18') + P('m6 6 12 12'),
  plus: P('M5 12h14') + P('M12 5v14'),
  minus: P('M5 12h14'),
  menu: P('M4 6h16') + P('M4 12h16') + P('M4 18h16'),
  'chevron-right': P('m9 18 6-6-6-6'),
  'chevron-left': P('m15 18-6-6 6-6'),
  'chevron-down': P('m6 9 6 6 6-6'),
  'chevron-up': P('m18 15-6-6-6 6'),
  star: P('m12 2.5 2.9 6.1 6.6.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6L2.5 9.5l6.6-.9z'),
  heart: P('M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 22l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8z'),
  mail: R(3, 5, 18, 14, 2) + P('m3 7 9 6 9-6'),
  phone: P('M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z'),
  'map-pin': P('M20 10c0 6-8 12-8 12S4 16 4 10a8 8 0 0 1 16 0z') + C(12, 10, 3),
  calendar: R(3, 4, 18, 18, 2) + P('M16 2v4') + P('M8 2v4') + P('M3 10h18'),
  clock: C(12, 12, 10) + P('M12 6v6l4 2'),
  globe: C(12, 12, 10) + P('M2 12h20') + P('M12 2a15 15 0 0 1 0 20 15 15 0 0 1 0-20'),
  link: P('M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7') + P('M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7'),
  lock: R(3, 11, 18, 11, 2) + P('M7 11V7a5 5 0 0 1 10 0v4'),
  user: P('M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2') + C(12, 7, 4),
  home: P('m3 10 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z') + P('M9 22V12h6v10'),
  search: C(11, 11, 8) + P('m21 21-4.3-4.3'),
  camera: P('M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z') + C(12, 13, 4),
  play: P('M6 3l14 9-14 9z'),
  'shopping-bag': P('M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z') + P('M3 6h18') + P('M16 10a4 4 0 0 1-8 0'),
  'credit-card': R(1, 4, 22, 16, 2) + P('M1 10h22'),
  zap: P('M13 2 3 14h9l-1 8 10-12h-9z'),
  sun: C(12, 12, 4) + P('M12 2v2') + P('M12 20v2') + P('m4.9 4.9 1.4 1.4') + P('m17.7 17.7 1.4 1.4') + P('M2 12h2') + P('M20 12h2') + P('m4.9 19.1 1.4-1.4') + P('m17.7 6.3 1.4-1.4'),
  moon: P('M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'),
  shield: P('M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z'),
  award: C(12, 8, 6) + P('M15.5 13.9 17 23l-5-3-5 3 1.5-9.1'),
  briefcase: R(2, 7, 20, 14, 2) + P('M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16'),
  image: R(3, 3, 18, 18, 2) + C(9, 9, 2) + P('m21 15-5-5L5 21'),
  send: P('m22 2-7 20-4-9-9-4z') + P('M22 2 11 13'),
  download: P('M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4') + P('m7 10 5 5 5-5') + P('M12 15V3'),
  'external-link': P('M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6') + P('M15 3h6v6') + P('M10 14 21 3'),
  sparkles: P('m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z') + P('M19 3v4') + P('M21 5h-4'),
  leaf: P('M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.5 19 2c1 2 2 4.2 2 8 0 5.5-4.8 10-10 10z') + P('M2 21c0-3 1.9-5.5 5-6.3'),
  coffee: P('M18 8h1a4 4 0 0 1 0 8h-1') + P('M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z') + P('M6 1v3') + P('M10 1v3') + P('M14 1v3'),
  info: C(12, 12, 10) + P('M12 16v-4') + P('M12 8h.01'),
  alert: P('m10.3 3.9-8.4 14.5A2 2 0 0 0 3.6 21.4h16.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z') + P('M12 9v4') + P('M12 17h.01'),
  code: P('m16 18 6-6-6-6') + P('m8 6-6 6 6 6'),
  smile: C(12, 12, 10) + P('M8 14s1.5 2 4 2 4-2 4-2') + P('M9 9h.01') + P('M15 9h.01'),
  music: P('M9 18V5l12-2v13') + C(6, 18, 3) + C(18, 16, 3),
  dollar: P('M12 1v22') + P('M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6'),
  chart: P('M12 20V10') + P('M18 20V4') + P('M6 20v-4'),
  target: C(12, 12, 10) + C(12, 12, 6) + C(12, 12, 2),
};

export const ICON_NAMES = Object.keys(ICONS);

export function iconSvg(name, { className = '', attrs = '' } = {}) {
  const inner = ICONS[name] || ICONS.star;
  return `<svg${className ? ` class="${className}"` : ''} viewBox="0 0 24 24" aria-hidden="true" focusable="false"${attrs}>${inner}</svg>`;
}
