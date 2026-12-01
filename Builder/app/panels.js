// Side panels: add, layers, pages, looks (materials + palettes), site (meta, fonts, tokens),
// files (assets), issues and the "show me the code" viewer.

import { compile } from '../core/compile.js';
import { resolveAt } from '../core/cascade.js';
import { lint, summarize } from '../core/lint.js';
import { BLOCKS, MATERIALS, materialPatch, footer, navbar } from '../core/presets.js';
import { NODE_PRESETS, NODE_TYPES, createNode, roots, walk } from '../core/schema.js';
import { PALETTES, applyPalette, color as colorToken, exportDtcg, flattenTokens, paletteColors, typeScale, validateTokens } from '../core/tokens.js';
import { ADD_MIME } from './canvas.js';
import { debounce, h, icon, iconButton, modal, pickFile, readDataUrl, toast, download } from './dom.js';

const field = (label, control, hint) => h('label', { class: 'field' }, h('span', { class: 'field__label' }, label), control, hint ? h('span', { class: 'field__hint' }, hint) : null);
const section = (title, ...kids) => h('section', { class: 'panel-section' }, h('h2', { class: 'panel-section__title' }, title), ...kids);

// ---------------------------------------------------------------- add

export function createAddPanel({ store, canvas }) {
  const search = h('input', { type: 'search', class: 'in', placeholder: 'Search elements and blocks…', 'aria-label': 'Search elements and blocks' });
  const body = h('div', { class: 'panel-scroll' });
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel__head' }, search), body);

  const add = (spec, label) => {
    const node = canvas.makeNode(spec);
    if (node) store.addNode(node, `Add ${label}`);
  };
  const tile = (spec, label, iconName, hint) => {
    const b = h('button', {
      type: 'button',
      class: 'tile',
      draggable: true,
      title: hint || label,
      onclick: () => add(spec, label),
      ondragstart: (e) => {
        e.dataTransfer.setData(ADD_MIME, JSON.stringify(spec));
        e.dataTransfer.effectAllowed = 'copy';
      },
    }, icon(iconName, 22), h('span', null, label));
    return b;
  };

  function paint() {
    const q = search.value.trim().toLowerCase();
    body.replaceChildren();
    const ok = (s) => !q || s.toLowerCase().includes(q);
    body.append(h('p', { class: 'panel-tip' }, 'Click to add after your selection, or drag onto the page.'));
    const groups = {};
    for (const [id, t] of Object.entries(NODE_TYPES)) if (ok(t.label) || ok(t.category)) (groups[t.category] ||= []).push(tile({ kind: 'node', id }, t.label, t.icon));
    for (const [id, t] of Object.entries(NODE_PRESETS)) if (ok(t.label) || ok(t.category)) (groups[t.category] ||= []).push(tile({ kind: 'preset', id }, t.label, t.icon));
    for (const [cat, tiles] of Object.entries(groups)) body.append(section(cat, h('div', { class: 'tiles' }, tiles)));
    const blocks = {};
    for (const b of BLOCKS) if (ok(b.label) || ok(b.category)) (blocks[b.category] ||= []).push(tile({ kind: 'block', id: b.id }, b.label, 'sparkles', `Insert a ready-made ${b.label.toLowerCase()} section`));
    for (const [cat, tiles] of Object.entries(blocks)) body.append(section(`Blocks · ${cat}`, h('div', { class: 'tiles tiles--wide' }, tiles)));
    if (body.children.length < 2) body.append(h('p', { class: 'empty' }, 'Nothing matches that search.'));
  }
  search.addEventListener('input', paint);
  paint();
  return { el, refresh: () => {} };
}

// ---------------------------------------------------------------- layers

