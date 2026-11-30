// Reference capture: loads a live site in real Chrome and records
//   - full-page screenshots at desktop and mobile widths
//   - every CSS property the page sets that differs from the browser default (the "what does a real site need" list)
//   - behaviours the builder must be able to express (sticky, blur, video, transforms, animation, scroll-snap, ...)
//   - a text/box map used later to score a replica
// Usage: node Builder/fidelity/capture.mjs <url> <name> [outDir]

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const [url, name, out = join(process.cwd(), '.fidelity')] = process.argv.slice(2);
if (!url || !name) {
  console.error('usage: node Builder/fidelity/capture.mjs <url> <name> [outDir]');
  process.exit(1);
}
const dir = join(out, name);
mkdirSync(dir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome' });
const summary = { url, name, widths: {} };

for (const [label, width, height] of [['desktop', 1440, 900], ['mobile', 390, 844]]) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'en-US', reducedMotion: 'reduce' });
  // NOFONTS=1 blocks web fonts so the reference renders in the same fallback font a replica gets (licensed fonts are never copied).
  if (process.env.NOFONTS) await context.route('**/*', (route) => (route.request().resourceType() === 'font' ? route.abort() : route.continue()));
  const page = await context.newPage();
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 }).catch((e) => console.error('goto:', e.message));
  await page.waitForLoadState('load', { timeout: 30000 }).catch(() => {});
  // scroll through once so lazy content and scroll-triggered styles settle
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < total; y += 600) {
    await page.evaluate((v) => window.scrollTo(0, v), y);
    await page.waitForTimeout(120);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(800);

  await page.screenshot({ path: join(dir, `${label}.png`), fullPage: true });

  const data = await page.evaluate(() => {
    const frame = document.createElement('iframe');
    frame.style.cssText = 'position:absolute;left:-9999px;width:800px;height:600px';
    document.body.append(frame);
    const fdoc = frame.contentDocument;
    const defaults = new Map();
    const defaultsFor = (el) => {
      const key = el.namespaceURI + el.tagName;
      if (!defaults.has(key)) {
        const probe = fdoc.createElementNS(el.namespaceURI, el.localName);
        fdoc.body.append(probe);
        const cs = fdoc.defaultView.getComputedStyle(probe);
        const m = {};
        for (const p of cs) m[p] = cs.getPropertyValue(p);
        defaults.set(key, m);
        probe.remove();
      }
      return defaults.get(key);
    };

    const props = {}; // property -> { n, values: Map }
    const feature = { sticky: 0, fixed: 0, backdrop: 0, transform: 0, transition: 0, animation: 0, video: 0, canvas: 0, svg: 0, picture: 0, iframe: 0, scrollSnap: 0, overflowScroll: 0, gradient: 0, bgImage: 0, mask: 0, filter: 0, mixBlend: 0, clipPath: 0, grid: 0, flex: 0, columns: 0, aspect: 0, objectFit: 0, customProps: 0, pseudo: 0 };
    const fonts = new Map();
    let counted = 0;
    const all = [...document.querySelectorAll('body, body *')].filter((e) => !frame.contains(e) && e !== frame);
    for (const el of all) {
      const cs = getComputedStyle(el);
      const def = defaultsFor(el);
      if (cs.display === 'none') continue;
      counted++;
      for (const p of cs) {
        if (p.startsWith('-webkit-') && !p.startsWith('-webkit-line-clamp') && !p.startsWith('-webkit-text-stroke')) continue;
        const v = cs.getPropertyValue(p);
        if (v === def[p]) continue;
        const e = (props[p] ||= { n: 0, values: new Map() });
        e.n++;
        e.values.set(v, (e.values.get(v) || 0) + 1);
      }
      if (cs.position === 'sticky') feature.sticky++;
      if (cs.position === 'fixed') feature.fixed++;
      if (cs.backdropFilter && cs.backdropFilter !== 'none') feature.backdrop++;
      if (cs.transform !== 'none') feature.transform++;
      if (parseFloat(cs.transitionDuration) > 0) feature.transition++;
      if (cs.animationName !== 'none') feature.animation++;
      if (cs.scrollSnapType !== 'none') feature.scrollSnap++;
      if (/(auto|scroll)/.test(cs.overflowX) && el.scrollWidth > el.clientWidth + 2) feature.overflowScroll++;
      if (/gradient/.test(cs.backgroundImage)) feature.gradient++;
      if (cs.backgroundImage !== 'none') feature.bgImage++;
      if (cs.maskImage && cs.maskImage !== 'none') feature.mask++;
      if (cs.filter !== 'none') feature.filter++;
      if (cs.mixBlendMode !== 'normal') feature.mixBlend++;
      if (cs.clipPath !== 'none') feature.clipPath++;
      if (cs.display.includes('grid')) feature.grid++;
      if (cs.display.includes('flex')) feature.flex++;
      if (cs.columnCount !== 'auto') feature.columns++;
      if (cs.aspectRatio !== 'auto') feature.aspect++;
      if (cs.objectFit !== 'fill') feature.objectFit++;
      const tag = el.tagName.toLowerCase();
      if (tag === 'video') feature.video++;
      if (tag === 'canvas') feature.canvas++;
      if (tag === 'svg') feature.svg++;
      if (tag === 'picture') feature.picture++;
      if (tag === 'iframe') feature.iframe++;
      const fam = cs.fontFamily.split(',')[0].trim().replace(/^["']|["']$/g, '');
      fonts.set(fam, (fonts.get(fam) || 0) + 1);
    }

    let mediaRules = 0, containerRules = 0, keyframes = 0, supports = 0, layers = 0, scrollTimeline = 0, hoverRules = 0, focusRules = 0, pseudoElRules = 0;
    const breakpoints = new Set();
    const walk = (rules) => {
      for (const r of rules) {
        const t = r.constructor.name;
        if (t === 'CSSMediaRule') {
          mediaRules++;
          for (const m of r.media.mediaText.matchAll(/(min|max)-width:\s*([\d.]+)(px|em)/g)) breakpoints.add(`${m[1]} ${Math.round(parseFloat(m[2]) * (m[3] === 'em' ? 16 : 1))}px`);
        } else if (t === 'CSSContainerRule') containerRules++;
        else if (t === 'CSSKeyframesRule') keyframes++;
        else if (t === 'CSSSupportsRule') supports++;
        else if (t === 'CSSLayerBlockRule') layers++;
        else if (t === 'CSSStyleRule') {
          if (/:hover/.test(r.selectorText)) hoverRules++;
          if (/:focus/.test(r.selectorText)) focusRules++;
          if (/::(before|after)/.test(r.selectorText)) pseudoElRules++;
          if (/animation-timeline|scroll-timeline/.test(r.cssText)) scrollTimeline++;
        }
        if (r.cssRules) walk(r.cssRules);
      }
    };
    let sheets = 0, unreadable = 0;
    for (const s of document.styleSheets) {
      try { walk(s.cssRules); sheets++; } catch { unreadable++; }
    }

    const behaviours = {
      expandable: document.querySelectorAll('[aria-expanded]').length,
      menus: document.querySelectorAll('[role=menu],[role=menubar],[role=tablist],[role=dialog]').length,
      forms: document.forms.length,
      details: document.querySelectorAll('details').length,
      videos: [...document.querySelectorAll('video')].map((v) => ({ autoplay: v.autoplay, loop: v.loop, muted: v.muted, w: v.clientWidth, h: v.clientHeight })).slice(0, 6),
      scripts: document.scripts.length,
      landmarks: ['header', 'nav', 'main', 'footer', 'section', 'aside'].map((t) => `${t}:${document.querySelectorAll(t).length}`).join(' '),
    };

    const textBoxes = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n; (n = walker.nextNode()); ) {
      const text = n.nodeValue.replace(/\s+/g, ' ').trim();
      const el = n.parentElement;
      if (!text || !el || frame.contains(el) || /^(SCRIPT|STYLE|NOSCRIPT)$/.test(el.tagName)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      textBoxes.push({ text: text.slice(0, 80), x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height), size: cs.fontSize, weight: cs.fontWeight, color: cs.color, lh: cs.lineHeight, ls: cs.letterSpacing, family: cs.fontFamily.split(',')[0].trim(), tag: el.tagName.toLowerCase() });
    }
    // devtools-style snapshot: every visible element with the values a designer would read off the inspector
    const KEYS = ['display', 'position', 'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'gap', 'grid-template-columns', 'padding', 'margin', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'color', 'background-color', 'background-image', 'border', 'border-radius', 'opacity', 'z-index', 'overflow', 'width', 'height', 'max-width', 'min-height', 'backdrop-filter', 'box-shadow', 'transform', 'text-transform', 'text-decoration-line', 'white-space', 'object-fit', 'top', 'left', 'right', 'bottom'];
    const elements = [];
    const media = [];
    for (const el of document.querySelectorAll('body, body *')) {
      if (frame.contains(el) || el === frame) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none') continue;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      const tag = el.tagName.toLowerCase();
      const box = { x: Math.round(r.left + scrollX), y: Math.round(r.top + scrollY), w: Math.round(r.width), h: Math.round(r.height) };
      if (/^(img|video|picture|canvas|svg)$/.test(tag) || (cs.backgroundImage !== 'none' && /url\(/.test(cs.backgroundImage))) media.push({ tag, ...box });
      const own = [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.nodeValue.replace(/\s+/g, ' ').trim()).join(' ').trim();
      const row = { tag, cls: String(el.getAttribute('class') || '').split(/\s+/).slice(0, 3).join(' '), text: own.slice(0, 60), ...box, depth: (() => { let d = 0; for (let p = el; p.parentElement; p = p.parentElement) d++; return d; })() };
      for (const k of KEYS) {
        const v = cs.getPropertyValue(k) || cs[k.replace(/-([a-z])/g, (_, c) => c.toUpperCase())];
        if (v && v !== 'none' && v !== 'normal' && v !== 'auto' && v !== '0px' && v !== 'visible' && v !== 'static' && v !== 'rgba(0, 0, 0, 0)' && v !== '0') row[k] = v.length > 70 ? v.slice(0, 70) + '…' : v;
      }
      elements.push(row);
    }
    frame.remove();

    const top = (m, n) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
    return {
      elementsSnapshot: elements,
      media,
      pageHeight: document.documentElement.scrollHeight,
      elements: counted,
      props: Object.fromEntries(Object.entries(props).map(([k, v]) => [k, { n: v.n, distinct: v.values.size, top: top(v.values, 4) }])),
      feature,
      fonts: top(fonts, 8),
      css: { sheets, unreadable, mediaRules, containerRules, keyframes, supports, layers, scrollTimeline, hoverRules, focusRules, pseudoElRules, breakpoints: [...breakpoints].sort() },
      behaviours,
      textBoxes,
    };
  });

  summary.widths[label] = { width, pageHeight: data.pageHeight, elements: data.elements, feature: data.feature, css: data.css, behaviours: data.behaviours, fonts: data.fonts, textBoxCount: data.textBoxes.length };
  writeFileSync(join(dir, `${label}.props.json`), JSON.stringify(data.props, null, 1));
  writeFileSync(join(dir, `${label}.text.json`), JSON.stringify(data.textBoxes, null, 1));
  writeFileSync(join(dir, `${label}.elements.json`), JSON.stringify(data.elementsSnapshot));
  writeFileSync(join(dir, `${label}.media.json`), JSON.stringify(data.media));
  await context.close();
}
await browser.close();
writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 1));
console.log(JSON.stringify(summary, null, 1));
