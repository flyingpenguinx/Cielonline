// Colour schemes: a library of well-known palettes, a generator, and an extractor.
//
// Library: every colour is copied verbatim from the palette's own repository, and every role
// (primary, secondary, accent, bg, text) is a *name* looked up in that palette, so a colour that
// the authors never published cannot appear here. Star counts are popularity evidence from the
// GitHub API on STARS_AS_OF; licences are the ones the repositories declare.
//
// Generator and extractor: colour maths is done in OKLCH/OKLab (Ottosson, 2020), where equal steps
// look equal, instead of HSL, where "the same lightness" is not. Large surfaces carry only a
// whisper of the brand hue (tinted neutrals) and the text/background pair is always checked
// against WCAG contrast by the callers that apply it (paletteColors in tokens.js).

import { contrastRatio, oklchToHex, parseColor, rgbToOklch, toHex } from './color.js';

export const STARS_AS_OF = '2026-12-01';

const SOURCES = {
  dracula: { name: 'Dracula', url: 'https://github.com/dracula/dracula-theme', license: 'MIT', stars: 23625 },
  catppuccin: { name: 'Catppuccin', url: 'https://github.com/catppuccin/catppuccin', license: 'MIT', stars: 19990 },
  solarized: { name: 'Solarized', url: 'https://github.com/altercation/solarized', license: 'MIT', stars: 16017 },
  gruvbox: { name: 'Gruvbox', url: 'https://github.com/morhetz/gruvbox', license: 'MIT/X11 (stated in its README; GitHub shows no SPDX tag)', stars: 15850 },
  tokyonight: { name: 'Tokyo Night', url: 'https://github.com/folke/tokyonight.nvim', license: 'Apache-2.0', stars: 8332 },
  nord: { name: 'Nord', url: 'https://github.com/nordtheme/nord', license: 'MIT', stars: 6926 },
  kanagawa: { name: 'Kanagawa', url: 'https://github.com/rebelot/kanagawa.nvim', license: 'MIT', stars: 6465 },
  opencolor: { name: 'Open Color', url: 'https://github.com/yeun/open-color', license: 'MIT', stars: 5584 },
  everforest: { name: 'Everforest', url: 'https://github.com/sainnhe/everforest', license: 'MIT', stars: 4293 },
  rosepine: { name: 'Rosé Pine', url: 'https://github.com/rose-pine/rose-pine-theme', license: 'MIT', stars: 1639 },
};

const table = (keys, values) => Object.fromEntries(keys.map((k, i) => [k, values[i]]));

const CATPPUCCIN_KEYS = ['base', 'mantle', 'text', 'subtext0', 'mauve', 'blue', 'green', 'peach', 'pink', 'lavender', 'teal', 'red', 'yellow', 'rosewater', 'sapphire', 'sky', 'flamingo', 'maroon', 'surface0'];
const CATPPUCCIN = {
  latte: table(CATPPUCCIN_KEYS, ['#eff1f5', '#e6e9ef', '#4c4f69', '#6c6f85', '#8839ef', '#1e66f5', '#40a02b', '#fe640b', '#ea76cb', '#7287fd', '#179299', '#d20f39', '#df8e1d', '#dc8a78', '#209fb5', '#04a5e5', '#dd7878', '#e64553', '#ccd0da']),
  frappe: table(CATPPUCCIN_KEYS, ['#303446', '#292c3c', '#c6d0f5', '#a5adce', '#ca9ee6', '#8caaee', '#a6d189', '#ef9f76', '#f4b8e4', '#babbf1', '#81c8be', '#e78284', '#e5c890', '#f2d5cf', '#85c1dc', '#99d1db', '#eebebe', '#ea999c', '#414559']),
  macchiato: table(CATPPUCCIN_KEYS, ['#24273a', '#1e2030', '#cad3f5', '#a5adcb', '#c6a0f6', '#8aadf4', '#a6da95', '#f5a97f', '#f5bde6', '#b7bdf8', '#8bd5ca', '#ed8796', '#eed49f', '#f4dbd6', '#7dc4e4', '#91d7e3', '#f0c6c6', '#ee99a0', '#363a4f']),
  mocha: table(CATPPUCCIN_KEYS, ['#1e1e2e', '#181825', '#cdd6f4', '#a6adc8', '#cba6f7', '#89b4fa', '#a6e3a1', '#fab387', '#f5c2e7', '#b4befe', '#94e2d5', '#f38ba8', '#f9e2af', '#f5e0dc', '#74c7ec', '#89dceb', '#f2cdcd', '#eba0ac', '#313244']),
};

