// Small DOM helpers shared by Studio and the music widget.
//
// Every piece of user-controlled text (file names, track titles, display names) is
// inserted as a text node, never as HTML, so a file called `<img onerror=...>.mp4`
// is just an odd-looking name.

export const { invoke } = window.__TAURI__.core;
export const tauriEvent = window.__TAURI__.event;

/// h('div.card', { onclick, title }, child, 'text', ...)
export function h(spec, props, ...children) {
  const [tag, ...classes] = spec.split('.');
  const el = document.createElement(tag || 'div');
  if (classes.length) el.className = classes.join(' ');
  if (props && (props instanceof Node || typeof props !== 'object' || Array.isArray(props))) {
    children.unshift(props);
    props = null;
  }
  for (const [key, value] of Object.entries(props || {})) {
    if (value == null || value === false) continue;
    if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key === 'dataset') Object.assign(el.dataset, value);
    else if (key in el && key !== 'list') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

export function clear(el, ...children) {
  el.replaceChildren();
  append(el, children);
  return el;
}

// Icons: static path data defined here, never built from external input.
const ICONS = {
  settings: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm7.4-3.5c0-.5 0-1-.1-1.4l2-1.6-2-3.4-2.4 1a7.6 7.6 0 0 0-2.4-1.4L14 2.6h-4l-.5 2.6c-.9.3-1.7.8-2.4 1.4l-2.4-1-2 3.4 2 1.6a8 8 0 0 0 0 2.8l-2 1.6 2 3.4 2.4-1c.7.6 1.5 1.1 2.4 1.4l.5 2.6h4l.5-2.6c.9-.3 1.7-.8 2.4-1.4l2.4 1 2-3.4-2-1.6c.1-.4.1-.9.1-1.4Z',
  play: 'M7 4.5v15l12-7.5-12-7.5Z',
  pause: 'M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z',
  next: 'M5 5v14l10-7L5 5Zm12 0h2.5v14H17z',
  prev: 'M19 5v14L9 12l10-7ZM4.5 5H7v14H4.5z',
  shuffle: 'M3 7h3.5c3 0 4.5 2 6 5s3 5 6 5H21m0 0-2.5-2.5M21 17l-2.5 2.5M3 17h3.5c1.4 0 2.5-.5 3.4-1.300M21 7h-2.500c-1.400 0-2.500.5-3.400 1.300M21 7l-2.500-2.500M21 7l-2.500 2.500',
  repeat: 'M4 11V9.5A3.5 3.5 0 0 1 7.500 6H19m0 0-2.500-2.500M19 6l-2.500 2.500M20 13v1.500a3.500 3.500 0 0 1-3.500 3.500H5m0 0 2.500 2.500M5 18l2.500-2.500',
  star: 'm12 3.500 2.600 5.400 5.900.800-4.300 4.100 1 5.900-5.200-2.800-5.200 2.800 1-5.900L3.500 9.700l5.900-.800L12 3.500Z',
  check: 'm5 12.500 4.500 4.500L19 7.500',
  close: 'M6 6l12 12M18 6 6 18',
  plus: 'M12 5v14M5 12h14',
  crop: 'M7 3v14h14M3 7h14v14',
  display: 'M3.500 5h17v11h-17zM9 20h6M12 16v4',
  sliders: 'M4 7h9m4 0h3M4 12h3m4 0h9M4 17h11m4 0h1M15 5v4M9 10v4M17 15v4',
  trash: 'M5 7h14M10 7V4.500h4V7m-7 0 .800 12.500h8.400L17 7',
  music: 'M9 18V6l10-2v12M9 18a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Zm10-2a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0Z',
  list: 'M8 7h12M8 12h12M8 17h12M4 7h.010M4 12h.010M4 17h.010',
  widget: 'M4 6h16v9H4zM8 19h8',
  chevronLeft: 'm14.500 6-6 6 6 6',
  chevronRight: 'm9.500 6 6 6-6 6',
  up: 'm6 14.500 6-6 6 6',
  down: 'm6 9.500 6 6 6-6',
  image: 'M4 5h16v14H4zM4 15l4.500-4.500 4 4 2.500-2.500L20 17M15.500 9.500h.010',
  warning: 'M12 4 2.500 20h19L12 4Zm0 6v4.500m0 3h.010',
  volume: 'M4 9.500v5h3.500L12 18.500v-13L7.500 9.500H4Zm12-.500a4 4 0 0 1 0 6m2.500-8.500a8 8 0 0 1 0 11',
  pin: 'M9 4h6l-1 6 3 3H7l3-3-1-6Zm3 9v7',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v6m0-9h.010',
  slides: 'M3.500 7.500h13v10h-13zM7 4.500h13.500v10',
};
const FILLED = new Set(['play', 'pause', 'next', 'prev']);

export function icon(name, extraClass = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', `icon ${FILLED.has(name) ? 'fill' : ''} ${extraClass}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', ICONS[name] || '');
  svg.appendChild(path);
  return svg;
}

