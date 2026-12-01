// The canvas: a real iframe showing the compiler's own output, plus an overlay for
// selection, drag, resize, snapping and drop targets. Because the iframe renders exactly
// what gets exported (same HTML, same stylesheet, a genuine viewport), media queries,
// vh units, sticky and container queries behave on the canvas as they will live.

import { compile } from '../core/compile.js';
import { benchProject } from '../core/bench.js';
import { placePart } from '../core/kit.js';
import { resolveAt } from '../core/cascade.js';
import { sanitizeRichText } from '../core/sanitize.js';
import { NODE_PRESETS, NODE_TYPES, createNode, isContainer, walk } from '../core/schema.js';
import { buildBlock } from '../core/presets.js';
import { clamp, frame, h, icon, round, showMenu, toast } from './dom.js';
import { getPart } from './library.js';
import { escapeStyle, previewDocument } from './preview.js';

export const ADD_MIME = 'application/x-cielonline-add';

const EDITOR_CSS = `
  :root { --cb-accent: #3b6cff; }
  html { overflow-y: auto; }
  * { -webkit-user-select: none; user-select: none; }
  [contenteditable="true"], [contenteditable="true"] * { -webkit-user-select: text; user-select: text; cursor: text; outline: none; }
  [contenteditable="true"] { box-shadow: 0 0 0 2px var(--cb-accent); }
  a, button, summary, label, input, select, textarea { cursor: default; }
  .skip-link { display: none; }
  [data-placeholder="video"], [data-placeholder="embed"] {
    display: grid; place-items: center; min-height: 8rem; padding: 1rem; text-align: center;
    background: repeating-linear-gradient(45deg, #eef0ff, #eef0ff 10px, #e4e7ff 10px, #e4e7ff 20px);
    color: #4a4f7a; font: 600 14px/1.4 system-ui, sans-serif; border: 2px dashed #a9b0e8;
  }
  [data-placeholder="video"]::before { content: "▶ Video"; }
  img[data-placeholder] { background: #e8ebf5; object-fit: contain; }
  [data-cb-empty] { min-height: 4.5rem; outline: 2px dashed rgba(59, 108, 255, 0.45); outline-offset: -2px; position: relative; }
  [data-cb-empty]::after { content: "Empty — drop something here"; position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); max-width: calc(100% - 16px); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; background: rgba(255, 255, 255, 0.94); color: #1f3fb8; padding: 4px 10px; border-radius: 999px; font: 600 12px system-ui, sans-serif; pointer-events: none; }
  html[data-cb-bench]:not([data-cb-stage="page"]) body { padding-block: 40px; min-height: 100vh; box-sizing: border-box; }
  html[data-cb-stage="light"] body { background: #fff; color: #111; }
  html[data-cb-stage="dark"] body { background: #101114; color: #f3f4f6; }
  html[data-cb-stage="checker"] body { background-color: #fff; background-image: conic-gradient(#e6e8ee 25%, #fff 0 50%, #e6e8ee 0 75%, #fff 0); background-size: 24px 24px; }
  html[data-cb-stage="page"] [data-cb-benched] { outline: 2px solid var(--cb-accent); outline-offset: 3px; }
`;

const fontLinks = (html) => (html.match(/<link\b[^>]*>/g) || []).filter((l) => /fonts\.(googleapis|gstatic)\.com/.test(l)).join('\n');

