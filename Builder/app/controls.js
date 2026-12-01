// Value editors for the inspector. Each factory returns { el, set(value) } and calls
// onChange(value) whenever the user edits. `undefined` means "clear this value".
// `env` supplies project data: tokens(), index(), assets(), pages(), site(), pickAsset().

import { ICON_NAMES, iconSvg } from '../core/icons.js';
import { parseColor, toHex } from '../core/color.js';
import { sanitizeRichText, slugify } from '../core/sanitize.js';
import { listTokens, resolveLiteral, tokenCss } from '../core/tokens.js';
import { clamp, h, icon, iconButton, modal, round, showMenu } from './dom.js';

const labelOf = (opt) => {
  const s = String(opt).replace(/[{}]/g, '');
  return s.charAt(0).toUpperCase() + s.slice(1).replace(/[-.]/g, ' ');
};

const short = (text, n = 26) => (text.length > n ? `${text.slice(0, n - 1)}…` : text);

function tokenMenu(env, prefix, anchor, onPick, colors = false) {
  const list = listTokens(env.tokens(), `${prefix}.`);
  if (!list.length) return;
  const rect = anchor.getBoundingClientRect();
  showMenu(
    rect.left,
    rect.bottom + 4,
    list.map((t) => ({
      label: colors ? t.path.slice(prefix.length + 1) : `${t.path.slice(prefix.length + 1)}  ·  ${short(tokenCss(t))}`,
      swatch: colors ? resolveLiteral(env.index(), t.path) : undefined,
      onSelect: () => onPick(`{${t.path}}`),
    })),
  );
}

const tokenButton = (env, prefix, onPick, colors = false) => {
  const btn = h('button', { type: 'button', class: 'mini-btn', title: 'Use a design token', 'aria-label': 'Use a design token', onclick: () => tokenMenu(env, prefix, btn, onPick, colors) }, icon('sliders', 13));
  return btn;
};

// ---------------------------------------------------------------- text-ish

export function textControl({ value, onChange, placeholder = '', multiline = false, rows = 3, label = '', mono = false }) {
  const el = h(multiline ? 'textarea' : 'input', { class: `in${mono ? ' in--mono' : ''}`, type: multiline ? undefined : 'text', rows: multiline ? rows : undefined, value: value ?? '', placeholder, spellcheck: false, 'aria-label': label || undefined });
  el.addEventListener('input', () => onChange(el.value));
  return { el, set: (v) => void (el.value = v ?? '') };
}

export function boolControl({ value, onChange, label = '' }) {
  const el = h('input', { type: 'checkbox', class: 'toggle', checked: !!value, role: 'switch', 'aria-label': label });
  el.addEventListener('change', () => onChange(el.checked));
  return { el, set: (v) => void (el.checked = !!v) };
}

export function enumControl({ value, def, onChange, env }) {
  const options = [...def.options];
  const tokenOptions = def.token && env ? listTokens(env.tokens(), `${def.token}.`).map((t) => `{${t.path}}`) : [];
  if (options.length <= 4 && !tokenOptions.length && options.every((o) => String(o).length <= 10)) {
    const el = h('div', { class: 'seg', role: 'group' });
    const buttons = options.map((opt) =>
      h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': 'false', onclick: () => onChange(opt) }, labelOf(opt)),
    );
    el.append(...buttons);
    const set = (v) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(String(options[i]) === String(v))));
    set(value);
    return { el, set };
  }
  const el = h('select', { class: 'in', 'aria-label': def.label });
  el.append(h('option', { value: '' }, 'Default'));
  for (const opt of options) el.append(h('option', { value: String(opt) }, labelOf(opt)));
  if (tokenOptions.length) {
    const group = h('optgroup', { label: 'Design tokens' });
    for (const t of tokenOptions) group.append(h('option', { value: t }, labelOf(t.slice(1, -1).split('.').pop())));
    el.append(group);
  }
  const set = (v) => {
    const s = v === undefined || v === null ? '' : String(v);
    if (s && ![...el.options].some((o) => o.value === s)) el.append(h('option', { value: s }, labelOf(s)));
    el.value = s;
  };
  set(value);
  el.addEventListener('change', () => onChange(el.value === '' ? undefined : el.value));
  return { el, set };
}