const NORD = {
  nord0: '#2e3440', nord1: '#3b4252', nord2: '#434c5e', nord3: '#4c566a',
  nord4: '#d8dee9', nord5: '#e5e9f0', nord6: '#eceff4',
  nord7: '#8fbcbb', nord8: '#88c0d0', nord9: '#81a1c1', nord10: '#5e81ac',
  nord11: '#bf616a', nord12: '#d08770', nord13: '#ebcb8b', nord14: '#a3be8c', nord15: '#b48ead',
};

const DRACULA = { background: '#282A36', foreground: '#F8F8F2', comment: '#6272A4', selection: '#44475A', red: '#FF5555', orange: '#FFB86C', yellow: '#F1FA8C', green: '#50FA7B', cyan: '#8BE9FD', purple: '#BD93F9', pink: '#FF79C6' };
const ALUCARD = { background: '#FFFBEB', foreground: '#1F1F1F', comment: '#6C664B', selection: '#CFCFDE', red: '#CB3A2A', orange: '#A34D14', yellow: '#846E15', green: '#14710A', cyan: '#036A96', purple: '#644AC9', pink: '#A3144D' };

const GRUVBOX = {
  dark0: '#282828', dark0_hard: '#1d2021', dark0_soft: '#32302f', dark1: '#3c3836', dark2: '#504945', dark3: '#665c54', dark4: '#7c6f64',
  light0: '#fbf1c7', light0_hard: '#f9f5d7', light0_soft: '#f2e5bc', light1: '#ebdbb2', light2: '#d5c4a1', light3: '#bdae93', light4: '#a89984',
  gray: '#928374',
  bright_red: '#fb4934', bright_green: '#b8bb26', bright_yellow: '#fabd2f', bright_blue: '#83a598', bright_purple: '#d3869b', bright_aqua: '#8ec07c', bright_orange: '#fe8019',
  neutral_red: '#cc241d', neutral_green: '#98971a', neutral_yellow: '#d79921', neutral_blue: '#458588', neutral_purple: '#b16286', neutral_aqua: '#689d6a', neutral_orange: '#d65d0e',
  faded_red: '#9d0006', faded_green: '#79740e', faded_yellow: '#b57614', faded_blue: '#076678', faded_purple: '#8f3f71', faded_aqua: '#427b58', faded_orange: '#af3a03',
};

const SOLARIZED = { base03: '#002b36', base02: '#073642', base01: '#586e75', base00: '#657b83', base0: '#839496', base1: '#93a1a1', base2: '#eee8d5', base3: '#fdf6e3', yellow: '#b58900', orange: '#cb4b16', red: '#dc322f', magenta: '#d33682', violet: '#6c71c4', blue: '#268bd2', cyan: '#2aa198', green: '#859900' };

const TOKYO_STORM = { bg: '#24283b', bg_dark: '#1f2335', bg_highlight: '#292e42', fg: '#c0caf5', fg_dark: '#a9b1d6', comment: '#565f89', dark3: '#545c7e', terminal_black: '#414868', blue: '#7aa2f7', blue1: '#2ac3de', cyan: '#7dcfff', green: '#9ece6a', magenta: '#bb9af7', orange: '#ff9e64', purple: '#9d7cd8', red: '#f7768e', teal: '#1abc9c', yellow: '#e0af68' };
// The Night style differs from Storm only in its two background colours.
const TOKYO_NIGHT = { ...TOKYO_STORM, bg: '#1a1b26', bg_dark: '#16161e' };

