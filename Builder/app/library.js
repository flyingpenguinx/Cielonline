// The user's own library: palettes and parts they saved, kept in the browser (IndexedDB) and shared
// by every project on this origin. It is a separate database from the projects so that neither can
// damage the other, and the in-memory copy lets the rest of the editor read it synchronously.
// If the browser refuses storage (private windows), the library still works until the tab closes.

import { buildKit, mergeById, normalizePalette, normalizePart, parseKit } from '../core/kit.js';
import { slugify } from '../core/sanitize.js';
import { download, pickFile, toast } from './dom.js';

const DB = 'cielonline-builder-library';
const KINDS = ['palettes', 'parts'];

const cache = { palettes: [], parts: [] };
const listeners = new Set();
let loading = null;
let stored = true;

const emit = (kind) => listeners.forEach((fn) => fn(kind));
const newestFirst = (list) => list.sort((a, b) => b.saved - a.saved);

function open() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('IndexedDB is not available'));
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => KINDS.forEach((k) => req.result.createObjectStore(k, { keyPath: 'id' }));
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('The library is open in another window that has not updated yet.'));
  });
}

async function run(kind, mode, fn) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(kind, mode);
    const result = fn(t.objectStore(kind));
    t.oncomplete = () => {
      db.close();
      resolve(result?.result);
    };
    t.onerror = t.onabort = () => {
      db.close();
      reject(t.error);
    };
  });
}

/** Reads the saved library once; later calls return the same promise. */
export function loadLibrary() {
  loading ||= (async () => {
    try {
      const [palettes, parts] = await Promise.all(KINDS.map((k) => run(k, 'readonly', (s) => s.getAll())));
      cache.palettes = newestFirst((palettes || []).map(normalizePalette).filter(Boolean));
      cache.parts = newestFirst((parts || []).map(normalizePart).filter(Boolean));
    } catch {
      stored = false;
    }
    emit('loaded');
  })();
  return loading;
}

export const onLibrary = (fn) => {
  listeners.add(fn);
  return () => listeners.delete(fn);
};

/** False when the browser would not give us storage: saved items last only until the tab closes. */
export const isStored = () => stored;
export const listParts = () => cache.parts;
export const listPalettes = () => cache.palettes;
export const getPart = (id) => cache.parts.find((p) => p.id === id) || null;
export const getPalette = (id) => cache.palettes.find((p) => p.id === id) || null;

async function write(kind, items) {
  const next = mergeById(cache[kind], items);
  cache[kind] = next;
  emit(kind);
  try {
    await Promise.all(items.map((item) => run(kind, 'readwrite', (s) => s.put(item))));
    return { ok: true };
  } catch (error) {
    stored = false;
    emit(kind);
    return { ok: false, error: error?.name === 'QuotaExceededError' ? 'The browser has no room left to save this. Remove something from your library first.' : 'Your browser would not save this, so it will be gone when you close the tab.' };
  }
}

async function remove(kind, id) {
  cache[kind] = cache[kind].filter((x) => x.id !== id);
  emit(kind);
  try {
    await run(kind, 'readwrite', (s) => s.delete(id));
  } catch {
    stored = false;
  }
}

export const savePart = (part) => write('parts', [part]);
export const savePalette = (palette) => write('palettes', [palette]);
export const deletePart = (id) => remove('parts', id);
export const deletePalette = (id) => remove('palettes', id);

export function renamePart(id, name, category) {
  const part = getPart(id);
  if (!part) return Promise.resolve({ ok: false, error: 'That part no longer exists.' });
  return savePart({ ...part, name: name.trim() || part.name, category: category ?? part.category });
}

export const renamePalette = (id, name) => {
  const palette = getPalette(id);
  return palette ? savePalette({ ...palette, name: name.trim() || palette.name }) : Promise.resolve({ ok: false });
};

/** Adds everything from a parsed kit; items with a known id are replaced. */
export async function addKit(kit) {
  const a = kit.parts.length ? await write('parts', kit.parts) : { ok: true };
  const b = kit.palettes.length ? await write('palettes', kit.palettes) : { ok: true };
  return a.ok && b.ok ? { ok: true } : a.ok ? b : a;
}

/** Downloads the whole library as one kit file that another browser or workspace can import. */
export function exportKit() {
  if (!cache.parts.length && !cache.palettes.length) return toast('Your library is empty. Save a palette or a part first.');
  const kit = buildKit({ parts: cache.parts, palettes: cache.palettes });
  download(`${slugify(kit.name, 'kit')}.cielonline-kit.json`, JSON.stringify(kit), 'application/json');
  toast(`Exported ${cache.parts.length} part${cache.parts.length === 1 ? '' : 's'} and ${cache.palettes.length} palette${cache.palettes.length === 1 ? '' : 's'}.`);
}

export async function importKitFile() {
  const [file] = await pickFile('.json,application/json');
  if (!file) return;
  const kit = parseKit(await file.text());
  if (kit.error) return toast(kit.error, 'warn', 5000);
  const result = await addKit(kit);
  if (!result.ok) return toast(result.error, 'warn', 5000);
  const skipped = kit.skipped ? ` ${kit.skipped} item${kit.skipped === 1 ? ' was' : 's were'} skipped because they were damaged.` : '';
  toast(`Added ${kit.parts.length} part${kit.parts.length === 1 ? '' : 's'} and ${kit.palettes.length} palette${kit.palettes.length === 1 ? '' : 's'}.${skipped}`, 'info', 5000);
}
