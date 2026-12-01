import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, NOTE_CATEGORIES, addNote, emptyNotebook, isNotebookId, normalizeNotebook, notebookId, notebookToMarkdown, pushTrail } from '../core/notes.js';

const NOW = new Date(2026, 11, 1, 10, 4, 30).getTime();

const context = () => ({
  tab: 'Looks',
  mode: 'edit',
  bp: 'Phone',
  width: 390,
  zoom: 1,
  page: 'Home',
  bench: { name: 'Hero', stage: 'dark' },
  selection: [{ id: 'n_abc', name: 'Hero title', type: 'heading', path: 'Home › Hero › Hero title' }],
  detail: '{\n  "html": "Hi"\n}',
  recent: ['Add Heading', 'Edit text'],
  stats: { pages: 2, nodes: 31, issues: 3 },
  viewport: { w: 1440, h: 900 },
});

describe('notebook ids', () => {
  test('start with the local date and time, and are safe as file names', () => {
    const id = notebookId(NOW, () => 0.5);
    assert.match(id, /^2026-12-01-1004-[a-z0-9]{4}$/);
    assert.ok(isNotebookId(id));
  });

  test('refuse anything that could climb out of the notes folder', () => {
    for (const bad of ['', 'abc', '../escape-here', 'a/b/c-d-e-f', 'a\\b-c-d-e-f', 'UPPERCASE-ID-123', '-leading-dash', 'x'.repeat(41), 7, null, undefined]) {
      assert.equal(isNotebookId(bad), false, String(bad));
    }
  });
});

describe('adding notes and the trail', () => {
  test('notes are numbered, kept in order and carry what the tester was looking at', () => {
    const nb = emptyNotebook('My site', NOW, () => 0);
    const a = addNote(nb, { text: '  The colour picker jumps  ', category: 'bug', context: context() }, NOW + 1000);
    const b = addNote(nb, { text: 'Add a gradient tool', category: 'nonsense' }, NOW + 2000);
    assert.deepEqual(nb.notes.map((n) => n.id), ['n1', 'n2']);
    assert.equal(a.text, 'The colour picker jumps');
    assert.equal(a.context.selection[0].name, 'Hero title');
    assert.equal(b.category, 'idea', 'an unknown category falls back to idea');
    assert.equal(nb.updatedAt, NOW + 2000);
  });

  test('an empty note is not added, and the notebook is capped', () => {
    const nb = emptyNotebook('', NOW);
    assert.equal(addNote(nb, { text: '   \n ' }), null);
    for (let i = 0; i < LIMITS.notes + 5; i++) addNote(nb, { text: `note ${i}` });
    assert.equal(nb.notes.length, LIMITS.notes);
    assert.equal(new Set(nb.notes.map((n) => n.id)).size, LIMITS.notes);
  });

  test('a repeated step is counted instead of listed again, and undo gets a readable name', () => {
    const nb = emptyNotebook('', NOW);
    pushTrail(nb, 'Add Heading', NOW);
    pushTrail(nb, 'history', NOW + 1);
    pushTrail(nb, 'history', NOW + 2);
    pushTrail(nb, 'history', NOW + 3);
    pushTrail(nb, 'Add Heading', NOW + 4);
    assert.deepEqual(nb.trail.map((t) => [t.label, t.n]), [['Add Heading', 1], ['Undo or redo', 3], ['Add Heading', 1]]);
  });

  test('the trail keeps only the most recent steps', () => {
    const nb = emptyNotebook('', NOW);
    for (let i = 0; i < LIMITS.trail + 40; i++) pushTrail(nb, `step ${i}`, NOW + i);
    assert.equal(nb.trail.length, LIMITS.trail);
    assert.equal(nb.trail[0].label, 'step 40');
    assert.equal(nb.trail.at(-1).label, `step ${LIMITS.trail + 39}`);
  });
});