// ---------------------------------------------------------------- numbers + lengths

const unitStep = (unit) => ({ px: 1, rem: 0.05, em: 0.05, '%': 1, vw: 0.5, vh: 0.5, ch: 1, deg: 1, ms: 10 })[unit] ?? 1;
const normalizeLength = (text) => (/^-?(\d+\.?\d*|\.\d+)$/.test(text) ? `${text}px` : text);
const splitLength = (text) => {
  const m = /^(-?(?:\d+\.?\d*|\.\d+))([a-z%]*)$/i.exec(String(text ?? '').trim());
  return m ? { n: parseFloat(m[1]), unit: m[2] || 'px' } : null;
};

export function lengthControl({ value, def, onChange, env, compact = false, placeholder = '' }) {
  const input = h('input', { type: 'text', class: 'in in--len', value: value ?? '', placeholder, spellcheck: false, autocomplete: 'off', 'aria-label': def.label });
  const apply = (text) => onChange(text === '' ? undefined : normalizeLength(text.trim()));
  const show = (text) => {
    input.value = text ?? '';
    input.classList.toggle('is-token', String(text ?? '').includes('{'));
  };
  input.addEventListener('change', () => apply(input.value));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') apply(input.value);
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const parts = splitLength(input.value) || { n: 0, unit: 'px' };
    const step = unitStep(parts.unit) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    const next = `${round(parts.n + step, 3)}${parts.unit}`;
    show(next);
    onChange(next);
  });

  const scrub = h('span', { class: 'scrub', title: 'Drag sideways to change (Shift = faster, Alt = finer)', 'aria-hidden': 'true' }, '↔');
  scrub.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    scrub.setPointerCapture(e.pointerId);
    const parts = splitLength(input.value) || { n: 0, unit: def.unit || 'px' };
    const startX = e.clientX;
    const move = (ev) => {
      const k = (ev.shiftKey ? 10 : ev.altKey ? 0.1 : 1) * unitStep(parts.unit);
      let n = parts.n + (ev.clientX - startX) * k * 0.5;
      if (def.negative !== true && !/^(top|right|bottom|left)/.test(def.label)) n = Math.max(0, n);
      const next = `${round(n, 2)}${parts.unit}`;
      show(next);
      onChange(next);
    };
    const up = () => {
      scrub.removeEventListener('pointermove', move);
      scrub.removeEventListener('pointerup', up);
    };
    scrub.addEventListener('pointermove', move);
    scrub.addEventListener('pointerup', up);
  });

  const extras = [];
  if (def.auto) {
    const word = def.autoAs || 'auto';
    extras.push(h('button', { type: 'button', class: 'mini-btn mini-btn--text', title: word === 'none' ? 'No limit' : 'Automatic', onclick: () => (show(word), onChange(word)) }, word));
  }
  if (def.token && env) extras.push(tokenButton(env, def.token, (t) => (show(t), onChange(t))));
  const el = h('div', { class: `len${compact ? ' len--compact' : ''}` }, compact ? null : scrub, input, ...(compact ? [] : extras));
  return { el, input, set: (v) => show(v) };
}

