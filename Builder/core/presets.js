// Ready-made building material. Everything here is plain project data produced through
// createNode(): no special cases in the compiler. A material is just a bundle of real
// style properties; a block is just a subtree. After inserting, every value is editable.

import { createNode, newProject, createPage } from './schema.js';
import { applyPalette, PALETTES } from './tokens.js';
import { findPalette } from './palettes.js';
import { parseColor, toCss, withAlpha } from './color.js';

const T = (token) => `{${token}}`;

// ---------------------------------------------------------------- materials

export const MATERIAL_KEYS = ['bgColor', 'gradient', 'borderTop', 'borderRight', 'borderBottom', 'borderLeft', 'borderStyle', 'borderColor', 'shadow', 'backdropBlur'];

const tinted = (tint, fallback, alpha) => toCss(withAlpha(parseColor(tint || fallback) || parseColor(fallback), alpha));
const edge = (width, color) => ({ borderTop: width, borderRight: width, borderBottom: width, borderLeft: width, borderStyle: 'solid', borderColor: color });
const shadowLayer = (x, y, blur, color, spread = 0, inset = false) => ({ x: `${x}px`, y: `${y}px`, blur: `${blur}px`, spread: `${spread}px`, color, inset });
const stops = (...list) => list.map(([color, pos]) => ({ color, pos }));

/** id, label, one-line hint, and build(tint) -> { prop: value } for the keys in MATERIAL_KEYS. */
export const MATERIALS = [
  {
    id: 'glass',
    label: 'Glass',
    hint: 'See-through with a soft blur. Best over images or colour.',
    build: (tint) => ({ bgColor: tinted(tint, '#ffffff', 0.14), backdropBlur: 14, ...edge('1px', tinted(tint, '#ffffff', 0.3)), shadow: [shadowLayer(0, 4, 30, 'rgba(0, 0, 0, 0.12)')] }),
  },
  {
    id: 'frosted',
    label: 'Frosted',
    hint: 'Heavier blur and more white. Easier to read over busy images.',
    build: (tint) => ({ bgColor: tinted(tint, '#ffffff', 0.4), backdropBlur: 22, ...edge('1px', tinted(tint, '#ffffff', 0.5)), shadow: [shadowLayer(0, 8, 32, 'rgba(0, 0, 0, 0.12)')] }),
  },
  {
    id: 'metal',
    label: 'Polished metal',
    hint: 'Bright metallic gradient with a highlight edge.',
    build: () => ({
      gradient: { type: 'linear', angle: 145, stops: stops(['#b0b0b0', 0], ['#e0e0e0', 35], ['#c8c8c8', 70], ['#a0a0a0', 100]) },
      ...edge('1px', '#b4b4b4'),
      shadow: [shadowLayer(0, 2, 12, 'rgba(0, 0, 0, 0.2)'), shadowLayer(0, 1, 0, 'rgba(255, 255, 255, 0.4)', 0, true)],
    }),
  },
  {
    id: 'satin',
    label: 'Satin',
    hint: 'A calm horizontal sheen.',
    build: () => ({
      gradient: { type: 'linear', angle: 90, stops: stops(['#c9c9c9', 0], ['#e6e6e6', 50], ['#c2c2c2', 100]) },
      ...edge('1px', '#999999'),
      shadow: [shadowLayer(0, 2, 8, 'rgba(0, 0, 0, 0.15)')],
    }),
  },
  {
    id: 'neon',
    label: 'Neon',
    hint: 'Dark panel with a glowing edge. Tint sets the glow colour.',
    build: (tint) => {
      const glow = tint || '#00ffff';
      return { bgColor: 'rgba(0, 0, 0, 0.85)', ...edge('2px', glow), shadow: [shadowLayer(0, 0, 8, glow), shadowLayer(0, 0, 20, tinted(glow, '#00ffff', 0.3)), shadowLayer(0, 0, 8, tinted(glow, '#00ffff', 0.1), 0, true)] };
    },
  },
  {
    id: 'soft',
    label: 'Soft',
    hint: 'Gentle, low shadow. Good for cards.',
    build: (tint) => ({ bgColor: tint || '#f0f0f0', shadow: [shadowLayer(0, 2, 12, 'rgba(0, 0, 0, 0.08)'), shadowLayer(0, 1, 3, 'rgba(0, 0, 0, 0.06)')] }),
  },
  {
    id: 'deep',
    label: 'Deep',
    hint: 'A tall shadow that lifts the element off the page.',
    build: (tint) => ({ bgColor: tint || '#e8e8e8', shadow: [shadowLayer(0, 10, 40, 'rgba(0, 0, 0, 0.2)'), shadowLayer(0, 4, 12, 'rgba(0, 0, 0, 0.1)')] }),
  },
  {
    id: 'neumorphic',
    label: 'Neumorphic',
    hint: 'Pressed-from-the-surface look (light and dark shadows).',
    build: (tint) => ({ bgColor: tint || '#e0e0e0', shadow: [shadowLayer(8, 8, 16, '#bebebe'), shadowLayer(-8, -8, 16, '#ffffff')] }),
  },
  {
    id: 'card',
    label: 'Card (theme)',
    hint: 'Uses your theme tokens, so it follows palette changes.',
    build: () => ({ bgColor: T('color.surface'), ...edge('1px', T('color.border')), shadow: T('shadow.sm') }),
  },
  {
    id: 'outline',
    label: 'Outline',
    hint: 'Transparent with a theme-coloured border.',
    build: () => ({ bgColor: 'transparent', ...edge('2px', T('color.link')) }),
  },
  { id: 'flat', label: 'Flat (clear material)', hint: 'Removes background, border, shadow and blur.', build: () => ({}) },
];

