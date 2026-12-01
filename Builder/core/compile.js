// The compiler: project JSON -> a static website (HTML + one stylesheet + assets).
//
// It is pure (no DOM, no I/O, no clocks, no randomness), so the same project always
// yields byte-identical output. The editor canvas renders exactly this output, which is
// why what you see while editing is what gets exported.

import { escapeHtml, slugify, sanitizeUrl, isExternalUrl, sanitizeRichText, parseDeclarations } from './sanitize.js';
import { BP_IDS, NODE_TYPES, PROPS, STATES, baseName, normalizeProject, roots } from './schema.js';
import { flattenTokens, tokensToCss } from './tokens.js';
import { parseColor, toCss } from './color.js';
import { iconSvg } from './icons.js';
import { resolveAt, hidesAnywhere } from './cascade.js';
import { createResolver, layoutDecls, styleDecls, finalize, diffDecls, printRule, DEFAULT_FRAME } from './css.js';

export const GENERATOR = 'Cielonline Builder';

const RESERVED = new Set(['btn', 'btn--primary', 'icon', 'skip-link', 'sr-only', 'field', 'field--check']);
const VOID_TAGS = new Set(['img', 'hr', 'input', 'br']);
const ANIMATABLE = new Set(['translate', 'rotate', 'scale', 'opacity', 'box-shadow', 'background-color', 'color', 'border-color', 'filter', 'backdrop-filter']);
const ROLES = new Set(['navigation', 'banner', 'contentinfo', 'main', 'region', 'list', 'listitem', 'group', 'search', 'img', 'presentation', 'none', 'status', 'alert', 'article', 'complementary', 'form']);
const FIELD_TYPES = new Set(['text', 'email', 'tel', 'url', 'number', 'textarea', 'select', 'checkbox']);
const AUTOCOMPLETE = { name: 'name', email: 'email', tel: 'tel', phone: 'tel' };
const MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/svg+xml': 'svg', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico', 'video/mp4': 'mp4', 'video/webm': 'webm' };

const PLACEHOLDER_IMG = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800"><rect width="1200" height="800" fill="#e5e7eb"/><g fill="none" stroke="#9ca3af" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"><rect x="420" y="260" width="360" height="280" rx="24"/><circle cx="520" cy="350" r="26"/><path d="M440 520l120-110 80 70 60-50 80 90"/></g></svg>',
)}`;

const indent = (lines, n = 1) => lines.map((l) => (l ? `${'  '.repeat(n)}${l}` : l));
const cssComment = (text) => String(text).replace(/\/\*|\*\/|[<>]/g, '').replace(/[\r\n]+/g, ' ').trim();
const cssUrl = (url) => String(url).replace(/["'()\\\s]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`);

function layoutMode(res) {
  return PROPS.layout.options.includes(res.layout) ? res.layout : 'stack';
}

function mimeOf(asset) {
  return asset.mime || /^data:([^;,]+)/.exec(asset.data || '')?.[1] || '';
}

