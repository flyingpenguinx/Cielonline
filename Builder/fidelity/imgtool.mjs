// Image helpers that run inside real Chrome (no image libraries needed).
//   node Builder/fidelity/imgtool.mjs crop <in.png> <out.png> <x> <y> <w> <h> [scale]
//   node Builder/fidelity/imgtool.mjs diff <a.png> <b.png> <diff.png> [mask.json]  -> prints mismatch ratio per 300px band; mask.json is a list of {x,y,w,h} to leave out (image regions)

import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const [cmd, ...a] = process.argv.slice(2);
const b64 = (p) => `data:image/png;base64,${readFileSync(p).toString('base64')}`;
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();

if (cmd === 'crop') {
  const [inp, outp, x, y, w, h, scale = 1] = a;
  const url = await page.evaluate(
    async ([src, x, y, w, h, s]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = Math.round(w * s);
      c.height = Math.round(h * s);
      const g = c.getContext('2d');
      g.imageSmoothingQuality = 'high';
      g.drawImage(img, x, y, w, h, 0, 0, c.width, c.height);
      return c.toDataURL('image/png');
    },
    [b64(inp), +x, +y, +w, +h, +scale],
  );
  writeFileSync(outp, Buffer.from(url.split(',')[1], 'base64'));
} else if (cmd === 'pick') {
  // eyedropper: node imgtool.mjs pick <in.png> x,y x,y ...
  const pts = a.slice(1).map((s) => s.split(',').map(Number));
  const res = await page.evaluate(
    async ([src, pts]) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0);
      return pts.map(([x, y]) => {
        const d = g.getImageData(x, y, 1, 1).data;
        return `(${x},${y}) rgb(${d[0]}, ${d[1]}, ${d[2]})`;
      });
    },
    [b64(a[0]), pts],
  );
  console.log(res.join('\n'));
} else if (cmd === 'diff') {
  const [pa, pb, outp, maskFile] = a;
  const mask = maskFile ? JSON.parse(readFileSync(maskFile, 'utf8')) : [];
  const res = await page.evaluate(
    async ([sa, sb, mask]) => {
      const load = async (s) => { const i = new Image(); i.src = s; await i.decode(); return i; };
      const [A, B] = await Promise.all([load(sa), load(sb)]);
      const W = Math.max(A.width, B.width), H = Math.max(A.height, B.height);
      const get = (img) => {
        const c = document.createElement('canvas'); c.width = W; c.height = H;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.fillStyle = '#ff00ff'; g.fillRect(0, 0, W, H); g.drawImage(img, 0, 0);
        g.fillStyle = '#00ff00';
        for (const m of mask) g.fillRect(m.x, m.y, m.w, m.h);
        return g.getImageData(0, 0, W, H);
      };
      const da = get(A), db = get(B);
      const out = new ImageData(W, H);
      const bands = [];
      let band = 0, bad = 0, total = 0, masked = 0;
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const i = (y * W + x) * 4;
          if (da.data[i] === 0 && da.data[i + 1] === 255 && da.data[i + 2] === 0) { masked++; out.data[i] = 200; out.data[i + 1] = 230; out.data[i + 2] = 200; out.data[i + 3] = 255; continue; }
          const d = Math.abs(da.data[i] - db.data[i]) + Math.abs(da.data[i + 1] - db.data[i + 1]) + Math.abs(da.data[i + 2] - db.data[i + 2]);
          const wrong = d > 48;
          if (wrong) { bad++; band++; out.data[i] = 255; out.data[i + 1] = 0; out.data[i + 2] = 0; out.data[i + 3] = 255; }
          else { const g = (da.data[i] + da.data[i + 1] + da.data[i + 2]) / 3; out.data[i] = out.data[i + 1] = out.data[i + 2] = 255 - (255 - g) * 0.25; out.data[i + 3] = 255; }
          total++;
        }
        if ((y + 1) % 300 === 0 || y === H - 1) { bands.push(+(band / (W * (((y % 300) || 299) + 1))).toFixed(3)); band = 0; }
      }
      const c = document.createElement('canvas'); c.width = W; c.height = H; c.getContext('2d').putImageData(out, 0, 0);
      return { url: c.toDataURL('image/png'), mismatch: +(bad / Math.max(1, total)).toFixed(4), maskedShare: +(masked / (W * H)).toFixed(3), sizeA: [A.width, A.height], sizeB: [B.width, B.height], bands };
    },
    [b64(pa), b64(pb), mask],
  );
  writeFileSync(outp, Buffer.from(res.url.split(',')[1], 'base64'));
  console.log(JSON.stringify({ mismatch: res.mismatch, maskedShare: res.maskedShare, sizeA: res.sizeA, sizeB: res.sizeB, bandsPer300px: res.bands }));
} else {
  console.error('commands: crop | diff');
}
await browser.close();
