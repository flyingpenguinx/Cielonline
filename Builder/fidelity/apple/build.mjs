// Builds the Apple home page replica through the editor UI only (operator = real clicks and keystrokes).
//   node Builder/fidelity/apple/build.mjs <outDir> [phases]      phases: comma list, default "all"
// Reference values come from measurements of the live page (fidelity/capture.mjs). Copy that is long prose is
// replaced with placeholder text of similar length; media is a flat colour block.

import { launch } from '../operator.mjs';
import { kit } from './kit.mjs';
import { publish, compare } from './pipeline.mjs';
import { header, ribbon, heroTiles, promoGrid, carousel, footnotes, footer } from './spec.mjs';

const [outDir, phaseArg = 'all'] = process.argv.slice(2);
const phases = new Set(phaseArg.split(','));
const want = (p) => phases.has('all') || phases.has(p);

const op = await launch({ outDir, viewport: { width: 1600, height: 1000 } });
const k = kit(op);
const mark = {};
const lap = (name) => (mark[name] = { ops: op.ops.length, at: Date.now() });

try {
  await op.start('Blank page');
  await k.at('d');
  lap('setup');
  await op.site('Header with navigation');
  await op.site('Footer');
  await op.siteFont('body', '"SF Pro Text","SF Pro Icons","Helvetica Neue",Helvetica,Arial,sans-serif');
  await op.siteFont('heading', '"SF Pro Display","SF Pro Icons","Helvetica Neue",Helvetica,Arial,sans-serif');

  if (want('header')) {
    lap('header');
    await header(op, k);
  }
  if (want('ribbon')) {
    lap('ribbon');
    await op.none();
    await ribbon(op, k);
  }
  if (want('tiles')) {
    lap('tiles');
    await heroTiles(op, k);
  }
  if (want('grid')) {
    lap('grid');
    await op.none();
    await promoGrid(op, k);
  }
  if (want('carousel')) {
    lap('carousel');
    await op.none();
    await carousel(op, k);
  }
  if (want('notes')) {
    lap('notes');
    await footnotes(op, k);
  }
  if (want('footer')) {
    lap('footer');
    await footer(op, k);
  }
  lap('end');
} catch (e) {
  console.error('BUILD FAILED:', e.message);
  await op.page.screenshot({ path: `${outDir}/failure.png` }).catch(() => {});
  console.error(op.summary());
  await op.close();
  process.exit(1);
}

const phaseOps = Object.fromEntries(Object.entries(mark).slice(0, -1).map(([n, v], i, a) => [n, (a[i + 1]?.ops ?? mark.end.ops) - v.ops]));
console.log('ops per phase', JSON.stringify(phaseOps));
console.log('problems', op.problems);
let out;
try {
  console.log('issues the editor reports:', JSON.stringify(await op.issues(), null, 1));
  out = await publish(op, outDir, 'replica');
} catch (e) {
  console.error('PUBLISH FAILED:', e.message.split('\n')[0]);
  await op.page.screenshot({ path: `${outDir}/failure.png` }).catch(() => {});
  console.error('toasts/dialogs:', await op.page.locator('dialog[open], [role=alert], [role=status], .toast').allInnerTexts());
  await op.close();
  process.exit(1);
}
console.log(compare(process.env.REF, out.captureDir, 'desktop', ['--worst=14']));
console.log(compare(process.env.REF, out.captureDir, 'mobile', ['--worst=14']));
console.log(JSON.stringify(op.summary()));
await op.close();
