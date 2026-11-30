// Gap analysis: which CSS properties do real sites set that the builder cannot express?
//   node Builder/fidelity/gap.mjs <captureDir> [site ...]
// Reads <captureDir>/<site>/{desktop,mobile}.props.json written by capture.mjs.

import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { PROPS } from '../core/schema.js';

// CSS property -> builder property key that sets it. Keep this honest: only list real mappings.
const COVERED = {
  display: 'layout', 'flex-direction': 'layout', 'flex-wrap': 'wrap', 'justify-content': 'justify', 'align-items': 'align',
  gap: 'gap', 'row-gap': 'rowGap', 'column-gap': 'gap', 'grid-template-columns': 'columns', 'flex-grow': 'grow', 'flex-shrink': 'shrink', 'flex-basis': 'basis',
  'scroll-snap-type': 'scrollSnap', 'scroll-snap-align': 'snapAlign', 'scroll-padding-top': 'scrollPadding', 'stroke-width': 'iconStroke',
  'align-self': 'alignSelf', order: 'order', 'grid-column-start': 'colSpan', 'grid-column-end': 'colSpan',
  width: 'width', height: 'height', 'min-width': 'minWidth', 'max-width': 'maxWidth', 'min-height': 'minHeight', 'max-height': 'maxHeight',
  'aspect-ratio': 'aspectRatio', 'overflow-x': 'overflow', 'overflow-y': 'overflow',
  'margin-top': 'marginTop', 'margin-right': 'marginRight', 'margin-bottom': 'marginBottom', 'margin-left': 'marginLeft',
  'padding-top': 'paddingTop', 'padding-right': 'paddingRight', 'padding-bottom': 'paddingBottom', 'padding-left': 'paddingLeft',
  position: 'position', top: 'top', right: 'right', bottom: 'bottom', left: 'left', 'z-index': 'z',
  'font-family': 'fontFamily', 'font-size': 'fontSize', 'font-weight': 'fontWeight', 'font-style': 'fontStyle', 'line-height': 'lineHeight',
  'letter-spacing': 'letterSpacing', 'text-align': 'textAlign', 'text-transform': 'textTransform', 'text-decoration-line': 'textDecoration',
  'text-wrap-mode': 'textWrap', 'text-wrap-style': 'textWrap', color: 'color', 'background-color': 'bgColor', 'background-image': 'gradient|bgImage',
  'background-size': 'bgSize', 'background-position-x': 'bgPosition', 'background-position-y': 'bgPosition',
  'border-top-width': 'borderTop', 'border-right-width': 'borderRight', 'border-bottom-width': 'borderBottom', 'border-left-width': 'borderLeft',
  'border-top-style': 'borderStyle', 'border-right-style': 'borderStyle', 'border-bottom-style': 'borderStyle', 'border-left-style': 'borderStyle',
  'border-top-color': 'borderColor', 'border-right-color': 'borderColor', 'border-bottom-color': 'borderColor', 'border-left-color': 'borderColor',
  'border-top-left-radius': 'radiusTL', 'border-top-right-radius': 'radiusTR', 'border-bottom-right-radius': 'radiusBR', 'border-bottom-left-radius': 'radiusBL',
  'box-shadow': 'shadow', opacity: 'opacity', filter: 'blur|brightness|contrast|saturate|grayscale', 'backdrop-filter': 'backdropBlur',
  transform: 'translateX|translateY|rotate|scale', translate: 'translateX|translateY', rotate: 'rotate', scale: 'scale',
  'mix-blend-mode': 'mixBlendMode', cursor: 'cursor', 'transition-duration': 'transitionDuration', 'transition-timing-function': 'transitionEase',
  'object-fit': 'objectFit', 'object-position': 'objectPosition',
};

// Computed-style noise: logical aliases of properties already mapped, or values the browser derives on its own.
const NOISE = /^(block-size|inline-size|min-block-size|min-inline-size|max-block-size|max-inline-size|margin-(block|inline)|padding-(block|inline)|inset(-|$)|border-(block|inline)|border-(start|end)|overflow-(block|inline)|perspective-origin|transform-origin|text-size-adjust|d$|cx$|cy$|r$|rx$|ry$|x$|y$|interactivity|view-transition|-webkit-|caret-color|column-rule-color|outline-color|text-emphasis-color|text-decoration-color|scrollbar-color|accent-color|flood-color|lighting-color|stop-color|stroke-width|stroke$|fill$|fill-|stroke-|marker|shape-rendering|paint-order|text-rendering|vector-effect|dominant-baseline|alignment-baseline|baseline-|math-|speak|app-region|container-|contain-intrinsic|content-visibility|field-sizing|anchor-|position-anchor|position-try|position-visibility|font-synthesis|font-kerning|font-optical-sizing|font-palette|font-variation|font-variant-(ligatures|east|numeric|position|emoji)|hyphenate|line-break|orphans|widows|print-color|color-scheme|color-interpolation|image-rendering|isolation|text-orientation|writing-mode|unicode-bidi|direction|rubby|ruby|page$|break-|columns|column-(count|fill|span|width)|empty-cells|border-collapse|border-spacing|caption-side|table-layout|quotes|counter|text-underline-position|text-combine|text-spacing|text-box|overflow-anchor|overscroll|scroll-(padding|margin|snap-stop|timeline|behavior)|offset|shape-(outside|margin|image)|forced-color|zoom$|appearance|background-(attachment|blend-mode|origin)|will-change|animation-(timeline|range|composition|delay|direction|fill|iteration|play|duration|timing)|transition-(behavior|delay)|touch-action|user-modify|resize|pointer-events|text-indent|text-shadow|word-spacing|font-feature|font-stretch|font-size-adjust|font-variant-caps|font-variant-alternates|list-style-image|list-style-position|ime-mode|initial-letter|math-style)/;

