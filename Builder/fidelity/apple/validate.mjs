// Independent checks on an exported site folder: the W3C validator, html-validate, axe at both widths,
// horizontal overflow, Prettier, and a count of how the CSS is organised. Nothing here uses the builder's code.
//   node Builder/fidelity/apple/validate.mjs <site folder>
import { readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { HtmlValidate } from 'html-validate';
import prettier from 'prettier';
import axeCore from 'axe-core';

const dir = process.argv[2];
const html = readFileSync(join(dir, 'index.html'), 'utf8');
const css = readdirSync(dir).filter((f) => f.endsWith('.css')).map((f) => [f, readFileSync(join(dir, f), 'utf8')]);
const report = {};

report.files = readdirSync(dir);
report.htmlBytes = html.length;
report.cssBytes = css.reduce((n, [, c]) => n + c.length, 0);

const hv = await new HtmlValidate({ extends: ['html-validate:recommended'] }).validateString(html, 'index.html');
report.htmlValidate = hv.results.flatMap((r) => r.messages.map((m) => `${m.ruleId}: ${m.message}`));

try {
  const jar = join(process.cwd(), 'node_modules', 'vnu-jar', 'build', 'dist', 'vnu.jar');
  execFileSync('java', ['-jar', jar, '--errors-only', join(dir, 'index.html')], { stdio: 'pipe' });
  report.vnu = [];
} catch (e) {
  report.vnu = String(e.stderr || e.message).split('\n').filter(Boolean).slice(0, 12);
}

report.prettier = {};
for (const [name, source] of [['index.html', html], ...css]) {
  report.prettier[name] = await prettier.check(source, { parser: name.endsWith('.css') ? 'css' : 'html', printWidth: 120 });
}

const allCss = css.map(([, c]) => c).join('\n');
const classes = [...html.matchAll(/class="([^"]+)"/g)].flatMap((m) => m[1].split(/\s+/));
const counts = new Map();
for (const c of classes) counts.set(c, (counts.get(c) || 0) + 1);
report.classes = {
  distinct: counts.size,
  usedMoreThanOnce: [...counts.values()].filter((n) => n > 1).length,
  mostReused: [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([c, n]) => `${c} x${n}`),
};
report.css = {
  layers: [...new Set([...allCss.matchAll(/@layer ([\w, ]+)/g)].map((m) => m[1]))],
  mediaQueries: [...new Set([...allCss.matchAll(/@media[^{]+/g)].map((m) => m[0].trim()))],
  important: (allCss.match(/!important/g) || []).length,
  inlineStyleAttributes: (html.match(/ style="/g) || []).length,
  scripts: (html.match(/<script/g) || []).length,
};

const browser = await chromium.launch({ channel: 'chrome' });
report.axe = {};
for (const width of [390, 1440]) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  await page.goto(pathToFileURL(join(dir, 'index.html')).href);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  await page.evaluate(axeCore.source);
  const result = await page.evaluate(() => axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa', 'best-practice'] } }));
  report.axe[width] = { overflow, violations: result.violations.map((v) => `${v.id} (${v.nodes.length}): ${v.help}`) };
  await page.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 2));