export function createCanvas({ store, host, shortcuts, onCompiled }) {
  const state = {
    hover: null,
    drag: null,
    guides: [],
    drop: null,
    editing: null,
    renderPending: false,
    pageId: null,
    headKey: '',
    ready: false,
    lastOut: null,
    reveal: false,
    benchKey: '',
  };

  // ---------------------------------------------------------------- DOM

  const iframe = h('iframe', { class: 'page-frame', title: 'Page canvas', sandbox: 'allow-same-origin', tabindex: '-1' });
  const overlay = h('div', { class: 'overlay' });
  const layer = h('div', { class: 'overlay__layer' });
  const handles = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((dir) => h('div', { class: `handle handle--${dir}`, dataset: { dir }, hidden: true }));
  overlay.append(layer, ...handles);
  const sizeBadge = h('div', { class: 'size-badge' });
  const widthGrip = h('div', { class: 'width-grip', title: 'Drag to test other screen widths', role: 'separator', 'aria-orientation': 'vertical', 'aria-label': 'Canvas width' }, icon('drag', 14));
  const stage = h('div', { class: 'stage' }, iframe, overlay, widthGrip, sizeBadge);
  const scroller = h('div', { class: 'canvas-scroll' }, stage);
  host.append(scroller);

  const doc = () => iframe.contentDocument;
  const win = () => iframe.contentWindow;
  const zoom = () => store.view.zoom;
  const qEl = (id) => doc()?.querySelector(`[data-nid="${CSS.escape(id)}"]`) ?? null;
  const bp = () => store.view.bp;
  const layoutOf = (node) => resolveAt(node, bp()).layout || 'stack';
  const nodeOf = (id) => store.find(id)?.node ?? null;

  // ---------------------------------------------------------------- rendering

  function viewport() {
    const z = zoom();
    const w = store.view.width;
    const areaH = Math.max(240, scroller.clientHeight - 56);
    const h2 = Math.round(areaH / z);
    iframe.style.width = `${w}px`;
    iframe.style.height = `${h2}px`;
    iframe.style.transform = `scale(${z})`;
    stage.style.width = `${w * z}px`;
    stage.style.height = `${h2 * z}px`;
    sizeBadge.textContent = `${w}px · ${Math.round(z * 100)}%`;
  }

  function markEmpty(page) {
    const d = doc();
    if (!d) return;
    d.querySelectorAll('[data-cb-empty]').forEach((el) => el.removeAttribute('data-cb-empty'));
    const mark = (node) =>
      walk(node, (n) => {
        if (NODE_TYPES[n.type].container && !n.children.length) qEl(n.id)?.setAttribute('data-cb-empty', '');
      });
    mark(page.root);
    if (store.project.shared.header) mark(store.project.shared.header);
    if (store.project.shared.footer) mark(store.project.shared.footer);
  }

  /** The project to show: just the benched piece in the workbench (unless showing it in the page), otherwise everything. */
  const alone = (editMode) => editMode && !!store.view.bench && store.view.stage !== 'page';
  const shownProject = (project, editMode) => (alone(editMode) ? benchProject(project, store.view.bench, store.view.pageId) : null) || project;

  function applyStage(d) {
    const root = d?.documentElement;
    if (!root) return;
    if (store.view.bench && store.view.mode !== 'preview') {
      root.dataset.cbBench = '';
      root.dataset.cbStage = store.view.stage;
    } else {
      delete root.dataset.cbBench;
      delete root.dataset.cbStage;
    }
  }

  /** In the page stage, outline the piece being worked on so it can be found among everything else. */
  function markBench() {
    doc()?.querySelectorAll('[data-cb-benched]').forEach((el) => el.removeAttribute('data-cb-benched'));
    if (store.view.bench && store.view.mode !== 'preview') qEl(store.view.bench)?.setAttribute('data-cb-benched', '');
  }

  function render() {
    if (state.editing) {
      state.renderPending = true;
      return;
    }
    const project = store.project;
    const editMode = store.view.mode !== 'preview';
    const out = compile(project, { editor: editMode });
    state.lastOut = out;
    onCompiled?.(out);
    const shownIn = shownProject(project, editMode);
    const shown = shownIn === project ? out : compile(shownIn, { editor: true });
    const current = store.currentPage();
    const page = shown.pages.find((p) => p.id === current.id) || shown.pages[0];
    const d = doc();
    const key = `${store.view.mode}|${project.site.lang}|${current.id}|${fontLinks(page.html)}`;

    if (!editMode) {
      state.ready = false;
      state.headKey = key;
      iframe.srcdoc = previewDocument(out, page);
      return;
    }

    if (!state.ready || key !== state.headKey || !d?.getElementById('cb-site')) {
      state.ready = false;
      state.headKey = key;
      const benchAttrs = store.view.bench ? ` data-cb-bench data-cb-stage="${store.view.stage}"` : '';
      iframe.srcdoc = `<!DOCTYPE html><html lang="${project.site.lang}"${benchAttrs}><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${fontLinks(page.html)}<style id="cb-site">${escapeStyle(shown.css)}</style><style id="cb-editor">${EDITOR_CSS}</style></head><body>${page.bodyHtml}</body></html>`;
      return;
    }
    const scrollTop = d.scrollingElement.scrollTop;
    const benchKey = store.view.bench ? `${store.view.bench}|${store.view.stage === 'page'}` : '';
    const benchChanged = benchKey !== state.benchKey;
    state.benchKey = benchKey;
    applyStage(d);
    d.getElementById('cb-site').textContent = shown.css;
    d.body.innerHTML = page.bodyHtml;
    d.scrollingElement.scrollTop = benchChanged ? 0 : scrollTop;
    markEmpty(current);
    markBench();
    if (benchChanged && store.view.bench && store.view.stage === 'page') qEl(store.view.bench)?.scrollIntoView({ block: 'center' });
    draw();
    if (state.reveal) revealSelection();
  }
  const scheduleRender = frame(render);

  function revealSelection() {
    state.reveal = false;
    const el = qEl(store.selection[0] || '');
    if (!el) return;
    const r = rectOf(el);
    const vh = win().innerHeight;
    if (r.bottom < 0 || r.top > vh) {
      el.scrollIntoView({ block: 'center' });
      draw();
    }
  }

  iframe.addEventListener('load', () => {
    const d = doc();
    if (!d) return;
    if (store.view.mode === 'preview') {
      state.ready = false;
      d.addEventListener('click', (e) => {
        const a = e.target.closest?.('a[href]');
        if (!a) return;
        const href = a.getAttribute('href') || '';
        const file = href.split('#')[0];
        const page = state.lastOut?.pages.find((p) => p.file === file);
        if (page) {
          e.preventDefault();
          store.setView({ pageId: page.id });
        } else if (!href.startsWith('#')) e.preventDefault();
      });
      return;
    }
    state.ready = true;
    bind(d);
    markEmpty(store.currentPage());
    markBench();
    new ResizeObserver(() => draw()).observe(d.body);
    draw();
    if (state.reveal) revealSelection();
  });

  // ---------------------------------------------------------------- overlay drawing

  const box = (cls, r, extra = {}) => h('div', { class: cls, style: { left: `${r.left * zoom()}px`, top: `${r.top * zoom()}px`, width: `${r.width * zoom()}px`, height: `${r.height * zoom()}px`, ...extra } });
  const rectOf = (el) => el.getBoundingClientRect();

  function draw() {
    if (store.view.mode === 'preview' || !state.ready) {
      layer.replaceChildren();
      handles.forEach((hd) => (hd.hidden = true));
      return;
    }
    const z = zoom();
    layer.replaceChildren();

    if (store.view.grid) {
      const grid = h('div', { class: 'grid-overlay' });
      for (let i = 0; i < 12; i++) grid.append(h('i'));
      layer.append(grid);
    }

    if (store.view.focusId) {
      const el = qEl(store.view.focusId);
      if (el) layer.append(box('spotlight', rectOf(el)));
    }

    if (state.hover && !store.selection.includes(state.hover) && !state.drag) {
      const el = qEl(state.hover);
      if (el) layer.append(box('hover-box', rectOf(el)));
    }

    // Box model of the single selected element: margin (orange) and padding (green)
    const sel = store.selection.map((id) => ({ id, el: qEl(id), node: nodeOf(id) })).filter((s) => s.el && s.node);
    if (sel.length === 1 && !state.drag) {
      const { el } = sel[0];
      const cs = win().getComputedStyle(el);
      const r = rectOf(el);
      const m = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseFloat(cs[`margin${s}`]) || 0);
      const p = ['Top', 'Right', 'Bottom', 'Left'].map((s) => parseFloat(cs[`padding${s}`]) || 0);
      if (m.some(Boolean)) layer.append(box('margin-box', { left: r.left - m[3], top: r.top - m[0], width: r.width + m[1] + m[3], height: r.height + m[0] + m[2] }));
      if (p.some(Boolean)) layer.append(box('padding-box', { left: r.left + (parseFloat(cs.borderLeftWidth) || 0), top: r.top + (parseFloat(cs.borderTopWidth) || 0), width: r.width - (parseFloat(cs.borderLeftWidth) || 0) - (parseFloat(cs.borderRightWidth) || 0), height: r.height - (parseFloat(cs.borderTopWidth) || 0) - (parseFloat(cs.borderBottomWidth) || 0) }));
    }

    for (const s of sel) {
      const r = rectOf(s.el);
      layer.append(box(`sel-box${s.node.locked ? ' is-locked' : ''}${sel.length > 1 ? ' is-multi' : ''}`, r));
    }
    if (sel.length) {
      const r = rectOf(sel[0].el);
      const label = h('div', { class: 'sel-label', style: { left: `${r.left * z}px`, top: `${Math.max(0, r.top * z - 22)}px` } }, `${sel.length > 1 ? `${sel.length} items` : sel[0].node.name}  ${Math.round(r.width)}×${Math.round(r.height)}`);
      layer.append(label);
    }

    for (const g of state.guides) {
      layer.append(h('div', { class: `guide guide--${g.axis}`, style: g.axis === 'x' ? { left: `${g.pos * z}px` } : { top: `${g.pos * z}px` } }));
    }
    if (state.drop) {
      if (state.drop.container) layer.append(box('drop-container', state.drop.container));
      if (state.drop.line) layer.append(box('drop-line', state.drop.line));
    }
    placeHandles(sel);
  }
  const scheduleDraw = frame(draw);

  function placeHandles(sel) {
    handles.forEach((hd) => (hd.hidden = true));
    if (sel.length !== 1 || state.editing || state.drop) return;
    const { el, node, id } = sel[0];
    if (node.locked || store.isRoot(id)) return;
    const parent = store.find(id)?.parent;
    const inFrame = parent && layoutOf(parent) === 'frame';
    const dirs = inFrame ? handles.map((hd) => hd.dataset.dir) : ['e', 's', 'se'];
    const r = rectOf(el);
    const z = zoom();
    const pos = {
      nw: [r.left, r.top], n: [r.left + r.width / 2, r.top], ne: [r.right, r.top],
      e: [r.right, r.top + r.height / 2], se: [r.right, r.bottom], s: [r.left + r.width / 2, r.bottom],
      sw: [r.left, r.bottom], w: [r.left, r.top + r.height / 2],
    };
    for (const hd of handles) {
      const dir = hd.dataset.dir;
      hd.hidden = !dirs.includes(dir);
      hd.style.left = `${pos[dir][0] * z}px`;
      hd.style.top = `${pos[dir][1] * z}px`;
    }
  }

  // ---------------------------------------------------------------- helpers: geometry

  /** The piece under a target. Anything outside the workbench's piece (the page's own root) counts as empty space. */
  const nidOf = (target) => {
    const id = target?.closest?.('[data-nid]')?.dataset.nid ?? null;
    return id && store.inBench(id) ? id : null;
  };
  const toOverlay = (r) => ({ left: r.left, top: r.top, width: r.width, height: r.height });

  function frameInfo(parentId) {
    const el = qEl(parentId);
    return el ? { el, rect: rectOf(el) } : null;
  }

  function insideAny(el, ids) {
    for (let cur = el?.closest?.('[data-nid]'); cur; cur = cur.parentElement?.closest('[data-nid]')) if (ids.has(cur.dataset.nid)) return true;
    return false;
  }

  /** Finds the container under a point and the child index to insert at. */
  function dropTargetAt(px, py, excluded) {
    const d = doc();
    let cur = d.elementFromPoint(px, py)?.closest('[data-nid]');
    while (cur) {
      const node = nodeOf(cur.dataset.nid);
      if (node && store.inBench(node.id) && (isContainer(node) || node.type === 'container') && !insideAny(cur, excluded)) break;
      cur = cur.parentElement?.closest('[data-nid]');
    }
    const benchNode = store.view.bench ? nodeOf(store.view.bench) : null;
    const container = cur ? nodeOf(cur.dataset.nid) : benchNode || store.currentPage().root;
    if (!cur && benchNode && !(isContainer(benchNode) || benchNode.type === 'container')) return null;
    const cEl = cur || qEl(container.id);
    if (!cEl) return null;
    const layout = layoutOf(container);
    const rect = rectOf(cEl);
    if (layout === 'frame') return { container, index: undefined, frame: { rect }, line: null, containerRect: toOverlay(rect) };
    const horizontal = layout === 'row' || layout === 'grid';
    let index = container.children.length;
    let line = null;
    let lastRect = null;
    for (let i = 0; i < container.children.length; i++) {
      const kid = container.children[i];
      if (excluded.has(kid.id)) continue;
      const kEl = qEl(kid.id);
      const r = kEl && rectOf(kEl);
      if (!r || (!r.width && !r.height)) continue;
      lastRect = r;
      const before = horizontal ? py < r.top || (py <= r.bottom && px < r.left + r.width / 2) : py < r.top + r.height / 2;
      if (before) {
        index = i;
        line = horizontal ? { left: r.left - 2, top: r.top, width: 4, height: r.height } : { left: r.left, top: r.top - 2, width: r.width, height: 4 };
        break;
      }
    }
    if (!line && lastRect) line = horizontal ? { left: lastRect.right - 2, top: lastRect.top, width: 4, height: lastRect.height } : { left: lastRect.left, top: lastRect.bottom - 2, width: lastRect.width, height: 4 };
    return { container, index, line, containerRect: toOverlay(rect) };
  }

  /** Percent position inside a frame for a point, used when dropping into free layout. */
  const framePlacement = (frameRect, px, py, w = 30) => ({ x: round(clamp(((px - frameRect.left) / frameRect.width) * 100 - w / 2, 0, 100 - w), 1), y: round(clamp(((py - frameRect.top) / frameRect.height) * 100 - 5, 0, 90), 1), w });

  // ---------------------------------------------------------------- pointer: select / drag

  function bind(d) {
    d.addEventListener('pointermove', onHover, true);
    d.addEventListener('pointerdown', onDown, true);
    d.addEventListener('click', swallow, true);
    d.addEventListener('submit', (e) => e.preventDefault(), true);
    d.addEventListener('dblclick', (e) => {
      // pointer capture retargets dblclick to <html>, so resolve what is actually under the pointer
      const id = nidOf(d.elementFromPoint(e.clientX, e.clientY));
      if (id) startEdit(id);
    });
    d.addEventListener('contextmenu', onContext, true);
    d.addEventListener('keydown', (e) => shortcuts?.(e), true);
    d.addEventListener('scroll', scheduleDraw, { passive: true });
    d.addEventListener('copy', (e) => shortcuts?.(e));
    d.addEventListener('cut', (e) => shortcuts?.(e));
    d.addEventListener('dragover', onDragOver);
    d.addEventListener('dragleave', () => ((state.drop = null), scheduleDraw()));
    d.addEventListener('drop', onDrop);
    d.addEventListener('wheel', (e) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      store.setView({ zoom: clamp(round(zoom() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 2), 0.25, 4) });
    }, { passive: false });
  }

  function swallow(e) {
    if (state.editing?.el.contains(e.target)) return;
    e.preventDefault();
    e.stopPropagation();
  }

  function onHover(e) {
    if (state.drag) return;
    const id = nidOf(e.target);
    if (id !== state.hover) {
      state.hover = id;
      scheduleDraw();
    }
  }

  function onDown(e) {
    if (e.button !== 0 && e.button !== 2) return;
    if (state.editing) {
      if (state.editing.el.contains(e.target)) return;
      commitEdit();
    }
    const id = nidOf(e.target);
    if (!id) {
      if (e.button === 0) store.select([]);
      return;
    }
    e.preventDefault();
    iframe.focus();
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey;
    if (toggle) store.select([id], 'toggle');
    else if (!store.selection.includes(id)) store.select([id]);
    if (e.button !== 0 || toggle) return;
    state.drag = { kind: 'pending', startX: e.clientX, startY: e.clientY, pointerId: e.pointerId, id };
    const d = doc();
    d.documentElement.setPointerCapture?.(e.pointerId);
    d.addEventListener('pointermove', onDragMove, true);
    d.addEventListener('pointerup', onDragEnd, true);
    d.addEventListener('pointercancel', onDragEnd, true);
  }

  function beginDrag(e) {
    const ids = store.selection.map((id) => store.find(id)).filter((f) => f && f.parent && !f.node.locked).map((f) => f.node.id);
    if (!ids.length) return false;
    const first = store.find(ids[0]);
    const sameParent = ids.every((id) => store.find(id).parent === first.parent);
    const frameMode = sameParent && layoutOf(first.parent) === 'frame';
    const drag = { ...state.drag, kind: frameMode ? 'frame' : 'flow', ids };
    if (frameMode) {
      const info = frameInfo(first.parent.id);
      if (!info) return false;
      drag.frameRect = info.rect;
      drag.items = ids.map((id) => {
        const r = rectOf(qEl(id));
        const res = resolveAt(nodeOf(id), bp());
        return { id, r, x: Number.isFinite(+res.x) ? +res.x : ((r.left - info.rect.left) / info.rect.width) * 100, y: Number.isFinite(+res.y) ? +res.y : ((r.top - info.rect.top) / info.rect.height) * 100 };
      });
      const others = first.parent.children.filter((c) => !ids.includes(c.id)).map((c) => qEl(c.id)).filter(Boolean).map(rectOf);
      drag.snapX = [info.rect.left, info.rect.left + info.rect.width / 2, info.rect.right, ...others.flatMap((r) => [r.left, r.left + r.width / 2, r.right])];
      drag.snapY = [info.rect.top, info.rect.top + info.rect.height / 2, info.rect.bottom, ...others.flatMap((r) => [r.top, r.top + r.height / 2, r.bottom])];
    } else {
      for (const id of ids) {
        const el = qEl(id);
        if (el) el.style.opacity = '0.35';
      }
      drag.excluded = new Set(ids);
    }
    state.drag = drag;
    return true;
  }

  function onDragMove(e) {
    const drag = state.drag;
    if (!drag) return;
    if (drag.kind === 'pending') {
      if (Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) < 5 || !beginDrag(e)) return;
    }
    const d = state.drag;
    const w = win();
    if (e.clientY < 40) w.scrollBy(0, -18);
    else if (e.clientY > w.innerHeight - 40) w.scrollBy(0, 18);

    if (d.kind === 'frame') {
      let dx = e.clientX - d.startX;
      let dy = e.clientY - d.startY;
      if (e.shiftKey) Math.abs(dx) > Math.abs(dy) ? (dy = 0) : (dx = 0);
      state.guides = [];
      if (!e.altKey) {
        const left = Math.min(...d.items.map((i) => i.r.left)) + dx;
        const right = Math.max(...d.items.map((i) => i.r.right)) + dx;
        const top = Math.min(...d.items.map((i) => i.r.top)) + dy;
        const bottom = Math.max(...d.items.map((i) => i.r.bottom)) + dy;
        const snap = (edges, targets) => {
          let best = null;
          for (const edge of edges) for (const t of targets) if (Math.abs(t - edge) <= 6 && (!best || Math.abs(t - edge) < Math.abs(best.t - best.edge))) best = { edge, t };
          return best;
        };
        const sx = snap([left, (left + right) / 2, right], d.snapX);
        const sy = snap([top, (top + bottom) / 2, bottom], d.snapY);
        if (sx) (dx += sx.t - sx.edge, state.guides.push({ axis: 'x', pos: sx.t }));
        if (sy) (dy += sy.t - sy.edge, state.guides.push({ axis: 'y', pos: sy.t }));
      }
      const map = {};
      for (const i of d.items) map[i.id] = { x: round(i.x + (dx / d.frameRect.width) * 100, 1), y: round(i.y + (dy / d.frameRect.height) * 100, 1) };
      store.setStyleEach(map, { bp: bp(), coalesce: `drag:${d.ids.join()}`, label: 'Move' });
      return;
    }

    state.drop = dropTargetAt(e.clientX, e.clientY, d.excluded);
    state.drop && (state.drop.container = state.drop.containerRect);
    scheduleDraw();
  }

  function onDragEnd(e) {
    const d = doc();
    d.removeEventListener('pointermove', onDragMove, true);
    d.removeEventListener('pointerup', onDragEnd, true);
    d.removeEventListener('pointercancel', onDragEnd, true);
    d.documentElement.releasePointerCapture?.(e.pointerId);
    const drag = state.drag;
    const drop = state.drop;
    state.drag = null;
    state.guides = [];
    state.drop = null;
    if (drag?.kind === 'flow') {
      for (const id of drag.ids) {
        const el = qEl(id);
        if (el) el.style.opacity = '';
      }
      if (drop?.container) {
        let at = drop.index;
        for (const id of drag.ids) {
          if (drop.frame) {
            store.move(id, drop.container.id, undefined);
            const p = framePlacement(drop.frame.rect, e.clientX, e.clientY);
            store.setStyle([id], { x: p.x, y: p.y, w: p.w }, { bp: 'base' });
          } else {
            store.move(id, drop.container.id, at);
            if (at !== undefined) at += 1;
          }
        }
      } else render();
    }
    scheduleDraw();
  }

  // ---------------------------------------------------------------- resize handles

  for (const hd of handles) {
    hd.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const id = store.selection[0];
      const found = store.find(id);
      const el = qEl(id);
      if (!found || !el) return;
      hd.setPointerCapture(e.pointerId);
      const dir = hd.dataset.dir;
      const r0 = rectOf(el);
      const z = zoom();
      const inFrame = found.parent && layoutOf(found.parent) === 'frame';
      const fr = inFrame ? rectOf(qEl(found.parent.id)) : null;
      const pr = found.parent && qEl(found.parent.id) ? rectOf(qEl(found.parent.id)) : null;
      const res = resolveAt(found.node, bp());
      const start = inFrame
        ? { x: Number.isFinite(+res.x) ? +res.x : ((r0.left - fr.left) / fr.width) * 100, y: Number.isFinite(+res.y) ? +res.y : ((r0.top - fr.top) / fr.height) * 100, w: Number.isFinite(+res.w) ? +res.w : (r0.width / fr.width) * 100, h: Number.isFinite(+res.h) ? +res.h : (r0.height / fr.height) * 100 }
        : null;
      const label = 'Resize';
      const move = (ev) => {
        const dx = (ev.clientX - e.clientX) / z;
        const dy = (ev.clientY - e.clientY) / z;
        if (inFrame) {
          const pxw = (dx / fr.width) * 100;
          const pyh = (dy / fr.height) * 100;
          let { x, y, w, h: ht } = start;
          if (dir.includes('e')) w = Math.max(2, start.w + pxw);
          if (dir.includes('s')) ht = Math.max(2, start.h + pyh);
          if (dir.includes('w')) {
            w = Math.max(2, start.w - pxw);
            x = start.x + (start.w - w);
          }
          if (dir.includes('n')) {
            ht = Math.max(2, start.h - pyh);
            y = start.y + (start.h - ht);
          }
          store.setStyle([id], { x: round(x, 1), y: round(y, 1), w: round(w, 1), h: round(ht, 1) }, { bp: bp(), coalesce: `resize:${id}`, label });
          return;
        }
        const patch = {};
        if (dir.includes('e') && pr) {
          let pct = ((r0.width + dx) / pr.width) * 100;
          for (const snap of [25, 33.3, 50, 66.7, 75, 100]) if (Math.abs(pct - snap) < 1.5) pct = snap;
          patch.width = `${round(clamp(pct, 5, 100), 1)}%`;
        }
        if (dir.includes('s')) patch[NODE_TYPES[found.node.type].container ? 'minHeight' : 'height'] = `${Math.max(16, Math.round(r0.height + dy))}px`;
        store.setStyle([id], patch, { bp: bp(), coalesce: `resize:${id}`, label });
      };
      const up = () => {
        hd.removeEventListener('pointermove', move);
        hd.removeEventListener('pointerup', up);
      };
      hd.addEventListener('pointermove', move);
      hd.addEventListener('pointerup', up);
    });
  }

  // ---------------------------------------------------------------- drag from palette

  function parseAdd(e) {
    try {
      return JSON.parse(e.dataTransfer.getData(ADD_MIME));
    } catch {
      return null;
    }
  }

  function onDragOver(e) {
    if (![...(e.dataTransfer?.types || [])].includes(ADD_MIME)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    state.drop = dropTargetAt(e.clientX, e.clientY, new Set());
    if (state.drop) state.drop.container = state.drop.containerRect;
    scheduleDraw();
  }

  function onDrop(e) {
    const add = parseAdd(e);
    if (!add) return;
    e.preventDefault();
    const drop = dropTargetAt(e.clientX, e.clientY, new Set());
    state.drop = null;
    if (!drop) return;
    const placed = makePlaced(add);
    const node = placed?.node;
    if (!node) return;
    if (drop.frame) {
      const p = framePlacement(drop.frame.rect, e.clientX, e.clientY);
      node.style.base = { ...node.style.base, x: p.x, y: p.y, w: p.w };
    }
    store.insert(node, drop.container.id, drop.index, `Add ${node.name}`, placed);
  }

  // ---------------------------------------------------------------- inline text editing

  const EDITABLE = new Set(['heading', 'text', 'button']);

  function startEdit(id) {
    const node = nodeOf(id);
    const el = qEl(id);
    if (!node || !el || node.locked || !EDITABLE.has(node.type) || store.view.mode === 'preview') return;
    state.editing = { id, el, original: el.innerHTML };
    el.setAttribute('contenteditable', 'true');
    el.focus();
    const range = doc().createRange();
    range.selectNodeContents(el);
    range.collapse(false);
    const sel = win().getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    el.addEventListener('keydown', onEditKey);
    el.addEventListener('blur', commitEdit, { once: true });
    el.addEventListener('paste', (ev) => {
      ev.preventDefault();
      doc().execCommand('insertText', false, ev.clipboardData.getData('text/plain'));
    });
    scheduleDraw();
  }

  function onEditKey(e) {
    e.stopPropagation();
    if (e.key === 'Escape') {
      state.editing.el.innerHTML = state.editing.original;
      state.editing.el.blur();
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const type = nodeOf(state.editing.id)?.type;
      if (type === 'text' && e.shiftKey) doc().execCommand('insertLineBreak');
      else state.editing.el.blur();
    }
  }

  function commitEdit() {
    const ed = state.editing;
    if (!ed) return;
    state.editing = null;
    ed.el.removeEventListener('keydown', onEditKey);
    ed.el.removeAttribute('contenteditable');
    const html = sanitizeRichText(ed.el.innerHTML);
    const node = nodeOf(ed.id);
    if (node && html !== node.props.html) store.setProps([ed.id], { html }, { label: 'Edit text' });
    else render();
    state.renderPending = false;
  }

  // ---------------------------------------------------------------- adding things

  function makeNode(add) {
    if (add.kind === 'block') return buildBlock(add.id, add.options);
    if (add.kind === 'preset') return NODE_PRESETS[add.id] ? createNode(NODE_PRESETS[add.id].type, NODE_PRESETS[add.id].init) : null;
    if (!NODE_TYPES[add.id]) return null;
    const node = createNode(add.id);
    if (add.id === 'image') node.style.base = { ...node.style.base, width: '100%' };
    return node;
  }

  /**
   * Like makeNode, but also carries what a saved part brings with it (its images). Returns { node, assets }.
   * Tokens the part uses that this site lacks are reported, because they will fall back to the browser's defaults.
   */
  function makePlaced(add) {
    if (add.kind !== 'part') {
      const node = makeNode(add);
      return node ? { node, assets: [] } : null;
    }
    const part = getPart(add.id);
    if (!part) return null;
    const placed = placePart(part, store.project);
    if (placed.missingTokens.length) toast(`“${part.name}” uses ${placed.missingTokens.length} colour${placed.missingTokens.length === 1 ? '' : 's'} or size${placed.missingTokens.length === 1 ? '' : 's'} this site doesn't have, so it may look different.`);
    return placed;
  }

  // ---------------------------------------------------------------- context menu + measure

  function onContext(e) {
    e.preventDefault();
    const id = nidOf(e.target);
    if (id && !store.selection.includes(id)) store.select([id]);
    const rect = iframe.getBoundingClientRect();
    const x = rect.left + e.clientX * zoom();
    const y = rect.top + e.clientY * zoom();
    const ids = store.selection;
    const node = ids[0] ? nodeOf(ids[0]) : null;
    const found = ids[0] ? store.find(ids[0]) : null;
    const root = ids[0] ? store.isRoot(ids[0]) : true;
    showMenu(x, y, [
      { label: 'Edit text', icon: 'text', disabled: !node || !EDITABLE.has(node.type), onSelect: () => startEdit(ids[0]) },
      { label: 'Select parent', icon: 'layers', disabled: !found?.parent, hint: 'Esc', onSelect: () => store.select([found.parent.id]) },
      '-',
      { label: 'Duplicate', icon: 'copy', disabled: !node || root, hint: 'Ctrl+D', onSelect: () => store.duplicate(ids) },
      { label: 'Copy', icon: 'copy', disabled: !node || root, hint: 'Ctrl+C', onSelect: () => shortcuts?.({ synthetic: 'copy' }) },
      { label: 'Paste', icon: 'download', hint: 'Ctrl+V', onSelect: () => shortcuts?.({ synthetic: 'paste' }) },
      '-',
      { label: 'Group', icon: 'group', disabled: !node || root, hint: 'Ctrl+G', onSelect: () => store.wrap(ids) },
      { label: 'Ungroup', icon: 'box', disabled: !node || !node.children.length || root, hint: 'Ctrl+Shift+G', onSelect: () => store.unwrap(ids[0]) },
      { label: node?.locked ? 'Unlock' : 'Lock', icon: 'lock', disabled: !node || root, onSelect: () => ids.forEach((i) => store.setNodeField(i, 'locked', !node.locked)) },
      { label: 'Hide at this size', icon: 'eye-off', disabled: !node || root, onSelect: () => store.setStyle(ids, { hide: true }) },
      { label: 'Move up', icon: 'chevron-up', disabled: !found?.parent, onSelect: () => store.moveBy(ids[0], -1) },
      { label: 'Move down', icon: 'chevron-down', disabled: !found?.parent, onSelect: () => store.moveBy(ids[0], 1) },
      '-',
      { label: 'Delete', icon: 'trash', danger: true, disabled: !node || root, hint: 'Del', onSelect: () => store.remove(ids) },
    ]);
  }

  /** Position/size of a node in percent of its parent frame (for alignment tools). */
  function measure(id) {
    const found = store.find(id);
    const el = qEl(id);
    const fe = found?.parent && qEl(found.parent.id);
    if (!el || !fe) return null;
    const r = rectOf(el);
    const f = rectOf(fe);
    return { x: ((r.left - f.left) / f.width) * 100, y: ((r.top - f.top) / f.height) * 100, w: (r.width / f.width) * 100, h: (r.height / f.height) * 100 };
  }

  function align(kind) {
    const ids = store.selection.filter((id) => {
      const f = store.find(id);
      return f?.parent && layoutOf(f.parent) === 'frame' && !f.node.locked;
    });
    if (!ids.length) return toast('Alignment works on items inside a Frame layout.');
    const m = Object.fromEntries(ids.map((id) => [id, measure(id)]).filter(([, v]) => v));
    const list = Object.values(m);
    const bounds = ids.length > 1 ? { x0: Math.min(...list.map((v) => v.x)), x1: Math.max(...list.map((v) => v.x + v.w)), y0: Math.min(...list.map((v) => v.y)), y1: Math.max(...list.map((v) => v.y + v.h)) } : { x0: 0, x1: 100, y0: 0, y1: 100 };
    const map = {};
    for (const [id, v] of Object.entries(m)) {
      const p = { x: v.x, y: v.y, w: round(v.w, 1), h: round(v.h, 1) };
      if (kind === 'left') p.x = bounds.x0;
      if (kind === 'right') p.x = bounds.x1 - v.w;
      if (kind === 'center-h') p.x = (bounds.x0 + bounds.x1) / 2 - v.w / 2;
      if (kind === 'top') p.y = bounds.y0;
      if (kind === 'bottom') p.y = bounds.y1 - v.h;
      if (kind === 'center-v') p.y = (bounds.y0 + bounds.y1) / 2 - v.h / 2;
      map[id] = { x: round(p.x, 1), y: round(p.y, 1), w: p.w, h: p.h };
    }
    store.setStyleEach(map, { bp: bp(), label: 'Align' });
  }

  function zoomToSelection() {
    const el = qEl(store.selection[0] || '');
    if (!el) return;
    const r = rectOf(el);
    const z = clamp(Math.min((scroller.clientWidth - 80) / Math.max(r.width, 1), (scroller.clientHeight - 100) / Math.max(r.height, 1)), 0.25, 2);
    store.setView({ zoom: round(Math.min(z, 1.5), 2) });
    requestAnimationFrame(() => el.scrollIntoView({ block: 'center', inline: 'center' }));
  }

  // ---------------------------------------------------------------- width grip + zoom

  widthGrip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    widthGrip.setPointerCapture(e.pointerId);
    const startW = store.view.width;
    const startX = e.clientX;
    const move = (ev) => store.setWidth(startW + (ev.clientX - startX) / zoom());
    const up = () => {
      widthGrip.removeEventListener('pointermove', move);
      widthGrip.removeEventListener('pointerup', up);
    };
    widthGrip.addEventListener('pointermove', move);
    widthGrip.addEventListener('pointerup', up);
  });

  scroller.addEventListener('wheel', (e) => {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    store.setView({ zoom: clamp(round(zoom() * (e.deltaY < 0 ? 1.1 : 1 / 1.1), 2), 0.25, 4) });
  }, { passive: false });
  new ResizeObserver(() => (viewport(), draw())).observe(scroller);

  // ---------------------------------------------------------------- store wiring

  store.on('project', () => scheduleRender());
  store.on('selection', () => {
    if (state.editing) commitEdit();
    scheduleDraw();
    const id = store.selection[0];
    const el = id && qEl(id);
    if (id && !el) state.reveal = true;
    if (el && !state.drag) {
      const r = rectOf(el);
      const vh = win().innerHeight;
      if (r.bottom < 0 || r.top > vh) el.scrollIntoView({ block: 'center' });
    }
  });
  store.on('view', (patch) => {
    viewport();
    if (patch && ('mode' in patch || 'pageId' in patch || 'bench' in patch || 'stage' in patch)) scheduleRender();
    else scheduleDraw();
  });

  viewport();
  render();

  return {
    render,
    draw,
    startEdit,
    commitEdit,
    align,
    measure,
    zoomToSelection,
    makeNode,
    makePlaced,
    get editing() {
      return !!state.editing;
    },
    get lastOut() {
      return state.lastOut;
    },
    get iframe() {
      return iframe;
    },
    isInlineFocus: () => !!state.editing,
  };
}