/** A patch for style.base: every material key is set or explicitly unset (null). */
export function materialPatch(id, tint = '') {
  const material = MATERIALS.find((m) => m.id === id);
  const values = material ? material.build(tint) : {};
  return Object.fromEntries(MATERIAL_KEYS.map((k) => [k, values[k] ?? null]));
}

// ---------------------------------------------------------------- node helpers

const heading = (name, level, html, style = {}) => createNode('heading', { name, props: { level, html }, style: { base: style } });
const text = (name, html, style = {}, props = {}) => createNode('text', { name, props: { html, ...props }, style: { base: style } });
const group = (name, children, base = {}, extra = {}) => createNode('container', { name, children, style: { base, ...extra.style }, props: extra.props, attrs: extra.attrs });
const section = (name, children, base = {}, extra = {}) => createNode('section', { name, children, style: { base, ...extra.style }, props: extra.props, attrs: extra.attrs });

const BTN_SECONDARY = {
  bgColor: 'transparent',
  color: T('color.link'),
  borderTop: '2px',
  borderRight: '2px',
  borderBottom: '2px',
  borderLeft: '2px',
  borderStyle: 'solid',
  borderColor: T('color.link'),
};

function button(name, html, href, variant = 'primary', extra = {}) {
  const base = variant === 'secondary' ? BTN_SECONDARY : variant === 'accent' ? { bgColor: T('color.accent'), color: T('color.on-accent') } : {};
  const states = variant === 'secondary' ? { hover: { bgColor: T('color.surface') } } : {};
  return createNode('button', { name, props: { html, href }, style: { base: { ...base, ...extra } }, states });
}

const buttonRow = (name, buttons, base = {}) => group(name, buttons, { layout: 'row', gap: T('space.3'), ...base });

const card = (name, children, extra = {}) =>
  group(name, children, {
    layout: 'stack',
    gap: T('space.3'),
    paddingTop: T('space.5'),
    paddingRight: T('space.5'),
    paddingBottom: T('space.5'),
    paddingLeft: T('space.5'),
    ...materialPatchBase('card'),
    radiusTL: T('radius.lg'),
    radiusTR: T('radius.lg'),
    radiusBR: T('radius.lg'),
    radiusBL: T('radius.lg'),
    ...extra,
  });

function materialPatchBase(id) {
  return Object.fromEntries(Object.entries(materialPatch(id)).filter(([, v]) => v !== null));
}

const sectionIntro = (title, lead, align = 'center', level = 2) => [
  heading('Heading', level, title, { textAlign: align }),
  ...(lead ? [text('Intro', lead, { textAlign: align, color: T('color.muted'), ...(align === 'center' ? { marginLeft: 'auto', marginRight: 'auto' } : {}) })] : []),
];

