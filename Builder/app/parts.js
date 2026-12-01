// "My parts": pieces you built once and want again, in this project or any other. A part is a copy of a
// piece of the page with its images; it is previewed here using the current site's colours and fonts, so
// you see how it will look in context, and inserted with fresh ids so the original is never touched.

import { compile } from '../core/compile.js';
import { makePart, placePart } from '../core/kit.js';
import { ADD_MIME } from './canvas.js';
import { askText, h, icon, iconButton, toast } from './dom.js';
import { deletePart, exportKit, importKitFile, listParts, renamePart, savePart } from './library.js';
import { previewDocument } from './preview.js';

const THUMB_WIDTH = 960; // keep in step with .part__frame in editor.css

/** Saves what is selected as a part. Several selected things are saved together as one group. */
export async function saveSelectionAsPart(store) {
  const nodes = store.nodes(store.selection).filter((n) => !store.isRoot(n.id));
  if (!nodes.length) return toast('Select something on the page first, then save it as a part.');
  const name = await askText({
    title: 'Save as part',
    label: 'Name',
    value: nodes.length === 1 ? nodes[0].name : 'Group',
    confirm: 'Save part',
    hint: 'Keeps the layout, spacing, images and colours of everything inside it. You will find it under Add → My parts, in any project on this browser.',
  });
  if (!name) return;
  const part = makePart({ nodes, project: store.project, name });
  const result = await savePart(part);
  if (result.ok) toast(`Saved “${part.name}”. Find it under Add → My parts.`);
  else toast(result.error, 'warn', 5000);
}

/** The preview document for a part, laid out with the project's own tokens and fonts. */
function previewOf(part, project) {
  const placed = placePart(part, project);
  const page = project.pages[0];
  const demo = {
    ...project,
    assets: { ...project.assets, ...Object.fromEntries(placed.assets) },
    shared: { header: null, footer: null },
    pages: [{ ...page, useHeader: false, useFooter: false, root: { ...page.root, children: [placed.node] } }],
  };
  const out = compile(demo, { editor: false });
  return previewDocument(out, out.pages[0]);
}

export function createPartsSection({ store, add, query }) {
  const list = h('div', { class: 'parts' });
  const root = h('section', { class: 'panel-section parts-section' },
    h('h2', { class: 'panel-section__title' }, 'My parts'),
    h('div', { class: 'row-actions' },
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => saveSelectionAsPart(store) }, icon('save', 14), ' Save selection'),
      h('button', { type: 'button', class: 'btn btn--small', title: 'Load a kit file: parts and palettes someone saved', onclick: () => importKitFile() }, icon('upload', 14), ' Import kit'),
      h('button', { type: 'button', class: 'btn btn--small', title: 'Save all your parts and palettes to one file to share or move to another computer', onclick: () => exportKit() }, icon('download', 14), ' Export kit')),
    list);

  let signature = '';

  function card(part) {
    const spec = { kind: 'part', id: part.id };
    const thumb = h('div', { class: 'part__thumb' }, h('iframe', { class: 'part__frame', title: `Preview of ${part.name}`, sandbox: '', tabindex: '-1', loading: 'lazy', srcdoc: previewOf(part, store.project), style: { width: `${THUMB_WIDTH}px` } }));
    const main = h('button', {
      type: 'button',
      class: 'part__main',
      draggable: true,
      title: 'Click to add after your selection, or drag onto the page',
      onclick: () => add(spec, part.name),
      ondragstart: (e) => {
        e.dataTransfer.setData(ADD_MIME, JSON.stringify(spec));
        e.dataTransfer.effectAllowed = 'copy';
      },
    }, thumb, h('span', { class: 'part__name' }, part.name));
    return h('div', { class: 'part' }, main,
      h('div', { class: 'part__tools' },
        iconButton('pen', `Rename ${part.name}`, async () => {
          const name = await askText({ title: 'Rename part', label: 'Name', value: part.name, confirm: 'Rename' });
          if (name) renamePart(part.id, name);
        }, { class: 'icon-btn icon-btn--tiny' }),
        iconButton('trash', `Delete ${part.name}`, () => {
          deletePart(part.id);
          toast(`Removed “${part.name}” from your parts. Copies already on pages stay.`);
        }, { class: 'icon-btn icon-btn--tiny' })));
  }

  /** Rebuilds only when the parts, the site's look, or the search changed, so typing on the page stays cheap. */
  function paint(force = false) {
    const q = (query() || '').trim().toLowerCase();
    const parts = listParts().filter((p) => !q || `${p.name} ${p.category}`.toLowerCase().includes(q));
    const next = JSON.stringify([parts.map((p) => [p.id, p.name, p.saved]), store.project.tokens, store.project.site, Object.keys(store.project.assets)]);
    if (!force && next === signature) return;
    signature = next;
    if (!parts.length) {
      list.replaceChildren(h('p', { class: 'empty' }, q ? 'No saved part matches that search.' : 'Nothing saved yet. Select something on the page, then press “Save as part” above the canvas. It will be here for every project you open in this browser.'));
      return;
    }
    const cards = [];
    for (const part of parts) {
      try {
        cards.push(card(part));
      } catch {
        cards.push(h('p', { class: 'empty' }, `“${part.name}” could not be previewed.`));
      }
    }
    list.replaceChildren(...cards);
  }

  return { el: root, paint };
}
