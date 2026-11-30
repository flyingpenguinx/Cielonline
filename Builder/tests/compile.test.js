import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../core/compile.js';
import { createNode, createPage } from '../core/schema.js';
import { STARTERS, buildStarter } from '../core/presets.js';
import { MQ, cssRules, classesIn, declsFor, makeProject, reseed, sampleSite } from './helpers.js';

const textOf = (files, path) => files.find((f) => f.path === path)?.text;

describe('determinism', () => {
  test('the same project compiles to byte-identical files every time, and is never mutated', () => {
    const project = sampleSite();
    const before = JSON.stringify(project);
    const a = compile(project);
    const b = compile(project);
    assert.deepEqual(a.files, b.files);
    assert.equal(JSON.stringify(project), before, 'compile() must not touch its input');
  });

  test('rebuilding the project from scratch with the same id seed gives the same bytes', () => {
    reseed();
    const a = compile(sampleSite());
    reseed();
    const b = compile(sampleSite());
    assert.deepEqual(a.files, b.files);
  });

  test('node ids never leak into the export (only the editor preview gets data-nid)', () => {
    const project = sampleSite();
    const exported = compile(project);
    for (const f of exported.files.filter((x) => x.type === 'text')) assert.doesNotMatch(f.text, /data-nid|n_[0-9a-z]{4}\b/, f.path);
    assert.match(compile(project, { editor: true }).pages[0].html, /data-nid="n_/);
  });

  test('node ids are irrelevant to the output: renaming every id changes nothing', () => {
    const project = sampleSite();
    const expected = compile(project).files;
    let n = 0;
    const rename = (node) => {
      node.id = `renamed_${n++}`;
      node.children.forEach(rename);
    };
    for (const page of project.pages) rename(page.root);
    rename(project.shared.header);
    rename(project.shared.footer);
    assert.deepEqual(compile(project).files, expected);
  });
});

describe('output hygiene', () => {
  test('exported HTML has no style="" attributes: every style lives in styles.css', () => {
    const project = sampleSite();
    project.pages[0].root.children[0].style.base.minHeight = '320px';
    for (const page of compile(project).pages) assert.doesNotMatch(page.html, /\sstyle\s*=/i, page.file);
    for (const { id } of STARTERS) {
      for (const page of compile(buildStarter(id)).pages) assert.doesNotMatch(page.html, /\sstyle\s*=/i, `${id}/${page.file}`);
    }
  });

  test('no <script> unless the author adds a custom-code node (which is exported exactly as written)', () => {
    for (const page of compile(sampleSite()).pages) assert.doesNotMatch(page.html, /<script/i, page.file);
    for (const { id } of STARTERS) {
      for (const page of compile(buildStarter(id)).pages) assert.doesNotMatch(page.html, /<script/i, `${id}/${page.file}`);
    }
    const withEmbed = compile(sampleSite({ embed: true }));
    assert.match(withEmbed.pages[0].html, /<script>window\.widget = 1;<\/script>/);
    assert.doesNotMatch(withEmbed.pages[1].html, /<script/i, 'the other page has no embed');
  });

  test('inline event handlers never reach the output', () => {
    const project = makeProject([
      createNode('section', { name: 'Hero', children: [createNode('heading', { props: { level: 1, html: '<img src=x onerror=alert(1)>Hi' } })] }),
    ]);
    assert.doesNotMatch(compile(project).pages[0].html, /\son\w+\s*=/i);
  });
});

describe('mobile-first cascade', () => {
  const diff = (base, md, lg) => {
    const box = createNode('section', { name: 'Box', style: { base, ...(md && { md }), ...(lg && { lg }) } });
    return compile(makeProject([box])).css;
  };

  test('a larger breakpoint only emits what changed from the previous one', () => {
    const css = diff(
      { paddingTop: '10px', paddingBottom: '10px', bgColor: '#ffffff', align: 'start' },
      { paddingTop: '10px', paddingBottom: '30px', bgColor: '#ffffff', align: 'start' },
    );
    const md = declsFor(css, '.box', MQ.md);
    assert.deepEqual([...md], [['padding-block-end', '30px']]);
    assert.equal(declsFor(css, '.box__inner', MQ.md).size, 0, 'align is unchanged, so the inner wrapper has no md rule');
    assert.equal(declsFor(css, '.box').get('padding-block'), '10px');
  });

  test('the diff is against the previous breakpoint, not the base (md -> lg)', () => {
    const css = diff({ paddingTop: '10px' }, { paddingTop: '20px' }, { paddingTop: '20px', paddingBottom: '5px' });
    assert.equal(declsFor(css, '.box', MQ.md).get('padding-block-start'), '20px');
    const lg = declsFor(css, '.box', MQ.lg);
    assert.equal(lg.has('padding-block-start'), false, 'already 20px since md');
    assert.equal(lg.get('padding-block-end'), '5px');
  });

  test('going back to the base value at a larger breakpoint is emitted (it is a change from md)', () => {
    const css = diff({ paddingTop: '10px' }, { paddingTop: '40px' }, { paddingTop: '10px' });
    assert.equal(declsFor(css, '.box', MQ.lg).get('padding-block-start'), '10px');
  });

  test('breakpoints are em-based, ascending, and nothing is emitted for an empty breakpoint', () => {
    const css = diff({ paddingTop: '1px' }, { paddingTop: '2px' }, { paddingTop: '3px' });
    const queries = [...new Set(cssRules(css).flatMap((r) => r.context.filter((c) => c.startsWith('@media (min-width'))))];
    assert.deepEqual(queries, [MQ.md, MQ.lg]);
    assert.doesNotMatch(css, /max-width|px\)\s*\{/, 'no desktop-first or px media queries');
  });

  test('hiding at one size is a real display change and does not leak to other sizes', () => {
    const css = compile(sampleSite()).css;
    assert.equal(declsFor(css, '.hero__photo').get('display'), 'none');
    assert.notEqual(declsFor(css, '.hero__photo', MQ.lg).get('display'), 'none');
  });

  test('frame -> grid at a larger breakpoint resets everything the frame set', () => {
    const tag = createNode('text', { name: 'Tag', props: { html: 'x' }, style: { base: { x: 10, y: 20, w: 30, h: 10 } } });
    const stage = createNode('container', { name: 'Stage', style: { base: { layout: 'frame', frameW: 1000, frameH: 500 }, lg: { layout: 'grid', columns: 3 } }, children: [tag] });
    const css = compile(makeProject([stage])).css;

    const base = declsFor(css, '.stage');
    assert.equal(base.get('position'), 'relative');
    assert.equal(base.get('container-type'), 'inline-size');
    assert.equal(base.get('aspect-ratio'), '1000 / 500');
    assert.equal(declsFor(css, '.stage__tag').get('position'), 'absolute');

    const lg = declsFor(css, '.stage', MQ.lg);
    assert.equal(lg.get('display'), 'grid');
    assert.equal(lg.get('position'), 'static');
    assert.equal(lg.get('container-type'), 'normal');
    assert.equal(lg.get('aspect-ratio'), 'initial');
    const child = declsFor(css, '.stage__tag', MQ.lg);
    assert.equal(child.get('position'), 'static', 'children stop being absolutely placed');
    assert.equal(child.get('inline-size'), 'initial');
    assert.equal(child.get('block-size'), 'initial');
    assert.equal(declsFor(css, '.stage', MQ.md).size, 0);
  });
});

describe('negative lengths', () => {
  test('shadow offsets and spread may be negative (a light edge up-left, as the neumorphic material needs)', () => {
    const card = createNode('container', {
      name: 'Pane',
      style: { base: { shadow: [{ x: 8, y: 8, blur: 16, spread: 0, color: '#bebebe' }, { x: -8, y: -8, blur: 16, spread: -2, color: '#ffffff' }] } },
    });
    const { css, warnings } = compile(makeProject([card]));
    assert.equal(declsFor(css, '.pane').get('box-shadow'), '8px 8px 16px 0 #bebebe, -8px -8px 16px -2px #ffffff');
    assert.deepEqual(warnings.filter((w) => w.level === 'warn'), []);
  });

  test('letter spacing may be negative, as display type usually needs', () => {
    const title = createNode('heading', { name: 'Big', style: { base: { letterSpacing: '-0.28px' } } });
    assert.equal(declsFor(compile(makeProject([title])).css, '.big').get('letter-spacing'), '-0.28px');
  });

  test('a negative value on a length that cannot be negative is reported instead of vanishing silently', () => {
    const box = createNode('container', { name: 'Box', style: { base: { paddingTop: '-4px' } } });
    const { css, warnings } = compile(makeProject([box]));
    assert.equal(declsFor(css, '.box').has('padding-top'), false);
    assert.ok(warnings.some((w) => w.level === 'warn' && /cannot be negative/.test(w.message)));
  });
});

describe('size limits and fixed-height sections', () => {
  test('typing "auto" in Max width removes the limit with valid CSS (max-width has no auto)', () => {
    const p = createNode('text', { name: 'Line', style: { base: { maxWidth: 'auto', maxHeight: 'none' } } });
    const { css, warnings } = compile(makeProject([p]));
    const d = declsFor(css, '.line');
    assert.equal(d.get('max-inline-size'), 'none');
    assert.equal(d.get('max-block-size'), 'none');
    assert.deepEqual(warnings.filter((w) => w.level === 'warn'), []);
  });

  test('line height keeps four decimals, so 60px on 56px type does not drift to 59.98px', () => {
    const h = createNode('heading', { name: 'Big', style: { base: { fontSize: '56px', lineHeight: 1.0714 } } });
    assert.equal(declsFor(compile(makeProject([h])).css, '.big').get('line-height'), '1.0714');
  });

  test('a section with a set height is a one-cell grid, so its inner wrapper fills it and centring works', () => {
    const band = createNode('section', {
      name: 'Band',
      style: { base: { layout: 'row', align: 'center' }, xl: { height: '52px' } },
      children: [createNode('text', { name: 'Note' })],
    });
    const { css } = compile(makeProject([band]));
    assert.equal(declsFor(css, '.band', MQ.xl).get('display'), 'grid');
    assert.equal(declsFor(css, '.band', MQ.xl).get('block-size'), '52px');
    assert.equal(declsFor(css, '.band').has('display'), false, 'below the breakpoint it stays a plain block');
  });

  test('a section without a height gets no display override', () => {
    const plain = createNode('section', { name: 'Plain', children: [createNode('text', { name: 'Note' })] });
    assert.equal(declsFor(compile(makeProject([plain])).css, '.plain').has('display'), false);
  });
});

describe('scrolling, backdrop and screen-reader-only styles', () => {
  test('a row can scroll sideways and snap, with children that do not shrink', () => {
    const track = createNode('container', {
      name: 'Track',
      style: { base: { layout: 'row', wrap: false, overflowX: 'auto', scrollSnap: 'x mandatory', scrollPadding: '86px', paddingLeft: '86px', hideScrollbar: true } },
      children: [createNode('container', { name: 'Card', style: { base: { width: '300px', shrink: 0, snapAlign: 'center' } } })],
    });
    const { css, warnings } = compile(makeProject([track]));
    const t = declsFor(css, '.track');
    assert.equal(t.get('overflow-x'), 'auto');
    assert.equal(t.get('scroll-snap-type'), 'x mandatory');
    // without scroll-padding the browser snaps the first card to the edge and ignores the padding
    assert.equal(t.get('scroll-padding-inline'), '86px');
    assert.equal(t.get('scrollbar-width'), 'none');
    const c = declsFor(css, '.track__card');
    assert.equal(c.get('scroll-snap-align'), 'center');
    assert.deepEqual(warnings.filter((w) => w.level === 'warn'), []);
  });

  test('a wrapped row can space its lines differently from its items', () => {
    const links = createNode('container', {
      name: 'Links',
      style: { base: { layout: 'row', gap: '16px', rowGap: '5px' } },
      children: [createNode('text', { name: 'A', content: { text: 'A' } })],
    });
    const { css } = compile(makeProject([links]));
    const l = declsFor(css, '.links');
    assert.equal(l.get('gap'), '16px');
    assert.equal(l.get('row-gap'), '5px');
  });

  test('backdrop saturation and blur share one backdrop-filter, saturation first', () => {
    const bar = createNode('container', { name: 'Bar', style: { base: { backdropBlur: 20, backdropSaturate: 180 } } });
    const d = declsFor(compile(makeProject([bar])).css, '.bar');
    assert.equal(d.get('backdrop-filter'), 'saturate(1.8) blur(20px)');
    assert.equal(d.get('-webkit-backdrop-filter'), 'saturate(1.8) blur(20px)');
  });

  test('an icon can be drawn with a thinner or heavier line than the default', () => {
    const chevron = createNode('icon', { name: 'Chevron', props: { name: 'chevron-down' }, style: { base: { fontSize: '18px', iconStroke: 1.25 } } });
    const plain = createNode('icon', { name: 'Plain', props: { name: 'chevron-down' } });
    const { css } = compile(makeProject([chevron, plain]));
    assert.equal(declsFor(css, '.chevron').get('stroke-width'), '1.25');
    assert.equal(declsFor(css, '.plain').has('stroke-width'), false);
  });

  test('a sideways scroller gets a tab stop only when nothing inside it can be focused', () => {
    const scroller = (kids) => createNode('container', { name: 'Track', style: { base: { layout: 'row', overflowX: 'auto' } }, children: kids });
    const text = () => createNode('text', { name: 'Caption', content: { text: 'Hello' } });
    const link = () => createNode('button', { name: 'Go', props: { html: 'Go', href: '/x' } });
    const html = (kids) => compile(makeProject([scroller(kids)])).pages[0].html;
    assert.match(html([text()]), /<div class="track" tabindex="0">/);
    assert.doesNotMatch(html([text(), link()]), /tabindex/);
    const plain = createNode('container', { name: 'Box', style: { base: { overflow: 'hidden' } }, children: [text()] });
    assert.doesNotMatch(compile(makeProject([plain])).pages[0].html, /tabindex/);
  });

  test('"only for screen readers" uses the clipping pattern, not display:none', () => {
    const h = createNode('heading', { name: 'Logo name', style: { base: { visuallyHidden: true } } });
    const d = declsFor(compile(makeProject([h])).css, '.logo-name');
    assert.equal(d.get('position'), 'absolute');
    assert.equal(d.get('clip-path'), 'inset(50%)');
    assert.equal(d.get('inline-size'), '1px');
    assert.equal(d.get('margin'), '-1px');
    assert.equal(d.has('display'), false);
  });
});

describe('interaction states', () => {
  const css = () => {
    const card = createNode('container', {
      name: 'Card',
      style: { base: { bgColor: '#ffffff' } },
      states: { hover: { bgColor: '#eeeeee' }, focus: { shadow: '{shadow.md}' }, active: { opacity: 0.8 } },
    });
    return compile(makeProject([card])).css;
  };

  test('hover rules exist only inside @media (hover: hover), so touch screens never get stuck hover', () => {
    const rules = cssRules(css()).filter((r) => r.selectors.some((s) => s.includes(':hover')));
    assert.ok(rules.length > 0);
    for (const rule of rules) assert.deepEqual(rule.context, ['@layer site', MQ.hover]);
    assert.equal(declsFor(css(), '.card', MQ.hover).size, 0, 'resting rule is not touched');
    assert.equal(cssRules(css()).find((r) => r.selectors.includes('.card:hover')).decls.get('background-color'), '#eeeeee');
  });

  test('the focus state is :focus-visible (keyboard only), never bare :focus', () => {
    const selectors = cssRules(css()).flatMap((r) => r.selectors).filter((s) => s.startsWith('.card'));
    assert.ok(selectors.includes('.card:focus-visible'));
    assert.ok(!selectors.some((s) => /:focus(?!-visible)/.test(s)), selectors.join(' '));
    assert.equal(cssRules(css()).find((r) => r.selectors.includes('.card:focus-visible')).decls.get('box-shadow'), 'var(--shadow-md)');
  });

  test('buttons animate their hover/active changes', () => {
    const button = createNode('button', { name: 'Go', props: { html: 'Go', href: '#x' } });
    const out = compile(makeProject([button])).css;
    assert.match(declsFor(out, '.go').get('transition') ?? '', /translate/);
    assert.ok(cssRules(out).some((r) => r.selectors.includes('.go:hover') && r.context.includes(MQ.hover)));
  });

  test('a translucent background with backdrop-filter also gets an @supports fallback that is near-opaque', () => {
    const glass = createNode('container', { name: 'Glass', style: { base: { bgColor: 'rgba(255, 255, 255, 0.4)', backdropBlur: 12 } } });
    const out = compile(makeProject([glass])).css;
    const base = declsFor(out, '.glass');
    assert.equal(base.get('backdrop-filter'), 'blur(12px)');
    assert.equal(base.get('-webkit-backdrop-filter'), 'blur(12px)');
    assert.equal(base.get('background-color'), 'rgb(255 255 255 / 0.4)');

    const query = '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))';
    const fallback = declsFor(out, '.glass', query);
    const alpha = Number(/\/ ([\d.]+)\)$/.exec(fallback.get('background-color') ?? '')?.[1]);
    assert.ok(alpha >= 0.9, `fallback background must be near opaque, got ${fallback.get('background-color')}`);
    assert.ok(out.indexOf(query) > out.indexOf('backdrop-filter: blur(12px)'), 'fallback comes after the rule it overrides');
  });

  test('an opaque background with backdrop-filter needs no fallback', () => {
    const glass = createNode('container', { name: 'Glass', style: { base: { bgColor: '#ffffff', backdropBlur: 12 } } });
    assert.doesNotMatch(compile(makeProject([glass])).css, /@supports not/);
  });
});

