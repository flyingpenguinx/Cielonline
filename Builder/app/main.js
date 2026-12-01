// Wires the editor together: store -> canvas, panels, inspector, toolbar, shortcuts, autosave.
// Nothing here knows how a site is compiled; that lives in ../core and is shared with Export.

import { resolveAt } from '../core/cascade.js';
import { benchPath } from '../core/bench.js';
import { BP_IDS, BP_META, NODE_TYPES } from '../core/schema.js';
import { buildStarter } from '../core/presets.js';
import { flattenTokens } from '../core/tokens.js';
import { createCanvas } from './canvas.js';
import { clamp, closeMenu, debounce, frame, h, icon, iconButton, modal, round, showMenu, toast } from './dom.js';
import { createInspector } from './inspector.js';
import { chooseStarter, exportZip, openJson, projectsDialog, saveJson } from './io.js';
import { loadLibrary } from './library.js';
import { createNotes } from './notes.js';
import { loadLast, saveProject } from './persist.js';
import { computeIssues, createAddPanel, createAssetsPanel, createIssuesPanel, createLayersPanel, createPagesPanel, createSitePanel, importFiles, openCodeView, pickAsset, summarize } from './panels.js';
import { createLooksPanel } from './looks.js';
import { saveSelectionAsPart } from './parts.js';
import { CLIP_PREFIX, createStore } from './store.js';

const BP_ICONS = { base: 'phone', md: 'tablet', lg: 'laptop', xl: 'monitor' };
const EDITABLE = new Set(['heading', 'text', 'button']);
const ZOOMS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2];
const STAGES = [
  ['site', 'Site', 'On your site’s own background'],
  ['light', 'Light', 'On white, to check it holds up on a light page'],
  ['dark', 'Dark', 'On near-black, to check it holds up on a dark page'],
  ['checker', 'Grid', 'On a checkerboard, to see transparency and exact edges'],
  ['page', 'In page', 'In the whole page, with the rest of the page shown around it'],
];

loadLibrary();
const saved = await loadFirst();
const store = createStore(saved || buildStarter('blank'));
const ui = {};

const env = {
  tokens: () => store.project.tokens,
  index: (() => {
    let rev = -1;
    let map = null;
    return () => {
      if (rev !== store.rev) {
        map = flattenTokens(store.project.tokens);
        rev = store.rev;
      }
      return map;
    };
  })(),
  assets: () => store.project.assets,
  pages: () => store.project.pages,
  site: () => store.project.site,
  pickAsset: () => pickAsset(store),
  issuesFor: (id) => currentIssues().filter((i) => i.nodeId === id),
};

// ---------------------------------------------------------------- issues (lint + compile warnings)

let issues = [];
let issuesRev = -1;
function currentIssues() {
  if (issuesRev !== store.rev) {
    issues = computeIssues(store.project, ui.canvas?.lastOut?.warnings || []);
    issuesRev = store.rev;
  }
  return issues;
}

// ---------------------------------------------------------------- layout

const app = document.getElementById('app');
const left = h('aside', { class: 'side side--left', 'aria-label': 'Add and organise' });
const canvasHost = h('div', { class: 'canvas-host' });
const right = h('aside', { class: 'side side--right', 'aria-label': 'Inspector' });
const ctxBar = h('div', { class: 'ctxbar', role: 'toolbar', 'aria-label': 'Selection tools' });
const benchBar = h('div', { class: 'benchbar', role: 'toolbar', 'aria-label': 'Workbench', hidden: true });
const centre = h('main', { class: 'centre' }, ctxBar, benchBar, canvasHost);
const topbar = h('header', { class: 'topbar' });
app.append(topbar, left, centre, right);

ui.canvas = createCanvas({
  store,
  host: canvasHost,
  shortcuts: (e) => onShortcut(e),
  onCompiled: (out) => {
    issues = computeIssues(store.project, out.warnings);
    issuesRev = store.rev;
    if (!ui.ready) return;
    paintBadge();
    if (activeTab === 'issues') panels.issues.refresh();
    ui.inspector?.refresh();
  },
});
const canvas = ui.canvas;