export function numberControl({ value, def, onChange, env }) {
  const isTok = (v) => typeof v === 'string' && v.includes('{');
  const range = h('input', { type: 'range', class: 'range', min: def.min ?? 0, max: def.max ?? 100, step: def.step ?? 1, 'aria-label': `${def.label} slider` });
  const input = h('input', { type: 'text', inputmode: 'decimal', class: 'in in--num', spellcheck: false, autocomplete: 'off', 'aria-label': def.label });
  const display = (v) => {
    input.value = v === undefined || v === null ? '' : String(v);
    input.classList.toggle('is-token', isTok(v));
    range.disabled = isTok(v);
    range.value = isTok(v) || v === undefined || v === null ? (def.min ?? 0) : v;
  };
  display(value);
  range.addEventListener('input', () => {
    const n = Number(range.value);
    input.value = String(n);
    onChange(n);
  });
  const commit = () => {
    const text = input.value.trim();
    if (text === '') return onChange(undefined);
    if (isTok(text)) return onChange(text);
    const n = parseFloat(text);
    if (!Number.isFinite(n)) return display(value);
    const c = clamp(n, def.min ?? -Infinity, def.max ?? Infinity);
    display(c);
    onChange(c);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') commit();
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const base = parseFloat(input.value);
    const step = (def.step ?? 1) * (e.shiftKey ? 10 : 1) * (e.key === 'ArrowUp' ? 1 : -1);
    const c = clamp(round((Number.isFinite(base) ? base : (def.min ?? 0)) + step, 3), def.min ?? -Infinity, def.max ?? Infinity);
    display(c);
    onChange(c);
  });
  const el = h('div', { class: 'num' }, range, input, def.unit ? h('span', { class: 'unit' }, def.unit) : null, def.token && env ? tokenButton(env, def.token, (t) => (display(t), onChange(t))) : null);
  return { el, set: display };
}

export function durationControl({ value, def, onChange, env }) {
  return lengthControl({ value, def: { ...def, unit: 'ms', token: 'duration' }, onChange: (v) => onChange(v === undefined ? v : /^\d+(\.\d+)?$/.test(v.replace('px', '')) ? Number(v.replace('px', '')) : v), env, placeholder: 'ms' });
}

export function columnsControl({ value, onChange }) {
  const opts = ['auto', 1, 2, 3, 4, 5, 6];
  const el = h('div', { class: 'seg seg--wrap', role: 'group' });
  const buttons = opts.map((o) => h('button', { type: 'button', class: 'seg__btn', 'aria-pressed': 'false', onclick: () => onChange(o) }, o === 'auto' ? 'Auto' : String(o)));
  el.append(...buttons);
  const set = (v) => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(String(opts[i]) === String(v ?? 'auto'))));
  set(value);
  return { el, set };
}

// ---------------------------------------------------------------- colour

export function colorControl({ value, def, onChange, env, label }) {
  const resolve = (v) => {
    if (!v) return null;
    const lit = String(v).startsWith('{') ? resolveLiteral(env.index(), String(v).slice(1, -1)) : v;
    return lit ? parseColor(lit) : null;
  };
  const chip = h('span', { class: 'swatch__fill' });
  const picker = h('input', { type: 'color', class: 'swatch__picker', 'aria-label': `${label || def.label} picker` });
  const swatch = h('span', { class: 'swatch' }, chip, picker);
  const input = h('input', { type: 'text', class: 'in in--color', spellcheck: false, autocomplete: 'off', placeholder: 'none', 'aria-label': label || def.label });
  const paint = (v) => {
    const c = resolve(v);
    chip.style.background = c ? `rgb(${c.r} ${c.g} ${c.b} / ${c.a ?? 1})` : 'transparent';
    swatch.classList.toggle('is-empty', !c);
    if (c) picker.value = toHex({ r: c.r, g: c.g, b: c.b }).slice(0, 7);
    input.value = v ?? '';
    input.classList.toggle('is-token', String(v ?? '').includes('{'));
  };
  paint(value);
  picker.addEventListener('input', () => {
    const prev = resolve(input.value);
    const hex = picker.value;
    const next = prev && prev.a !== undefined && prev.a < 1 ? `${hex}${Math.round(prev.a * 255).toString(16).padStart(2, '0')}` : hex;
    paint(next);
    onChange(next);
  });
  const commit = () => {
    const text = input.value.trim();
    if (text === '') return (paint(undefined), onChange(undefined));
    if (text.startsWith('{') || text === 'transparent' || text === 'currentcolor' || parseColor(text)) {
      paint(text);
      onChange(text);
    } else paint(value);
  };
  input.addEventListener('change', commit);
  input.addEventListener('keydown', (e) => e.key === 'Enter' && commit());
  const tok = tokenButton(env, 'color', (t) => (paint(t), onChange(t)), true);
  return { el: h('div', { class: 'color' }, swatch, input, tok), set: paint };
}

