import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { BLOCKS, MATERIALS, MATERIAL_KEYS, STARTERS, buildBlock, buildStarter, materialPatch } from '../core/presets.js';
import { NODE_PRESETS, NODE_TYPES, STYLE_KEYS, createNode, normalizeProject, walk } from '../core/schema.js';
import { compile } from '../core/compile.js';
import { cssRules, declsFor, lintProject, makeProject } from './helpers.js';

const levels = (warnings) => warnings.filter((w) => w.level !== 'info');

describe('starters', () => {
  test('there is the expected set, with unique ids', () => {
    assert.deepEqual(STARTERS.map((s) => s.id), ['blank', 'landing', 'portfolio', 'business']);
  });

  for (const { id } of STARTERS) {
    test(`${id}: compiles with no warnings (info only) and lints with zero errors and zero warnings`, () => {
      const project = buildStarter(id);
      const { warnings, pages } = compile(project);
      assert.deepEqual(levels(warnings), [], 'compile warnings');
      assert.ok(pages.length >= 1);
      const issues = lintProject(project).filter((i) => i.level !== 'info');
      assert.deepEqual(issues.map((i) => `${i.level} ${i.id}: ${i.message}`), []);
    });

    test(`${id}: every page has a unique file name, a title, and every node id is unique`, () => {
      const project = buildStarter(id);
      const { pages } = compile(project);
      assert.equal(new Set(pages.map((p) => p.file)).size, pages.length);
      for (const page of pages) assert.match(page.html, /<title>[^<]+<\/title>/);
      const seen = new Set();
      for (const root of [...project.pages.map((p) => p.root), project.shared.header, project.shared.footer].filter(Boolean)) {
        walk(root, (node) => {
          assert.ok(!seen.has(node.id), `duplicate node id ${node.id}`);
          seen.add(node.id);
          assert.ok(NODE_TYPES[node.type], `known node type ${node.type}`);
        });
      }
    });
  }

  test('buildStarter returns a fresh project each time (no shared mutable state)', () => {
    const a = buildStarter('landing');
    const b = buildStarter('landing');
    a.pages[0].root.children.length = 0;
    assert.ok(b.pages[0].root.children.length > 0);
    assert.notEqual(a.id, b.id);
  });

  test('the multi-page starters link their pages to each other and mark the current page', () => {
    for (const id of ['portfolio', 'business']) {
      const { pages } = compile(buildStarter(id));
      assert.ok(pages.length >= 2, id);
      for (const page of pages) assert.match(page.html, /aria-current="page"/, `${id}/${page.file}`);
    }
  });
});

