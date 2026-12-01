import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { contrastRatio, parseColor } from '../core/color.js';
import { PALETTES, applyPalette, defaultTokens, exportDtcg, flattenTokens, fluidClamp, paletteColors, tokenCss, tokensToCss, typeScale, validateTokens } from '../core/tokens.js';

const ratio = (a, b) => contrastRatio(parseColor(a), parseColor(b));

/** Value of a fluidClamp() string at a viewport width, in px. */
function evalClamp(css, viewportPx) {
  const m = /^clamp\(([\d.]+)rem, (?:([\d.]+)rem \+ (-?[\d.]+)vw|(-?[\d.]+)vw - ([\d.]+)rem), ([\d.]+)rem\)$/.exec(css);
  assert.ok(m, `not a clamp() of rem + vw: ${css}`);
  const preferred = m[2] !== undefined ? parseFloat(m[2]) * 16 + (parseFloat(m[3]) / 100) * viewportPx : (parseFloat(m[4]) / 100) * viewportPx - parseFloat(m[5]) * 16;
  return Math.min(Math.max(preferred, parseFloat(m[1]) * 16), parseFloat(m[6]) * 16);
}

describe('palettes', () => {
  for (const palette of PALETTES) {
    test(`${palette.name}: text pairs reach WCAG AA (4.5:1)`, () => {
      const c = paletteColors(palette);
      const fails = [
        ['text', 'bg'],
        ['muted', 'bg'],
        ['muted', 'surface'],
        ['link', 'bg'],
        ['on-primary', 'primary'],
        ['on-secondary', 'secondary'],
        ['on-accent', 'accent'],
      ]
        .map(([fg, bg]) => ({ pair: `${fg} ${c[fg]} on ${bg} ${c[bg]}`, value: ratio(c[fg], c[bg]) }))
        .filter((x) => x.value < 4.5);
      assert.deepEqual(fails, []);
    });
  }

  // Cards, the footer and the hero use the surface colour, and links sit on them.
  test('links are readable on the surface colour too', () => {
    const fails = PALETTES.map((p) => ({ name: p.name, value: ratio(paletteColors(p).link, paletteColors(p).surface) })).filter((x) => x.value < 4.5);
    assert.deepEqual(fails, []);
  });

  test('applyPalette writes every colour token and keeps the tree valid', () => {
    for (const palette of PALETTES) {
      const tokens = applyPalette(defaultTokens(), palette);
      assert.deepEqual(validateTokens(tokens), [], palette.name);
      const flat = flattenTokens(tokens);
      for (const [name, hex] of Object.entries(paletteColors(palette))) assert.equal(flat.get(`color.${name}`).value.hex.toLowerCase(), hex.toLowerCase(), `${palette.name} ${name}`);
    }
  });
});

describe('fluid type and space', () => {
  test('fluidClamp is clamp(<rem>, <rem> + <vw>, <rem>) and hits both end points', () => {
    const css = fluidClamp(16, 18);
    assert.match(css, /^clamp\(1rem, [\d.]+rem \+ [\d.]+vw, 1\.125rem\)$/);
    assert.ok(Math.abs(evalClamp(css, 320) - 16) < 0.05);
    assert.ok(Math.abs(evalClamp(css, 1440) - 18) < 0.05);
    assert.equal(evalClamp(css, 100), 16, 'never shrinks below the minimum');
    assert.equal(evalClamp(css, 3000), 18, 'never grows beyond the maximum');
  });

  test('a negative intercept is written as "<vw> - <rem>", not "+ -"', () => {
    const css = fluidClamp(10, 100);
    assert.match(css, /^clamp\(0\.625rem, [\d.]+vw - [\d.]+rem, 6\.25rem\)$/);
    assert.ok(Math.abs(evalClamp(css, 320) - 10) < 0.1);
    assert.ok(Math.abs(evalClamp(css, 1440) - 100) < 0.1);
  });

  test('equal min and max collapse to a plain rem value (no pointless clamp)', () => {
    assert.equal(fluidClamp(16, 16), '1rem');
  });

  test('every fluid token in the default tokens reaches its min and max at the right viewport', () => {
    const tokens = defaultTokens();
    const fluid = [...flattenTokens(tokens).values()].filter((t) => t.ext?.fluid);
    assert.ok(fluid.length >= 13, 'type scale + spacing are fluid');
    for (const tok of fluid) {
      const { min, max, minVw, maxVw } = tok.ext.fluid;
      const css = tokenCss(tok);
      if (!css.startsWith('clamp(')) {
        assert.equal(min, max, tok.path);
        continue;
      }
      assert.ok(Math.abs(evalClamp(css, minVw) - min * 16) < 0.1, `${tok.path} at ${minVw}px: ${css}`);
      assert.ok(Math.abs(evalClamp(css, maxVw) - max * 16) < 0.1, `${tok.path} at ${maxVw}px: ${css}`);
    }
  });

  test('type scale grows monotonically at both ends of the viewport range', () => {
    const sizes = Object.values(typeScale()).map((t) => t.$extensions.cielonline.fluid);
    for (let i = 1; i < sizes.length; i++) {
      assert.ok(sizes[i].min > sizes[i - 1].min && sizes[i].max > sizes[i - 1].max);
    }
  });
});