const EVERFOREST_DARK = { bg_dim: '#232A2E', bg0: '#2D353B', bg1: '#343F44', bg2: '#3D484D', fg: '#D3C6AA', red: '#E67E80', orange: '#E69875', yellow: '#DBBC7F', green: '#A7C080', aqua: '#83C092', blue: '#7FBBB3', purple: '#D699B6', grey0: '#7A8478', grey1: '#859289', grey2: '#9DA9A0' };
const EVERFOREST_LIGHT = { bg_dim: '#EFEBD4', bg0: '#FDF6E3', bg1: '#F4F0D9', bg2: '#EFEBD4', fg: '#5C6A72', red: '#F85552', orange: '#F57D26', yellow: '#DFA000', green: '#8DA101', aqua: '#35A77C', blue: '#3A94C5', purple: '#DF69BA', grey0: '#A6B0A0', grey1: '#939F91', grey2: '#829181' };

const KANAGAWA_WAVE = { sumiInk0: '#16161D', sumiInk3: '#1F1F28', sumiInk4: '#2A2A37', sumiInk5: '#363646', fujiWhite: '#DCD7BA', oldWhite: '#C8C093', fujiGray: '#727169', crystalBlue: '#7E9CD8', oniViolet: '#957FB8', springBlue: '#7FB4CA', waveAqua2: '#7AA89F', springGreen: '#98BB6C', carpYellow: '#E6C384', boatYellow2: '#C0A36E', sakuraPink: '#D27E99', waveRed: '#E46876', peachRed: '#FF5D62', surimiOrange: '#FFA066', katanaGray: '#717C7C' };
const KANAGAWA_DRAGON = { dragonBlack3: '#181616', dragonBlack4: '#282727', dragonWhite: '#c5c9c5', dragonGreen: '#87a987', dragonOrange: '#b6927b', dragonRed: '#c4746e', dragonBlue2: '#8ba4b0', dragonViolet: '#8992a7', dragonYellow: '#c4b28a', dragonPink: '#a292a3', dragonAsh: '#737c73', dragonAqua: '#8ea4a2' };
const KANAGAWA_LOTUS = { lotusWhite3: '#f2ecbc', lotusInk1: '#545464', lotusInk2: '#43436c', lotusBlue4: '#4d699b', lotusGreen: '#6f894e', lotusPink: '#b35b79', lotusOrange: '#cc6d00', lotusRed: '#c84053', lotusAqua: '#597b75', lotusTeal1: '#4e8ca2', lotusViolet4: '#624c83' };

const ROSE_KEYS = ['base', 'surface', 'overlay', 'muted', 'subtle', 'text', 'love', 'gold', 'rose', 'pine', 'foam', 'iris'];
const ROSE = {
  main: table(ROSE_KEYS, ['#191724', '#1f1d2e', '#26233a', '#6e6a86', '#908caa', '#e0def4', '#eb6f92', '#f6c177', '#ebbcba', '#31748f', '#9ccfd8', '#c4a7e7']),
  moon: table(ROSE_KEYS, ['#232136', '#2a273f', '#393552', '#6e6a86', '#908caa', '#e0def4', '#eb6f92', '#f6c177', '#ea9a97', '#3e8fb0', '#9ccfd8', '#c4a7e7']),
  dawn: table(ROSE_KEYS, ['#faf4ed', '#fffaf3', '#f2e9e1', '#9893a5', '#797593', '#464261', '#b4637a', '#ea9d34', '#d7827e', '#286983', '#56949f', '#907aa9']),
};

const OPEN_COLOR = { gray0: '#f8f9fa', gray1: '#f1f3f5', gray2: '#e9ecef', gray3: '#dee2e6', gray4: '#ced4da', gray5: '#adb5bd', gray6: '#868e96', gray7: '#495057', gray8: '#343a40', gray9: '#212529', teal6: '#12b886', teal7: '#0ca678', teal8: '#099268', teal9: '#087f5b', grape6: '#be4bdb', grape7: '#ae3ec9', grape8: '#9c36b5', grape9: '#862e9c', indigo6: '#4c6ef5', indigo7: '#4263eb', indigo8: '#3b5bdb', indigo9: '#364fc7', lime6: '#82c91e', lime7: '#74b816', lime8: '#66a80f', lime9: '#5c940d', orange6: '#fd7e14', orange7: '#f76707', orange8: '#e8590c', orange9: '#d9480f' };

