# Cielonline Builder

A no-code website builder. You design with a visual editor and export a plain HTML + CSS site that reads like it was written by hand: semantic landmarks, one stylesheet, design tokens as CSS custom properties, no inline styles, no framework, no runtime script.

```
npm run builder          # editor at http://127.0.0.1:4174
npm run builder:build    # command-line export (no browser)
npm run builder:test     # 150+ unit tests, no browser
npm run builder:e2e      # real Chrome end-to-end tests
```

Open `http://127.0.0.1:4174/?debug` to expose `window.cielonline = { store, canvas, panels }` (the e2e tests use it).

## How it is built

**One compiler is the single source of truth.** `core/compile.js` turns a project (plain JSON) into files. The editor's canvas is an `<iframe>` showing that compiler's own output, and Export writes the same output into a ZIP. What you see is therefore what you ship, and a test asserts it (computed layout of every element, editor vs export, at mobile and desktop widths).

```
core/   DOM-free, runs in the browser and in Node
  schema.js    node types, the 87 style properties, breakpoints, project normalisation
  tokens.js    palettes, type scale, spacing, shadows, radii -> :root custom properties
  css.js       style objects -> readable, minimal CSS (cascade layers, min-width queries)
  cascade.js   what value a node inherits at each breakpoint
  compile.js   project -> index.html, other pages, styles.css, assets
  sanitize.js  escaping, URL and rich-text allow-lists, CSS value checks
  lint.js      accessibility and quality warnings shown in the Issues panel
  presets.js   starters, blocks, materials, shared header/footer
  color.js     colour maths and WCAG contrast
  zip.js       dependency-free ZIP writer
app/    editor UI, plain ES modules, no build step
  store.js     project state, selection, undo/redo, page operations
  canvas.js    iframe canvas, selection overlay, drag/resize, inline editing, snapping
  inspector.js / controls.js   the property panel and its controls
  panels.js    Add, Layers, Pages, Looks, Site, Files, Issues, code view
  persist.js   autosave to IndexedDB (cielonline-builder)
  io.js        Export ZIP, project file save/open, drag-and-drop imports
server.js       static server: serves only the shell, app/ and core/, with a strict CSP
build.mjs       CLI: node Builder/build.mjs starter:landing dist/site  (or project.json, --zip, --strict)
responsive-system/   the fluid-type/spacing reference the tokens are based on
```

### What you can do

- 12 node types (section, container, heading, text, button, image, video, icon, divider, details, form, embed), 10 ready-made blocks, 4 starters, 9 palettes, 11 materials, 52 icons.
- Every property is available at four sizes (Mobile 390, Tablet 820, Laptop 1100, Desktop 1440) and for hover, focus and active states. A change made at a size applies there and up; smaller sizes keep their own look.
- Layout is real flow, grid and flex by default. A container can be switched to a free-position Frame, where drag and resize write percentages, so even free layouts stay responsive.
- Edit text in place, drag from the palette or the Layers panel, group/ungroup, lock, hide per size, multi-page sites with a shared header and footer, uploaded fonts and images, token editing (including raw JSON).
- Keyboard: press `?` in the editor for the full list.

## How it is verified

The result is checked by tools that are neither the author nor the user:

| Check | What it proves |
| --- | --- |
| Real Chrome (Playwright, `channel: 'chrome'`) | The editor and exported sites actually render and behave; no horizontal overflow at 320, 390, 820 and 1280px; no console errors |
| W3C Nu validator (`vnu-jar` 23.4.11, needs Java 8+) | Exported HTML is valid |
| html-validate, csstree-validator | HTML rules and CSS syntax |
| axe-core (WCAG 2.2 AA tags) | The exported pages and the editor UI itself have no violations |
| Prettier (`printWidth: 120`) | The exported CSS is already Prettier-stable, so the "nicely coded" claim is measurable. (The HTML is formatted by the exporter in its own style and is not byte-identical to Prettier's: short elements stay on one line and there is no `/>`.) |
| Independent ZIP reader and `bsdtar` | The archive is valid and its contents match |
| Editor-vs-export layout parity test | The canvas is not a lookalike |
| Unit tests | Sanitising (XSS, `javascript:` URLs, CSS injection), contrast maths, token and cascade rules, ZIP format |

Run `npm run builder:test` and `npm run builder:e2e`. The e2e tests start their own server on a free port.

## Replicating a real site (`fidelity/`)

`fidelity/` answers one question: can the builder reproduce a real, professionally built page using only its own tools? Nothing in it is imported into the editor.

| File | Job |
| --- | --- |
| `capture.mjs <url> <name> [outDir]` | Loads a live site in Chrome at 1440 and 390px; saves screenshots, every non-default CSS property, behaviours (sticky, blur, scroll-snap, video...) and a box map |
| `gap.mjs <captureDir>` | Lists the CSS that real sites use and the builder cannot express (keep its `COVERED` map honest) |
| `operator.mjs` | A harness that drives the **real editor UI** with Playwright clicks, keystrokes and typing. It never touches the store, and logs every action to `ops.jsonl` so anyone can audit how a result was reached |
| `apple/spec.mjs`, `kit.mjs`, `build.mjs` | The hand-authored build of apple.com's home page: `node Builder/fidelity/apple/build.mjs <outDir> [phases]`, with `REF=<reference capture dir>` set. `b` values apply to every size (mobile first), `d` values apply from Desktop up |
| `compare.mjs <refDir> <replicaDir> [desktop|mobile] [--worst N]` | The judge. It loads the exported files in Chrome and measures every text box, font, colour and pixel the same way as the real page |
| `apple/remeasure.mjs`, `apple/validate.mjs` | Re-measure an exported replica; run html-validate, the Nu validator, Prettier, axe (390 and 1440) and overflow checks on it |

Apple's home page, built only through the editor UI (2,030 recorded operations, 1,104 control changes, **0 custom-CSS declarations**, placeholder copy for long prose, flat colour blocks for media):

| | Desktop 1440 | Mobile 390 |
| --- | --- | --- |
| Page height vs the real page | 6061 = 6061 | 7394 = 7394 |
| Median text-box offset | 0 px x, 0 px y | 0 px x, 1 px y |
| Font size, weight, letter-spacing, line-height exactly right | 99-100% | 99-100% |
| Text colour exactly right | 96% | 94% |
| Pixel mismatch (media masked, so imagery does not count) | 8.8% | 18.9% |

The export has zero axe violations at both widths, passes html-validate and the Nu validator with no errors, and uses 37 shared classes across 108.

What building it forced into the builder (each has a test): custom font stacks, a Text link preset, negative letter-spacing and shadow offsets, backdrop saturation, "only for screen readers", sideways scrolling with snap and scroll padding, `shrink`, a separate row gap, icon line weight, class sharing between repeats, numbered copy names, `max-width: auto` no longer emitted, line-height precision, the Wrap switch now telling the truth, border style and colour rows appearing after a width is set, a node hidden on mobile being able to be shown again on Desktop, Esc walking up to the header or footer (so the next Add stays there), a keyboard tab stop on sideways scrollers with nothing focusable inside, and lint no longer measuring buttons at sizes where they are hidden or fixed widths that are capped by `max-width: 100%`.

### What it cannot do (so a 1:1 copy of any big site is not promised)

- **Licensed fonts and copyrighted imagery** (SF Pro, product photography, the logo) cannot be copied; the replica uses system fonts, flat colour blocks and a stand-in icon.
- **No behaviour layer**: no menus, accordions that expand, carousels that autoplay, loop or start mid-scroll, working dots, play/pause, or scroll-driven animation.
- **No custom SVG** and no inline links or superscripts through the editor (only a negative-margin workaround), and no separators between sibling links.
- Pixel mismatch remains concentrated in the carousel, long prose (placeholder wording wraps the same but looks different) and anything that depends on the missing behaviour.

## Honest limits

- **Not tested with real non-coders.** The goal is that someone who cannot write code can use it. The automated checks above cannot prove that; only watching real people try it can.
- Only Chrome is tested. The exported CSS relies on cascade layers (`@layer`), `min-width` media queries, `:focus-visible` and (for free-position Frames) `container-type`, all widely available; `text-wrap: pretty` is progressive enhancement.
- Focus and active states can only be previewed in Preview mode; embed scripts do not run in Preview.
- The editor is built for a desktop-size screen.
- There is no importer for existing HTML or for the old builder's JSON.
- File names keep Latin letters and digits (accents are removed); page names in other scripts fall back to a generic file name. (The ZIP writer itself handles any UTF-8 name; Windows `tar` just cannot extract wide names, so those are verified with the independent reader only.)
- A lone `media-text` block without an image reports an `image-no-src` issue until you add one.