// ---------------------------------------------------------------- shadow

export function shadowControl({ value, onChange, env }) {
  const root = h('div', { class: 'stack-ctl' });
  const emit = (v) => onChange(v);
  const render = (v) => {
    root.replaceChildren();
    const presets = h('div', { class: 'chips' });
    const mk = (text, val, active) => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(active), onclick: () => (emit(val), render(val)) }, text);
    presets.append(mk('None', undefined, !v));
    for (const t of listTokens(env.tokens(), 'shadow.')) presets.append(mk(t.path.split('.')[1], `{${t.path}}`, v === `{${t.path}}`));
    presets.append(mk('Custom', Array.isArray(v) ? v : [{ x: 0, y: 8, blur: 24, spread: 0, color: 'rgba(0,0,0,0.15)', inset: false }], Array.isArray(v)));
    root.append(presets);
    if (!Array.isArray(v)) return;
    const layers = v.map((l) => ({ ...l }));
    const push = () => emit(layers.map((l) => ({ ...l })));
    layers.forEach((layer, i) => {
      const nums = ['x', 'y', 'blur', 'spread'].map((k) => {
        const input = h('input', { type: 'number', class: 'in in--tiny', value: layer[k] ?? 0, 'aria-label': `Shadow ${k}`, step: 1 });
        input.addEventListener('input', () => {
          layer[k] = Number(input.value) || 0;
          push();
        });
        return h('label', { class: 'tiny-field' }, h('span', null, k), input);
      });
      const color = colorControl({ value: layer.color, def: { label: 'Shadow colour' }, env, onChange: (c) => ((layer.color = c ?? 'rgba(0,0,0,0.2)'), push()) });
      const inset = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!layer.inset, onchange: (e) => ((layer.inset = e.target.checked), push()) }), 'inset');
      const del = iconButton('x', 'Remove shadow layer', () => {
        layers.splice(i, 1);
        emit(layers.length ? layers.map((l) => ({ ...l })) : undefined);
        render(layers.length ? layers : undefined);
      });
      root.append(h('div', { class: 'shadow-row' }, h('div', { class: 'shadow-row__nums' }, nums), h('div', { class: 'shadow-row__color' }, color.el, inset, del)));
    });
    root.append(
      h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
        layers.push({ x: 0, y: 2, blur: 8, spread: 0, color: 'rgba(0,0,0,0.12)', inset: false });
        push();
        render(layers);
      } }, icon('plus', 12), 'Add layer'),
    );
  };
  render(value);
  return { el: root, set: render };
}

// ---------------------------------------------------------------- gradient