const panels = {
  add: createAddPanel({ store, canvas }),
  layers: createLayersPanel({ store }),
  pages: createPagesPanel({ store }),
  looks: createLooksPanel({ store }),
  site: createSitePanel({ store, env }),
  files: createAssetsPanel({ store }),
  issues: createIssuesPanel({ store, getIssues: currentIssues }),
};
const TABS = [
  ['add', 'Add', 'plus'],
  ['layers', 'Layers', 'layers'],
  ['pages', 'Pages', 'page'],
  ['looks', 'Looks', 'palette'],
  ['site', 'Site', 'sliders'],
  ['files', 'Files', 'image'],
  ['issues', 'Issues', 'alert'],
];
let activeTab = 'add';

const rail = h('div', { class: 'rail', role: 'tablist', 'aria-label': 'Panels' });
const panelHost = h('div', { class: 'side__panels' });
const tabButtons = {};
for (const [id, label, ic] of TABS) {
  const badge = id === 'issues' ? h('span', { class: 'badge', hidden: true }) : null;
  tabButtons[id] = h('button', { type: 'button', role: 'tab', class: 'rail__btn', id: `tab-${id}`, 'aria-controls': `panel-${id}`, onclick: () => showTab(id) }, icon(ic, 18), h('span', null, label), badge);
  panels[id].el.id = `panel-${id}`;
  panels[id].el.setAttribute('role', 'tabpanel');
  panels[id].el.setAttribute('aria-labelledby', `tab-${id}`);
  rail.append(tabButtons[id]);
  panelHost.append(panels[id].el);
}
left.append(rail, panelHost);

ui.inspector = createInspector({ store, env, host: right, canvas });

function showTab(id) {
  if (id !== activeTab) notes.record(`Opened the ${TABS.find(([tid]) => tid === id)[1]} panel`);
  activeTab = id;
  for (const [tid] of TABS) {
    const on = tid === id;
    tabButtons[tid].setAttribute('aria-selected', String(on));
    tabButtons[tid].tabIndex = on ? 0 : -1;
    panels[tid].el.hidden = !on;
  }
  panels[id].refresh();
  if (id === 'layers') panels.layers.onSelection();
}

rail.addEventListener('keydown', (e) => {
  const i = TABS.findIndex(([id]) => id === activeTab);
  const next = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? i + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? i - 1 : null;
  if (next === null) return;
  e.preventDefault();
  const [id] = TABS[(next + TABS.length) % TABS.length];
  showTab(id);
  tabButtons[id].focus();
});

// ---------------------------------------------------------------- topbar

const nameInput = h('input', { class: 'in in--bare topbar__name', type: 'text', 'aria-label': 'Project name', onchange: (e) => store.setProjectName(e.target.value.trim() || store.project.name) });
const pageSelect = h('select', { class: 'in topbar__page', 'aria-label': 'Page being edited', onchange: (e) => store.setView({ pageId: e.target.value }) });
const undoBtn = iconButton('undo', 'Undo (Ctrl+Z)', () => store.undo());
const redoBtn = iconButton('redo', 'Redo (Ctrl+Shift+Z)', () => store.redo());
const bpButtons = BP_IDS.map((id) => h('button', { type: 'button', class: 'seg__btn', title: `${BP_META[id].label} · ${BP_META[id].preview}px`, 'aria-label': BP_META[id].label, 'aria-pressed': 'false', dataset: { bp: id }, onclick: () => store.setBreakpoint(id) }, icon(BP_ICONS[id], 16)));
const widthInput = h('input', { class: 'in in--num', type: 'number', min: 280, max: 2400, step: 10, 'aria-label': 'Preview width in pixels', onchange: (e) => store.setWidth(+e.target.value || store.view.width) });
const zoomSelect = h('select', { class: 'in topbar__zoom', 'aria-label': 'Zoom', onchange: (e) => (e.target.value === 'fit' ? fit() : store.setView({ zoom: +e.target.value })) },
  h('option', { value: 'fit' }, 'Fit'),
  ZOOMS.map((z) => h('option', { value: String(z) }, `${Math.round(z * 100)}%`)));
