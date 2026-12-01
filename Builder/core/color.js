// Colour parsing and WCAG 2.2 contrast maths. Thresholds are compared unrounded, as the
// W3C "Understanding SC 1.4.3" text requires (4.499:1 must fail 4.5:1).

const NAMED = {
  transparent: [0, 0, 0, 0],
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
  orange: [255, 165, 0, 1],
  purple: [128, 0, 128, 1],
};

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round = (n) => Math.round(n);

function parseHex(text) {
  const hex = text.slice(1);
  if (![3, 4, 6, 8].includes(hex.length) || /[^0-9a-f]/i.test(hex)) return null;
  const full = hex.length <= 4 ? [...hex].map((c) => c + c).join('') : hex;
  const n = (i) => parseInt(full.slice(i, i + 2), 16);
  return { r: n(0), g: n(2), b: n(4), a: full.length === 8 ? n(6) / 255 : 1 };
}

function splitArgs(inner) {
  const [main, alpha] = inner.split('/').map((s) => s.trim());
  const parts = main.includes(',') ? main.split(',').map((s) => s.trim()) : main.split(/\s+/);
  if (alpha !== undefined) parts.push(alpha);
  return parts;
}

function num(token, scale = 1) {
  if (token === undefined || token === '') return NaN;
  if (token.endsWith('%')) return (parseFloat(token) / 100) * scale;
  return parseFloat(token);
}

function hslToRgb(h, s, l) {
  const hue = ((h % 360) + 360) % 360;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0) * 255, f(8) * 255, f(4) * 255];
}

// OKLCH -> linear-light sRGB, unclamped (Björn Ottosson's OKLab matrices).
function oklchToLinear(L, C, hDeg) {
  const h = (hDeg * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ ** 3;
  const m = m_ ** 3;
  const s = s_ ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
}

export function oklchToRgb(L, C, hDeg) {
  return oklchToLinear(L, C, hDeg).map((v) => {
    const c = clamp(v, 0, 1);
    return (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) * 255;
  });
}

/** True when the OKLCH colour can be shown in sRGB without clipping any channel. */
export function oklchInGamut(L, C, hDeg) {
  return oklchToLinear(L, C, hDeg).every((v) => v >= -0.0005 && v <= 1.0005);
}

/**
 * Hex for an OKLCH colour. Out-of-gamut colours lose chroma (not lightness or hue) until they fit,
 * because clipping channels, which oklchToRgb does, shifts the hue.
 */
export function oklchToHex(L, C, hDeg) {
  let chroma = Math.max(0, C);
  if (!oklchInGamut(L, chroma, hDeg)) {
    let lo = 0;
    let hi = chroma;
    for (let i = 0; i < 24; i++) {
      const mid = (lo + hi) / 2;
      if (oklchInGamut(L, mid, hDeg)) lo = mid;
      else hi = mid;
    }
    chroma = lo;
  }
  const [r, g, b] = oklchToRgb(clamp(L, 0, 1), chroma, hDeg);
  return toHex({ r, g, b });
}

export function rgbToOklch({ r, g, b }) {
  const lin = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  const l = 0.4122214708 * lin[0] + 0.5363325363 * lin[1] + 0.0514459929 * lin[2];
  const m = 0.2119034982 * lin[0] + 0.6806995451 * lin[1] + 0.1073969566 * lin[2];
  const s = 0.0883024619 * lin[0] + 0.2817188376 * lin[1] + 0.6299787005 * lin[2];
  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);
  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_;
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_;
  const bb = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_;
  return { L, C: Math.hypot(a, bb), h: ((Math.atan2(bb, a) * 180) / Math.PI + 360) % 360 };
}

