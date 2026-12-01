import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { blend, contrastRatio, parseColor, readableOn, relativeLuminance } from '../core/color.js';
import { createNode } from '../core/schema.js';
import { lintProject, makeProject, textOn } from './helpers.js';

const close = (actual, expected, eps = 1e-9) => assert.ok(Math.abs(actual - expected) < eps, `${actual} !~ ${expected}`);
const ratio = (fg, bg) => contrastRatio(parseColor(fg), parseColor(bg));
const contrastIssues = (project) => lintProject(project).filter((i) => i.id === 'contrast');
const check = (fg, bg, style = {}) => contrastIssues(makeProject([textOn(bg, { color: fg, ...style })]));

describe('contrast maths', () => {
  test('black on white is 21:1 and the ratio is symmetric', () => {
    close(ratio('#000', '#fff'), 21);
    close(ratio('#fff', '#000'), 21);
    close(ratio('#fff', '#fff'), 1);
  });

  test('matches the WCAG reference value for #777 on white (4.478:1)', () => {
    close(ratio('#777777', '#ffffff'), 4.478089453577214, 1e-6);
    close(relativeLuminance(parseColor('#777')), 0.184474994, 1e-6);
  });

  test('alpha is composited over the backdrop before measuring', () => {
    const half = blend(parseColor('rgb(0 0 0 / 0.5)'), parseColor('#ffffff'));
    assert.deepEqual([half.r, half.g, half.b, half.a], [127.5, 127.5, 127.5, 1]);
    close(contrastRatio(half, parseColor('#fff')), 3.9766530249, 1e-6);
  });

  test('readableOn picks whichever of black/white contrasts more', () => {
    assert.equal(readableOn('#ffffff'), '#000000');
    assert.equal(readableOn('#000000'), '#ffffff');
    assert.equal(readableOn('#4f46e5'), '#ffffff');
    assert.equal(readableOn('#fb923c'), '#000000');
  });
});

describe('lint contrast rule', () => {
  test('ratios are not rounded: #777 (4.478) fails, #767676 (4.542) passes', () => {
    const [failure] = check('#777777', '#ffffff');
    assert.ok(failure, '#777 on white must be reported');
    assert.equal(failure.level, 'error');
    assert.match(failure.message, /4\.48:1.*needs 4\.5:1/);
    assert.deepEqual(check('#767676', '#ffffff'), []);
  });

  test('4.4997:1 fails even though it displays as 4.50; 4.5002:1 passes', () => {
    close(ratio('#0481a2', '#ffffff'), 4.49968617, 1e-6);
    close(ratio('#0172f0', '#ffffff'), 4.50018944, 1e-6);
    assert.equal(check('#0481a2', '#ffffff').length, 1, 'just under 4.5 must fail');
    assert.equal(check('#0172f0', '#ffffff').length, 0, 'just over 4.5 must pass');
  });

  test('large text only needs 3:1: >=24px, or >=18.66px when bold', () => {
    // #777 is 4.48:1, so only the 3:1 threshold lets it through.
    assert.equal(check('#777777', '#ffffff', { fontSize: '16px' }).length, 1, 'normal text fails');
    assert.equal(check('#777777', '#ffffff', { fontSize: '24px' }).length, 0, '24px is large');
    // #949494 is 3.03:1, #959595 is 2.995:1: the 3:1 boundary itself.
    assert.equal(check('#949494', '#ffffff', { fontSize: '24px' }).length, 0);
    assert.equal(check('#959595', '#ffffff', { fontSize: '24px' }).length, 1, 'even large text fails below 3:1');
    assert.equal(check('#949494', '#ffffff', { fontSize: '23.9px' }).length, 1, 'just under 24px is not large');
    assert.equal(check('#949494', '#ffffff', { fontSize: '18.66px', fontWeight: '700' }).length, 0, 'bold at 18.66px is large');
    assert.equal(check('#949494', '#ffffff', { fontSize: '18.66px', fontWeight: '600' }).length, 1, 'semibold is not bold');
    assert.equal(check('#949494', '#ffffff', { fontSize: '18px', fontWeight: '700' }).length, 1, 'bold under 18.66px is not large');
  });

  test('translucent text is blended with its background first', () => {
    // Treating rgb(0 0 0 / .5) as plain black would give 21:1 and pass.
    const [failure] = check('rgb(0 0 0 / 0.5)', '#ffffff');
    assert.ok(failure);
    assert.match(failure.message, /3\.98:1/);
    assert.equal(check('rgb(0 0 0 / 0.8)', '#ffffff').length, 0, '80% black is still #333 on white');
  });

  test('a translucent panel is blended with what is behind it (effective background)', () => {
    // White on rgb(0 0 0 / .5) over the white page is white on mid grey (3.98:1), not white on black (21:1).
    const [failure] = check('#ffffff', 'rgb(0 0 0 / 0.5)');
    assert.ok(failure);
    assert.match(failure.message, /3\.98:1/);
    assert.equal(check('#ffffff', 'rgb(0 0 0 / 0.8)').length, 0);
  });

  test('the nearest opaque ancestor background is used, not just the page background', () => {
    // #999 is 2.85:1 on the white page but 6.6:1 on #111.
    const copy = () => createNode('text', { name: 'Copy', props: { html: 'x' }, style: { base: { fontSize: '16px', color: '#999999' } } });
    const dark = createNode('section', { name: 'Dark', style: { base: { bgColor: '#111111' } }, children: [createNode('container', { name: 'Wrap', children: [copy()] })] });
    assert.equal(contrastIssues(makeProject([dark])).length, 0, 'inherits #111 through the opaque-less wrapper');
    const lightCard = createNode('container', { name: 'Card', style: { base: { bgColor: '#ffffff' } }, children: [copy()] });
    const nested = createNode('section', { name: 'Dark', style: { base: { bgColor: '#111111' } }, children: [lightCard] });
    assert.equal(contrastIssues(makeProject([nested])).length, 1, 'a white card inside the dark section is the nearer background');
  });

  test('unknown backgrounds (images, gradients) are never guessed: reported as info, not as pass/fail', () => {
    const over = textOn('#ffffff', { color: '#ffffff' });
    over.style.base.gradient = { type: 'linear', angle: 90, stops: [{ color: '#000000', pos: 0 }, { color: '#ffffff', pos: 100 }] };
    const issues = lintProject(makeProject([over]));
    assert.equal(issues.filter((i) => i.id === 'contrast').length, 0);
    assert.equal(issues.filter((i) => i.id === 'contrast-unknown').length, 1);
  });

  test('hover colours are checked too', () => {
    // #555 on black is 2.8:1 (the resting #fff on black is fine).
    const button = createNode('button', { name: 'Go', props: { html: 'Go', href: '/x' }, style: { base: { bgColor: '#000000', color: '#ffffff' } }, states: { hover: { color: '#555555' } } });
    const [failure] = contrastIssues(makeProject([createNode('section', { name: 'S', children: [button] })]));
    assert.ok(failure);
    assert.match(failure.message, /on hover/);
  });
});
