import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, oklchInGamut, oklchToHex, parseColor, rgbToOklch } from '../core/color.js';
import { HARMONIES, LIBRARY, MOODS, extractSwatches, findPalette, generatePalette, paletteFromSwatches, readableText, rolesOf, sourceColors, suggestPalettes, toPalette } from '../core/palettes.js';
import { applyPalette, defaultTokens, paletteColors, validateTokens } from '../core/tokens.js';

const ratio = (a, b) => contrastRatio(parseColor(a), parseColor(b));
const PAIRS = [['text', 'bg'], ['muted', 'bg'], ['muted', 'surface'], ['link', 'bg'], ['link', 'surface'], ['on-primary', 'primary'], ['on-secondary', 'secondary'], ['on-accent', 'accent']];
const failures = (palette) => {
  const c = paletteColors(palette);
  return PAIRS.map(([fg, bg]) => ({ pair: `${fg} ${c[fg]} on ${bg} ${c[bg]}`, value: ratio(c[fg], c[bg]) })).filter((x) => x.value < 4.5);
};

describe('palette library', () => {
  test('ids and names are unique and every source records where the colours came from', () => {
    assert.equal(new Set(LIBRARY.map((p) => p.id)).size, LIBRARY.length);
    assert.equal(new Set(LIBRARY.map((p) => p.name)).size, LIBRARY.length);
    for (const p of LIBRARY) {
      assert.match(p.source.url, /^https:\/\/github\.com\/[^/]+\/[^/]+$/, p.id);
      assert.ok(p.source.license, p.id);
      assert.ok(Number.isInteger(p.source.stars) && p.source.stars > 0, p.id);
      assert.ok(['light', 'dark'].includes(p.mode), p.id);
    }
  });

  test('every role is a named colour that the source palette defines, so no colour can be invented', () => {
    for (const p of LIBRARY) {
      assert.deepEqual(Object.keys(p.roles).sort(), ['accent', 'bg', 'primary', 'secondary', 'text'], p.id);
      for (const [roleName, colourName] of Object.entries(p.roles)) assert.ok(p.colors[colourName], `${p.id} ${roleName} -> ${colourName}`);
      for (const hex of Object.values(p.colors)) assert.ok(parseColor(hex), `${p.id} ${hex}`);
    }
  });

  test('colours match the published values (spot checks against each source)', () => {
    const roles = (id) => rolesOf(LIBRARY.find((p) => p.id === id));
    assert.equal(roles('dracula').bg, '#282a36');
    assert.equal(roles('dracula').primary, '#bd93f9');
    assert.equal(roles('catppuccin-mocha').bg, '#1e1e2e');
    assert.equal(roles('catppuccin-latte').primary, '#8839ef');
    assert.equal(roles('nord').bg, '#2e3440');
    assert.equal(roles('gruvbox-light').bg, '#fbf1c7');
    assert.equal(roles('solarized-dark').bg, '#002b36');
    assert.equal(roles('tokyo-night').bg, '#1a1b26');
    assert.equal(roles('tokyo-night-storm').bg, '#24283b');
    assert.equal(roles('everforest-dark').bg, '#2d353b');
    assert.equal(roles('kanagawa-lotus').bg, '#f2ecbc');
    assert.equal(roles('rose-pine-dawn').text, '#464261');
  });

  test('light entries have a light background and dark entries a dark one', () => {
    for (const p of LIBRARY) {
      const L = rgbToOklch(parseColor(rolesOf(p).bg)).L;
      assert.ok(p.mode === 'light' ? L > 0.8 : L < 0.4, `${p.id} L=${L.toFixed(2)}`);
    }
  });

  for (const item of LIBRARY) {
    test(`${item.name}: every text pair reaches WCAG AA (4.5:1) once applied`, () => {
      assert.deepEqual(failures(toPalette(item)), []);
    });
  }

  test('every library palette produces a valid design-token tree', () => {
    for (const item of LIBRARY) assert.deepEqual(validateTokens(applyPalette(defaultTokens(), toPalette(item))), [], item.id);
  });

  test('sourceColors lists each published colour once, as hex', () => {
    const list = sourceColors(LIBRARY.find((p) => p.id === 'nord'));
    assert.equal(list.length, 16);
    assert.ok(list.every((c) => /^#[0-9a-f]{6}$/.test(c)));
  });

  test('findPalette resolves by name or id and falls back when unknown', () => {
    assert.equal(findPalette('Nord').bg, '#2e3440');
    assert.equal(findPalette('catppuccin-mocha').name, 'Catppuccin Mocha');
    assert.equal(findPalette('nope', 'fallback'), 'fallback');
  });
});

describe('gamut-aware OKLCH to hex', () => {
  test('an in-gamut colour survives the round trip', () => {
    const c = parseColor('#4f46e5');
    const { L, C, h } = rgbToOklch(c);
    assert.equal(oklchToHex(L, C, h), '#4f46e5');
  });

  test('an out-of-gamut colour loses chroma but keeps its hue and lightness', () => {
    assert.equal(oklchInGamut(0.7, 0.4, 145), false);
    const hex = oklchToHex(0.7, 0.4, 145);
    const back = rgbToOklch(parseColor(hex));
    assert.ok(Math.abs(back.L - 0.7) < 0.01, `L ${back.L}`);
    assert.ok(Math.abs(back.h - 145) < 2, `h ${back.h}`);
    assert.ok(back.C < 0.4);
  });
});

describe('palette generator', () => {
  const seeds = ['#4f46e5', '#e11d48', '#15803d', '#0ea5e9', '#d97706', '#7c3aed', '#14b8a6', '#b45309', '#1e3a8a', '#fde047', '#f472b6', '#334155', '#808080', '#000000', '#ffffff'];

  test('is deterministic: the same inputs always give the same palette', () => {
    const a = generatePalette({ seed: '#c2410c', harmony: 'split', mood: 'paper', mode: 'light', variant: 3 });
    const b = generatePalette({ seed: '#c2410c', harmony: 'split', mood: 'paper', mode: 'light', variant: 3 });
    assert.deepEqual(a, b);
  });

  test('every seed, harmony, mood, mode and variant gives readable text and a valid, applicable palette', () => {
    const bad = [];
    for (const seed of seeds) {
      for (const mode of ['light', 'dark']) {
        for (const mood of MOODS) {
          for (const harmony of HARMONIES) {
            for (const variant of [0, 1, 2]) {
              const p = generatePalette({ seed, mode, mood: mood.id, harmony: harmony.id, variant });
              const key = `${seed} ${mode} ${mood.id} ${harmony.id} #${variant}`;
              for (const role of ['primary', 'secondary', 'accent', 'bg', 'text']) if (!/^#[0-9a-f]{6}$/.test(p[role])) bad.push(`${key} ${role}=${p[role]}`);
              if (!readableText(p)) bad.push(`${key} text/bg`);
              const fails = failures(p);
              if (fails.length) bad.push(`${key} ${fails[0].pair}`);
            }
          }
        }
      }
    }
    assert.deepEqual(bad, []);
  });

  test('body text is far above the 4.5:1 minimum (aims for AAA)', () => {
    for (const mode of ['light', 'dark']) assert.ok(ratio(generatePalette({ seed: '#e11d48', mode }).text, generatePalette({ seed: '#e11d48', mode }).bg) >= 7, mode);
  });

  test('keeps the brand colour exactly when it already suits the background', () => {
    assert.equal(generatePalette({ seed: '#4f46e5', mode: 'light' }).primary, '#4f46e5');
    assert.equal(generatePalette({ seed: '#818cf8', mode: 'dark' }).primary, '#818cf8');
  });

  test('lifts a too-dark brand colour on a dark page and darkens a too-light one on a light page', () => {
    const dark = generatePalette({ seed: '#1e3a8a', mode: 'dark' });
    assert.ok(rgbToOklch(parseColor(dark.primary)).L >= 0.595);
    const light = generatePalette({ seed: '#fde047', mode: 'light' });
    assert.ok(rgbToOklch(parseColor(light.primary)).L <= 0.665);
  });

  test('surfaces are tinted neutrals: low chroma, leaning toward the brand hue', () => {
    const p = generatePalette({ seed: '#0ea5e9', mood: 'calm', mode: 'light' });
    const bg = rgbToOklch(parseColor(p.bg));
    const seedHue = rgbToOklch(parseColor('#0ea5e9')).h;
    assert.ok(bg.C > 0.002 && bg.C < 0.03, `chroma ${bg.C}`);
    assert.ok(Math.abs(bg.h - seedHue) < 25, `hue ${bg.h} vs ${seedHue}`);
  });

  test('harmonies put the accent where they say: opposite for complement, same family for mono', () => {
    const seed = '#2563eb';
    const hueOfHex = (hex) => rgbToOklch(parseColor(hex)).h;
    const gap = (a, b) => Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
    const complement = generatePalette({ seed, harmony: 'complement' });
    assert.ok(gap(hueOfHex(complement.accent), hueOfHex(seed) + 180) < 15, `complement gap ${gap(hueOfHex(complement.accent), hueOfHex(seed) + 180)}`);
    const mono = generatePalette({ seed, harmony: 'mono' });
    assert.ok(gap(hueOfHex(mono.accent), hueOfHex(seed)) < 15);
  });

  test('variants differ from the canonical palette but stay reproducible', () => {
    const base = generatePalette({ seed: '#2563eb', harmony: 'analogous' });
    const v1 = generatePalette({ seed: '#2563eb', harmony: 'analogous', variant: 1 });
    assert.notDeepEqual(base, v1);
    assert.equal(v1.primary, base.primary, 'the brand colour never wanders');
  });

  test('rejects a seed that is not a colour', () => {
    assert.equal(generatePalette({ seed: 'banana' }), null);
  });

  test('suggestPalettes offers one candidate per harmony', () => {
    const list = suggestPalettes({ seed: '#7c3aed', mode: 'light', mood: 'calm' });
    assert.deepEqual(list.map((x) => x.harmony), HARMONIES.map((x) => x.id));
    assert.equal(new Set(list.map((x) => x.palette.accent)).size, list.length, 'each harmony gives a different accent');
  });
});

describe('palette from an image', () => {
  const solid = (n, [r, g, b, a = 255]) => Array.from({ length: n }, () => [r, g, b, a]).flat();

  test('finds the dominant colours in order of how much of the image they cover', () => {
    const pixels = [...solid(700, [37, 99, 235]), ...solid(200, [234, 88, 12]), ...solid(100, [250, 250, 250])];
    const swatches = extractSwatches(pixels, { k: 3 });
    assert.equal(swatches.length, 3);
    assert.ok(Math.abs(swatches[0].share - 0.7) < 0.02);
    assert.ok(Math.abs(swatches[0].h - rgbToOklch({ r: 37, g: 99, b: 235 }).h) < 3);
    assert.ok(swatches[0].share > swatches[1].share && swatches[1].share > swatches[2].share);
  });

  test('ignores transparent pixels', () => {
    const swatches = extractSwatches([...solid(100, [255, 0, 0, 0]), ...solid(100, [0, 128, 0, 255])], { k: 2 });
    assert.equal(swatches.length, 1);
    assert.ok(swatches[0].hex.startsWith('#00'));
  });

  test('builds a palette: brand and accent from the image, neutrals tinted and readable', () => {
    const pixels = [...solid(700, [37, 99, 235]), ...solid(200, [234, 88, 12]), ...solid(100, [250, 250, 250])];
    const p = paletteFromSwatches(extractSwatches(pixels, { k: 3 }), { mode: 'light' });
    const blue = rgbToOklch({ r: 37, g: 99, b: 235 }).h;
    const orange = rgbToOklch({ r: 234, g: 88, b: 12 }).h;
    assert.ok(Math.abs(rgbToOklch(parseColor(p.primary)).h - blue) < 6);
    assert.ok(Math.abs(rgbToOklch(parseColor(p.accent)).h - orange) < 6);
    assert.deepEqual(failures(p), []);
  });

  test('a grey image still yields a valid palette, and an empty image yields nothing', () => {
    const p = paletteFromSwatches(extractSwatches(solid(50, [120, 120, 120]), { k: 3 }));
    assert.deepEqual(failures(p), []);
    assert.deepEqual(extractSwatches([]), []);
    assert.equal(paletteFromSwatches([]), null);
  });
});