export function createLayersPanel({ store }) {
  const collapsed = new Set();
  const tree = h('div', { class: 'layers', role: 'tree', 'aria-label': 'Layers' });
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel__head panel__head--note' }, 'Everything on this page. Drag to reorder.'), h('div', { class: 'panel-scroll' }, tree));
  let dragId = null;
  let renaming = null;

  const isHidden = (node) => !!resolveAt(node, store.view.bp).hide;

  function ancestorsOf(id) {
    const out = [];
    for (let f = store.find(id); f?.parent; f = store.find(f.parent.id)) out.push(f.parent.id);
    return out;
  }

  function row(node, depth, parent, index, rootKind) {
    const selected = store.selection.includes(node.id);
    const hasKids = node.children.length > 0;
    const open = !collapsed.has(node.id);
    const typeInfo = NODE_TYPES[node.type];
    const isRoot = !parent;
    const nameEl = renaming === node.id
      ? h('input', { class: 'layer__rename', value: node.name, 'aria-label': 'Layer name', onkeydown: (e) => {
          e.stopPropagation();
          if (e.key === 'Enter') e.target.blur();
          if (e.key === 'Escape') {
            renaming = null;
            paint();
          }
        }, onblur: (e) => {
          const v = e.target.value.trim();
          renaming = null;
          if (v && v !== node.name) store.setNodeField(node.id, 'name', v);
          else paint();
        } })
      : h('span', { class: 'layer__name', ondblclick: (e) => {
          e.stopPropagation();
          renaming = node.id;
          paint();
          tree.querySelector('.layer__rename')?.select();
        } }, isRoot ? (rootKind === 'page' ? 'Page content' : rootKind === 'header' ? 'Site header (all pages)' : 'Site footer (all pages)') : node.name);

    const r = h('div', {
      class: `layer${selected ? ' is-selected' : ''}${node.locked ? ' is-locked' : ''}${isHidden(node) ? ' is-hidden' : ''}`,
      role: 'treeitem',
      'aria-selected': String(selected),
      'aria-level': String(depth + 1),
      dataset: { id: node.id },
      style: { paddingInlineStart: `${6 + depth * 14}px` },
      draggable: !isRoot && !node.locked,
      onclick: (e) => store.select([node.id], e.shiftKey || e.ctrlKey || e.metaKey ? 'toggle' : 'set'),
      ondragstart: (e) => {
        dragId = node.id;
        e.dataTransfer.setData('text/plain', node.id);
        e.dataTransfer.effectAllowed = 'move';
      },
      ondragend: () => {
        dragId = null;
        tree.querySelectorAll('.drop-before,.drop-after,.drop-inside').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-inside'));
      },
      ondragover: (e) => {
        if (!dragId || dragId === node.id) return;
        const zone = zoneOf(e, r, node, isRoot);
        if (!zone || (zone !== 'before' && zone !== 'after' ? false : isRoot)) return;
        if (store.find(dragId) && isInside(node.id, dragId)) return;
        e.preventDefault();
        tree.querySelectorAll('.drop-before,.drop-after,.drop-inside').forEach((x) => x.classList.remove('drop-before', 'drop-after', 'drop-inside'));
        r.classList.add(`drop-${zone}`);
      },
      ondrop: (e) => {
        if (!dragId) return;
        const zone = zoneOf(e, r, node, isRoot);
        const moving = dragId;
        dragId = null;
        if (!zone || isInside(node.id, moving)) return;
        e.preventDefault();
        if (zone === 'inside') store.move(moving, node.id, undefined);
        else if (parent) store.move(moving, parent.id, zone === 'before' ? index : index + 1);
      },
    },
    hasKids ? h('button', { type: 'button', class: 'layer__caret', 'aria-label': open ? 'Collapse' : 'Expand', 'aria-expanded': String(open), onclick: (e) => {
      e.stopPropagation();
      open ? collapsed.add(node.id) : collapsed.delete(node.id);
      paint();
    } }, icon(open ? 'chevron-down' : 'chevron-right', 12)) : h('span', { class: 'layer__caret' }),
    h('span', { class: 'layer__icon' }, icon(isRoot ? 'page' : typeInfo.icon, 14)),
    nameEl,
    isRoot ? null : h('span', { class: 'layer__tools' },
      iconButton(isHidden(node) ? 'eye-off' : 'eye', isHidden(node) ? 'Show at this size' : 'Hide at this size', (e) => {
        e.stopPropagation();
        store.setStyle([node.id], { hide: isHidden(node) ? undefined : true });
      }, { class: 'icon-btn icon-btn--tiny' }),
      iconButton(node.locked ? 'lock' : 'unlock', node.locked ? 'Unlock' : 'Lock', (e) => {
        e.stopPropagation();
        store.setNodeField(node.id, 'locked', !node.locked);
      }, { class: 'icon-btn icon-btn--tiny' })));
    return r;
  }

  function isInside(targetId, ancestorId) {
    if (targetId === ancestorId) return true;
    return ancestorsOf(targetId).includes(ancestorId);
  }

  function zoneOf(e, r, node, isRoot) {
    if (isRoot) return 'inside';
    const box = r.getBoundingClientRect();
    const y = (e.clientY - box.top) / box.height;
    const container = NODE_TYPES[node.type].container;
    if (container) return y < 0.28 ? 'before' : y > 0.72 ? 'after' : 'inside';
    return y < 0.5 ? 'before' : 'after';
  }

  function branch(node, depth, parent, index, rootKind, out) {
    out.push(row(node, depth, parent, index, rootKind));
    if (!collapsed.has(node.id)) node.children.forEach((c, i) => branch(c, depth + 1, node, i, rootKind, out));
  }

  function paint() {
    const out = [];
    const page = store.currentPage();
    for (const info of roots(store.project)) {
      if (info.kind === 'page' && info.page.id !== page.id) continue;
      branch(info.node, 0, null, 0, info.kind, out);
    }
    tree.replaceChildren(...out);
  }

  function reveal() {
    const id = store.selection[0];
    if (!id) return;
    let changed = false;
    for (const a of ancestorsOf(id)) if (collapsed.delete(a)) changed = true;
    if (changed) paint();
    tree.querySelector(`[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: 'nearest' });
  }

  return {
    el,
    refresh: () => {
      if (renaming) return;
      paint();
    },
    onSelection: () => {
      paint();
      reveal();
    },
  };
}

// ---------------------------------------------------------------- pages

export function createPagesPanel({ store }) {
  const list = h('div', { class: 'pages-list' });
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel__head' }, h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: add }, icon('plus', 14), ' New page')), h('div', { class: 'panel-scroll' }, list));

  async function add() {
    const name = h('input', { type: 'text', class: 'in', value: 'New page', 'aria-label': 'Page name' });
    const result = await modal({ title: 'New page', body: field('Page name', name), actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'ok', label: 'Create page', primary: true }] });
    if (result === 'ok' && name.value.trim()) store.addPage(name.value.trim(), '');
  }

  let signature = '';
  function paint() {
    const pages = store.project.pages;
    const current = store.currentPage().id;
    const next = JSON.stringify(pages.map((p) => [p.id, p.name, p.slug]));
    if (next === signature) {
      list.querySelectorAll('.page').forEach((row) => row.classList.toggle('is-current', row.dataset.id === current));
      return;
    }
    signature = next;
    const homeIndex = Math.max(0, pages.findIndex((p) => !p.slug || p.slug === 'index'));
    list.replaceChildren(
      ...pages.map((p, i) => {
        const home = i === homeIndex;
        const name = h('input', { class: 'in in--bare', value: p.name, 'aria-label': 'Page name', onchange: (e) => store.setPage(p.id, { name: e.target.value.trim() || p.name }) });
        const slug = home
          ? h('span', { class: 'page__slug' }, '/  (home page)')
          : h('input', { class: 'in in--bare in--mono', value: p.slug, placeholder: 'page-address', 'aria-label': 'Page address', onchange: (e) => {
            store.setPage(p.id, { slug: e.target.value });
            e.target.value = store.project.pages.find((x) => x.id === p.id)?.slug ?? p.slug;
          } });
        return h('div', { class: `page${p.id === current ? ' is-current' : ''}`, dataset: { id: p.id }, onclick: () => store.setView({ pageId: p.id }) },
          h('div', { class: 'page__main' }, h('span', { class: 'page__icon' }, icon(home ? 'star' : 'page', 14)), name),
          h('div', { class: 'page__sub' }, slug),
          h('div', { class: 'page__tools' },
            iconButton('chevron-up', 'Move up', (e) => (e.stopPropagation(), store.movePage(p.id, -1)), { disabled: i === 0 }),
            iconButton('chevron-down', 'Move down', (e) => (e.stopPropagation(), store.movePage(p.id, 1)), { disabled: i === pages.length - 1 }),
            iconButton('copy', 'Duplicate page', (e) => (e.stopPropagation(), store.duplicatePage(p.id))),
            iconButton('trash', 'Delete page', async (e) => {
              e.stopPropagation();
              if (pages.length < 2) return toast('A site needs at least one page.');
              const r = await modal({ title: `Delete “${p.name}”?`, body: h('p', null, 'The page and everything on it will be removed. You can undo this.'), actions: [{ id: 'cancel', label: 'Keep it' }, { id: 'ok', label: 'Delete page', primary: true, danger: true }] });
              if (r === 'ok') store.removePage(p.id);
            }, { disabled: pages.length < 2 })));
      }),
    );
  }
  return { el, refresh: paint };
}

// ---------------------------------------------------------------- looks: materials + palettes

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

export function createLooksPanel({ store }) {
  let tint = '';
  const tintInput = h('input', { type: 'color', class: 'color-native', value: '#3b6cff', 'aria-label': 'Material tint colour' });
  const tintOn = h('input', { type: 'checkbox', 'aria-label': 'Use a tint colour', onchange: () => (tint = tintOn.checked ? tintInput.value : '', paintMaterials()) });
  tintInput.addEventListener('input', () => {
    tint = tintOn.checked ? tintInput.value : '';
    paintMaterials();
  });
  const materials = h('div', { class: 'materials' });
  const palettes = h('div', { class: 'palettes' });
  const custom = {};
  const customRow = h('div', { class: 'custom-palette' });
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel-scroll' },
    section('Materials', h('p', { class: 'panel-tip' }, 'Select something, then pick a material. Fully editable afterwards.'), h('label', { class: 'tint-row' }, tintOn, h('span', null, 'Tint with'), tintInput), materials),
    section('Colour palettes', h('p', { class: 'panel-tip' }, 'Changes the whole site. Text colours are picked for readable contrast.'), palettes),
    section('Your own palette', customRow)));

  function paintMaterials() {
    materials.replaceChildren(
      ...MATERIALS.map((m) => {
        const patch = m.build(tint);
        return h('button', { type: 'button', class: 'material', title: m.hint, onclick: () => {
          if (!store.selection.length) return toast('Select an element first, then choose a material.');
          const full = Object.fromEntries(Object.entries(materialPatch(m.id, tint)).map(([k, v]) => [k, v === null ? undefined : v]));
          store.setStyle(store.selection, full, { bp: 'base', label: `Material: ${m.label}` });
        } }, h('span', { class: 'material__preview' }, h('span', { class: 'material__chip', style: swatchPreview(patch) })), h('span', { class: 'material__label' }, m.label));
      }),
    );
  }

  function paintPalettes() {
    const current = store.project.tokens.color || {};
    palettes.replaceChildren(
      ...PALETTES.map((p) => {
        const colors = paletteColors(p);
        const active = current.primary?.$value?.hex?.toLowerCase() === colors.primary.toLowerCase() && current.bg?.$value?.hex?.toLowerCase() === colors.bg.toLowerCase();
        return h('button', { type: 'button', class: `palette${active ? ' is-active' : ''}`, title: p.name, 'aria-pressed': String(active), onclick: () => store.setTokens(applyPalette(store.project.tokens, p), `Palette: ${p.name}`) },
          h('span', { class: 'palette__swatches' }, [p.bg, p.primary, p.secondary, p.accent, p.text].map((c) => h('i', { style: { background: c } }))),
          h('span', { class: 'palette__name' }, p.name));
      }),
    );
  }

  function paintCustom() {
    if (customRow.dataset.ready) return;
    customRow.dataset.ready = '1';
    const seed = PALETTES[0];
    const items = [['primary', 'Brand'], ['secondary', 'Dark'], ['accent', 'Accent'], ['bg', 'Background'], ['text', 'Text']];
    customRow.replaceChildren(
      ...items.map(([k, label]) => {
        const input = h('input', { type: 'color', class: 'color-native', value: seed[k], 'aria-label': label });
        custom[k] = input;
        return h('label', { class: 'custom-palette__item' }, input, h('span', null, label));
      }),
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        const p = Object.fromEntries(Object.entries(custom).map(([k, i]) => [k, i.value]));
        store.setTokens(applyPalette(store.project.tokens, { name: 'Custom', ...p }), 'Custom palette');
      } }, 'Apply'),
    );
  }

  paintMaterials();
  paintCustom();
  return { el, refresh: paintPalettes };
}

// ---------------------------------------------------------------- site: details, fonts, header/footer, tokens

const FONT_SUGGESTIONS = ['Inter', 'Poppins', 'Playfair Display', 'Lora', 'Space Grotesk', 'DM Sans', 'Roboto Slab', 'Merriweather', 'Montserrat', 'Raleway', 'Work Sans', 'Fira Code'];

export function createSitePanel({ store, env }) {
  const body = h('div', { class: 'panel-scroll' });
  const el = h('div', { class: 'panel' }, body);
  let repaintNow = false;
  const text = (label, key, extra = {}, hint) => {
    const input = h('input', { type: 'text', class: 'in', value: store.project.site[key] ?? '', ...extra, onchange: () => store.setSite({ [key]: input.value.trim() }), spellcheck: false });
    return field(label, input, hint);
  };

  function assetPick(label, key) {
    const current = store.project.site[key];
    const asset = current ? store.project.assets[current] : null;
    return field(label, h('div', { class: 'asset-ctl' },
      h('span', { class: `asset-thumb${asset ? '' : ' is-empty'}`, style: { backgroundImage: asset ? `url("${asset.data}")` : '' } }),
      h('span', { class: 'asset-name' }, asset ? asset.name : 'None'),
      h('button', { type: 'button', class: 'btn btn--small', onclick: async () => {
        const id = await env.pickAsset();
        if (id) store.setSite({ [key]: id });
      } }, 'Choose…'),
      asset ? iconButton('x', `Remove ${label}`, () => store.setSite({ [key]: null })) : null));
  }

  function fontsSection() {
    const fonts = store.project.site.fonts || [];
    const family = h('input', { type: 'text', class: 'in', list: 'font-suggestions', placeholder: 'Google Fonts family, e.g. Inter', 'aria-label': 'Font family name' });
    const datalist = h('datalist', { id: 'font-suggestions' }, FONT_SUGGESTIONS.map((f) => h('option', { value: f })));
    const addFont = () => {
      const name = family.value.trim();
      if (!/^[A-Za-z0-9 ]{2,60}$/.test(name)) return toast('Use the exact family name from fonts.google.com.', 'warn');
      if (fonts.some((f) => f.family === name)) return;
      repaintNow = true;
      store.setSite({ fonts: [...fonts, { family: name, weights: [400, 700] }] });
    };
    family.addEventListener('keydown', (e) => e.key === 'Enter' && addFont());
    return section('Web fonts',
      h('p', { class: 'panel-tip' }, 'Fonts load from Google Fonts. Then pick them in the Typography group of any text element.'),
      ...fonts.map((f, i) => h('div', { class: 'font-row' },
        h('span', { class: 'font-row__name', style: { fontFamily: `"${f.family}", system-ui` } }, f.family),
        h('input', { class: 'in in--small', value: (f.weights || [400, 700]).join(','), title: 'Weights, comma separated', 'aria-label': `${f.family} weights`, onchange: (e) => {
          const weights = e.target.value.split(/[,\s]+/).map(Number).filter((w) => w >= 100 && w <= 900);
          store.setSite({ fonts: fonts.map((x, j) => (j === i ? { ...x, weights: weights.length ? weights : [400] } : x)) });
        } }),
        iconButton('x', `Remove ${f.family}`, () => store.setSite({ fonts: fonts.filter((_, j) => j !== i) })))),
      h('div', { class: 'font-add' }, family, h('button', { type: 'button', class: 'btn btn--small', onclick: addFont }, 'Add'), datalist),
      h('div', { class: 'font-roles' },
        ['body', 'heading'].map((role) => {
          const sel = h('select', { class: 'in', 'aria-label': `${role} font`, onchange: () => setFamilyToken(role, sel.value) });
          const token = store.project.tokens.font?.family?.[role]?.$value;
          sel.append(...['sans', 'serif', 'mono'].map((k) => h('option', { value: `{font.family.${k}}`, selected: token === `{font.family.${k}}` }, k === 'sans' ? 'System sans' : k === 'serif' ? 'System serif' : 'System mono')));
          sel.append(...fonts.map((f) => h('option', { value: f.family, selected: Array.isArray(token) && token[0] === f.family }, f.family)));
          // Any CSS font stack ("Brand Sans", Helvetica, Arial, sans-serif), for fonts the lists above cannot know about.
          const stack = h('input', { type: 'text', class: 'in in--mono', placeholder: 'Or type a stack: "Brand Sans", Helvetica, sans-serif', 'aria-label': `${role} font stack`,
            value: Array.isArray(token) ? token.join(', ') : '', onchange: () => setFamilyStack(role, stack.value) });
          return field(role === 'body' ? 'Body font' : 'Heading font', h('div', { class: 'font-ctl' }, sel, stack));
        })));
  }

  function setFamilyStack(role, text) {
    const names = text.split(',').map((s) => s.trim().replace(/^["']|["']$/g, '').trim()).filter(Boolean);
    if (!names.length) return toast('Type at least one font name.', 'warn');
    if (names.some((n) => !/^[\w\s-]{1,60}$/.test(n))) return toast('Use font names separated by commas.', 'warn');
    const next = structuredClone(store.project.tokens);
    next.font.family[role] = { $type: 'fontFamily', $value: names };
    store.setTokens(next, `${role} font`);
  }

  function setFamilyToken(role, value) {
    const next = structuredClone(store.project.tokens);
    const fam = value.startsWith('{') ? value : [value, ...(next.font.family.sans.$value || [])];
    next.font.family[role] = { $type: 'fontFamily', $value: fam };
    store.setTokens(next, `${role} font`);
  }

  function chromeSection() {
    const links = () => store.project.pages.map((p) => [p.name, p.slug ? `page:${p.slug}` : 'page:']);
    const brand = store.project.name;
    const toggle = (kind, make, label) => {
      const on = !!store.project.shared[kind];
      return h('label', { class: 'switch-row' },
        h('input', { type: 'checkbox', checked: on, onchange: (e) => {
          if (e.target.checked) store.setShared(kind, make());
          else store.setShared(kind, null);
        } }),
        h('span', null, label));
    };
    const makeHeader = () => {
      const node = createNode('container', { name: 'Site header', props: { tag: 'header' }, style: { base: { gap: '0px', position: 'sticky', top: '0px', z: 50, bgColor: '{color.bg}', borderBottom: '1px', borderStyle: 'solid', borderColor: '{color.border}' } } });
      node.children = [navbar({ brand, links: links(), cta: null })];
      return node;
    };
    const makeFooter = () => {
      const node = createNode('container', { name: 'Site footer', props: { tag: 'footer' }, style: { base: { gap: '0px' } } });
      node.children = [footer({ brand, links: links() })];
      return node;
    };
    return section('Shared parts', h('p', { class: 'panel-tip' }, 'Appear on every page. Edit them from the Layers panel.'), toggle('header', makeHeader, 'Header with navigation'), toggle('footer', makeFooter, 'Footer'));
  }

  function tokensSection() {
    const tree = store.project.tokens;
    const colors = Object.entries(tree.color || {}).filter(([k]) => !k.startsWith('$'));
    const colorRows = colors.map(([name, tok]) => {
      const hex = tok.$value?.hex || '#000000';
      return h('label', { class: 'token-row' },
        h('span', { class: 'token-row__name' }, name),
        h('input', { type: 'color', class: 'color-native', value: hex, 'aria-label': `Colour ${name}`, oninput: (e) => {
          const next = structuredClone(store.project.tokens);
          next.color[name] = colorToken(e.target.value);
          store.setTokens(next, `Colour ${name}`, { coalesce: `token:color.${name}` });
        } }),
        h('code', null, hex));
    });
    const scale = h('div', { class: 'scale' });
    const ctl = { minBase: 16, maxBase: 18, minRatio: 1.2, maxRatio: 1.25 };
    const sizes = tree.font?.size || {};
    const sample = h('div', { class: 'scale__sample' });
    const num = (key, label, step, min, max) => field(label, h('input', { type: 'number', class: 'in', value: ctl[key], step, min, max, onchange: (e) => (ctl[key] = Number(e.target.value) || ctl[key]) }));
    const paintSample = () => {
      sample.replaceChildren(...Object.entries(sizes).filter(([k]) => !k.startsWith('$')).map(([k, t]) => h('div', { class: 'scale__row' }, h('span', null, k), h('code', null, t.$extensions?.cielonline?.fluid ? `${Math.round(t.$extensions.cielonline.fluid.min * 16)}→${Math.round(t.$extensions.cielonline.fluid.max * 16)}px` : `${t.$value.value}${t.$value.unit}`))));
    };
    paintSample();
    scale.append(
      h('div', { class: 'grid-2' }, num('minBase', 'Phone size (px)', 1, 10, 28), num('maxBase', 'Desktop size (px)', 1, 10, 32), num('minRatio', 'Phone ratio', 0.01, 1.05, 1.6), num('maxRatio', 'Desktop ratio', 0.01, 1.05, 1.6)),
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        const next = structuredClone(store.project.tokens);
        next.font.size = { $type: 'dimension', ...typeScale(ctl) };
        store.setTokens(next, 'Type scale');
      } }, 'Regenerate type scale'),
      sample);
    return section('Design tokens',
      h('p', { class: 'panel-tip' }, 'Named values the whole site shares. Change one and everything using it follows.'),
      h('div', { class: 'token-list' }, colorRows),
      h('h3', { class: 'panel-subtitle' }, 'Fluid type scale'), scale,
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn--small', onclick: editJson }, icon('code', 14), ' Edit as JSON'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => download('design-tokens.json', exportDtcg(store.project.tokens), 'application/json') }, icon('download', 14), ' Export tokens')));
  }

  async function editJson() {
    const area = h('textarea', { class: 'code-edit', spellcheck: false, 'aria-label': 'Design tokens as DTCG JSON', rows: 20 });
    area.value = exportDtcg(store.project.tokens);
    const status = h('p', { class: 'status', role: 'status' });
    const apply = () => {
      try {
        const parsed = JSON.parse(area.value);
        const problems = validateTokens(parsed);
        if (problems.length) return (status.textContent = problems.slice(0, 4).join(' · ')), false;
        store.setTokens(parsed, 'Edit tokens (JSON)');
        return true;
      } catch (e) {
        status.textContent = `Not valid JSON: ${e.message}`;
        return false;
      }
    };
    const r = await modal({ title: 'Design tokens (W3C DTCG format)', wide: true, body: h('div', null, h('p', { class: 'panel-tip' }, 'This is the Design Tokens Community Group format, so other design tools can read it.'), area, status), actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'ok', label: 'Apply', primary: true }] });
    if (r === 'ok' && !apply()) toast(status.textContent || 'Tokens were not applied', 'warn');
  }

  function paint() {
    const active = document.activeElement;
    const typing = el.contains(active) && ['INPUT', 'TEXTAREA', 'SELECT'].includes(active.tagName);
    const keepFocus = repaintNow && active?.getAttribute('aria-label') === 'Font family name';
    if (typing && !repaintNow) return;
    repaintNow = false;
    const scrollTop = body.scrollTop;
    const site = store.project.site;
    const langs = ['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'sv', 'pl', 'tr', 'ja', 'ko', 'zh', 'ar', 'he', 'hi'];
    body.replaceChildren(
      section('Site details',
        field('Project name', h('input', { type: 'text', class: 'in', value: store.project.name, onchange: (e) => store.setProjectName(e.target.value.trim()) })),
        text('Site title', 'title', { placeholder: 'Shown in browser tabs and search' }),
        field('Description', h('textarea', { class: 'in', rows: 3, value: site.description || '', placeholder: 'One or two sentences for search results', onchange: (e) => store.setSite({ description: e.target.value.trim() }) })),
        field('Language', h('select', { class: 'in', onchange: (e) => store.setSite({ lang: e.target.value }) }, langs.map((l) => h('option', { value: l, selected: l === site.lang }, l))), 'Sets the lang attribute screen readers use.'),
        text('Public address (optional)', 'baseUrl', { placeholder: 'https://example.com' }, 'Adds canonical links, a sitemap and robots.txt.'),
        assetPick('Favicon', 'favicon'),
        assetPick('Social share image', 'ogImage')),
      chromeSection(),
      fontsSection(),
      tokensSection());
    body.scrollTop = scrollTop;
    if (keepFocus) body.querySelector('input[aria-label="Font family name"]')?.focus();
  }
  return { el, refresh: paint };
}

// ---------------------------------------------------------------- assets

export async function importFiles(store, files) {
  const ids = [];
  for (const file of files) {
    if (!/^(image\/|video\/)/.test(file.type)) {
      toast(`“${file.name}” isn't an image or video.`, 'warn');
      continue;
    }
    if (file.size > 8 * 1024 * 1024) toast(`“${file.name}” is large (${(file.size / 1048576).toFixed(1)} MB). Smaller files keep the site fast.`, 'warn', 5000);
    const data = await readDataUrl(file);
    const dims = file.type.startsWith('image/') && file.type !== 'image/svg+xml'
      ? await new Promise((resolve) => {
          const img = new Image();
          img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
          img.onerror = () => resolve({});
          img.src = data;
        })
      : {};
    ids.push(store.addAsset({ name: file.name, mime: file.type, data, size: file.size, ...dims }));
  }
  return ids;
}

