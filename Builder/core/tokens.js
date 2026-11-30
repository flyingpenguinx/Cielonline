// Design tokens, stored in the W3C Design Tokens Community Group format (draft 2025.10):
// `$type` / `$value`, structured colour + dimension values, `{group.token}` aliases and
// tool-specific data under `$extensions`. Other token tools can read the same JSON.

import { parseColor, toCss, toHex, readableOn, blend, contrastRatio } from './color.js';
import { isDeclarationSafe } from './sanitize.js';

export const EXT = 'cielonline';
export const DEFAULT_FLUID = { minVw: 320, maxVw: 1440 };

const trim = (n, digits = 4) => `${+n.toFixed(digits)}`;

/**
 * clamp() that ramps linearly between two viewport widths. Output is in rem so the
 * user's browser font-size preference still applies (SC 1.4.4 Resize Text).
 */
export function fluidClamp(minPx, maxPx, minVw = DEFAULT_FLUID.minVw, maxVw = DEFAULT_FLUID.maxVw) {
  const rem = (px) => px / 16;
  if (Math.abs(maxPx - minPx) < 0.001) return `${trim(rem(minPx))}rem`;
  const slope = (maxPx - minPx) / (maxVw - minVw);
  const intercept = rem(minPx - slope * minVw);
  const slopeVw = trim(slope * 100);
  const preferred = intercept >= 0 ? `${trim(intercept)}rem + ${slopeVw}vw` : `${slopeVw}vw - ${trim(-intercept)}rem`;
  return `clamp(${trim(rem(Math.min(minPx, maxPx)))}rem, ${preferred}, ${trim(rem(Math.max(minPx, maxPx)))}rem)`;
}

// ------------------------------------------------------------- constructors

export const color = (hex) => {
  const c = parseColor(hex);
  return {
    $type: 'color',
    $value: {
      colorSpace: 'srgb',
      components: [c.r, c.g, c.b].map((v) => +(v / 255).toFixed(4)),
      ...(c.a < 1 ? { alpha: +c.a.toFixed(3) } : {}),
      hex: toHex({ ...c, a: 1 }),
    },
  };
};
export const dim = (value, unit = 'rem') => ({ $type: 'dimension', $value: { value, unit } });
export const fluid = (minPx, maxPx, vw = DEFAULT_FLUID) => ({
  $type: 'dimension',
  $value: { value: +(maxPx / 16).toFixed(4), unit: 'rem' },
  $extensions: { [EXT]: { fluid: { min: +(minPx / 16).toFixed(4), max: +(maxPx / 16).toFixed(4), minVw: vw.minVw, maxVw: vw.maxVw } } },
});
export const family = (...names) => ({ $type: 'fontFamily', $value: names });
export const num = (value) => ({ $type: 'number', $value: value });
export const weight = (value) => ({ $type: 'fontWeight', $value: value });
export const duration = (ms) => ({ $type: 'duration', $value: { value: ms, unit: 'ms' } });
export const bezier = (...p) => ({ $type: 'cubicBezier', $value: p });
export const shadow = (...layers) => ({
  $type: 'shadow',
  $value: layers.map(([x, y, blur, spread, hex, alpha]) => ({
    color: { colorSpace: 'srgb', components: [0, 0, 0], alpha, hex },
    offsetX: { value: x, unit: 'px' },
    offsetY: { value: y, unit: 'px' },
    blur: { value: blur, unit: 'px' },
    spread: { value: spread, unit: 'px' },
  })),
});

// ------------------------------------------------------------- type scale

export const TYPE_STEPS = [
  ['xs', -2],
  ['sm', -1],
  ['base', 0],
  ['md', 1],
  ['lg', 2],
  ['xl', 3],
  ['2xl', 4],
  ['3xl', 5],
  ['4xl', 6],
];

/** Utopia-style fluid scale: one ratio at the smallest viewport, another at the largest. */
export function typeScale({ minBase = 16, maxBase = 18, minRatio = 1.2, maxRatio = 1.25, minVw = 320, maxVw = 1440 } = {}) {
  const out = {};
  for (const [name, step] of TYPE_STEPS) {
    out[name] = fluid(minBase * minRatio ** step, maxBase * maxRatio ** step, { minVw, maxVw });
  }
  return out;
}