const gridBtn = h('button', { type: 'button', class: 'icon-btn', title: 'Layout grid overlay', 'aria-label': 'Layout grid overlay', 'aria-pressed': 'false', onclick: () => store.setView({ grid: !store.view.grid }) }, icon('grid'));
const focusBtn = h('button', { type: 'button', class: 'icon-btn', title: 'Focus on the selected element (dims the rest)', 'aria-label': 'Focus on selection', 'aria-pressed': 'false', onclick: () => store.setView({ focusId: store.view.focusId ? null : store.selection[0] || null }) }, icon('focus'));
const modeEdit = h('button', { type: 'button', class: 'seg__btn seg__btn--text', 'aria-pressed': 'true', onclick: () => store.setView({ mode: 'edit' }) }, 'Edit');
const modePreview = h('button', { type: 'button', class: 'seg__btn seg__btn--text', 'aria-pressed': 'false', onclick: () => store.setView({ mode: 'preview' }) }, icon('play', 14), 'Preview');
const issuesBtn = h('button', { type: 'button', class: 'btn btn--small topbar__issues', onclick: () => showTab('issues') });
const fileBtn = h('button', { type: 'button', class: 'btn btn--small', 'aria-haspopup': 'menu', onclick: (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  showMenu(r.left, r.bottom + 4, [
    { label: 'Start from a template…', icon: 'sparkles', onSelect: () => chooseStarter(store) },
    { label: 'My projects…', icon: 'folder', onSelect: () => projectsDialog(store) },
    '-',
    { label: 'Open project file…', icon: 'upload', onSelect: () => openJson(store) },
    { label: 'Save project file', icon: 'save', hint: 'Ctrl+S', onSelect: () => saveJson(store) },
    '-',
    { label: 'Keyboard shortcuts', icon: 'cursor', hint: '?', onSelect: showShortcuts },
  ]);
} }, icon('folder', 14), 'File');
const codeBtn = h('button', { type: 'button', class: 'btn btn--small', onclick: () => openCodeView(store) }, icon('code', 14), 'Code');
const exportBtn = h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => exportZip(store) }, icon('download', 14), 'Export');
const saveState = h('span', { class: 'topbar__saved', role: 'status' });

const notes = createNotes({
  store,
  tabLabel: () => TABS.find(([id]) => id === activeTab)?.[1] || '',
  issueCount: () => {
    const counts = summarize(currentIssues());
    return counts.error + counts.warn;
  },
});
document.body.append(notes.el);

topbar.append(
  h('div', { class: 'topbar__group topbar__brand' }, h('h1', null, 'Cielonline'), nameInput, saveState),
  h('div', { class: 'topbar__group topbar__centre' },
    pageSelect,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Screen size' }, bpButtons),
    widthInput, h('span', { class: 'topbar__unit' }, 'px'),
    zoomSelect, gridBtn, focusBtn,
    h('div', { class: 'seg', role: 'group', 'aria-label': 'Mode' }, modeEdit, modePreview)),
  h('div', { class: 'topbar__group topbar__right' }, undoBtn, redoBtn, issuesBtn, notes.button, fileBtn, codeBtn, exportBtn),
);

function paintBadge() {
  const counts = summarize(currentIssues());
  const n = counts.error + counts.warn;
  issuesBtn.replaceChildren(icon('alert', 14), n ? `${n} to check` : 'All clear');
  issuesBtn.classList.toggle('is-bad', counts.error > 0);
  issuesBtn.classList.toggle('is-warn', counts.error === 0 && counts.warn > 0);
  issuesBtn.title = `${counts.error} must fix, ${counts.warn} to check, ${counts.info} tips`;
  const b = tabButtons.issues.querySelector('.badge');
  b.hidden = !n;
  b.textContent = String(n);
  b.classList.toggle('badge--error', counts.error > 0);
}

