import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { compile } from '../core/compile.js';
import { crc32, dataUrlToBytes, zip } from '../core/zip.js';
import { sampleSite } from './helpers.js';

const utf8 = (s) => new TextEncoder().encode(s);

// Every byte value, so any text/binary mix-up (UTF-8 re-encoding, CRLF, truncation at NUL) shows up.
const BINARY = Uint8Array.from({ length: 1024 }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
const BINARY_DATA_URL = `data:application/octet-stream;base64,${Buffer.from(BINARY).toString('base64')}`;

// bsdtar on Windows converts names to the ANSI code page (cp1252 here), so the extraction test
// sticks to Latin-1 accents (still multi-byte in UTF-8); CJK/emoji are verified by readZip().
function sampleFiles({ wideNames = false } = {}) {
  const files = compile(sampleSite()).files;
  files.push(
    { path: 'assets/binary.bin', type: 'asset', mime: 'application/octet-stream', dataUrl: BINARY_DATA_URL },
    { path: 'päge-café & more.html', type: 'text', text: '<p>héllo – 日本語 ✓ 😀</p>\r\nsecond line\n' },
    { path: 'empty.txt', type: 'text', text: '' },
    { path: 'deep/er/nested/file.txt', type: 'text', text: 'nested' },
  );
  if (wideNames) files.push({ path: '日本語 ✓ 😀.html', type: 'text', text: 'wide' });
  return files;
}

function bsdtar() {
  try {
    return /bsdtar|libarchive/i.test(execFileSync('tar', ['--version'], { encoding: 'utf8' }));
  } catch {
    return false;
  }
}

function untar(archive, into) {
  const r = spawnSync('tar', ['-xf', archive, '-C', into], { encoding: 'utf8' });
  assert.equal(r.status, 0, `tar failed: ${r.stderr}`);
}

const scratch = [];
after(() => scratch.forEach((dir) => rmSync(dir, { recursive: true, force: true })));

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(dir, e.name)) : [join(dir, e.name)]));
}

/** Reads the central directory by hand: independent of the writer and of any unzip tool. */
function readZip(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = bytes.length - 22;
  assert.equal(view.getUint32(end, true), 0x06054b50, 'end-of-central-directory record is last');
  const count = view.getUint16(end + 10, true);
  let pos = view.getUint32(end + 16, true);
  const entries = [];
  for (let i = 0; i < count; i++) {
    assert.equal(view.getUint32(pos, true), 0x02014b50);
    const flags = view.getUint16(pos + 8, true);
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const size = view.getUint32(pos + 24, true);
    const nameLength = view.getUint16(pos + 28, true);
    const offset = view.getUint32(pos + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength));
    assert.equal(view.getUint32(offset, true), 0x04034b50, `local header of ${name}`);
    const localName = view.getUint16(offset + 26, true);
    const localExtra = view.getUint16(offset + 28, true);
    const start = offset + 30 + localName + localExtra;
    entries.push({ name, flags, method, crc, size, data: bytes.subarray(start, start + size) });
    pos += 46 + nameLength;
  }
  return entries;
}

describe('crc32', () => {
  test('matches the standard check value for "123456789"', () => {
    assert.equal(crc32(utf8('123456789')), 0xcbf43926);
  });

  test('empty input is 0, and the result is always an unsigned 32-bit integer', () => {
    assert.equal(crc32(new Uint8Array()), 0);
    for (const bytes of [BINARY, utf8('é'), Uint8Array.from([255, 255, 255, 255])]) {
      const value = crc32(bytes);
      assert.ok(Number.isInteger(value) && value >= 0 && value <= 0xffffffff);
    }
  });
});

describe('dataUrlToBytes', () => {
  test('decodes base64 binary exactly and percent-encoded text as UTF-8', () => {
    assert.deepEqual(dataUrlToBytes(BINARY_DATA_URL), BINARY);
    assert.deepEqual(dataUrlToBytes('data:text/plain;charset=utf-8,h%C3%A9llo%20%E2%9C%93'), utf8('héllo ✓'));
    assert.deepEqual(dataUrlToBytes('not a data url'), new Uint8Array());
  });
});

describe('zip', () => {
  test('two runs over the same files are byte-identical (no timestamps, stable order)', () => {
    const files = sampleFiles();
    assert.deepEqual(zip(files), zip(files));
    assert.deepEqual(zip(files), zip(structuredClone(files)));
  });

  test('the central directory lists every file, flags UTF-8 names, and its CRCs match the data', () => {
    const files = sampleFiles({ wideNames: true });
    const entries = readZip(zip(files));
    assert.deepEqual(entries.map((e) => e.name), files.map((f) => f.path));
    for (const [i, e] of entries.entries()) {
      const expected = files[i].type === 'asset' ? dataUrlToBytes(files[i].dataUrl) : utf8(files[i].text);
      assert.equal(e.method, 0, 'STORE');
      assert.equal(e.flags & 0x0800, 0x0800, `${e.name}: UTF-8 flag`);
      assert.equal(e.crc, crc32(expected), `${e.name}: crc`);
      assert.deepEqual(Buffer.from(e.data), Buffer.from(expected), e.name);
    }
  });

  test('leading slashes are stripped from entry names', () => {
    assert.deepEqual(readZip(zip([{ path: '/a/b.txt', type: 'text', text: 'x' }])).map((e) => e.name), ['a/b.txt']);
  });

  test('an empty file list still produces a valid empty archive', () => {
    assert.deepEqual(readZip(zip([])), []);
  });

  test('extracts with the OS tar (bsdtar): every file is byte-for-byte what the compiler produced', { skip: bsdtar() ? false : 'bsdtar not available' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'builder-zip-'));
    scratch.push(dir);
    const files = sampleFiles();
    const archive = join(dir, 'site.zip');
    const out = join(dir, 'out');
    mkdirSync(out);
    writeFileSync(archive, zip(files));
    untar(archive, out);

    const extracted = walk(out).map((p) => relative(out, p).replaceAll('\\', '/')).sort();
    assert.deepEqual(extracted, files.filter((f) => f.type === 'asset' || f.text !== undefined).map((f) => f.path).sort(), 'same set of files, nothing extra or missing');
    for (const f of files) {
      const expected = f.type === 'asset' ? Buffer.from(dataUrlToBytes(f.dataUrl)) : Buffer.from(f.text, 'utf8');
      const actual = readFileSync(join(out, ...f.path.split('/')));
      assert.ok(expected.equals(actual), `${f.path}: ${actual.length} bytes extracted, ${expected.length} expected`);
      assert.equal(statSync(join(out, ...f.path.split('/'))).size, expected.length);
    }
  });

  test('the decoded PNG asset in the real export is a genuine PNG after extraction', { skip: bsdtar() ? false : 'bsdtar not available' }, () => {
    const dir = mkdtempSync(join(tmpdir(), 'builder-zip-'));
    scratch.push(dir);
    writeFileSync(join(dir, 'site.zip'), zip(compile(sampleSite()).files));
    untar(join(dir, 'site.zip'), dir);
    const png = readFileSync(join(dir, 'assets', 'logo.png'));
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.ok(readFileSync(join(dir, 'index.html'), 'utf8').includes('src="assets/logo.png"'));
  });
});