// ------------------------------------------------------------- palettes

function mix(a, b, t) {
  const A = parseColor(a);
  const B = parseColor(b);
  return toHex({ r: A.r + (B.r - A.r) * t, g: A.g + (B.g - A.g) * t, b: A.b + (B.b - A.b) * t });
}

/** Muted text must still reach 4.5:1 on the page background and on cards (surface), so walk toward text colour. */
function mutedOn(text, bg) {
  const bgc = parseColor(bg);
  const surface = parseColor(mix(bg, text, 0.04));
  for (let t = 0.35; t <= 1.0001; t += 0.05) {
    const candidate = parseColor(mix(bg, text, t));
    if (contrastRatio(candidate, bgc) >= 4.5 && contrastRatio(candidate, surface) >= 4.5) return mix(bg, text, t);
  }
  return text;
}

/** Link colour: the brand colour, nudged toward the text colour only as far as needed for 4.5:1 on the page and on cards. */
function linkOn(primary, text, bg) {
  const bgc = parseColor(bg);
  const surface = parseColor(mix(bg, text, 0.04));
  for (let t = 0; t <= 1.0001; t += 0.05) {
    const candidate = parseColor(t === 0 ? primary : mix(primary, text, t));
    if (contrastRatio(candidate, bgc) >= 4.5 && contrastRatio(candidate, surface) >= 4.5) return t === 0 ? primary : mix(primary, text, t);
  }
  return text;
}

/** @param {{primary:string, secondary:string, accent:string, bg:string, text:string}} p */
export function paletteColors(p) {
  return {
    bg: p.bg,
    surface: mix(p.bg, p.text, 0.04),
    text: p.text,
    muted: mutedOn(p.text, p.bg),
    border: mix(p.bg, p.text, 0.14),
    primary: p.primary,
    'on-primary': readableOn(p.primary),
    link: linkOn(p.primary, p.text, p.bg),
    secondary: p.secondary,
    'on-secondary': readableOn(p.secondary),
    accent: p.accent,
    'on-accent': readableOn(p.accent),
  };
}

// Carried over from the previous builder: [primary, secondary, accent, background, text].
export const PALETTES = [
  { name: 'Future', primary: '#4f46e5', secondary: '#0f172a', accent: '#06b6d4', bg: '#ffffff', text: '#0f172a' },
  { name: 'Modern', primary: '#111827', secondary: '#1f2937', accent: '#3b82f6', bg: '#f9fafb', text: '#111827' },
  { name: 'Warm White', primary: '#c2410c', secondary: '#1c1917', accent: '#d97706', bg: '#fafaf5', text: '#292524' },
  { name: 'Cold', primary: '#0ea5e9', secondary: '#0f172a', accent: '#38bdf8', bg: '#f1f5f9', text: '#0f172a' },
  { name: 'Mono Noir', primary: '#000000', secondary: '#0a0a0a', accent: '#737373', bg: '#fafafa', text: '#171717' },
  { name: 'Soft Pastel', primary: '#7c3aed', secondary: '#faf5ff', accent: '#db2777', bg: '#ffffff', text: '#4c1d95' },
  { name: 'Forest', primary: '#15803d', secondary: '#052e16', accent: '#84cc16', bg: '#f7f9f4', text: '#14532d' },
  { name: 'Sunset', primary: '#e11d48', secondary: '#881337', accent: '#fb923c', bg: '#fff7ed', text: '#1f2937' },
  { name: 'Midnight', primary: '#818cf8', secondary: '#1e1b4b', accent: '#22d3ee', bg: '#0b1020', text: '#e5e7eb' },
];

export function applyPalette(tokens, palette) {
  const next = structuredClone(tokens);
  next.color ||= { $type: 'color' };
  for (const [name, hex] of Object.entries(paletteColors(palette))) next.color[name] = color(hex);
  return next;
}