const role = (primary, secondary, accent, bg, text) => ({ primary, secondary, accent, bg, text });

/**
 * mode: which kind of page it suits. tags: plain-language moods used by the filter chips.
 * note: anything a user should know about how the palette was arranged here.
 */
const entry = (id, name, source, mode, tags, colors, roles, note = '') => ({ id, name, source: SOURCES[source], mode, tags, colors, roles, note });

export const LIBRARY = [
  entry('dracula', 'Dracula', 'dracula', 'dark', ['vivid'], DRACULA, role('purple', 'selection', 'pink', 'background', 'foreground')),
  entry('alucard', 'Alucard', 'dracula', 'light', ['vivid', 'warm'], ALUCARD, role('purple', 'foreground', 'pink', 'background', 'foreground'), "Dracula's light counterpart."),
  entry('catppuccin-latte', 'Catppuccin Latte', 'catppuccin', 'light', ['soft', 'warm'], CATPPUCCIN.latte, role('mauve', 'text', 'peach', 'base', 'text')),
  entry('catppuccin-frappe', 'Catppuccin Frappé', 'catppuccin', 'dark', ['soft', 'cool'], CATPPUCCIN.frappe, role('blue', 'surface0', 'peach', 'base', 'text')),
  entry('catppuccin-macchiato', 'Catppuccin Macchiato', 'catppuccin', 'dark', ['soft', 'cool'], CATPPUCCIN.macchiato, role('mauve', 'surface0', 'teal', 'base', 'text')),
  entry('catppuccin-mocha', 'Catppuccin Mocha', 'catppuccin', 'dark', ['soft', 'warm'], CATPPUCCIN.mocha, role('mauve', 'surface0', 'pink', 'base', 'text')),
  entry('solarized-dark', 'Solarized Dark', 'solarized', 'dark', ['retro', 'cool'], SOLARIZED, role('blue', 'base02', 'orange', 'base03', 'base1'), 'Body text uses base1: the usual base0 is below 4.5:1 on base03.'),
  entry('solarized-light', 'Solarized Light', 'solarized', 'light', ['retro', 'warm'], SOLARIZED, role('blue', 'base02', 'orange', 'base3', 'base01'), 'Body text uses base01: the usual base00 is below 4.5:1 on base3.'),
  entry('gruvbox-dark', 'Gruvbox Dark', 'gruvbox', 'dark', ['retro', 'earthy', 'warm'], GRUVBOX, role('bright_orange', 'dark1', 'bright_aqua', 'dark0', 'light1')),
  entry('gruvbox-light', 'Gruvbox Light', 'gruvbox', 'light', ['retro', 'earthy', 'warm'], GRUVBOX, role('faded_orange', 'dark0', 'faded_blue', 'light0', 'dark1')),
  entry('tokyo-night-storm', 'Tokyo Night Storm', 'tokyonight', 'dark', ['cool', 'vivid'], TOKYO_STORM, role('blue', 'terminal_black', 'orange', 'bg', 'fg')),
  entry('tokyo-night', 'Tokyo Night', 'tokyonight', 'dark', ['cool', 'vivid'], TOKYO_NIGHT, role('magenta', 'bg_dark', 'teal', 'bg', 'fg')),
  entry('nord', 'Nord', 'nord', 'dark', ['cool', 'soft'], NORD, role('nord8', 'nord1', 'nord13', 'nord0', 'nord6')),
  entry('nord-light', 'Nord Snow Storm', 'nord', 'light', ['cool', 'soft'], NORD, role('nord10', 'nord1', 'nord12', 'nord6', 'nord0'), "Nord's own light colours (Snow Storm) arranged as a light page."),
  entry('kanagawa-wave', 'Kanagawa Wave', 'kanagawa', 'dark', ['cool', 'soft'], KANAGAWA_WAVE, role('crystalBlue', 'sumiInk4', 'carpYellow', 'sumiInk3', 'fujiWhite')),
  entry('kanagawa-dragon', 'Kanagawa Dragon', 'kanagawa', 'dark', ['earthy', 'soft'], KANAGAWA_DRAGON, role('dragonBlue2', 'dragonBlack4', 'dragonOrange', 'dragonBlack3', 'dragonWhite')),
  entry('kanagawa-lotus', 'Kanagawa Lotus', 'kanagawa', 'light', ['earthy', 'warm'], KANAGAWA_LOTUS, role('lotusBlue4', 'lotusInk2', 'lotusOrange', 'lotusWhite3', 'lotusInk1')),
  entry('open-color-indigo', 'Open Color Indigo', 'opencolor', 'light', ['vivid'], OPEN_COLOR, role('indigo8', 'gray8', 'orange7', 'gray0', 'gray9'), 'A web-UI palette; this arrangement is the closest to a stock "app" look, so adjust it.'),
  entry('open-color-teal', 'Open Color Teal', 'opencolor', 'light', ['cool'], OPEN_COLOR, role('teal8', 'gray8', 'orange7', 'gray0', 'gray9')),
  entry('everforest-dark', 'Everforest Dark', 'everforest', 'dark', ['earthy', 'soft'], EVERFOREST_DARK, role('green', 'bg1', 'orange', 'bg0', 'fg'), 'Medium contrast variant.'),
  entry('everforest-light', 'Everforest Light', 'everforest', 'light', ['earthy', 'soft'], EVERFOREST_LIGHT, role('green', 'fg', 'orange', 'bg0', 'fg'), 'Medium contrast variant.'),
  entry('rose-pine', 'Rosé Pine', 'rosepine', 'dark', ['soft', 'warm'], ROSE.main, role('rose', 'overlay', 'foam', 'base', 'text'), 'Colours from the rose-pine/palette repository.'),
  entry('rose-pine-moon', 'Rosé Pine Moon', 'rosepine', 'dark', ['soft', 'warm'], ROSE.moon, role('rose', 'overlay', 'foam', 'base', 'text'), 'Colours from the rose-pine/palette repository.'),
  entry('rose-pine-dawn', 'Rosé Pine Dawn', 'rosepine', 'light', ['soft', 'warm'], ROSE.dawn, role('pine', 'text', 'rose', 'base', 'text'), 'Colours from the rose-pine/palette repository.'),
];

