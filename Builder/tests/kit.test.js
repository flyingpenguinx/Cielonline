import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { buildKit, makePalette, makePart, mergeById, normalizePalette, normalizePart, parseKit, placePart, assetIdsIn, tokensUsedBy } from '../core/kit.js';
import { benchPath, benchProject, isInside } from '../core/bench.js';
import { compile } from '../core/compile.js';
import { buildBlock } from '../core/presets.js';
import { cloneNode, createNode, findNode, newProject, walk } from '../core/schema.js';
import { generatePalette } from '../core/palettes.js';
import { applyPalette } from '../core/tokens.js';

const PIXEL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==';

function projectWithImage() {
  const project = newProject('Source');
  project.assets = { a_logo: { name: 'logo.png', mime: 'image/png', data: PIXEL, size: 70, width: 1, height: 1 } };
  const card = createNode('container', {
    name: 'Feature box',
    children: [
      createNode('image', { props: { asset: 'a_logo', alt: 'Logo' } }),
      createNode('heading', { name: 'Feature title', props: { html: 'Fast' }, style: { base: { color: '{color.primary}' } } }),
    ],
    style: { base: { bgImage: 'a_logo', bgColor: '{color.surface}' } },
  });
  project.pages[0].root.children = [card];
  return { project, card };
}

