// Style translation: node style values -> validated CSS declarations.
//
// Internal declaration maps use *logical, longhand* keys (padding-block-start,
// inline-size, ...). `finalize()` then collapses them into the shorthand a human would
// write (padding: 1rem 2rem) and orders them canonically.

import { PROPS } from './schema.js';
import { parseColor, toCss } from './color.js';
import { isDeclarationSafe } from './sanitize.js';
import { refsToVars } from './tokens.js';

const num = (n, digits = 3) => `${+Number(n).toFixed(digits)}`;

const LEN_UNIT = '(?:px|rem|em|%|vw|vh|svh|lvh|dvh|vmin|vmax|ch|ex|lh|cqw|cqh|cqi|cqb|deg|ms|s)';
const LEN_RE = new RegExp(`^-?(?:\\d+\\.?\\d*|\\.\\d+)${LEN_UNIT}$`);
const MATH_CHARS = /^[0-9a-z%.,+\-*/()\s]+$/i;
const ALLOWED_FUNCS = new Set(['calc', 'min', 'max', 'clamp', 'var']);

function isMath(text) {
  if (!/^(calc|min|max|clamp)\(/i.test(text) || !MATH_CHARS.test(text)) return false;
  for (const m of text.matchAll(/([a-z-]+)\(/gi)) if (!ALLOWED_FUNCS.has(m[1].toLowerCase())) return false;
  let depth = 0;
  for (const ch of text) {
    if (ch === '(') depth++;
    if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0;
}

export function createResolver({ tokenIndex, assetUrl = () => '', warn = () => {} }) {
  const refs = (value) => {
    const { css, missing } = refsToVars(value, tokenIndex);
    for (const m of missing) warn(`Unknown design token {${m}}`);
    if (missing.length) return null;
    // Whatever surrounds the {token} references is typed by the user and must not be able to escape the declaration.
    if (!isDeclarationSafe(css.replace(/var\(--[a-z0-9-]+\)/gi, 'x'))) {
      warn(`Value "${String(value).slice(0, 40)}" contains characters that are not allowed in a style`);
      return null;
    }
    return css;
  };

  const length = (value, def = {}) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'number') return value === 0 ? '0' : `${num(value)}px`;
    let s = String(value).trim();
    if (s === 'auto' || (def.autoAs && s === def.autoAs)) return def.auto ? def.autoAs || 'auto' : undefined;
    if (s.includes('{')) {
      s = refs(s);
      if (s === null) return undefined;
    }
    if (/^-?0+(\.0+)?(px|rem|em|%)?$/.test(s)) return '0';
    if (/^var\(--[a-z0-9-]+\)$/i.test(s)) return s;
    if (LEN_RE.test(s)) {
      if (!def.negative && s.startsWith('-')) {
        warn(`"${value}" cannot be negative here`);
        return undefined;
      }
      return s;
    }
    if (isMath(s)) return s;
    warn(`Invalid length "${value}"`);
    return undefined;
  };

  const color = (value) => {
    if (value === undefined || value === null || value === '') return undefined;
    let s = String(value).trim();
    if (s.includes('{')) {
      s = refs(s);
      return s === null ? undefined : s;
    }
    if (/^currentcolor$/i.test(s)) return 'currentcolor';
    if (/^transparent$/i.test(s)) return 'transparent';
    const parsed = parseColor(s);
    if (!parsed) {
      warn(`Invalid colour "${value}"`);
      return undefined;
    }
    return /^oklch\(/i.test(s) ? s.toLowerCase() : toCss(parsed);
  };

  const number = (value, def = {}) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'string' && value.includes('{')) {
      const s = refs(value);
      return s === null ? undefined : s;
    }
    const n = Number(value);
    if (!Number.isFinite(n)) {
      warn(`Invalid number "${value}"`);
      return undefined;
    }
    const lo = def.min ?? -Infinity;
    const hi = def.max ?? Infinity;
    return num(Math.min(hi, Math.max(lo, n)), def.digits ?? 3);
  };

  const enumValue = (value, def) => {
    if (value === undefined || value === null || value === '') return undefined;
    const s = String(value);
    if (def.options.includes(s)) return s.includes('{') ? refs(s) ?? undefined : s;
    if (s.includes('{')) return def.token ? refs(s) ?? undefined : undefined;
    warn(`"${s}" is not a valid ${def.label.toLowerCase()}`);
    return undefined;
  };

  const duration = (value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'number') return `${num(value, 0)}ms`;
    const s = String(value);
    if (s.includes('{')) return refs(s) ?? undefined;
    return /^\d+(\.\d+)?m?s$/.test(s) ? s : undefined;
  };

  const font = (value) => {
    if (!value) return undefined;
    const s = String(value).trim();
    if (s.includes('{')) return refs(s) ?? undefined;
    if (/^[\w\s"',-]+$/.test(s)) return s;
    warn(`Invalid font "${value}"`);
    return undefined;
  };

  const shadow = (value) => {
    const NEG = { negative: true };
    if (!value) return undefined;
    if (typeof value === 'string') return value.includes('{') ? refs(value) ?? undefined : undefined;
    if (!Array.isArray(value)) return undefined;
    const layers = [];
    for (const l of value) {
      const c = color(l.color ?? '#000000');
      if (!c) continue;
      layers.push(`${l.inset ? 'inset ' : ''}${length(l.x ?? 0, NEG) ?? '0'} ${length(l.y ?? 0, NEG) ?? '0'} ${length(l.blur ?? 0) ?? '0'} ${length(l.spread ?? 0, NEG) ?? '0'} ${c}`);
    }
    return layers.length ? layers.join(', ') : undefined;
  };

  const gradient = (g) => {
    if (!g || !Array.isArray(g.stops) || g.stops.length < 2) return undefined;
    const stops = g.stops.map((s) => {
      const c = color(s.color);
      return c ? `${c} ${num(Math.min(100, Math.max(0, Number(s.pos) || 0)))}%` : null;
    });
    if (stops.some((s) => !s)) return undefined;
    if (g.type === 'radial') {
      const at = PROPS.bgPosition.options.includes(g.position) ? g.position : 'center';
      return `radial-gradient(circle at ${at}, ${stops.join(', ')})`;
    }
    return `linear-gradient(${num(Number(g.angle ?? 180) || 0, 1)}deg, ${stops.join(', ')})`;
  };

  return { length, color, number, enumValue, duration, font, shadow, gradient, assetUrl, warn };
}

// ---------------------------------------------------------------- declaration building

const FLEX_ALIGN = { start: 'flex-start', end: 'flex-end', center: 'center', stretch: 'stretch', baseline: 'baseline' };
const FLEX_JUSTIFY = { start: 'flex-start', end: 'flex-end', center: 'center', between: 'space-between', around: 'space-around', evenly: 'space-evenly' };
const GRID_ALIGN = { ...FLEX_ALIGN, start: 'start', end: 'end' };
const GRID_JUSTIFY = { ...FLEX_JUSTIFY, start: 'start', end: 'end' };
const CONTENT_WIDTH = { narrow: 'var(--size-content-narrow)', normal: 'var(--size-content)', wide: 'var(--size-content-wide)' };

/** Keys that describe how a container lays out its children. */
export const LAYOUT_KEYS = ['layout', 'gap', 'rowGap', 'wrap', 'columns', 'minCol', 'align', 'justify', 'frameW', 'frameH', 'contentWidth'];

export const DEFAULT_FRAME = { w: 1200, h: 600 };

/**
 * Layout declarations for a container element (or a section's inner wrapper).
 * @returns {Map<string,string>}
 */
export function layoutDecls(res, r, { role = 'self', fallback = 'stack' } = {}) {
  const out = new Map();
  const mode = r.enumValue(res.layout, PROPS.layout) || fallback;
  const gap = r.length(res.gap, PROPS.gap);
  const rowGap = r.length(res.rowGap, PROPS.rowGap);
  const align = res.align;
  const justify = res.justify;

  if (role === 'inner') {
    const cw = res.contentWidth || 'normal';
    if (cw === 'full') {
      out.set('inline-size', '100%');
    } else {
      out.set('inline-size', `min(100% - 2 * var(--space-gutter), ${CONTENT_WIDTH[cw] || CONTENT_WIDTH.normal})`);
      out.set('margin-inline', 'auto');
    }
  }

  switch (mode) {
    case 'row':
      out.set('display', 'flex');
      if (res.wrap !== false) out.set('flex-wrap', 'wrap');
      if (gap) out.set('gap', gap);
      if (rowGap) out.set('row-gap', rowGap);
      if (FLEX_ALIGN[align]) out.set('align-items', FLEX_ALIGN[align]);
      if (FLEX_JUSTIFY[justify]) out.set('justify-content', FLEX_JUSTIFY[justify]);
      break;
    case 'grid': {
      out.set('display', 'grid');
      const cols = res.columns;
      if (cols === 'auto' || cols === undefined || cols === null || cols === '') {
        out.set('grid-template-columns', `repeat(auto-fit, minmax(min(${r.length(res.minCol, PROPS.minCol) || '16rem'}, 100%), 1fr))`);
      } else {
        const n = Math.min(12, Math.max(1, Math.round(Number(cols)) || 1));
        out.set('grid-template-columns', n === 1 ? '1fr' : `repeat(${n}, minmax(0, 1fr))`);
      }
      if (gap) out.set('gap', gap);
      if (rowGap) out.set('row-gap', rowGap);
      if (GRID_ALIGN[align]) out.set('align-items', GRID_ALIGN[align]);
      if (GRID_JUSTIFY[justify]) out.set('justify-content', GRID_JUSTIFY[justify]);
      break;
    }
    case 'frame': {
      const w = Number(res.frameW) || DEFAULT_FRAME.w;
      const h = Number(res.frameH) || DEFAULT_FRAME.h;
      out.set('display', 'block');
      out.set('position', 'relative');
      out.set('aspect-ratio', `${num(w, 0)} / ${num(h, 0)}`);
      out.set('container-type', 'inline-size');
      break;
    }
    case 'block':
      out.set('display', 'block');
      break;
    default:
      out.set('display', 'flex');
      out.set('flex-direction', 'column');
      if (gap) out.set('gap', gap);
      if (FLEX_ALIGN[align]) out.set('align-items', FLEX_ALIGN[align]);
      if (FLEX_JUSTIFY[justify]) out.set('justify-content', FLEX_JUSTIFY[justify]);
  }
  return out;
}

const SIDES = ['top', 'right', 'bottom', 'left'];
const LOGICAL = { top: 'block-start', right: 'inline-end', bottom: 'block-end', left: 'inline-start' };
const CORNERS = { radiusTL: 'border-top-left-radius', radiusTR: 'border-top-right-radius', radiusBR: 'border-bottom-right-radius', radiusBL: 'border-bottom-left-radius' };

/**
 * Everything except container layout: size, spacing, position, type, paint, effects.
 * @param {object} env { parentLayout, frame:{w,h}|null, natural:string|null }
 */
export function styleDecls(res, r, env = {}) {
  const out = new Map();
  const set = (k, v) => {
    if (v !== undefined && v !== null && v !== '') out.set(k, v);
  };

  // --- placement inside the parent
  if (env.parentLayout === 'frame') {
    out.set('position', 'absolute');
    const pct = (n) => (Number(n) === 0 ? '0' : `${num(n)}%`);
    set('inset-inline-start', pct(r.number(res.x, PROPS.x) ?? 0));
    set('inset-block-start', pct(r.number(res.y, PROPS.y) ?? 0));
    if (res.w !== undefined && res.w !== '') set('inline-size', `${r.number(res.w, PROPS.w)}%`);
    if (res.h !== undefined && res.h !== '') set('block-size', `${r.number(res.h, PROPS.h)}%`);
    if (res.z !== undefined && res.z !== '') set('z-index', r.number(res.z, PROPS.z));
  } else {
    const pos = r.enumValue(res.position, PROPS.position);
    if (pos && pos !== 'static') {
      set('position', pos);
      set('inset-block-start', r.length(res.top, PROPS.top));
      set('inset-inline-end', r.length(res.right, PROPS.right));
      set('inset-block-end', r.length(res.bottom, PROPS.bottom));
      set('inset-inline-start', r.length(res.left, PROPS.left));
    } else if (pos === 'static') {
      set('position', 'static');
    }
    if (res.z !== undefined && res.z !== '') set('z-index', r.number(res.z, PROPS.z));
    const as = r.enumValue(res.alignSelf, PROPS.alignSelf);
    if (as && as !== 'auto') set('align-self', FLEX_ALIGN[as] || as);
    const grow = r.number(res.grow, PROPS.grow);
    if (grow !== undefined && Number(grow) > 0) set('flex-grow', grow);
    set('flex-basis', r.length(res.basis, PROPS.basis));
    const span = r.number(res.colSpan, PROPS.colSpan);
    if (span !== undefined && Number(span) > 1) set('grid-column', `span ${span}`);
    const order = r.number(res.order, PROPS.order);
    if (order !== undefined && Number(order) !== 0) set('order', order);
    const shrink = r.number(res.shrink, PROPS.shrink);
    if (shrink !== undefined) set('flex-shrink', shrink);
    set('scroll-snap-align', r.enumValue(res.snapAlign, PROPS.snapAlign));
  }

  // --- size
  if (env.parentLayout !== 'frame' || res.w === undefined) set('inline-size', out.get('inline-size') ?? r.length(res.width, PROPS.width));
  if (env.parentLayout !== 'frame' || res.h === undefined) set('block-size', out.get('block-size') ?? r.length(res.height, PROPS.height));
  set('min-inline-size', r.length(res.minWidth, PROPS.minWidth));
  set('max-inline-size', r.length(res.maxWidth, PROPS.maxWidth));
  set('min-block-size', r.length(res.minHeight, PROPS.minHeight));
  set('max-block-size', r.length(res.maxHeight, PROPS.maxHeight));
  const ar = r.enumValue(res.aspectRatio, PROPS.aspectRatio);
  if (ar && !(env.parentLayout === 'frame' && res.h !== undefined)) set('aspect-ratio', ar);
  const ov = r.enumValue(res.overflow, PROPS.overflow);
  if (ov && ov !== 'visible') set('overflow', ov);
  else if (ov === 'visible') set('overflow', 'visible');
  set('overflow-x', r.enumValue(res.overflowX, PROPS.overflowX));
  const snap = r.enumValue(res.scrollSnap, PROPS.scrollSnap);
  if (snap && snap !== 'none') set('scroll-snap-type', snap);
  set('scroll-padding-inline', r.length(res.scrollPadding, PROPS.scrollPadding));
  if (res.hideScrollbar) set('scrollbar-width', 'none');

  // --- spacing
  for (const side of SIDES) {
    const cap = side[0].toUpperCase() + side.slice(1);
    set(`margin-${LOGICAL[side]}`, r.length(res[`margin${cap}`], PROPS[`margin${cap}`]));
    set(`padding-${LOGICAL[side]}`, r.length(res[`padding${cap}`], PROPS[`padding${cap}`]));
  }

  // --- typography
  set('font-family', r.font(res.fontFamily));
  let fontSize = r.length(res.fontSize, PROPS.fontSize);
  if (fontSize && env.frame && /^\d+(\.\d+)?px$/.test(fontSize)) {
    // Text inside a free-form frame scales with the frame (cqw), never below 12px.
    fontSize = `max(0.75rem, ${num((parseFloat(fontSize) / env.frame.w) * 100)}cqw)`;
  }
  set('font-size', fontSize);
  set('font-weight', r.enumValue(res.fontWeight, PROPS.fontWeight));
  set('font-style', r.enumValue(res.fontStyle, PROPS.fontStyle));
  set('line-height', r.number(res.lineHeight, PROPS.lineHeight));
  set('letter-spacing', r.length(res.letterSpacing, PROPS.letterSpacing));
  set('text-align', r.enumValue(res.textAlign, PROPS.textAlign));
  set('text-transform', r.enumValue(res.textTransform, PROPS.textTransform));
  set('text-decoration', r.enumValue(res.textDecoration, PROPS.textDecoration));
  const tw = r.enumValue(res.textWrap, PROPS.textWrap);
  if (tw && tw !== 'wrap') set('text-wrap', tw);
  set('color', r.color(res.color));
  set('stroke-width', r.number(res.iconStroke, PROPS.iconStroke));
  // --- background
  set('background-color', r.color(res.bgColor));
  const layers = [];
  const overlay = r.color(res.bgOverlay);
  if (overlay && res.bgImage) layers.push(`linear-gradient(${overlay}, ${overlay})`);
  const grad = r.gradient(res.gradient);
  if (grad) layers.push(grad);
  if (res.bgImage) {
    const url = r.assetUrl(res.bgImage);
    if (url) layers.push(`url("${url}")`);
    else r.warn('Background image is missing from the project assets');
  }
  if (layers.length) {
    set('background-image', layers.join(', '));
    if (res.bgImage) {
      set('background-size', r.enumValue(res.bgSize, PROPS.bgSize) || 'cover');
      set('background-position', r.enumValue(res.bgPosition, PROPS.bgPosition) || 'center');
      set('background-repeat', 'no-repeat');
    }
  }
  set('object-fit', r.enumValue(res.objectFit, PROPS.objectFit));
  set('object-position', r.enumValue(res.objectPosition, PROPS.objectPosition));

  // --- border + corners
  const bStyle = r.enumValue(res.borderStyle, PROPS.borderStyle) || 'solid';
  const bColor = r.color(res.borderColor);
  for (const side of SIDES) {
    const cap = side[0].toUpperCase() + side.slice(1);
    const w = r.length(res[`border${cap}`], PROPS[`border${cap}`]);
    if (w !== undefined) set(`border-${LOGICAL[side]}`, w === '0' ? '0' : `${w} ${bStyle}${bColor ? ` ${bColor}` : ''}`);
  }
  if (bColor && SIDES.every((s) => res[`border${s[0].toUpperCase()}${s.slice(1)}`] === undefined)) {
    // A colour change on its own (hover/focus states) needs a real property to target.
    set('border-color', bColor);
  }
  for (const [key, prop] of Object.entries(CORNERS)) set(prop, r.length(res[key], PROPS[key]));

  // --- effects
  set('box-shadow', r.shadow(res.shadow));
  const opacity = r.number(res.opacity, PROPS.opacity);
  if (opacity !== undefined) set('opacity', opacity);

  const filters = [];
  const f = (key, fn, unit = '') => {
    const v = r.number(res[key], PROPS[key]);
    if (v !== undefined) filters.push(`${fn}(${v}${unit})`);
  };
  f('blur', 'blur', 'px');
  for (const key of ['brightness', 'contrast', 'saturate']) {
    const v = r.number(res[key], PROPS[key]);
    if (v !== undefined) filters.push(`${key}(${num(Number(v) / 100)})`);
  }
  const gray = r.number(res.grayscale, PROPS.grayscale);
  if (gray !== undefined) filters.push(`grayscale(${num(Number(gray) / 100)})`);
  if (filters.length) set('filter', filters.join(' '));

  const bb = r.number(res.backdropBlur, PROPS.backdropBlur);
  const bs = r.number(res.backdropSaturate, PROPS.backdropSaturate);
  const backdrop = [bs !== undefined && `saturate(${num(Number(bs) / 100)})`, bb !== undefined && `blur(${bb}px)`].filter(Boolean).join(' ');
  if (backdrop) {
    set('backdrop-filter', backdrop);
    set('-webkit-backdrop-filter', backdrop);
  }

  const tx = r.length(res.translateX, PROPS.translateX);
  const ty = r.length(res.translateY, PROPS.translateY);
  if (tx !== undefined || ty !== undefined) set('translate', `${tx ?? '0'} ${ty ?? '0'}`);
  const rot = r.number(res.rotate, PROPS.rotate);
  if (rot !== undefined) set('rotate', `${rot}deg`);
  const sc = r.number(res.scale, PROPS.scale);
  if (sc !== undefined) set('scale', num(Number(sc) / 100));

  set('mix-blend-mode', r.enumValue(res.mixBlendMode, PROPS.mixBlendMode));
  set('cursor', r.enumValue(res.cursor, PROPS.cursor));

  // Out of sight but still read by assistive technology (a heading whose visible form is a picture).
  if (res.visuallyHidden) {
    set('position', 'absolute');
    set('inline-size', '1px');
    set('block-size', '1px');
    for (const side of SIDES) {
      set(`margin-${LOGICAL[side]}`, '-1px');
      set(`padding-${LOGICAL[side]}`, '0');
    }
    set('overflow', 'hidden');
    set('clip-path', 'inset(50%)');
    set('white-space', 'nowrap');
  }

  // --- visibility (natural display keeps un-hiding at larger sizes correct)
  if (env.natural !== undefined && env.natural !== null) out.set('display', res.hide ? 'none' : env.natural);
  else if (res.hide) out.set('display', 'none');
  return out;
}

// ---------------------------------------------------------------- collapsing + ordering

const BOX = {
  padding: ['padding-block-start', 'padding-inline-end', 'padding-block-end', 'padding-inline-start'],
  margin: ['margin-block-start', 'margin-inline-end', 'margin-block-end', 'margin-inline-start'],
  border: ['border-block-start', 'border-inline-end', 'border-block-end', 'border-inline-start'],
};
const RADII = ['border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius', 'border-bottom-left-radius'];

function collapse(map, shorthand, keys, { symmetric = true, pairs = false } = {}) {
  if (keys.every((k) => map.has(k))) {
    const [t, r, b, l] = keys.map((k) => map.get(k));
    let value = null;
    if (t === r && r === b && b === l) value = t;
    else if (symmetric && t === b && r === l) value = `${t} ${r}`;
    if (value !== null) {
      keys.forEach((k) => map.delete(k));
      map.set(shorthand, value);
      return;
    }
  }
  if (!pairs) return;
  // Only some sides are set: fall back to padding-block / padding-inline.
  for (const [axis, [a, b]] of [['block', [keys[0], keys[2]]], ['inline', [keys[3], keys[1]]]]) {
    if (!map.has(a) || !map.has(b)) continue;
    const [va, vb] = [map.get(a), map.get(b)];
    map.delete(a);
    map.delete(b);
    map.set(`${shorthand}-${axis}`, va === vb ? va : `${va} ${vb}`);
  }
}

const ORDER = [
  'display', 'position', 'inset', 'z-index', 'flex-direction', 'flex-wrap', 'flex-grow', 'flex-shrink', 'flex-basis', 'align-self', 'order',
  'grid-template-columns', 'grid-column', 'gap', 'row-gap', 'align-items', 'justify-content', 'container-type', 'aspect-ratio',
  'inline-size', 'min-inline-size', 'max-inline-size', 'block-size', 'min-block-size', 'max-block-size',
  'margin', 'padding', 'overflow',
  'font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration',   'text-wrap', 'color', 'stroke-width',, 'object', 'border', 'box-shadow', 'opacity', 'filter', '-webkit-backdrop-filter', 'backdrop-filter', 'translate', 'rotate', 'scale', 'mix-blend-mode', 'cursor', 'transition',
];

function rank(prop) {
  if (prop.startsWith('--')) return 999;
  for (let i = 0; i < ORDER.length; i++) {
    const key = ORDER[i];
    if (prop === key || prop.startsWith(`${key}-`)) return i;
  }
  return ORDER.length;
}

/** Collapses to shorthands and orders canonically. Returns [[prop, value], ...]. */
export function finalize(map) {
  const m = new Map(map);
  collapse(m, 'padding', BOX.padding, { pairs: true });
  collapse(m, 'margin', BOX.margin, { pairs: true });
  collapse(m, 'border', BOX.border, { symmetric: false });
  collapse(m, 'border-radius', RADII, { symmetric: false });
  return [...m.entries()]
    .map((entry, i) => ({ entry, i, r: rank(entry[0]) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.entry);
}

const RESET_VALUE = { display: 'block', position: 'static', 'container-type': 'normal', 'flex-direction': 'row', 'flex-wrap': 'nowrap' };
const INHERITED = new Set(['font-family', 'font-size', 'font-weight', 'font-style', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-wrap', 'color', 'cursor']);

/**
 * Declarations that differ from the previous (smaller) breakpoint. Keys that disappear
 * are reset so a layout change at a larger size really takes effect.
 */
export function diffDecls(prev, next) {
  const out = new Map();
  for (const [k, v] of next) if (prev.get(k) !== v) out.set(k, v);
  const unpositioned = next.get('position') === 'static' || (prev.has('position') && !next.has('position'));
  for (const k of prev.keys()) {
    if (next.has(k)) continue;
    // Insets mean nothing on a static box, so resetting them would only be noise.
    if (unpositioned && k.startsWith('inset-')) continue;
    out.set(k, RESET_VALUE[k] || (INHERITED.has(k) ? 'inherit' : 'initial'));
  }
  return out;
}

// ---------------------------------------------------------------- printing

const MULTILINE_PROPS = new Set(['transition', 'box-shadow', 'grid-template-columns', 'will-change', 'mask', 'src']);

function splitTopLevel(value) {
  const parts = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      parts.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  parts.push(cur.trim());
  return parts;
}

export function printDecl(prop, value, indent) {
  if (MULTILINE_PROPS.has(prop)) {
    const parts = splitTopLevel(value);
    if (parts.length > 1) {
      return `${indent}${prop}:\n${parts.map((p) => `${indent}  ${p}`).join(',\n')};`;
    }
  }
  return `${indent}${prop}: ${value};`;
}

export function printRule(selectors, decls, indent = '') {
  const sel = selectors.map((s) => `${indent}${s}`).join(',\n');
  return `${sel} {\n${decls.map(([p, v]) => printDecl(p, v, `${indent}  `)).join('\n')}\n${indent}}`;
}
