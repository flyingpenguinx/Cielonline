import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { createNode, createPage } from '../core/schema.js';
import { compile } from '../core/compile.js';
import { summarize } from '../core/lint.js';
import { idsOf, lintProject, makeProject } from './helpers.js';

const section = (children, name = 'Panel') => createNode('section', { name, children });
const h = (level, html = 'Heading') => createNode('heading', { name: `H${level}`, props: { level, html } });
const find = (issues, id) => issues.filter((i) => i.id === id);

describe('images', () => {
  const image = (props) => createNode('image', { name: 'Photo', props: { src: 'https://example.com/a.jpg', ...props } });

  test('a missing alt text is an error that names the node', () => {
    const img = image({ alt: '' });
    const issues = lintProject(makeProject([section([h(1), img])]));
    const [issue] = find(issues, 'alt-missing');
    assert.equal(issue.level, 'error');
    assert.equal(issue.nodeId, img.id);
  });

  test('whitespace-only alt is still missing; a real description clears the error', () => {
    assert.equal(find(lintProject(makeProject([section([h(1), image({ alt: '   ' })])])), 'alt-missing').length, 1);
    assert.equal(find(lintProject(makeProject([section([h(1), image({ alt: 'A red bicycle' })])])), 'alt-missing').length, 0);
  });

  test('decorative: true clears the error and exports an empty alt', () => {
    const project = makeProject([section([h(1), image({ alt: '', decorative: true })])]);
    assert.equal(find(lintProject(project), 'alt-missing').length, 0);
    assert.match(compile(project).pages[0].html, /<img[^>]*\balt=""/);
  });

  test('alt text that is just a file name is flagged as a warning', () => {
    const issues = lintProject(makeProject([section([h(1), image({ alt: 'IMG_2043.jpg' })])]));
    assert.equal(find(issues, 'alt-filename')[0]?.level, 'warn');
  });

  test('an image without any source is an error', () => {
    const issues = lintProject(makeProject([section([h(1), createNode('image', { name: 'Photo' })])]));
    assert.equal(find(issues, 'image-no-src')[0]?.level, 'error');
  });
});

describe('headings', () => {
  const run = (children) => lintProject(makeProject(children));

  test('no H1 on a page with content warns; an empty page does not', () => {
    assert.equal(find(run([section([h(2)])]), 'h1-missing')[0]?.level, 'warn');
    assert.equal(find(run([]), 'h1-missing').length, 0);
  });

  test('exactly one H1 is clean; two H1s warn once and point at the second', () => {
    assert.deepEqual(idsOf(run([section([h(1), h(2)])])).filter((id) => id.startsWith('h1')), []);
    const second = h(1, 'Again');
    const issues = find(run([section([h(1), second])]), 'h1-multiple');
    assert.equal(issues.length, 1);
    assert.equal(issues[0].nodeId, second.id);
    assert.equal(issues[0].level, 'warn');
  });

  test('skipping a level (H1 -> H3) warns; going back up or stepping by one does not', () => {
    const skipped = h(3);
    const issues = find(run([section([h(1), skipped])]), 'heading-skip');
    assert.equal(issues.length, 1);
    assert.equal(issues[0].nodeId, skipped.id);
    assert.equal(find(run([section([h(1), h(2), h(3), h(2), h(3)])]), 'heading-skip').length, 0);
    assert.equal(find(run([section([h(1), h(2), h(3), h(1, 'Next')])]), 'heading-skip').length, 0);
  });

  test('the outline is checked across header, page and footer in document order', () => {
    const project = makeProject([section([h(2)])], (p) => {
      p.shared.header = createNode('container', { name: 'Site header', props: { tag: 'header' }, children: [h(1, 'Brand')] });
    });
    const issues = lintProject(project);
    assert.equal(find(issues, 'h1-missing').length, 0, 'the H1 in the shared header counts');
    assert.equal(find(issues, 'heading-skip').length, 0);
    project.pages[0].useHeader = false;
    assert.equal(find(lintProject(project), 'h1-missing').length, 1, 'but not when the page opts out of the header');
  });

  test('an empty heading is flagged', () => {
    assert.equal(find(run([section([h(1), h(2, '')])]), 'empty-heading')[0]?.level, 'warn');
  });
});

