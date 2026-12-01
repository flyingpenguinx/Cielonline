// Field notes: a pad you keep open while you build, for writing down what felt wrong, confusing or missing.
//
// Each note is saved with what you were looking at (panel, screen size, page, the selected element and its
// settings, the last few things you did), and the whole notebook also records what you did in order, so a
// note like "this was annoying" can be traced to the exact steps. The notebook lives in this browser and is
// copied to Builder/feedback/ by the builder's own server, so the next round of work can be done from it.

import { benchPath } from '../core/bench.js';
import { NOTE_CATEGORIES, addNote, emptyNotebook, normalizeNotebook, notebookToMarkdown, pushTrail } from '../core/notes.js';
import { BP_META, NODE_TYPES, countNodes } from '../core/schema.js';
import { clamp, debounce, download, h, icon, modal, showMenu, toast } from './dom.js';

const KEY = 'cielonline-builder-notes';
const SYNC_DELAY = 1500;
const OWN_LABELS = { load: 'Opened a project' };

const plainText = (html) => String(html || '').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
const shorten = (s, n) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const hhmm = (ms) => new Date(ms).toTimeString().slice(0, 5);

function nodeName(node) {
  const base = node.name || NODE_TYPES[node.type]?.label || node.type;
  const text = shorten(plainText(node.props?.html), 40);
  return text && text !== base ? `${base} “${text}”` : base;
}

/** The long strings (pasted code, data URLs) are cut so the settings stay readable and small. */
const trimLong = (key, value) => (typeof value === 'string' && value.length > 160 ? `${value.slice(0, 160)}…` : value);