describe('parts', () => {
  test('a saved part carries the images it uses and nothing else', () => {
    const { project, card } = projectWithImage();
    project.assets.a_unused = { name: 'x.png', mime: 'image/png', data: PIXEL, size: 1 };
    const part = makePart({ nodes: [card], project, name: 'Feature box' });
    assert.deepEqual(Object.keys(part.assets), ['a_logo']);
    assert.deepEqual(assetIdsIn(part.node, project.assets), ['a_logo']);
    assert.ok(part.uses.includes('color.primary') && part.uses.includes('color.surface'), 'colour and spacing stay as token references');
  });

  test('several nodes are grouped so a part is always a single node', () => {
    const { project } = projectWithImage();
    const a = createNode('heading', { props: { html: 'A' } });
    const b = createNode('text', { props: { html: 'B' } });
    const part = makePart({ nodes: [a, b], project, name: 'Pair' });
    assert.equal(part.node.type, 'container');
    assert.equal(part.node.children.length, 2);
    assert.equal(makePart({ nodes: [], project }), null);
  });

  test('placing a part gives every node a fresh id and brings its images along under new ids', () => {
    const { project, card } = projectWithImage();
    const part = makePart({ nodes: [card], project });
    const target = newProject('Target');
    const placed = placePart(part, target);
    const before = new Set();
    walk(part.node, (n) => before.add(n.id));
    walk(placed.node, (n) => assert.ok(!before.has(n.id), 'ids are fresh'));
    assert.equal(placed.assets.length, 1);
    const [newId] = placed.assets[0];
    assert.notEqual(newId, 'a_logo');
    assert.equal(placed.node.children[0].props.asset, newId);
    assert.equal(placed.node.style.base.bgImage, newId);
    assert.equal(part.node.children[0].props.asset, 'a_logo', 'the saved part itself is not changed');
  });

  test('an identical image already in the project is reused, not duplicated', () => {
    const { project, card } = projectWithImage();
    const part = makePart({ nodes: [card], project });
    const target = newProject('Target');
    target.assets = { a_have: { name: 'same.png', mime: 'image/png', data: PIXEL, size: 70 } };
    const placed = placePart(part, target);
    assert.equal(placed.assets.length, 0);
    assert.equal(placed.node.children[0].props.asset, 'a_have');
  });

  test('a placed part keeps colour references, so the same part looks different on a differently coloured site', () => {
    const { project, card } = projectWithImage();
    const part = makePart({ nodes: [card], project });
    const dark = generatePalette({ seed: '#e11d48', mode: 'dark' });
    const build = (palette) => {
      const target = newProject('Target');
      if (palette) target.tokens = applyPalette(target.tokens, palette);
      const placed = placePart(part, target);
      target.assets = Object.fromEntries(placed.assets);
      target.pages[0].root.children = [placed.node];
      return compile(target);
    };
    const light = build(null);
    const rose = build(dark);
    assert.match(light.pages[0].html, /Fast/);
    assert.match(light.css, /var\(--color-primary\)/, 'the part still refers to the token');
    assert.match(light.css, /--color-primary: #4f46e5;/);
    assert.ok(rose.css.includes(`--color-primary: ${dark.primary};`));
    assert.notEqual(light.css, rose.css);
  });

  test('tokensUsedBy finds each token path once', () => {
    const node = createNode('heading', { style: { base: { color: '{color.primary}' } }, props: { html: 'x' } });
    node.states = { hover: { color: '{color.primary}', bgColor: '{color.accent}' } };
    assert.deepEqual(tokensUsedBy(node).filter((p) => p.startsWith('color.')), ['color.accent', 'color.primary']);
  });
});

describe('kit files', () => {
  test('a kit round-trips through JSON', () => {
    const { project, card } = projectWithImage();
    const part = makePart({ nodes: [card], project, name: 'Feature box', category: 'Features' });
    const palette = makePalette(generatePalette({ seed: '#0f766e', mode: 'light' }), 'Teal paper', 'generated');
    const parsed = parseKit(JSON.stringify(buildKit({ parts: [part], palettes: [palette], name: 'Kit' })));
    assert.equal(parsed.error, undefined);
    assert.equal(parsed.parts.length, 1);
    assert.equal(parsed.parts[0].name, 'Feature box');
    assert.equal(parsed.parts[0].category, 'Features');
    assert.deepEqual(Object.keys(parsed.parts[0].assets), ['a_logo']);
    assert.equal(parsed.palettes[0].primary, palette.primary);
    assert.equal(parsed.skipped, 0);
  });

  test('files that are not kits, are broken, or are from a newer version are refused with a plain message', () => {
    assert.match(parseKit('not json').error, /not valid JSON/);
    assert.match(parseKit('{"kind":"other"}').error, /not a Cielonline kit/);
    assert.match(parseKit('{"kind":"cielonline-kit","version":99}').error, /newer version/);
  });

  test('untrusted content is cleaned: unknown node types and non-image assets are dropped', () => {
    const { project, card } = projectWithImage();
    const part = makePart({ nodes: [card], project });
    const raw = JSON.parse(JSON.stringify(part));
    raw.assets.a_logo.data = 'javascript:alert(1)';
    raw.node.children.push({ id: 'zz', type: 'not-a-real-type', children: [] });
    const clean = normalizePart(raw);
    assert.deepEqual(clean.assets, {});
    assert.ok(clean.node.children.every((c) => c.type !== 'not-a-real-type'));
    const svg = JSON.parse(JSON.stringify(part));
    svg.assets.a_logo.data = 'data:text/html;base64,PHNjcmlwdD4=';
    assert.deepEqual(normalizePart(svg).assets, {});
    assert.equal(normalizePart({ name: 'no node' }), null);
    assert.equal(normalizePart({ node: { type: 'bogus', children: [] } }), null);
  });

  test('bad items are skipped and counted, good ones still load', () => {
    const { project, card } = projectWithImage();
    const good = makePart({ nodes: [card], project });
    const kit = buildKit({ parts: [good, { name: 'broken' }], palettes: [{ name: 'bad', primary: 'nope' }] });
    const parsed = parseKit(JSON.stringify(kit));
    assert.equal(parsed.parts.length, 1);
    assert.equal(parsed.palettes.length, 0);
    assert.equal(parsed.skipped, 2);
  });

  test('palettes keep five valid colours and nothing else', () => {
    const ok = normalizePalette({ name: '  Mine  ', primary: '#123456', secondary: 'rgb(1,2,3)', accent: '#abc', bg: '#ffffff', text: '#000' });
    assert.equal(ok.name, 'Mine');
    assert.match(ok.primary, /^#[0-9a-f]{6}$/);
    assert.match(ok.secondary, /^#[0-9a-f]{6}$/);
    assert.equal(normalizePalette({ name: 'x', primary: '#123456' }), null);
  });

  test('merging replaces an item with the same id and keeps newest first', () => {
    const merged = mergeById([{ id: 'a', saved: 1, name: 'old' }, { id: 'b', saved: 5 }], [{ id: 'a', saved: 9, name: 'new' }, { id: 'c', saved: 3 }]);
    assert.deepEqual(merged.map((x) => x.id), ['a', 'b', 'c']);
    assert.equal(merged[0].name, 'new');
  });
});

describe('workbench project', () => {
  const sample = () => {
    const project = newProject('Bench');
    project.shared.header = createNode('section', { name: 'Header', children: [createNode('heading', { props: { html: 'Brand' } })] });
    project.shared.footer = createNode('section', { name: 'Footer', children: [createNode('text', { props: { html: 'Fine print' } })] });
    const hero = buildBlock('hero', { title: 'Alone on the bench' });
    const features = buildBlock('features');
    project.pages[0].root.children = [hero, features];
    project.pages.push({ ...structuredClone(project.pages[0]), id: 'p2', name: 'About', slug: 'about', root: cloneNode(project.pages[0].root) });
    return { project, hero, features };
  };

  test('shows only the chosen piece, without the page around it', () => {
    const { project, hero, features } = sample();
    const derived = benchProject(project, hero.id, project.pages[0].id);
    const out = compile(derived, { editor: true });
    assert.match(out.pages[0].bodyHtml, /Alone on the bench/);
    assert.doesNotMatch(out.pages[0].bodyHtml, /Brand/);
    assert.doesNotMatch(out.pages[0].bodyHtml, /Fine print/);
    assert.ok(!out.pages[0].bodyHtml.includes(`data-nid="${features.id}"`));
    assert.ok(out.pages[0].bodyHtml.includes(`data-nid="${hero.id}"`), 'the real node id is kept so edits reach the real node');
  });

  test('does not change the project it was made from, and keeps the other pages so links stay valid', () => {
    const { project, hero } = sample();
    const snapshot = JSON.stringify(project);
    const derived = benchProject(project, hero.id, project.pages[0].id);
    assert.equal(JSON.stringify(project), snapshot);
    assert.equal(derived.pages.length, 2);
    assert.equal(derived.pages[1].root.children.length, 2);
  });

  test('a piece compiles to the same markup alone as it does inside the page', () => {
    const { project, hero } = sample();
    const strip = (html) => html.replace(/\s+/g, ' ');
    const whole = compile(project, { editor: true }).pages[0].bodyHtml;
    const alone = compile(benchProject(project, hero.id, project.pages[0].id), { editor: true }).pages[0].bodyHtml;
    const piece = /(<section[^>]*data-nid="[^"]*"[\s\S]*?<\/section>)/.exec(strip(alone))[1];
    assert.ok(strip(whole).includes(piece));
  });

  test('works for the shared header and footer, shown on the current page', () => {
    const { project } = sample();
    const derived = benchProject(project, project.shared.header.id, project.pages[1].id);
    assert.match(compile(derived, { editor: true }).pages[1].bodyHtml, /Brand/);
    assert.equal(derived.pages[0].root.children.length, 2, 'only the page being edited is isolated');
  });

  test('refuses to isolate the page itself or something that does not exist', () => {
    const { project } = sample();
    assert.equal(benchProject(project, project.pages[0].root.id, project.pages[0].id), null);
    assert.equal(benchProject(project, 'nope', project.pages[0].id), null);
    assert.equal(benchProject(project, null, project.pages[0].id), null);
  });

  test('benchPath lists the ancestors for the breadcrumb, and isInside tells what belongs to the piece', () => {
    const { project, hero } = sample();
    const deepest = (() => {
      let n = hero;
      while (n.children.length) n = n.children[0];
      return n;
    })();
    const trail = benchPath(project, deepest.id).map((n) => n.id);
    assert.equal(trail[0], project.pages[0].root.id);
    assert.ok(trail.includes(hero.id));
    assert.equal(trail.at(-1), deepest.id);
    assert.ok(isInside(project, hero.id, deepest.id));
    assert.ok(!isInside(project, hero.id, project.shared.header.id));
    assert.ok(findNode(project, hero.id));
  });
});
