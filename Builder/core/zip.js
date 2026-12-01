// Minimal ZIP writer (STORE method, no compression). Dependency-free so the same code
// runs in the browser, in Node and in the CLI. Output is deterministic: a fixed DOS
// timestamp means the same project always produces byte-identical archives.

const encoder = new TextEncoder();

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes) {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

export function dataUrlToBytes(dataUrl) {
  const m = /^data:[^,]*?(;base64)?,(.*)$/s.exec(dataUrl);
  if (!m) return new Uint8Array();
  if (m[1]) {
    const bin = atob(m[2]);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  return encoder.encode(decodeURIComponent(m[2]));
}

/** @param {{path:string,type:'text'|'asset',text?:string,dataUrl?:string}[]} files */
export function filesToBytes(files) {
  return files.map((f) => ({
    path: f.path.replace(/^\/+/, ''),
    bytes: f.type === 'asset' ? dataUrlToBytes(f.dataUrl || '') : encoder.encode(f.text ?? ''),
  }));
}

const DOS_TIME = 0; // 00:00:00
const DOS_DATE = (0 << 9) | (1 << 5) | 1; // 1980-01-01

/** @returns {Uint8Array} */
export function zip(files) {
  const entries = filesToBytes(files).map((e) => ({ ...e, name: encoder.encode(e.path), crc: crc32(e.bytes), offset: 0 }));
  let size = 22;
  for (const e of entries) size += 30 + e.name.length + e.bytes.length + 46 + e.name.length;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  let pos = 0;
  const u16 = (v) => {
    view.setUint16(pos, v, true);
    pos += 2;
  };
  const u32 = (v) => {
    view.setUint32(pos, v >>> 0, true);
    pos += 4;
  };
  const put = (bytes) => {
    out.set(bytes, pos);
    pos += bytes.length;
  };

  for (const e of entries) {
    e.offset = pos;
    u32(0x04034b50);
    u16(20);
    u16(0x0800); // UTF-8 names
    u16(0); // STORE
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(e.crc);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(e.name.length);
    u16(0);
    put(e.name);
    put(e.bytes);
  }
  const centralStart = pos;
  for (const e of entries) {
    u32(0x02014b50);
    u16(20);
    u16(20);
    u16(0x0800);
    u16(0);
    u16(DOS_TIME);
    u16(DOS_DATE);
    u32(e.crc);
    u32(e.bytes.length);
    u32(e.bytes.length);
    u16(e.name.length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(e.offset);
    put(e.name);
  }
  const centralSize = pos - centralStart;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(entries.length);
  u16(entries.length);
  u32(centralSize);
  u32(centralStart);
  u16(0);
  return out;
}
