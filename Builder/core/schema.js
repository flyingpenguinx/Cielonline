// The single source of truth for what a project can contain.
//
//   NODE_TYPES  – the building blocks, their semantic tag options and content fields
//   PROPS       – every style property the editor can set, with type + UI metadata
//
// The compiler validates against PROPS and the inspector renders from it, so a property
// can never be editable but un-exportable (or the other way round).

import { defaultTokens, PALETTES } from './tokens.js';

export const SCHEMA_VERSION = 1;

// min-width breakpoints in em. Defaults follow the most common real-world min-width
// values in the HTTP Archive Web Almanac 2022 CSS chapter (768 / 992 / 1200 px).
export const DEFAULT_BREAKPOINTS = { md: 48, lg: 62, xl: 75 };
export const BP_IDS = ['base', 'md', 'lg', 'xl'];
export const BP_META = {
  base: { label: 'Mobile', preview: 390 },
  md: { label: 'Tablet', preview: 820 },
  lg: { label: 'Laptop', preview: 1100 },
  xl: { label: 'Desktop', preview: 1440 },
};
export const STATES = ['hover', 'focus', 'active'];

// ---------------------------------------------------------------- node types

const PLAIN_TEXT_TAGS = ['p', 'div', 'span', 'blockquote', 'small', 'figcaption', 'li', 'address'];

export const NODE_TYPES = {
  section: {
    label: 'Section',
    icon: 'layers',
    category: 'Structure',
    container: true,
    tags: ['section', 'div', 'article', 'aside'],
    defaultTag: 'section',
    fields: [{ key: 'tag', label: 'HTML tag', control: 'select', options: ['section', 'div', 'article', 'aside'] }],
  },
  container: {
    label: 'Container',
    icon: 'box',
    category: 'Structure',
    container: true,
    tags: ['div', 'header', 'nav', 'article', 'aside', 'footer', 'figure', 'ul', 'ol', 'li', 'form', 'main', 'address'],
    defaultTag: 'div',
    fields: [{ key: 'tag', label: 'HTML tag', control: 'select', options: ['div', 'header', 'nav', 'article', 'aside', 'footer', 'figure', 'ul', 'ol', 'li', 'address'] }],
  },
  heading: {
    label: 'Heading',
    icon: 'heading',
    category: 'Text',
    text: true,
    defaultTag: 'h2',
    fields: [
      { key: 'level', label: 'Level', control: 'select', options: [1, 2, 3, 4, 5, 6] },
      { key: 'html', label: 'Text', control: 'richtext' },
    ],
  },
  text: {
    label: 'Text',
    icon: 'text',
    category: 'Text',
    text: true,
    defaultTag: 'p',
    tags: PLAIN_TEXT_TAGS,
    fields: [
      { key: 'tag', label: 'HTML tag', control: 'select', options: PLAIN_TEXT_TAGS },
      { key: 'html', label: 'Text', control: 'richtext' },
    ],
  },
  button: {
    label: 'Button',
    icon: 'button',
    category: 'Text',
    text: true,
    defaultTag: 'a',
    fields: [
      { key: 'html', label: 'Label', control: 'richtext' },
      { key: 'href', label: 'Link', control: 'link' },
      { key: 'newTab', label: 'Open in new tab', control: 'bool' },
    ],
  },
  image: {
    label: 'Image',
    icon: 'image',
    category: 'Media',
    media: true,
    defaultTag: 'img',
    fields: [
      { key: 'asset', label: 'Image', control: 'asset' },
      { key: 'src', label: 'or URL', control: 'text' },
      { key: 'alt', label: 'Alt text', control: 'text' },
      { key: 'decorative', label: 'Decorative (no alt text)', control: 'bool' },
      { key: 'priority', label: 'Load eagerly (above the fold)', control: 'bool' },
    ],
  },
  video: {
    label: 'Video',
    icon: 'play',
    category: 'Media',
    media: true,
    defaultTag: 'video',
    fields: [
      { key: 'src', label: 'File URL, YouTube or Vimeo link', control: 'text' },
      { key: 'title', label: 'Title (for accessibility)', control: 'text' },
      { key: 'autoplay', label: 'Autoplay (muted loop)', control: 'bool' },
    ],
  },
  icon: {
    label: 'Icon',
    icon: 'sparkles',
    category: 'Media',
    defaultTag: 'span',
    fields: [
      { key: 'name', label: 'Icon', control: 'icon' },
      { key: 'label', label: 'Accessible label (leave empty if decorative)', control: 'text' },
    ],
  },
  divider: { label: 'Divider', icon: 'minus', category: 'Structure', defaultTag: 'hr', fields: [] },
  details: {
    label: 'Accordion',
    icon: 'chevron-down',
    category: 'Interactive',
    container: true,
    defaultTag: 'details',
    fields: [
      { key: 'summary', label: 'Title', control: 'text' },
      { key: 'open', label: 'Open by default', control: 'bool' },
    ],
  },
  form: {
    label: 'Form',
    icon: 'mail',
    category: 'Interactive',
    defaultTag: 'form',
    fields: [
      { key: 'action', label: 'Send to (form endpoint URL)', control: 'text' },
      { key: 'submitLabel', label: 'Button label', control: 'text' },
      { key: 'fields', label: 'Fields', control: 'formfields' },
    ],
  },
  embed: {
    label: 'Custom code',
    icon: 'code',
    category: 'Interactive',
    defaultTag: 'div',
    fields: [{ key: 'code', label: 'HTML (exported exactly as written)', control: 'code' }],
  },
};

