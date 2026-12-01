// Field notes: the notebook a tester fills in while working, so the next round of changes starts from
// what they actually ran into rather than from memory. DOM-free, so the editor, the server and the
// tests share one definition of what a notebook is and how it is written down.
//
// A notebook is untrusted input once it reaches the server (it is posted from the page), so
// `normalizeNotebook` rebuilds it field by field with caps instead of passing anything through.

export const NOTE_CATEGORIES = [
  { id: 'bug', label: 'Broken', hint: 'Something did not work or looked wrong' },
  { id: 'confusing', label: 'Confusing', hint: 'I could not tell what to do or what happened' },
  { id: 'missing', label: 'Missing', hint: 'I looked for something that is not there' },
  { id: 'idea', label: 'Idea', hint: 'It would be better if…' },
  { id: 'liked', label: 'Keep this', hint: 'This worked well, do not change it' },
];

export const LIMITS = { notes: 200, text: 4000, trail: 500, recent: 8, selection: 5, detail: 1500, body: 2 * 1024 * 1024 };

const CATEGORY_IDS = new Set(NOTE_CATEGORIES.map((c) => c.id));
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{5,39}$/;
const MODES = new Set(['edit', 'preview']);
const UNDO_LABEL = 'Undo or redo';

export const isNotebookId = (id) => typeof id === 'string' && ID_PATTERN.test(id);

const pad = (n) => String(n).padStart(2, '0');
const stamp = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};
const clock = (ms) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

/** `2026-12-01-1004-k3x9`: sorts by start time, and is safe to use as a file name. */
export function notebookId(now = Date.now(), rand = Math.random) {
  const d = new Date(now);
  const tail = Math.floor(rand() * 36 ** 4).toString(36).padStart(4, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}-${tail}`;
}

export function emptyNotebook(project = '', now = Date.now(), rand = Math.random) {
  return { v: 1, id: notebookId(now, rand), createdAt: now, updatedAt: now, project, notes: [], trail: [] };
}

// ---------------------------------------------------------------- cleaning

const clip = (value, max) => (typeof value === 'string' ? value.slice(0, max) : '');
const oneLine = (value, max) => clip(value, max * 2).replace(/[\u0000-\u001f\u007f\u2028\u2029]+/g, ' ').trim().slice(0, max);
const multiline = (value, max) => clip(value, max).replace(/\r\n?/g, '\n').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').trim();
const finite = (value, lo, hi, fallback = 0) => (Number.isFinite(value) ? Math.min(hi, Math.max(lo, value)) : fallback);
const time = (value, fallback) => (Number.isFinite(value) && value > 0 && value < 8.64e15 ? Math.round(value) : fallback);

function cleanContext(raw) {
  const c = raw && typeof raw === 'object' ? raw : {};
  const bench = c.bench && typeof c.bench === 'object' ? { name: oneLine(c.bench.name, 80), stage: oneLine(c.bench.stage, 20) } : null;
  const list = (v) => (Array.isArray(v) ? v : []);
  return {
    tab: oneLine(c.tab, 24),
    mode: MODES.has(c.mode) ? c.mode : 'edit',
    bp: oneLine(c.bp, 40),
    width: Math.round(finite(c.width, 0, 10000)),
    zoom: finite(c.zoom, 0, 10, 1),
    page: oneLine(c.page, 80),
    bench,
    selection: list(c.selection)
      .slice(0, LIMITS.selection)
      .map((s) => ({ id: oneLine(s?.id, 40), name: oneLine(s?.name, 80), type: oneLine(s?.type, 24), path: oneLine(s?.path, 200) })),
    detail: multiline(c.detail, LIMITS.detail),
    recent: list(c.recent).slice(-LIMITS.recent).map((s) => oneLine(s, 80)),
    stats: { pages: Math.round(finite(c.stats?.pages, 0, 1e5)), nodes: Math.round(finite(c.stats?.nodes, 0, 1e7)), issues: Math.round(finite(c.stats?.issues, 0, 1e5)) },
    viewport: { w: Math.round(finite(c.viewport?.w, 0, 1e5)), h: Math.round(finite(c.viewport?.h, 0, 1e5)) },
  };
}

/** A clean notebook rebuilt from anything that was parsed from JSON, or null if it is not one. */
export function normalizeNotebook(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw) || !isNotebookId(raw.id)) return null;
  const createdAt = time(raw.createdAt, Date.now());
  const seen = new Set();
  const notes = [];
  for (const n of Array.isArray(raw.notes) ? raw.notes.slice(0, LIMITS.notes) : []) {
    const text = multiline(n?.text, LIMITS.text);
    const id = oneLine(n?.id, 12) || `n${notes.length + 1}`;
    if (!text || seen.has(id)) continue;
    seen.add(id);
    notes.push({
      id,
      at: time(n.at, createdAt),
      text,
      category: CATEGORY_IDS.has(n.category) ? n.category : 'idea',
      status: n.status === 'done' ? 'done' : 'open',
      context: cleanContext(n.context),
    });
  }
  const trail = [];
  for (const t of Array.isArray(raw.trail) ? raw.trail.slice(-LIMITS.trail) : []) {
    const label = oneLine(t?.label, 80);
    if (label) trail.push({ at: time(t.at, createdAt), label, n: Math.round(finite(t.n, 1, 1e6, 1)) });
  }
  return { v: 1, id: raw.id, createdAt, updatedAt: time(raw.updatedAt, createdAt), project: oneLine(raw.project, 120), notes, trail };
}

// ---------------------------------------------------------------- editing

/** Adds a note (newest last) and returns it, or null if the text is empty or the notebook is full. */
export function addNote(notebook, { text, category = 'idea', context = null }, now = Date.now()) {
  const clean = multiline(text, LIMITS.text);
  if (!clean || notebook.notes.length >= LIMITS.notes) return null;
  const next = notebook.notes.reduce((max, n) => Math.max(max, Number(/^n(\d+)$/.exec(n.id)?.[1]) || 0), 0) + 1;
  const note = { id: `n${next}`, at: now, text: clean, category: CATEGORY_IDS.has(category) ? category : 'idea', status: 'open', context: cleanContext(context) };
  notebook.notes.push(note);
  notebook.updatedAt = now;
  return note;
}

/** Records what the tester did. A repeat of the last label is counted rather than listed again, and the oldest entries fall off. */
export function pushTrail(notebook, label, now = Date.now()) {
  const text = oneLine(label === 'history' ? UNDO_LABEL : label, 80);
  if (!text) return;
  const last = notebook.trail[notebook.trail.length - 1];
  if (last && last.label === text) {
    last.n += 1;
    last.at = now;
  } else {
    notebook.trail.push({ at: now, label: text, n: 1 });
    if (notebook.trail.length > LIMITS.trail) notebook.trail.shift();
  }
  notebook.updatedAt = now;
}

// ---------------------------------------------------------------- writing it down

const code = (s) => `\`${String(s).replace(/`/g, "'")}\``;
const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function where(c) {
  const parts = [];
  if (c.tab) parts.push(`${c.tab} panel`);
  parts.push(c.mode === 'preview' ? 'Preview' : 'Edit');
  if (c.bp) parts.push(c.width ? `${c.bp} (${c.width}px)` : c.bp);
  if (c.zoom && c.zoom !== 1) parts.push(`${Math.round(c.zoom * 100)}% zoom`);
  if (c.page) parts.push(`page “${c.page}”`);
  if (c.bench) parts.push(`working on “${c.bench.name}” (${c.bench.stage} background)`);
  return parts.join(' · ');
}