// ---------------------------------------------------------------- blocks

const FEATURES = [
  ['zap', 'Fast by default', 'Pages are lean HTML and CSS with no framework to download, so they load quickly everywhere.'],
  ['shield', 'Accessible', 'Semantic markup, visible focus and checked colour contrast come built in.'],
  ['sparkles', 'Yours to shape', 'Every spacing, colour and layout rule can be tuned down to the last pixel.'],
];

export const BLOCKS = [
  {
    id: 'hero',
    label: 'Hero (centered)',
    category: 'Hero',
    build: (o = {}) =>
      section(
        o.name || 'Hero',
        [
          heading('Title', 1, o.title || 'Build the site you actually imagined', { fontSize: T('font.size.3xl'), textAlign: 'center' }),
          text('Lead', o.lead || 'A short, confident sentence about what you do and who it is for.', { fontSize: T('font.size.lg'), textAlign: 'center', maxWidth: '40rem' }),
          buttonRow('Actions', [button('Primary action', o.cta || 'Get started', o.href || '#contact'), button('Secondary action', o.cta2 || 'Learn more', o.href2 || '#features', 'secondary')], { justify: 'center' }),
        ],
        { bgColor: T('color.surface'), align: 'center', gap: T('space.5'), paddingTop: T('space.section-lg'), paddingBottom: T('space.section-lg') },
      ),
  },
  {
    id: 'hero-split',
    label: 'Hero (text + visual)',
    category: 'Hero',
    build: (o = {}) =>
      section(
        o.name || 'Hero',
        [
          group(
            'Copy',
            [
              text('Eyebrow', o.eyebrow || 'Welcome', { fontSize: T('font.size.sm'), fontWeight: T('font.weight.semibold'), textTransform: 'uppercase', letterSpacing: '0.08em', color: T('color.link') }),
              heading('Title', 1, o.title || 'A bold promise, said simply', { fontSize: T('font.size.3xl') }),
              text('Lead', o.lead || 'Explain the value in one or two sentences. Keep it concrete and free of jargon.', { fontSize: T('font.size.lg') }),
              buttonRow('Actions', [button('Primary action', o.cta || 'Get started', o.href || '#contact'), button('Secondary action', o.cta2 || 'See how it works', o.href2 || '#features', 'secondary')]),
            ],
            { layout: 'stack', gap: T('space.4'), justify: 'center' },
          ),
          group('Visual', [], {
            gradient: { type: 'linear', angle: 135, stops: [{ color: T('color.primary'), pos: 0 }, { color: T('color.accent'), pos: 100 }] },
            aspectRatio: '4 / 3',
            radiusTL: T('radius.xl'),
            radiusTR: T('radius.xl'),
            radiusBR: T('radius.xl'),
            radiusBL: T('radius.xl'),
            shadow: T('shadow.lg'),
          }),
        ],
        { layout: 'grid', columns: 1, gap: T('space.7'), align: 'center', paddingTop: T('space.section-lg'), paddingBottom: T('space.section-lg') },
        { style: { lg: { columns: 2 } } },
      ),
  },
  {
    id: 'features',
    label: 'Feature grid',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'Features',
        [
          ...sectionIntro(o.title || 'Everything you need', o.lead || 'Three short reasons to choose you.', 'center', o.level),
          group(
            'Grid',
            (o.items || FEATURES).map(([icon, title, body]) =>
              card('Feature', [createNode('icon', { name: 'Icon', props: { name: icon }, style: { base: { fontSize: T('font.size.2xl') } } }), heading('Title', (o.level || 2) + 1, title, { fontSize: T('font.size.lg') }), text('Body', body)]),
            ),
            { layout: 'grid', columns: 'auto', minCol: '16rem', gap: T('space.5') },
          ),
        ],
        { gap: T('space.6') },
        { attrs: { id: 'features' } },
      ),
  },
  {
    id: 'stats',
    label: 'Numbers',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'Numbers',
        [
          group(
            'Grid',
            (o.items || [['12k', 'Happy customers'], ['98%', 'Would recommend'], ['24/7', 'Support']]).map(([value, label]) =>
              group('Stat', [text('Value', value, { fontSize: T('font.size.3xl'), fontWeight: T('font.weight.bold'), lineHeight: T('leading.tight'), color: T('color.link') }), text('Label', label)], { layout: 'stack', gap: T('space.1'), align: 'center' }),
            ),
            { layout: 'grid', columns: 1, gap: T('space.6') },
            { style: { md: { columns: 3 } } },
          ),
        ],
        { paddingTop: T('space.section-sm'), paddingBottom: T('space.section-sm') },
        { props: { tag: 'div' } },
      ),
  },
  {
    id: 'media-text',
    label: 'Image + text',
    category: 'Content',
    build: (o = {}) => {
      const radius = { radiusTL: T('radius.lg'), radiusTR: T('radius.lg'), radiusBR: T('radius.lg'), radiusBL: T('radius.lg') };
      const visual =
        o.image === false
          ? group('Visual', [], { gradient: { type: 'linear', angle: 135, stops: [{ color: T('color.accent'), pos: 0 }, { color: T('color.primary'), pos: 100 }] }, aspectRatio: '4 / 3', ...radius })
          : createNode('image', { name: 'Photo', props: { alt: '' }, style: { base: { width: '100%', aspectRatio: '4 / 3', ...radius } } });
      return section(
        o.name || 'Story',
        [
          visual,
          group('Copy', [heading('Title', o.level || 2, o.title || 'Tell the story behind it'), text('Body', o.body || 'Share what you do, why you do it and what makes it different. Two or three sentences is plenty.'), button('Action', o.cta || 'Read more', o.href || '#', 'secondary')], { layout: 'stack', gap: T('space.4'), justify: 'center' }),
        ],
        { layout: 'grid', columns: 1, gap: T('space.7'), align: 'center' },
        { style: { lg: { columns: 2 } } },
      );
    },
  },
  {
    id: 'testimonial',
    label: 'Testimonial',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'Testimonial',
        [
          text('Quote', o.quote || '“It took one afternoon to launch, and it looks like we paid an agency.”', { fontSize: T('font.size.xl'), textAlign: 'center', maxWidth: '42rem' }, { tag: 'blockquote' }),
          text('Author', o.author || 'Alex Morgan, founder', { fontWeight: T('font.weight.semibold'), textAlign: 'center' }),
        ],
        { align: 'center', gap: T('space.4'), bgColor: T('color.surface') },
        { props: { tag: 'div' } },
      ),
  },
  {
    id: 'pricing',
    label: 'Pricing',
    category: 'Content',
    build: (o = {}) => {
      const plans = o.plans || [
        ['Starter', '£0', 'For trying things out', ['1 site', 'Community support']],
        ['Pro', '£12', 'For growing projects', ['Unlimited pages', 'Custom domain', 'Priority support']],
        ['Studio', '£39', 'For teams and agencies', ['Everything in Pro', '10 collaborators', 'White label']],
      ];
      return section(
        o.name || 'Pricing',
        [
          ...sectionIntro(o.title || 'Simple pricing', o.lead || 'No surprises. Change plan any time.', 'center', o.level),
          group(
            'Plans',
            plans.map(([name, price, note, perks], i) =>
              card(
                'Plan',
                [
                  heading('Name', (o.level || 2) + 1, name, { fontSize: T('font.size.lg') }),
                  text('Price', price, { fontSize: T('font.size.3xl'), fontWeight: T('font.weight.bold'), lineHeight: T('leading.tight') }),
                  text('Note', note, { color: T('color.muted') }),
                  group(
                    'Perks',
                    perks.map((p) => text('Perk', p, {}, { tag: 'li' })),
                    { layout: 'stack', gap: T('space.2') },
                    { props: { tag: 'ul' } },
                  ),
                  button('Choose', `Choose ${name}`, o.href || '#contact', i === 1 ? 'primary' : 'secondary', { marginTop: 'auto' }),
                ],
                i === 1 ? { ...edge('2px', T('color.link')) } : {},
              ),
            ),
            { layout: 'grid', columns: 'auto', minCol: '15rem', gap: T('space.5'), align: 'stretch' },
          ),
        ],
        { gap: T('space.6') },
        { attrs: { id: 'pricing' } },
      );
    },
  },
  {
    id: 'faq',
    label: 'FAQ (accordion)',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'FAQ',
        [
          ...sectionIntro(o.title || 'Questions, answered', '', 'center', o.level),
          group(
            'Questions',
            (o.items || [['How long does setup take?', 'Most people publish their first page in under an hour.'], ['Can I use my own domain?', 'Yes. Export the site and host it anywhere you like.'], ['Do I need to write code?', 'No. The exported HTML and CSS are clean enough to read if you ever want to.']]).map(([q, a]) =>
              createNode('details', { name: 'Question', props: { summary: q }, children: [text('Answer', a)] }),
            ),
            { layout: 'stack', gap: T('space.0'), maxWidth: T('size.content-narrow'), marginLeft: 'auto', marginRight: 'auto', width: '100%' },
          ),
        ],
        { gap: T('space.6') },
        { attrs: { id: 'faq' } },
      ),
  },
  {
    id: 'cta',
    label: 'Call to action',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'Call to action',
        [
          heading('Title', 2, o.title || 'Ready when you are', { textAlign: 'center' }),
          text('Lead', o.lead || 'Tell people exactly what happens next.', { textAlign: 'center' }),
          button('Action', o.cta || 'Get in touch', o.href || '#contact', 'accent'),
        ],
        { bgColor: T('color.secondary'), color: T('color.on-secondary'), align: 'center', gap: T('space.4') },
        { attrs: o.id ? { id: o.id } : {} },
      ),
  },
  {
    id: 'contact',
    label: 'Contact',
    category: 'Content',
    build: (o = {}) =>
      section(
        o.name || 'Contact',
        [
          group('Details', [heading('Title', o.level || 2, o.title || 'Say hello'), text('Lead', o.lead || 'Questions, ideas or a project in mind? Send a note and we will reply within two working days.'), text('Email', o.email || 'hello@example.com', { fontWeight: T('font.weight.semibold') })], { layout: 'stack', gap: T('space.3') }),
          createNode('form', { name: 'Contact form', props: { action: `mailto:${o.email || 'hello@example.com'}` } }),
        ],
        { layout: 'grid', columns: 1, gap: T('space.7') },
        { style: { lg: { columns: 2 } }, attrs: { id: 'contact' } },
      ),
  },
];