// ---- a small DTCG (2025.10) structural validator, independent of validateTokens()
const isNum = (n) => typeof n === 'number' && Number.isFinite(n);
const isDim = (d) => d && isNum(d.value) && ['px', 'rem'].includes(d.unit);
const VALID = {
  color: (v) => v.colorSpace === 'srgb' && v.components.length === 3 && v.components.every((n) => isNum(n) && n >= 0 && n <= 1) && (v.alpha === undefined || (v.alpha >= 0 && v.alpha <= 1)) && /^#[0-9a-f]{6}$/i.test(v.hex),
  dimension: isDim,
  fontFamily: (v) => (typeof v === 'string' ? v.length > 0 : Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === 'string' && s)),
  number: isNum,
  fontWeight: (v) => isNum(v) && v >= 1 && v <= 1000,
  duration: (v) => isNum(v.value) && ['ms', 's'].includes(v.unit),
  cubicBezier: (v) => v.length === 4 && v.every(isNum) && v[0] >= 0 && v[0] <= 1 && v[2] >= 0 && v[2] <= 1,
  shadow: (v) => (Array.isArray(v) ? v : [v]).every((s) => VALID.color(s.color) && ['offsetX', 'offsetY', 'blur', 'spread'].every((k) => isDim(s[k]))),
};

function dtcgProblems(tree) {
  const problems = [];
  const index = flattenTokens(tree);
  for (const tok of index.values()) {
    const alias = typeof tok.value === 'string' && /^\{([^{}]+)\}$/.exec(tok.value);
    if (alias) {
      const target = index.get(alias[1]);
      if (!target) problems.push(`${tok.path}: alias to missing ${alias[1]}`);
      else if (target.type !== tok.type) problems.push(`${tok.path}: alias type ${tok.type} != ${target.type}`);
      continue;
    }
    const check = VALID[tok.type];
    if (!check) problems.push(`${tok.path}: unknown $type ${tok.type}`);
    else if (!check(tok.value)) problems.push(`${tok.path}: invalid ${tok.type} value ${JSON.stringify(tok.value)}`);
  }
  const names = (node, path) => {
    for (const [key, child] of Object.entries(node)) {
      if (key.startsWith('$')) continue;
      if (/[{}.]/.test(key)) problems.push(`${path}.${key}: illegal character in name`);
      if (child && typeof child === 'object') names(child, `${path}.${key}`);
    }
  };
  names(tree, '');
  return problems;
}

describe('DTCG export', () => {
  test('the exported JSON is valid DTCG and round-trips losslessly', () => {
    const tokens = defaultTokens();
    const exported = exportDtcg(tokens);
    assert.deepEqual(JSON.parse(exported), tokens);
    assert.deepEqual(dtcgProblems(JSON.parse(exported)), []);
    assert.deepEqual(validateTokens(JSON.parse(exported)), []);
  });

  test('every palette still exports valid DTCG', () => {
    for (const palette of PALETTES) assert.deepEqual(dtcgProblems(applyPalette(defaultTokens(), palette)), [], palette.name);
  });

  test('negative control: validators do flag a dangling alias and a missing $type', () => {
    const broken = defaultTokens();
    broken.color.link = { $type: 'color', $value: '{color.nope}' };
    broken.space.oops = { $value: { value: 1, unit: 'rem' } };
    delete broken.space.$type;
    assert.ok(validateTokens(broken).some((m) => /alias \{color\.nope\} does not exist/.test(m)));
    assert.ok(validateTokens(broken).some((m) => /space\.oops: missing \$type/.test(m)));
    assert.ok(dtcgProblems(broken).some((m) => /color\.link: alias to missing color\.nope/.test(m)));
  });

  test('aliases stay live in CSS as var() references', () => {
    const css = tokensToCss(defaultTokens());
    assert.match(css, /--font-family-body: var\(--font-family-sans\);/);
    assert.match(css, /--space-section-md: clamp\(/);
    assert.match(css, /--color-bg: #ffffff;/);
  });
});
