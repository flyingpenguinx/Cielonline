// Export the page through the editor's own Export button, unpack it with the independent unzipper, serve the files
// as a visitor would get them, and measure the result with the same capture code used on the real site.

import { createServer } from 'node:http';
import { readFileSync, existsSync, statSync, mkdirSync, rmSync } from 'node:fs';
import { join, extname, normalize } from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { unzip } from '../unzip.mjs';

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json' };
const here = fileURLToPath(new URL('..', import.meta.url));
const execFileAsync = promisify(execFile);

export async function publish(op, outDir, name, { widths = ['desktop', 'mobile'] } = {}) {
  const zip = join(outDir, `${name}.zip`);
  const site = join(outDir, `${name}-site`);
  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  await op.exportZip(zip);
  unzip(zip, site);
  return { site, captureDir: await measureSite(site, outDir, name), widths };
}

// Serve an exported site folder and capture it with the same code that measured the reference.
export async function measureSite(site, outDir, name) {
  const srv = createServer((req, res) => {
    let p = normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)).replace(/^([/\\])+/, '');
    let f = join(site, p || 'index.html');
    if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html');
    if (!existsSync(f)) return res.writeHead(404).end('not found');
    res.writeHead(200, { 'content-type': MIME[extname(f)] || 'application/octet-stream' }).end(readFileSync(f));
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${srv.address().port}/index.html`;
  try {
    // async on purpose: a sync child would freeze this process, and this process is the one serving the page
    await execFileAsync(process.execPath, [join(here, 'capture.mjs'), url, name, outDir], { env: { ...process.env, NOFONTS: '1' }, maxBuffer: 1 << 26 });
  } finally {
    srv.close();
  }
  return join(outDir, name);
}

export function compare(refDir, repDir, label = 'desktop', extra = []) {
  return execFileSync(process.execPath, [join(here, 'compare.mjs'), refDir, repDir, label, ...extra], { encoding: 'utf8', maxBuffer: 1 << 26 });
}
