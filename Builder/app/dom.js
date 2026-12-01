// Tiny DOM helpers shared by every editor module. No framework, no innerHTML with user data.

const DIRECT = new Set(['value', 'checked', 'disabled', 'selected', 'indeterminate', 'textContent']);
// Enumerated attributes: `draggable=""` is invalid, and `false` must still be written.
const ENUMERATED = new Set(['draggable', 'spellcheck']);

export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [key, val] of Object.entries(attrs || {})) {
    if (ENUMERATED.has(key) && typeof val === 'boolean') {
      el[key] = val;
      continue;
    }
    if (val === undefined || val === null || val === false) continue;
    if (key === 'class') el.className = val;
    else if (key === 'style' && typeof val === 'object') Object.assign(el.style, val);
    else if (key === 'dataset') Object.assign(el.dataset, val);
    else if (key.startsWith('on') && typeof val === 'function') el.addEventListener(key.slice(2).toLowerCase(), val);
    else if (DIRECT.has(key)) el[key] = val;
    else el.setAttribute(key, val === true ? '' : String(val));
  }
  append(el, kids);
  return el;
}

export function append(el, kids) {
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return el;
}

export const clear = (el) => {
  el.replaceChildren();
  return el;
};

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
export const round = (n, digits = 2) => +Number(n).toFixed(digits);

export function debounce(fn, ms) {
  let t;
  const run = (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
  run.flush = (...args) => {
    clearTimeout(t);
    fn(...args);
  };
  run.cancel = () => clearTimeout(t);
  return run;
}

export function frame(fn) {
  let queued = false;
  return (...args) => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn(...args);
    });
  };
}

// ---------------------------------------------------------------- UI icons (24px grid, stroke)

const PATHS = {
  undo: 'M9 14 4 9l5-5M4 9h10.5a5.5 5.5 0 0 1 0 11H11',
  redo: 'm15 14 5-5-5-5M20 9H9.5a5.5 5.5 0 0 0 0 11H13',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  x: 'M18 6 6 18M6 6l12 12',
  check: 'm5 12 5 5L20 7',
  trash: 'M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v5M14 11v5',
  copy: 'M9 9h11v11H9zM5 15H4V4h11v1',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6',
  'eye-off': 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM3 3l18 18',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  unlock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 7.5-2',
  layers: 'm12 3 9 5-9 5-9-5zM3 13l9 5 9-5',
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10',
  heading: 'M6 4v16M18 4v16M6 12h12',
  text: 'M4 7V5h16v2M12 5v14M9 19h6',
  button: 'M3 8h18v8H3zM8 12h8',
  image: 'M3 4h18v16H3zM3 16l5-5 4 4 3-3 6 6M9 8.5a1.5 1.5 0 1 0 0 .01',
  play: 'M6 4l14 8-14 8z',
  monitor: 'M3 4h18v12H3zM8 20h8M12 16v4',
  laptop: 'M5 5h14v10H5zM2 19h20',
  tablet: 'M5 3h14v18H5zM11 18h2',
  phone: 'M7 2h10v20H7zM11 19h2',
  grid: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z',
  code: 'm16 18 6-6-6-6M8 6l-6 6 6 6',
  alert: 'M12 9v4M12 17h.01M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  sliders: 'M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6',
  page: 'M14 3H6v18h12V7zM14 3v4h4',
  palette: 'M12 3a9 9 0 1 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2H17a4 4 0 0 0 4-4c0-4.4-4-8-9-8z',
  download: 'M12 3v12m-5-5 5 5 5-5M4 21h16',
  upload: 'M12 15V3m-5 5 5-5 5 5M4 21h16',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  'chevron-right': 'm9 6 6 6-6 6',
  'chevron-down': 'm6 9 6 6 6-6',
  'chevron-up': 'm6 15 6-6 6 6',
  mail: 'M3 5h18v14H3zM3 7l9 6 9-6',
  drag: 'M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01',
  focus: 'M3 8V5a2 2 0 0 1 2-2h3M16 3h3a2 2 0 0 1 2 2v3M21 16v3a2 2 0 0 1-2 2h-3M8 21H5a2 2 0 0 1-2-2v-3M12 12h.01',
  link: 'M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1',
  sparkles: 'm12 3 1.9 5.6L19.5 10l-5.6 1.9L12 17.5l-1.9-5.6L4.5 10l5.6-1.4z',
  group: 'M4 4h16v16H4zM9 9h6v6H9z',
  save: 'M5 3h12l4 4v14H5zM8 3v6h8V3M8 21v-7h8v7',
  folder: 'M3 6h6l2 2h10v11H3z',
  zoomin: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-5-5M11 8v6M8 11h6',
  'align-left': 'M4 3v18M8 7h12M8 13h8',
  'align-center-h': 'M12 3v18M6 7h12M8 13h8',
  'align-right': 'M20 3v18M4 7h12M8 13h8',
  'align-top': 'M3 4h18M7 8v12M13 8v8',
  'align-center-v': 'M3 12h18M7 6v12M13 8v8',
  'align-bottom': 'M3 20h18M7 4v12M13 8v8',
  reset: 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5',
  star: 'm12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z',
  cursor: 'M5 3l14 7-6 2-2 6z',
  hand: 'M8 13V5a1.5 1.5 0 0 1 3 0v6M11 10V4a1.5 1.5 0 0 1 3 0v7M14 11V6a1.5 1.5 0 0 1 3 0v8c0 4-2 6-6 6-3 0-4-1-6-4l-1-2a1.5 1.5 0 0 1 3-1l1 1',
  pen: 'M4 20h4L20 8l-4-4L4 16zM14 6l4 4',
  bench: 'M3 5h18v5H3zM5 10v9M19 10v9M9 14h6',
};

