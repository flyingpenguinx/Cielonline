// Design linter: accessibility and robustness checks that run on the project model
// (not on a DOM), so they work identically in the editor, the CLI and the tests.
//
// Thresholds come straight from WCAG 2.2: text contrast 4.5:1 (3:1 for large text),
// non-text contrast and target size per SC 1.4.3 / 2.5.8. Ratios are NOT rounded:
// 4.499:1 fails.

import { BP_IDS, BP_META, NODE_TYPES, PROPS, roots } from './schema.js';
import { flattenTokens, resolveLiteral } from './tokens.js';
import { parseColor, blend, contrastRatio } from './color.js';
import { parseDeclarations, richTextToPlain } from './sanitize.js';
import { resolveAt } from './cascade.js';

const LEVEL_ORDER = { error: 0, warn: 1, info: 2 };
const subtreeHas = (node, type) => node.children.some((c) => c.type === type || subtreeHas(c, type));
const AA_NORMAL = 4.5;
const AA_LARGE = 3;
const MIN_TARGET = 24;
const COMFY_TARGET = 44;

export function lint(project, { compileWarnings = [] } = {}) {
  const index = flattenTokens(project.tokens);
  const issues = [];
  let order = 0;
  const add = (id, level, node, scope, message, hint = '') => issues.push({ id, level, nodeId: node?.id ?? null, scope, message, hint, order: order++ });

  const tokenLiteral = (value) => {
    const m = /^\{([^}]+)\}$/.exec(String(value).trim());
    return m ? resolveLiteral(index, m[1]) : String(value);
  };
  const colorOf = (value) => (value ? parseColor(tokenLiteral(value)) : null);
  const lenPx = (value, em = 16) => {
    if (value === undefined || value === null || value === '') return null;
    if (typeof value === 'number') return value;
    const s = String(value).trim();
    const ref = /^\{([^}]+)\}$/.exec(s);
    if (ref) {
      const tok = index.get(ref[1]);
      if (!tok) return null;
      if (tok.ext?.fluid) return tok.ext.fluid.min * 16;
      if (typeof tok.value === 'string') return lenPx(tok.value, em);
      if (tok.value && typeof tok.value === 'object' && 'unit' in tok.value) return tok.value.unit === 'px' ? tok.value.value : tok.value.value * 16;
      return null;
    }
    const m = /^(-?\d*\.?\d+)(px|rem|em)$/.exec(s);
    if (!m) return null;
    const n = parseFloat(m[1]);
    return m[2] === 'px' ? n : m[2] === 'rem' ? n * 16 : n * em;
  };
  const weightOf = (value) => {
    const n = parseInt(tokenLiteral(value ?? '400'), 10);
    return Number.isFinite(n) ? n : 400;
  };

  const body = project.site.body || {};
  const baseBg = colorOf(body.bgColor);
  const baseFg = colorOf(body.color);
  const baseSize = lenPx(body.fontSize) ?? 16;

  function checkRoot(rootInfo) {
    const scope = rootInfo.kind === 'page' ? rootInfo.page.name : rootInfo.kind === 'header' ? 'Site header' : 'Site footer';
    const ids = new Map();
    const headings = [];

    const start = Object.fromEntries(BP_IDS.map((bp) => [bp, { bg: baseBg, unknown: !baseBg, fg: baseFg, size: baseSize, weight: 400, frameW: null, hidden: false }]));

    const visit = (node, ctxIn, depth) => {
      const type = node.type;
      const p = node.props || {};
      const res = Object.fromEntries(BP_IDS.map((bp) => [bp, resolveAt(node, bp)]));
      const ctx = {};

      for (const bp of BP_IDS) {
        const r = res[bp];
        const parent = ctxIn[bp];
        let { bg, unknown } = parent;
        if (r.gradient || r.bgImage) unknown = true;
        else if (r.bgColor) {
          const c = colorOf(r.bgColor);
          if (c) {
            bg = c.a < 1 && parent.bg ? blend(c, parent.bg) : c;
            unknown = c.a < 1 && !parent.bg;
          }
        }
        const size = r.fontSize ? lenPx(r.fontSize, parent.size) ?? parent.size : parent.size;
        const mode = PROPS.layout.options.includes(r.layout) ? r.layout : 'stack';
        ctx[bp] = {
          bg,
          unknown,
          fg: r.color ? colorOf(r.color) ?? parent.fg : parent.fg,
          size,
          weight: r.fontWeight ? weightOf(r.fontWeight) : parent.weight,
          frameW: mode === 'frame' ? Number(r.frameW) || 1200 : parent.frameW,
          parentFrameW: parent.frameW,
          hidden: parent.hidden || !!r.hide,
        };
      }

      // ---- content
      if (type === 'heading') {
        const level = Math.min(6, Math.max(1, Math.round(Number(p.level)) || 2));
        headings.push({ level, node });
        if (!richTextToPlain(p.html)) add('empty-heading', 'warn', node, scope, 'This heading is empty.', 'Empty headings confuse screen-reader navigation. Add text or delete it.');
      }
      if (type === 'section' && (p.tag || 'section') === 'section' && !subtreeHas(node, 'heading')) {
        add('section-no-heading', 'info', node, scope, `“${node.name}” is a section without a heading.`, 'Give it a heading, or change its HTML tag to “div” in the Content tab.');
      }
      if (type === 'text' && !richTextToPlain(p.html)) add('empty-text', 'info', node, scope, 'This text block is empty.');
      if (type === 'button') {
        if (!richTextToPlain(p.html)) add('button-no-label', 'error', node, scope, 'This button has no label.', 'Buttons and links need visible text so everyone knows what they do.');
        if (!p.href || p.href === '#') add('link-nowhere', 'info', node, scope, 'This button does not link anywhere yet.', 'Pick a page or paste a URL.');
      }
      if (type === 'image') {
        if (!p.asset && !p.src) add('image-no-src', 'error', node, scope, 'This image has no picture yet.');
        else if (!p.decorative) {
          const alt = String(p.alt || '').trim();
          if (!alt) add('alt-missing', 'error', node, scope, 'This image has no description (alt text).', 'Describe what the image shows, or tick “Decorative” if it adds nothing.');
          else if (/\.(png|jpe?g|gif|webp|svg|avif)$/i.test(alt) || /^(image|img|photo|picture)\d*$/i.test(alt)) add('alt-filename', 'warn', node, scope, 'The alt text looks like a file name.', 'Describe what the image shows instead.');
        }
      }
      if (type === 'video') {
        if (!p.src) add('video-no-src', 'error', node, scope, 'This video has no source yet.');
        else if (!String(p.title || '').trim()) add('video-title', 'warn', node, scope, 'This video has no title.', 'The title is read aloud by screen readers.');
      }
      if (type === 'form') {
        if (!String(p.action || '').trim()) add('form-no-action', 'warn', node, scope, 'This form has nowhere to send its answers.', 'Paste the endpoint URL from a form service, or a mailto: address.');
        if (!(p.fields || []).length) add('form-no-fields', 'warn', node, scope, 'This form has no fields.');
        for (const f of p.fields || []) if (!String(f.label || '').trim()) add('form-label', 'error', node, scope, `A form field (${f.type}) has no label.`, 'Every input needs a visible label.');
      }
      if (type === 'embed') add('embed-unchecked', 'info', node, scope, 'Custom code is published exactly as written and is not checked.');

      // ---- ids
      const id = node.attrs?.id;
      if (id) {
        if (ids.has(id)) add('duplicate-id', 'error', node, scope, `The id “${id}” is used more than once on this page.`);
        ids.set(id, node);
      }

      // ---- naming (becomes the CSS class)
      if (depth === 1 && node.name === NODE_TYPES[type]?.label) add('name-section', 'info', node, scope, `Rename “${node.name}”: the name becomes the CSS class in your exported code.`);

      // ---- contrast
      if (type === 'heading' || type === 'text' || type === 'button') {
        reportContrast(node, scope, ctx);
      }

      // ---- size & overflow
      if (type === 'button') {
        for (const bp of BP_IDS) {
          const r = res[bp];
          if (ctx[bp].hidden) continue;
          const size = ctx[bp].size;
          const lh = Number(r.lineHeight) || 1.2;
          const padV = (lenPx(r.paddingTop, size) ?? 0) + (lenPx(r.paddingBottom, size) ?? 0);
          const height = Math.max(lenPx(r.minHeight, size) ?? 0, lenPx(r.height, size) ?? 0, size * lh + padV);
          if (height < MIN_TARGET) {
            add('target-size', 'error', node, scope, `At ${BP_META[bp].label.toLowerCase()} size this button is only about ${Math.round(height)}px tall.`, 'WCAG 2.2 (2.5.8, level AA) requires touch targets of at least 24×24 px.');
            break;
          }
          if (height < COMFY_TARGET && bp === 'base') add('target-comfy', 'info', node, scope, `This button is about ${Math.round(height)}px tall; 44px is more comfortable on phones.`, 'Advisory: 44×44 px is the stricter AAA target (2.5.5).');
        }
      }
      const base = res.base;
      const capped = typeof base.maxWidth === 'string' && /(%|vw)$/.test(base.maxWidth);
      for (const key of ['width', 'minWidth']) {
        const px = lenPx(base[key]);
        if (!capped && typeof base[key] === 'string' && /px$/.test(base[key]) && px > 320) {
          add('fixed-width', 'warn', node, scope, `A fixed ${key === 'width' ? 'width' : 'min width'} of ${px}px can overflow on small phones.`, 'Use a percentage, max-width, or a token instead.');
        }
      }
      if (ctx.base.parentFrameW && lenPx(base.fontSize) !== null && /px$/.test(String(base.fontSize || ''))) {
        const effective = (lenPx(base.fontSize) * 358) / ctx.base.parentFrameW;
        if (effective < 12) add('frame-text-small', 'warn', node, scope, `Text in a free-form frame shrinks to about ${effective.toFixed(1)}px on phones.`, 'It is clamped to 12px, which may overlap. Switch the frame to Stack at the mobile size.');
      }

      // ---- custom CSS
      for (const bp of BP_IDS) {
        const text = node.css?.[bp];
        if (!text) continue;
        const { decls } = parseDeclarations(text);
        for (const [prop, value] of decls) {
          if (/(^|[^d])vh\b/.test(value) && !/dvh|svh|lvh/.test(value)) add('css-vh', 'info', node, scope, `“${prop}: ${value}” uses vh.`, 'On phones 100vh is taller than the visible area. Prefer dvh or svh.');
          if (prop === 'outline' && /^(none|0)\b/.test(value)) add('css-outline', 'warn', node, scope, 'Custom CSS removes the focus outline.', 'Keyboard users need a visible focus indicator. Use :focus-visible styling instead.');
          if (/!important/.test(value)) add('css-important', 'info', node, scope, `“${prop}” uses !important.`);
        }
      }

      for (const child of node.children) visit(child, ctx, depth + 1);
    };

    function reportContrast(node, scope, ctx) {
      const failures = [];
      for (const bp of BP_IDS) {
        const c = ctx[bp];
        if (c.hidden) continue;
        const check = (fg, bg, label) => {
          if (!fg || !bg || c.unknown) return;
          const solid = fg.a < 1 ? blend(fg, bg) : fg;
          const ratio = contrastRatio(solid, bg);
          const large = c.size >= 24 || (c.size >= 18.66 && c.weight >= 700);
          const need = large ? AA_LARGE : AA_NORMAL;
          if (ratio < need) failures.push({ bp, ratio, need, label });
        };
        check(c.fg, c.bg, '');
        if (bp === 'base') {
          for (const st of ['hover', 'focus']) {
            const s = node.states?.[st];
            if (!s || !(s.color || s.bgColor)) continue;
            const fg = s.color ? colorOf(s.color) : c.fg;
            let bg = c.bg;
            if (s.bgColor) {
              const sc = colorOf(s.bgColor);
              if (sc) bg = sc.a < 1 && c.bg ? blend(sc, c.bg) : sc;
            }
            check(fg, bg, ` on ${st}`);
          }
        }
      }
      const uncertain = BP_IDS.every((bp) => ctx[bp].unknown) && !failures.length;
      if (failures.length) {
        const f = failures[0];
        add('contrast', 'error', node, scope, `Text contrast${f.label} is ${f.ratio.toFixed(2)}:1 at ${BP_META[f.bp].label.toLowerCase()} size; it needs ${f.need}:1.`, 'WCAG 2.2 SC 1.4.3. Pick a darker or lighter colour. The ratio is not rounded: 4.499:1 fails.');
      } else if (uncertain) {
        add('contrast-unknown', 'info', node, scope, 'Contrast can’t be checked automatically over an image or gradient.', 'Check it by eye, or add a solid overlay colour behind the text.');
      }
    }

    for (const child of rootInfo.node.children) visit(child, start, 1);
    return { headings, scope, rootInfo, ids };
  }

  const perRoot = roots(project).map(checkRoot);

  // Heading outline across header + page + footer, in document order.
  for (const page of project.pages) {
    const parts = perRoot.filter((x) => x.rootInfo.kind === 'header' || x.rootInfo.page === page || x.rootInfo.kind === 'footer');
    const list = [];
    const seenIds = new Map();
    for (const kind of ['header', 'page', 'footer']) {
      if (kind === 'header' && !page.useHeader) continue;
      if (kind === 'footer' && !page.useFooter) continue;
      const part = parts.find((x) => (kind === 'page' ? x.rootInfo.page === page : x.rootInfo.kind === kind));
      if (part) list.push(...part.headings);
      // Within one root duplicates are reported above; this catches the same id in the shared header/footer and the page.
      if (part) {
        for (const [id, node] of part.ids) {
          if (seenIds.has(id)) add('duplicate-id', 'error', node, page.name, `The id “${id}” is used in the shared header or footer and again on the page “${page.name}”.`);
          else seenIds.set(id, node);
        }
      }
    }
    const h1s = list.filter((h) => h.level === 1);
    const hasContent = page.root.children.length > 0;
    if (!h1s.length && hasContent) add('h1-missing', 'warn', page.root, page.name, `The page “${page.name}” has no main heading (H1).`, 'Search engines and screen-reader users use it to understand the page.');
    if (h1s.length > 1) add('h1-multiple', 'warn', h1s[1].node, page.name, `The page “${page.name}” has ${h1s.length} H1 headings.`, 'Use one H1 per page and H2–H6 for the rest.');
    let prev = 0;
    for (const h of list) {
      if (prev && h.level > prev + 1) add('heading-skip', 'warn', h.node, page.name, `Heading level jumps from H${prev} to H${h.level}.`, 'Do not skip levels; screen-reader users navigate by heading level.');
      prev = h.level;
    }
  }

  if (!project.site.baseUrl) add('no-base-url', 'info', null, 'Site', 'Add your site address in Site settings to generate a sitemap and canonical links.');

  // Lint already reports missing media sources in plainer words.
  for (const w of compileWarnings) {
    if (/has no source/i.test(w.message)) continue;
    add('compile', w.level === 'error' ? 'error' : w.level === 'info' ? 'info' : 'warn', w.nodeId ? { id: w.nodeId } : null, w.scope || 'Site', w.message);
  }

  return issues.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || a.order - b.order);
}

export function summarize(issues) {
  return {
    error: issues.filter((i) => i.level === 'error').length,
    warn: issues.filter((i) => i.level === 'warn').length,
    info: issues.filter((i) => i.level === 'info').length,
  };
}