export const LIBRARY_TAGS = ['soft', 'warm', 'cool', 'earthy', 'vivid', 'retro'];

const norm = (hex) => toHex(parseColor(hex));

/** The five roles every scheme in the builder is made of, as hex. */
export function rolesOf(item) {
  const out = {};
  for (const [key, name] of Object.entries(item.roles)) out[key] = norm(item.colors[name]);
  return out;
}

/** An entry in the shape applyPalette() and the palette tests already use. */
export const toPalette = (item) => ({ name: item.name, ...rolesOf(item) });

/** Every colour the source published for this palette, de-duplicated, for the "colours in this scheme" row. */
export const sourceColors = (item) => [...new Set(Object.values(item.colors).map(norm))];

export function describe(item) {
  const s = item.source;
  return `${item.name} · from ${s.name} (${s.license}), ${s.stars.toLocaleString('en-US')} GitHub stars on ${STARS_AS_OF}`;
}

export function findPalette(name, fallback) {
  const item = LIBRARY.find((x) => x.name === name || x.id === name);
  return item ? toPalette(item) : fallback;
}

// ------------------------------------------------------------------ generator

export const HARMONIES = [
  { id: 'mono', label: 'One colour', hint: 'Everything stays in your colour family; the accent is a lighter or deeper shade of it.', offset: 0 },
  { id: 'analogous', label: 'Neighbours', hint: 'Accent sits next to your colour on the colour wheel (analogous). Calm, cohesive.', offset: 35 },
  { id: 'split', label: 'Soft contrast', hint: 'Accent is across the wheel but tilted to one side (split-complementary). Lively without clashing.', offset: 150 },
  { id: 'triad', label: 'Three-way', hint: 'Accent is a third of the way around the wheel (triadic). Playful.', offset: 120 },
  { id: 'complement', label: 'Opposites', hint: 'Accent is directly across the wheel (complementary). Strongest contrast.', offset: 180 },
];

