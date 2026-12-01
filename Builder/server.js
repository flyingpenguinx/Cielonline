import { createServer } from 'node:http';
<<<<<<< Updated upstream
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
=======
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { LIMITS, normalizeNotebook, notebookToMarkdown } from './core/notes.js';
>>>>>>> Stashed changes

const __dirname = dirname(fileURLToPath(import.meta.url));
const builderFile = join(__dirname, 'webBuilder.html');
const port = Number(process.env.PORT || 4174);
const host = process.env.HOST || '127.0.0.1';

<<<<<<< Updated upstream
const server = createServer(async (request, response) => {
  const requestUrl = new URL(request.url || '/', `http://${request.headers.host || `${host}:${port}`}`);

=======
const SHELL = 'webBuilder.html';
const SERVED_DIRS = ['app', 'core'];
const FEEDBACK_PATH = '/__feedback';
const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// Read per request so a test (or a second copy of the builder) can point the notes somewhere else.
const feedbackDir = () => process.env.BUILDER_FEEDBACK_DIR || join(root, 'feedback');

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

const hostnameOf = (value) => {
  try {
    return new URL(`http://${value}`).hostname;
  } catch {
    return '';
  }
};

function sameOrigin(origin, hostHeader) {
  try {
    return new URL(origin).host === hostHeader;
  } catch {
    return false;
  }
}

function readBody(request, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) reject(Object.assign(new Error('Too large'), { status: 413 }));
      else chunks.push(chunk);
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

/**
 * Field notes: the editor posts its notebook here so it lands in a folder the next round of work can read.
 * Only this machine's own page may write: the Host must be a loopback name (stops DNS rebinding), any Origin
 * must be this same host, and a custom header is required (which makes a foreign page's request a CORS
 * preflight that this server never answers). The body is rebuilt by normalizeNotebook and the file name comes
 * from a validated id, so nothing the client sends can choose where, or what, is written.
 */
async function saveFeedback(request, response) {
  const hostHeader = request.headers.host || '';
  const origin = request.headers.origin;
  if (!LOCAL_HOSTS.has(hostnameOf(hostHeader))) return send(response, 403, 'Forbidden');
  if (origin !== undefined && !sameOrigin(origin, hostHeader)) return send(response, 403, 'Forbidden');
  if (request.headers['x-builder-notes'] !== '1') return send(response, 403, 'Forbidden');
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] || '')) return send(response, 415, 'Send application/json');
  const tooLarge = () => send(response, 413, 'Too large', { Connection: 'close' });
  if (Number(request.headers['content-length'] || 0) > LIMITS.body) return tooLarge();

  let notebook;
  try {
    notebook = normalizeNotebook(JSON.parse(await readBody(request, LIMITS.body)));
  } catch (error) {
    return error.status === 413 ? tooLarge() : send(response, 400, 'Not valid JSON');
  }
  if (!notebook) return send(response, 400, 'Not a field-notes notebook');

  const dir = feedbackDir();
  try {
    await mkdir(dir, { recursive: true });
    await writeFile(join(dir, `${notebook.id}.json`), `${JSON.stringify(notebook, null, 2)}\n`);
    await writeFile(join(dir, `${notebook.id}.md`), notebookToMarkdown(notebook));
  } catch (error) {
    console.error(error);
    return send(response, 500, 'Unable to write the notes');
  }
  const shown = process.env.BUILDER_FEEDBACK_DIR ? dir : 'Builder/feedback';
  return send(response, 200, JSON.stringify({ ok: true, id: notebook.id, dir: shown, file: `${notebook.id}.md` }), { 'Content-Type': 'application/json; charset=utf-8' });
}

const server = createServer(async (request, response) => {
  if (request.method === 'POST' && (request.url || '').split('?')[0] === FEEDBACK_PATH) {
    await saveFeedback(request, response);
    return;
  }
>>>>>>> Stashed changes
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, {
      Allow: 'GET, HEAD',
      'Content-Type': 'text/plain; charset=utf-8',
    });
    response.end('Method Not Allowed');
    return;
  }

  if (requestUrl.pathname === '/favicon.ico') {
    response.writeHead(204);
    response.end();
    return;
  }

  if (requestUrl.pathname !== '/' && requestUrl.pathname !== '/webBuilder.html') {
    response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Not Found');
    return;
  }

  try {
    const html = await readFile(builderFile);
    response.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
    });

    if (request.method === 'HEAD') {
      response.end();
      return;
    }

    response.end(html);
  } catch (error) {
    console.error(error);
    response.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    response.end('Unable to load webBuilder.html');
  }
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${port} is already in use. Try: $env:PORT=${port + 1}; npm.cmd run builder`);
    process.exit(1);
  }

  throw error;
});

server.listen(port, host, () => {
  console.log(`Web builder server running at http://${host}:${port}`);
  console.log('Press Ctrl+C to stop.');
});