export function gradientControl({ value, onChange, env }) {
  const root = h('div', { class: 'stack-ctl' });
  const css = (g) => `${g.type === 'radial' ? `radial-gradient(circle at ${g.position || 'center'}` : `linear-gradient(${g.angle ?? 180}deg`}, ${(g.stops || []).map((s) => `${previewColor(env, s.color)} ${s.pos}%`).join(', ')})`;
  const render = (v) => {
    root.replaceChildren();
    if (!v) {
      root.append(
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
          const g = { type: 'linear', angle: 135, stops: [{ color: '{color.primary}', pos: 0 }, { color: '{color.accent}', pos: 100 }] };
          onChange(g);
          render(g);
        } }, icon('plus', 12), 'Add gradient'),
      );
      return;
    }
    const g = structuredClone(v);
    const push = (rerender = false) => {
      onChange(structuredClone(g));
      bar.style.background = css(g);
      if (rerender) render(g);
    };
    const bar = h('div', { class: 'grad-bar', style: { background: css(g) } });
    const type = enumControl({ value: g.type, def: { label: 'Gradient type', options: ['linear', 'radial'] }, onChange: (t) => ((g.type = t || 'linear'), push(true)) });
    const angle = numberControl({ value: g.angle ?? 180, def: { label: 'Angle', min: 0, max: 360, step: 1, unit: 'deg' }, onChange: (a) => ((g.angle = a ?? 180), push()) });
    root.append(bar, type.el, g.type === 'radial' ? enumControl({ value: g.position || 'center', def: { label: 'Centre', options: ['center', 'top', 'bottom', 'left', 'right', 'top left', 'top right', 'bottom left', 'bottom right'] }, onChange: (p) => ((g.position = p || 'center'), push()) }).el : angle.el);
    g.stops.forEach((stop, i) => {
      const c = colorControl({ value: stop.color, def: { label: 'Stop colour' }, env, onChange: (v2) => ((stop.color = v2 ?? '#000000'), push()) });
      const pos = h('input', { type: 'number', class: 'in in--tiny', min: 0, max: 100, value: stop.pos, 'aria-label': 'Stop position %' });
      pos.addEventListener('input', () => ((stop.pos = clamp(Number(pos.value) || 0, 0, 100)), push()));
      const del = iconButton('x', 'Remove stop', () => {
        if (g.stops.length > 2) {
          g.stops.splice(i, 1);
          push(true);
        }
      });
      root.append(h('div', { class: 'stop-row' }, c.el, pos, h('span', { class: 'unit' }, '%'), del));
    });
    root.append(
      h('div', { class: 'row-actions' },
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => (g.stops.push({ color: '#ffffff', pos: 50 }), push(true)) }, icon('plus', 12), 'Add stop'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => (onChange(undefined), render(undefined)) }, 'Remove'),
      ),
    );
  };
  render(value);
  return { el: root, set: render };
}

function previewColor(env, c) {
  if (!c) return 'transparent';
  if (String(c).startsWith('{')) return resolveLiteral(env.index(), String(c).slice(1, -1)) || 'transparent';
  return c;
}

// ---------------------------------------------------------------- fonts, assets, icons, links

