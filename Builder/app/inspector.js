// Right-hand inspector. Everything it shows is generated from core/schema.js (NODE_TYPES
// for content fields, PROPS + GROUPS for style), so a property that can be edited here
// can always be compiled, and the other way round.

import { resolveAt, originAt } from '../core/cascade.js';
import { BP_IDS, BP_META, GROUPS, NODE_TYPES, PROPS, STATES, STYLE_KEYS } from '../core/schema.js';
import { assetControl, boolControl, boxModelControl, colorControl, columnsControl, durationControl, enumControl, fontControl, formFieldsControl, gradientControl, iconControl, lengthControl, linkControl, numberControl, richtextControl, shadowControl, textControl } from './controls.js';
import { h, icon, iconButton, showMenu } from './dom.js';

const MEDIA = new Set(['image', 'video']);
const FLOW = new Set(['stack', 'row', 'grid']);
const CORNERS = ['radiusTL', 'radiusTR', 'radiusBR', 'radiusBL'];
const SIDES = ['borderTop', 'borderRight', 'borderBottom', 'borderLeft'];
const SPACING = ['marginTop', 'marginRight', 'marginBottom', 'marginLeft', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
const INSETS = ['top', 'right', 'bottom', 'left'];

export function createInspector({ store, env, host, canvas }) {
  const collapsed = new Set(['effects', 'border', 'child']);
  let tab = 'design';
  let signature = '';
  let syncers = [];

  const primary = () => store.find(store.selection[0])?.node ?? null;
  const parentOf = (node) => store.find(node.id)?.parent ?? null;
  const layoutOf = (node, bp) => (node ? resolveAt(node, bp).layout || 'stack' : null);

  const sigOf = () => {
    const node = primary();
    if (!node) return `none|${store.currentPage().id}|${tab}`;
    const bp = store.view.bp;
    const res = resolveAt(node, bp);
    return [store.selection.join(), bp, tab, store.view.state, node.type, node.locked, res.layout, res.columns === undefined || res.columns === 'auto', res.position === undefined || res.position === 'static', SIDES.some((k) => res[k]), layoutOf(parentOf(node), bp), store.project.pages.length].join('|');
  };

  // ------------------------------------------------------------ property binding

  function bound(key, mode) {
    const def = PROPS[key];
    const ids = [...store.selection];
    const bp = store.view.bp;
    const node = () => store.find(ids[0])?.node;
    // An unset switch that the compiler treats as "on" (Wrap items) must read as on, or the first click does nothing.
    const read = () => {
      const v = mode.state ? node()?.states?.[mode.state]?.[key] : resolveAt(node(), bp)[key];
      return def.defaultOn && v === undefined ? true : v;
    };
    const write = (value) => {
      // Switching "hide" off only means "unset" when no smaller size hides the node; otherwise it has to be
      // stored as an explicit false, or the smaller size's hide keeps winning and the node can never come back.
      const hiddenBelow = () => {
        let hidden = false;
        for (const id of BP_IDS) {
          if (id === bp) break;
          const layer = node()?.style?.[id];
          if (layer && 'hide' in layer) hidden = layer.hide === true;
        }
        return hidden;
      };
      const v = key === 'hide' && value === false && !hiddenBelow() ? undefined : value;
      if (mode.state) store.setStateStyle(ids, mode.state, { [key]: v }, { coalesce: true });
      else store.setStyle(ids, { [key]: v }, { bp, coalesce: true });
    };
    const origin = () => (mode.state ? (node()?.states?.[mode.state] && key in node().states[mode.state] ? bp : null) : originAt(node(), bp, key));
    return { def, read, write, origin, bp, ids };
  }

  function makeControl(key, b, compact = false) {
    const { def, write } = b;
    const value = b.read();
    switch (def.type) {
      case 'enum':
        return enumControl({ value, def, onChange: write, env });
      case 'length':
        return lengthControl({ value, def, onChange: write, env, compact });
      case 'number':
        return numberControl({ value, def, onChange: write, env });
      case 'bool':
        return boolControl({ value, onChange: write, label: def.label });
      case 'color':
        return colorControl({ value, def, onChange: write, env });
      case 'shadow':
        return shadowControl({ value, onChange: write, env });
      case 'gradient':
        return gradientControl({ value, onChange: write, env });
      case 'font':
        return fontControl({ value, onChange: write, env });
      case 'asset':
        return assetControl({ value, onChange: write, env });
      case 'columns':
        return columnsControl({ value, onChange: write });
      case 'duration':
        return durationControl({ value, def, onChange: write, env });
      default:
        return textControl({ value, onChange: write });
    }
  }

  function row(key, mode) {
    const b = bound(key, mode);
    const ctl = makeControl(key, b);
    const stacked = ['shadow', 'gradient', 'columns'].includes(b.def.type);
    const dot = h('span', { class: 'dot' });
    const resetBtn = iconButton('reset', 'Reset to inherited', () => b.write(undefined), { class: 'icon-btn icon-btn--tiny' });
    const label = h('label', { class: 'prop__label' }, b.def.label, dot);
    const el = h('div', { class: `prop${stacked ? ' prop--stack' : ''}`, dataset: { key } }, label, h('div', { class: 'prop__ctl' }, ctl.el), resetBtn);
    const paint = () => {
      const origin = b.origin();
      dot.className = `dot${origin === b.bp ? ' dot--set' : origin ? ' dot--inherit' : ''}`;
      dot.title = origin === b.bp ? 'Set at this size' : origin ? `Inherited from ${BP_META[origin].label}` : '';
      resetBtn.hidden = origin !== b.bp;
    };
    paint();
    el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [
        { label: 'Reset to inherited', icon: 'reset', disabled: b.origin() !== b.bp, onSelect: () => b.write(undefined) },
        ...(mode.state || b.bp === 'base' ? [] : [{ label: 'Unset at this size', icon: 'x', onSelect: () => store.unsetStyle(b.ids, [key]) }]),
      ]);
    });
    syncers.push(() => {
      ctl.set(b.read());
      paint();
    });
    return el;
  }

  // ------------------------------------------------------------ design groups

  function applies(key, node, res, parentLayout) {
    const def = PROPS[key];
    const layout = res.layout || 'stack';
    const container = !!NODE_TYPES[node.type].container;
    if (def.scope === 'container') {
      if (!container) return false;
      if (['gap', 'align', 'justify'].includes(key)) return layout !== 'frame' && layout !== 'block';
      if (key === 'wrap') return layout === 'row';
      if (key === 'columns') return layout === 'grid';
      if (key === 'minCol') return layout === 'grid' && (res.columns === undefined || res.columns === 'auto');
      if (key === 'frameW' || key === 'frameH') return layout === 'frame';
      return true;
    }
    if (def.scope === 'section') return node.type === 'section';
    if (def.scope === 'text') return !MEDIA.has(node.type) && node.type !== 'divider';
    if (def.scope === 'media') return MEDIA.has(node.type);
    if (def.scope === 'icon') return node.type === 'icon';
    if (def.frame) return parentLayout === 'frame';
    if (['alignSelf', 'grow', 'shrink', 'basis', 'order', 'snapAlign'].includes(key)) return FLOW.has(parentLayout);
    if (key === 'colSpan') return parentLayout === 'grid';
    if (['bgImage', 'bgSize', 'bgPosition', 'bgOverlay'].includes(key)) return !MEDIA.has(node.type) && node.type !== 'divider';
    return true;
  }

  function spacingBlock(mode) {
    const ids = [...store.selection];
    const bp = store.view.bp;
    const node = () => store.find(ids[0])?.node;
    const box = boxModelControl({
      get: (k) => resolveAt(node(), bp)[k],
      onChange: (k, v) => store.setStyle(ids, { [k]: v }, { bp, coalesce: true }),
      env,
    });
    syncers.push(() => SPACING.forEach((k) => box.set(k, resolveAt(node(), bp)[k])));
    return box.el;
  }

  function borderBlock(res) {
    const ids = [...store.selection];
    const bp = store.view.bp;
    const node = () => store.find(ids[0])?.node;
    const frag = h('div', { class: 'prop-set' });
    const widths = h('div', { class: 'quad', role: 'group', 'aria-label': 'Border widths' });
    const wInputs = SIDES.map((k) => {
      const c = lengthControl({ value: resolveAt(node(), bp)[k], def: { ...PROPS[k], label: PROPS[k].label }, onChange: (v) => store.setStyle(ids, { [k]: v }, { bp, coalesce: true }), env, compact: true, placeholder: '–' });
      syncers.push(() => c.set(resolveAt(node(), bp)[k]));
      return h('label', { class: 'quad__cell' }, h('span', null, k.replace('border', '')[0]), c.el);
    });
    widths.append(...wInputs);
    const all = lengthControl({ value: '', def: { label: 'All borders' }, onChange: (v) => store.setStyle(ids, Object.fromEntries(SIDES.map((k) => [k, v])), { bp, coalesce: true }), env, compact: true, placeholder: 'all' });
    frag.append(h('div', { class: 'prop' }, h('label', { class: 'prop__label' }, 'Width'), h('div', { class: 'prop__ctl' }, all.el)), widths);
    if (SIDES.some((k) => res[k])) for (const k of ['borderStyle', 'borderColor']) frag.append(row(k, {}));
    return frag;
  }

  function radiusBlock() {
    const ids = [...store.selection];
    const bp = store.view.bp;
    const node = () => store.find(ids[0])?.node;
    const frag = h('div', { class: 'prop-set' });
    const all = lengthControl({ value: '', def: { label: 'All corners', token: 'radius' }, onChange: (v) => store.setStyle(ids, Object.fromEntries(CORNERS.map((k) => [k, v])), { bp, coalesce: true }), env, placeholder: 'all' });
    frag.append(h('div', { class: 'prop' }, h('label', { class: 'prop__label' }, 'Radius'), h('div', { class: 'prop__ctl' }, all.el)));
    const quad = h('div', { class: 'quad', role: 'group', 'aria-label': 'Corner radii' });
    CORNERS.forEach((k, i) => {
      const c = lengthControl({ value: resolveAt(node(), bp)[k], def: PROPS[k], onChange: (v) => store.setStyle(ids, { [k]: v }, { bp, coalesce: true }), env, compact: true, placeholder: '–' });
      syncers.push(() => c.set(resolveAt(node(), bp)[k]));
      quad.append(h('label', { class: 'quad__cell' }, h('span', null, ['↖', '↗', '↘', '↙'][i]), c.el));
    });
    frag.append(quad);
    return frag;
  }

  function designTab(node) {
    const bp = store.view.bp;
    const res = resolveAt(node, bp);
    const parent = parentOf(node);
    const parentLayout = parent ? layoutOf(parent, bp) : null;
    const wrap = h('div', { class: 'groups' });
    for (const group of GROUPS) {
      const keys = Object.keys(PROPS).filter((k) => PROPS[k].group === group.id && applies(k, node, res, parentLayout));
      if (!keys.length) continue;
      const open = !collapsed.has(group.id);
      const body = h('div', { class: 'group__body' });
      const mode = {};
      if (group.id === 'space') {
        body.append(spacingBlock(mode));
      } else if (group.id === 'border') {
        body.append(borderBlock(res), radiusBlock());
      } else {
        for (const k of keys) {
          if (group.id === 'position' && INSETS.includes(k) && (!res.position || res.position === 'static')) continue;
          body.append(row(k, mode));
        }
      }
      const head = h('button', { type: 'button', class: 'group__head', 'aria-expanded': String(open), onclick: () => {
        if (collapsed.has(group.id)) collapsed.delete(group.id);
        else collapsed.add(group.id);
        render();
      } }, icon(open ? 'chevron-down' : 'chevron-right', 14), group.label);
      wrap.append(h('section', { class: 'group' }, head, open ? body : null));
    }
    return wrap;
  }

  function statesTab(node) {
    const state = store.view.state || 'hover';
    const wrap = h('div', { class: 'groups' });
    const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'State' });
    for (const s of STATES) seg.append(h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': String(s === state), onclick: () => (store.setView({ state: s }), render()) }, s));
    wrap.append(
      h('p', { class: 'hint' }, `Styles that apply only while the visitor ${state === 'hover' ? 'hovers over' : state === 'focus' ? 'focuses (keyboard)' : 'presses'} this item. They apply at every screen size. Leave a field empty to keep the normal look.`),
      seg,
    );
    const keys = Object.keys(PROPS).filter((k) => PROPS[k].state && applies(k, node, resolveAt(node, store.view.bp), parentOf(node) ? layoutOf(parentOf(node), store.view.bp) : null));
    for (const k of keys) wrap.append(row(k, { state }));
    for (const k of ['transitionDuration', 'transitionEase']) wrap.append(row(k, {}));
    return wrap;
  }

  // ------------------------------------------------------------ content + advanced

  function contentTab(node) {
    const ids = [...store.selection];
    const type = NODE_TYPES[node.type];
    const wrap = h('div', { class: 'groups' });
    const fields = type.fields || [];
    if (!fields.length) wrap.append(h('p', { class: 'hint' }, 'This item has no content of its own. Use the Design tab to style it, or add elements inside it from the Add panel.'));
    for (const f of fields) {
      const value = () => store.find(ids[0])?.node.props[f.key];
      const write = (v) => store.setProps(ids, { [f.key]: v }, { coalesce: true });
      let ctl;
      switch (f.control) {
        case 'select':
          ctl = enumControl({ value: value(), def: { label: f.label, options: f.options }, onChange: (v) => write(v === undefined ? undefined : typeof f.options[0] === 'number' ? Number(v) : v), env });
          break;
        case 'richtext':
          ctl = richtextControl({ value: value(), onChange: write });
          break;
        case 'link':
          ctl = linkControl({ value: value(), onChange: write, env });
          break;
        case 'bool':
          ctl = boolControl({ value: value(), onChange: write, label: f.label });
          break;
        case 'asset':
          ctl = assetControl({ value: value(), onChange: (id) => store.setProps(ids, { asset: id || null, ...(id ? { src: '' } : {}) }), env });
          break;
        case 'icon':
          ctl = iconControl({ value: value(), onChange: write });
          break;
        case 'formfields':
          ctl = formFieldsControl({ value: value(), onChange: write });
          break;
        case 'code':
          ctl = textControl({ value: value(), onChange: write, multiline: true, rows: 8, mono: true, label: f.label });
          break;
        default:
          ctl = textControl({ value: value(), onChange: write, label: f.label });
      }
      const inline = f.control === 'bool';
      wrap.append(h('div', { class: `prop prop--stack${inline ? ' prop--inline' : ''}` }, h('label', { class: 'prop__label' }, f.label), h('div', { class: 'prop__ctl' }, ctl.el)));
      syncers.push(() => ctl.set(value()));
    }
    return wrap;
  }

  function advancedTab(node) {
    const ids = [...store.selection];
    const bp = store.view.bp;
    const wrap = h('div', { class: 'groups' });
    const attr = (key, label, placeholder = '') => {
      const c = textControl({ value: node.attrs[key] ?? '', placeholder, label, onChange: (v) => store.setAttrs(node.id, { [key]: v }) });
      wrap.append(h('div', { class: 'prop prop--stack' }, h('label', { class: 'prop__label' }, label), h('div', { class: 'prop__ctl' }, c.el)));
    };
    const name = textControl({ value: node.name, label: 'Layer name', onChange: (v) => store.setNodeField(node.id, 'name', v, { coalesce: `name:${node.id}` }) });
    wrap.append(h('div', { class: 'prop prop--stack' }, h('label', { class: 'prop__label' }, 'Layer name'), h('div', { class: 'prop__ctl' }, name.el)));
    attr('id', 'HTML id (for anchor links)', 'pricing');
    attr('class', 'Extra class name', 'my-class');
    attr('aria-label', 'Accessible label', '');
    attr('title', 'Tooltip (title)', '');
    attr('role', 'ARIA role', '');
    attr('lang', 'Language override', 'fr');
    const css = h('textarea', { class: 'in in--mono', rows: 6, spellcheck: false, placeholder: 'mix-blend-mode: multiply;\nclip-path: circle(50%);', 'aria-label': `Custom CSS at ${BP_META[bp].label}`, value: node.css?.[bp] ?? '' });
    css.addEventListener('input', () => store.setCss(node.id, bp, css.value));
    wrap.append(
      h('div', { class: 'prop prop--stack' }, h('label', { class: 'prop__label' }, `Custom CSS · ${BP_META[bp].label}`), h('p', { class: 'hint' }, 'Declarations only, exported exactly as written. Anything the controls cannot do can go here.'), css),
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        const keys = Object.keys(node.style[bp] || {});
        if (keys.length) store.setStyle(ids, Object.fromEntries(keys.map((k) => [k, undefined])), { bp });
      } }, icon('reset', 12), `Reset all overrides at ${BP_META[bp].label}`),
    );
    return wrap;
  }

  // ------------------------------------------------------------ chrome

  function issuesBlock(node) {
    const issues = env.issuesFor(node.id);
    if (!issues.length) return null;
    return h(
      'div',
      { class: 'issues' },
      issues.slice(0, 4).map((i) => h('div', { class: `issue issue--${i.level}` }, icon('alert', 14), h('div', null, h('strong', null, i.message), i.hint ? h('span', null, ` ${i.hint}`) : null))),
    );
  }

  function header(node) {
    const ids = [...store.selection];
    const bp = store.view.bp;
    const multi = ids.length > 1;
    const hidden = resolveAt(node, bp).hide === true;
    return h(
      'div',
      { class: 'insp__head' },
      h('div', { class: 'insp__title' }, h('span', { class: 'insp__type' }, multi ? `${ids.length} items` : NODE_TYPES[node.type].label), h('span', { class: 'insp__name' }, multi ? 'Edits apply to all' : node.name)),
      h(
        'div',
        { class: 'insp__actions' },
        iconButton(node.locked ? 'lock' : 'unlock', node.locked ? 'Unlock' : 'Lock (protect from edits)', () => ids.forEach((id) => store.setNodeField(id, 'locked', !node.locked))),
        iconButton(hidden ? 'eye-off' : 'eye', hidden ? `Show at ${BP_META[bp].label}` : `Hide at ${BP_META[bp].label}`, () => store.setStyle(ids, { hide: hidden ? undefined : true }, { bp })),
        iconButton('copy', 'Duplicate (Ctrl+D)', () => store.duplicate(ids)),
        iconButton('trash', 'Delete', () => store.remove(ids), { class: 'icon-btn icon-btn--danger' }),
      ),
      h('div', { class: 'bp-note' }, icon('sliders', 12), `Editing at ${BP_META[bp].label} (${store.view.width}px). Changes apply here and up; smaller sizes keep their own look.`),
    );
  }

  function pageSettings() {
    const page = store.currentPage();
    const wrap = h('div', { class: 'groups' });
    const field = (label, key, opts = {}) => {
      const c = textControl({ value: page[key] ?? '', label, multiline: opts.multiline, rows: 3, placeholder: opts.placeholder, onChange: (v) => store.setPage(page.id, { [key]: v }) });
      wrap.append(h('div', { class: 'prop prop--stack' }, h('label', { class: 'prop__label' }, label), h('div', { class: 'prop__ctl' }, c.el)));
    };
    wrap.append(h('p', { class: 'hint' }, 'Nothing selected. Click anything on the page to edit it, or set up this page below.'));
    field('Page title (browser tab and search results)', 'title', { placeholder: page.name });
    field('Description (search results)', 'description', { multiline: true });
    const flag = (label, key) => {
      const c = boolControl({ value: page[key], label, onChange: (v) => store.setPage(page.id, { [key]: v }) });
      wrap.append(h('div', { class: 'prop prop--inline' }, h('label', { class: 'prop__label' }, label), h('div', { class: 'prop__ctl' }, c.el)));
    };
    flag('Show site header', 'useHeader');
    flag('Show site footer', 'useFooter');
    flag('Hide from search engines', 'noindex');
    return wrap;
  }

  function render() {
    syncers = [];
    const keepScroll = host.querySelector('.insp__body')?.scrollTop ?? 0;
    host.replaceChildren();
    const node = primary();
    signature = sigOf();
    if (!node) {
      host.append(h('div', { class: 'insp__body' }, pageSettings()));
      return;
    }
    const multi = store.selection.length > 1;
    const sameType = store.nodes(store.selection).every((n) => n.type === node.type);
    if (tab === 'content' && (multi && !sameType)) tab = 'design';
    const tabs = [['content', 'Content'], ['design', 'Design'], ['states', 'States'], ['advanced', 'Advanced']].filter(([id]) => !(id === 'content' && multi && !sameType));
    const bar = h('div', { class: 'tabs', role: 'tablist' }, tabs.map(([id, label]) => h('button', { type: 'button', role: 'tab', class: 'tab', 'aria-selected': String(tab === id), onclick: () => ((tab = id), render()) }, label)));
    const body = tab === 'content' ? contentTab(node) : tab === 'states' ? statesTab(node) : tab === 'advanced' ? advancedTab(node) : designTab(node);
    host.append(header(node), bar, h('div', { class: 'insp__body', role: 'tabpanel' }, issuesBlock(node), body));
    host.querySelector('.insp__body').scrollTop = keepScroll;
  }

  function refresh() {
    if (sigOf() !== signature) return render();
    for (const sync of syncers) sync();
  }

  store.on('selection', render);
  store.on('view', (patch) => {
    if (patch && ('bp' in patch || 'state' in patch || 'pageId' in patch || 'mode' in patch)) render();
  });
  store.on('project', refresh);
  render();
  return { render, refresh, setTab: (t) => ((tab = t), render()) };
}

export { STYLE_KEYS };