export const TEXT_TYPES = new Set(['heading', 'text', 'button', 'details', 'icon', 'form']);

/**
 * Palette entries that are an ordinary node of `type` with a different starting style. A link made from the
 * Button node would otherwise need about a dozen resets (fill, padding, height, corners, hover lift) before it
 * looked like a link. A null value removes a default instead of overriding it.
 */
export const NODE_PRESETS = {
  link: {
    type: 'button',
    label: 'Text link',
    icon: 'link',
    category: 'Text',
    init: {
      name: 'Link',
      props: { html: 'Link', href: '#' },
      style: {
        base: {
          alignSelf: null,
          paddingTop: null,
          paddingRight: null,
          paddingBottom: null,
          paddingLeft: null,
          minHeight: null,
          fontSize: null,
          fontWeight: null,
          lineHeight: null,
          bgColor: null,
          color: '{color.link}',
          radiusTL: null,
          radiusTR: null,
          radiusBR: null,
          radiusBL: null,
          transitionDuration: null,
          transitionEase: null,
        },
      },
      states: { hover: { translateY: null, shadow: null, textDecoration: 'underline' }, active: { translateY: null } },
    },
  },
};
export const CONTAINER_TYPES = new Set(['section', 'container', 'details']);

// ---------------------------------------------------------------- style props

const LAYOUTS = ['stack', 'row', 'grid', 'frame', 'block'];
const ALIGN = ['start', 'center', 'end', 'stretch', 'baseline'];
const JUSTIFY = ['start', 'center', 'end', 'between', 'around', 'evenly'];
const BG_POS = ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'];

const P = (group, label, type, extra = {}) => ({ group, label, type, ...extra });

export const GROUPS = [
  { id: 'layout', label: 'Layout' },
  { id: 'child', label: 'In parent' },
  { id: 'size', label: 'Size' },
  { id: 'space', label: 'Spacing' },
  { id: 'position', label: 'Position' },
  { id: 'type', label: 'Typography' },
  { id: 'background', label: 'Background' },
  { id: 'border', label: 'Border & corners' },
  { id: 'effects', label: 'Effects' },
];