// ------------------------------------------------------------- defaults

export const FONT_STACKS = {
  sans: ['system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica Neue', 'Arial', 'sans-serif'],
  serif: ['Iowan Old Style', 'Palatino Linotype', 'Palatino', 'Georgia', 'serif'],
  mono: ['ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
  rounded: ['ui-rounded', 'SF Pro Rounded', 'Hiragino Maru Gothic ProN', 'Quicksand', 'Nunito', 'system-ui', 'sans-serif'],
};

export function defaultTokens() {
  const spaceRem = [0, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];
  const space = { $type: 'dimension' };
  spaceRem.forEach((v, i) => {
    space[i] = dim(v);
  });
  space['section-sm'] = fluid(24, 48);
  space['section-md'] = fluid(40, 80);
  space['section-lg'] = fluid(64, 128);
  space.gutter = fluid(16, 32);

  return {
    color: { $type: 'color', ...Object.fromEntries(Object.entries(paletteColors(PALETTES[0])).map(([k, v]) => [k, color(v)])) },
    font: {
      family: {
        $type: 'fontFamily',
        sans: family(...FONT_STACKS.sans),
        serif: family(...FONT_STACKS.serif),
        mono: family(...FONT_STACKS.mono),
        body: { $type: 'fontFamily', $value: '{font.family.sans}' },
        heading: { $type: 'fontFamily', $value: '{font.family.sans}' },
      },
      size: { $type: 'dimension', ...typeScale() },
      weight: { $type: 'fontWeight', regular: weight(400), medium: weight(500), semibold: weight(600), bold: weight(700) },
    },
    leading: { $type: 'number', tight: num(1.15), snug: num(1.3), normal: num(1.55), relaxed: num(1.7) },
    space,
    size: {
      $type: 'dimension',
      'content-narrow': dim(42),
      content: dim(72),
      'content-wide': dim(90),
    },
    radius: { $type: 'dimension', sm: dim(0.25), md: dim(0.5), lg: dim(1), xl: dim(1.5), pill: dim(999, 'px') },
    shadow: {
      $type: 'shadow',
      sm: shadow([0, 1, 2, 0, '#000000', 0.05]),
      md: shadow([0, 4, 12, 0, '#000000', 0.08]),
      lg: shadow([0, 12, 32, 0, '#000000', 0.12]),
    },
    duration: { $type: 'duration', fast: duration(120), med: duration(220), slow: duration(360) },
    ease: { $type: 'cubicBezier', out: bezier(0.22, 1, 0.36, 1), 'in-out': bezier(0.65, 0, 0.35, 1) },
  };
}

// ------------------------------------------------------------- flatten / lookup

const isToken = (node) => node && typeof node === 'object' && '$value' in node;

/** @returns {Map<string,{path:string,type:string,value:any,ext:any}>} */
export function flattenTokens(tree) {
  const out = new Map();
  const walk = (node, path, inheritedType) => {
    if (!node || typeof node !== 'object') return;
    const type = node.$type || inheritedType;
    if (isToken(node)) {
      out.set(path.join('.'), { path: path.join('.'), type, value: node.$value, ext: node.$extensions?.[EXT] });
      return;
    }
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      walk(child, [...path, key], type);
    }
  };
  walk(tree, [], undefined);
  return out;
}

export const tokenVar = (path) => `--${path.replace(/\./g, '-')}`;
export const REF = /\{([a-z0-9][a-z0-9.-]*)\}/gi;

/** `{space.4}` -> `var(--space-4)`. Unknown references are returned in `missing`. */
export function refsToVars(text, index) {
  const missing = [];
  const css = String(text).replace(REF, (_, path) => {
    if (index && !index.has(path)) {
      missing.push(path);
      return '';
    }
    return `var(${tokenVar(path)})`;
  });
  return { css, missing };
}