describe('blocks', () => {
  const imageWithoutSource = (node) => {
    let found = false;
    walk(node, (n) => {
      if (n.type === 'image' && !n.props.asset && !n.props.src) found = true;
    });
    return found;
  };

  for (const block of BLOCKS) {
    test(`${block.id}: inserted alone into an empty page it compiles into the page`, () => {
      const node = buildBlock(block.id);
      assert.ok(node && NODE_TYPES[node.type], 'builds a node');
      const project = makeProject([node]);
      const { warnings, pages, css } = compile(project);
      assert.equal(pages.length, 1);
      assert.match(pages[0].html, /<main[^>]*>[\s\S]*<(section|div|header|footer|nav|article|aside)\b/);
      assert.doesNotMatch(css, /undefined|NaN|\[object/);

      // Only an unfilled image placeholder may be reported, and only when the block really has one.
      const bad = levels(warnings).filter((w) => !(imageWithoutSource(node) && /has no source/i.test(w.message)));
      assert.deepEqual(bad, []);
      const errors = lintProject(project).filter((i) => i.level === 'error' && i.id !== 'image-no-src');
      assert.deepEqual(errors.map((i) => `${i.id}: ${i.message}`), []);
    });
  }

  test('every block build gives new node ids, so inserting one twice never clashes', () => {
    for (const block of BLOCKS) {
      const ids = (node) => {
        const out = [];
        walk(node, (n) => out.push(n.id));
        return out;
      };
      const a = ids(buildBlock(block.id));
      const b = ids(buildBlock(block.id));
      assert.equal(new Set(a).size, a.length, `${block.id}: unique within`);
      assert.ok(a.every((id) => !b.includes(id)), `${block.id}: unique across builds`);
    }
  });

  test('inserting the same block twice into one page shares one class and one rule; editing one gives it its own', () => {
    const { pages, css } = compile(makeProject([buildBlock('hero'), buildBlock('hero')]));
    const sections = [...pages[0].html.matchAll(/<section class="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(sections.length, 2);
    assert.equal(sections[0], sections[1]);
    assert.equal(cssRules(css).filter((r) => r.selectors.includes(`.${sections[0]}`) && r.context.join() === '@layer site').length, 1, 'written to the stylesheet once');

    const edited = [buildBlock('hero'), buildBlock('hero')];
    edited[1].style.base = { ...edited[1].style.base, bgColor: '#123456' };
    const split = compile(makeProject(edited));
    const names = [...split.pages[0].html.matchAll(/<section class="([^"]+)"/g)].map((m) => m[1]);
    assert.notEqual(names[0], names[1]);
    for (const name of names) assert.ok(cssRules(split.css).some((r) => r.selectors.includes(`.${name}`)), `.${name} has a rule`);
  });

  test('unknown ids give null instead of throwing', () => {
    assert.equal(buildBlock('does-not-exist'), null);
  });
});

describe('node presets', () => {
  test('the text link is a button node that starts as a plain link: no fill, padding, height or lift', () => {
    const node = createNode(NODE_PRESETS.link.type, NODE_PRESETS.link.init);
    assert.equal(node.type, 'button');
    for (const key of ['bgColor', 'paddingTop', 'paddingLeft', 'minHeight', 'radiusTL', 'fontWeight', 'fontSize', 'transitionDuration']) {
      assert.equal(key in node.style.base, false, `${key} is not set`);
    }
    assert.equal(node.style.base.color, '{color.link}');
    assert.deepEqual(node.states.hover, { textDecoration: 'underline' });
    assert.equal(node.states.active, undefined);

    const { pages, css, warnings } = compile(makeProject([node]));
    assert.deepEqual(warnings.filter((w) => w.level !== 'info'), []);
    const cls = /<a class="([^"]+)"[^>]*href="#"/.exec(pages[0].html)?.[1];
    assert.ok(cls, 'renders as a link');
    const decls = declsFor(css, `.${cls.split(' ').pop()}`);
    assert.equal(decls.has('padding'), false);
    assert.equal(decls.has('background'), false);
  });

  test('a plain button keeps its defaults, so nulls only remove what a preset asks to remove', () => {
    const node = createNode('button');
    assert.equal(node.style.base.bgColor, '{color.primary}');
    assert.deepEqual(node.states.hover, { translateY: '-2px', shadow: '{shadow.md}' });
    assert.equal(createNode('button', { style: { base: { bgColor: null } } }).style.base.bgColor, undefined);
  });
});

describe('materials', () => {
  test('materialPatch returns every MATERIAL_KEY, with null for the ones the material leaves unset', () => {
    for (const material of MATERIALS) {
      const patch = materialPatch(material.id);
      assert.deepEqual(Object.keys(patch), MATERIAL_KEYS, material.id);
      assert.ok(Object.values(patch).some((v) => v !== null) || material.id === 'flat', `${material.id} sets something`);
      for (const key of MATERIAL_KEYS) assert.ok(STYLE_KEYS.has(key), `${key} is a real style property`);
    }
    assert.equal(materialPatch('glass').gradient, null);
    assert.equal(materialPatch('glass').backdropBlur, 14);
    assert.notEqual(materialPatch('glass').bgColor, null);
  });

  test('"flat" and unknown ids clear everything (so switching material removes the old one)', () => {
    for (const id of ['flat', 'nope', '']) {
      assert.deepEqual(materialPatch(id), Object.fromEntries(MATERIAL_KEYS.map((k) => [k, null])), id);
    }
  });

  test('a tint colour is used by the material', () => {
    assert.match(materialPatch('glass', '#ff0000').bgColor, /^rgb\(255 0 0 \/ 0\.14\)$/);
    assert.notEqual(materialPatch('glass', '#ff0000').borderColor, materialPatch('glass').borderColor);
  });

  test('every material applied to a node compiles cleanly (nulls are the editor\'s "unset")', () => {
    for (const material of MATERIALS) {
      const base = Object.fromEntries(Object.entries(materialPatch(material.id)).filter(([, v]) => v !== null));
      const panel = createNode('container', { name: 'Panel', style: { base } });
      const { warnings, css } = compile(makeProject([panel]));
      assert.deepEqual(levels(warnings), [], material.id);
      assert.doesNotMatch(css, /undefined|NaN|\[object|null/, material.id);
    }
  });

  test('translucent materials with backdrop blur get the opaque @supports fallback automatically', () => {
    const base = Object.fromEntries(Object.entries(materialPatch('glass')).filter(([, v]) => v !== null));
    const css = compile(makeProject([createNode('container', { name: 'Panel', style: { base } })])).css;
    const fallback = cssRules(css).find((r) => r.selectors.includes('.panel') && r.context.some((c) => c.startsWith('@supports not')));
    assert.ok(fallback, 'fallback rule exists');
    assert.match(fallback.decls.get('background-color'), /\/ 0\.9\d?\)$/);
    assert.ok(declsFor(css, '.panel').get('backdrop-filter'));
  });

  test('presets survive a JSON round trip through normalizeProject unchanged', () => {
    for (const { id } of STARTERS) {
      const project = buildStarter(id);
      assert.deepEqual(compile(normalizeProject(JSON.parse(JSON.stringify(project)))).files, compile(project).files, id);
    }
  });
});
