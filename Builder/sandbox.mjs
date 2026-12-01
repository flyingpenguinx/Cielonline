// A self-contained place to test the builder: starts the builder's server on a free port and opens it in
// its own browser window with its own profile, so test projects, saved palettes and parts, and Field
// notes never mix with your everyday browser (and a clean slate is one flag away).
//
//   npm run builder:sandbox                start and open the window
//   npm run builder:sandbox -- --reset     wipe the sandbox profile first (a clean slate)
//   npm run builder:sandbox -- --no-open   only start the server and print the address
//   npm run builder:sandbox -- --port=5000 try this port first
//
// The browser profile lives outside the repository, so it is not synced or committed.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, stat } from 'node:fs/promises';
import { createServer } from 'node:net';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { host, server } from './server.js';

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const option = (name) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

export function sandboxDir(env = process.env, platform = process.platform) {
  if (env.BUILDER_SANDBOX_DIR) return env.BUILDER_SANDBOX_DIR;
  const base = platform === 'win32' ? env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local') : platform === 'darwin' ? join(homedir(), 'Library', 'Application Support') : env.XDG_DATA_HOME || join(homedir(), '.local', 'share');
  return join(base, 'Cielonline', 'builder-sandbox');
}

/** The first Chromium browser found in the usual places, or null. */
export function findBrowser(env = process.env, platform = process.platform, exists = existsSync) {
  const win = [
    ['Chrome', join(env.PROGRAMFILES || 'C:\\Program Files', 'Google', 'Chrome', 'Application', 'chrome.exe')],
    ['Chrome', join(env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Google', 'Chrome', 'Application', 'chrome.exe')],
    ['Chrome', join(env.LOCALAPPDATA || '', 'Google', 'Chrome', 'Application', 'chrome.exe')],
    ['Edge', join(env['PROGRAMFILES(X86)'] || 'C:\\Program Files (x86)', 'Microsoft', 'Edge', 'Application', 'msedge.exe')],
    ['Edge', join(env.PROGRAMFILES || 'C:\\Program Files', 'Microsoft', 'Edge', 'Application', 'msedge.exe')],
  ];
  const mac = [
    ['Chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
    ['Edge', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'],
  ];
  const linux = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge'].flatMap((bin) =>
    (env.PATH || '').split(':').filter(Boolean).map((dir) => [bin.includes('edge') ? 'Edge' : bin.includes('chromium') ? 'Chromium' : 'Chrome', join(dir, bin)]),
  );
  const hit = (platform === 'win32' ? win : platform === 'darwin' ? mac : linux).find(([, path]) => exists(path));
  return hit ? { name: hit[0], path: hit[1] } : null;
}

function isFree(port) {
  return new Promise((resolve) => {
    const probe = createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, host);
  });
}

async function freePort(first) {
  for (let port = first; port < first + 40; port++) if (await isFree(port)) return port;
  throw new Error(`No free port between ${first} and ${first + 39}`);
}

async function notesWritten() {
  const dir = process.env.BUILDER_FEEDBACK_DIR || join(here, 'feedback');
  try {
    const names = (await readdir(dir)).filter((n) => n.endsWith('.md'));
    const dated = await Promise.all(names.map(async (n) => [n, (await stat(join(dir, n))).mtimeMs]));
    return { dir, newest: dated.sort((a, b) => b[1] - a[1]).map(([n]) => n)[0] || null };
  } catch {
    return { dir, newest: null };
  }
}

async function main() {
  const profile = join(sandboxDir(), 'profile');
  if (flag('reset')) {
    await rm(profile, { recursive: true, force: true });
    console.log('Sandbox profile wiped: you are starting from a clean slate.');
  }
  await mkdir(profile, { recursive: true });

  const port = await freePort(Number(option('port')) || Number(process.env.PORT) || 4174);
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });
  const url = `http://${host}:${port}/`;
  const browser = flag('no-open') ? null : findBrowser();

  console.log('\nCielonline Builder sandbox');
  console.log(`  Address   ${url}`);
  console.log(`  Profile   ${profile}${browser ? `  (${browser.name}, separate from your everyday browser)` : ''}`);
  console.log('  Notes     press N in the editor; they are saved to Builder/feedback/');
  console.log('  Stop      Ctrl+C here' + (browser ? ', or just close the sandbox window' : ''));

  const stop = async () => {
    await new Promise((resolve) => server.close(resolve));
    const { dir, newest } = await notesWritten();
    console.log(newest ? `\nYour latest notes: ${join(dir, newest)}` : '\nNo notes were saved this time.');
    process.exit(0);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);

  if (!browser) {
    console.log(flag('no-open') ? '\nOpen the address above in any browser.' : '\nNo Chrome or Edge found, so open the address above in a browser of your choice.');
    return;
  }
  const opened = Date.now();
  const child = spawn(browser.path, [`--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--new-window', '--window-size=1500,950', url], { stdio: 'ignore' });
  child.on('error', () => console.log('\nCould not start the browser. Open the address above yourself.'));
  // A browser that hands the window to one that is already running exits at once; only a real close ends the sandbox.
  child.on('exit', () => Date.now() - opened > 4000 && stop());
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error.message);
    process.exit(1);
  });
}
