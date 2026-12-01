// The Looks panel: materials, and every way of choosing a colour scheme without typing a hex code.
//
//   This site's colours   what is applied now, and a way to keep it
//   Colour schemes        published palettes, each with where it came from
//   Make a palette        one brand colour in, a full scheme out (OKLCH, tinted neutrals, checked contrast)
//   From a photo          pull a scheme out of any image
//   My palettes           everything you saved, shared by every project in this browser
//   Generic starters      the stock palettes many tools start from
//
// Applying a scheme only rewrites the colour tokens, so anything built with {color.*} follows it.

import { parseColor, rgbToOklch, toHex } from '../core/color.js';
import { makePalette } from '../core/kit.js';
import { HARMONIES, LIBRARY, LIBRARY_TAGS, MOODS, STARS_AS_OF, describe, extractSwatches, generatePalette, paletteFromSwatches, suggestPalettes, toPalette } from '../core/palettes.js';
import { MATERIALS, materialPatch } from '../core/presets.js';
import { PALETTES, applyPalette, paletteColors } from '../core/tokens.js';
import { askText, h, icon, iconButton, modal, pickFile, readDataUrl, toast } from './dom.js';
import { deletePalette, exportKit, importKitFile, isStored, listPalettes, onLibrary, renamePalette, savePalette } from './library.js';