const BLOCK_INDEX = new Map(BLOCKS.map((b) => [b.id, b]));
export const buildBlock = (id, options) => BLOCK_INDEX.get(id)?.build(options) ?? null;

/** Shared header. `links` = [[label, href]]. */
export function navbar({ brand = 'Brand', links = [], cta = null } = {}) {
  const items = links.map(([label, href]) => text('Link', `<a href="${href}">${label}</a>`, {}, { tag: 'li' }));
  return section(
    'Navbar',
    [
      text('Brand', `<a href="page:">${brand}</a>`, { fontWeight: T('font.weight.bold'), fontSize: T('font.size.lg') }),
      group('Navigation', [group('Links', items, { layout: 'row', gap: T('space.5'), align: 'center' }, { props: { tag: 'ul' } })], { layout: 'row', align: 'center' }, { props: { tag: 'nav' }, attrs: { 'aria-label': 'Main' } }),
      ...(cta ? [button('Action', cta[0], cta[1])] : []),
    ],
    { layout: 'row', justify: 'between', align: 'center', gap: T('space.4'), paddingTop: T('space.3'), paddingBottom: T('space.3') },
    { props: { tag: 'div' } },
  );
}

/** Shared footer. */
export function footer({ brand = 'Brand', blurb = '', links = [], email = '' } = {}) {
  return section(
    'Footer',
    [
      group(
        'Columns',
        [
          group('About', [text('Brand', brand, { fontWeight: T('font.weight.bold') }), ...(blurb ? [text('Blurb', blurb, { color: T('color.muted') })] : [])], { layout: 'stack', gap: T('space.2') }),
          group('Navigation', [group('Links', links.map(([label, href]) => text('Link', `<a href="${href}">${label}</a>`, {}, { tag: 'li' })), { layout: 'stack', gap: T('space.2') }, { props: { tag: 'ul' } })], { layout: 'stack' }, { props: { tag: 'nav' }, attrs: { 'aria-label': 'Footer' } }),
          ...(email ? [group('Contact', [text('Email', `<a href="mailto:${email}">${email}</a>`)], { layout: 'stack', gap: T('space.2') })] : []),
        ],
        { layout: 'grid', columns: 1, gap: T('space.5') },
        { style: { md: { columns: 3 } } },
      ),
      text('Legal', `© ${brand}. All rights reserved.`, { fontSize: T('font.size.sm'), color: T('color.muted') }, { tag: 'small' }),
    ],
    { bgColor: T('color.surface'), paddingTop: T('space.section-sm'), paddingBottom: T('space.section-sm'), gap: T('space.5') },
    { props: { tag: 'div' } },
  );
}