export function fileName(path) {
  return String(path || '').split(/[\\/]/).pop() || '';
}

export function baseName(path) {
  return fileName(path).replace(/\.[^.]+$/, '');
}

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function debounce(fn, ms) {
  let timer = 0;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

// ---- toast ----
let toastHost;
export function toast(message, kind = '') {
  if (!toastHost) {
    toastHost = h('div.toast-host', { role: 'status', 'aria-live': 'polite' });
    document.body.appendChild(toastHost);
  }
  const el = h(`div.toast${kind ? '.' + kind : ''}`, String(message));
  toastHost.appendChild(el);
  setTimeout(() => el.remove(), kind === 'error' ? 6000 : 3200);
}

/// Runs a backend command and surfaces a failure to the user instead of dropping it.
export async function call(command, args) {
  try {
    return await invoke(command, args);
  } catch (err) {
    toast(typeof err === 'string' ? err : err?.message || 'Something went wrong', 'error');
    throw err;
  }
}

// ---- modal ----
export function openModal({ title, width, body, footer, onClose }) {
  const previouslyFocused = document.activeElement;
  // Everything behind the dialog is taken out of the tab order and the
  // accessibility tree while it is open, so focus cannot wander underneath.
  const background = [...document.body.children].filter((el) => !el.inert && !el.classList.contains('toast-host'));
  const close = () => {
    scrim.remove();
    for (const el of background) el.inert = false;
    document.removeEventListener('keydown', onKey, true);
    onClose?.();
    if (previouslyFocused?.isConnected) previouslyFocused.focus();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    }
  };
  const modal = h(
    'div.modal',
    { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, style: width ? { '--w': width } : null },
    h('div.modal-head', h('h2.grow', title), h('button.icon-btn', { title: 'Close', onclick: close }, icon('close'))),
    h('div.modal-body', body),
    footer ? h('div.modal-foot', footer) : null,
  );
  if (width) modal.style.setProperty('--w', width);
  const scrim = h('div.scrim', { onmousedown: (e) => e.target === scrim && close() }, modal);
  for (const el of background) el.inert = true;
  document.body.appendChild(scrim);
  document.addEventListener('keydown', onKey, true);
  (modal.querySelector('.modal-foot .btn.primary') || modal.querySelector('.modal-body button, .modal-body input') || modal.querySelector('button'))?.focus();
  return { close, modal, body: modal.querySelector('.modal-body'), foot: modal.querySelector('.modal-foot') };
}

export function confirmDialog({ title, message, confirmLabel = 'OK', danger = false }) {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (value) => {
      answered = true;
      resolve(value);
      dialog.close();
    };
    const dialog = openModal({
      title,
      width: '24rem',
      body: h('p.muted', message),
      footer: [
        h('button.btn', { onclick: () => answer(false) }, 'Cancel'),
        h(`button.btn.${danger ? 'danger' : 'primary'}`, { onclick: () => answer(true) }, confirmLabel),
      ],
      onClose: () => !answered && resolve(false),
    });
  });
}

