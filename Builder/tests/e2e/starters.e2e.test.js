// Independent, real-world checks of exported starter sites: a real Chrome, axe-core, the W3C Nu
// validator, html-validate, csstree and Prettier. Nothing here imports the compiler's internals:
// sites are produced with the same CLI users run, then judged by third-party tools.

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { HtmlValidate } from 'html-validate';
import { validate as validateCss } from 'csstree-validator';
import * as prettier from 'prettier';
import { STARTERS } from '../../core/presets.js';

const ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const AXE_SOURCE = readFileSync(join(ROOT, 'node_modules', 'axe-core', 'axe.min.js'), 'utf8');
const VNU_JAR = join(ROOT, 'node_modules', 'vnu-jar', 'build', 'dist', 'vnu.jar');
const WIDTHS = [320, 390, 820, 1280];
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'];

/** Rules each starter is allowed to violate. `blank` has no content, hence no H1. */
const EXPECTED_AXE = { blank: ['page-has-heading-one'] };

let workDir;
let browser = null;
let browserProblem = 'browser not started';
const sites = new Map(); // starter id -> { dir, pages: [{ file, path }], css: [{ file, path }] }

before(async () => {
  workDir = mkdtempSync(join(tmpdir(), 'builder-e2e-'));
  for (const { id } of STARTERS) {
    const dir = join(workDir, id);
    const run = spawnSync(process.execPath, [join(ROOT, 'Builder', 'build.mjs'), `starter:${id}`, dir, '--strict'], { encoding: 'utf8' });
    assert.equal(run.status, 0, `build.mjs --strict failed for ${id}:\n${run.stdout}${run.stderr}`);
    const names = readdirSync(dir);
    sites.set(id, {
      dir,
      pages: names.filter((n) => n.endsWith('.html')).sort().map((file) => ({ file, path: join(dir, file) })),
      css: names.filter((n) => n.endsWith('.css')).map((file) => ({ file, path: join(dir, file) })),
    });
  }
  try {
    browser = await chromium.launch({ channel: 'chrome' });
    browserProblem = '';
  } catch (error) {
    browserProblem = `Chrome could not be launched via playwright-core (${String(error.message).split('\n')[0]})`;
  }
});

after(async () => {
  await browser?.close();
  if (workDir) rmSync(workDir, { recursive: true, force: true });
});

// ---------------------------------------------------------------- helpers

async function inspectPage(width, url) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  try {
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'load' });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    await page.evaluate(AXE_SOURCE);
    const axe = await page.evaluate((tags) => axe.run(document, { runOnly: { type: 'tag', values: tags } }), AXE_TAGS);
    return { overflow, violations: axe.violations };
  } finally {
    await context.close();
  }
}

const brief = (violations) => violations.map((v) => `${v.id} x${v.nodes.length}: ${v.nodes[0]?.target?.join(' ')}`);

function javaAvailable() {
  const r = spawnSync('java', ['-version'], { encoding: 'utf8' });
  return !r.error && r.status === 0;
}

function nu(files) {
  return spawnSync('java', ['-jar', VNU_JAR, '--errors-only', ...files], { encoding: 'utf8' });
}

const htmlValidate = new HtmlValidate({ extends: ['html-validate:recommended'] });