function assetGrid(store, onChoose) {
  const assets = Object.entries(store.project.assets);
  if (!assets.length) return h('p', { class: 'empty' }, 'No files yet. Upload an image to use it anywhere on your site.');
  return h('div', { class: 'asset-grid' }, assets.map(([id, a]) => {
    const isVideo = (a.mime || '').startsWith('video/');
    const thumb = isVideo ? h('video', { src: a.data, muted: true, preload: 'metadata' }) : h('img', { src: a.data, alt: '' });
    return h('div', { class: 'asset' },
      h('button', { type: 'button', class: 'asset__thumb', title: onChoose ? `Use ${a.name}` : a.name, onclick: () => onChoose?.(id) }, thumb),
      h('div', { class: 'asset__meta' }, h('span', { class: 'asset__name', title: a.name }, a.name), h('span', { class: 'asset__dim' }, a.width ? `${a.width}×${a.height}` : isVideo ? 'video' : (a.mime || '').replace('image/', ''))),
      onChoose ? null : iconButton('trash', `Delete ${a.name}`, () => store.removeAsset(id)));
  }));
}

export function createAssetsPanel({ store }) {
  const grid = h('div');
  const upload = h('button', { type: 'button', class: 'btn btn--primary btn--block', onclick: async () => {
    const files = await pickFile('image/*,video/*', true);
    if (files.length) await importFiles(store, files);
  } }, icon('upload', 14), ' Upload images or video');
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel__head' }, upload), h('div', { class: 'panel-scroll' }, grid, h('p', { class: 'panel-tip' }, 'Files are saved inside your project and written to an assets/ folder when you export.')));
  el.addEventListener('dragover', (e) => e.dataTransfer?.types.includes('Files') && e.preventDefault());
  el.addEventListener('drop', (e) => {
    if (!e.dataTransfer?.files.length) return;
    e.preventDefault();
    importFiles(store, [...e.dataTransfer.files]);
  });
  return { el, refresh: () => grid.replaceChildren(assetGrid(store)) };
}