// ---------------------------------------------------------------- starter sites

function page(project, name, slug, blocks, meta = {}) {
  const p = createPage(name, slug);
  p.title = meta.title || (slug ? `${name} — ${project.name}` : project.name);
  p.description = meta.description || '';
  p.root.children = blocks;
  project.pages.push(p);
  return p;
}

function base(name, paletteName, { description = '' } = {}) {
  const project = newProject(name);
  project.pages = [];
  project.site.description = description;
  const palette = findPalette(paletteName, PALETTES.find((x) => x.name === paletteName) || PALETTES[0]);
  project.tokens = applyPalette(project.tokens, palette);
  return project;
}

export const STARTERS = [
  {
    id: 'blank',
    label: 'Blank page',
    description: 'An empty page with theme tokens. Start from nothing.',
    build() {
      const project = newProject('My website');
      return project;
    },
  },
  {
    id: 'landing',
    label: 'Landing page',
    description: 'One scrolling page: hero, features, numbers, pricing, FAQ, contact.',
    build() {
      const project = base('Launchpad', 'Future', { description: 'A single page to introduce your product and invite people to act.' });
      page(project, 'Home', '', [
        buildBlock('hero-split', { title: 'Launch something people will love', href: 'page:#contact', href2: 'page:#features' }),
        buildBlock('features'),
        buildBlock('stats'),
        buildBlock('testimonial'),
        buildBlock('pricing', { href: 'page:#contact' }),
        buildBlock('faq'),
        buildBlock('contact'),
      ]);
      project.shared.header = createNode('container', { name: 'Site header', props: { tag: 'header' }, style: { base: { gap: '0px', position: 'sticky', top: '0px', z: 50, bgColor: T('color.bg'), borderBottom: '1px', borderStyle: 'solid', borderColor: T('color.border') } } });
      project.shared.header.children = [navbar({ brand: 'Launchpad', links: [['Features', 'page:#features'], ['Pricing', 'page:#pricing'], ['FAQ', 'page:#faq']], cta: ['Contact', 'page:#contact'] })];
      project.shared.footer = createNode('container', { name: 'Site footer', props: { tag: 'footer' }, style: { base: { gap: '0px' } } });
      project.shared.footer.children = [footer({ brand: 'Launchpad', blurb: 'Built with Cielonline Builder.', links: [['Features', 'page:#features'], ['Pricing', 'page:#pricing'], ['FAQ', 'page:#faq']], email: 'hello@example.com' })];
      return project;
    },
  },
  {
    id: 'portfolio',
    label: 'Portfolio',
    description: 'Introduce yourself, show selected work, invite a conversation.',
    build() {
      const project = base('Jamie Rivera', 'Mono Noir', { description: 'Portfolio of Jamie Rivera, independent designer.' });
      const work = ['Brand identity', 'Mobile app', 'Editorial design', 'Packaging'].map((title, i) =>
        card(
          'Project',
          [
            group('Cover', [], {
              gradient: { type: 'linear', angle: 120 + i * 30, stops: [{ color: T('color.primary'), pos: 0 }, { color: T('color.accent'), pos: 100 }] },
              aspectRatio: '4 / 3',
              radiusTL: T('radius.md'),
              radiusTR: T('radius.md'),
              radiusBR: T('radius.md'),
              radiusBL: T('radius.md'),
            }),
            heading('Title', 3, title, { fontSize: T('font.size.lg') }),
            text('Summary', 'A one-line description of the problem and the result.'),
          ],
          { gap: T('space.3') },
        ),
      );
      page(project, 'Home', '', [
        section(
          'Intro',
          [
            heading('Title', 1, 'Hi, I’m Jamie. I design things people use every day.', { fontSize: T('font.size.3xl'), maxWidth: '20ch' }),
            text('Lead', 'Independent product and brand designer based in Leeds, available for projects from March.', { fontSize: T('font.size.lg') }),
            buttonRow('Actions', [button('Work', 'See my work', 'page:#work'), button('Contact', 'Get in touch', 'page:contact', 'secondary')]),
          ],
          { paddingTop: T('space.section-lg'), paddingBottom: T('space.section-md') },
        ),
        section('Work', [heading('Title', 2, 'Selected work'), group('Projects', work, { layout: 'grid', columns: 'auto', minCol: '18rem', gap: T('space.5') })], { gap: T('space.5') }, { attrs: { id: 'work' } }),
        buildBlock('cta', { title: 'Have a project in mind?', lead: 'I take on a handful of projects each quarter.', cta: 'Start a conversation', href: 'page:contact' }),
      ]);
      page(project, 'Contact', 'contact', [buildBlock('contact', { level: 1, title: 'Let’s talk', email: 'jamie@example.com' })]);
      project.shared.header = createNode('container', { name: 'Site header', props: { tag: 'header' }, style: { base: { gap: '0px' } } });
      project.shared.header.children = [navbar({ brand: 'Jamie Rivera', links: [['Work', 'page:#work'], ['Contact', 'page:contact']] })];
      project.shared.footer = createNode('container', { name: 'Site footer', props: { tag: 'footer' }, style: { base: { gap: '0px' } } });
      project.shared.footer.children = [footer({ brand: 'Jamie Rivera', links: [['Work', 'page:#work'], ['Contact', 'page:contact']] })];
      return project;
    },
  },
  {
    id: 'business',
    label: 'Small business (4 pages)',
    description: 'Home, About, Services and Contact with a shared header and footer.',
    build() {
      const project = base('Northside Studio', 'Warm White', { description: 'Northside Studio: friendly, practical help for local businesses.' });
      page(project, 'Home', '', [buildBlock('hero', { title: 'Friendly help for local businesses', lead: 'Practical, plain-English support, from your first idea to your tenth year.', cta: 'See our services', href: 'page:services', cta2: 'Talk to us', href2: 'page:contact' }), buildBlock('features', { title: 'Why people choose us' }), buildBlock('testimonial'), buildBlock('cta', { title: 'Let’s make a plan', cta: 'Book a free call', href: 'page:contact' })]);
      page(project, 'About', 'about', [buildBlock('media-text', { level: 1, image: false, title: 'A small team that cares', body: 'We started Northside Studio to give local businesses the same quality of support that larger companies take for granted.', cta: 'Our services', href: 'page:services' }), buildBlock('stats')]);
      page(project, 'Services', 'services', [buildBlock('pricing', { level: 1, title: 'Services and pricing', href: 'page:contact' }), buildBlock('faq')]);
      page(project, 'Contact', 'contact', [buildBlock('contact', { level: 1, title: 'Get in touch', email: 'hello@northside.example' })]);
      project.shared.header = createNode('container', { name: 'Site header', props: { tag: 'header' }, style: { base: { gap: '0px', borderBottom: '1px', borderStyle: 'solid', borderColor: T('color.border') } } });
      project.shared.header.children = [navbar({ brand: 'Northside Studio', links: [['Home', 'page:'], ['About', 'page:about'], ['Services', 'page:services']], cta: ['Contact', 'page:contact'] })];
      project.shared.footer = createNode('container', { name: 'Site footer', props: { tag: 'footer' }, style: { base: { gap: '0px' } } });
      project.shared.footer.children = [footer({ brand: 'Northside Studio', blurb: 'Friendly help for local businesses.', links: [['Home', 'page:'], ['About', 'page:about'], ['Services', 'page:services'], ['Contact', 'page:contact']], email: 'hello@northside.example' })];
      return project;
    },
  },
];

export function buildStarter(id) {
  const starter = STARTERS.find((s) => s.id === id) || STARTERS[0];
  return starter.build();
}
