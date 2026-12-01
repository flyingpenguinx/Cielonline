// Drives the real editor in real Chrome with real mouse and keyboard input, then judges what it
// produced with tools that are not part of the builder: a hand-rolled ZIP reader (node:zlib), axe-core,
// html-validate and the browser's own layout engine.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { inflateRawSync } from 'node:zlib';
import { chromium } from 'playwright-core';
import { HtmlValidate } from 'html-validate';
import { server } from '../../server.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const AXE_SOURCE = readFileSync(join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

let browser;
let baseUrl;
let workDir;

before(async () => {
  workDir = mkdtempSync(join(tmpdir(), 'builder-editor-e2e-'));
  process.env.BUILDER_FEEDBACK_DIR = join(workDir, 'feedback');
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
  delete process.env.BUILDER_FEEDBACK_DIR;
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

/** Opens the editor in a fresh browser profile. Fonts are stubbed so results do not depend on the network. */
async function openEditor({ starter = 'Landing page', viewport = { width: 1440, height: 900 } } = {}) {
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`console.${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(`${baseUrl}/?debug`);
  await page.waitForSelector('dialog[open]');
  if (starter) {
    await page.getByText(starter, { exact: true }).click();
    await page.waitForSelector('dialog[open]', { state: 'detached' });
    if (starter === 'Landing page') await page.waitForFunction(() => document.querySelector('iframe.page-frame')?.contentDocument?.querySelector('h1'));
    else await page.waitForFunction(() => document.querySelector('iframe.page-frame')?.contentDocument?.querySelector('[data-nid]'));
  }
  return { context, page, problems };
}

const settle = (page, ms = 450) => page.waitForTimeout(ms);
const store = (page, fn, arg) => page.evaluate(fn, arg);

/** Page coordinates of the centre of a canvas node, accounting for zoom. */
function centreOf(page, selector) {
  return page.evaluate((sel) => {
    const frame = document.querySelector('iframe.page-frame');
    const el = frame.contentDocument.querySelector(sel);
    el.scrollIntoView({ block: 'center' });
    const r = el.getBoundingClientRect();
    const fr = frame.getBoundingClientRect();
    const z = fr.width / frame.offsetWidth;
    return { x: fr.left + (r.left + r.width / 2) * z, y: fr.top + (r.top + r.height / 2) * z };
  }, selector);
}

/** Minimal ZIP reader that shares no code with core/zip.js. */
function unzip(buffer, dest) {
  let eocd = buffer.length - 22;
  while (eocd >= 0 && buffer.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  assert.ok(eocd >= 0, 'not a ZIP file: end-of-central-directory record not found');
  const count = buffer.readUInt16LE(eocd + 10);
  let p = buffer.readUInt32LE(eocd + 16);
  const names = [];
  for (let i = 0; i < count; i++) {
    assert.equal(buffer.readUInt32LE(p), 0x02014b50, 'bad central directory entry');
    const method = buffer.readUInt16LE(p + 10);
    const size = buffer.readUInt32LE(p + 20);
    const nameLen = buffer.readUInt16LE(p + 28);
    const extraLen = buffer.readUInt16LE(p + 30);
    const commentLen = buffer.readUInt16LE(p + 32);
    const local = buffer.readUInt32LE(p + 42);
    const name = buffer.toString('utf8', p + 46, p + 46 + nameLen);
    const dataStart = local + 30 + buffer.readUInt16LE(local + 26) + buffer.readUInt16LE(local + 28);
    const raw = buffer.subarray(dataStart, dataStart + size);
    const data = method === 0 ? raw : inflateRawSync(raw);
    const target = join(dest, name);
    mkdirSync(dirname(target), { recursive: true });
    if (!name.endsWith('/')) writeFileSync(target, data);
    names.push(name);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

async function exportZip(page, name) {
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  const d = await download;
  const zipPath = join(workDir, `${name}.zip`);
  await d.saveAs(zipPath);
  const dir = join(workDir, name);
  const names = unzip(readFileSync(zipPath), dir);
  return { dir, names, filename: d.suggestedFilename() };
}

async function auditSite(dir, file, width) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  try {
    const page = await context.newPage();
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
    await page.goto(pathToFileURL(join(dir, file)).href);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.evaluate(AXE_SOURCE);
    const axe = await page.evaluate((tags) => axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
    return { overflow, violations: axe.violations.map((v) => `${v.id} (${v.nodes.length})`) };
  } finally {
    await context.close();
  }
}

// ---------------------------------------------------------------- tests

describe('first run and loading', () => {
  test('boots with no console errors and offers starters; CSP blocks nothing', async () => {
    const { context, page, problems } = await openEditor({ starter: null });
    try {
      const titles = await page.locator('dialog[open] .starter').allInnerTexts();
      assert.equal(titles.length, 4);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

describe('selecting and editing', () => {
  test('a click selects, the inspector fills in, and a style change shows live then undoes', async () => {
    const { context, page, problems } = await openEditor();
    try {
      const pt = await centreOf(page, 'h1');
      await page.mouse.click(pt.x, pt.y);
      await settle(page);
      const id = await store(page, () => window.cielonline.store.selection[0]);
      assert.ok(id, 'nothing was selected');
      assert.ok((await page.locator('.side--right .prop').count()) > 10, 'inspector has no controls');

      await store(page, (i) => window.cielonline.store.setStyle([i], { color: '#c026d3' }), id);
      await settle(page);
      const colour = () => page.evaluate(() => getComputedStyle(document.querySelector('iframe.page-frame').contentDocument.querySelector('h1')).color);
      assert.equal(await colour(), 'rgb(192, 38, 211)');
      await page.keyboard.press('Control+z');
      await settle(page);
      assert.notEqual(await colour(), 'rgb(192, 38, 211)');
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('double-click edits text in place with a real mouse and keyboard, and it undoes', async () => {
    const { context, page } = await openEditor();
    try {
      const h1 = () => page.evaluate(() => document.querySelector('iframe.page-frame').contentDocument.querySelector('h1').textContent);
      const original = await h1();
      const pt = await centreOf(page, 'h1');
      await page.mouse.dblclick(pt.x, pt.y);
      await settle(page, 300);
      assert.equal(await page.evaluate(() => document.querySelector('iframe.page-frame').contentDocument.querySelectorAll('[contenteditable="true"]').length), 1);
      await page.keyboard.type(' now');
      await page.keyboard.press('Enter');
      await settle(page);
      assert.equal(await h1(), `${original} now`);
      await page.keyboard.press('Control+z');
      await settle(page);
      assert.equal(await h1(), original);
    } finally {
      await context.close();
    }
  });

  test('adding from the palette inserts after the selection; Delete removes it; undo restores it', async () => {
    const { context, page } = await openEditor();
    try {
      const count = () => store(page, () => { let n = 0; const w = (x) => { n++; x.children.forEach(w); }; w(window.cielonline.store.currentPage().root); return n; });
      const before = await count();
      await page.locator('.tile', { hasText: 'Heading' }).first().click();
      await settle(page);
      assert.equal(await count(), before + 1);
      await page.keyboard.press('Delete');
      await settle(page);
      assert.equal(await count(), before);
      await page.keyboard.press('Control+z');
      await settle(page);
      assert.equal(await count(), before + 1);
    } finally {
      await context.close();
    }
  });

  test('copy and paste duplicates the selected node', async () => {
    const { context, page } = await openEditor();
    try {
      const count = () => store(page, () => { let n = 0; const w = (x) => { n++; x.children.forEach(w); }; w(window.cielonline.store.currentPage().root); return n; });
      const pt = await centreOf(page, 'h1');
      await page.mouse.click(pt.x, pt.y);
      const before = await count();
      await page.keyboard.press('Control+c');
      await page.keyboard.press('Control+v');
      await settle(page);
      assert.equal(await count(), before + 1);
    } finally {
      await context.close();
    }
  });

  test('cut removes the selection from the canvas and paste brings it back', async () => {
    const { context, page } = await openEditor();
    try {
      const count = () => store(page, () => { let n = 0; const w = (x) => { n++; x.children.forEach(w); }; w(window.cielonline.store.currentPage().root); return n; });
      const pt = await centreOf(page, 'h1');
      await page.mouse.click(pt.x, pt.y);
      const before = await count();
      await page.keyboard.press('Control+x');
      await settle(page);
      assert.equal(await count(), before - 1);
      await page.keyboard.press('Control+v');
      await settle(page);
      assert.equal(await count(), before);
    } finally {
      await context.close();
    }
  });
});

describe('free layout (frame)', () => {
  test('dragging and resizing in a frame writes percentages that stay inside the frame', async () => {
    const { context, page } = await openEditor({ starter: 'Blank page' });
    try {
      const id = await store(page, async () => {
        const { createNode } = await import('/core/schema.js');
        const s = window.cielonline.store;
        const section = createNode('section');
        section.style.base = { layout: 'frame', minHeight: '420px' };
        const card = createNode('container');
        card.style.base = { x: 10, y: 10, w: 40, h: 25 };
        section.children.push(card);
        s.update('Add frame', (p) => {
          p.pages[0].root.children.push(section);
        });
        s.select([card.id]);
        return card.id;
      });
      await page.waitForFunction((i) => document.querySelector('iframe.page-frame').contentDocument.querySelector(`[data-nid="${i}"]`), id);
      await settle(page, 300);
      const base = () => store(page, (i) => ({ ...window.cielonline.store.find(i).node.style.base }), id);

      const pt = await centreOf(page, `[data-nid="${id}"]`);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();
      await page.mouse.move(pt.x + 60, pt.y + 40, { steps: 8 });
      await page.mouse.up();
      await settle(page);
      const moved = await base();
      assert.ok(moved.x > 10 && moved.y > 10, `expected the card to move right and down, got ${JSON.stringify(moved)}`);

      const handles = [];
      for (const hd of await page.locator('.handle').all()) if (await hd.isVisible()) handles.push(await hd.boundingBox());
      assert.equal(handles.length, 8);
      const se = handles.reduce((a, b) => (b.x + b.y > a.x + a.y ? b : a));
      await page.mouse.move(se.x + se.width / 2, se.y + se.height / 2);
      await page.mouse.down();
      await page.mouse.move(se.x + 50, se.y + 40, { steps: 6 });
      await page.mouse.up();
      await settle(page);
      const resized = await base();
      assert.ok(resized.w > 40 && resized.h > 25, `expected the card to grow, got ${JSON.stringify(resized)}`);
      assert.ok(resized.x >= 0 && resized.x + resized.w <= 100.01, 'card left the frame horizontally');
    } finally {
      await context.close();
    }
  });
});

describe('responsive editing', () => {
  test('a switch that the compiler treats as on (Wrap items) shows as on, and one click turns it off', async () => {
    const { context, page, problems } = await openEditor({ starter: 'Blank page' });
    try {
      await page.locator('.tile', { hasText: /^Container$/ }).first().click();
      await settle(page);
      await store(page, () => window.cielonline.store.setStyle(window.cielonline.store.selection, { layout: 'row' }));
      await settle(page);
      const wrapBox = page.locator('.side--right .prop[data-key="wrap"] input[type=checkbox]');
      const wrapRules = () => store(page, async () => {
        const { compile } = await import('/core/compile.js');
        return (compile(window.cielonline.store.project).css.match(/flex-wrap: wrap/g) || []).length;
      });
      assert.equal(await wrapBox.isChecked(), true, 'unset means wrapping, so the switch must read as on');
      const before = await wrapRules();
      await wrapBox.uncheck();
      await settle(page);
      assert.equal(await wrapRules(), before - 1, 'one click must stop the row from wrapping');
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('border style and colour appear as soon as a border width is set, without reselecting', async () => {
    const { context, page, problems } = await openEditor({ starter: 'Blank page' });
    try {
      await page.locator('.tile', { hasText: /^Container$/ }).first().click();
      await settle(page);
      const colour = page.locator('.side--right .prop[data-key="borderColor"]');
      const head = page.locator('.side--right .group__head', { hasText: 'Border' });
      if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
      assert.equal(await colour.count(), 0, 'no border yet, so no colour row');
      const all = page.locator('.side--right input[aria-label="All borders"]');
      await all.fill('1px');
      await all.press('Enter');
      await settle(page);
      assert.equal(await colour.count(), 1, 'the colour row must show up right after the width is set');
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('a node hidden on mobile can be shown again at Desktop with the same switch', async () => {
    const { context, page, problems } = await openEditor({ starter: 'Blank page' });
    try {
      await page.locator('.tile', { hasText: /^Container$/ }).first().click();
      await settle(page);
      const id = await store(page, () => window.cielonline.store.selection[0]);
      await store(page, (i) => window.cielonline.store.setStyle([i], { hide: true }, { bp: 'base' }), id);
      await page.locator('.topbar .seg button').nth(3).click();
      await settle(page);
      const head = page.locator('.side--right .group__head', { hasText: 'Effects' });
      if ((await head.getAttribute('aria-expanded')) === 'false') await head.click();
      const hide = page.locator('.side--right .prop[data-key="hide"] input[type=checkbox]');
      assert.equal(await hide.isChecked(), true, 'the smaller size hides it, so the switch reads as on');
      await hide.uncheck();
      await settle(page);
      const layers = await store(page, (i) => {
        const { style } = window.cielonline.store.find(i).node;
        return { base: style.base.hide, xl: style.xl?.hide ?? null };
      }, id);
      assert.deepEqual(layers, { base: true, xl: false }, 'Desktop must store an explicit "show", not just forget the setting');
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('Esc walks up to the header, so the next Add goes into the header and not the page', async () => {
    const { context, page } = await openEditor();
    try {
      const s = (fn, arg) => store(page, fn, arg);
      const headerId = await s(() => window.cielonline.store.project.shared.header.id);
      await s((id) => window.cielonline.store.select([id]), headerId);
      await page.locator('.tile', { hasText: /^Heading$/ }).first().click();
      await settle(page);
      await page.keyboard.press('Escape');
      await settle(page);
      assert.deepEqual(await s(() => window.cielonline.store.selection), [headerId], 'Esc from a header child selects the header');
      const before = await s(() => window.cielonline.store.currentPage().root.children.length);
      await page.locator('.tile', { hasText: /^Container$/ }).first().click();
      await settle(page);
      const inHeader = await s(() => window.cielonline.store.project.shared.header.children.map((c) => c.type));
      assert.equal(inHeader.at(-1), 'container', 'the new container is the header’s last child');
      assert.equal(await s(() => window.cielonline.store.currentPage().root.children.length), before, 'the page itself did not change');
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await settle(page);
      assert.deepEqual(await s(() => window.cielonline.store.selection), [], 'a second Esc clears the selection');
    } finally {
      await context.close();
    }
  });

  test('a change made at Tablet stays out of the mobile base and compiles to a min-width query', async () => {
    const { context, page } = await openEditor();
    try {
      const pt = await centreOf(page, 'h1');
      await page.mouse.click(pt.x, pt.y);
      await page.locator('.topbar .seg button').nth(1).click();
      await settle(page);
      const id = await store(page, () => window.cielonline.store.selection[0]);
      await store(page, (i) => window.cielonline.store.setStyle([i], { color: '#047857' }), id);
      const result = await store(page, async (i) => {
        const { compile } = await import('/core/compile.js');
        const s = window.cielonline.store;
        const node = s.find(i).node;
        const css = compile(s.project).css;
        return { base: node.style.base.color ?? null, md: node.style.md?.color ?? null, queryHasColour: /@media \(min-width:[^)]+\)[^]*?#047857/.test(css) };
      }, id);
      assert.equal(result.base, null);
      assert.equal(result.md, '#047857');
      assert.equal(result.queryHasColour, true);
    } finally {
      await context.close();
    }
  });
});

describe('safety', () => {
  test('script and event-handler markup typed into a text node never runs, in the editor or the export', async () => {
    const { context, page, problems } = await openEditor();
    try {
      const id = await store(page, () => window.cielonline.store.currentPage().root.children[0].id);
      const evil = 'safe<img src="x" onerror="window.__pwn=1"><script>window.__pwn=1</script><a href="javascript:window.__pwn=1">x</a>';
      await store(page, ([i, html]) => {
        const s = window.cielonline.store;
        const target = (function find(n) { if (n.type === 'text') return n; for (const c of n.children) { const r = find(c); if (r) return r; } return null; })(s.currentPage().root);
        s.setProps([target.id], { html }, { label: 'Evil' });
      }, [id, evil]);
      await settle(page, 700);
      assert.equal(await page.evaluate(() => window.__pwn ?? document.querySelector('iframe.page-frame').contentWindow.__pwn ?? null), null);
      const html = await store(page, async () => {
        const { compile } = await import('/core/compile.js');
        return compile(window.cielonline.store.project).pages.map((p) => p.html).join('\n');
      });
      assert.doesNotMatch(html, /onerror|<script|javascript:/i);
      assert.deepEqual(problems.filter((p) => !/Blocked script execution/.test(p)), []);
    } finally {
      await context.close();
    }
  });
});

describe('organising: palette drag, layers, pages, fonts', () => {
  const nodeCount = (page) => store(page, () => { let n = 0; const w = (x) => { n++; x.children.forEach(w); }; w(window.cielonline.store.currentPage().root); return n; });
  const topLevel = (page) => store(page, () => window.cielonline.store.currentPage().root.children.map((c) => c.id));

  test('dragging a tile or a whole block from the palette onto the canvas inserts it, and undo removes it', async () => {
    const { context, page, problems } = await openEditor({ starter: 'Blank page' });
    try {
      const frame = await page.locator('iframe.page-frame').boundingBox();
      const empty = await nodeCount(page);
      await page.locator('.tile', { hasText: 'Heading' }).first().dragTo(page.locator('iframe.page-frame'), { targetPosition: { x: frame.width / 2, y: 160 } });
      await settle(page);
      const one = await nodeCount(page);
      assert.equal(one, empty + 1, 'a dragged tile must be inserted');
      await page.locator('.tile', { hasText: 'Hero' }).first().dragTo(page.locator('iframe.page-frame'), { targetPosition: { x: frame.width / 2, y: 300 } });
      await settle(page);
      assert.ok((await nodeCount(page)) > one + 2, 'a dragged block brings all of its parts');
      await page.keyboard.press('Control+z');
      await settle(page);
      assert.equal(await nodeCount(page), one);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('Layers: drag reorders sections, nests into a container, and refuses to nest a container inside itself', async () => {
    const { context, page } = await openEditor();
    try {
      await page.locator('.rail button', { hasText: 'Layers' }).click();
      const before = await topLevel(page);
      const row = (id) => page.locator(`.layer[data-id="${id}"]`);
      await row(before[0]).locator('.layer__caret').click(); // collapse so the neighbour is a short drag away
      await row(before[1]).dragTo(row(before[0]), { targetPosition: { x: 40, y: 2 } });
      await settle(page, 300);
      const after = await topLevel(page);
      assert.deepEqual(after.slice(0, 2), [before[1], before[0]]);
      await page.keyboard.press('Control+z');
      await settle(page, 300);
      assert.deepEqual(await topLevel(page), before);

      const kids = (id) => store(page, (i) => window.cielonline.store.find(i).node.children.length, id);
      const n = await kids(before[0]);
      await row(before[1]).dragTo(row(before[0]));
      await settle(page, 300);
      assert.equal(await kids(before[0]), n + 1, 'dropping on a container row nests inside it');
      await page.keyboard.press('Control+z');
      await settle(page, 300);

      const inner = await store(page, (i) => window.cielonline.store.find(i).node.children[0].id, before[0]);
      await row(before[0]).locator('.layer__caret').click();
      await row(before[0]).dragTo(row(inner));
      await settle(page, 300);
      assert.deepEqual(await topLevel(page), before, 'a node cannot become its own descendant');
    } finally {
      await context.close();
    }
  });

  test('Pages: every page gets its own address, and clicking a page name switches to it without losing focus', async () => {
    const { context, page } = await openEditor();
    try {
      await page.locator('.rail button', { hasText: 'Pages' }).click();
      await page.getByRole('button', { name: 'New page' }).click();
      await page.locator('dialog[open] input[aria-label="Page name"]').fill('About us');
      await page.getByRole('button', { name: 'Create page' }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      await page.locator('.page').nth(1).getByRole('button', { name: 'Duplicate page' }).click();
      await page.locator('.page').nth(1).getByRole('button', { name: 'Duplicate page' }).click();
      const slugs = await store(page, () => window.cielonline.store.project.pages.map((p) => p.slug));
      assert.equal(new Set(slugs).size, slugs.length, `addresses must be unique, got ${JSON.stringify(slugs)}`);
      assert.ok(slugs.slice(1).every(Boolean), 'only the home page may have an empty address');

      await page.locator('.page').nth(0).locator('input[aria-label="Page name"]').click();
      await settle(page, 300);
      assert.equal(await store(page, () => window.cielonline.store.currentPage().name), 'Home');
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Page name', 'the input keeps focus so the name can be edited');
    } finally {
      await context.close();
    }
  });

  test('Site: pressing Enter in Add font lists the font and offers it in the font pickers', async () => {
    const { context, page } = await openEditor();
    try {
      await page.locator('.rail button', { hasText: 'Site' }).click();
      const family = page.locator('input[aria-label="Font family name"]');
      await family.fill('Poppins');
      await family.press('Enter');
      await page.locator('.font-row__name', { hasText: 'Poppins' }).waitFor();
      await page.locator('select[aria-label="heading font"]').selectOption('Poppins');
      await settle(page);
      const font = await page.evaluate(() => getComputedStyle(document.querySelector('iframe.page-frame').contentDocument.querySelector('h1')).fontFamily);
      assert.match(font, /^Poppins/);
      assert.equal(await family.inputValue(), '', 'the field is ready for the next font');
    } finally {
      await context.close();
    }
  });
});

describe('the editor itself is accessible', () => {
  test('axe finds nothing in the chooser, panels, inspector tabs and menus', async () => {
    const { context, page } = await openEditor({ starter: null });
    try {
      const run = () =>
        page.evaluate(
          (tags) => axe.run({ exclude: [['iframe']] }, { runOnly: { type: 'tag', values: tags } }).then((r) => r.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target.join(' ')}`)),
          AXE_TAGS,
        );
      await page.evaluate(AXE_SOURCE);
      const found = { chooser: await run() };
      await page.getByText('Landing page', { exact: true }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      await page.waitForFunction(() => document.querySelector('iframe.page-frame')?.contentDocument?.querySelector('h1'));
      const pt = await centreOf(page, 'h1');
      await page.mouse.click(pt.x, pt.y);
      await settle(page);
      for (const tab of ['Content', 'Design', 'States', 'Advanced']) {
        await page.locator('.side--right .tabs button', { hasText: tab }).click();
        found[`inspector ${tab}`] = await run();
      }
      for (const name of ['Layers', 'Pages', 'Looks', 'Site', 'Files', 'Issues', 'Add']) {
        await page.locator('.rail button', { hasText: name }).click();
        found[`panel ${name}`] = await run();
      }
      await page.getByRole('button', { name: 'File' }).click();
      found['file menu'] = await run();
      const failing = Object.fromEntries(Object.entries(found).filter(([, v]) => v.length));
      assert.deepEqual(failing, {});
    } finally {
      await context.close();
    }
  });
});