export function icon(name, size = 16) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', size);
  svg.setAttribute('height', size);
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.75');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name] || PATHS.box);
  svg.append(path);
  return svg;
}

/** Icon button with an accessible name and a tooltip. */
export function iconButton(name, label, onClick, attrs = {}) {
  return h('button', { type: 'button', class: 'icon-btn', title: label, 'aria-label': label, onclick: onClick, ...attrs }, icon(name));
}

// ---------------------------------------------------------------- toast / menu / modal

let toastHost;
export function toast(message, kind = 'info', ms = 3200) {
  if (!toastHost) {
    toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' });
    document.body.append(toastHost);
  }
  const el = h('div', { class: `toast toast--${kind}` }, message);
  toastHost.append(el);
  setTimeout(() => el.remove(), ms);
}

let openMenu = null;
export function closeMenu() {
  openMenu?.remove();
  openMenu = null;
}

/** items: [{label, icon?, hint?, onSelect, disabled?, danger?}] or '-' for a separator. */
export function showMenu(x, y, items) {
  closeMenu();
  const menu = h('div', { class: 'menu', role: 'menu' });
  for (const item of items) {
    if (item === '-') {
      menu.append(h('div', { class: 'menu__sep', role: 'separator' }));
      continue;
    }
    menu.append(
      h(
        'button',
        {
          type: 'button',
          role: 'menuitem',
          class: `menu__item${item.danger ? ' is-danger' : ''}`,
          disabled: !!item.disabled,
          onclick: () => {
            closeMenu();
            item.onSelect?.();
          },
        },
        item.swatch ? h('span', { class: 'menu__swatch', style: { background: item.swatch } }) : item.icon ? icon(item.icon, 14) : h('span', { class: 'menu__blank' }),
        h('span', { class: 'menu__label' }, item.label),
        item.hint ? h('kbd', null, item.hint) : null,
      ),
    );
  }
  (document.querySelector('main') || document.body).append(menu);
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${clamp(x, 4, innerWidth - rect.width - 4)}px`;
  menu.style.top = `${clamp(y, 4, innerHeight - rect.height - 4)}px`;
  menu.querySelector('button:not([disabled])')?.focus();
  openMenu = menu;
  const dismiss = (e) => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    if (e.type === 'pointerdown' && menu.contains(e.target)) return;
    closeMenu();
    removeEventListener('pointerdown', dismiss, true);
    removeEventListener('keydown', dismiss, true);
  };
  setTimeout(() => {
    addEventListener('pointerdown', dismiss, true);
    addEventListener('keydown', dismiss, true);
  });
}

/** Resolves with the chosen action id, or null when dismissed. */
export function modal({ title, body, actions = [{ id: 'ok', label: 'OK', primary: true }], wide = false }) {
  return new Promise((resolve) => {
    const previous = document.activeElement;
    const done = (value) => {
      dialog.close();
      dialog.remove();
      previous?.focus?.();
      resolve(value);
    };
    const dialog = h(
      'dialog',
      { class: `modal${wide ? ' modal--wide' : ''}`, 'aria-label': title, onclose: () => resolve(null), oncancel: () => done(null) },
      h('header', { class: 'modal__head' }, h('h2', null, title), iconButton('x', 'Close', () => done(null))),
      h('div', { class: 'modal__body' }, body),
      actions.length
        ? h(
            'footer',
            { class: 'modal__foot' },
            actions.map((a) => h('button', { type: 'button', class: `btn${a.primary ? ' btn--primary' : ''}${a.danger ? ' btn--danger' : ''}`, onclick: () => done(a.id) }, a.label)),
          )
        : null,
    );
    document.body.append(dialog);
    dialog.showModal();
  });
}

// ---------------------------------------------------------------- files

/** Asks for one line of text in a dialog. Resolves with the trimmed text, or null when cancelled or left empty. */
export async function askText({ title, label, value = '', confirm = 'Save', hint = '' }) {
  const input = h('input', { type: 'text', class: 'in', value, maxlength: 80, spellcheck: false, 'aria-label': label });
  const body = h('div', { class: 'field' }, h('span', { class: 'field__label' }, label), input, hint ? h('span', { class: 'field__hint' }, hint) : null);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') input.closest('dialog')?.querySelector('.btn--primary')?.click();
  });
  const result = modal({ title, body, actions: [{ id: 'cancel', label: 'Cancel' }, { id: 'ok', label: confirm, primary: true }] });
  requestAnimationFrame(() => {
    input.focus();
    input.select();
  });
  const answer = await result;
  return answer === 'ok' && input.value.trim() ? input.value.trim() : null;
}
export function download(filename, blobOrText, type = 'application/octet-stream') {
  const blob = blobOrText instanceof Blob ? blobOrText : new Blob([blobOrText], { type });
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: filename });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export const readDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

export function pickFile(accept, multiple = false) {
  return new Promise((resolve) => {
    const input = h('input', { type: 'file', accept, multiple, style: { display: 'none' } });
    input.addEventListener('change', () => {
      resolve([...input.files]);
      input.remove();
    });
    input.addEventListener('cancel', () => {
      resolve([]);
      input.remove();
    });
    document.body.append(input);
    input.click();
  });
}