function noteBlock(note, index, lastDetail) {
  const c = note.context;
  const lines = [`${index}. **${note.id}** · ${stamp(note.at)}`, ...note.text.split('\n').map((l) => `   > ${l}`)];
  const facts = [];
  const place = where(c);
  if (place) facts.push(`Where: ${place}`);
  if (c.selection.length) facts.push(`Selected: ${c.selection.map((s) => `${s.name || s.type} (${s.type}${s.id ? `, ${s.id}` : ''})${s.path ? ` — ${s.path}` : ''}`).join('; ')}`);
  if (c.recent.length) facts.push(`Just before: ${c.recent.join(' → ')}`);
  if (c.viewport.w) facts.push(`Window: ${c.viewport.w}×${c.viewport.h}`);
  if (c.stats.nodes) facts.push(`Project: ${plural(c.stats.pages, 'page')}, ${plural(c.stats.nodes, 'element')}, ${plural(c.stats.issues, 'issue')} showing`);
  for (const f of facts) lines.push(`   - ${f}`);
  if (c.detail) {
    // Several notes about the same element would repeat the same block, so later ones point back to the first.
    if (lastDetail.has(c.detail)) lines.push(`   - Settings of the first selected element: same as ${lastDetail.get(c.detail)}`);
    else {
      lastDetail.set(c.detail, note.id);
      lines.push('   - Settings of the first selected element:', '', '     ```json', ...c.detail.split('\n').map((l) => `     ${l}`), '     ```');
    }
  }
  return lines.join('\n');
}

/** The notebook as Markdown, in the order someone fixing things wants to read it. */
export function notebookToMarkdown(input) {
  const nb = normalizeNotebook(input);
  if (!nb) throw new TypeError('Not a field-notes notebook');
  const open = nb.notes.filter((n) => n.status === 'open');
  const done = nb.notes.filter((n) => n.status === 'done');
  const out = [`# Field notes${nb.project ? `: ${nb.project}` : ''}`, ''];
  out.push(`Notebook ${code(nb.id)} · started ${stamp(nb.createdAt)} · last change ${stamp(nb.updatedAt)}`);
  out.push(`${plural(open.length, 'open note')}, ${done.length} done.`, '');

  let number = 0;
  const lastDetail = new Map();
  out.push('## Open notes', '');
  if (!open.length) out.push('_Nothing open._', '');
  for (const cat of NOTE_CATEGORIES) {
    const group = open.filter((n) => n.category === cat.id);
    if (!group.length) continue;
    out.push(`### ${cat.label} (${group.length})`, '');
    for (const note of group) out.push(noteBlock(note, ++number, lastDetail), '');
  }

  if (done.length) {
    out.push('## Done', '');
    for (const n of done) out.push(`- ~~${n.id}~~ ${n.text.split('\n')[0].slice(0, 120)}`);
    out.push('');
  }

  const actions = nb.trail.reduce((sum, t) => sum + t.n, 0);
  const undos = nb.trail.filter((t) => t.label === UNDO_LABEL).reduce((sum, t) => sum + t.n, 0);
  out.push('## What was done', '');
  out.push(nb.trail.length ? `${plural(actions, 'step')} recorded, ${undos} of them undo or redo (a lot of these in a row means something did not behave as expected).` : '_Nothing recorded._', '');
  for (const t of nb.trail) out.push(`- ${clock(t.at)} ${t.label}${t.n > 1 ? ` ×${t.n}` : ''}`);
  if (nb.trail.length) out.push('');
  return out.join('\n');
}
