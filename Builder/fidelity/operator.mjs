// Drives the real editor the way a person does: palette clicks, inspector fields, the layers list and
// keyboard shortcuts, in real Chrome. It never calls a store method, so everything it builds went through the
// same controls a user has. Every operation is logged so the build can be audited afterwards.

import { mkdirSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { server } from '../server.js';

export async function launch({ outDir, viewport = { width: 1600, height: 1000 }, starter = 'Blank page', slowMo = 0 } = {}) {
  mkdirSync(outDir, { recursive: true });
  const logFile = join(outDir, 'ops.jsonl');
  writeFileSync(logFile, '');
  await new Promise((r) => (server.listening ? r() : server.listen(0, '127.0.0.1', r)));
  const browser = await chromium.launch({ channel: 'chrome', slowMo });
  const context = await browser.newContext({ viewport, acceptDownloads: true });
  await context.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.fulfill({ status: 200, contentType: 'text/css', body: '' }));
  const page = await context.newPage();
  const problems = [];
  page.on('console', (m) => ['error', 'warning'].includes(m.type()) && problems.push(`console.${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`));
  await page.goto(`http://127.0.0.1:${server.address().port}/?debug`);
  await page.waitForSelector('dialog[open]');

  const ops = [];
  const t0 = Date.now();
  const rec = (kind, op, detail = {}) => {
    const row = { n: ops.length + 1, t: Date.now() - t0, kind, op, ...detail };
    ops.push(row);
    appendFileSync(logFile, JSON.stringify(row) + '\n');
  };

  const insp = page.locator('aside[aria-label="Inspector"]');
  const settle = (ms = 70) => page.waitForTimeout(ms);

  async function railTab(id) {
    const b = page.locator(`#tab-${id}`);
    if ((await b.getAttribute('aria-selected')) !== 'true') await b.click();
  }
  async function inspTab(name) {
    const t = insp.locator('.tabs .tab', { hasText: new RegExp(`^${name}$`) });
    if ((await t.getAttribute('aria-selected')) !== 'true') await t.click();
  }
  async function expandUntil(sel) {
    for (let i = 0; i < 10; i++) {
      if (await insp.locator(sel).count()) return true;
      const closed = insp.locator('.group__head[aria-expanded="false"]').first();
      if (!(await closed.count())) return false;
      await closed.click();
    }
    return false;
  }
  async function drive(row, value, what) {
    const ctl = row.locator('.prop__ctl');
    const seg = ctl.locator('.seg');
    if (await seg.count()) {
      const want = String(value).replace(/[{}]/g, '').replace(/[-.]/g, ' ').toLowerCase();
      const btns = seg.locator('.seg__btn');
      for (let i = 0; i < (await btns.count()); i++) {
        if (((await btns.nth(i).innerText()).trim().toLowerCase()) === want) return btns.nth(i).click();
      }
      throw new Error(`${what}: no button for "${value}"`);
    }
    const select = ctl.locator('select');
    if (await select.count()) {
      const custom = ctl.locator('input[aria-label="Custom font stack"]');
      const listed = await select.evaluate((s, v) => [...s.options].some((o) => o.value === v), String(value));
      if ((await custom.count()) && !listed) {
        await custom.fill(String(value));
        return custom.press('Enter');
      }
      return select.selectOption(String(value));
    }
    const toggle = ctl.locator('input[type=checkbox]');
    if (await toggle.count()) return value ? toggle.check() : toggle.uncheck();
    const color = ctl.locator('input.in--color');
    const field = (await color.count()) ? color : ctl.locator('input.in--num, input.in--len, input[type=text], input:not([type])').first();
    if (!(await field.count())) throw new Error(`no control I know how to drive for ${what}`);
    await field.fill(String(value));
    await field.press('Enter');
  }

  const SPACING = /^(margin|padding)(Top|Right|Bottom|Left)$/;

  const op = {
    page,
    problems,
    ops,
    insp,

    async start(name = starter) {
      await page.getByText(name, { exact: true }).click();
      await page.waitForSelector('dialog[open]', { state: 'detached' });
      await page.waitForSelector('iframe.page-frame');
      rec('nav', 'start', { name });
      await settle(400);
    },

    async screen(label) {
      await page.locator(`.topbar [aria-label="${label}"]`).first().click();
      rec('nav', 'screen', { label });
      await settle(200);
    },

    async width(px) {
      const input = page.locator('input[aria-label="Preview width in pixels"]');
      await input.fill(String(px));
      await input.press('Enter');
      rec('nav', 'width', { px });
      await settle(200);
    },

    async add(label) {
      await railTab('add');
      await page.locator('#panel-add .tile', { hasText: new RegExp(`^${label}$`) }).first().click();
      rec('add', label);
      await settle(120);
    },

    async up() {
      await page.locator('.ctxbar').click({ position: { x: 4, y: 4 } });
      await page.keyboard.press('Escape');
      rec('nav', 'select parent');
      await settle(60);
    },

    async none() {
      await page.locator('.ctxbar').click({ position: { x: 4, y: 4 } });
      for (let i = 0; i < 8; i++) await page.keyboard.press('Escape');
    },

    async pick(name, nth = 0) {
      await railTab('layers');
      const exact = new RegExp(`^${String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`);
      const row = page.locator('#panel-layers .layer', { has: page.locator('.layer__name', { hasText: exact }) }).nth(nth);
      await row.click();
      rec('nav', 'pick layer', { name, nth });
      await settle(80);
    },

    async set(key, value, { state = null } = {}) {
      if (state) {
        await inspTab('States');
        await insp.locator(`.seg[aria-label="State"] .seg__btn`, { hasText: new RegExp(`^${state}$`) }).click();
      } else await inspTab('Design');
      let what = key;
      if (!state && SPACING.test(key)) {
        await expandUntil(`input[aria-label="${key}"]`);
        const input = insp.locator(`input[aria-label="${key}"]`);
        await input.fill(String(value));
        await input.press('Enter');
      } else if (!state && /^border(Top|Right|Bottom|Left)$/.test(key)) {
        const label = key.replace(/^border/, 'Border ').replace(/(Top|Right|Bottom|Left)/, (s) => s.toLowerCase());
        await expandUntil(`input[aria-label="${label}"]`);
        const input = insp.locator(`input[aria-label="${label}"]`);
        await input.fill(String(value));
        await input.press('Enter');
      } else if (!state && /^(radius|border)$/.test(key)) {
        const label = key === 'radius' ? 'All corners' : 'All borders';
        await expandUntil(`input[aria-label="${label}"]`);
        const input = insp.locator(`input[aria-label="${label}"]`);
        await input.fill(String(value));
        await input.press('Enter');
      } else {
        const row = insp.locator(`.prop[data-key="${key}"]`).first();
        if (!(await expandUntil(`.prop[data-key="${key}"]`))) throw new Error(`"${key}" is not offered for this element here`);
        await drive(row, value, what);
      }
      rec('set', key, { value: String(value), ...(state ? { state } : {}) });
      await settle();
    },

    async content(label, value) {
      await inspTab('Content');
      const row = insp.locator('.prop', { has: page.locator('.prop__label', { hasText: new RegExp(`^${label}$`) }) }).first();
      const ctl = row.locator('.prop__ctl');
      const rich = ctl.locator('.rich__area');
      const icons = ctl.locator('.icon-grid');
      if (await icons.count()) {
        await icons.locator(`button[aria-label="${value}"]`).click();
      } else if (await rich.count()) {
        await rich.click();
        await page.keyboard.press('Control+a');
        await page.keyboard.insertText(String(value));
      } else {
        const sel = ctl.locator('select');
        if (await sel.count()) await sel.selectOption(String(value));
        else if (await ctl.locator('input[type=checkbox]').count()) await (value ? ctl.locator('input[type=checkbox]').check() : ctl.locator('input[type=checkbox]').uncheck());
        else await ctl.locator('input:not([type=file]):not([type=color]), textarea').first().fill(String(value));
      }
      rec('content', label, { value: String(value).slice(0, 80) });
      await settle();
    },

    async attr(label, value) {
      await inspTab('Advanced');
      const row = insp.locator('.prop', { has: page.locator('.prop__label', { hasText: new RegExp(`^${label}`) }) }).first();
      await row.locator('input, textarea').first().fill(String(value));
      rec('advanced', label, { value: String(value) });
      await settle();
    },

    async name(value) {
      await op.attr('Layer name', value);
    },

    async css(text) {
      await inspTab('Advanced');
      const area = insp.locator('textarea[aria-label^="Custom CSS"]');
      await area.fill(text);
      rec('css', 'custom css', { value: text, declarations: text.split(';').filter((s) => s.trim()).length });
      await settle();
    },

    async key(combo) {
      await page.locator('.ctxbar').click({ position: { x: 4, y: 4 } });
      await page.keyboard.press(combo);
      rec('key', combo);
      await settle(120);
    },

    // Shared parts switches in the Site panel ("Header with navigation", "Footer").
    async site(label, on = true) {
      await railTab('site');
      const box = page.locator('#panel-site label.switch-row', { hasText: label }).locator('input[type=checkbox]');
      await (on ? box.check() : box.uncheck());
      rec('site', label, { on });
      await settle(200);
    },

    // Body / heading font stack typed into the Site panel.
    async siteFont(role, stack) {
      await railTab('site');
      const input = page.locator(`#panel-site input[aria-label="${role} font stack"]`);
      await input.fill(stack);
      await input.press('Enter');
      await input.blur();
      rec('site', `${role} font`, { stack });
      await settle(200);
    },

    async duplicate() {
      await op.key('Control+d');
    },

    async remove() {
      await op.key('Delete');
    },

    async upload(files) {
      await railTab('files');
      await page.locator('#panel-files input[type=file]').setInputFiles(files);
      rec('file', 'upload', { files: [].concat(files).map(String) });
      await settle(300);
    },

    async exportZip(dest) {
      const dl = page.waitForEvent('download');
      await page.getByRole('button', { name: 'Export', exact: true }).click();
      // the editor stops to list accessibility problems before it exports; a person can still choose to continue
      const anyway = page.getByRole('button', { name: 'Export anyway' });
      if (await anyway.waitFor({ timeout: 1500 }).then(() => true, () => false)) {
        op.exportNotice = (await page.locator('dialog[open]').first().innerText()).split('\n')[0];
        rec('file', 'export with issues', { notice: op.exportNotice });
        await anyway.click();
      }
      const d = await dl;
      await d.saveAs(dest);
      rec('file', 'export zip');
    },

    async issues() {
      await railTab('issues');
      const rows = await page.locator('#panel-issues .issue').allInnerTexts();
      return rows.map((r) => r.replace(/\s+/g, ' ').trim());
    },

    async frame() {
      return page.frameLocator('iframe.page-frame');
    },

    async measure(fn, arg) {
      return page.evaluate(({ src, arg }) => {
        const frame = document.querySelector('iframe.page-frame');
        return new Function('doc', 'win', 'arg', `return (${src})(doc, win, arg)`)(frame.contentDocument, frame.contentWindow, arg);
      }, { src: fn.toString(), arg });
    },

    summary() {
      const by = {};
      for (const o of ops) by[o.kind] = (by[o.kind] || 0) + 1;
      const css = ops.filter((o) => o.kind === 'css');
      return {
        total: ops.length,
        byKind: by,
        customCssDeclarations: css.reduce((n, o) => n + o.declarations, 0),
        controlSets: ops.filter((o) => o.kind === 'set').length,
        distinctProps: [...new Set(ops.filter((o) => o.kind === 'set').map((o) => o.op))].length,
        seconds: Math.round((Date.now() - t0) / 1000),
      };
    },

    async close() {
      writeFileSync(join(outDir, 'ops-summary.json'), JSON.stringify(op.summary(), null, 2));
      await browser.close();
      await new Promise((r) => server.close(r));
    },
  };
  return op;
}