function paintTopbar() {
  const project = store.project;
  if (document.activeElement !== nameInput) nameInput.value = project.name;
  pageSelect.replaceChildren(...project.pages.map((p) => h('option', { value: p.id, selected: p.id === store.view.pageId }, p.name)));
  pageSelect.value = store.view.pageId;
  undoBtn.disabled = !store.canUndo;
  redoBtn.disabled = !store.canRedo;
  undoBtn.title = store.canUndo ? `Undo ${store.undoLabel} (Ctrl+Z)` : 'Nothing to undo';
  redoBtn.title = store.canRedo ? `Redo ${store.redoLabel} (Ctrl+Shift+Z)` : 'Nothing to redo';
}

function paintView() {
  const v = store.view;
  for (const b of bpButtons) b.setAttribute('aria-pressed', String(b.dataset.bp === v.bp));
  if (document.activeElement !== widthInput) widthInput.value = String(v.width);
  const known = ZOOMS.includes(v.zoom);
  if (!known && ![...zoomSelect.options].some((o) => o.dataset.custom)) zoomSelect.append(h('option', { value: String(v.zoom), dataset: { custom: '1' } }, `${Math.round(v.zoom * 100)}%`));
  const custom = zoomSelect.querySelector('[data-custom]');
  if (custom && known) custom.remove();
  else if (custom) {
    custom.value = String(v.zoom);
    custom.textContent = `${Math.round(v.zoom * 100)}%`;
  }
  zoomSelect.value = String(v.zoom);
  gridBtn.setAttribute('aria-pressed', String(v.grid));
  focusBtn.setAttribute('aria-pressed', String(!!v.focusId));
  modeEdit.setAttribute('aria-pressed', String(v.mode === 'edit'));
  modePreview.setAttribute('aria-pressed', String(v.mode === 'preview'));
  app.dataset.mode = v.mode;
}

function fit() {
  const room = canvasHost.clientWidth - 64;
  store.setView({ zoom: round(clamp(room / store.view.width, 0.25, 1), 2) });
}

// ---------------------------------------------------------------- context bar

const ALIGN = [
  ['left', 'align-left', 'Align left'],
  ['center-h', 'align-center-h', 'Centre horizontally'],
  ['right', 'align-right', 'Align right'],
  ['top', 'align-top', 'Align top'],
  ['center-v', 'align-center-v', 'Centre vertically'],
  ['bottom', 'align-bottom', 'Align bottom'],
];

function inFrame(id) {
  const f = store.find(id);
  return !!f?.parent && resolveAt(f.parent, store.view.bp).layout === 'frame';
}

function paintContext() {
  const ids = store.selection;
  if (store.view.mode === 'preview') {
    ctxBar.replaceChildren(h('span', { class: 'ctxbar__hint' }, 'Preview: links and pages work. Switch back to Edit to change things.'));
    return;
  }
  if (!ids.length) {
    ctxBar.replaceChildren(h('span', { class: 'ctxbar__hint' }, 'Click anything to select it. Double-click text to type. Drag to move. Press ? for shortcuts.'));
    return;
  }
  const node = store.find(ids[0])?.node;
  if (!node) return;
  const root = store.isRoot(ids[0]);
  const found = store.find(ids[0]);
  const isBench = ids.includes(store.view.bench);
  const parts = [h('span', { class: 'ctxbar__name' }, icon(NODE_TYPES[node.type]?.icon || 'box', 14), ids.length > 1 ? `${ids.length} selected` : node.name)];
  const benchable = ids.length === 1 && !isBench && !(found.root.kind === 'page' && !found.parent);
  if (benchable) {
    parts.push(h('span', { class: 'ctxbar__sep' }), h('button', { type: 'button', class: 'btn btn--small', title: 'Show only this piece, on its own, so you can work on the details (W)', onclick: () => store.enterBench() }, icon('bench', 14), 'Work on this'));
  }
  if (!root) {
    parts.push(
      h('button', { type: 'button', class: 'btn btn--small', title: 'Keep a copy in your library to use again in any project', onclick: () => saveSelectionAsPart(store) }, icon('save', 14), 'Save as part'),
      h('span', { class: 'ctxbar__sep' }),
      iconButton('chevron-up', 'Move up (Alt+↑)', () => store.moveBy(ids[0], -1), { disabled: !found?.parent || isBench }),
      iconButton('chevron-down', 'Move down (Alt+↓)', () => store.moveBy(ids[0], 1), { disabled: !found?.parent || isBench }),
      iconButton('copy', 'Duplicate (Ctrl+D)', () => store.duplicate(ids), { disabled: isBench }),
      iconButton('group', 'Group (Ctrl+G)', () => store.wrap(ids), { disabled: isBench }),
      iconButton(node.locked ? 'lock' : 'unlock', node.locked ? 'Unlock (L)' : 'Lock (L)', () => ids.forEach((id) => store.setNodeField(id, 'locked', !node.locked))),
      iconButton('eye-off', 'Hide at this screen size', () => store.setStyle(ids, { hide: true })),
      iconButton('zoomin', 'Zoom to selection', () => canvas.zoomToSelection()),
      iconButton('trash', 'Delete (Del)', () => store.remove(ids), { class: 'icon-btn icon-btn--danger' }),
    );
    if (ids.some(inFrame)) parts.push(h('span', { class: 'ctxbar__sep' }), ...ALIGN.map(([kind, ic, label]) => iconButton(ic, label, () => canvas.align(kind))));
  }
  ctxBar.replaceChildren(...parts);
}

