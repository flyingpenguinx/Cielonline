// Drives the real editor in real Chrome with real mouse and keyboard input, then judges what it
// produced with tools that are not part of the builder: a hand-rolled ZIP reader (node:zlib), axe-core,
// html-validate and the browser's own layout engine.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  browser = await chromium.launch({ channel: 'chrome' });
});

after(async () => {
  await browser?.close();
  await new Promise((resolve) => server.close(resolve));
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