/** @returns {{r:number,g:number,b:number,a:number}|null} */
export function parseColor(input) {
  const text = String(input ?? '').trim().toLowerCase();
  if (!text) return null;
  if (text.startsWith('#')) return parseHex(text);
  if (NAMED[text]) {
    const [r, g, b, a] = NAMED[text];
    return { r, g, b, a };
  }
  const fn = /^(rgba?|hsla?|oklch)\(([^)]*)\)$/.exec(text);
  if (!fn) return null;
  const args = splitArgs(fn[2]);
  if (args.length < 3) return null;
  let rgb;
  const alpha = args[3] === undefined ? 1 : clamp(num(args[3], 1), 0, 1);
  if (fn[1].startsWith('rgb')) {
    rgb = args.slice(0, 3).map((t) => clamp(num(t, 255), 0, 255));
  } else if (fn[1].startsWith('hsl')) {
    rgb = hslToRgb(parseFloat(args[0]), clamp(num(args[1], 1), 0, 1), clamp(num(args[2], 1), 0, 1));
  } else {
    rgb = oklchToRgb(clamp(num(args[0], 1), 0, 1), Math.max(0, num(args[1], 0.4)), parseFloat(args[2]) || 0);
  }
  if (rgb.some(Number.isNaN) || Number.isNaN(alpha)) return null;
  return { r: rgb[0], g: rgb[1], b: rgb[2], a: alpha };
}

export function isColorValue(text) {
  return parseColor(text) !== null || /^currentcolor$/i.test(String(text).trim());
}

const hex2 = (n) => round(clamp(n, 0, 255)).toString(16).padStart(2, '0');

export function toHex({ r, g, b, a = 1 }) {
  return `#${hex2(r)}${hex2(g)}${hex2(b)}${a < 1 ? hex2(a * 255) : ''}`;
}

export function withAlpha(color, alpha) {
  const c = typeof color === 'string' ? parseColor(color) : color;
  if (!c) return null;
  return { ...c, a: clamp(alpha, 0, 1) };
}

/** CSS text for a parsed colour: hex when opaque, space-separated rgb() when translucent. */
export function toCss(c) {
  if (c.a >= 1) return toHex(c);
  return `rgb(${round(c.r)} ${round(c.g)} ${round(c.b)} / ${+c.a.toFixed(3)})`;
}

export function relativeLuminance({ r, g, b }) {
  const [R, G, B] = [r, g, b].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * R + 0.7152 * G + 0.0722 * B;
}

/** Composite a (possibly translucent) foreground over an opaque background. */
export function blend(fg, bg) {
  const a = fg.a ?? 1;
  return {
    r: fg.r * a + bg.r * (1 - a),
    g: fg.g * a + bg.g * (1 - a),
    b: fg.b * a + bg.b * (1 - a),
    a: 1,
  };
}

export function contrastRatio(fg, bg) {
  const l1 = relativeLuminance(fg);
  const l2 = relativeLuminance(bg);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

/** Best of black/white text for a background, by actual contrast. */
export function readableOn(bg) {
  const c = typeof bg === 'string' ? parseColor(bg) : bg;
  if (!c) return '#000000';
  return contrastRatio({ r: 255, g: 255, b: 255 }, c) >= contrastRatio({ r: 0, g: 0, b: 0 }, c) ? '#ffffff' : '#000000';
}

/**
 * A 50..900 ramp from one brand colour, stepping OKLCH lightness while holding hue.
 * Perceptually even steps mean predictable contrast between neighbouring shades.
 */
export function rampFrom(color) {
  const c = typeof color === 'string' ? parseColor(color) : color;
  if (!c) return null;
  const { C, h } = rgbToOklch(c);
  const steps = { 50: 0.97, 100: 0.93, 200: 0.86, 300: 0.77, 400: 0.68, 500: 0.6, 600: 0.52, 700: 0.44, 800: 0.35, 900: 0.27 };
  const out = {};
  for (const [name, L] of Object.entries(steps)) {
    const chroma = C * (1 - Math.abs(L - 0.6) * 0.9);
    const [r, g, b] = oklchToRgb(L, chroma, h);
    out[name] = toHex({ r, g, b });
  }
  return out;
}