export const PROPS = {
  // --- layout (containers)
  layout: P('layout', 'Layout', 'enum', { options: LAYOUTS, scope: 'container' }),
  gap: P('layout', 'Gap', 'length', { token: 'space', scope: 'container' }),
  rowGap: P('layout', 'Row gap (if different)', 'length', { token: 'space', scope: 'container' }),
  wrap: P('layout', 'Wrap items', 'bool', { scope: 'container', defaultOn: true }),
  columns: P('layout', 'Columns', 'columns', { scope: 'container' }),
  minCol: P('layout', 'Min column width', 'length', { scope: 'container', token: 'size' }),
  align: P('layout', 'Align items', 'enum', { options: ALIGN, scope: 'container' }),
  justify: P('layout', 'Distribute', 'enum', { options: JUSTIFY, scope: 'container' }),
  frameW: P('layout', 'Frame design width', 'number', { min: 100, max: 4000, step: 10, scope: 'container', unit: 'px' }),
  frameH: P('layout', 'Frame design height', 'number', { min: 40, max: 4000, step: 10, scope: 'container', unit: 'px' }),
  contentWidth: P('layout', 'Content width', 'enum', { options: ['narrow', 'normal', 'wide', 'full'], scope: 'section' }),

  // --- as a child of its parent
  alignSelf: P('child', 'Align self', 'enum', { options: ['auto', ...ALIGN] }),
  grow: P('child', 'Grow', 'number', { min: 0, max: 12, step: 1 }),
  shrink: P('child', 'Shrink', 'number', { min: 0, max: 12, step: 1 }),
  basis: P('child', 'Basis', 'length'),
  colSpan: P('child', 'Column span', 'number', { min: 1, max: 12, step: 1 }),
  order: P('child', 'Order', 'number', { min: -20, max: 20, step: 1 }),
  snapAlign: P('child', 'Snap to', 'enum', { options: ['start', 'center', 'end'] }),
  // frame children, in percent of the frame
  x: P('child', 'X', 'number', { min: -100, max: 200, step: 0.1, unit: '%', frame: true }),
  y: P('child', 'Y', 'number', { min: -100, max: 200, step: 0.1, unit: '%', frame: true }),
  w: P('child', 'Width', 'number', { min: 0, max: 300, step: 0.1, unit: '%', frame: true }),
  h: P('child', 'Height', 'number', { min: 0, max: 300, step: 0.1, unit: '%', frame: true }),
  z: P('child', 'Stack order (z-index)', 'number', { min: -10, max: 100, step: 1 }),

  // --- size
  width: P('size', 'Width', 'length', { auto: true, token: 'size' }),
  height: P('size', 'Height', 'length', { auto: true }),
  minWidth: P('size', 'Min width', 'length', { token: 'size' }),
  maxWidth: P('size', 'Max width', 'length', { auto: true, autoAs: 'none', token: 'size' }),
  minHeight: P('size', 'Min height', 'length'),
  maxHeight: P('size', 'Max height', 'length', { auto: true, autoAs: 'none' }),
  aspectRatio: P('size', 'Aspect ratio', 'enum', { options: ['auto', '1 / 1', '4 / 3', '3 / 2', '16 / 9', '21 / 9', '3 / 4', '2 / 3', '9 / 16'] }),
  overflow: P('size', 'Overflow', 'enum', { options: ['visible', 'hidden', 'clip', 'auto'] }),
  overflowX: P('size', 'Overflow sideways', 'enum', { options: ['visible', 'hidden', 'auto', 'scroll'] }),
  scrollSnap: P('size', 'Scroll snap', 'enum', { options: ['none', 'x mandatory', 'x proximity', 'y mandatory', 'y proximity'] }),
  scrollPadding: P('size', 'Snap inset (sides)', 'length', { token: 'space' }),
  hideScrollbar: P('size', 'Hide scrollbar', 'bool'),

  // --- spacing
  marginTop: P('space', 'Margin top', 'length', { auto: true, token: 'space', negative: true }),
  marginRight: P('space', 'Margin right', 'length', { auto: true, token: 'space', negative: true }),
  marginBottom: P('space', 'Margin bottom', 'length', { auto: true, token: 'space', negative: true }),
  marginLeft: P('space', 'Margin left', 'length', { auto: true, token: 'space', negative: true }),
  paddingTop: P('space', 'Padding top', 'length', { token: 'space' }),
  paddingRight: P('space', 'Padding right', 'length', { token: 'space' }),
  paddingBottom: P('space', 'Padding bottom', 'length', { token: 'space' }),
  paddingLeft: P('space', 'Padding left', 'length', { token: 'space' }),

  // --- position
  position: P('position', 'Position', 'enum', { options: ['static', 'relative', 'sticky', 'absolute', 'fixed'] }),
  top: P('position', 'Top', 'length', { negative: true }),
  right: P('position', 'Right', 'length', { negative: true }),
  bottom: P('position', 'Bottom', 'length', { negative: true }),
  left: P('position', 'Left', 'length', { negative: true }),

  // --- typography
  fontFamily: P('type', 'Font', 'font', { scope: 'text' }),
  fontSize: P('type', 'Size', 'length', { token: 'font.size', scope: 'text' }),
  fontWeight: P('type', 'Weight', 'enum', { options: ['100', '200', '300', '400', '500', '600', '700', '800', '900'], token: 'font.weight', scope: 'text' }),
  fontStyle: P('type', 'Style', 'enum', { options: ['normal', 'italic'], scope: 'text' }),
  lineHeight: P('type', 'Line height', 'number', { min: 0.8, max: 3, step: 0.05, digits: 4, token: 'leading', scope: 'text' }),
  letterSpacing: P('type', 'Letter spacing', 'length', { scope: 'text', negative: true }),
  textAlign: P('type', 'Align', 'enum', { options: ['start', 'center', 'end', 'justify'], scope: 'text' }),
  textTransform: P('type', 'Case', 'enum', { options: ['none', 'uppercase', 'lowercase', 'capitalize'], scope: 'text' }),
  textDecoration: P('type', 'Decoration', 'enum', { options: ['none', 'underline', 'line-through'], scope: 'text', state: true }),
  textWrap: P('type', 'Wrapping', 'enum', { options: ['wrap', 'balance', 'pretty', 'nowrap'], scope: 'text' }),
  color: P('type', 'Colour', 'color', { scope: 'text', state: true }),
  iconStroke: P('type', 'Line weight', 'number', { min: 0.5, max: 4, step: 0.25, digits: 2, scope: 'icon' }),
  // --- background
  bgColor: P('background', 'Colour', 'color', { state: true }),
  gradient: P('background', 'Gradient', 'gradient', { state: true }),
  bgImage: P('background', 'Image', 'asset'),
  bgSize: P('background', 'Image fit', 'enum', { options: ['cover', 'contain', 'auto'] }),
  bgPosition: P('background', 'Image position', 'enum', { options: BG_POS }),
  bgOverlay: P('background', 'Image overlay', 'color'),
  objectFit: P('background', 'Fit', 'enum', { options: ['cover', 'contain', 'fill', 'none'], scope: 'media' }),
  objectPosition: P('background', 'Focal point', 'enum', { options: BG_POS, scope: 'media' }),

  // --- border
  borderTop: P('border', 'Border top', 'length'),
  borderRight: P('border', 'Border right', 'length'),
  borderBottom: P('border', 'Border bottom', 'length'),
  borderLeft: P('border', 'Border left', 'length'),
  borderStyle: P('border', 'Border style', 'enum', { options: ['solid', 'dashed', 'dotted', 'double'] }),
  borderColor: P('border', 'Border colour', 'color', { state: true }),
  radiusTL: P('border', 'Radius top-left', 'length', { token: 'radius' }),
  radiusTR: P('border', 'Radius top-right', 'length', { token: 'radius' }),
  radiusBR: P('border', 'Radius bottom-right', 'length', { token: 'radius' }),
  radiusBL: P('border', 'Radius bottom-left', 'length', { token: 'radius' }),

  // --- effects
  shadow: P('effects', 'Shadow', 'shadow', { state: true }),
  opacity: P('effects', 'Opacity', 'number', { min: 0, max: 1, step: 0.01, state: true }),
  blur: P('effects', 'Blur', 'number', { min: 0, max: 60, step: 1, unit: 'px', state: true }),
  backdropBlur: P('effects', 'Backdrop blur', 'number', { min: 0, max: 60, step: 1, unit: 'px', state: true }),
  backdropSaturate: P('effects', 'Backdrop saturation', 'number', { min: 0, max: 300, step: 1, unit: '%', state: true }),
  brightness: P('effects', 'Brightness', 'number', { min: 0, max: 300, step: 1, unit: '%', state: true }),
  contrast: P('effects', 'Contrast', 'number', { min: 0, max: 300, step: 1, unit: '%', state: true }),
  saturate: P('effects', 'Saturation', 'number', { min: 0, max: 300, step: 1, unit: '%', state: true }),
  grayscale: P('effects', 'Grayscale', 'number', { min: 0, max: 100, step: 1, unit: '%', state: true }),
  translateX: P('effects', 'Move X', 'length', { negative: true, state: true }),
  translateY: P('effects', 'Move Y', 'length', { negative: true, state: true }),
  rotate: P('effects', 'Rotate', 'number', { min: -360, max: 360, step: 1, unit: 'deg', state: true }),
  scale: P('effects', 'Scale', 'number', { min: 0, max: 300, step: 1, unit: '%', state: true }),
  mixBlendMode: P('effects', 'Blend mode', 'enum', { options: ['normal', 'multiply', 'screen', 'overlay', 'soft-light', 'difference'] }),
  cursor: P('effects', 'Cursor', 'enum', { options: ['auto', 'pointer', 'default', 'text', 'not-allowed', 'grab'] }),
  transitionDuration: P('effects', 'Transition time', 'duration', { token: 'duration' }),
  transitionEase: P('effects', 'Transition easing', 'enum', { options: ['ease', 'ease-in', 'ease-out', 'ease-in-out', 'linear', '{ease.out}', '{ease.in-out}'] }),
  hide: P('effects', 'Hide at this size', 'bool'),
  visuallyHidden: P('effects', 'Only for screen readers', 'bool'),
};

