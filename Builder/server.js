// Static server for the builder. Serves only the app shell, app/ and core/ (never tests,
// scripts or dotfiles), refuses path traversal, and sends a strict Content-Security-Policy
// so nothing pasted into the canvas can phone home or run script inside the editor.

import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join, normalize, sep } from 'node:path';

const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 4174);
const host = process.env.HOST || '127.0.0.1';

const SHELL = 'webBuilder.html';
const SERVED_DIRS = ['app', 'core'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  "media-src 'self' data: blob: https:",
  "frame-src 'self' about: blob: data: https://www.youtube-nocookie.com https://player.vimeo.com",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
].join('; ');

const baseHeaders = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': CSP,
};

function send(response, status, body, headers = {}) {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...baseHeaders, ...headers });
  response.end(body);
}

/** Maps a URL path to a file inside the served tree, or null if it is not allowed. */
export function resolveRequestPath(pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  if (decoded === '/' || decoded === `/${SHELL}`) return join(root, SHELL);
  const relative = normalize(decoded).replace(/^[/\\]+/, '');
  const [top] = relative.split(/[/\\]/);
  if (!SERVED_DIRS.includes(top)) return null;
  const full = join(root, relative);
  return full.startsWith(join(root, top) + sep) ? full : null;
}

const server = createServer(async (request, response) => {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    send(response, 405, 'Method Not Allowed', { Allow: 'GET, HEAD' });
    return;
  }
  const url = new URL(request.url || '/', `http://${request.headers.host || `${host}:${port}`}`);
  if (url.pathname === '/favicon.ico') {
    response.writeHead(204, baseHeaders);
    response.end();
    return;
  }
  const file = resolveRequestPath(url.pathname);
  const type = file && MIME[extname(file).toLowerCase()];
  if (!file || !type) {
    send(response, 404, 'Not Found');
    return;
  }
  try {
    if (!(await stat(file)).isFile()) throw Object.assign(new Error('Not a file'), { code: 'ENOENT' });
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type': type, ...baseHeaders });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch (error) {
    if (error.code === 'ENOENT') send(response, 404, 'Not Found');
    else {
      console.error(error);
      send(response, 500, 'Unable to read file');
    }
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Try: $env:PORT=${port + 1}; npm.cmd run builder`);
    process.exit(1);
  }
  throw error;
});

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  server.listen(port, host, () => {
    console.log(`Cielonline Builder running at http://${host}:${port}`);
    console.log('Press Ctrl+C to stop.');
  });
}

export { server, port, host };