// ---- context menu ----
export function openMenu(x, y, items) {
  document.querySelector('.menu')?.remove();
  const menu = h(
    'div.menu',
    { role: 'menu' },
    items.map((item) =>
      item === '-'
        ? h('hr')
        : h(
            `button${item.danger ? '.danger' : ''}`,
            {
              role: 'menuitem',
              onclick: () => {
                menu.remove();
                item.action();
              },
            },
            item.label,
          ),
    ),
  );
  document.body.appendChild(menu);
  const entries = [...menu.querySelectorAll('button')];
  entries[0]?.focus();
  menu.addEventListener('keydown', (e) => {
    const index = entries.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') entries[(index + 1) % entries.length]?.focus();
    else if (e.key === 'ArrowUp') entries[(index - 1 + entries.length) % entries.length]?.focus();
    else return;
    e.preventDefault();
  });
  const rect = menu.getBoundingClientRect();
  menu.style.left = `${Math.min(x, innerWidth - rect.width - 8)}px`;
  menu.style.top = `${Math.min(y, innerHeight - rect.height - 8)}px`;
  const dismiss = (e) => {
    if (e.type === 'keydown' && e.key !== 'Escape') return;
    if (e.type === 'mousedown' && menu.contains(e.target)) return;
    menu.remove();
    document.removeEventListener('mousedown', dismiss, true);
    document.removeEventListener('keydown', dismiss, true);
    window.removeEventListener('blur', dismiss);
  };
  document.addEventListener('mousedown', dismiss, true);
  document.addEventListener('keydown', dismiss, true);
  window.addEventListener('blur', dismiss);
}

// ---- controls ----
export function segmented(options, value, onChange, { disabled = false } = {}) {
  return h(
    'div.seg',
    { role: 'group' },
    options.map(([key, label]) =>
      h('button', { 'aria-pressed': String(key === value), disabled, onclick: () => key !== value && onChange(key) }, label),
    ),
  );
}

export function toggle(checked, onChange, { disabled = false, label = '' } = {}) {
  return h('button.switch', {
    role: 'switch',
    'aria-checked': String(!!checked),
    'aria-label': label,
    disabled,
    onclick: () => onChange(!checked),
  });
}

export function paintRange(input) {
  const min = Number(input.min || 0);
  const max = Number(input.max || 100);
  const pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--fillpct', `${pct}%`);
}

export function range({ min, max, step, value, oninput, onchange, disabled, label, valueText }) {
  const input = h('input', { type: 'range', min, max, step, disabled, 'aria-label': label });
  input.value = value;
  paintRange(input);
  const describe = () => valueText && input.setAttribute('aria-valuetext', valueText(Number(input.value)));
  describe();
  input.addEventListener('input', () => {
    paintRange(input);
    describe();
    oninput?.(Number(input.value));
  });
  if (onchange) input.addEventListener('change', () => onchange(Number(input.value)));
  return input;
}

// ---- appearance ----
export const ACCENTS = [
  ['system', 'Gray', '#8C8C8C'],
  ['blue', 'Ocean', '#2E87F2'],
  ['purple', 'Aurora', '#9959F2'],
  ['pink', 'Blossom', '#F24D99'],
  ['red', 'Ember', '#E63838'],
  ['orange', 'Sunset', '#F28C2E'],
  ['yellow', 'Gold', '#F2CC2E'],
  ['green', 'Forest', '#38C761'],
  ['teal', 'Teal', '#33B3B8'],
];

/// Gold reads as a picture light on the gallery wall, so it is the default.
export const DEFAULT_ACCENT = 'yellow';