describe('save, reload, export', () => {
  test('autosaves, restores after a reload, and exports a ZIP that audits clean', async () => {
    const { context, page } = await openEditor();
    try {
      await page.locator('.tile', { hasText: 'Heading' }).first().click();
      await settle(page, 1300);
      const before = await store(page, () => JSON.stringify(window.cielonline.store.project.pages[0].root));

      await page.reload();
      await settle(page, 1200);
      assert.equal(await page.locator('dialog[open]').count(), 0, 'a saved project should open without the starter chooser');
      assert.equal(await store(page, () => JSON.stringify(window.cielonline.store.project.pages[0].root)), before);

      const { dir, names, filename } = await exportZip(page, 'editor-built');
      assert.match(filename, /\.zip$/);
      for (const required of ['index.html', 'styles.css']) assert.ok(names.includes(required), `ZIP is missing ${required}: ${names.join(', ')}`);

      const html = readFileSync(join(dir, 'index.html'), 'utf8');
      assert.doesNotMatch(html, /data-nid|data-root|data-cb-/);
      const report = await new HtmlValidate({ extends: ['html-validate:recommended'] }).validateString(html, 'index.html');
      const errors = report.results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${m.line}:${m.column} ${m.ruleId}: ${m.message}`));
      assert.deepEqual(errors, []);

      for (const width of [320, 1280]) {
        const audit = await auditSite(dir, 'index.html', width);
        assert.equal(audit.overflow, 0, `horizontal overflow at ${width}px`);
        assert.deepEqual(audit.violations, [], `axe violations at ${width}px`);
      }
    } finally {
      await context.close();
    }
  });

  test('what the canvas shows is what the exported page lays out (every element, mobile and desktop)', async () => {
    for (const [bpButton, width] of [[0, 390], [3, 1440]]) {
      const { context, page } = await openEditor({ viewport: { width: 1700, height: 1000 } });
      try {
        await page.locator('.topbar .seg button').nth(bpButton).click();
        await store(page, (w) => window.cielonline.store.setView({ width: w, zoom: 1 }), width);
        await settle(page, 700);
        const editorRects = await page.evaluate(() => {
          const d = document.querySelector('iframe.page-frame').contentDocument;
          return [...d.body.querySelectorAll('*')].filter((e) => !e.matches('.skip-link, script, style')).map((e) => {
            const r = e.getBoundingClientRect();
            return { tag: e.tagName, cls: e.className, skip: e.hasAttribute('data-cb-empty'), x: r.x, y: r.y + d.scrollingElement.scrollTop, w: r.width, h: r.height };
          });
        });
        const { dir } = await exportZip(page, `parity-${width}`);

        const exported = await browser.newContext({ viewport: { width, height: 1000 } });
        try {
          const live = await exported.newPage();
          await live.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.fulfill({ status: 200, contentType: 'text/css', body: '' }));
          await live.goto(pathToFileURL(join(dir, 'index.html')).href);
          const exportedRects = await live.evaluate(() =>
            [...document.body.querySelectorAll('*')].filter((e) => !e.matches('.skip-link, script, style')).map((e) => {
              const r = e.getBoundingClientRect();
              return { tag: e.tagName, cls: e.className, x: r.x, y: r.y + document.scrollingElement.scrollTop, w: r.width, h: r.height };
            }),
          );
          assert.equal(editorRects.length, exportedRects.length, `element count differs at ${width}px`);
          assert.ok(editorRects.length > 60, `expected a full page to compare, got ${editorRects.length} elements`);
          const off = [];
          editorRects.forEach((a, i) => {
            const b = exportedRects[i];
            if (a.skip) return;
            if (a.tag !== b.tag) off.push(`#${i} tag ${a.tag} vs ${b.tag}`);
            else if (['x', 'y', 'w', 'h'].some((k) => Math.abs(a[k] - b[k]) > 1)) off.push(`#${i} <${a.tag.toLowerCase()} class="${a.cls}"> canvas ${[a.x, a.y, a.w, a.h].map(Math.round)} vs export ${[b.x, b.y, b.w, b.h].map(Math.round)}`);
          });
          assert.deepEqual(off.slice(0, 8), [], `${off.length} elements are laid out differently at ${width}px`);
        } finally {
          await exported.close();
        }
      } finally {
        await context.close();
      }
    }
  });
});

