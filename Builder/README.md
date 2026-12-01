# Cielonline Builder

A no-code website builder. You design with a visual editor and export a plain HTML + CSS site that reads like it was written by hand: semantic landmarks, one stylesheet, design tokens as CSS custom properties, no inline styles, no framework, no runtime script.

```
npm run builder          # editor at http://127.0.0.1:4174
npm run builder:sandbox  # test environment: own server + a separate Chrome profile + notes (see below)
npm run builder:build    # command-line export (no browser)
npm run builder:test     # 260 unit tests, no browser
npm run builder:e2e      # 72 real Chrome end-to-end tests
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
  color.js     colour maths (sRGB, OKLCH, gamut mapping) and WCAG contrast
  palettes.js  24 published palettes with provenance, the one-colour palette generator, photo colour finder
  kit.js       parts and kit files: make, place with fresh ids, validate untrusted files
  bench.js     the project the Workbench shows: one piece, same ids, so edits go to the real nodes
  zip.js       dependency-free ZIP writer
app/    editor UI, plain ES modules, no build step
  store.js     project state, selection, undo/redo, page operations, workbench state
  canvas.js    iframe canvas, selection overlay, drag/resize, inline editing, snapping
  inspector.js / controls.js   the property panel and its controls
  panels.js    Add, Layers, Pages, Site, Files, Issues, code view
  looks.js     the Looks panel: published schemes, generator, photo colours, My palettes
  parts.js     My parts: save a piece, preview it with this site's colours, place it again
  library.js   My palettes and My parts in IndexedDB (cielonline-builder-library), kit file export/import
  preview.js   standalone preview documents for part thumbnails
  persist.js   autosave to IndexedDB (cielonline-builder)
  io.js        Export ZIP, project file save/open, drag-and-drop imports
server.js       static server: serves only the shell, app/ and core/, with a strict CSP
build.mjs       CLI: node Builder/build.mjs starter:landing dist/site  (or project.json, --zip, --strict)
responsive-system/   the fluid-type/spacing reference the tokens are based on
```

### What you can do

- 12 node types (section, container, heading, text, button, image, video, icon, divider, details, form, embed), 10 ready-made blocks, 4 starters, 9 generic palettes plus 24 published ones, 11 materials, 52 icons.
- Every property is available at four sizes (Mobile 390, Tablet 820, Laptop 1100, Desktop 1440) and for hover, focus and active states. A change made at a size applies there and up; smaller sizes keep their own look.
- Layout is real flow, grid and flex by default. A container can be switched to a free-position Frame, where drag and resize write percentages, so even free layouts stay responsive.
- Edit text in place, drag from the palette or the Layers panel, group/ungroup, lock, hide per size, multi-page sites with a shared header and footer, uploaded fonts and images, token editing (including raw JSON).
- Keyboard: press `?` in the editor for the full list.

## Colour: published schemes, making one, keeping your own

The **Looks** panel is where a site's colours live. Everything in it ends up as the same five roles (page, text, primary, secondary, accent) in the design tokens, and the exported CSS stays plain custom properties.

**Published schemes.** 24 palettes from 10 open-source colour projects, most popular first. The hex codes are copied verbatim from each project's own published palette; each of the five roles is a colour *name* looked up in that palette, so a colour its authors never published cannot appear. The arrangement into five roles is ours, and a few roles are tuned for readable text (the scheme's note says when). `tests/palettes.test.js` checks that every pair of text and background passes WCAG AA. Stars and licences were read from the GitHub API on 2026-12-01:

| Source | Palettes | Licence | Stars |
| --- | --- | --- | --- |
| Dracula | Dracula, Alucard | MIT | 23,625 |
| Catppuccin | Latte, Frappé, Macchiato, Mocha | MIT | 19,990 |
| Solarized | Dark, Light | MIT | 16,017 |
| Gruvbox | Dark, Light | MIT/X11 (stated in its README; GitHub shows no SPDX tag) | 15,850 |
| Tokyo Night | Storm, Night | Apache-2.0 | 8,332 |
| Nord | Nord, Snow Storm | MIT | 6,926 |
| Kanagawa | Wave, Dragon, Lotus | MIT | 6,465 |
| Open Color | Indigo, Teal | MIT | 5,584 |
| Everforest | Dark, Light | MIT | 4,293 |
| Rosé Pine | Rosé Pine, Moon, Dawn | MIT | 1,639 |

"Popular" here means popular among developers' editor themes and design systems. It is evidence that people like living with these colours, not proof that they suit a given business.

**Make a palette.** Pick one colour; the rest is worked out in OKLCH (Ottosson, 2020), where equal steps look equal, unlike HSL. Large surfaces get only a whisper of the brand hue (tinted neutrals rather than pure grey or the saturated brand colour), and text and background are checked for contrast. Five relationships (single colour, neighbours, split, triad, complement) and four moods (calm, crisp, paper, bold) change the arrangement; Shuffle nudges it deterministically.