export const UI_SCALES = [
  ['compact', 'Compact', 0.92, 'Smaller icons and tighter spacing'],
  ['standard', 'Standard', 1.0, 'Balanced default layout'],
  ['comfortable', 'Comfortable', 1.06, 'Slightly larger type and controls'],
  ['large', 'Large', 1.22, 'Maximum size for accessibility'],
];

const systemDark = window.matchMedia('(prefers-color-scheme: dark)');
let currentUi = {};
systemDark.addEventListener('change', () => applyAppearance(currentUi));

/// Applies theme, accent and interface size from the saved UI preferences.
export function applyAppearance(ui = {}) {
  currentUi = ui;
  const root = document.documentElement;
  const theme = ui.theme === 'light' || ui.theme === 'dark' ? ui.theme : systemDark.matches ? 'dark' : 'light';
  root.dataset.theme = theme;
  const accent = ACCENTS.find(([key]) => key === ui.accent) || ACCENTS.find(([key]) => key === DEFAULT_ACCENT);
  const { fill, ink } = accentPair(accent[2]);
  root.style.setProperty('--accent', accent[2]);
  root.style.setProperty('--accent-fill', fill);
  root.style.setProperty('--accent-ink', ink);
  root.style.setProperty('--accent-daylight', accentOnLight(accent[2]));
  root.style.setProperty('--accent-night', accentOnDark(accent[2]));
  const scale = UI_SCALES.find(([key]) => key === ui.scale) || UI_SCALES[1];
  root.style.setProperty('--scale', String(scale[2]));
}

function luminance(hex) {
  const n = parseInt(hex.slice(1), 16);
  const channel = (v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

export function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function darken(hex, factor) {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift) => Math.round(((n >> shift) & 255) * factor).toString(16).padStart(2, '0');
  return `#${part(16)}${part(8)}${part(0)}`;
}

/// The fill and text colour for filled accent controls, chosen so the text reaches
/// WCAG AA (4.5:1). Deep accents keep white text on a slightly darkened fill;
/// bright ones (gold, green, teal, sunset) take dark text on the pure hue.
export function accentPair(hex) {
  const white = '#ffffff';
  const dark = '#0b0b0f';
  if (contrast(white, hex) >= 4.5) return { fill: hex, ink: white };
  const deeper = darken(hex, 0.8);
  if (contrast(white, deeper) >= 4.5) return { fill: deeper, ink: white };
  return { fill: hex, ink: dark };
}

function lighten(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const part = (shift) => {
    const v = (n >> shift) & 255;
    return Math.round(v + (255 - v) * amount).toString(16).padStart(2, '0');
  };
  return `#${part(16)}${part(8)}${part(0)}`;
}

/// The accent as text or as a line on the daylight theme: darkened until it reaches
/// 4.5:1 against the darkest light surface it sits on (the Library tray).
export function accentOnLight(hex, surface = '#c5cfc8') {
  let colour = hex;
  for (let factor = 0.95; contrast(colour, surface) < 4.5 && factor > 0.1; factor -= 0.05) {
    colour = darken(hex, factor);
  }
  return colour;
}

/// The accent as text on the night theme: lightened until it reaches 4.5:1 against
/// the lightest dark surface it sits on (the lit band of the wall).
export function accentOnDark(hex, surface = '#1e423c') {
  let colour = hex;
  for (let amount = 0.05; contrast(colour, surface) < 4.5 && amount < 0.95; amount += 0.05) {
    colour = lighten(hex, amount);
  }
  return colour;
}

/// Numeric dotted version compare. Returns true only when `a` is strictly newer
/// than `b` and both are plain release versions (pre-release tags never count).
export function isNewerVersion(a, b) {
  const parse = (v) => {
    const text = String(v || '').trim().replace(/^v/i, '');
    if (!/^\d+(\.\d+)*$/.test(text)) return null;
    return text.split('.').map(Number);
  };
  const x = parse(a);
  const y = parse(b);
  if (!x || !y) return false;
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] || 0) - (y[i] || 0);
    if (d !== 0) return d > 0;
  }
  return false;
}