// ---------------------------------------------------------------- palettes, parts and the workbench

const ONE_PIXEL_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const bodyColour = (page) => page.evaluate(() => getComputedStyle(document.querySelector('iframe.page-frame').contentDocument.body).backgroundColor);
const sizeOf = (page, id) =>
  page.evaluate((nid) => {
    const r = document.querySelector('iframe.page-frame').contentDocument.querySelector(`[data-nid="${nid}"]`).getBoundingClientRect();
    return { w: Math.round(r.width), h: Math.round(r.height) };
  }, id);
const heroId = (page) =>
  store(page, () => {
    const { store: s } = window.cielonline;
    const id = s.currentPage().root.children[0].id;
    s.select([id]);
    return id;
  });

describe('colour schemes and saved palettes', () => {
  test('a published scheme re-themes the site; a palette made from one colour is saved and is still there after a reload', async () => {
    const { context, page, problems } = await openEditor();
    try {
      await page.locator('.rail button', { hasText: 'Looks' }).click();
      const before = { bg: await bodyColour(page), primary: await store(page, () => window.cielonline.store.project.tokens.color.primary.$value.hex) };
      await page.locator('.palette', { hasText: 'Nord' }).first().click();
      await settle(page);
      assert.equal(await store(page, () => window.cielonline.store.project.tokens.color.primary.$value.hex), '#88c0d0');
      assert.notEqual(await bodyColour(page), before.bg, 'the canvas did not change colour');
      assert.match(await page.locator('.about').innerText(), /Nord is applied[\s\S]*MIT[\s\S]*GitHub stars/);

      await page.locator('summary', { hasText: 'Make a palette' }).click();
      await page.getByLabel('Brand colour as a hex code').fill('#c2410c');
      await page.getByLabel('Brand colour as a hex code').press('Tab');
      await settle(page, 200);
      await page.locator('.gen-out .btn', { hasText: 'Save' }).first().click();
      await page.locator('dialog[open] input').fill('Burnt orange');
      await page.locator('dialog[open]').getByRole('button', { name: 'Save', exact: true }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      await page.locator('summary', { hasText: 'My palettes' }).click();
      assert.deepEqual(await page.locator('.palette--mine .palette__name').allInnerTexts(), ['Burnt orange']);

      await settle(page, 1300);
      await page.reload();
      await settle(page, 1200);
      await page.locator('.rail button', { hasText: 'Looks' }).click();
      await page.locator('summary', { hasText: 'My palettes' }).click();
      assert.deepEqual(await page.locator('.palette--mine .palette__name').allInnerTexts(), ['Burnt orange'], 'the saved palette is gone after a reload');
      await page.locator('.palette--mine .palette__apply').click();
      await settle(page);
      assert.notEqual(await store(page, () => window.cielonline.store.project.tokens.color.primary.$value.hex), '#88c0d0');
      assert.ok(await page.locator('.palette--mine.is-active').count(), 'the palette that was applied is not marked as current');
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
  test('colours are found in a photo on the device and turned into a palette that can be saved', async () => {
    const { context, page, problems } = await openEditor();
    try {
      const png = await page.evaluate(() => {
        const c = document.createElement('canvas');
        c.width = c.height = 64;
        const g = c.getContext('2d');
        g.fillStyle = '#e4572e';
        g.fillRect(0, 0, 64, 40);
        g.fillStyle = '#17bebb';
        g.fillRect(0, 40, 64, 24);
        return c.toDataURL('image/png').split(',')[1];
      });
      await page.locator('.rail button', { hasText: 'Looks' }).click();
      await page.locator('summary', { hasText: 'Colours from a photo' }).click();
      const chooser = page.waitForEvent('filechooser');
      await page.getByRole('button', { name: 'Choose a photo…' }).click();
      await (await chooser).setFiles({ name: 'sunset.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
      await page.waitForSelector('.photo-swatch');
      const found = await page.locator('.photo-swatch').evaluateAll((els) => els.map((e) => ({ hex: e.getAttribute('aria-label').match(/#[0-9a-f]{6}/i)[0], share: Number(e.getAttribute('aria-label').match(/(\d+)%/)[1]) })));
      const near = (a, b) => [1, 3, 5].every((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16)) <= 12);
      assert.ok(found.some((f) => near(f.hex, '#e4572e') && f.share >= 55), `no orange swatch with most of the picture: ${JSON.stringify(found)}`);
      assert.ok(found.some((f) => near(f.hex, '#17bebb')), `no teal swatch: ${JSON.stringify(found)}`);

      await page.locator('.photo-swatch').first().click();
      await settle(page, 200);
      assert.ok(near(await page.getByLabel('Brand colour as a hex code').inputValue(), '#e4572e'), 'choosing a swatch should make it the brand colour');
      await page.locator('summary', { hasText: 'Colours from a photo' }).click();
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

describe('my parts', () => {
  test('a part saved in one project is placed in another with its image, and the original is untouched', async () => {
    const { context, page, problems } = await openEditor();
    try {
      await page.locator('.tile', { hasText: 'Image' }).first().click();
      await settle(page);
      const source = await store(page, (png) => {
        const { store: s } = window.cielonline;
        const id = s.selection[0];
        const asset = s.addAsset({ name: 'dot.png', mime: 'image/png', data: png, size: png.length, width: 1, height: 1 });
        s.setProps([id], { asset });
        return { id, asset, type: s.find(id).node.type };
      }, ONE_PIXEL_PNG);
      assert.equal(source.type, 'image');

      await page.getByRole('button', { name: 'Save as part' }).click();
      await page.locator('dialog[open] input').fill('Logo mark');
      await page.locator('dialog[open]').getByRole('button', { name: 'Save part', exact: true }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });

      await page.getByRole('button', { name: 'File' }).click();
      await page.getByRole('menuitem', { name: /Start from a template/ }).click();
      await page.locator('dialog[open] .starter', { hasText: 'Blank page' }).click();
      await page.locator('dialog[open]').getByRole('button', { name: 'Use this starter' }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      await settle(page, 600);
      assert.equal(await store(page, () => Object.keys(window.cielonline.store.project.assets).length), 0, 'the new project should start with no images');

      await page.locator('.rail button', { hasText: 'Add' }).click();
      await settle(page, 900);
      assert.deepEqual(await page.locator('.part__name').allInnerTexts(), ['Logo mark']);
      assert.equal(await page.locator('iframe.part__frame').getAttribute('sandbox'), '', 'part previews must be sandboxed');
      await page.locator('.part__main', { hasText: 'Logo mark' }).click();
      await settle(page);

      const placed = await store(page, () => {
        const { store: s } = window.cielonline;
        const found = [];
        const walk = (n) => (n.type === 'image' ? found.push(n) : n.children?.forEach(walk));
        walk(s.currentPage().root);
        return { images: found.map((n) => ({ id: n.id, asset: n.props.asset })), assets: Object.entries(s.project.assets).map(([id, a]) => ({ id, data: a.data })) };
      });
      assert.equal(placed.images.length, 1);
      assert.notEqual(placed.images[0].id, source.id, 'a placed part must get fresh ids');
      assert.equal(placed.assets.length, 1);
      assert.equal(placed.assets[0].id, placed.images[0].asset);
      assert.equal(placed.assets[0].data, ONE_PIXEL_PNG);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });
});

describe('the workbench', () => {
  test('shows one piece alone at its real size, edits land in the real page, and Done puts the whole page back', async () => {
    const { context, page, problems } = await openEditor();
    try {
      const nodes = () => page.evaluate(() => { const d = document.querySelector('iframe.page-frame').contentDocument; return { all: d.querySelectorAll('[data-nid]').length, top: [...d.body.children].filter((e) => e.hasAttribute('data-nid')).map((e) => e.tagName) }; });
      const id = await heroId(page);
      const inPage = await sizeOf(page, id);
      const whole = await nodes();
      assert.deepEqual(whole.top, ['HEADER', 'MAIN', 'FOOTER']);

      await page.getByRole('button', { name: 'Work on this' }).click();
      await settle(page, 600);
      assert.equal(await store(page, () => window.cielonline.store.view.bench), id);
      assert.ok(await page.locator('.benchbar').isVisible());
      assert.match(await page.locator('.benchbar__crumb').innerText(), /Page\s*›\s*Hero/);
      const alone = await nodes();
      assert.deepEqual(alone.top, ['MAIN']);
      assert.ok(alone.all < whole.all);
      const onBench = await sizeOf(page, id);
      assert.ok(Math.abs(onBench.w - inPage.w) <= 1 && Math.abs(onBench.h - inPage.h) <= 1, `size changed on the workbench: ${JSON.stringify(inPage)} vs ${JSON.stringify(onBench)}`);

      const h1 = () => page.evaluate(() => document.querySelector('iframe.page-frame').contentDocument.querySelector('h1').textContent);
      const original = await h1();
      const pt = await centreOf(page, 'h1');
      await page.mouse.dblclick(pt.x, pt.y);
      await settle(page, 300);
      await page.keyboard.type(' bench');
      await page.keyboard.press('Enter');
      await settle(page);
      assert.equal(await h1(), `${original} bench`);

      await page.getByRole('button', { name: 'Preview', exact: true }).click();
      await settle(page, 600);
      assert.ok(await page.locator('.benchbar').isHidden(), 'Preview should not show the workbench bar');
      assert.deepEqual(await page.evaluate(() => [...document.querySelector('iframe.page-frame').contentDocument.body.children].filter((e) => !/^(A|SCRIPT)$/.test(e.tagName)).map((e) => e.tagName)), ['HEADER', 'MAIN', 'FOOTER'], 'Preview shows the whole page');
      await page.getByRole('button', { name: 'Edit', exact: true }).click();
      await settle(page, 600);
      assert.ok(await page.locator('.benchbar').isVisible(), 'back in Edit, the workbench is still open');
      assert.deepEqual((await nodes()).top, ['MAIN']);

      for (const stage of ['Dark', 'Grid', 'In Page']) {
        await page.locator('.benchbar .seg__btn', { hasText: stage }).click();
        await settle(page, 500);
        assert.equal(await page.locator('.benchbar .seg__btn[aria-pressed="true"]').innerText(), stage);
      }
      assert.deepEqual((await nodes()).top, ['HEADER', 'MAIN', 'FOOTER'], 'the In Page stage shows the whole page around the piece');
      assert.equal(await page.evaluate(() => document.querySelector('iframe.page-frame').contentDocument.querySelectorAll('[data-cb-benched]').length), 1);

      await page.locator('.benchbar').getByRole('button', { name: 'Done' }).click();
      await settle(page, 600);
      assert.equal(await store(page, () => window.cielonline.store.view.bench), null);
      assert.ok(await page.locator('.benchbar').isHidden());
      assert.deepEqual(await nodes(), whole);
      assert.equal(await h1(), `${original} bench`, 'the edit must be in the real page after leaving');
      assert.equal(await page.evaluate(() => document.querySelector('iframe.page-frame').contentDocument.documentElement.hasAttribute('data-cb-bench')), false);

      const { dir } = await exportZip(page, 'bench-export');
      const html = readFileSync(join(dir, 'index.html'), 'utf8');
      assert.match(html, /<h1[^>]*>[^<]*bench/);
      assert.doesNotMatch(html, /data-cb-|data-nid/);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('keeps selection, Add and Esc inside the piece, and refuses to add into something that cannot hold anything', async () => {
    const { context, page } = await openEditor();
    try {
      const view = () => store(page, () => ({ bench: window.cielonline.store.view.bench, sel: window.cielonline.store.selection }));
      const count = () => store(page, () => { let n = 0; const w = (x) => { n++; x.children.forEach(w); }; w(window.cielonline.store.currentPage().root); return n; });
      const id = await heroId(page);
      const outside = await store(page, () => window.cielonline.store.currentPage().root.children[1].id);

      await page.keyboard.press('w');
      await settle(page, 400);
      assert.equal((await view()).bench, id, 'W should start working on the selection');
      assert.equal(await store(page, (o) => window.cielonline.store.inBench(o), outside), false);
      await store(page, (o) => window.cielonline.store.select([o]), outside);
      assert.deepEqual((await view()).sel.filter((s) => s === outside), [], 'something outside the piece cannot be selected');

      const before = await count();
      await page.locator('.rail button', { hasText: 'Add' }).click();
      await page.locator('.tile', { hasText: 'Text' }).first().click();
      await settle(page);
      assert.equal(await count(), before + 1);
      const added = (await view()).sel[0];
      assert.equal(await store(page, (a) => window.cielonline.store.inBench(a), added), true, 'new things land inside the piece');

      await page.keyboard.press('Escape');
      await settle(page, 200);
      assert.equal((await view()).bench, id, 'Esc first walks up to the piece');
      await page.keyboard.press('Escape');
      await settle(page, 300);
      assert.equal((await view()).bench, null, 'Esc on the piece leaves the workbench');

      const leaf = await store(page, (hero) => {
        const { store: s } = window.cielonline;
        const find = (n) => (n.type === 'heading' ? n : n.children?.map(find).find(Boolean));
        const n = find(s.find(hero).node);
        s.select([n.id]);
        s.enterBench();
        return n.id;
      }, id);
      assert.equal((await view()).bench, leaf);
      const same = await count();
      await page.locator('.tile', { hasText: 'Heading' }).first().click();
      await settle(page);
      assert.equal(await count(), same, 'nothing may be added to a piece that cannot hold anything');
      assert.match(await page.locator('.toast').last().innerText(), /cannot hold anything/);
    } finally {
      await context.close();
    }
  });

  test('axe finds nothing in the workbench bar, the Looks generator, or My parts', async () => {
    const { context, page } = await openEditor();
    try {
      const run = () => page.evaluate((tags) => axe.run({ exclude: [['iframe']] }, { runOnly: { type: 'tag', values: tags } }).then((r) => r.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target.join(' ')}`)), AXE_TAGS);
      await page.evaluate(AXE_SOURCE);
      await heroId(page);
      await page.getByRole('button', { name: 'Save as part' }).click();
      await page.locator('dialog[open] input').fill('Hero copy');
      await page.locator('dialog[open]').getByRole('button', { name: 'Save part', exact: true }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      const found = {};
      await page.locator('.rail button', { hasText: 'Add' }).click();
      await settle(page, 900);
      found['add with parts'] = await run();
      await page.locator('.rail button', { hasText: 'Looks' }).click();
      for (let closed = await page.locator('details.fold:not([open]) > summary').count(); closed > 0; closed--) await page.locator('details.fold:not([open]) > summary').first().click();
      found['looks, every section open'] = await run();
      await heroId(page);
      await store(page, () => window.cielonline.store.enterBench());
      await settle(page, 500);
      found['workbench, site'] = await run();
      await page.locator('.benchbar .seg__btn', { hasText: 'Dark' }).click();
      found['workbench, dark'] = await run();
      await page.locator('.rail button', { hasText: 'Layers' }).click();
      found['layers in the workbench'] = await run();
      const failing = Object.fromEntries(Object.entries(found).filter(([, v]) => v.length));
      assert.deepEqual(failing, {});
    } finally {
      await context.close();
    }
  });
});

describe('field notes', () => {
  const notebook = (page) => store(page, () => JSON.parse(JSON.stringify(window.cielonline.notes.notebook)));
  const feedbackFile = (id, ext) => join(process.env.BUILDER_FEEDBACK_DIR, `${id}.${ext}`);
  const savedToDisk = (page) => page.waitForFunction(() => /^Saved to/.test(document.querySelector('.notes__status').textContent), null, { timeout: 8000 });
  const pad = (page) => page.locator('#field-notes');
  const notesButton = (page) => page.getByRole('button', { name: /^Notes/ });

  async function clickHeading(page) {
    const pt = await centreOf(page, 'h1');
    await page.mouse.click(pt.x, pt.y);
    await settle(page, 300);
  }

  async function openPad(page) {
    await page.keyboard.press('n');
    await page.waitForSelector('#field-notes:not([hidden])');
  }

  async function writeNote(page, text, kind) {
    await page.locator('#notes-text').fill(text);
    await page.locator('.notes__kind', { hasText: kind }).click();
    await page.getByRole('button', { name: 'Add note' }).click();
  }

  test('N opens the pad; a note keeps what you were looking at and is still there after a reload', async () => {
    const { context, page, problems } = await openEditor();
    try {
      await page.locator('.rail button', { hasText: 'Looks' }).click();
      await clickHeading(page);
      await openPad(page);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'notes-text', 'the cursor is ready to type');
      assert.equal(await notesButton(page).getAttribute('aria-expanded'), 'true');

      await page.keyboard.type('The hero heading is hard to read on my phone');
      await page.locator('.notes__kind', { hasText: 'Confusing' }).click();
      await page.getByRole('button', { name: 'Add note' }).click();
      assert.equal(await page.locator('.note').count(), 1);
      assert.match(await page.locator('.note').innerText(), /Confusing[\s\S]*hard to read on my phone[\s\S]*Looks/);
      assert.equal(await page.locator('#notes-text').inputValue(), '', 'the box is ready for the next note');
      assert.equal(await page.locator('.notes__count').innerText(), '1');

      const nb = await notebook(page);
      const note = nb.notes[0];
      assert.equal(note.category, 'confusing');
      assert.equal(note.context.tab, 'Looks');
      assert.equal(note.context.mode, 'edit');
      assert.equal(note.context.selection[0].type, 'heading');
      assert.match(note.context.selection[0].path, /Hero/);
      assert.match(note.context.detail, /"props"/, 'the selected element’s settings travel with the note');
      assert.ok(nb.trail.some((t) => t.label === 'Opened the Looks panel'));

      await page.reload();
      await page.waitForFunction(() => window.cielonline?.notes);
      assert.equal((await notebook(page)).notes[0].text, 'The hero heading is hard to read on my phone');
      assert.equal(await pad(page).isHidden(), true, 'the pad starts out of the way');
      assert.equal(await page.locator('.notes__count').innerText(), '1');
      await page.keyboard.press('n');
      assert.match(await page.locator('.note').innerText(), /hard to read on my phone/);
      assert.deepEqual(problems, []);
    } finally {
      await context.close();
    }
  });

  test('keys typed or pressed inside the pad never reach the editor, and Esc puts focus back', async () => {
    const { context, page } = await openEditor();
    try {
      await clickHeading(page);
      const before = await store(page, () => ({ sel: [...window.cielonline.store.selection], rev: window.cielonline.store.rev }));
      await openPad(page);
      await page.keyboard.type('w l n ? 123');
      await page.locator('#field-notes .notes__head button').focus();
      for (const key of ['Delete', 'Backspace', 'ArrowRight', 'w', 'l']) await page.keyboard.press(key);
      const during = await store(page, () => ({ sel: [...window.cielonline.store.selection], rev: window.cielonline.store.rev, bench: window.cielonline.store.view.bench, dialog: !!document.querySelector('dialog[open]') }));
      assert.deepEqual([during.sel, during.rev, during.bench, during.dialog], [before.sel, before.rev, null, false]);

      await page.keyboard.press('Escape');
      assert.equal(await pad(page).isHidden(), true);
      assert.equal(await page.evaluate(() => document.activeElement?.getAttribute('aria-controls')), 'field-notes');
      assert.deepEqual(await store(page, () => [...window.cielonline.store.selection]), before.sel, 'Esc closed the pad instead of walking the selection up');
    } finally {
      await context.close();
    }
  });

  test('the trail records what was done in order, collapsing repeats and naming undo', async () => {
    const { context, page } = await openEditor();
    try {
      await clickHeading(page);
      await store(page, () => {
        const { store: s } = window.cielonline;
        s.setStyle([s.selection[0]], { color: '#ff0000' }, { label: 'Change colour' });
        s.setStyle([s.selection[0]], { color: '#00aa00' }, { label: 'Change colour' });
      });
      await page.locator('.seg__btn[aria-label="Desktop"]').click();
      await page.keyboard.press('Control+z');
      await page.keyboard.press('Control+z');
      const steps = (await notebook(page)).trail.map((t) => [t.label, t.n]);
      const at = (label) => steps.findIndex(([l]) => l === label);
      assert.deepEqual(steps[at('Change colour')], ['Change colour', 2]);
      assert.deepEqual(steps[at('Undo or redo')], ['Undo or redo', 2]);
      assert.ok(at('Change colour') < at('Screen size: Desktop') && at('Screen size: Desktop') < at('Undo or redo'), JSON.stringify(steps));
    } finally {
      await context.close();
    }
  });

  test('notes are copied to the notes folder as Markdown and JSON, and follow later changes', async () => {
    const { context, page } = await openEditor();
    try {
      await clickHeading(page);
      await openPad(page);
      assert.match(await page.locator('.notes__status').innerText(), /Nothing to save yet/);
      await writeNote(page, 'There is no way to nudge by 10px', 'Missing');
      await savedToDisk(page);
      const { id } = await notebook(page);
      const md = readFileSync(feedbackFile(id, 'md'), 'utf8');
      assert.match(md, /### Missing \(1\)/);
      assert.match(md, /> There is no way to nudge by 10px/);
      assert.match(md, /Selected: .*\(heading, n_\w+\) — .*Hero/);
      assert.equal(JSON.parse(readFileSync(feedbackFile(id, 'json'), 'utf8')).notes[0].context.selection[0].type, 'heading');

      await page.getByRole('button', { name: 'Mark done: note n1' }).click();
      await page.waitForFunction(() => /^Saved to/.test(document.querySelector('.notes__status').textContent));
      await page.waitForTimeout(200);
      assert.match(readFileSync(feedbackFile(id, 'md'), 'utf8'), /## Done\n\n- ~~n1~~ There is no way to nudge/);
      assert.equal(await page.locator('.notes__count').isHidden(), true, 'nothing is open any more');
    } finally {
      await context.close();
    }
  });

  test('when the server cannot take the notes, they stay in the browser and can be downloaded', async () => {
    const { context, page } = await openEditor();
    try {
      await context.route('**/__feedback', (route) => route.abort());
      await openPad(page);
      await writeNote(page, 'Offline note about the footer', 'Idea');
      await page.waitForFunction(() => /Kept in this browser only/.test(document.querySelector('.notes__status').textContent));
      await page.getByRole('button', { name: 'Download notes' }).click();
      const download = page.waitForEvent('download');
      await page.getByRole('menuitem', { name: /Markdown \(\.md\)/ }).click();
      const file = join(workDir, 'notes-download.md');
      await (await download).saveAs(file);
      assert.match(readFileSync(file, 'utf8'), /> Offline note about the footer/);
    } finally {
      await context.close();
    }
  });

  test('a new notebook starts empty and the old one stays on disk; a note can be deleted only after confirming', async () => {
    const { context, page } = await openEditor();
    try {
      await openPad(page);
      await writeNote(page, 'First notebook note', 'Idea');
      await writeNote(page, 'A note to delete', 'Broken');
      await savedToDisk(page);
      const first = (await notebook(page)).id;

      await page.getByRole('button', { name: 'Delete note n2' }).click();
      assert.equal(await page.locator('.note').count(), 2, 'one click only asks');
      await page.getByRole('button', { name: 'Confirm: delete note n2' }).click();
      assert.equal(await page.locator('.note').count(), 1);

      await page.waitForFunction(() => /^Saved to/.test(document.querySelector('.notes__status').textContent));
      await page.getByRole('button', { name: 'Start new notebook' }).click();
      assert.match(await page.locator('dialog[open]').innerText(), /stays saved in/);
      await page.locator('dialog[open]').getByRole('button', { name: 'Start new notebook' }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      assert.equal(await page.locator('.note').count(), 0);
      assert.equal(await page.locator('.notes__count').isHidden(), true);
      assert.notEqual((await notebook(page)).id, first);
      assert.match(readFileSync(feedbackFile(first, 'md'), 'utf8'), /First notebook note/);
      assert.ok(readdirSync(process.env.BUILDER_FEEDBACK_DIR).includes(`${first}.json`), 'the old notebook is still on disk');
    } finally {
      await context.close();
    }
  });

  test('the pad can be dragged out of the way, stays there, and goes back on a double-click', async () => {
    const { context, page } = await openEditor();
    try {
      await openPad(page);
      const home = await pad(page).boundingBox();
      await page.mouse.move(home.x + 90, home.y + 20);
      await page.mouse.down();
      await page.mouse.move(home.x - 150, home.y - 120, { steps: 6 });
      await page.mouse.up();
      const moved = await pad(page).boundingBox();
      assert.ok(Math.abs(moved.x - (home.x - 240)) < 3 && Math.abs(moved.y - (home.y - 140)) < 3, `moved to ${moved.x},${moved.y} from ${home.x},${home.y}`);

      await page.keyboard.press('Escape');
      await notesButton(page).click();
      const again = await pad(page).boundingBox();
      assert.ok(Math.abs(again.x - moved.x) < 2 && Math.abs(again.y - moved.y) < 2, 'it opens where it was left');

      await page.locator('.notes__head').dblclick({ position: { x: 60, y: 14 } });
      const back = await pad(page).boundingBox();
      assert.ok(Math.abs(back.x - home.x) < 2 && Math.abs(back.y - home.y) < 2, 'it is back where it started');
    } finally {
      await context.close();
    }
  });

  test('axe finds nothing in the pad, empty, full of notes of every kind, or offline', async () => {
    const { context, page } = await openEditor();
    try {
      const run = () => page.evaluate((tags) => axe.run({ exclude: [['iframe']] }, { runOnly: { type: 'tag', values: tags } }).then((r) => r.violations.map((v) => `${v.id} x${v.nodes.length} ${v.nodes[0].target.join(' ')}`)), AXE_TAGS);
      await page.evaluate(AXE_SOURCE);
      await clickHeading(page);
      await openPad(page);
      const found = { 'empty pad': await run() };
      for (const kind of ['Broken', 'Confusing', 'Missing', 'Idea', 'Keep this']) await writeNote(page, `A ${kind} note with some detail`, kind);
      await savedToDisk(page);
      await page.getByRole('button', { name: 'Mark done: note n2' }).click();
      found['pad with every kind, one done'] = await run();
      await context.route('**/__feedback', (route) => route.abort());
      await writeNote(page, 'One more while offline', 'Idea');
      await page.waitForFunction(() => /Kept in this browser only/.test(document.querySelector('.notes__status').textContent));
      found['offline'] = await run();
      await page.getByRole('button', { name: 'Download notes' }).click();
      found['download menu'] = await run();
      const failing = Object.fromEntries(Object.entries(found).filter(([, v]) => v.length));
      assert.deepEqual(failing, {});
    } finally {
      await context.close();
    }
  });
});