export const STYLE_KEYS = new Set(Object.keys(PROPS));
export const STATE_KEYS = new Set(Object.keys(PROPS).filter((k) => PROPS[k].state));
export const FRAME_KEYS = ['x', 'y', 'w', 'h'];

// ---------------------------------------------------------------- ids + creation

let idSeed = null;
export function setIdSeed(seed) {
  idSeed = seed === null ? null : { n: seed };
}

export function genId(prefix = 'n') {
  if (idSeed) return `${prefix}_${(idSeed.n++).toString(36).padStart(4, '0')}`;
  const bytes = new Uint8Array(5);
  (globalThis.crypto || { getRandomValues: (a) => a.map(() => Math.floor(Math.random() * 256)) }).getRandomValues(bytes);
  return `${prefix}_${[...bytes].map((b) => b.toString(36).padStart(2, '0')).join('').slice(0, 8)}`;
}

const T = (token) => `{${token}}`;

/** Styles every new node of a type starts with. All values are tokens or literals. */
export function defaultStyle(type) {
  switch (type) {
    case 'section':
      return { base: { layout: 'stack', gap: T('space.5'), paddingTop: T('space.section-md'), paddingBottom: T('space.section-md'), contentWidth: 'normal' } };
    case 'container':
      return { base: { layout: 'stack', gap: T('space.4') } };
    case 'details':
      return { base: { layout: 'stack', gap: T('space.3'), paddingTop: T('space.4'), paddingBottom: T('space.4'), borderBottom: '1px', borderStyle: 'solid', borderColor: T('color.border') } };
    case 'heading':
      return { base: { fontFamily: T('font.family.heading'), fontSize: T('font.size.2xl'), fontWeight: T('font.weight.bold'), lineHeight: T('leading.tight'), textWrap: 'balance' } };
    case 'text':
      return { base: { fontSize: T('font.size.base'), lineHeight: T('leading.normal'), maxWidth: '65ch' } };
    case 'button':
      return {
        base: {
          alignSelf: 'start',
          paddingTop: '0.7em',
          paddingBottom: '0.7em',
          paddingLeft: '1.4em',
          paddingRight: '1.4em',
          minHeight: '2.75rem',
          fontSize: T('font.size.base'),
          fontWeight: T('font.weight.semibold'),
          lineHeight: T('leading.tight'),
          bgColor: T('color.primary'),
          color: T('color.on-primary'),
          radiusTL: T('radius.md'),
          radiusTR: T('radius.md'),
          radiusBR: T('radius.md'),
          radiusBL: T('radius.md'),
          cursor: 'pointer',
          transitionDuration: T('duration.fast'),
          transitionEase: T('ease.out'),
        },
        states: { hover: { translateY: '-2px', shadow: T('shadow.md') }, active: { translateY: '0px' } },
      };
    case 'image':
      return { base: { maxWidth: '100%', objectFit: 'cover' } };
    case 'video':
      return { base: { width: '100%', aspectRatio: '16 / 9', objectFit: 'cover' } };
    case 'icon':
      return { base: { fontSize: T('font.size.xl'), color: T('color.primary') } };
    case 'divider':
      return { base: { borderTop: '1px', borderStyle: 'solid', borderColor: T('color.border'), width: '100%' } };
    case 'form':
      return { base: { layout: 'stack', gap: T('space.4'), maxWidth: '32rem' } };
    default:
      return { base: {} };
  }
}

