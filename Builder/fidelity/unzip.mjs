// Extracts an exported site ZIP. Shares no code with core/zip.js (the writer), so a broken writer cannot hide itself.
//   node Builder/fidelity/unzip.mjs <site.zip> <destDir>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { inflateRawSync } from 'node:zlib';

export function unzip(zipPath, dest) {
  const b = readFileSync(zipPath);
  let eocd = b.length - 22;
  while (eocd >= 0 && b.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a ZIP file');
  const count = b.readUInt16LE(eocd + 10);
  let p = b.readUInt32LE(eocd + 16);
  const names = [];
  for (let i = 0; i < count; i++) {
    const method = b.readUInt16LE(p + 10);
    const size = b.readUInt32LE(p + 20);
    const nameLen = b.readUInt16LE(p + 28), extraLen = b.readUInt16LE(p + 30), commentLen = b.readUInt16LE(p + 32);
    const local = b.readUInt32LE(p + 42);
    const name = b.toString('utf8', p + 46, p + 46 + nameLen);
    const start = local + 30 + b.readUInt16LE(local + 26) + b.readUInt16LE(local + 28);
    const raw = b.subarray(start, start + size);
    const target = join(dest, name);
    mkdirSync(dirname(target), { recursive: true });
    if (!name.endsWith('/')) writeFileSync(target, method === 0 ? raw : inflateRawSync(raw));
    names.push(name);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return names;
}

if (process.argv[1]?.endsWith('unzip.mjs')) console.log(unzip(process.argv[2], process.argv[3]).join('\n'));