const ROLES = [['bg', 'Background'], ['text', 'Text'], ['primary', 'Brand'], ['secondary', 'Dark'], ['accent', 'Accent']];
const POPULAR = [...LIBRARY].sort((a, b) => b.source.stars - a.source.stars);
const LIB = new Map(LIBRARY.map((item) => [item.id, toPalette(item)]));
const stars = (n) => (n >= 1000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k` : String(n));

// paletteColors is cheap but runs for every card on every edit; remember it per palette object.
const computed = new WeakMap();
const colorsOf = (p) => computed.get(p) || (computed.set(p, paletteColors(p)), computed.get(p));

const swatches = (p, label) => h('span', { class: 'palette__swatches', role: label ? 'img' : null, 'aria-label': label || null }, [p.bg, p.primary, p.secondary, p.accent, p.text].map((c) => h('i', { style: { background: c } })));

function swatchPreview(patch) {
  const style = {};
  if (patch.gradient) {
    const g = patch.gradient;
    style.backgroundImage = `${g.type === 'radial' ? 'radial-gradient(circle' : `linear-gradient(${g.angle ?? 180}deg`}, ${g.stops.map((s) => `${s.color} ${s.pos}%`).join(', ')})`;
  } else if (patch.bgColor) style.background = patch.bgColor;
  if (patch.borderStyle) style.border = `${patch.borderTop || '1px'} ${patch.borderStyle} ${patch.borderColor}`;
  if (Array.isArray(patch.shadow)) style.boxShadow = patch.shadow.map((s) => `${s.inset ? 'inset ' : ''}${s.x} ${s.y} ${s.blur} ${s.spread} ${s.color}`).join(', ');
  if (patch.backdropBlur) style.backdropFilter = `blur(${patch.backdropBlur}px)`;
  return style;
}

/** A small page-in-miniature so a scheme can be judged by how it reads, not only by its swatches. */
function preview(p) {
  const c = colorsOf(p);
  return h('div', { class: 'scheme-preview', style: { background: c.bg, color: c.text, borderColor: c.border } },
    h('strong', { class: 'scheme-preview__title' }, 'A headline in this scheme'),
    h('span', { class: 'scheme-preview__muted', style: { color: c.muted } }, 'Supporting text uses the muted colour.'),
    h('span', { class: 'scheme-preview__row' },
      h('span', { class: 'scheme-preview__btn', style: { background: c.primary, color: c['on-primary'] } }, 'Button'),
      h('span', { class: 'scheme-preview__link', style: { color: c.link } }, 'A link'),
      h('span', { class: 'scheme-preview__tag', style: { background: c.accent, color: c['on-accent'] } }, 'Accent'),
      h('span', { class: 'scheme-preview__tag', style: { background: c.secondary, color: c['on-secondary'] } }, 'Dark')));
}

const fold = (title, open, ...kids) => {
  const d = h('details', { class: 'fold', open }, h('summary', { class: 'fold__title' }, icon('chevron-right', 14), h('span', null, title)), h('div', { class: 'fold__body' }, ...kids));
  return d;
};

export function createLooksPanel({ store }) {
  // ------------------------------------------------------------ what is applied now

  const currentHex = (name) => store.project.tokens.color?.[name]?.$value?.hex || '';
  const currentScheme = () => Object.fromEntries(ROLES.map(([k]) => [k, currentHex(k)]));
  const isCurrent = (p) => {
    const c = colorsOf(p);
    return currentHex('primary').toLowerCase() === c.primary.toLowerCase() && currentHex('bg').toLowerCase() === c.bg.toLowerCase() && currentHex('text').toLowerCase() === c.text.toLowerCase();
  };
  const apply = (p, label = p.name) => store.setTokens(applyPalette(store.project.tokens, p), `Palette: ${label}`);

  const nowSwatches = h('div', { class: 'now' });
  const nowButtons = h('div', { class: 'row-actions' },
    h('button', { type: 'button', class: 'btn btn--small', onclick: () => keep(currentScheme(), 'My colours', 'site') }, icon('save', 14), 'Save these colours'));

  async function keep(palette, suggested, origin) {
    const name = await askText({ title: 'Save palette', label: 'Name', value: suggested, confirm: 'Save', hint: 'Saved palettes are available in every project in this browser.' });
    if (!name) return;
    const item = makePalette(palette, name, origin);
    if (!item) return toast('Those colours could not be saved.', 'warn');
    const result = await savePalette(item);
    toast(result.ok ? `Saved “${item.name}” to My palettes.` : result.error, result.ok ? 'info' : 'warn', result.ok ? 3200 : 6000);
  }

  function paintNow() {
    const scheme = currentScheme();
    nowSwatches.replaceChildren(
      ...ROLES.map(([k, label]) => h('div', { class: 'now__item' }, h('i', { class: 'now__chip', style: { background: scheme[k] || 'transparent' } }), h('span', { class: 'now__label' }, label), h('code', { class: 'now__hex' }, scheme[k] || '—'))));
  }

  // ------------------------------------------------------------ published schemes

  const filter = { mode: 'all', tags: new Set(), q: '' };
  const search = h('input', { type: 'search', class: 'in', placeholder: 'Search schemes…', 'aria-label': 'Search colour schemes', oninput: () => ((filter.q = search.value.trim().toLowerCase()), paintLibrary()) });
  const modeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Light or dark' },
    [['all', 'All'], ['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': String(id === 'all'), dataset: { mode: id }, onclick: () => {
      filter.mode = id;
      modeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === id)));
      paintLibrary();
    } }, label)));
  const tagChips = h('div', { class: 'chips' }, LIBRARY_TAGS.map((tag) => h('button', { type: 'button', class: 'chip', 'aria-pressed': 'false', onclick: (e) => {
    filter.tags.has(tag) ? filter.tags.delete(tag) : filter.tags.add(tag);
    e.currentTarget.setAttribute('aria-pressed', String(filter.tags.has(tag)));
    paintLibrary();
  } }, tag)));
  const library = h('div', { class: 'palettes', role: 'group', 'aria-label': 'Colour schemes' });
  const about = h('div', { class: 'about', role: 'status' });
  const emptyLibrary = h('p', { class: 'empty', hidden: true }, 'No scheme matches those filters.');

  function paintLibrary() {
    const shown = POPULAR.filter((item) => (filter.mode === 'all' || item.mode === filter.mode) && [...filter.tags].every((t) => item.tags.includes(t)) && (!filter.q || `${item.name} ${item.source.name}`.toLowerCase().includes(filter.q)));
    library.replaceChildren(...shown.map((item) => {
      const p = LIB.get(item.id);
      return h('button', { type: 'button', class: 'palette', dataset: { id: item.id }, title: describe(item), onclick: () => apply(p), 'aria-pressed': 'false' },
        swatches(p),
        h('span', { class: 'palette__name' }, item.name),
        h('span', { class: 'palette__meta' }, `${item.source.name} · ★ ${stars(item.source.stars)}`));
    }));
    emptyLibrary.hidden = shown.length > 0;
    markActive();
  }

  function markActive() {
    let active = null;
    for (const b of library.querySelectorAll('.palette')) {
      const item = LIBRARY.find((x) => x.id === b.dataset.id);
      const on = isCurrent(LIB.get(item.id));
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
      if (on) active ||= item;
    }
    if (!active) active = LIBRARY.find((item) => isCurrent(LIB.get(item.id)));
    about.replaceChildren(...(active ? [
      h('p', { class: 'about__line' }, h('strong', null, active.name), ' is applied.'),
      h('p', { class: 'about__line' }, 'From ', h('a', { href: active.source.url, target: '_blank', rel: 'noopener noreferrer' }, active.source.name), ` (${active.source.license}). ${active.source.stars.toLocaleString('en-US')} GitHub stars on ${STARS_AS_OF}.`),
      ...(active.note ? [h('p', { class: 'about__line' }, active.note)] : []),
    ] : [h('p', { class: 'about__line' }, 'Pick a scheme to see where it comes from. Colours are copied from each project’s own published palette; the arrangement into five roles is ours, and text pairs are checked for contrast.')]));
  }

  // ------------------------------------------------------------ the generator

  const gen = { seed: '#4f46e5', harmony: 'analogous', mood: 'calm', mode: 'light', variant: 0 };
  let seeded = false;
  const seedColor = h('input', { type: 'color', class: 'color-native', value: gen.seed, 'aria-label': 'Brand colour', oninput: () => setSeed(seedColor.value) });
  const seedHex = h('input', { type: 'text', class: 'in in--mono in--small', value: gen.seed, 'aria-label': 'Brand colour as a hex code', spellcheck: false, maxlength: 20, onchange: () => {
    const c = parseColor(seedHex.value);
    seedHex.setAttribute('aria-invalid', String(!c));
    if (c) setSeed(toHex({ ...c, a: 1 }));
  } });
  const harmonySel = h('select', { class: 'in', 'aria-label': 'Colour relationship', onchange: () => ((gen.harmony = harmonySel.value), (gen.variant = 0), paintGenerator()) }, HARMONIES.map((x) => h('option', { value: x.id }, x.label)));
  harmonySel.value = gen.harmony;
  const moodSel = h('select', { class: 'in', 'aria-label': 'Mood', onchange: () => ((gen.mood = moodSel.value), (gen.variant = 0), paintGenerator()) }, MOODS.map((x) => h('option', { value: x.id }, x.label)));
  moodSel.value = gen.mood;
  const genModeSeg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Light or dark page' },
    [['light', 'Light'], ['dark', 'Dark']].map(([id, label]) => h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': String(id === gen.mode), dataset: { mode: id }, onclick: () => ((gen.mode = id), (gen.variant = 0), paintGenerator()) }, label)));
  const hint = h('p', { class: 'panel-tip' });
  const genOut = h('div', { class: 'gen-out' });
  const candidates = h('div', { class: 'candidates', role: 'group', 'aria-label': 'Other ways to combine this colour' });

  function setSeed(hex) {
    gen.seed = hex;
    gen.variant = 0;
    seedColor.value = hex;
    seedHex.value = hex;
    seedHex.removeAttribute('aria-invalid');
    paintGenerator();
  }

  function paintGenerator() {
    harmonySel.value = gen.harmony;
    moodSel.value = gen.mood;
    genModeSeg.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.mode === gen.mode)));
    hint.textContent = HARMONIES.find((x) => x.id === gen.harmony)?.hint || '';
    const p = generatePalette(gen);
    if (!p) return genOut.replaceChildren(h('p', { class: 'empty' }, 'Enter a colour such as #4f46e5.'));
    genOut.replaceChildren(
      preview(p),
      swatches(p, 'Colours in this palette'),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => apply(p, p.name) }, 'Use on my site'),
        h('button', { type: 'button', class: 'btn btn--small', title: 'Same colour, a slightly different arrangement', onclick: () => ((gen.variant += 1), paintGenerator()) }, icon('reset', 14), 'Shuffle'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => keep(p, p.name, 'generated') }, icon('save', 14), 'Save')));
    candidates.replaceChildren(...suggestPalettes({ seed: gen.seed, mode: gen.mode, mood: gen.mood, variant: gen.variant }).map((s) =>
      h('button', { type: 'button', class: `palette${s.harmony === gen.harmony ? ' is-active' : ''}`, title: s.hint, 'aria-pressed': String(s.harmony === gen.harmony), onclick: () => ((gen.harmony = s.harmony), (gen.variant = 0), paintGenerator()) },
        swatches(s.palette), h('span', { class: 'palette__name' }, s.label))));
  }

  // ------------------------------------------------------------ colours from a photo

  const photoOut = h('div', { class: 'gen-out' });

  async function readPhoto() {
    const [file] = await pickFile('image/*');
    if (!file) return;
    if (!file.type.startsWith('image/')) return toast(`“${file.name}” is not an image.`, 'warn');
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('decode'));
        readDataUrl(file).then((url) => (el.src = url), reject);
      });
      const scale = Math.min(1, 64 / Math.max(img.naturalWidth, img.naturalHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
      canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const found = extractSwatches(ctx.getImageData(0, 0, canvas.width, canvas.height).data, { k: 6 });
      paintPhoto(found, file.name);
    } catch {
      toast(`“${file.name}” could not be read as a picture.`, 'warn');
    }
  }

  function paintPhoto(found, name) {
    const p = paletteFromSwatches(found, { mode: gen.mode, mood: gen.mood });
    if (!p) return photoOut.replaceChildren(h('p', { class: 'empty' }, 'That picture has no visible colours to use.'));
    photoOut.replaceChildren(
      h('p', { class: 'panel-tip' }, `Colours found in ${name}. Choose one to build a palette around it.`),
      h('div', { class: 'photo-swatches', role: 'group', 'aria-label': 'Colours found in the picture' }, found.map((s) => h('button', { type: 'button', class: 'photo-swatch', title: `Build a palette from ${s.hex}`, 'aria-label': `Use ${s.hex}, ${Math.round(s.share * 100)}% of the picture`, style: { background: s.hex }, onclick: () => setSeed(s.hex) }, h('span', null, `${Math.round(s.share * 100)}%`)))),
      preview(p),
      swatches(p, 'Colours in this palette'),
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => apply(p, p.name) }, 'Use on my site'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => keep(p, `From ${name.replace(/\.[a-z0-9]+$/i, '')}`, 'photo') }, icon('save', 14), 'Save')));
  }

  // ------------------------------------------------------------ my palettes

  const mine = h('div', { class: 'palettes', role: 'list', 'aria-label': 'My palettes' });
  const mineEmpty = h('p', { class: 'empty' }, 'Nothing saved yet. Save the colours you like from anywhere on this panel and they will be here in every project.');
  const storageNote = h('p', { class: 'panel-tip panel-tip--warn', hidden: true }, 'This browser is not storing your library, so it will be gone when you close the tab. Export it to keep it.');

  function paintMine() {
    const items = listPalettes();
    mineEmpty.hidden = items.length > 0;
    storageNote.hidden = isStored();
    mine.replaceChildren(...items.map((item) => h('div', { class: 'palette palette--mine', role: 'listitem', dataset: { id: item.id } },
      h('button', { type: 'button', class: 'palette__apply', title: `Use ${item.name} on my site`, onclick: () => apply(item) }, swatches(item), h('span', { class: 'palette__name' }, item.name)),
      h('span', { class: 'palette__tools' },
        iconButton('text', `Rename ${item.name}`, async () => {
          const name = await askText({ title: 'Rename palette', label: 'Name', value: item.name, confirm: 'Rename' });
          if (name) renamePalette(item.id, name);
        }),
        iconButton('trash', `Delete ${item.name}`, async () => {
          const r = await modal({ title: `Delete “${item.name}”?`, body: h('p', null, 'It is removed from your library. Sites that already use these colours keep them.'), actions: [{ id: 'cancel', label: 'Keep it' }, { id: 'ok', label: 'Delete', primary: true, danger: true }] });
          if (r === 'ok') deletePalette(item.id);
        })))));
    markMine();
  }

  function markMine() {
    for (const el of mine.querySelectorAll('.palette--mine')) {
      const item = listPalettes().find((x) => x.id === el.dataset.id);
      el.classList.toggle('is-active', !!item && isCurrent(item));
    }
  }

  // ------------------------------------------------------------ generic starters + materials

  const starters = h('div', { class: 'palettes' });
  function paintStarters() {
    starters.replaceChildren(...PALETTES.map((p) => h('button', { type: 'button', class: 'palette', title: p.name, 'aria-pressed': 'false', onclick: () => apply(p) }, swatches(p), h('span', { class: 'palette__name' }, p.name))));
    markStarters();
  }
  function markStarters() {
    starters.querySelectorAll('.palette').forEach((b, i) => {
      const on = isCurrent(PALETTES[i]);
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-pressed', String(on));
    });
  }

  let tint = '';
  const tintInput = h('input', { type: 'color', class: 'color-native', value: '#3b6cff', 'aria-label': 'Material tint colour' });
  const tintOn = h('input', { type: 'checkbox', 'aria-label': 'Use a tint colour', onchange: () => ((tint = tintOn.checked ? tintInput.value : ''), paintMaterials()) });
  tintInput.addEventListener('input', () => {
    tint = tintOn.checked ? tintInput.value : '';
    paintMaterials();
  });
  const materials = h('div', { class: 'materials' });
  function paintMaterials() {
    materials.replaceChildren(...MATERIALS.map((m) => {
      const patch = m.build(tint);
      return h('button', { type: 'button', class: 'material', title: m.hint, onclick: () => {
        if (!store.selection.length) return toast('Select an element first, then choose a material.');
        const full = Object.fromEntries(Object.entries(materialPatch(m.id, tint)).map(([k, v]) => [k, v === null ? undefined : v]));
        store.setStyle(store.selection, full, { bp: 'base', label: `Material: ${m.label}` });
      } }, h('span', { class: 'material__preview' }, h('span', { class: 'material__chip', style: swatchPreview(patch) })), h('span', { class: 'material__label' }, m.label));
    }));
  }

  // ------------------------------------------------------------ assemble

  const el = h('div', { class: 'panel' }, h('div', { class: 'panel-scroll' },
    fold('This site’s colours', true, h('p', { class: 'panel-tip' }, 'Change these anywhere below. Text colours are re-checked for readable contrast each time.'), nowSwatches, nowButtons),
    fold('Colour schemes', true,
      h('p', { class: 'panel-tip' }, 'Real palettes from popular open-source projects, most popular first. Click one to use it on the whole site.'),
      search, h('div', { class: 'filters' }, modeSeg), tagChips, library, emptyLibrary, about),
    fold('Make a palette', false,
      h('p', { class: 'panel-tip' }, 'Pick one colour you like. The rest is worked out for you, with softly tinted backgrounds and text that stays easy to read.'),
      h('div', { class: 'gen-inputs' },
        h('label', { class: 'gen-field' }, h('span', null, 'Your colour'), h('span', { class: 'gen-field__pair' }, seedColor, seedHex)),
        h('div', { class: 'gen-field' }, h('span', null, 'Page'), genModeSeg),
        h('label', { class: 'gen-field' }, h('span', null, 'Relationship'), harmonySel),
        h('label', { class: 'gen-field' }, h('span', null, 'Mood'), moodSel)),
      hint, genOut, h('p', { class: 'subhead', 'aria-hidden': 'true' }, 'Other ways to combine it'), candidates),
    fold('Colours from a photo', false,
      h('p', { class: 'panel-tip' }, 'Pick a picture; the main colours are found on your device. The photo is never uploaded.'),
      h('button', { type: 'button', class: 'btn btn--small', onclick: readPhoto }, icon('image', 14), 'Choose a photo…'), photoOut),
    fold('My palettes', false, storageNote, mineEmpty, mine,
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn--small', onclick: exportKit }, icon('download', 14), 'Export library…'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: importKitFile }, icon('upload', 14), 'Import…'))),
    fold('Generic starters', false, h('p', { class: 'panel-tip' }, 'The stock colours most website tools begin with. Fine for getting going; the schemes above are more distinctive.'), starters),
    fold('Materials', false, h('p', { class: 'panel-tip' }, 'Select something, then pick a material. Fully editable afterwards.'), h('label', { class: 'tint-row' }, tintOn, h('span', null, 'Tint with'), tintInput), materials)));

  paintLibrary();
  paintStarters();
  paintMaterials();
  paintMine();
  paintGenerator();
  onLibrary(() => paintMine());

  return {
    el,
    refresh() {
      if (!seeded) {
        seeded = true;
        const primary = currentHex('primary');
        const bg = parseColor(currentHex('bg'));
        if (parseColor(primary)) Object.assign(gen, { seed: primary, mode: bg && rgbToOklch(bg).L < 0.5 ? 'dark' : 'light' });
        seedColor.value = gen.seed;
        seedHex.value = gen.seed;
        paintGenerator();
      }
      paintNow();
      markActive();
      markStarters();
      markMine();
    },
  };
}