export const MOODS = [
  { id: 'calm', label: 'Calm', neutral: 0.01, chroma: 0.75, hint: 'Softer accents, lightly tinted neutrals.' },
  { id: 'crisp', label: 'Crisp', neutral: 0.003, chroma: 1, hint: 'Near-neutral background, full-strength colour.' },
  { id: 'paper', label: 'Paper', neutral: 0.02, chroma: 0.85, tint: 85, hint: 'Warm, creamy surfaces like printed paper, whatever the brand hue.' },
  { id: 'bold', label: 'Bold', neutral: 0.006, chroma: 1.25, hint: 'Stronger accents.' },
];

const hueOf = (hex) => {
  const c = rgbToOklch(parseColor(hex));
  return { ...c, hue: c.C < 0.015 ? 255 : c.h };
};

/** Small deterministic PRNG so "shuffle" is repeatable: the same variant number always gives the same palette. */
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const wrap = (deg) => ((deg % 360) + 360) % 360;
const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/**
 * Builds a five-role palette from one brand colour.
 * @param {{seed:string, harmony?:string, mode?:'light'|'dark', mood?:string, variant?:number, accent?:string}} options
 *   variant 0 is the canonical result; higher numbers nudge hues and lightness a little, deterministically.
 *   accent overrides the computed accent (used when the accent came from a photo).
 */
export function generatePalette({ seed, harmony = 'analogous', mode = 'light', mood = 'calm', variant = 0, accent: accentSeed } = {}) {
  if (!parseColor(seed)) return null;
  const h = HARMONIES.find((x) => x.id === harmony) || HARMONIES[1];
  const m = MOODS.find((x) => x.id === mood) || MOODS[0];
  const rand = mulberry32(variant * 7919 + 17);
  const jitter = (range) => (variant ? (rand() * 2 - 1) * range : 0);
  const dark = mode === 'dark';
  const s = hueOf(seed);

  // The brand colour stays the user's own unless it is too light or too dark to work as a button on this background.
  const targetL = dark ? Math.max(s.L, 0.6) : Math.min(s.L, 0.66);
  const primary = targetL === s.L ? norm(seed) : oklchToHex(targetL, s.C, s.h);

  let accent;
  if (accentSeed && parseColor(accentSeed)) {
    accent = norm(accentSeed);
  } else if (h.id === 'mono') {
    accent = oklchToHex(clamp(s.L + (s.L > 0.6 ? -0.2 : 0.2) + jitter(0.04), 0.3, 0.85), Math.max(0.04, s.C * 0.85), s.hue);
  } else {
    const side = h.id === 'split' ? 1 : variant % 2 ? -1 : 1;
    const accentChroma = clamp(Math.max(s.C, 0.06) * 0.9 * m.chroma, 0.05, 0.19);
    accent = oklchToHex(clamp((dark ? 0.74 : 0.62) + jitter(0.05), 0.5, 0.82), accentChroma, wrap(s.hue + side * h.offset + jitter(12)));
  }

  const tint = wrap((m.tint ?? s.hue) + jitter(8));
  const bg = oklchToHex(dark ? 0.19 : 0.985, m.neutral * (dark ? 1.6 : 1), tint);
  const text = oklchToHex(dark ? 0.93 : 0.24, Math.min(0.03, m.neutral * 2.5), tint);
  const secondary = oklchToHex(dark ? 0.28 : 0.27, Math.min(0.05, Math.max(0.012, s.C * 0.35)), s.hue);

  return { name: `${h.label} · ${m.label}`, primary, secondary, accent, bg, text };
}

/** One candidate per harmony for the same seed, so the user can compare them side by side. */
export const suggestPalettes = ({ seed, mode, mood, variant = 0 }) => HARMONIES.map((x) => ({ harmony: x.id, label: x.label, hint: x.hint, palette: generatePalette({ seed, harmony: x.id, mode, mood, variant }) })).filter((x) => x.palette);