**Colours from a photo.** The picture is downscaled in your browser and its dominant colours are found by k-means in OKLab. It is never uploaded. Only the brand and accent come from the photo; surfaces and text are tinted neutrals, because photos rarely make good page backgrounds.

**What the science does and does not support.** Strong: perceptually uniform colour spaces, WCAG contrast, restrained saturation on large areas, tinted neutrals. Weak: the colour-harmony "rules" (complementary, triadic and so on) have little empirical support as predictors of good taste, so they are offered as ways to explore, not as guarantees. Nothing here proves a layout will not look generated; choosing from real, human-made palettes and keeping surfaces quiet are the parts that help.

**My palettes** keeps any scheme you save, in this browser, for every project. **My parts** (below) works the same way. Both can be exported as one kit file and imported on another computer. A kit file is treated as untrusted: only embedded images and video are accepted, never scripts or remote addresses, and anything malformed is dropped.

## Working on one piece, and keeping it

**Save as part** (button above the canvas, or the Add panel) copies the selected piece, with its images, into **Add → My parts**, shown as a thumbnail laid out with the current site's colours and fonts. Click or drag it to place it in any project; it is inserted with fresh ids, so the original is never touched. A part that uses a token the new site does not have says so.

**Work on this** (or `W`) opens the **Workbench**: the selected piece alone, at its real size, with the Layers panel and Add limited to it. *Show on* picks what is behind it: the site, light, dark, a grid for transparent pieces, or **In Page**, which shows the whole page with the piece outlined. Edits go straight to the real nodes (the Workbench compiles a project with the same ids), so Done, `W` or Esc returns to the whole page with every change in place. Preview mode always shows the whole page. The Light and Dark stages replace the surface and inherited text colour behind the piece; they test how a piece sits on a different surface, they do not give the site a dark theme (see the limits below).

## Testing it, and leaving notes as you go

**`npm run builder:sandbox`** starts the builder on a free port (4174 if it is free) and opens Chrome in a window of its own with a separate profile, kept outside the repository at `%LOCALAPPDATA%\Cielonline\builder-sandbox\profile`. Your normal browser, bookmarks and saved projects are not involved; what you build there (projects, My palettes, My parts, notes) stays in that profile. Closing the window or pressing Ctrl+C stops the server. Options: `--reset` wipes the profile first, `--no-open` only starts the server, `--port=N` picks the port, and `BUILDER_SANDBOX_DIR` moves the profile. Edge is used if Chrome is not installed.

**Field notes** (the **Notes** button in the top bar, or `N`) is a small pad that floats beside the editor and never blocks it. Type what you think should be different, pick what kind of note it is (*Broken*, *Confusing*, *Missing*, *Idea*, *Keep this*) and press Add note (or Ctrl+Enter). Drag the header to move it, double-click the header to put it back, Esc to close. Each note quietly keeps what you were looking at: the panel, mode, screen size and zoom, the page, the selected piece and where it sits, that piece's settings, and your last few steps. The notebook also keeps a trail of everything you did (undo and redo are named as such), so a note like "this is fiddly" comes with the steps that led to it.

Notes are saved in the browser and copied by the builder's own server to **`Builder/feedback/`** as `<date>-<time>-<code>.md` (for example `2026-12-01-1017-x7r3.md`, readable) and `.json` (the same data). That folder is not committed. The server only accepts these from the same machine and the builder page itself. If the copy fails the pad says "Kept in this browser only"; **Download notes** then gives you the Markdown, the JSON, or copies it. **Start new notebook** begins a fresh file and leaves the old one where it is. When you are done working, ask for your notes to be read: the Markdown groups open notes by kind and lists what was done, which is what the next round of changes is built from.

Not captured: screenshots, and anything said out loud. Notes are text; if a look matters, say which piece and which screen size.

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
- A saved part is a copy, not a linked component: changing the part later does not update the places it was already used. Parts and palettes are stored in this browser only; Export kit is the way to move or back them up.
- A site has one colour theme. Dark mode (a second set of tokens switched by `prefers-color-scheme`) is not exported, and the Workbench's Dark stage does not imply it.
- The Workbench shows a piece with the site's real CSS, but not another palette: to try a scheme on a piece, apply it to the site and look at the piece in the Workbench.
- File names keep Latin letters and digits (accents are removed); page names in other scripts fall back to a generic file name. (The ZIP writer itself handles any UTF-8 name; Windows `tar` just cannot extract wide names, so those are verified with the independent reader only.)
- A lone `media-text` block without an image reports an `image-no-src` issue until you add one.