async function htmlProblems(html, name) {
  const report = await htmlValidate.validateString(html, name);
  return report.results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${name}:${m.line}:${m.column} ${m.ruleId}: ${m.message}`));
}

/** Minimal line diff (LCS) -> unified-diff-style change list, so a human can see what Prettier would rewrite. */
function lineDiff(a, b, limit = 24) {
  const x = a.split('\n');
  const y = b.split('\n');
  const lcs = Array.from({ length: x.length + 1 }, () => new Uint16Array(y.length + 1));
  for (let i = x.length - 1; i >= 0; i--) for (let j = y.length - 1; j >= 0; j--) lcs[i][j] = x[i] === y[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const changes = [];
  let i = 0;
  let j = 0;
  while (i < x.length || j < y.length) {
    if (i < x.length && j < y.length && x[i] === y[j]) {
      i++;
      j++;
    } else if (i < x.length && (j === y.length || lcs[i + 1][j] >= lcs[i][j + 1])) changes.push({ sign: '-', line: x[i], at: ++i });
    else changes.push({ sign: '+', line: y[j], at: ++j });
  }
  const removed = changes.filter((c) => c.sign === '-').map((c) => c.line.trim());
  const added = changes.filter((c) => c.sign === '+').map((c) => c.line.trim());
  const reindented = removed.filter((line) => added.includes(line)).length;
  return {
    changes: changes.length,
    summary: `${reindented} line(s) differ only in indentation, ${removed.length - reindented} removed and ${added.length - reindented} added lines are re-wrapped or re-spaced`,
    preview: changes.slice(0, limit).map((c) => `${c.sign} ${String(c.at).padStart(4)}: ${c.line}`),
  };
}

// ---------------------------------------------------------------- the starters

for (const { id } of STARTERS) {
  describe(`starter "${id}"`, () => {
    for (const width of WIDTHS) {
      test(`@${width}px: no horizontal overflow and no axe violations on any page`, async (t) => {
        if (!browser) return t.skip(browserProblem);
        const site = sites.get(id);
        const overflowing = [];
        const violations = [];
        for (const { file, path } of site.pages) {
          const result = await inspectPage(width, pathToFileURL(path).href);
          if (result.overflow !== 0) overflowing.push(`${file}: ${result.overflow}px`);
          for (const v of result.violations) violations.push({ file, v });
        }
        assert.deepEqual(overflowing, [], 'horizontal overflow');
        const expected = EXPECTED_AXE[id] ?? [];
        const seen = [...new Set(violations.map((x) => x.v.id))].sort();
        assert.deepEqual(seen, expected, `axe violations at ${width}px:\n${brief(violations.map((x) => x.v)).join('\n')}`);
      });
    }

    test('W3C Nu HTML validator reports no errors', async (t) => {
      if (!javaAvailable()) return t.skip('java is not installed');
      const site = sites.get(id);
      const run = nu(site.pages.map((p) => p.path));
      assert.equal(run.status, 0, `vnu exit ${run.status}\n${run.stdout}${run.stderr}`);
    });

    test('html-validate (recommended) reports no errors', async () => {
      const problems = [];
      for (const { file, path } of sites.get(id).pages) problems.push(...(await htmlProblems(readFileSync(path, 'utf8'), file)));
      assert.deepEqual(problems, []);
    });

    test('csstree finds no invalid property, value or at-rule in styles.css', () => {
      const { css } = sites.get(id);
      assert.ok(css.length >= 1, 'a stylesheet was exported');
      for (const { file, path } of css) {
        const problems = validateCss(readFileSync(path, 'utf8'), file).map((p) => `${p.line}:${p.column} ${p.message}`);
        assert.deepEqual(problems, [], file);
      }
    });

    test('styles.css is Prettier-clean at the width the generator targets (120 columns)', async () => {
      for (const { file, path } of sites.get(id).css) {
        const source = readFileSync(path, 'utf8');
        const formatted = await prettier.format(source, { parser: 'css', printWidth: 120 });
        const diff = lineDiff(source, formatted);
        assert.equal(source, formatted, `${id}/${file}: ${diff.changes} changed lines; ${diff.summary}\n${diff.preview.join('\n')}`);
      }
    });
  });
}

// ---------------------------------------------------------------- negative controls

describe('negative controls: the checkers do flag broken input, so green means something', () => {
  const BROKEN_PAGE = '<!DOCTYPE html>\n<html lang="en">\n<head><meta charset="utf-8"><title>Broken</title></head>\n<body>\n<main><h1>Broken</h1><img src="data:image/gif;base64,R0lGODlhAQABAAAAACw="><p><div>nested wrongly</div></p>\n<div id="a"></div><div id="a"></div></main>\n</body>\n</html>\n';

  test('axe flags an <img> without alt text', async (t) => {
    if (!browser) return t.skip(browserProblem);
    const path = join(workDir, 'broken.html');
    writeFileSync(path, BROKEN_PAGE);
    const { violations } = await inspectPage(390, pathToFileURL(path).href);
    assert.ok(violations.some((v) => v.id === 'image-alt'), `got: ${violations.map((v) => v.id).join(', ')}`);
  });

  test('the overflow check sees a page that is wider than the viewport', async (t) => {
    if (!browser) return t.skip(browserProblem);
    const path = join(workDir, 'wide.html');
    writeFileSync(path, '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>Wide</title></head><body><main><h1>Wide</h1><div style="width:1000px;height:10px;background:#000"></div></main></body></html>');
    const { overflow } = await inspectPage(320, pathToFileURL(path).href);
    assert.ok(overflow >= 600, `overflow ${overflow}px`);
  });

  test('csstree flags an unknown property and an invalid value', () => {
    const problems = validateCss('.a{colour:red;display:flexx}', 'broken.css');
    assert.ok(problems.length >= 2, JSON.stringify(problems.map((p) => p.message)));
    assert.ok(problems.some((p) => /colour/i.test(p.message) || /colour/.test(p.property ?? '')));
  });

  test('the Nu validator rejects invalid HTML (exit code is non-zero)', async (t) => {
    if (!javaAvailable()) return t.skip('java is not installed');
    const path = join(workDir, 'broken-nu.html');
    writeFileSync(path, BROKEN_PAGE);
    const run = nu([path]);
    assert.notEqual(run.status, 0);
    assert.match(run.stdout + run.stderr, /alt|Duplicate ID|not allowed as child/i);
  });

  test('html-validate reports errors for the same broken page', async () => {
    const problems = await htmlProblems(BROKEN_PAGE, 'broken.html');
    assert.ok(problems.some((p) => /no-dup-id|element-required-attributes|wcag\/h37|valid-id|element-permitted-content/.test(p)), problems.join('\n'));
  });

  test('Prettier would rewrite unformatted CSS, so a clean result is meaningful', async () => {
    assert.equal(await prettier.check('a{color:red}', { parser: 'css' }), false);
    assert.equal(await prettier.check('a {\n  color: red;\n}\n', { parser: 'css' }), true);
    const diff = lineDiff('a{color:red}\n', await prettier.format('a{color:red}\n', { parser: 'css' }));
    assert.ok(diff.changes > 0);
  });
});