// Things that matter to a real site even though the plain property map above does not cover them. Each is judged individually below.
const WATCH = ['position', 'clip-path', 'mask-image', 'mask-size', 'mask-position', 'mask-repeat', 'transform-origin', 'white-space-collapse', 'text-overflow', 'overflow-wrap', 'word-break', 'list-style-type', 'text-shadow', 'outline-style', 'outline-width', 'outline-offset', 'visibility', 'pointer-events', 'user-select', 'vertical-align', 'align-content', 'justify-items', 'justify-self', 'place-items', 'grid-template-rows', 'grid-row-start', 'grid-auto-flow', 'grid-auto-rows', 'grid-auto-columns', 'flex-shrink', 'background-repeat', 'background-clip', 'text-underline-offset', 'text-decoration-style', 'text-decoration-thickness', 'transition-property', 'transition-delay', 'animation-name', 'scroll-snap-type', 'scroll-snap-align', 'will-change', 'box-sizing', 'font-variant-numeric', 'font-feature-settings', 'font-kerning', 'font-synthesis-weight', 'text-rendering', 'hyphens', 'tab-size', 'text-indent', 'word-spacing', 'columns', 'column-count', 'float', 'clear', 'resize', 'content', 'object-view-box', 'line-clamp', '-webkit-line-clamp', '-webkit-box-orient', '-webkit-font-smoothing', 'perspective', 'transform-style', 'backface-visibility', 'filter', 'isolation', 'appearance', 'touch-action', 'overscroll-behavior-x', 'scroll-behavior', 'scroll-margin-top', 'scroll-padding-top', 'inset', 'fill', 'stroke', 'stroke-width'];

const root = process.argv[2];
const only = process.argv.slice(3);
const sites = (only.length ? only : readdirSync(root)).filter((s) => existsSync(join(root, s, 'desktop.props.json')));
const have = new Set(Object.keys(PROPS));
for (const [css, keys] of Object.entries(COVERED)) for (const k of keys.split('|')) if (!have.has(k)) console.error(`WARN map points to unknown builder prop ${css} -> ${k}`);

const agg = new Map(); // css prop -> { sites:Set, n:number, samples:Map }
for (const site of sites) {
  for (const label of ['desktop', 'mobile']) {
    const props = JSON.parse(readFileSync(join(root, site, `${label}.props.json`), 'utf8'));
    for (const [p, info] of Object.entries(props)) {
      if (COVERED[p]) continue;
      const e = agg.get(p) || { sites: new Set(), n: 0, samples: new Map() };
      e.sites.add(site);
      e.n += label === 'desktop' ? info.n : 0;
      for (const [v, c] of info.top) e.samples.set(v, (e.samples.get(v) || 0) + c);
      agg.set(p, e);
    }
  }
}
const rows = [...agg.entries()]
  .filter(([p]) => !NOISE.test(p) || WATCH.includes(p))
  .map(([p, e]) => ({ p, sites: e.sites.size, n: e.n, sample: [...e.samples.entries()].sort((a, b) => b[1] - a[1]).slice(0, 2).map(([v]) => (v.length > 38 ? v.slice(0, 38) + '…' : v)).join(' | ') }))
  .sort((a, b) => b.sites - a.sites || b.n - a.n);
console.log(`sites analysed: ${sites.join(', ')}`);
console.log(`builder properties: ${have.size}; CSS properties mapped: ${Object.keys(COVERED).length}`);
console.log(`\nUNCOVERED CSS properties used by real sites (after removing logical aliases / UA noise)\n`);
for (const r of rows.slice(0, 70)) console.log(`${String(r.sites).padStart(2)}/${sites.length} sites  ${String(r.n).padStart(5)} el  ${r.p.padEnd(30)} ${r.sample}`);
