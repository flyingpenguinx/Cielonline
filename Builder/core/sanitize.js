// DOM-free sanitising helpers. Runs unchanged in the browser and in Node, so the
// editor, the compiler and the tests all enforce the same rules.

const HTML_ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESC[c]);
}

export function slugify(value, fallback = 'item') {
  const slug = String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!slug) return fallback;
  return /^\d/.test(slug) ? `n-${slug}` : slug;
}

// ---------------------------------------------------------------- URLs

const SAFE_SCHEMES = new Set(['http', 'https', 'mailto', 'tel']);

/**
 * Returns a safe URL string or '' when the input must be rejected.
 * Accepts: #anchors, relative paths, page:slug references, http(s)/mailto/tel,
 * and bare domains (promoted to https).
 */
export function sanitizeUrl(raw) {
  const value = String(raw ?? '').trim();
  if (!value) return '';
  // Browsers ignore control characters/whitespace inside a scheme ("java\nscript:").
  const compact = value.replace(/[\u0000-\u0020\u007f-\u009f]/g, '');
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(compact);
  if (scheme) {
    const name = scheme[1].toLowerCase();
    if (name === 'page') return /^page:[a-z0-9-]*(#[a-z][\w-]*)?$/i.test(value) ? value : '';
    return SAFE_SCHEMES.has(name) ? value : '';
  }
  if (compact.startsWith('//')) return '';
  // "about.html" or "brochure.pdf" is a file next to the page, not a domain name.
  const looksLikeFile = /^[^/?#]+\.(html?|pdf|png|jpe?g|gif|svg|webp|avif|css|js|txt|xml|json|zip|mp4|webm|mp3)(\?|#|$)/i.test(compact);
  if (!looksLikeFile && /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$|\?|#)/i.test(compact) && !/^[./]/.test(compact)) {
    return `https://${value}`;
  }
  if (/^[#?/]|^\.{1,2}\//.test(compact) || /^[\w@%+~.,:;=/-]+(\?[^\s]*)?(#[^\s]*)?$/.test(compact)) return value;
  return '';
}

export function isExternalUrl(url) {
  return /^https?:\/\//i.test(url);
}

// ---------------------------------------------------------------- rich text

const INLINE_TAGS = new Set(['strong', 'em', 'u', 's', 'a', 'code', 'mark', 'sup', 'sub', 'br', 'small']);
const TAG_ALIASES = { b: 'strong', i: 'em', strike: 's', del: 's', ins: 'u' };
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|template|noscript|svg|math)\b[\s\S]*?(<\/\1\s*>|$)/gi;

function escapeText(text) {
  return text
    .replace(/&(?!(#\d{1,7}|#x[0-9a-f]{1,6}|[a-z][a-z0-9]{1,31});)/gi, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function parseAttrs(source) {
  const attrs = {};
  const re = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(source))) {
    attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? '';
  }
  return attrs;
}

/**
 * Allow-list sanitiser for rich text. Output only ever contains the inline tags in
 * INLINE_TAGS, anchors carry a validated href, and every other character is escaped.
 */
export function sanitizeRichText(input) {
  let source = String(input ?? '');
  source = source.replace(/<!--[\s\S]*?(-->|$)/g, '').replace(DROP_WITH_CONTENT, '');
  // contenteditable engines wrap lines in block elements; treat them as line breaks.
  source = source.replace(/<\/(div|p)>\s*<(div|p)\b[^>]*>/gi, '<br>').replace(/<\/?(div|p)\b[^>]*>/gi, '');

  const out = [];
  const stack = [];
  const tokenRe = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)|(<)/g;
  let m;
  while ((m = tokenRe.exec(source))) {
    if (m[4] !== undefined) {
      out.push(escapeText(m[4]));
      continue;
    }
    if (m[5] !== undefined) {
      out.push('&lt;');
      continue;
    }
    const closing = m[1] === '/';
    let name = m[2].toLowerCase();
    name = TAG_ALIASES[name] || name;
    if (!INLINE_TAGS.has(name)) continue;

    if (closing) {
      const at = stack.lastIndexOf(name);
      if (at === -1) continue;
      while (stack.length > at) out.push(`</${stack.pop()}>`);
      continue;
    }
    if (name === 'br') {
      out.push('<br>');
      continue;
    }
    if (name === 'a') {
      const attrs = parseAttrs(m[3]);
      const href = sanitizeUrl(attrs.href);
      if (!href) continue;
      let tag = `<a href="${escapeHtml(href)}"`;
      if (/^https?:\/\//i.test(href) && attrs.target === '_blank') tag += ' target="_blank" rel="noopener noreferrer"';
      out.push(`${tag}>`);
      stack.push('a');
      continue;
    }
    out.push(`<${name}>`);
    stack.push(name);
  }
  while (stack.length) out.push(`</${stack.pop()}>`);
  return out.join('');
}

export function richTextToPlain(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------- CSS

const FORBIDDEN_IN_VALUE = /[{}<>\\]|@import|expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/i;

function balanced(text) {
  let depth = 0;
  let quote = '';
  for (const ch of text) {
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth++;
    else if (ch === ')' && --depth < 0) return false;
  }
  return depth === 0 && !quote;
}

/** Validates every url() argument: data images, https, or a relative/asset path. */
function urlsAreSafe(value) {
  const re = /url\(\s*(['"]?)(.*?)\1\s*\)/gi;
  let m;
  while ((m = re.exec(value))) {
    const target = m[2].trim();
    if (/^data:image\/(png|jpe?g|gif|webp|avif);/i.test(target)) continue;
    if (/^(https?:\/\/|\.{1,2}\/|\/(?!\/)|[\w-][\w./-]*$)/i.test(target)) continue;
    return false;
  }
  return true;
}

/**
 * True when `text` can sit inside a single CSS declaration without being able to end it:
 * no statement or block delimiters, comments, escapes, markup or control characters, and
 * balanced quotes and brackets. Used for any value that is assembled from user input.
 */
export function isDeclarationSafe(text) {
  const s = String(text ?? '');
  if (/[;{}<>\\\u0000-\u001f\u007f]|\/\*|\*\//.test(s)) return false;
  return balanced(s);
}

export function isSafeCssValue(value) {
  const text = String(value ?? '').trim();
  if (!text || text.length > 600) return false;
  if (/[\u0000-\u001f]/.test(text)) return false;
  if (FORBIDDEN_IN_VALUE.test(text)) return false;
  if (!balanced(text)) return false;
  return urlsAreSafe(text);
}

function splitDeclarations(text) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let current = '';
  for (const ch of text) {
    if (quote) {
      current += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") quote = ch;
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ';' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  if (current.trim()) parts.push(current);
  return parts;
}

const BLOCKED_PROPS = new Set(['behavior', '-moz-binding']);

/**
 * Parses user-authored "prop: value;" text. Never throws; every rejected declaration is
 * reported so the editor can show it instead of silently dropping it.
 */
export function parseDeclarations(text) {
  const decls = [];
  const errors = [];
  const cleaned = String(text ?? '').replace(/\/\*[\s\S]*?\*\//g, '');
  for (const part of splitDeclarations(cleaned)) {
    const raw = part.trim();
    if (!raw) continue;
    const colon = raw.indexOf(':');
    if (colon < 1) {
      errors.push({ declaration: raw, reason: 'Expected "property: value"' });
      continue;
    }
    const prop = raw.slice(0, colon).trim();
    const value = raw.slice(colon + 1).trim();
    const custom = prop.startsWith('--');
    if (!(custom ? /^--[a-z0-9_-]+$/i.test(prop) : /^-?[a-z]+(-[a-z]+)*$/i.test(prop))) {
      errors.push({ declaration: raw, reason: 'Invalid property name' });
      continue;
    }
    if (BLOCKED_PROPS.has(prop.toLowerCase())) {
      errors.push({ declaration: raw, reason: 'Property is not allowed' });
      continue;
    }
    if (!isSafeCssValue(value)) {
      errors.push({ declaration: raw, reason: 'Value contains something unsafe or malformed' });
      continue;
    }
    decls.push([custom ? prop : prop.toLowerCase(), value]);
  }
  return { decls, errors };
}