// ---------------------------------------------------------------- workbench bar

const benchCrumb = h('span', { class: 'benchbar__crumb' });
const stageButtons = STAGES.map(([id, label, title]) => h('button', { type: 'button', class: 'seg__btn seg__btn--text', title, 'aria-pressed': 'false', dataset: { stage: id }, onclick: () => store.setView({ stage: id }) }, label));
benchBar.append(
  h('span', { class: 'benchbar__label' }, icon('bench', 14), 'Workbench'),
  benchCrumb,
  h('span', { class: 'benchbar__spacer' }),
  h('span', { class: 'benchbar__stagelabel' }, 'Show on'),
  h('div', { class: 'seg', role: 'group', 'aria-label': 'What to show the piece on' }, stageButtons),
  h('button', { type: 'button', class: 'btn btn--small btn--primary', title: 'Back to the whole page (W or Esc)', onclick: () => store.exitBench() }, icon('check', 14), 'Done'),
);

function paintBench() {
  const id = store.view.bench;
  const on = !!id && store.view.mode !== 'preview';
  benchBar.hidden = !on;
  app.dataset.bench = on ? '1' : '';
  if (!on) return;
  const trail = benchPath(store.project, id);
  benchCrumb.replaceChildren(...trail.flatMap((n, i) => {
    const label = i === 0 && store.find(id)?.root.kind === 'page' ? 'Page' : n.name;
    return [...(i ? [h('span', { class: 'benchbar__sep', 'aria-hidden': 'true' }, '›')] : []), h(i === trail.length - 1 ? 'strong' : 'span', null, label)];
  }));
  for (const b of stageButtons) b.setAttribute('aria-pressed', String(b.dataset.stage === store.view.stage));
}

// ---------------------------------------------------------------- clipboard + keyboard

const ownDoc = (e) => e.target?.ownerDocument ?? document;
const isTyping = (e) => {
  const t = e.target;
  return !!t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
};
const dialogOpen = () => !!document.querySelector('dialog[open]');

function copySelection() {
  const ids = store.selection.filter((id) => !store.isRoot(id));
  const text = ids.length ? store.copy(ids) : null;
  if (!text) return null;
  navigator.clipboard?.writeText(text).catch(() => {});
  return text;
}

function pasteText(text) {
  const ok = store.paste(typeof text === 'string' && text.startsWith(CLIP_PREFIX) ? text : undefined);
  if (!ok) toast('Nothing to paste yet. Copy an element first.');
}

