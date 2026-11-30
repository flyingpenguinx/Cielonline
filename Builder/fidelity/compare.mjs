// Judges a replica against a reference capture with measurements that the builder never sees.
//   node Builder/fidelity/compare.mjs <refDir> <replicaDir> [desktop|mobile] [--worst N]
// Both directories come from capture.mjs, so the replica is measured by exactly the same code as the
// real site: its exported files are loaded in Chrome and every text box is read from the rendered page.

import { readFileSync, existsSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const worstN = +(process.argv.find((a) => a.startsWith('--worst='))?.split('=')[1] || 12);
const [refDir, repDir, label = 'desktop'] = args;
const read = (d, f) => JSON.parse(readFileSync(join(d, `${label}.${f}.json`), 'utf8'));
const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '').slice(0, 28);
const px = (v) => parseFloat(v);
const med = (a) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
const pct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : 'n/a');

const ref = read(refDir, 'text').filter((t) => norm(t.text));
const rep = read(repDir, 'text').filter((t) => norm(t.text));
const width = label === 'mobile' ? 390 : 1440;

// pair the k-th occurrence of a string in the reference with the k-th occurrence in the replica
const bucket = (list) => {
  const m = new Map();
  for (const t of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) (m.get(norm(t.text)) || m.set(norm(t.text), []).get(norm(t.text))).push(t);
  return m;
};
const R = bucket(ref), P = bucket(rep);
const pairs = [];
const usedRef = new Set(), usedRep = new Set();
for (const [k, list] of R) list.forEach((t, i) => {
  const mate = P.get(k)?.[i];
  if (mate) (pairs.push([t, mate]), usedRef.add(t), usedRep.add(mate));
});
const byText = pairs.length;

// Placeholder copy (long prose is not copied) cannot match by text: pair what is left by type signature
// (font size + weight), in reading order, so its position and typography are still judged.
const left = (list, used) => {
  const m = new Map();
  for (const t of [...list].sort((a, b) => a.y - b.y || a.x - b.x)) if (!used.has(t)) (m.get(`${t.size}|${t.weight}`) || m.set(`${t.size}|${t.weight}`, []).get(`${t.size}|${t.weight}`)).push(t);
  return m;
};
const LR = left(ref, usedRef), LP = left(rep, usedRep);
for (const [k, list] of LR) list.forEach((t, i) => LP.get(k)?.[i] && (pairs.push([t, LP.get(k)[i]]), usedRef.add(t), usedRep.add(LP.get(k)[i])));
const missing = ref.length - usedRef.size;

const dx = pairs.map(([a, b]) => Math.abs(a.x - b.x));
const dy = pairs.map(([a, b]) => Math.abs(a.y - b.y));
const dw = pairs.map(([a, b]) => Math.abs(a.w - b.w));
const dh = pairs.map(([a, b]) => Math.abs(a.h - b.h));
const within = (arr, t) => arr.filter((v) => v <= t).length;
const same = (f) => pairs.filter(([a, b]) => f(a, b)).length;
const inView = pairs.filter(([a]) => a.x >= 0 && a.x < width);

const sizeOk = same((a, b) => Math.abs(px(a.size) - px(b.size)) < 0.6);
const weightOk = same((a, b) => a.weight === b.weight);
const colourOk = same((a, b) => a.color === b.color);
const lsOk = same((a, b) => Math.abs((px(a.ls) || 0) - (px(b.ls) || 0)) < 0.06);
const lhOk = same((a, b) => Math.abs((px(a.lh) || 0) - (px(b.lh) || 0)) < 1);

const refSum = JSON.parse(readFileSync(join(refDir, 'summary.json'), 'utf8')).widths?.[label];
const repSum = JSON.parse(readFileSync(join(repDir, 'summary.json'), 'utf8')).widths?.[label];

const out = {
  label,
  pageHeight: { reference: refSum?.pageHeight, replica: repSum?.pageHeight },
  textBoxes: { reference: ref.length, replica: rep.length, pairedByText: byText, pairedByTypeAndOrder: pairs.length - byText, unpaired: missing },
  position: {
    medianOffset: { x: med(dx), y: med(dy) },
    within2px: `x ${pct(within(dx, 2), pairs.length)}  y ${pct(within(dy, 2), pairs.length)}`,
    within8px: `x ${pct(within(dx, 8), pairs.length)}  y ${pct(within(dy, 8), pairs.length)}`,
  },
  boxSize: { within2pxWidth: pct(within(dw, 2), pairs.length), within2pxHeight: pct(within(dh, 2), pairs.length) },
  typography: { fontSizeExact: pct(sizeOk, pairs.length), weightExact: pct(weightOk, pairs.length), colourExact: pct(colourOk, pairs.length), letterSpacingExact: pct(lsOk, pairs.length), lineHeightExact: pct(lhOk, pairs.length) },
  visibleBoxesMatched: inView.length,
};

// pixels, with the reference's photos / video / vector art masked out in both images
const shot = (d) => join(d, `${label}.png`);
const mediaFile = join(refDir, `${label}.media.json`);
if (existsSync(shot(refDir)) && existsSync(shot(repDir))) {
  const here = dirname(fileURLToPath(import.meta.url));
  const diffPng = join(repDir, `${label}.diff.png`);
  try {
    const r = execFileSync(process.execPath, [join(here, 'imgtool.mjs'), 'diff', shot(refDir), shot(repDir), diffPng, mediaFile], { encoding: 'utf8' });
    out.pixels = JSON.parse(r.trim().split('\n').pop());
    out.pixels.diffImage = diffPng;
  } catch (e) {
    out.pixels = { error: String(e.message).slice(0, 200) };
  }
}
console.log(JSON.stringify(out, null, 2));

const worst = pairs.map(([a, b]) => ({ text: a.text.slice(0, 34), ref: `${a.x},${a.y} ${a.w}x${a.h} ${a.size}/${a.weight}`, rep: `${b.x},${b.y} ${b.w}x${b.h} ${b.size}/${b.weight}`, off: Math.abs(a.x - b.x) + Math.abs(a.y - b.y) })).sort((a, b) => b.off - a.off).slice(0, worstN);
console.log(`\nlargest offsets (${worstN}):`);
for (const w of worst) console.log(`${String(w.off).padStart(5)}  ${w.text.padEnd(36)} ref ${w.ref.padEnd(26)} replica ${w.rep}`);
const lost = ref.filter((t) => !usedRef.has(t)).slice(0, 10);
if (lost.length) console.log(`\nreference boxes with no partner in the replica (first 10): ${lost.map((t) => JSON.stringify(t.text.slice(0, 30)) + `@${t.x},${t.y}`).join(', ')}`);