export function fontControl({ value, onChange, env }) {
  const el = h('select', { class: 'in', 'aria-label': 'Font' });
  el.append(h('option', { value: '' }, 'Inherit'));
  const stacks = h('optgroup', { label: 'Design tokens' });
  for (const t of listTokens(env.tokens(), 'font.family.')) stacks.append(h('option', { value: `{${t.path}}` }, labelOf(t.path.split('.').pop())));
  el.append(stacks);
  const fonts = (env.site().fonts || []).filter((f) => f?.family);
  if (fonts.length) {
    const g = h('optgroup', { label: 'Google Fonts in this site' });
    for (const f of fonts) g.append(h('option', { value: `"${f.family}", system-ui, sans-serif` }, f.family));
    el.append(g);
  }
  // Any CSS font stack, e.g. a brand font with fallbacks: the list above cannot know every font a site uses.
  const custom = h('input', { type: 'text', class: 'in in--mono', placeholder: '"Brand Sans", Helvetica, Arial, sans-serif', 'aria-label': 'Custom font stack', title: 'Type any font stack, then press Enter' });
  const apply = () => {
    const s = custom.value.trim();
    if (!s) return;
    if (!/^[\w\s"',-]+$/.test(s)) return custom.setCustomValidity('Use font names separated by commas'), custom.reportValidity();
    custom.setCustomValidity('');
    onChange(s);
  };
  custom.addEventListener('change', apply);
  const set = (v) => {
    const s = v ?? '';
    if ([...el.options].some((o) => o.value === s)) (el.value = s), (custom.value = '');
    else if (s.includes('{')) (el.append(h('option', { value: s }, short(s, 30))), (el.value = s), (custom.value = ''));
    else (el.value = ''), (custom.value = s);
  };
  set(value);
  el.addEventListener('change', () => (custom.value = '', onChange(el.value || undefined)));
  return { el: h('div', { class: 'font-ctl' }, el, custom), set };
}

export function assetControl({ value, onChange, env }) {
  const thumb = h('span', { class: 'asset-thumb' });
  const name = h('span', { class: 'asset-name' });
  const paint = (id) => {
    const a = id ? env.assets()[id] : null;
    thumb.style.backgroundImage = a ? `url("${a.data || a.url || ''}")` : '';
    name.textContent = a ? a.name : 'No image';
    thumb.classList.toggle('is-empty', !a);
  };
  paint(value);
  const choose = h('button', { type: 'button', class: 'btn btn--small', onclick: async () => {
    const id = await env.pickAsset();
    if (id) (paint(id), onChange(id));
  } }, 'Choose…');
  const clearBtn = iconButton('x', 'Remove image', () => (paint(null), onChange(null)));
  return { el: h('div', { class: 'asset-ctl' }, thumb, name, choose, clearBtn), set: paint };
}

export function iconControl({ value, onChange }) {
  const grid = h('div', { class: 'icon-grid', role: 'listbox', 'aria-label': 'Icons' });
  const buttons = ICON_NAMES.map((n) => {
    const b = h('button', { type: 'button', class: 'icon-grid__btn', role: 'option', title: n, 'aria-label': n, 'aria-selected': 'false', onclick: () => onChange(n) });
    b.innerHTML = iconSvg(n);
    return b;
  });
  grid.append(...buttons);
  const set = (v) => buttons.forEach((b, i) => b.setAttribute('aria-selected', String(ICON_NAMES[i] === v)));
  set(value);
  return { el: grid, set };
}

export function linkControl({ value, onChange, env }) {
  const listId = `links-${Math.random().toString(36).slice(2, 8)}`;
  const input = h('input', { type: 'text', class: 'in', list: listId, value: value ?? '', placeholder: 'https://…, page:about, #contact, mailto:', spellcheck: false, 'aria-label': 'Link' });
  const list = h('datalist', { id: listId });
  for (const p of env.pages()) list.append(h('option', { value: p.slug ? `page:${p.slug}` : 'page:' }, `Page: ${p.name}`));
  input.addEventListener('input', () => onChange(input.value));
  return { el: h('div', { class: 'link-ctl' }, input, list), set: (v) => void (input.value = v ?? '') };
}

// ---------------------------------------------------------------- rich text + code + form fields

export function richtextControl({ value, onChange }) {
  const area = h('div', { class: 'rich__area', contenteditable: 'true', role: 'textbox', 'aria-multiline': 'true', 'aria-label': 'Text' });
  area.innerHTML = sanitizeRichText(value || '');
  const emit = () => onChange(sanitizeRichText(area.innerHTML));
  area.addEventListener('input', emit);
  area.addEventListener('paste', (e) => {
    e.preventDefault();
    const text = (e.clipboardData || window.clipboardData).getData('text/plain');
    document.execCommand('insertText', false, text);
  });
  const cmd = (name, title, label) =>
    h('button', { type: 'button', class: 'mini-btn mini-btn--text', title, 'aria-label': title, onmousedown: (e) => e.preventDefault(), onclick: () => (document.execCommand(name), emit()) }, label);
  const linkBtn = h('button', { type: 'button', class: 'mini-btn mini-btn--text', title: 'Link', 'aria-label': 'Link', onmousedown: (e) => e.preventDefault(), onclick: async () => {
    const sel = getSelection();
    const range = sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
    const input = h('input', { type: 'text', class: 'in', placeholder: 'https://…  or  page:about', 'aria-label': 'Link address' });
    const result = await modal({ title: 'Link', body: input, actions: [{ id: 'remove', label: 'Remove link' }, { id: 'ok', label: 'Apply', primary: true }] });
    if (!result) return;
    area.focus();
    if (range) (sel.removeAllRanges(), sel.addRange(range));
    if (result === 'remove') document.execCommand('unlink');
    else if (input.value.trim()) document.execCommand('createLink', false, input.value.trim());
    emit();
  } }, 'Link');
  const bar = h('div', { class: 'rich__bar' }, cmd('bold', 'Bold', h('b', null, 'B')), cmd('italic', 'Italic', h('i', null, 'I')), cmd('underline', 'Underline', h('u', null, 'U')), linkBtn);
  return {
    el: h('div', { class: 'rich' }, bar, area),
    set: (v) => {
      if (document.activeElement !== area) area.innerHTML = sanitizeRichText(v || '');
    },
  };
}

export function formFieldsControl({ value, onChange }) {
  const root = h('div', { class: 'stack-ctl' });
  const TYPES = ['text', 'email', 'tel', 'url', 'number', 'textarea', 'select', 'checkbox'];
  const render = (v) => {
    root.replaceChildren();
    const fields = (Array.isArray(v) ? v : []).map((f) => ({ ...f }));
    const push = () => onChange(fields.map((f) => ({ ...f })));
    fields.forEach((f, i) => {
      const label = h('input', { type: 'text', class: 'in', value: f.label ?? '', placeholder: 'Label', 'aria-label': 'Field label' });
      label.addEventListener('input', () => {
        f.label = label.value;
        if (!f.userId) f.id = slugify(label.value, `field-${i + 1}`);
        push();
      });
      const type = h('select', { class: 'in', 'aria-label': 'Field type' }, TYPES.map((t) => h('option', { value: t, selected: t === f.type }, labelOf(t))));
      type.addEventListener('change', () => (f.type = type.value, push(), render(fields)));
      const req = h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!f.required, onchange: (e) => ((f.required = e.target.checked), push()) }), 'required');
      const del = iconButton('x', 'Remove field', () => (fields.splice(i, 1), push(), render(fields)));
      const opts = f.type === 'select' ? h('input', { type: 'text', class: 'in', value: (f.options || []).join(', '), placeholder: 'Option one, Option two', 'aria-label': 'Options', oninput: (e) => ((f.options = e.target.value.split(',').map((s) => s.trim()).filter(Boolean)), push()) }) : null;
      root.append(h('div', { class: 'field-row' }, h('div', { class: 'field-row__top' }, label, type), opts, h('div', { class: 'field-row__bottom' }, req, del)));
    });
    root.append(h('button', { type: 'button', class: 'btn btn--small', onclick: () => (fields.push({ id: `field-${fields.length + 1}`, label: 'New field', type: 'text', required: false }), push(), render(fields)) }, icon('plus', 12), 'Add field'));
  };
  render(value);
  return { el: root, set: render };
}