function nudge(dx, dy) {
  const ids = store.selection.filter((id) => inFrame(id) && !store.find(id)?.node.locked);
  if (!ids.length) return false;
  const map = {};
  for (const id of ids) {
    const m = canvas.measure(id);
    if (m) map[id] = { x: round(m.x + dx, 1), y: round(m.y + dy, 1) };
  }
  if (!Object.keys(map).length) return false;
  store.setStyleEach(map, { bp: store.view.bp, coalesce: `nudge:${ids.join()}`, label: 'Nudge' });
  return true;
}

function onShortcut(e) {
  if (e.synthetic) {
    if (e.synthetic === 'copy') copySelection() && toast('Copied');
    else navigator.clipboard?.readText().then(pasteText, () => pasteText()).catch(() => pasteText());
    return;
  }
  if (e.type === 'copy' || e.type === 'cut') {
    if (isTyping(e) || canvas.isInlineFocus() || dialogOpen()) return;
    const text = copySelection();
    if (!text) return;
    e.clipboardData.setData('text/plain', text);
    e.preventDefault();
    if (e.type === 'cut') store.remove(store.selection);
    return;
  }
  if (e.type !== 'keydown' || e.defaultPrevented || dialogOpen() || isTyping(e) || canvas.isInlineFocus()) return;

  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const sel = store.selection;
  const once = (fn) => {
    e.preventDefault();
    fn();
  };

  if (mod) {
    if (key === 'z') return once(() => (e.shiftKey ? store.redo() : store.undo()));
    if (key === 'y') return once(() => store.redo());
    if (key === 'd' && sel.length) return once(() => store.duplicate(sel.filter((id) => !store.isRoot(id) && id !== store.view.bench)));
    if (key === 'g' && sel.length && !sel.includes(store.view.bench)) return once(() => (e.shiftKey ? store.unwrap(sel[0]) : store.wrap(sel)));
    if (key === 's') return once(() => saveProject(store.project).then(() => toast('Saved in this browser. Use File → Save project file to keep a copy.', 'success')));
    if (key === '0') return once(() => store.setView({ zoom: 1 }));
    if (key === '=' || key === '+') return once(() => store.setView({ zoom: clamp(round(store.view.zoom * 1.25, 2), 0.25, 4) }));
    if (key === '-') return once(() => store.setView({ zoom: clamp(round(store.view.zoom / 1.25, 2), 0.25, 4) }));
    // A keystroke inside the page canvas does not raise a clipboard event on this document, so paste directly.
    if (key === 'v' && ownDoc(e) !== document) return once(() => navigator.clipboard?.readText().then(pasteText, () => pasteText()).catch(() => pasteText()));
    return;
  }

  if (key === 'Delete' || key === 'Backspace') return sel.length && once(() => store.remove(sel));
  if (key === 'Escape') {
    return once(() => {
      if (store.view.focusId) return store.setView({ focusId: null });
      const found = sel[0] && store.find(sel[0]);
      // On the workbench, Esc walks up to the piece and then leaves it, so it never selects something that is not on screen
      if (store.view.bench && (!found || found.node.id === store.view.bench)) return store.exitBench();
      // Esc walks up one level at a time, including to the header or footer itself; otherwise the next "Add" would land in the page
      if (found?.parent) store.select([found.parent.id]);
      else store.select([]);
    });
  }
  if (key === 'w' && (sel.length || store.view.bench)) return once(() => (store.view.bench ? store.exitBench() : store.enterBench()));
  if (key === 'Enter' && sel.length === 1 && EDITABLE.has(store.find(sel[0])?.node.type)) return once(() => canvas.startEdit(sel[0]));
  if (key === 'l' && sel.length) return once(() => sel.filter((id) => !store.isRoot(id)).forEach((id) => store.setNodeField(id, 'locked', !store.find(id).node.locked)));
  if (key === 'n') return once(() => notes.toggle());
  if (key === '?') return once(showShortcuts);

  if (e.altKey && (key === 'ArrowUp' || key === 'ArrowDown') && sel.length === 1 && sel[0] !== store.view.bench) return once(() => store.moveBy(sel[0], key === 'ArrowUp' ? -1 : 1));
  if (key.startsWith('Arrow') && sel.length) {
    const step = e.shiftKey ? 5 : 1;
    const dx = key === 'ArrowRight' ? step : key === 'ArrowLeft' ? -step : 0;
    const dy = key === 'ArrowDown' ? step : key === 'ArrowUp' ? -step : 0;
    if (nudge(dx, dy)) e.preventDefault();
  }
}