/** Modal chooser used by image/video/favicon fields. Resolves to an asset id or null. */
export function pickAsset(store) {
  return new Promise((resolve) => {
    const holder = h('div');
    const paint = () => holder.replaceChildren(assetGrid(store, (id) => {
      resolve(id);
      holder.closest('dialog')?.querySelector('.modal__head .icon-btn')?.click();
    }));
    paint();
    const upload = h('button', { type: 'button', class: 'btn btn--primary', onclick: async () => {
      const files = await pickFile('image/*,video/*', true);
      const ids = files.length ? await importFiles(store, files) : [];
      if (ids.length === 1) {
        resolve(ids[0]);
        holder.closest('dialog')?.querySelector('.modal__head .icon-btn')?.click();
      } else paint();
    } }, icon('upload', 14), ' Upload new…');
    modal({ title: 'Choose a file', wide: true, body: h('div', null, h('div', { class: 'row-actions' }, upload), holder), actions: [{ id: 'cancel', label: 'Cancel' }] }).then(() => resolve(null));
  });
}

// ---------------------------------------------------------------- issues

export function pageOfNode(project, nodeId) {
  for (const page of project.pages) {
    let hit = false;
    walk(page.root, (n) => void (hit ||= n.id === nodeId));
    if (hit) return page.id;
  }
  return null;
}

