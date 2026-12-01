// Re-measure an already exported replica without rebuilding it.
// Usage: REF=<reference capture dir> node Builder/fidelity/apple/remeasure.mjs <outDir> [replica-site-name] [--worst=N]

import { join } from 'node:path';
import { measureSite, compare } from './pipeline.mjs';

const [outDir, name = 'replica', ...extra] = process.argv.slice(2);
const ref = process.env.REF;
if (!outDir || !ref) {
  console.error('usage: REF=<reference dir> node remeasure.mjs <outDir> [name] [--worst=N]');
  process.exit(1);
}
const captureDir = await measureSite(join(outDir, `${name}-site`), outDir, name);
for (const label of ['desktop', 'mobile']) {
  console.log(`\n==== ${label} ====`);
  console.log(compare(ref, captureDir, label, extra));
}
