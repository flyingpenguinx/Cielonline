// Reads a capture like browser devtools would: look up what a real site set on an element.
//   node Builder/fidelity/ref.mjs <captureDir/site> <desktop|mobile> find "<text>"     elements whose own text contains it
//   node Builder/fidelity/ref.mjs <captureDir/site> <desktop|mobile> band <y0> <y1> [minArea]   boxes in a vertical band
//   node Builder/fidelity/ref.mjs <captureDir/site> <desktop|mobile> media             images / video / svg rectangles

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, label, cmd, a, b, c] = process.argv.slice(2);
const els = JSON.parse(readFileSync(join(dir, `${label}.elements.json`), 'utf8'));
const brief = !!process.env.BRIEF;
const show = (e) => {
  const { tag, cls, text, x, y, w, h, depth, ...style } = e;
  const s = Object.entries(style).map(([k, v]) => `${k}:${v}`).join('; ');
  const pad = '  '.repeat(Math.min(depth, 12));
  return `${pad}${tag}${cls ? '.' + cls.split(' ')[0] : ''} [${x},${y} ${w}x${h}]${text ? ` "${text}"` : ''}${brief ? '' : `\n${pad}   ${s}`}`;
};

if (cmd === 'find') {
  for (const e of els.filter((e) => e.text.toLowerCase().includes(String(a).toLowerCase())).slice(0, 12)) console.log(show(e));
} else if (cmd === 'band') {
  const y0 = +a, y1 = +b, minArea = +(c || 0);
  for (const e of els.filter((e) => e.y < y1 && e.y + e.h > y0 && e.w * e.h >= minArea)) console.log(show(e));
} else if (cmd === 'media') {
  for (const m of JSON.parse(readFileSync(join(dir, `${label}.media.json`), 'utf8'))) console.log(`${m.tag} [${m.x},${m.y} ${m.w}x${m.h}]`);
} else console.error('commands: find | band | media');
