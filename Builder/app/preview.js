// A self-contained HTML document for one compiled page: the stylesheet inlined and the project's
// images swapped for their data URLs, so it can be shown in a sandboxed iframe without a server.

export const escapeStyle = (css) => css.replace(/<\/style/gi, '<\\/style');

export function previewDocument(out, page) {
  let html = page.html.replace('<link rel="stylesheet" href="styles.css">', `<style>${escapeStyle(out.css)}</style>`);
  let css = out.css;
  for (const f of out.files) {
    if (f.type !== 'asset') continue;
    html = html.split(f.path).join(f.dataUrl);
    css = css.split(f.path).join(f.dataUrl);
  }
  return html.replace(escapeStyle(out.css), escapeStyle(css));
}
