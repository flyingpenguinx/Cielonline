// Shared test utilities (not a test file: the runner globs *.test.js only).

import { createNode, createPage, newProject, normalizeProject, setIdSeed } from '../core/schema.js';
import { compile } from '../core/compile.js';
import { lint } from '../core/lint.js';

// Deterministic ids for the whole test process. Never reset mid-file: nodes are usually created
// before the project that holds them, and a reset would hand out duplicate ids.
setIdSeed(1);
export const reseed = () => setIdSeed(1);

/** A one-page project whose page root holds `children`. */
export function makeProject(children = [], tweak) {
  const project = newProject('Test site');
  project.pages[0].root.children = children;
  tweak?.(project);
  return project;
}

/** Lint a project the way the editor does: against the compiler's own warnings. */
export function lintProject(project) {
  const normalized = normalizeProject(project);
  return lint(normalized, { compileWarnings: compile(normalized).warnings });
}

export const idsOf = (issues) => issues.map((i) => i.id);

/** Text node with the given colour on a section with the given background; 16px unless overridden. */
export function textOn(bg, style = {}, html = 'Readable text') {
  return createNode('section', {
    name: 'Panel',
    style: { base: { bgColor: bg } },
    children: [createNode('text', { name: 'Copy', props: { html }, style: { base: { fontSize: '16px', ...style } } })],
  });
}

// ---------------------------------------------------------------- tiny CSS parser

/**
 * Parses the compiler's (well-formed) CSS into { prelude, decls:[[prop,value]], children }.
 * Good enough to ask "which declarations does .x get inside @media (min-width: 48em)?".
 */
export function parseCss(text) {
  const src = String(text).replace(/\/\*[\s\S]*?\*\//g, '');
  const root = { prelude: '', decls: [], children: [] };
  const stack = [root];
  let buf = '';
  let depth = 0;
  let quote = '';
  for (const ch of src) {
    if (quote) {
      buf += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      buf += ch;
      continue;
    }
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    const top = stack[stack.length - 1];
    if (depth === 0 && ch === '{') {
      const node = { prelude: buf.trim().replace(/\s+/g, ' '), decls: [], children: [] };
      top.children.push(node);
      stack.push(node);
      buf = '';
      continue;
    }
    if (depth === 0 && (ch === ';' || ch === '}')) {
      const decl = buf.trim();
      buf = '';
      const colon = decl.indexOf(':');
      if (decl && colon > 0 && !decl.startsWith('@')) top.decls.push([decl.slice(0, colon).trim(), decl.slice(colon + 1).trim().replace(/\s+/g, ' ')]);
      if (ch === '}') stack.pop();
      continue;
    }
    buf += ch;
  }
  return root;
}

/** Every style rule with its chain of enclosing at-rules, e.g. ['@layer site', '@media (hover: hover)']. */
export function cssRules(css) {
  const out = [];
  const visit = (node, context) => {
    for (const child of node.children) {
      if (child.prelude.startsWith('@')) visit(child, [...context, child.prelude]);
      else out.push({ selectors: child.prelude.split(',').map((s) => s.trim()), decls: new Map(child.decls), context });
    }
  };
  visit(parseCss(css), []);
  return out;
}

/** Declarations applied to `selector` directly inside @layer site plus any extra at-rules (e.g. a media query). */
export function declsFor(css, selector, ...within) {
  const want = ['@layer site', ...within].join(' | ');
  const merged = new Map();
  for (const rule of cssRules(css)) {
    if (rule.selectors.includes(selector) && rule.context.join(' | ') === want) for (const [k, v] of rule.decls) merged.set(k, v);
  }
  return merged;
}

export const MQ = { md: '@media (min-width: 48em)', lg: '@media (min-width: 62em)', xl: '@media (min-width: 75em)', hover: '@media (hover: hover)' };

export const mainHtml = (html) => /<main[\s\S]*?<\/main>/.exec(html)?.[0] ?? '';
export const classesIn = (html) => [...html.matchAll(/\sclass="([^"]*)"/g)].flatMap((m) => m[1].split(/\s+/)).filter(Boolean);

// ---------------------------------------------------------------- sample content

export const PNG_1X1_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

/**
 * A two-page site that touches most node types: header/footer, hover states, a bitmap asset,
 * a form, an accordion, an icon, a video embed and a divider. `embed` adds raw custom code.
 */
export function sampleSite({ embed = false } = {}) {
  const hero = createNode('section', {
    name: 'Hero',
    style: { base: { bgColor: '{color.surface}' }, md: { layout: 'row', align: 'center', gap: '{space.6}' } },
    children: [
      createNode('heading', { name: 'Title', props: { level: 1, html: 'Hello <b>world</b>' } }),
      createNode('text', { name: 'Lead', props: { html: 'A <a href="page:about">link</a> to the second page.' } }),
      createNode('button', { name: 'Cta', props: { html: 'Go', href: 'page:about' } }),
      createNode('image', { name: 'Photo', props: { asset: 'logo', alt: 'Company logo' }, style: { base: { hide: true }, lg: { hide: false } } }),
    ],
  });
  const more = createNode('section', {
    name: 'More',
    children: [
      createNode('heading', { name: 'Title', props: { level: 2, html: 'More' } }),
      createNode('details', { name: 'Question', props: { summary: 'Why?' }, children: [createNode('text', { name: 'Answer', props: { html: 'Because.' } })] }),
      createNode('icon', { name: 'Star', props: { name: 'star', label: 'Favourite' } }),
      createNode('video', { name: 'Clip', props: { src: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'A clip' } }),
      createNode('divider', { name: 'Rule' }),
      createNode('form', { name: 'Contact form', props: { action: 'mailto:hi@example.com' } }),
      ...(embed ? [createNode('embed', { name: 'Widget', props: { code: '<script>window.widget = 1;</script>' } })] : []),
    ],
  });
  const about = createPage('About', 'about');
  about.root.children = [createNode('section', { name: 'Intro', children: [createNode('heading', { name: 'Title', props: { level: 1, html: 'About us' } })] })];
  return makeProject([hero, more], (p) => {
    p.assets.logo = { name: 'Logo.png', mime: 'image/png', data: `data:image/png;base64,${PNG_1X1_BASE64}`, width: 1, height: 1 };
    p.pages.push(about);
    p.shared.header = createNode('container', {
      name: 'Site header',
      props: { tag: 'header' },
      children: [createNode('text', { name: 'Nav', props: { html: '<a href="page:">Home</a> <a href="page:about">About</a>' } })],
    });
    p.shared.footer = createNode('container', { name: 'Site footer', props: { tag: 'footer' }, children: [createNode('text', { name: 'Legal', props: { html: '© Test' } })] });
  });
}