function parseVideo(src) {
  const s = String(src || '').trim();
  let m = /(?:youtube\.com\/(?:watch\?(?:[^#]*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/i.exec(s);
  if (m) return { kind: 'youtube', id: m[1] };
  m = /vimeo\.com\/(?:video\/)?(\d{5,})/i.exec(s);
  if (m) return { kind: 'vimeo', id: m[1] };
  return { kind: 'file' };
}

// ------------------------------------------------------------------ main entry

/**
 * @param {object} input  project JSON
 * @param {{editor?:boolean}} options  editor: add data-nid hooks, placeholders, inline asset data
 */
export function compile(input, options = {}) {
  const editor = !!options.editor;
  const project = normalizeProject(input);
  const warnings = [];
  const seenWarnings = new Set();
  let current = { nodeId: null, scope: '' };
  const warn = (message, level = 'warn') => {
    const key = `${current.nodeId}|${message}`;
    if (seenWarnings.has(key)) return;
    seenWarnings.add(key);
    warnings.push({ level, nodeId: current.nodeId, scope: current.scope, message });
  };

  const tokenIndex = flattenTokens(project.tokens);

  // ---- pages -> files
  const pageInfos = [];
  {
    const slugs = project.pages.map((p) => {
      const s = slugify(p.slug, '');
      return s === 'index' ? '' : s;
    });
    const home = Math.max(0, slugs.indexOf(''));
    const usedFiles = new Set();
    project.pages.forEach((page, i) => {
      const isHome = i === home;
      let file = isHome ? 'index.html' : `${slugs[i] || slugify(page.name, `page-${i + 1}`)}.html`;
      let n = 2;
      while (usedFiles.has(file)) file = `${file.replace(/(-\d+)?\.html$/, '')}-${n++}.html`;
      usedFiles.add(file);
      pageInfos.push({ page, file, slug: isHome ? '' : file.replace(/\.html$/, ''), isHome });
    });
  }
  const fileBySlug = new Map(pageInfos.map((p) => [p.slug, p.file]));

  // ---- assets
  const exportAssets = new Map();
  const usedAssetFiles = new Set();
  const assetPath = (id) => {
    if (exportAssets.has(id)) return exportAssets.get(id).path;
    const asset = project.assets[id];
    const mime = mimeOf(asset);
    const raw = String(asset.name || id);
    const ext = MIME_EXT[mime] || (/\.([a-z0-9]{2,5})$/i.exec(raw)?.[1] || 'bin').toLowerCase();
    const stem = slugify(raw.replace(/\.[a-z0-9]{2,5}$/i, ''), 'file');
    let path = `assets/${stem}.${ext}`;
    let n = 2;
    while (usedAssetFiles.has(path)) path = `assets/${stem}-${n++}.${ext}`;
    usedAssetFiles.add(path);
    exportAssets.set(id, { id, path, mime, dataUrl: asset.data || '' });
    return path;
  };
  const assetUrl = (value) => {
    if (!value) return '';
    const asset = project.assets[value];
    if (asset) return editor ? cssUrl(asset.data || asset.url || '') : assetPath(value);
    const url = sanitizeUrl(value);
    return url && !url.startsWith('page:') ? cssUrl(url) : '';
  };
  const assetSrc = (value) => {
    if (!value) return '';
    const asset = project.assets[value];
    if (asset) return editor ? asset.data || asset.url || '' : assetPath(value);
    const url = sanitizeUrl(value);
    return url && !url.startsWith('page:') ? url : '';
  };

  const r = createResolver({ tokenIndex, assetUrl, warn });

  const resolveHref = (raw) => {
    const url = sanitizeUrl(raw);
    if (!url) return '';
    const m = /^page:([a-z0-9-]*)(#.*)?$/i.exec(url);
    if (!m) return url;
    const file = fileBySlug.get(m[1].toLowerCase());
    if (!file) {
      warn(`A link points to a page that no longer exists ("${m[1] || 'home'}")`);
      return '#';
    }
    return `${file}${m[2] || ''}`;
  };
  const rich = (html) => sanitizeRichText(html).replace(/href="(page:[^"]*)"/g, (_, u) => `href="${escapeHtml(resolveHref(u) || '#')}"`);

  // ---- class names (deterministic, BEM-flavoured)
  // Elements that share a name, are styled identically and sit in the same kind of parent share one class, like a
  // person writing ".nav-link" once; what they contain does not matter, because a class only styles its own element.
  // The first one in the document names it.
  const names = new Map();
  {
    const used = new Set(RESERVED);
    const take = (base, scope) => {
      let cls = base;
      if (used.has(cls) && scope) cls = `${scope}-${base}`;
      const stem = cls;
      let n = 2;
      while (used.has(cls)) cls = `${stem}-${n++}`;
      used.add(cls);
      return cls;
    };
    // form field ids are built from the form's class, so a form keeps its own class
    const sigOf = (node) => (node.type === 'form' ? null : JSON.stringify([node.type, baseName(node.name).toLowerCase(), node.props?.tag ?? null, node.style, node.states, node.css]));
    const nameTree = (node, block, scope, parentInfo, pool) => {
      const isBlock = block === null;
      const sig = sigOf(node);
      const key = sig && `${sig}|${JSON.stringify(parentInfo)}`;
      let shared = key && pool.get(key);
      if (!shared) {
        const cls = isBlock ? take(slugify(node.name, 'block'), scope) : take(`${block}__${slugify(node.name, 'item')}`);
        const entry = { cls };
        const sep = isBlock ? '__' : '-';
        if (node.type === 'section') entry.inner = take(`${cls}${sep}inner`);
        if (node.type === 'details') entry.body = take(`${cls}${sep}body`);
        shared = { entry, kidPool: isBlock ? new Map() : pool };
        if (key) pool.set(key, shared);
      }
      names.set(node.id, shared.entry);
      const inner = childInfo(node, parentInfo);
      for (const child of node.children) nameTree(child, isBlock ? shared.entry.cls : block, scope, inner, shared.kidPool);
    };
    for (const root of roots(project)) {
      const scope = root.kind === 'page' ? slugify(pageInfos.find((p) => p.page === root.page).slug, 'home') : root.kind;
      const rootCls = root.kind === 'page' ? take(`page-${scope}`) : take(`site-${root.kind}`);
      names.set(root.node.id, { cls: rootCls, isRoot: true });
      const noParent = { parentLayout: {}, frame: {} };
      const inner = childInfo(root.node, noParent);
      const pool = new Map();
      for (const child of root.node.children) nameTree(child, null, scope, inner, pool);
    }
  }

  const features = { forms: false };
  const emittedRules = new Set();

  // ---------------------------------------------------------------- rules

  /** Builds the base / per-breakpoint / state declarations for one element. */
  function buildRule(node, cls, spec, info) {
    const rule = { sel: `.${cls}`, base: [], bps: {}, states: {} };
    const hasHide = hidesAnywhere(node);
    let prev = null;
    const transitionProps = new Set();

    for (const st of spec.states ? STATES : []) {
      const state = node.states?.[st];
      if (!state || !Object.keys(state).length) continue;
      const baseRes = resolveAt(node, 'base');
      const merged = { ...state };
      // translate / filter are composites: a hover that only sets Y must keep the base X.
      for (const group of [['translateX', 'translateY'], ['blur', 'brightness', 'contrast', 'saturate', 'grayscale']]) {
        if (group.some((k) => k in state)) for (const k of group) if (!(k in merged) && k in baseRes) merged[k] = baseRes[k];
      }
      const decls = finalize(styleDecls(merged, r, {}));
      if (!decls.length) continue;
      rule.states[st] = decls;
      for (const [k] of decls) if (ANIMATABLE.has(k)) transitionProps.add(k);
    }

    BP_IDS.forEach((bp) => {
      const res = resolveAt(node, bp);
      const own = new Map();
      let layoutDisplay = null;
      if (spec.layout) {
        for (const [k, v] of layoutDecls(res, r, { role: spec.layout === 'inner' ? 'inner' : 'self' })) own.set(k, v);
        layoutDisplay = own.get('display') ?? null;
      }
      if (spec.style) {
        // A section with a set height is a one-cell grid so that its inner wrapper (which carries the layout) fills it and align/justify centre within the visible box.
        const hasHeight = res.height !== undefined && res.height !== '' && res.height !== 'auto';
        const sized = node.type === 'section' && (hasHeight || !!res.minHeight);
        const natural = hasHide ? spec.natural(layoutDisplay, node, sized) : null;
        for (const [k, v] of styleDecls(res, r, { parentLayout: info.parentLayout[bp], frame: info.frame[bp], natural })) own.set(k, v);
        if (natural === null && node.type === 'section') {
          if (sized) own.set('display', 'grid');
          else if (prev?.get('display') === 'grid') own.set('display', 'block');
        }
      }
      if (spec.states && transitionProps.size) {
        const duration = r.duration(resolveAt(node, 'base').transitionDuration) || 'var(--duration-fast)';
        const ease = r.enumValue(resolveAt(node, 'base').transitionEase, PROPS.transitionEase) || 'var(--ease-out)';
        own.set('transition', [...transitionProps].map((p) => `${p} ${duration} ${ease}`).join(', '));
      }
      const custom = [];
      if (spec.custom && node.css?.[bp]) {
        const { decls, errors } = parseDeclarations(node.css[bp]);
        for (const e of errors) warn(`Custom CSS (${bp}) ignored "${e.declaration}": ${e.reason}`);
        custom.push(...decls);
      }
      const decls = bp === 'base' ? finalize(own) : finalize(diffDecls(prev, own));
      const all = [...decls, ...custom];
      if (bp === 'base') rule.base = all;
      else if (all.length) rule.bps[bp] = all;
      prev = own;
    });
    return rule;
  }

  const naturalDisplay = {
    section: (d, node, sized) => (sized ? 'grid' : 'block'),
    details: () => 'block',
    container: (d) => d || 'block',
    form: (d) => d || 'block',
    heading: () => 'block',
    text: (d, node) => (['span', 'small'].includes(node.props.tag) ? 'inline' : node.props.tag === 'li' ? 'list-item' : 'block'),
    button: () => 'inline-flex',
  };

  function childInfo(node, info) {
    const parentLayout = {};
    const frame = {};
    for (const bp of BP_IDS) {
      const res = resolveAt(node, bp);
      const mode = layoutMode(res);
      parentLayout[bp] = mode;
      frame[bp] = mode === 'frame' ? { w: Number(res.frameW) || DEFAULT_FRAME.w } : info.frame[bp];
    }
    return { parentLayout, frame };
  }

  // ---------------------------------------------------------------- HTML

  const present = ([, v]) => v !== undefined && v !== null && v !== false;
  const attrString = (list) =>
    list
      .filter(present)
      .map(([k, v]) => (v === true ? ` ${k}` : ` ${k}="${escapeHtml(v)}"`))
      .join('');

  function elem(tag, attrs, content) {
    let open = `<${tag}${attrString(attrs)}>`;
    if (open.length > 100) {
      const lines = attrs.filter(present).map(([k, v]) => (v === true ? k : `${k}="${escapeHtml(v)}"`));
      open = [`<${tag}`, ...lines.map((l) => `  ${l}`), '>'].join('\n');
    }
    const multi = open.includes('\n');
    if (VOID_TAGS.has(tag)) return open.split('\n');
    if (content === null || content === undefined || content === '' || (Array.isArray(content) && !content.length)) return `${open}</${tag}>`.split('\n');
    if (typeof content === 'string' && !multi) return [`${open}${content}</${tag}>`];
    if (typeof content === 'string') return [...open.split('\n'), ...indent([content]), `</${tag}>`];
    return [...open.split('\n'), ...indent(content), `</${tag}>`];
  }

  function userAttrs(node) {
    const out = [];
    const a = node.attrs || {};
    if (a.id && /^[A-Za-z][\w-]*$/.test(a.id)) out.push(['id', a.id]);
    if (a['aria-label']) out.push(['aria-label', String(a['aria-label']).slice(0, 200)]);
    if (a.title) out.push(['title', String(a.title).slice(0, 200)]);
    if (a.lang && /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(a.lang)) out.push(['lang', a.lang]);
    if (a.role && ROLES.has(a.role)) out.push(['role', a.role]);
    for (const [k, v] of Object.entries(a)) if (/^data-[a-z0-9-]+$/.test(k)) out.push([k, String(v).slice(0, 200)]);
    return out;
  }

  const extraClass = (node) =>
    String(node.attrs?.class || '')
      .split(/\s+/)
      .filter((c) => /^[A-Za-z_][\w-]*$/.test(c));

  const hookAttrs = (node, extra = {}) => (editor ? [['data-nid', node.id], ...Object.entries(extra)] : []);

  // A sideways scroller with nothing focusable inside cannot be reached by keyboard (WCAG 2.1.1), so it becomes a tab stop itself.
  const SCROLLERS = new Set(['auto', 'scroll']);
  const hasFocusable = (node) => node.children.some((c) => ['button', 'details', 'form', 'embed'].includes(c.type) || /<a[\s>]/i.test(c.props?.html || '') || hasFocusable(c));
  const keyboardScroll = (node) =>
    !editor && !!NODE_TYPES[node.type].container && node.type !== 'details' && Object.values(node.style || {}).some((s) => SCROLLERS.has(s?.overflowX)) && !hasFocusable(node);

  function render(node, info, ctx, opts = {}) {
    current = { nodeId: node.id, scope: ctx.scope };
    const entry = names.get(node.id);
    const def = NODE_TYPES[node.type];
    const p = node.props || {};
    const cls = entry.cls;
    const nid = (extra) => hookAttrs(node, extra);

    // 1. rules
    const parts = [];
    const own = { cls, spec: { style: true, custom: true, states: true, layout: false, natural: naturalDisplay[node.type] || (() => 'block') } };
    if (node.type === 'section') {
      parts.push(own, { cls: entry.inner, spec: { layout: 'inner', style: false, custom: false, states: false } });
    } else if (node.type === 'details') {
      parts.push(own, { cls: entry.body, spec: { layout: 'self', style: false, custom: false, states: false, fallback: 'stack' } });
    } else {
      own.spec.layout = def.container || node.type === 'form' ? 'self' : false;
      parts.push(own);
    }
    const rules = parts.map((part) => buildRule(node, part.cls, part.spec, info)).filter((rule) => rule.base.length || Object.keys(rule.bps).length || Object.keys(rule.states).length);
    // a class shared by several elements is written to the stylesheet once
    ctx.rules.push(...rules.filter((rule) => !emittedRules.has(rule.sel) && emittedRules.add(rule.sel)));
    const hasOwnRule = rules.some((rule) => rule.sel === `.${cls}`);
    const classes = [...(opts.leadClasses || []), ...(hasOwnRule ? [cls] : []), ...extraClass(node)];
    const klass = classes.length ? classes.join(' ') : undefined;
    const base = [['class', klass], ...userAttrs(node), ['tabindex', keyboardScroll(node) ? 0 : undefined]];

    // 2. markup
    const kids = () => {
      const inner = childInfo(node, info);
      return node.children.flatMap((c) => render(c, inner, ctx));
    };

    switch (node.type) {
      case 'section': {
        const tag = def.tags.includes(p.tag) ? p.tag : def.defaultTag;
        return elem(tag, [...base, ...nid()], elem('div', [['class', entry.inner]], kids()));
      }
      case 'container': {
        const tag = def.tags.includes(p.tag) && !['main', 'form'].includes(p.tag) ? p.tag : def.defaultTag;
        return elem(tag, [...base, ...nid()], kids());
      }
      case 'heading': {
        const level = Math.min(6, Math.max(1, Math.round(Number(p.level)) || 2));
        return elem(`h${level}`, [...base, ...nid()], rich(p.html));
      }
      case 'text': {
        const tag = def.tags.includes(p.tag) ? p.tag : def.defaultTag;
        return elem(tag, [...base, ...nid()], rich(p.html));
      }
      case 'button': {
        const href = resolveHref(p.href);
        const label = rich(p.html);
        const cl = [['class', ['btn', klass].filter(Boolean).join(' ')], ...base.slice(1)];
        if (!href) {
          if (p.href) warn('Button link is not a valid or safe URL');
          return elem('button', [...cl, ['type', 'button'], ...nid()], label);
        }
        const external = isExternalUrl(href);
        const newTab = p.newTab && external;
        return elem('a', [...cl, ['href', href], ['target', newTab ? '_blank' : undefined], ['rel', newTab ? 'noopener noreferrer' : undefined], ...nid()], label);
      }
      case 'image': {
        const src = assetSrc(p.asset) || assetSrc(p.src);
        const asset = project.assets[p.asset];
        if (!src) {
          if (!editor) {
            warn('Image has no source, so it was left out of the export', 'error');
            return [];
          }
          return elem('img', [...base, ['src', PLACEHOLDER_IMG], ['alt', ''], ['width', 1200], ['height', 800], ...nid({ 'data-placeholder': 'image' })]);
        }
        const alt = p.decorative ? '' : String(p.alt || '');
        return elem('img', [...base, ['src', src], ['alt', alt], ['width', asset?.width || undefined], ['height', asset?.height || undefined], ['loading', p.priority ? undefined : 'lazy'], ['decoding', 'async'], ['fetchpriority', p.priority ? 'high' : undefined], ...nid()]);
      }
      case 'video': {
        const v = parseVideo(p.src);
        const title = p.title || 'Embedded video';
        if (v.kind === 'youtube' || v.kind === 'vimeo') {
          const url = v.kind === 'youtube' ? `https://www.youtube-nocookie.com/embed/${v.id}` : `https://player.vimeo.com/video/${v.id}`;
          return elem('iframe', [...base, ['src', url], ['title', title], ['loading', 'lazy'], ['allow', 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share'], ['referrerpolicy', 'strict-origin-when-cross-origin'], ['allowfullscreen', true], ...nid()]);
        }
        const src = assetSrc(p.src);
        if (!src) {
          if (!editor) {
            warn('Video has no source, so it was left out of the export', 'error');
            return [];
          }
          return elem('div', [...base, ...nid({ 'data-placeholder': 'video' })], []);
        }
        const auto = !!p.autoplay;
        return elem('video', [...base, ['src', src], ['controls', !auto], ['autoplay', auto], ['muted', auto], ['loop', auto], ['playsinline', true], ['preload', 'metadata'], ['title', title], ...nid()], null);
      }
      case 'icon': {
        const label = String(p.label || '').trim();
        const svg = iconSvg(p.name, { className: ['icon', klass].filter(Boolean).join(' ') });
        let markup = svg;
        if (label) markup = markup.replace('aria-hidden="true"', `role="img" aria-label="${escapeHtml(label)}"`);
        if (editor) markup = markup.replace('<svg', `<svg data-nid="${escapeHtml(node.id)}"`);
        return [markup];
      }
      case 'divider':
        return elem('hr', [...base, ...nid()]);
      case 'details': {
        const summary = elem('summary', [], escapeHtml(p.summary || 'Details'));
        return elem('details', [...base, ['open', !!p.open], ...nid()], [...summary, ...elem('div', [['class', entry.body]], kids())]);
      }
      case 'form': {
        features.forms = true;
        const action = sanitizeUrl(p.action);
        const okAction = /^(https?:|mailto:)/i.test(action) ? action : '';
        const fields = (Array.isArray(p.fields) ? p.fields : []).filter((f) => f && FIELD_TYPES.has(f.type));
        const ids = new Set();
        const body = [];
        for (const f of fields) {
          const key = slugify(f.id || f.label, 'field');
          let id = `${cls}-${key}`;
          let n = 2;
          while (ids.has(id)) id = `${cls}-${key}-${n++}`;
          ids.add(id);
          const label = escapeHtml(f.label || key);
          const common = [['id', id], ['name', key], ['required', !!f.required], ['autocomplete', AUTOCOMPLETE[key]], ['placeholder', f.placeholder || undefined]];
          if (f.type === 'checkbox') {
            body.push(...elem('label', [['class', 'field field--check']], [...elem('input', [['type', 'checkbox'], ...common.slice(1)]), `<span>${label}</span>`]));
            continue;
          }
          let control;
          if (f.type === 'textarea') control = elem('textarea', [...common, ['rows', 5]], '');
          else if (f.type === 'select') {
            const options = (Array.isArray(f.options) ? f.options : []).map((o) => elem('option', [['value', String(o)]], escapeHtml(String(o)))[0]);
            control = elem('select', common.slice(0, 3).filter(([k]) => k !== 'placeholder'), options);
          } else control = elem('input', [['type', f.type], ...common]);
          body.push(...elem('div', [['class', 'field']], [...elem('label', [['for', id]], label), ...control]));
        }
        body.push(...elem('button', [['class', 'btn btn--primary'], ['type', 'submit']], escapeHtml(p.submitLabel || 'Send')));
        return elem('form', [...base, ['action', okAction || undefined], ['method', okAction ? 'post' : undefined], ...nid()], body);
      }
      case 'embed': {
        if (editor) return elem('div', [...base, ...nid({ 'data-placeholder': 'embed' })], 'Custom code (runs on the published site)');
        const code = String(p.code || '').trim();
        return [`<div${attrString(base)}>`, ...(code ? indent(code.split('\n')) : []), '</div>'];
      }
      default:
        return [];
    }
  }

  // ---------------------------------------------------------------- roots

  const cssBlocks = [];
  const renderedRoots = new Map();

  function renderRoot(rootInfo) {
    const key = rootInfo.node.id;
    if (renderedRoots.has(key)) return renderedRoots.get(key);
    const scope = rootInfo.kind === 'page' ? pageInfos.find((p) => p.page === rootInfo.page).slug || 'home' : rootInfo.kind;
    const node = rootInfo.node;
    const entry = names.get(node.id);
    current = { nodeId: node.id, scope };
    const noParent = { parentLayout: {}, frame: {} };
    const rootRules = [buildRule(node, entry.cls, { style: true, custom: true, states: true, layout: 'self', natural: naturalDisplay.container }, noParent)];
    cssBlocks.push({ title: rootInfo.kind === 'page' ? `Page: ${rootInfo.page.name}` : rootInfo.kind === 'header' ? 'Site header' : 'Site footer', rules: rootRules });

    const inner = childInfo(node, noParent);
    const kids = [];
    for (const child of node.children) {
      const ctx = { scope, rules: [] };
      kids.push(...render(child, inner, ctx));
      cssBlocks.push({ title: child.name, rules: ctx.rules });
    }
    const tag = rootInfo.kind === 'page' ? 'main' : rootInfo.kind;
    const hasRule = rootRules.some((rule) => rule.base.length || Object.keys(rule.bps).length || Object.keys(rule.states).length);
    const attrs = [['class', hasRule ? entry.cls : undefined], ...(rootInfo.kind === 'page' ? [['id', 'main']] : userAttrs(node)), ...hookAttrs(node, { 'data-root': rootInfo.kind })];
    const lines = elem(tag, attrs, kids);
    renderedRoots.set(key, lines);
    return lines;
  }

  const rootList = roots(project);
  const headerRoot = rootList.find((x) => x.kind === 'header');
  const footerRoot = rootList.find((x) => x.kind === 'footer');
  const pageRoots = rootList.filter((x) => x.kind === 'page');
  const rootLines = new Map();
  for (const root of rootList) rootLines.set(root.node.id, renderRoot(root));

  // ---------------------------------------------------------------- CSS output

  const bpMin = (bp) => `(min-width: ${+Number(project.site.breakpoints[bp]).toFixed(3)}em)`;

  function printMerged(items, pad) {
    const groups = new Map();
    for (const { sel, decls } of items) {
      if (!decls.length) continue;
      const key = JSON.stringify(decls);
      if (!groups.has(key)) groups.set(key, { sels: [], decls });
      groups.get(key).sels.push(sel);
    }
    return [...groups.values()].map((g) => printRule(g.sels, g.decls, pad));
  }

  function printBlock(block) {
    const parts = [];
    const rules = block.rules;
    parts.push(...printMerged(rules.map((x) => ({ sel: x.sel, decls: x.base })), '  '));
    // backdrop-filter is not yet widely available: without it a translucent "glass" panel
    // would let busy content show straight through the text, so fall back to near-opaque.
    const noGlass = [];
    for (const x of rules) {
      const filter = x.base.find(([k]) => k === 'backdrop-filter');
      const bg = x.base.find(([k]) => k === 'background-color');
      const c = filter && bg ? parseColor(bg[1]) : null;
      if (c && c.a < 1) noGlass.push({ sel: x.sel, decls: [['background-color', toCss({ ...c, a: Math.max(c.a, 0.92) })]] });
    }
    if (noGlass.length) {
      parts.push(`  @supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {\n${printMerged(noGlass, '    ').join('\n\n')}\n  }`);
    }
    for (const [state, selector] of [['hover', ':hover'], ['focus', ':focus-visible'], ['active', ':active']]) {
      const items = rules.filter((x) => x.states[state]).map((x) => ({ sel: `${x.sel}${selector}`, decls: x.states[state] }));
      if (!items.length) continue;
      const printed = printMerged(items, state === 'hover' ? '    ' : '  ');
      parts.push(state === 'hover' ? `  @media (hover: hover) {\n${printed.join('\n\n')}\n  }` : printed.join('\n\n'));
    }
    for (const bp of BP_IDS.slice(1)) {
      const items = rules.filter((x) => x.bps[bp]).map((x) => ({ sel: x.sel, decls: x.bps[bp] }));
      if (!items.length) continue;
      parts.push(`  @media ${bpMin(bp)} {\n${printMerged(items, '    ').join('\n\n')}\n  }`);
    }
    if (!parts.length) return '';
    return `  /* ${cssComment(block.title)} */\n${parts.join('\n\n')}`;
  }

  const bodyDecls = finalize(styleDecls(project.site.body || {}, r, {}));
  const tokenCss = tokensToCss(project.tokens, '    ');

  const css = [
    `/* ${cssComment(project.name)} — generated by ${GENERATOR}. This is plain CSS: edit it freely. */`,
    '@layer reset, base, site;',
    '',
    '@layer reset {',
    `  *,
  *::before,
  *::after {
    box-sizing: border-box;
  }

  * {
    margin: 0;
  }

  html {
    -webkit-text-size-adjust: 100%;
    text-size-adjust: 100%;
  }

  body {
    display: flex;
    flex-direction: column;
    min-block-size: 100dvh;
    -webkit-font-smoothing: antialiased;
  }

  main {
    flex: 1 0 auto;
  }

  img,
  svg,
  video,
  iframe {
    display: block;
    max-inline-size: 100%;
  }

  img,
  video {
    block-size: auto;
  }

  iframe {
    border: 0;
  }

  hr {
    border: 0;
  }

  ul[class],
  ol[class] {
    padding: 0;
    list-style: none;
  }

  input,
  button,
  textarea,
  select {
    font: inherit;
    color: inherit;
  }

  h1,
  h2,
  h3,
  h4,
  h5,
  h6,
  p {
    overflow-wrap: break-word;
  }

  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      scroll-behavior: auto !important;
      transition-duration: 0.01ms !important;
    }
  }`,
    '}',
    '',
    '@layer base {',
    `  :root {\n${tokenCss}\n  }`,
    '',
    printRule(['body'], bodyDecls, '  '),
    '',
    `  a {
    color: var(--color-link);
    text-underline-offset: 0.2em;
  }

  :focus-visible {
    outline: 2px solid var(--color-link);
    outline-offset: 2px;
  }

  summary {
    cursor: pointer;
  }

  .skip-link {
    position: absolute;
    inset-block-start: 0;
    inset-inline-start: 0;
    z-index: 1000;
    padding: 0.75rem 1rem;
    background: var(--color-text);
    color: var(--color-bg);
    transform: translateY(-100%);
  }

  .skip-link:focus {
    transform: none;
  }

  .icon {
    inline-size: 1em;
    block-size: 1em;
    flex: none;
    fill: none;
    stroke: currentcolor;
    stroke-width: 2;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 0.5em;
    border: 0;
    text-align: center;
    text-decoration: none;
  }`,
    ...(features.forms
      ? [
          '',
          `  .btn--primary {
    min-block-size: 2.75rem;
    padding: 0.7em 1.4em;
    border-radius: var(--radius-md);
    background-color: var(--color-primary);
    color: var(--color-on-primary);
    font-weight: var(--font-weight-semibold);
    cursor: pointer;
  }

  .field {
    display: grid;
    gap: var(--space-1);
  }

  .field label {
    font-size: var(--font-size-sm);
    font-weight: var(--font-weight-medium);
  }

  .field input,
  .field select,
  .field textarea {
    inline-size: 100%;
    min-block-size: 2.75rem;
    padding: 0.65em 0.8em;
    border: 1px solid var(--color-border);
    border-radius: var(--radius-md);
    background-color: var(--color-surface);
  }

  .field textarea {
    min-block-size: 8rem;
    resize: vertical;
  }

  .field--check {
    display: flex;
    align-items: center;
    gap: 0.6em;
  }

  .field--check input {
    inline-size: 1.25rem;
    min-block-size: 0;
    block-size: 1.25rem;
  }`,
        ]
      : []),
    '}',
    '',
    '@layer site {',
    cssBlocks.map(printBlock).filter(Boolean).join('\n\n'),
    '}',
    '',
  ].join('\n');

  // ---------------------------------------------------------------- documents

  const baseUrl = /^https?:\/\//i.test(project.site.baseUrl || '') ? project.site.baseUrl.replace(/\/+$/, '') : '';
  const lang = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(project.site.lang || '') ? project.site.lang : 'en';
  const absolute = (path) => (baseUrl ? `${baseUrl}/${path}` : path);

  const fontLinks = [];
  const googleFonts = (project.site.fonts || []).filter((f) => f && /^[A-Za-z0-9 ]{2,60}$/.test(f.family || ''));
  if (googleFonts.length) {
    const family = googleFonts
      .map((f) => {
        const weights = [...new Set((f.weights?.length ? f.weights : [400, 700]).map(Number).filter((w) => w >= 100 && w <= 900))].sort((a, b) => a - b);
        return `family=${f.family.trim().replace(/ /g, '+')}:wght@${weights.join(';')}`;
      })
      .join('&');
    fontLinks.push('<link rel="preconnect" href="https://fonts.googleapis.com">', '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>', `<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${family}&display=swap">`);
  }

  const faviconPath = assetSrc(project.site.favicon);
  const faviconMime = project.site.favicon && project.assets[project.site.favicon] ? mimeOf(project.assets[project.site.favicon]) : '';

  const pages = pageInfos.map((info) => {
    const { page, file } = info;
    current = { nodeId: null, scope: page.name };
    const rootInfo = pageRoots.find((x) => x.page === page);
    const title = page.title || (info.isHome ? project.site.title : `${page.name} | ${project.site.title}`);
    const description = page.description || project.site.description || '';
    if (!description) warn(`Page "${page.name}" has no description (used by search engines)`, 'info');
    const ogImage = assetSrc(page.ogImage || project.site.ogImage);

    // Runs on the joined text because long tags are wrapped over several lines. Only links to
    // the page itself are current; "page.html#section" jumps are not.
    const withCurrent = (lines) =>
      lines
        .join('\n')
        .replace(new RegExp(`(<a\\b[^>]*?\\shref="${file.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}")([^>]*>)`, 'g'), (m, head, tail) => (/aria-current/.test(m) ? m : `${head} aria-current="page"${tail}`))
        .split('\n');

    const body = [
      '<a class="skip-link" href="#main">Skip to content</a>',
      ...(page.useHeader && headerRoot ? withCurrent(rootLines.get(headerRoot.node.id)) : []),
      ...rootLines.get(rootInfo.node.id),
      ...(page.useFooter && footerRoot ? withCurrent(rootLines.get(footerRoot.node.id)) : []),
    ];

    const head = [
      '<meta charset="utf-8">',
      '<meta name="viewport" content="width=device-width, initial-scale=1">',
      `<title>${escapeHtml(title)}</title>`,
      description ? `<meta name="description" content="${escapeHtml(description)}">` : null,
      page.noindex ? '<meta name="robots" content="noindex">' : null,
      baseUrl ? `<link rel="canonical" href="${escapeHtml(info.isHome ? `${baseUrl}/` : absolute(file))}">` : null,
      `<meta property="og:title" content="${escapeHtml(title)}">`,
      description ? `<meta property="og:description" content="${escapeHtml(description)}">` : null,
      '<meta property="og:type" content="website">',
      baseUrl ? `<meta property="og:url" content="${escapeHtml(info.isHome ? `${baseUrl}/` : absolute(file))}">` : null,
      ogImage ? `<meta property="og:image" content="${escapeHtml(/^(https?:|data:)/.test(ogImage) ? ogImage : absolute(ogImage))}">` : null,
      `<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}">`,
      faviconPath ? `<link rel="icon" href="${escapeHtml(faviconPath)}"${faviconMime ? ` type="${escapeHtml(faviconMime)}"` : ''}>` : null,
      ...fontLinks,
      '<link rel="stylesheet" href="styles.css">',
    ].filter(Boolean);

    const html = ['<!DOCTYPE html>', `<html lang="${lang}">`, '<head>', ...indent(head), '</head>', '<body>', ...indent(body), '</body>', '</html>', ''].join('\n');
    return { id: page.id, name: page.name, slug: info.slug, file, title, html, bodyHtml: body.join('\n') };
  });

  const files = [];
  for (const p of pages) files.push({ path: p.file, type: 'text', text: p.html });
  files.push({ path: 'styles.css', type: 'text', text: css });
  for (const a of exportAssets.values()) files.push({ path: a.path, type: 'asset', mime: a.mime, dataUrl: a.dataUrl });

  if (baseUrl) {
    const urls = pageInfos.filter((i) => !i.page.noindex).map((i) => `  <url><loc>${escapeHtml(i.isHome ? `${baseUrl}/` : absolute(i.file))}</loc></url>`);
    files.push({ path: 'sitemap.xml', type: 'text', text: ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">', ...urls, '</urlset>', ''].join('\n') });
    files.push({ path: 'robots.txt', type: 'text', text: `User-agent: *\nAllow: /\n\nSitemap: ${baseUrl}/sitemap.xml\n` });
  }

  return { files, pages, css, warnings, project };
}