export function defaultProps(type) {
  switch (type) {
    case 'section':
    case 'container':
    case 'text':
      return { tag: NODE_TYPES[type].defaultTag, ...(type === 'text' ? { html: 'Write something worth reading.' } : {}) };
    case 'heading':
      return { level: 2, html: 'A clear, confident headline' };
    case 'button':
      return { html: 'Get started', href: '#', newTab: false };
    case 'image':
      return { asset: null, src: '', alt: '', decorative: false, priority: false };
    case 'video':
      return { src: '', title: '', autoplay: false };
    case 'icon':
      return { name: 'star', label: '' };
    case 'details':
      return { summary: 'Question or title', open: false };
    case 'form':
      return {
        action: '',
        submitLabel: 'Send message',
        fields: [
          { id: 'name', label: 'Name', type: 'text', required: true },
          { id: 'email', label: 'Email', type: 'email', required: true },
          { id: 'message', label: 'Message', type: 'textarea', required: false },
        ],
      };
    case 'embed':
      return { code: '<!-- Paste an embed snippet here -->' };
    default:
      return {};
  }
}

/** Creates a node. `init` may override name, props, style, states, children, css. */
export function createNode(type, init = {}) {
  if (!NODE_TYPES[type]) throw new Error(`Unknown node type: ${type}`);
  const base = defaultStyle(type);
  const merge = (...layers) => Object.fromEntries(Object.entries(Object.assign({}, ...layers)).filter(([, v]) => v !== null && v !== undefined));
  const style = { base: merge(base.base, init.style?.base) };
  for (const bp of BP_IDS.slice(1)) if (init.style?.[bp]) style[bp] = { ...init.style[bp] };
  const states = {};
  for (const s of STATES) {
    const merged = merge(base.states?.[s], init.states?.[s]);
    if (Object.keys(merged).length) states[s] = merged;
  }
  return {
    id: init.id || genId('n'),
    type,
    name: init.name || NODE_TYPES[type].label,
    props: { ...defaultProps(type), ...(init.props || {}) },
    style,
    states,
    css: init.css || {},
    attrs: init.attrs || {},
    locked: !!init.locked,
    children: init.children || [],
  };
}