// ---------------------------------------------------------------- spacing box

/** Concentric margin/padding editor. Four inputs per ring, all token-aware. */
export function boxModelControl({ get, onChange, env }) {
  const inputs = {};
  const cell = (key, extra = '') => {
    const c = lengthControl({ value: get(key), def: { label: key, token: 'space', auto: key.startsWith('margin'), negative: key.startsWith('margin') }, onChange: (v) => onChange(key, v), env, compact: true, placeholder: '–' });
    inputs[key] = c;
    return h('div', { class: `box__cell ${extra}` }, c.el);
  };
  const el = h(
    'div',
    { class: 'box', role: 'group', 'aria-label': 'Margin and padding' },
    h('span', { class: 'box__tag box__tag--margin' }, 'margin'),
    cell('marginTop', 'box__t'),
    cell('marginRight', 'box__r'),
    cell('marginBottom', 'box__b'),
    cell('marginLeft', 'box__l'),
    h(
      'div',
      { class: 'box__padding' },
      h('span', { class: 'box__tag box__tag--padding' }, 'padding'),
      cell('paddingTop', 'box__t'),
      cell('paddingRight', 'box__r'),
      cell('paddingBottom', 'box__b'),
      cell('paddingLeft', 'box__l'),
      h('div', { class: 'box__content' }),
    ),
  );
  return { el, set: (key, v) => inputs[key]?.set(v), keys: Object.keys(inputs) };
}