// Plain identifiers (Georgia, system-ui, -apple-system) stay bare; anything else is quoted.
// Characters that could close the quote or the declaration are removed.
const q = (name) => {
  const clean = String(name).replace(/["'\\;{}<>\u0000-\u001f]/g, '').trim();
  return /^-?[a-z_][a-z0-9_-]*$/i.test(clean) ? clean : `"${clean}"`;
};

const dimCss = (d) => (typeof d === 'string' ? refsToVars(d).css : `${trim(d.value)}${d.unit}`);
const colorCss = (c) => {
  if (typeof c === 'string') return c.startsWith('{') ? refsToVars(c).css : c;
  const [r, g, b] = c.components.map((v) => v * 255);
  return toCss({ r, g, b, a: c.alpha ?? 1 });
};

/** CSS text for one flattened token (aliases stay live as var() references). */
export function tokenCss(tok) {
  const { type, value, ext } = tok;
  if (typeof value === 'string' && value.startsWith('{')) return refsToVars(value).css;
  if (ext?.fluid) return fluidClamp(ext.fluid.min * 16, ext.fluid.max * 16, ext.fluid.minVw, ext.fluid.maxVw);
  switch (type) {
    case 'color':
      return colorCss(value);
    case 'dimension':
      return dimCss(value);
    case 'duration':
      return `${trim(value.value)}${value.unit}`;
    case 'cubicBezier':
      return `cubic-bezier(${value.map((n) => trim(n)).join(', ')})`;
    case 'fontFamily':
      return Array.isArray(value) ? value.map(q).join(', ') : String(value);
    case 'shadow': {
      const layers = Array.isArray(value) ? value : [value];
      return layers
        .map((s) => `${s.inset ? 'inset ' : ''}${dimCss(s.offsetX)} ${dimCss(s.offsetY)} ${dimCss(s.blur)} ${dimCss(s.spread)} ${colorCss(s.color)}`)
        .join(', ');
    }
    default:
      return String(value);
  }
}

/** Follow aliases to a final literal CSS string (used by lint for contrast). */
export function resolveLiteral(index, path, depth = 0) {
  const tok = index.get(path);
  if (!tok || depth > 8) return null;
  if (typeof tok.value === 'string' && tok.value.startsWith('{')) {
    const next = /^\{([^}]+)\}$/.exec(tok.value.trim());
    return next ? resolveLiteral(index, next[1], depth + 1) : null;
  }
  return tokenCss(tok);
}

const TOKEN_PATH = /^[a-z0-9][a-z0-9.-]*$/i;

/** The CSS for a token, or null when the token cannot be written as one safe declaration. */
export function safeTokenCss(tok) {
  if (!TOKEN_PATH.test(tok.path)) return null;
  try {
    const css = tokenCss(tok);
    return css && isDeclarationSafe(css) ? css : null;
  } catch {
    return null;
  }
}

/** Emits the tokens as a :root block of custom properties. */
export function tokensToCss(tree, indent = '  ') {
  const lines = [];
  let lastGroup = '';
  for (const tok of flattenTokens(tree).values()) {
    const css = safeTokenCss(tok);
    if (css === null) continue;
    const group = tok.path.split('.').slice(0, tok.path.startsWith('font.') ? 2 : 1).join('.');
    if (group !== lastGroup && lines.length) lines.push('');
    lastGroup = group;
    lines.push(`${indent}${tokenVar(tok.path)}: ${css};`);
  }
  return lines.join('\n');
}

/** Pure DTCG export (what another tool would import). */
export function exportDtcg(tree) {
  return JSON.stringify(tree, null, 2);
}

export function validateTokens(tree) {
  const issues = [];
  const index = flattenTokens(tree);
  for (const tok of index.values()) {
    if (!tok.type) issues.push(`${tok.path}: missing $type`);
    if (typeof tok.value === 'string' && tok.value.startsWith('{')) {
      const target = tok.value.slice(1, -1);
      if (!index.has(target)) issues.push(`${tok.path}: alias ${tok.value} does not exist`);
    }
    if (safeTokenCss(tok) === null) issues.push(`${tok.path}: value or name cannot be written as CSS`);
  }
  return issues;
}

export function listTokens(tree, prefix) {
  return [...flattenTokens(tree).values()].filter((t) => t.path.startsWith(prefix));
}