export function createIssuesPanel({ store, getIssues }) {
  const list = h('div', { class: 'issues' });
  const el = h('div', { class: 'panel' }, h('div', { class: 'panel__head panel__head--note' }, 'Checked against WCAG 2.2 AA and common mistakes.'), h('div', { class: 'panel-scroll' }, list));
  function paint() {
    const issues = getIssues();
    if (!issues.length) return list.replaceChildren(h('p', { class: 'empty empty--good' }, icon('check', 16), ' Nothing to fix. Contrast, labels, headings and tap targets all pass.'));
    list.replaceChildren(...issues.map((i) => h('button', { type: 'button', class: `issue issue--${i.level}`, onclick: () => {
      if (!i.nodeId) return;
      const pid = pageOfNode(store.project, i.nodeId);
      if (pid && pid !== store.view.pageId) store.setView({ pageId: pid });
      store.select([i.nodeId]);
    } }, h('span', { class: 'issue__level' }, icon(i.level === 'info' ? 'focus' : 'alert', 14), i.level === 'error' ? 'Fix' : i.level === 'warn' ? 'Check' : 'Tip'), h('span', { class: 'issue__scope' }, i.scope), h('span', { class: 'issue__msg' }, i.message), i.hint ? h('span', { class: 'issue__hint' }, i.hint) : null)));
  }
  return { el, refresh: paint };
}

