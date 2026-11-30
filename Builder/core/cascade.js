// Mobile-first style cascade. A node stores overrides per breakpoint; the value that
// applies at a breakpoint is `base` overlaid by every larger-or-equal override up to it.
// `null` means "unset here" (drop whatever the smaller breakpoints set).

import { BP_IDS } from './schema.js';

export function resolveAt(node, bp) {
  const out = {};
  for (const id of BP_IDS) {
    const layer = node.style?.[id];
    if (layer) {
      for (const [key, value] of Object.entries(layer)) {
        if (value === null) delete out[key];
        else out[key] = value;
      }
    }
    if (id === bp) break;
  }
  return out;
}

export function resolveAll(node) {
  return Object.fromEntries(BP_IDS.map((bp) => [bp, resolveAt(node, bp)]));
}

/** The breakpoint whose override is currently in effect for `key` at `bp` (null = nothing set). */
export function originAt(node, bp, key) {
  let origin = null;
  for (const id of BP_IDS) {
    const layer = node.style?.[id];
    if (layer && key in layer) origin = layer[key] === null ? null : id;
    if (id === bp) break;
  }
  return origin;
}

export function hidesAnywhere(node) {
  return BP_IDS.some((bp) => node.style?.[bp] && node.style[bp].hide === true);
}