describe('buttons and forms', () => {
  const button = (base, extra = {}) => createNode('button', { name: 'Go', props: { html: 'Go', href: '/x' }, style: { base: { minHeight: '0px', fontSize: '10px', lineHeight: 1, paddingTop: '2px', paddingBottom: '2px', ...base }, ...extra } });
  const run = (btn) => lintProject(makeProject([section([h(1), btn])]));

  test('a button shorter than 24px is an error (WCAG 2.5.8)', () => {
    const btn = button({});
    const [issue] = find(run(btn), 'target-size');
    assert.equal(issue.level, 'error');
    assert.equal(issue.nodeId, btn.id);
    assert.match(issue.message, /about 14px/);
  });

  test('the threshold is exactly 24px', () => {
    assert.equal(find(run(button({ minHeight: '24px' })), 'target-size').length, 0);
    assert.equal(find(run(button({ minHeight: '23.5px' })), 'target-size').length, 1);
  });

  test('height comes from font size, line height and padding too, not only min-height', () => {
    assert.equal(find(run(button({ fontSize: '16px', lineHeight: 1.5, paddingTop: '0px', paddingBottom: '0px' })), 'target-size').length, 0);
    assert.equal(find(run(button({ fontSize: '16px', lineHeight: 1, paddingTop: '4px', paddingBottom: '3px' })), 'target-size').length, 1);
  });

  test('a button that only becomes too small at a larger breakpoint is caught there', () => {
    const issues = run(button({ minHeight: '44px' }, { lg: { minHeight: '10px', paddingTop: '1px', paddingBottom: '1px' } }));
    const [issue] = find(issues, 'target-size');
    assert.ok(issue, 'target-size at lg');
    assert.match(issue.message, /laptop size/);
  });

  test('a small button is not reported at a size where it is hidden', () => {
    const navLink = button({ hide: true }, { xl: { hide: false, minHeight: '44px' } });
    assert.deepEqual(find(run(navLink), 'target-size'), []);
    const stillSmall = button({ hide: true }, { xl: { hide: false } });
    assert.match(find(run(stillSmall), 'target-size')[0].message, /desktop size/);

    const tiny = button({});
    const links = createNode('container', { name: 'Links', style: { base: { hide: true } }, children: [tiny] });
    assert.deepEqual(find(lintProject(makeProject([section([h(1), links])])), 'target-size').map((i) => i.nodeId), [], 'a hidden parent hides its buttons too');
  });

  test('the default button is comfortably large: no target-size error and no advisory', () => {
    const issues = run(createNode('button', { name: 'Go', props: { html: 'Go', href: '/x' } }));
    assert.deepEqual(idsOf(issues).filter((id) => id.startsWith('target')), []);
  });

  test('a button without a label is an error', () => {
    const issues = run(createNode('button', { name: 'Go', props: { html: '<b></b>', href: '/x' } }));
    assert.equal(find(issues, 'button-no-label')[0]?.level, 'error');
  });

  test('a form field with an empty label is an error; labelled fields are fine', () => {
    const form = (fields) => createNode('form', { name: 'Contact', props: { action: 'mailto:a@b.co', fields } });
    const bad = run(form([{ id: 'name', label: 'Name', type: 'text' }, { id: 'email', label: '  ', type: 'email' }]));
    assert.equal(find(bad, 'form-label').length, 1);
    assert.equal(find(bad, 'form-label')[0].level, 'error');
    assert.equal(find(run(form([{ id: 'name', label: 'Name', type: 'text' }])), 'form-label').length, 0);
  });

  test('a form with no endpoint warns', () => {
    assert.equal(find(run(createNode('form', { name: 'Contact' })), 'form-no-action')[0]?.level, 'warn');
  });
});

describe('ids', () => {
  const tagged = (id, name) => createNode('text', { name, props: { html: 'x' }, attrs: { id } });

  test('the same id twice on a page is an error pointing at the second element', () => {
    const second = tagged('faq', 'Second');
    const issues = lintProject(makeProject([section([h(1), tagged('faq', 'First'), second])]));
    const dup = find(issues, 'duplicate-id');
    assert.equal(dup.length, 1);
    assert.equal(dup[0].level, 'error');
    assert.equal(dup[0].nodeId, second.id);
  });

  test('distinct ids are fine', () => {
    assert.equal(find(lintProject(makeProject([section([h(1), tagged('a', 'A'), tagged('b', 'B')])])), 'duplicate-id').length, 0);
  });

  test('an id shared by the shared header and the page body also clashes in the exported HTML', () => {
    const project = makeProject([section([h(1), tagged('top', 'Body')])], (p) => {
      p.shared.header = createNode('container', { name: 'Site header', props: { tag: 'header' }, children: [tagged('top', 'Head')] });
    });
    assert.match(compile(project).pages[0].html.match(/id="top"/g).join(), /id="top",id="top"/, 'precondition: both ids are in the page');
    assert.equal(find(lintProject(project), 'duplicate-id').length, 1);
  });
});

describe('summary and compile warnings', () => {
  test('summarize counts issues by level', () => {
    const issues = lintProject(makeProject([section([h(2), createNode('image', { name: 'Photo', props: { src: 'https://example.com/a.jpg', alt: '' } })])]));
    const summary = summarize(issues);
    assert.equal(summary.error, issues.filter((i) => i.level === 'error').length);
    assert.ok(summary.error >= 1 && summary.warn >= 1);
  });

  test('issues are sorted errors first, then warnings, then info', () => {
    const issues = lintProject(makeProject([section([h(2), createNode('image', { name: 'Photo', props: { src: 'https://example.com/a.jpg', alt: '' } })])]));
    const order = { error: 0, warn: 1, info: 2 };
    assert.deepEqual(
      issues.map((i) => order[i.level]),
      issues.map((i) => order[i.level]).sort((a, b) => a - b),
    );
  });

  test('a clean page has no errors or warnings', () => {
    const page = createPage('Home', '');
    page.description = 'A page';
    page.root.children = [createNode('section', { name: 'Intro', children: [h(1, 'Welcome'), createNode('text', { name: 'Lead', props: { html: 'Hello' } })] })];
    const project = makeProject([], (p) => {
      p.pages[0] = page;
      p.site.description = 'A site';
      p.site.baseUrl = 'https://example.com';
    });
    const summary = summarize(lintProject(project));
    assert.deepEqual({ error: summary.error, warn: summary.warn }, { error: 0, warn: 0 });
  });
});

describe('fixed widths', () => {
  const column = (base) => createNode('container', { name: 'Column', style: { base } });
  const run = (c) => find(lintProject(makeProject([section([h(1), c])])), 'fixed-width');

  test('a wide fixed width warns, unless the same element is capped by a percentage max-width', () => {
    assert.equal(run(column({ width: '980px' })).length, 1);
    assert.equal(run(column({ width: '980px', maxWidth: '100%' })).length, 0);
    assert.equal(run(column({ width: '300px' })).length, 0);
  });
});
