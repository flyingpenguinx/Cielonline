// Getting work in and out: export (ZIP of real files), project JSON, starters, saved projects.

import { compile } from '../core/compile.js';
import { lint, summarize } from '../core/lint.js';
import { slugify } from '../core/sanitize.js';
import { STARTERS, buildStarter } from '../core/presets.js';
import { zip } from '../core/zip.js';
import { download, h, icon, modal, pickFile, toast } from './dom.js';
import { deleteProject, listProjects, loadProject, saveProject } from './persist.js';

const FILE_KIND = 'cielonline-project';

export async function exportZip(store) {
  const project = store.project;
  const out = compile(project, { editor: false });
  const counts = summarize(lint(project, { compileWarnings: out.warnings }));
  if (counts.error) {
    const go = await modal({
      title: `${counts.error} thing${counts.error === 1 ? '' : 's'} to fix before publishing`,
      body: h('p', null, 'The Issues panel lists problems that would make this site hard to use or unreadable for some visitors. You can still export now and fix them later.'),
      actions: [{ id: 'cancel', label: 'Go back and fix' }, { id: 'ok', label: 'Export anyway', primary: true }],
    });
    if (go !== 'ok') return false;
  }
  const bytes = zip(out.files);
  const name = `${slugify(project.name, 'website')}.zip`;
  download(name, new Blob([bytes], { type: 'application/zip' }), 'application/zip');
  toast(`Exported ${out.files.length} files to ${name}`, 'success');
  return true;
}

export function saveJson(store) {
  const project = store.project;
  const payload = JSON.stringify({ kind: FILE_KIND, version: 1, project }, null, 2);
  download(`${slugify(project.name, 'website')}.cielonline.json`, payload, 'application/json');
  toast('Project file saved. It includes your images.', 'success');
}

export async function openJson(store) {
  const [file] = await pickFile('.json,application/json');
  if (!file) return false;
  try {
    const parsed = JSON.parse(await file.text());
    const project = parsed?.kind === FILE_KIND ? parsed.project : parsed;
    if (!project || !Array.isArray(project.pages)) throw new Error('This file does not look like a Cielonline project.');
    store.replaceProject(project);
    toast(`Opened “${store.project.name}”`, 'success');
    return true;
  } catch (e) {
    toast(`Could not open that file. ${e.message}`, 'error', 5000);
    return false;
  }
}

const isPristine = (project) => project.pages.length === 1 && !project.pages[0].root.children.length;

export async function chooseStarter(store, { force = false } = {}) {
  const grid = h('div', { class: 'starters' });
  let picked = null;
  const holder = { close: null };
  for (const s of STARTERS) {
    grid.append(h('button', { type: 'button', class: 'starter', onclick: () => {
      picked = s.id;
      holder.close?.();
    } }, h('span', { class: 'starter__icon' }, icon(s.id === 'blank' ? 'page' : 'sparkles', 28)), h('span', { class: 'starter__name' }, s.label), h('span', { class: 'starter__desc' }, s.description)));
  }
  const modalPromise = modal({ title: 'Start from…', wide: true, body: grid, actions: [{ id: 'cancel', label: 'Cancel' }] });
  queueMicrotask(() => {
    holder.close = () => grid.closest('dialog')?.querySelector('.modal__head .icon-btn')?.click();
  });
  await modalPromise;
  if (!picked) return false;
  if (!force && !isPristine(store.project)) {
    const ok = await modal({ title: 'Replace the current site?', body: h('p', null, 'Your current project is saved automatically and stays in “My projects”. The new starter opens in its place.'), actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'ok', label: 'Use this starter', primary: true }] });
    if (ok !== 'ok') return false;
  }
  const previous = store.project;
  store.replaceProject(buildStarter(picked));
  if (!isPristine(previous)) saveProject(previous).catch(() => {});
  return true;
}

export async function projectsDialog(store) {
  await saveProject(store.project).catch(() => {});
  const rows = await listProjects().catch(() => []);
  const list = h('div', { class: 'projects' });
  let chosen = null;
  const close = () => list.closest('dialog')?.querySelector('.modal__head .icon-btn')?.click();
  const paint = (items) => {
    list.replaceChildren(
      ...(items.length
        ? items.map((p) => h('div', { class: 'project-row' },
            h('button', { type: 'button', class: 'project-row__open', onclick: () => ((chosen = p.id), close()) }, h('strong', null, p.name), h('span', null, new Date(p.updated).toLocaleString())),
            p.id === store.project.id ? h('span', { class: 'badge' }, 'Open now') : h('button', { type: 'button', class: 'icon-btn', title: `Delete ${p.name}`, 'aria-label': `Delete ${p.name}`, onclick: async () => {
              await deleteProject(p.id);
              paint(items.filter((x) => x.id !== p.id));
            } }, icon('trash'))))
        : [h('p', { class: 'empty' }, 'No saved projects yet.')]),
    );
  };
  paint(rows);
  await modal({ title: 'My projects', body: list, actions: [{ id: 'close', label: 'Close' }] });
  if (chosen && chosen !== store.project.id) {
    const data = await loadProject(chosen);
    if (data) store.replaceProject(data);
  }
}