describe('normalizeNotebook', () => {
  const good = () => {
    const nb = emptyNotebook('My site', NOW, () => 0.25);
    addNote(nb, { text: 'One', category: 'missing', context: context() }, NOW + 5);
    pushTrail(nb, 'Add Heading', NOW + 6);
    return nb;
  };

  test('a real notebook survives a JSON round trip unchanged', () => {
    const nb = good();
    assert.deepEqual(normalizeNotebook(JSON.parse(JSON.stringify(nb))), nb);
  });

  test('rejects things that are not notebooks', () => {
    for (const bad of [null, 'text', 5, [], {}, { id: '../x' }, { id: 12 }]) {
      assert.equal(normalizeNotebook(bad), null);
    }
  });

  test('rebuilds every field with caps, so extra or oversized values do not get through', () => {
    const nb = normalizeNotebook({
      id: 'ok-id-123456',
      createdAt: 'yesterday',
      project: 'P'.repeat(1000),
      evil: '<script>',
      notes: [
        { id: 'n1', text: 'x'.repeat(LIMITS.text * 3), category: 'bug', status: 'done', at: NOW, extra: 1, context: { selection: Array.from({ length: 20 }, () => ({ id: 'a', name: 'b', type: 'c', path: 'd' })), detail: 'd'.repeat(10000), recent: Array.from({ length: 50 }, (_, i) => `r${i}`), mode: 'weird' } },
        { id: 'n1', text: 'a duplicate id is dropped' },
        { id: 'n3', text: '' },
        null,
        { id: 'n4', text: 'line one\r\nline two\u0000', category: 'x', status: 'whatever' },
      ],
      trail: [{ label: 'ok', n: -5, at: NOW }, { label: '', n: 1 }, 'junk'],
    });
    assert.equal(nb.project.length, 120);
    assert.equal(Number.isFinite(nb.createdAt), true);
    assert.equal('evil' in nb, false);
    assert.equal(nb.notes.length, 2);
    assert.equal(nb.notes[0].text.length, LIMITS.text);
    assert.equal(nb.notes[0].status, 'done');
    assert.equal('extra' in nb.notes[0], false);
    assert.equal(nb.notes[0].context.selection.length, LIMITS.selection);
    assert.equal(nb.notes[0].context.detail.length, LIMITS.detail);
    assert.equal(nb.notes[0].context.recent.length, LIMITS.recent);
    assert.equal(nb.notes[0].context.mode, 'edit');
    assert.equal(nb.notes[1].text, 'line one\nline two');
    assert.equal(nb.notes[1].category, 'idea');
    assert.equal(nb.notes[1].status, 'open');
    assert.deepEqual(nb.trail, [{ at: NOW, label: 'ok', n: 1 }]);
  });
});

describe('notebookToMarkdown', () => {
  test('lists open notes by kind with where they were made, then done notes, then what was done', () => {
    const nb = emptyNotebook('My site', NOW, () => 0.5);
    addNote(nb, { text: 'Picker jumps\nwhen I drag', category: 'bug', context: context() }, NOW + 1000);
    addNote(nb, { text: 'Want a gradient tool', category: 'idea' }, NOW + 2000);
    addNote(nb, { text: 'The workbench is great', category: 'liked' }, NOW + 3000);
    nb.notes[2].status = 'done';
    pushTrail(nb, 'Add Heading', NOW + 4000);
    pushTrail(nb, 'history', NOW + 5000);
    pushTrail(nb, 'history', NOW + 6000);

    const md = notebookToMarkdown(nb);
    assert.match(md, /^# Field notes: My site\n/);
    assert.match(md, /2 open notes, 1 done\./);
    assert.ok(md.indexOf('### Broken (1)') < md.indexOf('### Idea (1)'), 'kinds follow the order of NOTE_CATEGORIES');
    assert.ok(md.indexOf('## Open notes') < md.indexOf('## Done') && md.indexOf('## Done') < md.indexOf('## What was done'));
    assert.match(md, /1\. \*\*n1\*\* · 2026-12-01 10:04\n {3}> Picker jumps\n {3}> when I drag/);
    assert.match(md, /Where: Looks panel · Edit · Phone \(390px\) · page “Home” · working on “Hero” \(dark background\)/);
    assert.match(md, /Selected: Hero title \(heading, n_abc\) — Home › Hero › Hero title/);
    assert.match(md, /Just before: Add Heading → Edit text/);
    assert.match(md, /```json\n {5}\{\n {5} {2}"html": "Hi"/);
    assert.match(md, /~~n3~~ The workbench is great/);
    assert.match(md, /3 steps recorded, 2 of them undo or redo/);
    assert.match(md, /- \d\d:\d\d:\d\d Undo or redo ×2/);
    assert.doesNotMatch(md, /### Keep this/, 'a done note is not listed under open notes');
  });

  test('an element described in several notes has its settings written out once', () => {
    const nb = emptyNotebook('', NOW, () => 0);
    addNote(nb, { text: 'first', category: 'bug', context: context() }, NOW);
    addNote(nb, { text: 'second', category: 'bug', context: context() }, NOW + 1);
    const md = notebookToMarkdown(nb);
    assert.equal(md.match(/```json/g).length, 1);
    assert.match(md, /Settings of the first selected element: same as n1/);
  });

  test('an empty notebook still reads cleanly, and a bad one is refused', () => {
    const md = notebookToMarkdown(emptyNotebook('', NOW, () => 0));
    assert.match(md, /^# Field notes\n/);
    assert.match(md, /_Nothing open\._/);
    assert.match(md, /_Nothing recorded\._/);
    assert.throws(() => notebookToMarkdown({ id: 'x' }), TypeError);
  });

  test('every kind of note is offered with a label and a hint', () => {
    assert.equal(new Set(NOTE_CATEGORIES.map((c) => c.id)).size, NOTE_CATEGORIES.length);
    for (const c of NOTE_CATEGORIES) assert.ok(c.label && c.hint);
  });
});