export const computeIssues = (project, compileWarnings) => lint(project, { compileWarnings });
export { summarize };

// ---------------------------------------------------------------- code viewer

export function openCodeView(store) {
  const out = compile(store.project, { editor: false });
  const textFiles = out.files.filter((f) => f.type === 'text');
  const pre = h('pre', { class: 'code-view', tabindex: '0' });
  const nav = h('div', { class: 'code-nav', role: 'tablist' });
  const meta = h('p', { class: 'panel-tip' });
  let current = textFiles.find((f) => f.path === (store.currentPage().slug ? `${store.currentPage().slug}.html` : 'index.html')) || textFiles[0];
  const paint = () => {
    pre.textContent = current.text;
    meta.textContent = `${current.path} · ${current.text.split('\n').length} lines · ${(new Blob([current.text]).size / 1024).toFixed(1)} KB. This is exactly the file Export writes.`;
    nav.querySelectorAll('button').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.path === current.path)));
  };
  nav.append(...textFiles.map((f) => h('button', { type: 'button', role: 'tab', class: 'tab', dataset: { path: f.path }, onclick: () => ((current = f), paint()) }, f.path)));
  paint();
  return modal({
    title: 'The code your site compiles to',
    wide: true,
    body: h('div', { class: 'code-wrap' }, nav, meta, pre),
    actions: [{ id: 'copy', label: 'Copy this file' }, { id: 'close', label: 'Close', primary: true }],
  }).then((a) => {
    if (a === 'copy') navigator.clipboard?.writeText(current.text).then(() => toast(`Copied ${current.path}`));
  });
}

export { debounce };