document.addEventListener('keydown', onShortcut);
document.addEventListener('copy', onShortcut);
document.addEventListener('cut', onShortcut);
document.addEventListener('paste', (e) => {
  if (isTyping(e) || canvas.isInlineFocus() || dialogOpen()) return;
  const files = [...(e.clipboardData?.files || [])].filter((f) => f.type.startsWith('image/'));
  if (files.length) {
    e.preventDefault();
    importFiles(store, files);
    return;
  }
  e.preventDefault();
  pasteText(e.clipboardData?.getData('text/plain'));
});

function showShortcuts() {
  const rows = [
    ['Click / Shift+click', 'Select / add to selection'],
    ['Double-click or Enter', 'Edit text'],
    ['Drag', 'Move (in a Frame) or reorder'],
    ['Alt while dragging', 'Turn off snapping'],
    ['Shift while dragging', 'Lock to one direction'],
    ['Arrow keys', 'Nudge 1% (Shift: 5%) inside a Frame'],
    ['Alt+↑ / Alt+↓', 'Move earlier / later in order'],
    ['Esc', 'Select the parent, then nothing (on the workbench: the piece, then leave)'],
    ['W', 'Work on the selected piece on its own; press again to leave'],
    ['N', 'Open or close Field notes, to write down what should change'],
    ['Ctrl+D', 'Duplicate'],
    ['Ctrl+C / X / V', 'Copy, cut, paste (works between projects)'],
    ['Ctrl+G / Ctrl+Shift+G', 'Group / ungroup'],
    ['Del', 'Delete'],
    ['L', 'Lock / unlock'],
    ['Ctrl+Z / Ctrl+Shift+Z', 'Undo / redo'],
    ['Ctrl+scroll, Ctrl+ + / −, Ctrl+0', 'Zoom the canvas'],
    ['Ctrl+S', 'Save in this browser (it also saves as you work)'],
  ];
  modal({ title: 'Keyboard shortcuts', body: h('dl', { class: 'keys' }, rows.flatMap(([k, v]) => [h('dt', null, h('kbd', null, k)), h('dd', null, v)])), actions: [{ id: 'ok', label: 'Close', primary: true }] });
}

// ---------------------------------------------------------------- store wiring + autosave

const autosave = debounce(async () => {
  try {
    await saveProject(store.project);
    saveState.textContent = 'Saved';
  } catch {
    saveState.textContent = 'Not saved: browser storage is unavailable';
  }
}, 700);

const onProject = frame(() => {
  paintTopbar();
  paintContext();
  paintBadge();
  paintBench();
  const panel = panels[activeTab];
  panel.refresh();
  if (activeTab === 'layers') panel.onSelection?.();
});
store.on('project', () => {
  saveState.textContent = 'Saving…';
  autosave();
  onProject();
});
store.on('selection', () => {
  paintContext();
  if (activeTab === 'layers') panels.layers.onSelection();
});
store.on('view', (patch) => {
  paintView();
  paintTopbar();
  paintContext();
  paintBench();
  if (patch && ('pageId' in patch || 'bench' in patch) && (activeTab === 'layers' || activeTab === 'pages')) panels[activeTab].refresh();
  if (patch && 'bench' in patch && activeTab === 'layers') panels.layers.onSelection();
});

addEventListener('pagehide', () => autosave.flush());
document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && autosave.flush());
addEventListener('resize', closeMenu);

ui.ready = true;
paintTopbar();
paintView();
paintContext();
paintBench();
paintBadge();
showTab('add');
fit();
if (new URLSearchParams(location.search).has('debug')) window.cielonline = { store, canvas, panels, notes };

if (!saved) {
  await saveProject(store.project).catch(() => {});
  chooseStarter(store, { force: true });
}

async function loadFirst() {
  try {
    return await loadLast();
  } catch {
    return null;
  }
}
