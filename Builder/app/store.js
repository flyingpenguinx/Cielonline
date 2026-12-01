// The editor's single mutable state: project, selection, view, and undo history.
//
// Every project change goes through update(); there is no other write path, so undo,
// autosave and re-rendering can never miss an edit. Consecutive edits that share a
// `coalesce` key (a slider drag, typing in a field) collapse into one undo step.

import { BP_IDS, BP_META, NODE_TYPES, baseName, cloneNode, createNode, createPage, findNode, genId, isContainer, newProject, normalizeProject, roots, walk } from '../core/schema.js';
import { slugify } from '../core/sanitize.js';
import { isInside } from '../core/bench.js';

const HISTORY_LIMIT = 100;
const COALESCE_MS = 900;
export const CLIP_PREFIX = 'cielonline-nodes:';

/** Assets are heavy and rarely change, so snapshots share them by reference. */
const snapshotOf = (project) => ({ ...structuredClone({ ...project, assets: undefined }), assets: project.assets });

/** "Nav link" -> "Nav link 2" -> "Nav link 3". Names become class names, so copies must not pile up as "copy copy copy". */
export function copyName(siblings, name) {
  const base = baseName(name);
  const taken = new Set(siblings.map((s) => s.name));
  let n = 2;
  while (taken.has(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

export function bpForWidth(width, breakpoints) {
  const em = width / 16;
  if (em >= breakpoints.xl) return 'xl';
  if (em >= breakpoints.lg) return 'lg';
  if (em >= breakpoints.md) return 'md';
  return 'base';
}

export function createStore(initial) {
  let project = normalizeProject(initial || newProject());
  let undoStack = [];
  let redoStack = [];
  let last = { key: null, at: 0 };
  let rev = 0;
  let selection = [];
  let clipboard = null;
  // `focusId` dims everything but one element (a spotlight). `bench` is the workbench: the one piece being worked on alone.
  const view = { bp: 'base', width: BP_META.base.preview, zoom: 1, mode: 'edit', pageId: project.pages[0].id, focusId: null, grid: false, state: null, bench: null, stage: 'site' };
  const listeners = { project: new Set(), selection: new Set(), view: new Set() };

  const emit = (kind, detail) => {
    for (const fn of listeners[kind]) fn(detail);
  };
  const on = (kind, fn) => {
    listeners[kind].add(fn);
    return () => listeners[kind].delete(fn);
  };

  const exists = (id) => !!findNode(project, id);
  const inBench = (id) => !view.bench || isInside(project, view.bench, id);

  /** The bench stays only while its piece exists, is not a page root, and sits on the page being shown. */
  const benchIsValid = () => {
    const found = view.bench ? findNode(project, view.bench) : null;
    if (!found || (found.root.kind === 'page' && !found.parent)) return false;
    return found.root.kind !== 'page' || found.root.page.id === view.pageId;
  };

  const prune = () => {
    if (!project.pages.some((p) => p.id === view.pageId)) view.pageId = project.pages[0].id;
    if (view.focusId && !exists(view.focusId)) view.focusId = null;
    if (view.bench && !benchIsValid()) {
      view.bench = null;
      emit('view', { bench: null });
    }
    const keep = selection.filter((id) => exists(id) && inBench(id));
    if (keep.length !== selection.length) {
      selection = keep;
      emit('selection');
    }
  };

  function update(label, mutator, { coalesce = null } = {}) {
    const now = performance.now();
    const merge = !!coalesce && last.key === coalesce && now - last.at < COALESCE_MS && undoStack.length > 0;
    const before = merge ? null : snapshotOf(project);
    if (mutator(project) === false) return false;
    if (!merge) {
      undoStack.push({ label, snap: before, sel: [...selection], pageId: view.pageId });
      if (undoStack.length > HISTORY_LIMIT) undoStack.shift();
    }
    last = { key: coalesce, at: now };
    redoStack = [];
    rev++;
    prune();
    emit('project', { label });
    return true;
  }

  function restore(entry) {
    project = entry.snap;
    view.pageId = entry.pageId;
    selection = entry.sel.filter(exists);
    last = { key: null, at: 0 };
    rev++;
    prune();
    emit('selection');
    emit('project', { label: 'history' });
  }

  function undo() {
    const entry = undoStack.pop();
    if (!entry) return null;
    redoStack.push({ label: entry.label, snap: snapshotOf(project), sel: [...selection], pageId: view.pageId });
    restore(entry);
    return entry.label;
  }

  function redo() {
    const entry = redoStack.pop();
    if (!entry) return null;
    undoStack.push({ label: entry.label, snap: snapshotOf(project), sel: [...selection], pageId: view.pageId });
    restore(entry);
    return entry.label;
  }

  // ------------------------------------------------------------ selection + view

  function select(ids, mode = 'set') {
    const list = (Array.isArray(ids) ? ids : ids ? [ids] : []).filter((id) => exists(id) && inBench(id));
    let next;
    if (mode === 'add') next = [...new Set([...selection, ...list])];
    else if (mode === 'toggle') next = list.reduce((acc, id) => (acc.includes(id) ? acc.filter((x) => x !== id) : [...acc, id]), selection);
    else next = list;
    if (next.length === selection.length && next.every((id, i) => id === selection[i])) return;
    selection = next;
    emit('selection');
  }

  function setView(patch) {
    let changed = false;
    for (const [k, v] of Object.entries(patch)) {
      if (view[k] !== v) {
        view[k] = v;
        changed = true;
      }
    }
    if (changed && view.bench && !benchIsValid()) {
      view.bench = null;
      patch = { ...patch, bench: null };
    }
    if (changed) emit('view', patch);
  }

  /** Shows one piece of the page alone. Returns false for the page itself or a node that does not exist. */
  function enterBench(id = selection[0]) {
    const found = id ? findNode(project, id) : null;
    if (!found || (found.root.kind === 'page' && !found.parent)) return false;
    view.bench = id;
    const keep = selection.filter(inBench);
    selection = keep.length ? keep : [id];
    emit('selection');
    emit('view', { bench: id });
    return true;
  }

  function exitBench() {
    if (!view.bench) return false;
    const was = view.bench;
    view.bench = null;
    if (!selection.length) selection = [was];
    emit('selection');
    emit('view', { bench: null });
    return true;
  }

  function setBreakpoint(bp) {
    setView({ bp, width: BP_META[bp].preview });
  }

  function setWidth(width) {
    const w = Math.round(Math.max(280, Math.min(2400, width)));
    setView({ width: w, bp: bpForWidth(w, project.site.breakpoints) });
  }

  const currentPage = () => project.pages.find((p) => p.id === view.pageId) || project.pages[0];

  // ------------------------------------------------------------ node edits

  const nodes = (ids) => ids.map((id) => findNode(project, id)?.node).filter(Boolean);

  function setStyle(ids, patch, { bp = view.bp, coalesce = null, label = 'Change style' } = {}) {
    return update(
      label,
      () => {
        const targets = nodes(ids);
        if (!targets.length) return false;
        for (const node of targets) {
          for (const [key, value] of Object.entries(patch)) {
            const layer = (node.style[bp] ||= {});
            if (value === undefined) delete layer[key];
            else layer[key] = value;
          }
          if (bp !== 'base' && !Object.keys(node.style[bp]).length) delete node.style[bp];
        }
      },
      { coalesce: coalesce === true ? `style:${ids.join()}:${bp}:${Object.keys(patch).join()}` : coalesce },
    );
  }

  /** One undoable edit where each node gets its own patch: { nodeId: {key: value} }. */
  function setStyleEach(map, { bp = view.bp, coalesce = null, label = 'Change style' } = {}) {
    return update(
      label,
      () => {
        let touched = 0;
        for (const [id, patch] of Object.entries(map)) {
          const node = findNode(project, id)?.node;
          if (!node) continue;
          touched++;
          const layer = (node.style[bp] ||= {});
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) delete layer[key];
            else layer[key] = value;
          }
          if (bp !== 'base' && !Object.keys(layer).length) delete node.style[bp];
        }
        return touched > 0;
      },
      { coalesce },
    );
  }

  /** "Not set at this size": hides whatever smaller sizes define without deleting it. */
  const unsetStyle = (ids, keys, bp = view.bp) => setStyle(ids, Object.fromEntries(keys.map((k) => [k, bp === 'base' ? undefined : null])), { bp, label: 'Unset style' });

  function setStateStyle(ids, state, patch, { coalesce = null } = {}) {
    return update(
      'Change state style',
      () => {
        const targets = nodes(ids);
        if (!targets.length) return false;
        for (const node of targets) {
          const layer = (node.states[state] ||= {});
          for (const [key, value] of Object.entries(patch)) {
            if (value === undefined) delete layer[key];
            else layer[key] = value;
          }
          if (!Object.keys(layer).length) delete node.states[state];
        }
      },
      { coalesce: coalesce === true ? `state:${ids.join()}:${state}:${Object.keys(patch).join()}` : coalesce },
    );
  }

  function setProps(ids, patch, { coalesce = null, label = 'Edit content' } = {}) {
    return update(
      label,
      () => {
        const targets = nodes(ids);
        if (!targets.length) return false;
        for (const node of targets) for (const [k, v] of Object.entries(patch)) (v === undefined ? delete node.props[k] : (node.props[k] = v));
      },
      { coalesce: coalesce === true ? `props:${ids.join()}:${Object.keys(patch).join()}` : coalesce },
    );
  }

  function setNodeField(id, field, value, opts = {}) {
    return update(
      `Change ${field}`,
      () => {
        const found = findNode(project, id);
        if (!found) return false;
        if (field === 'name') found.node.name = String(value || '').slice(0, 80) || NODE_TYPES[found.node.type].label;
        else if (field === 'locked') found.node.locked = !!value;
        else return false;
      },
      opts,
    );
  }

  function setAttrs(id, patch) {
    return update('Change attributes', () => {
      const found = findNode(project, id);
      if (!found) return false;
      for (const [k, v] of Object.entries(patch)) {
        if (v === undefined || v === '') delete found.node.attrs[k];
        else found.node.attrs[k] = v;
      }
    });
  }

  function setCss(id, bp, text, opts = {}) {
    return update(
      'Edit custom CSS',
      () => {
        const found = findNode(project, id);
        if (!found) return false;
        if (text.trim()) found.node.css[bp] = text;
        else delete found.node.css[bp];
      },
      { coalesce: `css:${id}:${bp}`, ...opts },
    );
  }

  // ------------------------------------------------------------ structure

  const isRoot = (id) => roots(project).some((r) => r.node.id === id);
  const containsId = (node, id) => {
    let hit = false;
    walk(node, (n) => {
      if (n.id === id) hit = true;
      return !hit;
    });
    return hit;
  };

  /** `extras.assets` is a list of [id, asset] pairs that come with the node (a saved part's images). */
  function insert(node, parentId, index, label = 'Add', extras = null) {
    let placed = null;
    const ok = update(label, () => {
      const parent = findNode(project, parentId)?.node;
      if (!parent || !(isContainer(parent) || parent.type === 'container')) return false;
      const at = index === undefined || index < 0 || index > parent.children.length ? parent.children.length : index;
      parent.children.splice(at, 0, node);
      if (extras?.assets?.length) project.assets = { ...project.assets, ...Object.fromEntries(extras.assets) };
      placed = node;
    });
    if (ok) select([node.id]);
    return ok ? placed : null;
  }

  /** Where a new element should go, given what is selected. In the workbench it always stays inside the piece, or is refused (null). */
  function insertionPoint(node) {
    const page = currentPage();
    const benchNode = view.bench ? findNode(project, view.bench)?.node : null;
    const fallback = benchNode && (isContainer(benchNode) || benchNode.type === 'container') ? { parentId: benchNode.id, index: undefined } : null;
    const first = selection.map((id) => findNode(project, id)).find(Boolean);
    let point;
    if (!first) point = benchNode ? fallback : { parentId: page.root.id, index: undefined };
    else if (node.type === 'section') {
      let cur = first;
      while (cur.parent && cur.parent.id !== cur.root.node.id) cur = findNode(project, cur.parent.id);
      point = { parentId: cur.root.node.id, index: cur.parent ? cur.index + 1 : undefined };
    } else if (isContainer(first.node)) point = { parentId: first.node.id, index: undefined };
    else if (first.parent) point = { parentId: first.parent.id, index: first.index + 1 };
    else point = { parentId: first.node.id, index: undefined };
    if (benchNode && point && !isInside(project, benchNode.id, point.parentId)) return fallback;
    return point;
  }

  function addNode(node, label = 'Add', extras = null) {
    const point = insertionPoint(node);
    if (!point) return null;
    return insert(node, point.parentId, point.index, label, extras);
  }

  function remove(ids) {
    const removable = ids.filter((id) => !isRoot(id) && !findNode(project, id)?.node.locked);
    if (!removable.length) return false;
    return update('Delete', () => {
      for (const id of removable) {
        const found = findNode(project, id);
        if (found?.parent) found.parent.children.splice(found.index, 1);
      }
    });
  }

  function move(id, parentId, index, label = 'Move') {
    return update(label, () => {
      const found = findNode(project, id);
      const target = findNode(project, parentId)?.node;
      if (!found || !target || !found.parent || found.node.locked) return false;
      if (!(isContainer(target) || target.type === 'container') || containsId(found.node, parentId)) return false;
      found.parent.children.splice(found.index, 1);
      let at = index === undefined || index > target.children.length ? target.children.length : index;
      if (found.parent === target && found.index < at) at -= 1;
      target.children.splice(Math.max(0, at), 0, found.node);
    });
  }

  function moveBy(id, delta) {
    const found = findNode(project, id);
    if (!found?.parent) return false;
    const to = found.index + delta;
    if (to < 0 || to >= found.parent.children.length) return false;
    return update('Reorder', () => {
      const [n] = found.parent.children.splice(found.index, 1);
      found.parent.children.splice(to, 0, n);
    });
  }

  function duplicate(ids) {
    const created = [];
    const ok = update('Duplicate', () => {
      for (const id of ids) {
        const found = findNode(project, id);
        if (!found?.parent) continue;
        const copy = cloneNode(found.node);
        copy.name = copyName(found.parent.children, found.node.name);
        copy.locked = false;
        found.parent.children.splice(found.index + 1, 0, copy);
        created.push(copy.id);
      }
      return created.length > 0;
    });
    if (ok) select(created);
    return ok;
  }

  function wrap(ids) {
    let wrapper = null;
    const ok = update('Group', () => {
      const items = ids.map((id) => findNode(project, id)).filter((f) => f?.parent);
      if (!items.length || items.some((f) => f.parent !== items[0].parent)) return false;
      const parent = items[0].parent;
      const ordered = items.sort((a, b) => a.index - b.index);
      const at = ordered[0].index;
      wrapper = createNode('container', { name: 'Group', children: ordered.map((f) => f.node) });
      for (const f of [...ordered].reverse()) parent.children.splice(f.index, 1);
      parent.children.splice(at, 0, wrapper);
    });
    if (ok) select([wrapper.id]);
    return ok;
  }

  function unwrap(id) {
    let kids = [];
    const ok = update('Ungroup', () => {
      const found = findNode(project, id);
      if (!found?.parent || !found.node.children.length || found.node.locked) return false;
      kids = found.node.children.map((c) => c.id);
      found.parent.children.splice(found.index, 1, ...found.node.children);
    });
    if (ok) select(kids);
    return ok;
  }

  function copy(ids) {
    const items = nodes(ids).filter((n) => !isRoot(n.id));
    if (!items.length) return null;
    clipboard = structuredClone(items);
    return CLIP_PREFIX + JSON.stringify(clipboard);
  }

  function pasteNodes(list) {
    if (!Array.isArray(list)) return false;
    const valid = list.filter((n) => n && NODE_TYPES[n.type]);
    if (!valid.length) return false;
    const created = [];
    const ok = update('Paste', () => {
      const point = insertionPoint(valid[0]);
      if (!point) return false;
      const parent = findNode(project, point.parentId).node;
      let at = point.index ?? parent.children.length;
      for (const raw of valid) {
        const node = cloneNode(raw);
        parent.children.splice(at++, 0, node);
        created.push(node.id);
      }
    });
    if (ok) select(created);
    return ok;
  }

  const paste = (text) => {
    if (typeof text === 'string' && text.startsWith(CLIP_PREFIX)) {
      try {
        return pasteNodes(JSON.parse(text.slice(CLIP_PREFIX.length)));
      } catch {
        return false;
      }
    }
    return clipboard ? pasteNodes(clipboard) : false;
  };

  // ------------------------------------------------------------ pages, site, tokens, assets

  // The first page is the home page; every other page needs its own address.
  function freeSlug(base, exceptId) {
    const taken = new Set(project.pages.filter((p) => p.id !== exceptId).map((p) => p.slug));
    taken.add('index');
    let slug = base;
    for (let n = 2; taken.has(slug); n++) slug = `${base}-${n}`;
    return slug;
  }

  function addPage(name, slug) {
    let page = null;
    update('Add page', () => {
      page = createPage(name, freeSlug(slugify(slug || name, 'page')));
      project.pages.push(page);
    });
    if (page) setView({ pageId: page.id });
    return page;
  }

  function removePage(id) {
    return update('Delete page', () => {
      if (project.pages.length < 2) return false;
      project.pages = project.pages.filter((p) => p.id !== id);
    });
  }

  function duplicatePage(id) {
    let created = null;
    update('Duplicate page', () => {
      const src = project.pages.find((p) => p.id === id);
      if (!src) return false;
      created = { ...structuredClone(src), id: genId('p'), name: `${src.name} copy`, slug: freeSlug(`${src.slug || slugify(src.name, 'home')}-copy`) };
      created.root = cloneNode(src.root);
      project.pages.splice(project.pages.indexOf(src) + 1, 0, created);
    });
    if (created) setView({ pageId: created.id });
    return created;
  }

  const setPage = (id, patch) =>
    update('Edit page', () => {
      const page = project.pages.find((p) => p.id === id);
      if (!page) return false;
      if ('slug' in patch) patch = { ...patch, slug: freeSlug(slugify(patch.slug, '') || slugify(page.name, 'page'), id) };
      Object.assign(page, patch);
    }, { coalesce: `page:${id}:${Object.keys(patch).join()}` });

  function movePage(id, delta) {
    return update('Reorder pages', () => {
      const i = project.pages.findIndex((p) => p.id === id);
      const j = i + delta;
      if (i < 0 || j < 0 || j >= project.pages.length) return false;
      [project.pages[i], project.pages[j]] = [project.pages[j], project.pages[i]];
    });
  }

  const setSite = (patch, opts = {}) =>
    update('Edit site settings', () => {
      project.site = { ...project.site, ...patch };
    }, { coalesce: `site:${Object.keys(patch).join()}`, ...opts });

  const setProjectName = (name) => update('Rename project', () => void (project.name = name || 'My website'), { coalesce: 'project-name' });

  const setTokens = (tokens, label = 'Edit design tokens', opts = {}) =>
    update(label, () => {
      project.tokens = tokens;
    }, opts);

  function ensureShared(kind, factory) {
    return update(`Add ${kind}`, () => {
      if (project.shared[kind]) return false;
      project.shared[kind] = factory();
    });
  }

  const setShared = (kind, node) =>
    update(`Set ${kind}`, () => {
      project.shared[kind] = node;
    });

  function addAsset(asset) {
    const id = genId('a');
    update('Add asset', () => {
      project.assets = { ...project.assets, [id]: asset };
    });
    return id;
  }

  function removeAsset(id) {
    return update('Remove asset', () => {
      const { [id]: _gone, ...rest } = project.assets;
      project.assets = rest;
    });
  }

  function replaceProject(next, { keepHistory = false } = {}) {
    project = normalizeProject(next);
    if (!keepHistory) {
      undoStack = [];
      redoStack = [];
    }
    selection = [];
    last = { key: null, at: 0 };
    view.pageId = project.pages[0].id;
    view.focusId = null;
    view.bench = null;
    rev++;
    emit('selection');
    emit('view', { pageId: view.pageId });
    emit('project', { label: 'load' });
  }

  return {
    get project() {
      return project;
    },
    get selection() {
      return selection;
    },
    get view() {
      return view;
    },
    get rev() {
      return rev;
    },
    get canUndo() {
      return undoStack.length > 0;
    },
    get canRedo() {
      return redoStack.length > 0;
    },
    get undoLabel() {
      return undoStack.at(-1)?.label;
    },
    get redoLabel() {
      return redoStack.at(-1)?.label;
    },
    on,
    update,
    undo,
    redo,
    select,
    setView,
    setBreakpoint,
    setWidth,
    currentPage,
    nodes,
    find: (id) => findNode(project, id),
    isRoot,
    inBench,
    enterBench,
    exitBench,
    insertionPoint,
    setStyle,
    setStyleEach,
    unsetStyle,
    setStateStyle,
    setProps,
    setNodeField,
    setAttrs,
    setCss,
    insert,
    addNode,
    remove,
    move,
    moveBy,
    duplicate,
    wrap,
    unwrap,
    copy,
    paste,
    addPage,
    removePage,
    duplicatePage,
    setPage,
    movePage,
    setSite,
    setProjectName,
    setTokens,
    ensureShared,
    setShared,
    addAsset,
    removeAsset,
    replaceProject,
    BP_IDS,
  };
}
