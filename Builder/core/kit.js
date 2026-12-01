// Saved parts and palettes, and the kit file that carries them between workspaces.
//
// A part is a piece of a page (a nav, a feature box, a pricing table) saved with everything it
// needs to be dropped into any other project: the node tree, the images it uses, and a note of
// which design tokens it refers to. Colours, type and spacing inside a part stay *references*
// ({color.primary}), so a part adopts the palette of whichever site it lands in.

import { cloneNode, createNode, genId, normalizeProject, walk } from './schema.js';
import { REF, flattenTokens } from './tokens.js';
import { parseColor, toHex } from './color.js';

export const KIT_KIND = 'cielonline-kit';
export const KIT_VERSION = 1;
const MAX_PARTS = 500;
const MAX_NAME = 80;

const ROLES = ['primary', 'secondary', 'accent', 'bg', 'text'];
const cleanName = (name, fallback) => String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME) || fallback;

// ------------------------------------------------------------------ assets inside a node tree

const bgHolders = (node) => [...Object.values(node.style || {}), ...Object.values(node.states || {})];

/** Ids of project assets that a node tree refers to (image elements and background images). */
export function assetIdsIn(node, assets = {}) {
  const ids = new Set();
  walk(node, (n) => {
    if (n.props?.asset && assets[n.props.asset]) ids.add(n.props.asset);
    for (const layer of bgHolders(n)) if (typeof layer?.bgImage === 'string' && assets[layer.bgImage]) ids.add(layer.bgImage);
  });
  return [...ids];
}

/** Rewrites asset references in place: map is old id -> new id. */
export function remapAssets(node, map) {
  walk(node, (n) => {
    if (n.props?.asset && map[n.props.asset]) n.props.asset = map[n.props.asset];
    for (const layer of bgHolders(n)) if (typeof layer?.bgImage === 'string' && map[layer.bgImage]) layer.bgImage = map[layer.bgImage];
  });
  return node;
}

/** Token paths ({color.primary} -> "color.primary") a node tree refers to. */
export function tokensUsedBy(node) {
  const paths = new Set();
  for (const m of JSON.stringify(node).matchAll(REF)) paths.add(m[1]);
  return [...paths].sort();
}

// ------------------------------------------------------------------ parts

/**
 * Captures one or more nodes as a part. Several nodes are grouped so a part is always one node.
 * @param {{nodes:object[], project:object, name?:string, category?:string}} input
 */
export function makePart({ nodes, project, name, category = '' }) {
  if (!nodes.length) return null;
  const copies = nodes.map((n) => cloneNode(n, { fresh: false }));
  const node = copies.length === 1 ? copies[0] : createNode('container', { name: name || 'Group', children: copies });
  const assets = {};
  for (const id of assetIdsIn(node, project.assets)) assets[id] = project.assets[id];
  return {
    id: genId('part'),
    name: cleanName(name, node.name),
    category: cleanName(category, ''),
    saved: Date.now(),
    node,
    assets,
    uses: tokensUsedBy(node),
  };
}

/**
 * What it takes to drop a part into a project: a copy of the tree with fresh ids, the assets the
 * project does not already have (identical images are reused), and any tokens the project lacks.
 */
export function placePart(part, project) {
  const node = cloneNode(part.node);
  const existing = Object.entries(project.assets || {});
  const idMap = {};
  const add = [];
  for (const [oldId, asset] of Object.entries(part.assets || {})) {
    const same = asset.data ? existing.find(([, a]) => a.data === asset.data) : null;
    if (same) {
      idMap[oldId] = same[0];
      continue;
    }
    const id = genId('a');
    idMap[oldId] = id;
    add.push([id, asset]);
  }
  remapAssets(node, idMap);
  const index = flattenTokens(project.tokens || {});
  return { node, assets: add, missingTokens: tokensUsedBy(node).filter((p) => !index.has(p)) };
}

/** A kit file is untrusted: an asset must be an embedded image or video, never a script or a remote address. */
function normalizeAsset(a) {
  if (!a || typeof a !== 'object' || typeof a.data !== 'string') return null;
  const m = /^data:((?:image|video)\/[a-z0-9.+-]+)[;,]/i.exec(a.data);
  if (!m) return null;
  const out = { name: cleanName(a.name, 'file'), mime: m[1].toLowerCase(), data: a.data, size: Number.isFinite(a.size) ? a.size : a.data.length };
  if (Number.isFinite(a.width) && Number.isFinite(a.height)) Object.assign(out, { width: a.width, height: a.height });
  return out;
}

/** Validates and repairs a part from outside (an imported file, or storage written by another version). */
export function normalizePart(raw) {
  if (!raw || typeof raw !== 'object' || !raw.node || typeof raw.node !== 'object') return null;
  const wrapper = normalizeProject({ pages: [{ id: 'kit', slug: '', root: { type: 'container', children: [raw.node] } }] });
  const node = wrapper.pages[0].root.children[0];
  if (!node) return null;
  const assets = {};
  for (const id of assetIdsIn(node, raw.assets || {})) {
    const a = normalizeAsset(raw.assets[id]);
    if (a) assets[id] = a;
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : genId('part'),
    name: cleanName(raw.name, node.name),
    category: cleanName(raw.category, ''),
    saved: Number.isFinite(raw.saved) ? raw.saved : Date.now(),
    node,
    assets,
    uses: tokensUsedBy(node),
  };
}

// ------------------------------------------------------------------ saved palettes

export function normalizePalette(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const out = {};
  for (const role of ROLES) {
    const c = parseColor(raw[role]);
    if (!c) return null;
    out[role] = toHex({ ...c, a: 1 });
  }
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : genId('pal'),
    name: cleanName(raw.name, 'My palette'),
    ...out,
    saved: Number.isFinite(raw.saved) ? raw.saved : Date.now(),
    origin: typeof raw.origin === 'string' ? raw.origin.slice(0, 40) : '',
  };
}

export const makePalette = (palette, name, origin = '') => normalizePalette({ ...palette, id: undefined, name, origin, saved: Date.now() });

// ------------------------------------------------------------------ kit files

export function buildKit({ parts = [], palettes = [], name = 'My kit' } = {}) {
  return { kind: KIT_KIND, version: KIT_VERSION, name: cleanName(name, 'My kit'), exported: new Date().toISOString(), parts, palettes };
}

/** @returns {{parts:object[], palettes:object[], skipped:number}|{error:string}} */
export function parseKit(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { error: 'That file is not valid JSON.' };
  }
  if (data?.kind !== KIT_KIND) return { error: 'That is not a Cielonline kit file.' };
  if (!Number.isInteger(data.version) || data.version > KIT_VERSION) return { error: 'That kit was made by a newer version of the builder.' };
  const rawParts = Array.isArray(data.parts) ? data.parts.slice(0, MAX_PARTS) : [];
  const rawPalettes = Array.isArray(data.palettes) ? data.palettes.slice(0, MAX_PARTS) : [];
  const parts = rawParts.map(normalizePart).filter(Boolean);
  const palettes = rawPalettes.map(normalizePalette).filter(Boolean);
  return { parts, palettes, skipped: rawParts.length - parts.length + rawPalettes.length - palettes.length };
}

/** Merges incoming items into a list by id: an item with a known id replaces the old one. */
export function mergeById(current, incoming) {
  const map = new Map(current.map((x) => [x.id, x]));
  for (const item of incoming) map.set(item.id, item);
  return [...map.values()].sort((a, b) => b.saved - a.saved);
}