export function createPage(name = 'Home', slug = '') {
  const root = createNode('container', { name: 'Page', props: { tag: 'main' }, style: { base: { layout: 'stack', gap: '0px' } } });
  return { id: genId('p'), name, slug, title: '', description: '', ogImage: null, noindex: false, useHeader: true, useFooter: true, root };
}

export function newProject(name = 'My website') {
  return {
    schema: SCHEMA_VERSION,
    id: genId('proj'),
    name,
    site: {
      lang: 'en',
      title: name,
      description: '',
      baseUrl: '',
      favicon: null,
      ogImage: null,
      breakpoints: { ...DEFAULT_BREAKPOINTS },
      fonts: [],
      body: { bgColor: T('color.bg'), color: T('color.text'), fontFamily: T('font.family.body'), fontSize: T('font.size.base'), lineHeight: T('leading.normal') },
    },
    tokens: defaultTokens(),
    assets: {},
    shared: { header: null, footer: null },
    pages: [createPage('Home', '')],
  };
}

/** Fills anything missing so older or hand-edited projects still compile. */
export function normalizeProject(input) {
  const p = structuredClone(input || {});
  const fresh = newProject(p.name || 'My website');
  p.schema = SCHEMA_VERSION;
  p.id ||= fresh.id;
  p.name ||= fresh.name;
  p.site = { ...fresh.site, ...(p.site || {}) };
  p.site.breakpoints = { ...DEFAULT_BREAKPOINTS, ...(p.site.breakpoints || {}) };
  p.site.body = { ...fresh.site.body, ...(p.site.body || {}) };
  p.site.fonts ||= [];
  p.tokens ||= fresh.tokens;
  if (p.tokens.color && !p.tokens.color.link && p.tokens.color.primary) p.tokens.color.link = structuredClone(p.tokens.color.primary);
  p.assets ||= {};
  p.shared = { header: p.shared?.header || null, footer: p.shared?.footer || null };
  p.pages = Array.isArray(p.pages) && p.pages.length ? p.pages : fresh.pages;
  const fix = (node) => {
    node.id ||= genId('n');
    node.name = typeof node.name === 'string' && node.name.trim() ? node.name : NODE_TYPES[node.type]?.label || 'Item';
    node.props ||= {};
    node.style ||= { base: {} };
    node.style.base ||= {};
    node.states ||= {};
    node.css ||= {};
    node.attrs ||= {};
    // Hand-edited or newer files may contain types this version does not know; drop them instead of crashing.
    node.children = (Array.isArray(node.children) ? node.children : []).filter((c) => c && NODE_TYPES[c.type]);
    node.children.forEach(fix);
  };
  for (const page of p.pages) {
    page.id ||= genId('p');
    page.slug = page.slug ?? '';
    if (!NODE_TYPES[page.root?.type]) page.root = createPage().root;
    page.useHeader = page.useHeader !== false;
    page.useFooter = page.useFooter !== false;
    fix(page.root);
  }
  if (!NODE_TYPES[p.shared.header?.type]) p.shared.header = null;
  if (!NODE_TYPES[p.shared.footer?.type]) p.shared.footer = null;
  if (p.shared.header) fix(p.shared.header);
  if (p.shared.footer) fix(p.shared.footer);
  return p;
}