describe('class names', () => {
  const heroPage = (padding, extra = []) =>
    createNode('section', {
      name: 'Hero',
      style: { base: { paddingTop: padding } },
      children: [createNode('heading', { name: 'Title', props: { level: 1, html: 'T' } }), ...extra],
    });

  const project = () =>
    makeProject(
      [
        heroPage('10px', [
          createNode('text', { name: 'Card', props: { html: 'a' } }),
          createNode('text', { name: 'Card', props: { html: 'b' }, style: { base: { color: '#111111' } } }),
          createNode('button', { name: 'btn', props: { html: 'B', href: '#x' } }),
          createNode('text', { name: 'Ünïcode & <b>weird</b> 99', props: { html: 'c' } }),
          createNode('text', { name: '9 lives', props: { html: 'd' } }),
          createNode('text', { name: 'icon', props: { html: 'e' } }),
          createNode('text', { name: '', props: { html: 'f' } }),
        ]),
      ],
      (p) => {
        const about = createPage('About', 'about');
        about.root.children = [heroPage('20px')];
        const other = createPage('Hero', 'hero');
        other.root.children = [heroPage('30px')];
        p.pages.push(about, other);
      },
    );

  test('BEM-ish: block, block__inner, block__element, and every name is a valid CSS identifier', () => {
    const home = compile(project()).pages[0].html;
    const classes = classesIn(home);
    for (const c of ['hero', 'hero__inner', 'hero__title', 'page-home']) assert.ok(classes.includes(c), c);
    for (const c of classes) assert.match(c, /^[a-z][a-z0-9_-]*$/, `valid identifier: ${c}`);
    assert.ok(classes.includes('hero__card') && classes.includes('hero__card-2'), 'siblings with the same name are de-duplicated');
  });

  test('names that clash with built-in classes get their own namespace', () => {
    const html = compile(project()).pages[0].html;
    assert.match(html, /class="btn hero__btn"/, 'the author button named "btn" stays a child of the block');
    assert.ok(!classesIn(html).includes('icon') || /<svg class="icon /.test(html));
    assert.ok(classesIn(html).includes('hero__icon'));
  });

  test('the same section name on different pages yields different classes with their own rules', () => {
    const { pages, css } = compile(project());
    const hero = (page) => /<section class="([^"]+)"/.exec(page.html)[1];
    const names = pages.map(hero);
    assert.equal(new Set(names).size, 3, names.join(', '));
    const padding = names.map((n) => declsFor(css, `.${n}`).get('padding-block'));
    assert.deepEqual(
      padding.map((p) => p.split(' ')[0]),
      ['10px', '20px', '30px'],
    );
  });

  test('identical repeated elements with the same name share one class written once; a restyled copy splits off', () => {
    const link = (label, extra = {}) => createNode('button', { name: 'Nav link', props: { html: label, href: '#' }, style: { base: { fontSize: '12px', ...extra } } });
    const nav = (kids) => createNode('section', { name: 'Bar', children: [createNode('container', { name: 'Links', children: kids })] });
    const same = compile(makeProject([nav([link('A'), link('B'), link('C')])]));
    const classes = [...same.pages[0].html.matchAll(/<a class="btn ([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(classes, ['bar__nav-link', 'bar__nav-link', 'bar__nav-link']);
    assert.equal(cssRules(same.css).filter((r) => r.selectors.includes('.bar__nav-link') && r.context.join() === '@layer site').length, 1);

    const split = compile(makeProject([nav([link('A'), link('B', { fontWeight: 600 }), link('C')])]));
    const after = [...split.pages[0].html.matchAll(/<a class="btn ([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(after, ['bar__nav-link', 'bar__nav-link-2', 'bar__nav-link']);
  });

  test('elements with the same name and styling share a class even when their contents differ', () => {
    const group = (kids) => createNode('container', { name: 'Group', style: { base: { gap: '10px' } }, children: kids });
    const item = (name) => createNode('text', { name, props: { html: 'x' } });
    const html = compile(makeProject([createNode('section', { name: 'Bar', children: [group([item('Head'), item('Link')]), group([item('Head')]), group([item('Head'), item('Link'), item('Link')])] })])).pages[0].html;
    const groups = [...html.matchAll(/class="(bar__group[^" ]*)"/g)].map((m) => m[1]);
    assert.deepEqual(groups, ['bar__group', 'bar__group', 'bar__group']);
    assert.equal(classesIn(html).filter((c) => c === 'bar__head').length, 3, 'children share too');
  });

  test('differently named elements never share a class, even when styled the same', () => {
    const t = (name) => createNode('text', { name, props: { html: 'x' } });
    const html = compile(makeProject([createNode('section', { name: 'Bar', children: [t('Lead'), t('Fine print')] })])).pages[0].html;
    assert.ok(classesIn(html).includes('bar__lead') && classesIn(html).includes('bar__fine-print'));
  });

  test('every class used in a page has a rule or is a documented built-in; no selector is defined twice', () => {
    const { pages, css } = compile(project());
    const builtin = new Set(['skip-link', 'btn', 'btn--primary', 'icon', 'sr-only', 'field', 'field--check']);
    const defined = new Set(cssRules(css).flatMap((r) => r.selectors));
    for (const page of pages) {
      for (const c of new Set(classesIn(page.html))) assert.ok(builtin.has(c) || [...defined].some((s) => s.includes(`.${c}`)), `${page.file}: .${c} has no rule`);
    }
    const bases = cssRules(css).filter((r) => r.context.join() === '@layer site' && r.selectors.length === 1);
    const seen = new Set();
    for (const rule of bases) {
      if (rule.selectors[0].includes(':')) continue;
      assert.ok(!seen.has(rule.selectors[0]), `duplicate base rule ${rule.selectors[0]}`);
      seen.add(rule.selectors[0]);
    }
  });
});

describe('shared header and footer', () => {
  test('are rendered on every page by reference and style rules are emitted once', () => {
    const { pages, css } = compile(sampleSite());
    for (const page of pages) {
      assert.match(page.html, /<header class="site-header">/);
      assert.match(page.html, /<footer class="site-footer">/);
    }
    assert.equal(cssRules(css).filter((r) => r.selectors.includes('.site-header')).length, 1);
    const strip = (html) => /<header[\s\S]*?<\/header>/.exec(html)[0].replace(/ aria-current="page"/g, '');
    assert.equal(strip(pages[0].html), strip(pages[1].html), 'same markup on both pages apart from aria-current');
  });

  test('aria-current="page" marks exactly the link to the current page', () => {
    const { pages } = compile(sampleSite());
    const nav = (html) => /<header[\s\S]*?<\/header>/.exec(html)[0];
    assert.match(nav(pages[0].html), /<a href="index\.html" aria-current="page">Home<\/a> <a href="about\.html">About<\/a>/);
    assert.match(nav(pages[1].html), /<a href="index\.html">Home<\/a> <a href="about\.html" aria-current="page">About<\/a>/);
    for (const page of pages) assert.equal(page.html.match(/aria-current/g).length, 1, page.file);
  });

  test('aria-current also works on a long button link that the formatter wraps over several lines', () => {
    const project = sampleSite();
    project.shared.header.children.push(
      createNode('button', { name: 'About link', props: { html: 'About', href: 'page:about' }, attrs: { 'aria-label': 'Learn more about our company and the people', title: 'Learn more about our company and the people' } }),
    );
    const about = compile(project).pages[1].html;
    assert.match(/<header[\s\S]*?<\/header>/.exec(about)[0], /class="btn[^>]*href="about\.html"[^>]*aria-current="page"/);
  });

  test('a page can opt out of the shared header and footer', () => {
    const project = sampleSite();
    project.pages[1].useHeader = false;
    project.pages[1].useFooter = false;
    const { pages } = compile(project);
    assert.doesNotMatch(pages[1].html, /<header|<footer/);
    assert.match(pages[0].html, /<header class="site-header">/);
  });

  test('the starter header and footer links sit in labelled <nav> landmarks that wrap a list', () => {
    for (const id of ['landing', 'portfolio', 'business']) {
      const html = compile(buildStarter(id)).pages[0].html;
      assert.match(/<header[\s\S]*?<\/header>/.exec(html)[0], /<nav [^>]*aria-label="Main"[^>]*>\s*<ul\b/, `${id} header`);
      assert.match(/<footer[\s\S]*?<\/footer>/.exec(html)[0], /<nav [^>]*aria-label="Footer"[^>]*>\s*<ul\b/, `${id} footer`);
    }
  });
});

describe('sitemap.xml and robots.txt', () => {
  const names = (p) => compile(p).files.map((f) => f.path);

  test('are only written when site.baseUrl is an absolute http(s) URL', () => {
    for (const baseUrl of ['', 'example.com', 'ftp://example.com', '/relative', 'javascript:alert(1)']) {
      const project = sampleSite();
      project.site.baseUrl = baseUrl;
      const files = names(project);
      assert.ok(!files.includes('sitemap.xml') && !files.includes('robots.txt'), `baseUrl ${JSON.stringify(baseUrl)}`);
      assert.doesNotMatch(compile(project).pages[0].html, /rel="canonical"|og:url/);
    }
  });

  test('with a base URL: absolute sitemap entries, robots.txt pointing at it, canonical links', () => {
    const project = sampleSite();
    project.site.baseUrl = 'https://example.com//';
    project.pages[1].noindex = true;
    const out = compile(project);
    const sitemap = textOf(out.files, 'sitemap.xml');
    assert.match(sitemap, /^<\?xml version="1\.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www\.sitemaps\.org\/schemas\/sitemap\/0\.9">/);
    assert.match(sitemap, /<loc>https:\/\/example\.com\/<\/loc>/);
    assert.doesNotMatch(sitemap, /about\.html/, 'noindex pages are not listed');
    assert.equal(textOf(out.files, 'robots.txt'), 'User-agent: *\nAllow: /\n\nSitemap: https://example.com/sitemap.xml\n');
    assert.match(out.pages[0].html, /<link rel="canonical" href="https:\/\/example\.com\/">/);
    assert.match(out.pages[1].html, /<link rel="canonical" href="https:\/\/example\.com\/about\.html">/);
    assert.match(out.pages[1].html, /<meta name="robots" content="noindex">/);
  });

  test('special characters in the URL are escaped so the XML stays well-formed', () => {
    const project = sampleSite();
    project.site.baseUrl = 'https://example.com/a&b';
    const sitemap = textOf(compile(project).files, 'sitemap.xml');
    assert.match(sitemap, /<loc>https:\/\/example\.com\/a&amp;b\/about\.html<\/loc>/);
  });
});

describe('editor canvas matches the export', () => {
  const normalise = (html) =>
    html
      .replace(/ data-nid="[^"]*"/g, '')
      .replace(/ data-root="[^"]*"/g, '')
      .replace(/\s+/g, ' ')
      .replace(/ \/?>/g, (m) => m.trim())
      .replace(/> </g, '><')
      .trim();

  for (const { id } of STARTERS) {
    test(`${id}: same CSS, and same HTML once editor hooks are removed`, () => {
      const project = buildStarter(id);
      const editor = compile(project, { editor: true });
      const exported = compile(project, { editor: false });
      assert.equal(editor.css, exported.css);
      assert.equal(editor.pages.length, exported.pages.length);
      exported.pages.forEach((page, i) => assert.equal(normalise(editor.pages[i].bodyHtml), normalise(page.bodyHtml)));
    });
  }
});