export function createNotes({ store, tabLabel = () => '', issueCount = () => 0 }) {
  let nb = load();
  let isOpen = false;
  let kind = 'bug';
  let sync = { state: 'idle', where: '' };
  let storageFailed = false;
  let syncing = false;
  let dirty = false;
  const seen = { mode: store.view.mode, bench: store.view.bench, stage: store.view.stage, bp: store.view.bp, pageId: store.view.pageId };

  function load() {
    try {
      const saved = normalizeNotebook(JSON.parse(localStorage.getItem(KEY) || 'null'));
      if (saved) return saved;
    } catch {
      // unreadable or blocked storage: start a fresh notebook
    }
    return emptyNotebook(store.project.name);
  }

  // ---------------------------------------------------------------- what the tester was looking at

  function context() {
    const { project, view, selection } = store;
    const page = project.pages.find((p) => p.id === view.pageId) || project.pages[0];
    const picked = selection
      .map((id) => {
        const found = store.find(id);
        return found ? { id, name: nodeName(found.node), type: found.node.type, path: benchPath(project, id).map((n) => n.name || NODE_TYPES[n.type]?.label || n.type).join(' › ') } : null;
      })
      .filter(Boolean);
    const first = picked[0] && store.find(picked[0].id).node;
    const benchNode = view.bench ? store.find(view.bench)?.node : null;
    const shared = [project.shared?.header, project.shared?.footer].filter(Boolean);
    return {
      tab: tabLabel(),
      mode: view.mode,
      bp: BP_META[view.bp]?.label || view.bp,
      width: view.width,
      zoom: view.zoom,
      page: page.name,
      bench: benchNode ? { name: nodeName(benchNode), stage: view.stage } : null,
      selection: picked,
      detail: first ? JSON.stringify({ props: first.props, style: first.style }, trimLong, 2) : '',
      recent: nb.trail.slice(-6).map((t) => (t.n > 1 ? `${t.label} ×${t.n}` : t.label)),
      stats: { pages: project.pages.length, nodes: [...project.pages.map((p) => p.root), ...shared].reduce((sum, n) => sum + countNodes(n), 0), issues: issueCount() },
      viewport: { w: innerWidth, h: innerHeight },
    };
  }

  function whereLine(ctx) {
    return [ctx.tab, ctx.bp, ctx.selection[0]?.name || (ctx.page ? `page “${ctx.page}”` : '')].filter(Boolean).join(' · ');
  }

  // ---------------------------------------------------------------- keeping it: this browser, then the folder

  const saveLocal = debounce(() => {
    try {
      nb.project = store.project.name;
      localStorage.setItem(KEY, JSON.stringify(nb));
      storageFailed = false;
    } catch {
      storageFailed = true;
    }
    paintStatus();
  }, 500);

  async function syncNow({ keepalive = false } = {}) {
    if (!nb.notes.length) return;
    if (syncing) {
      dirty = true;
      return;
    }
    syncing = true;
    dirty = false;
    sync = { state: 'saving', where: sync.where };
    paintStatus();
    try {
      nb.project = store.project.name;
      const body = JSON.stringify(nb);
      const res = await fetch('/__feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Builder-Notes': '1' },
        body,
        keepalive: keepalive && body.length < 60000,
      });
      if (!res.ok) throw new Error(String(res.status));
      const reply = await res.json();
      sync = { state: 'saved', where: `${reply.dir}/${reply.file}` };
    } catch {
      sync = { state: 'offline', where: '' };
    }
    syncing = false;
    paintStatus();
    if (dirty) syncSoon();
  }
  const syncSoon = debounce(syncNow, SYNC_DELAY);

  function changed() {
    saveLocal();
    if (nb.notes.length) syncSoon();
    paintList();
  }

  function record(label) {
    pushTrail(nb, OWN_LABELS[label] || label);
    saveLocal();
    if (nb.notes.length) syncSoon();
  }

  store.on('project', (detail) => detail?.label && record(detail.label));
  store.on('view', () => {
    const v = store.view;
    if (v.mode !== seen.mode) record(v.mode === 'preview' ? 'Switched to Preview' : 'Switched to Edit');
    if (v.bench !== seen.bench) record(v.bench ? 'Opened a piece on the workbench' : 'Left the workbench');
    if (v.stage !== seen.stage && v.bench) record(`Workbench background: ${v.stage}`);
    if (v.bp !== seen.bp) record(`Screen size: ${BP_META[v.bp]?.label || v.bp}`);
    if (v.pageId !== seen.pageId) record('Changed page');
    Object.assign(seen, { mode: v.mode, bench: v.bench, stage: v.stage, bp: v.bp, pageId: v.pageId });
    paintContext();
  });
  store.on('selection', paintContext);

  // ---------------------------------------------------------------- the pad

  const field = h('textarea', { class: 'in notes__text', id: 'notes-text', rows: 4, maxlength: 4000, spellcheck: true, placeholder: 'What did you try, what happened, and what did you expect?' });
  const kindHint = h('p', { class: 'notes__kindhint' });
  const kinds = h(
    'fieldset',
    { class: 'notes__kinds' },
    h('legend', { class: 'notes__sr' }, 'Kind of note'),
    NOTE_CATEGORIES.map((c) =>
      h(
        'label',
        { class: 'notes__kind', title: c.hint },
        h('input', { type: 'radio', name: 'notes-kind', value: c.id, checked: c.id === kind, onchange: () => {
          kind = c.id;
          paintKindHint();
        } }),
        h('span', null, c.label),
      ),
    ),
  );
  const contextLine = h('p', { class: 'notes__context' });
  const addButton = h('button', { type: 'button', class: 'btn btn--primary btn--small', onclick: add }, 'Add note');
  const list = h('ul', { class: 'notes__list', 'aria-label': 'Notes so far' });
  const status = h('p', { class: 'notes__status', role: 'status' });
  const countBadge = h('span', { class: 'notes__count', hidden: true });

  const downloadButton = h('button', { type: 'button', class: 'btn btn--small', 'aria-haspopup': 'menu', onclick: (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    showMenu(r.left, r.top - 112, [
      { label: 'Download as Markdown (.md)', icon: 'download', onSelect: () => download(`field-notes-${nb.id}.md`, notebookToMarkdown(nb), 'text/markdown') },
      { label: 'Download as JSON (.json)', icon: 'download', onSelect: () => download(`field-notes-${nb.id}.json`, `${JSON.stringify(nb, null, 2)}\n`, 'application/json') },
      { label: 'Copy as Markdown', icon: 'save', onSelect: () => navigator.clipboard?.writeText(notebookToMarkdown(nb)).then(() => toast('Copied. Paste it anywhere.', 'success'), () => toast('Could not copy. Use Download instead.', 'error')) },
    ]);
  } }, icon('download', 14), 'Download notes');
  const newButton = h('button', { type: 'button', class: 'btn btn--small', onclick: startNew }, 'Start new notebook');

  const closeButton = h('button', { type: 'button', class: 'icon-btn', title: 'Close notes (N)', 'aria-label': 'Close notes', onclick: () => toggle(false) }, icon('x'));
  const head = h('header', { class: 'notes__head', title: 'Drag to move this pad out of the way. Double-click to put it back.' }, h('strong', null, 'Field notes'), closeButton);
  const el = h(
    'aside',
    { class: 'notes', id: 'field-notes', 'aria-label': 'Field notes', hidden: true },
    head,
    h(
      'div',
      { class: 'notes__body' },
      h('label', { class: 'field__label', for: 'notes-text' }, 'What did you notice?'),
      field,
      kinds,
      kindHint,
      contextLine,
      h('div', { class: 'notes__add' }, addButton, h('span', { class: 'notes__tip' }, h('kbd', null, 'Ctrl+Enter'), ' adds it')),
      list,
    ),
    h('footer', { class: 'notes__foot' }, status, h('div', { class: 'notes__foot-actions' }, downloadButton, newButton)),
  );

  // Typing, Delete and the arrow keys in here must never reach the editor's own shortcuts (Delete would remove the selection).
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      toggle(false);
    } else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && e.target === field) {
      e.preventDefault();
      add();
    }
  });

  const button = h('button', { type: 'button', class: 'btn btn--small', 'aria-expanded': 'false', 'aria-controls': 'field-notes', title: 'Write down what to change as you work (N)', onclick: () => toggle() }, icon('pen', 14), 'Notes', countBadge);

  function add() {
    const note = addNote(nb, { text: field.value, category: kind, context: context() });
    if (!note) {
      toast(field.value.trim() ? 'This notebook is full. Start a new one.' : 'Write something first.');
      field.focus();
      return;
    }
    field.value = '';
    changed();
    syncNow();
    field.focus();
  }

  async function startNew() {
    const kept = sync.state === 'saved' ? `It stays saved in ${sync.where.replace(/\/[^/]*$/, '')}.` : 'It is only in this browser, so download it first if you want to keep it.';
    const answer = await modal({
      title: 'Start a new notebook?',
      body: h('p', null, `Your ${nb.notes.length} ${nb.notes.length === 1 ? 'note' : 'notes'} will be cleared from this pad. ${kept}`),
      actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'new', label: 'Start new notebook', primary: true }],
    });
    if (answer !== 'new') return;
    syncSoon.cancel();
    nb = emptyNotebook(store.project.name);
    sync = { state: 'idle', where: '' };
    saveLocal.flush();
    paintList();
    field.focus();
  }

  function paintKindHint() {
    kindHint.textContent = NOTE_CATEGORIES.find((c) => c.id === kind)?.hint || '';
  }

  function paintContext() {
    if (!isOpen) return;
    const c = context();
    contextLine.textContent = `Saved with the note: ${[c.tab && `${c.tab} panel`, c.mode === 'preview' ? 'Preview' : 'Edit', `${c.bp} (${c.width}px)`, `page “${c.page}”`, c.bench && `working on “${c.bench.name}”`, c.selection.length && `${c.selection[0].name} selected`].filter(Boolean).join(' · ')}.`;
  }

  function paintStatus() {
    const messages = {
      idle: nb.notes.length ? '' : 'Nothing to save yet.',
      saving: 'Saving…',
      saved: `Saved to ${sync.where}`,
      offline: 'Kept in this browser only. The builder’s server did not take it, so use Download notes to keep a copy.',
    };
    status.textContent = storageFailed && sync.state !== 'saved' ? 'Not saved: this browser blocks storage. Use Download notes to keep a copy.' : messages[sync.state];
  }

  function paintList() {
    const open = nb.notes.filter((n) => n.status === 'open').length;
    countBadge.hidden = !open;
    countBadge.textContent = String(open);
    list.replaceChildren(
      ...(nb.notes.length
        ? [...nb.notes].reverse().map(noteItem)
        : [h('li', { class: 'notes__empty' }, 'Nothing yet. Each note remembers the panel, screen size and element you had selected when you wrote it.')]),
    );
    paintStatus();
  }

  function noteItem(n) {
    const label = NOTE_CATEGORIES.find((c) => c.id === n.category)?.label || n.category;
    const where = whereLine(n.context);
    let armed = null;
    const del = h('button', { type: 'button', class: 'btn btn--small btn--quiet', 'aria-label': `Delete note ${n.id}`, onclick: () => {
      if (!armed) {
        del.textContent = 'Delete for good?';
        del.setAttribute('aria-label', `Confirm: delete note ${n.id}`);
        armed = setTimeout(() => {
          armed = null;
          del.textContent = 'Delete';
          del.setAttribute('aria-label', `Delete note ${n.id}`);
        }, 3000);
        return;
      }
      clearTimeout(armed);
      nb.notes = nb.notes.filter((x) => x.id !== n.id);
      changed();
      syncNow();
    } }, 'Delete');
    return h(
      'li',
      { class: `note note--${n.category}${n.status === 'done' ? ' is-done' : ''}` },
      h('div', { class: 'note__meta' }, h('span', { class: 'note__kind' }, label), h('span', { class: 'note__time' }, `${n.id} · ${hhmm(n.at)}`)),
      h('p', { class: 'note__text' }, n.text),
      where ? h('p', { class: 'note__where' }, where) : null,
      h('div', { class: 'note__actions' },
        h('button', { type: 'button', class: 'btn btn--small btn--quiet', 'aria-label': `${n.status === 'done' ? 'Reopen' : 'Mark done'}: note ${n.id}`, onclick: () => {
          n.status = n.status === 'done' ? 'open' : 'done';
          nb.updatedAt = Date.now();
          changed();
          syncNow();
        } }, n.status === 'done' ? 'Reopen' : 'Mark done'),
        del),
    );
  }

  function toggle(force) {
    isOpen = typeof force === 'boolean' ? force : !isOpen;
    const hadFocus = el.contains(document.activeElement);
    el.hidden = !isOpen;
    button.setAttribute('aria-expanded', String(isOpen));
    if (isOpen) {
      place();
      paintContext();
      field.focus();
    } else if (hadFocus) button.focus();
  }

  // The pad sits over the canvas, so it can be dragged aside; where it was left is remembered.
  let spot = null;
  try {
    const raw = JSON.parse(localStorage.getItem(`${KEY}-spot`) || 'null');
    if (Number.isFinite(raw?.x) && Number.isFinite(raw?.y)) spot = { x: raw.x, y: raw.y };
  } catch {
    spot = null;
  }

  function place() {
    if (!spot) {
      Object.assign(el.style, { left: '', top: '', right: '', bottom: '' });
      return;
    }
    const r = el.getBoundingClientRect();
    Object.assign(el.style, { left: `${clamp(spot.x, 0, Math.max(0, innerWidth - r.width))}px`, top: `${clamp(spot.y, 0, Math.max(0, innerHeight - r.height))}px`, right: 'auto', bottom: 'auto' });
  }

  let drag = null;
  head.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    const r = el.getBoundingClientRect();
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    head.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  head.addEventListener('pointermove', (e) => {
    if (!drag) return;
    spot = { x: e.clientX - drag.dx, y: e.clientY - drag.dy };
    place();
  });
  const drop = () => {
    if (!drag) return;
    drag = null;
    try {
      localStorage.setItem(`${KEY}-spot`, JSON.stringify(spot));
    } catch {
      // the position just is not remembered
    }
  };
  head.addEventListener('pointerup', drop);
  head.addEventListener('pointercancel', drop);
  head.addEventListener('dblclick', (e) => {
    if (e.target.closest('button')) return;
    spot = null;
    place();
    try {
      localStorage.removeItem(`${KEY}-spot`);
    } catch {
      // nothing to forget
    }
  });
  addEventListener('resize', () => isOpen && place());

  function flush() {
    saveLocal.flush();
    syncSoon.cancel();
    return syncNow({ keepalive: true });
  }

  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'hidden' && flush());

  paintKindHint();
  paintList();
  if (nb.notes.length) syncSoon();

  return {
    el,
    button,
    toggle,
    record,
    flush,
    get open() {
      return isOpen;
    },
    get notebook() {
      return nb;
    },
  };
}