// ------------------------------------------------------------------ extractor

const toLab = ({ L, C, h }) => [L, C * Math.cos((h * Math.PI) / 180), C * Math.sin((h * Math.PI) / 180)];
const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/**
 * Dominant colours of an image by k-means in OKLab (so "close" means perceptually close).
 * @param {ArrayLike<number>} rgba flat RGBA bytes, e.g. ImageData.data from a downscaled canvas
 * @returns {{hex:string, L:number, C:number, h:number, share:number}[]} most common first
 */
export function extractSwatches(rgba, { k = 6, maxPixels = 4000, iterations = 12 } = {}) {
  const total = Math.floor(rgba.length / 4);
  const step = Math.max(1, Math.floor(total / maxPixels));
  const points = [];
  for (let i = 0; i < total; i += step) {
    if (rgba[i * 4 + 3] < 128) continue;
    points.push(toLab(rgbToOklch({ r: rgba[i * 4], g: rgba[i * 4 + 1], b: rgba[i * 4 + 2] })));
  }
  if (!points.length) return [];

  // k-means++ style start with no randomness: first the point nearest the mean, then repeatedly the point farthest from all chosen.
  const mean = points.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1], acc[2] + p[2]], [0, 0, 0]).map((v) => v / points.length);
  const centres = [[...points.reduce((best, p) => (dist2(p, mean) < dist2(best, mean) ? p : best))]];
  while (centres.length < Math.min(k, points.length)) {
    let far = points[0];
    let farD = -1;
    for (const p of points) {
      const d = Math.min(...centres.map((c) => dist2(p, c)));
      if (d > farD) {
        farD = d;
        far = p;
      }
    }
    if (farD < 1e-6) break;
    centres.push([...far]);
  }

  let counts = [];
  for (let it = 0; it < iterations; it++) {
    const sums = centres.map(() => [0, 0, 0]);
    counts = centres.map(() => 0);
    for (const p of points) {
      let best = 0;
      let bestD = Infinity;
      centres.forEach((c, i) => {
        const d = dist2(p, c);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      counts[best]++;
      sums[best][0] += p[0];
      sums[best][1] += p[1];
      sums[best][2] += p[2];
    }
    centres.forEach((c, i) => {
      if (counts[i]) {
        c[0] = sums[i][0] / counts[i];
        c[1] = sums[i][1] / counts[i];
        c[2] = sums[i][2] / counts[i];
      }
    });
  }

  return centres
    .map((c, i) => {
      const C = Math.hypot(c[1], c[2]);
      const hue = wrap((Math.atan2(c[2], c[1]) * 180) / Math.PI);
      return { hex: oklchToHex(c[0], C, hue), L: c[0], C, h: hue, share: counts[i] / points.length };
    })
    .filter((x) => x.share > 0)
    .sort((a, b) => b.share - a.share);
}

const hueGap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));

/**
 * Turns image swatches into a palette. Photos rarely make good page backgrounds, so only the brand
 * and accent colours come from the image; surfaces and text are tinted neutrals built from the brand hue.
 */
export function paletteFromSwatches(swatches, { mode = 'light', mood = 'calm' } = {}) {
  if (!swatches.length) return null;
  const colourful = swatches.filter((x) => x.C >= 0.05 && x.L > 0.2 && x.L < 0.9).sort((a, b) => b.share * b.C - a.share * a.C);
  const primary = colourful[0] || [...swatches].sort((a, b) => Math.abs(a.L - 0.5) - Math.abs(b.L - 0.5))[0];
  const accent = colourful.find((x) => x !== primary && hueGap(x.h, primary.h) >= 35);
  const result = generatePalette({ seed: primary.hex, harmony: 'split', mode, mood, accent: accent?.hex });
  return result && { ...result, name: 'From your image' };
}

/** Does the palette's text read on its background? Used to keep generated and imported palettes honest. */
export const readableText = (p) => contrastRatio(parseColor(p.text), parseColor(p.bg)) >= 4.5;