// ---------------------------------------------------------------- tree helpers

export function walk(node, visit, parent = null, index = 0, depth = 0) {
  if (visit(node, parent, index, depth) === false) return false;
  for (let i = 0; i < node.children.length; i++) {
    if (walk(node.children[i], visit, node, i, depth + 1) === false) return false;
  }
  return true;
}

/** All roots in document order: header, then each page, then footer. */
export function roots(project) {
  const list = [];
  if (project.shared.header) list.push({ kind: 'header', node: project.shared.header });
  for (const page of project.pages) list.push({ kind: 'page', page, node: page.root });
  if (project.shared.footer) list.push({ kind: 'footer', node: project.shared.footer });
  return list;
}

export function findNode(project, id) {
  for (const root of roots(project)) {
    let found = null;
    walk(root.node, (node, parent, index) => {
      if (node.id === id) {
        found = { node, parent, index, root };
        return false;
      }
      return true;
    });
    if (found) return found;
  }
  return null;
}

/** "Nav link 2" and "Nav link copy" are both the "Nav link" kind of element: copies are numbered, not renamed. */
export const baseName = (name) => String(name ?? '').replace(/(\s+(copy|\d{1,3}))+$/i, '').trim() || String(name ?? '');

export function cloneNode(node, { fresh = true } = {}) {
  const copy = structuredClone(node);
  if (fresh) walk(copy, (n) => void (n.id = genId('n')));
  return copy;
}

export function countNodes(node) {
  let n = 0;
  walk(node, () => void n++);
  return n;
}

export function pageBySlug(project, slug) {
  return project.pages.find((p) => p.slug === slug);
}

export function isContainer(node) {
  return CONTAINER_TYPES.has(node.type);
}

export { PALETTES };
