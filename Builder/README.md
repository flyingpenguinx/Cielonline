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
| Prettier (`printWidth: 120`) | The export is already formatted, so the "nicely coded" claim is measurable |
| Independent ZIP reader and `bsdtar` | The archive is valid and its contents match |
| Editor-vs-export layout parity test | The canvas is not a lookalike |
| Unit tests | Sanitising (XSS, `javascript:` URLs, CSS injection), contrast maths, token and cascade rules, ZIP format |

Run `npm run builder:test` and `npm run builder:e2e`. The e2e tests start their own server on a free port.

## Honest limits

- **Not tested with real non-coders.** The goal is that someone who cannot write code can use it. The automated checks above cannot prove that; only watching real people try it can.
- Only Chrome is tested. The exported CSS relies on cascade layers (`@layer`), `min-width` media queries, `:focus-visible` and (for free-position Frames) `container-type`, all widely available; `text-wrap: pretty` is progressive enhancement.
- Focus and active states can only be previewed in Preview mode; embed scripts do not run in Preview.
- The editor is built for a desktop-size screen.
- There is no importer for existing HTML or for the old builder's JSON.
- File names keep Latin letters and digits (accents are removed); page names in other scripts fall back to a generic file name. (The ZIP writer itself handles any UTF-8 name; Windows `tar` just cannot extract wide names, so those are verified with the independent reader only.)
- A lone `media-text` block without an image reports an `image-no-src` issue until you add one.
