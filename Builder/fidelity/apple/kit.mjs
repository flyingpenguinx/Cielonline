// Spec-driven helpers on top of the operator. A spec describes what a person would do in the editor, node by
// node; nothing here knows about the page model. Every call goes through the same palette, inspector and
// Layers controls, and is logged by the operator.

export function kit(op) {
  let screen = null;

  // `b` values apply on every screen (written to the mobile-first base); `d` values only from Desktop up.
  async function at(bp) {
    const want = bp === 'b' ? 'Mobile' : 'Desktop';
    if (screen !== want) {
      await op.screen(want);
      screen = want;
    }
  }

  async function styles(props, bp, state = null) {
    if (!props) return;
    for (const [k, v] of Object.entries(props)) {
      if (!state) await at(bp);
      await op.set(k, v, state ? { state } : {});
    }
  }

  // Applies everything a spec says to the node that is selected right now.
  async function fill(s) {
    for (const [label, value] of Object.entries(s.text || {})) await op.content(label, value);
    await styles(s.b, 'b');
    await styles(s.d, 'd');
    if (s.hover) await styles(s.hover, 'd', 'hover');
    if (s.name) await op.name(s.name);
  }

  // Stamps out identical copies of the selected node (Ctrl+D on each new copy), then edits every one, last to
  // first, so a removal never shifts the position of a layer that still has to be edited. A patch is
  // { root?: spec for the tile itself, inside?: { layerName: spec | { remove: true } } }.
  async function variants(rootName, patches) {
    for (let i = 1; i < patches.length; i++) await op.duplicate();
    for (let i = patches.length - 1; i >= 0; i--) {
      const { root, inside = {} } = patches[i];
      await op.pick(i === 0 ? rootName : `${rootName} ${i + 1}`);
      if (root) await fill(root);
      for (const [name, patch] of Object.entries(inside)) {
        await op.pick(name, i);
        if (patch.remove) await op.remove();
        else await fill(patch);
      }
    }
    await op.pick(rootName);
  }

  // Adds a node inside the selected container (or after the selected leaf), fills it, builds its children, and
  // leaves it selected, so the caller can add the next sibling after calling op.up().
  async function put(s) {
    if (s.pick) await op.pick(s.pick, s.nth || 0);
    else await op.add(s.add);
    await fill(s);
    for (const kid of s.kids || []) {
      await put(kid);
      await op.up();
    }
    for (const [i, copy] of (s.copies || []).entries()) {
      await op.duplicate();
      await fill(copy);
      // `inside` edits descendants of the copy by layer name; the nth match belongs to this copy.
      for (const [name, patch] of Object.entries(copy.inside || {})) {
        await op.pick(name, copy.nth ?? i + 1);
        await fill(patch);
      }
      // the next Ctrl+D has to copy this copy, not whatever was edited last inside it
      if (copy.inside) await op.pick(copy.name ?? `${s.name} ${i + 2}`);
    }
    if (s.variants) await variants(s.name, s.variants);
  }

  return { put, fill, at, styles };
}
