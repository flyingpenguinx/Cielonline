import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeRichText, sanitizeUrl, parseDeclarations } from '../core/sanitize.js';
import { compile } from '../core/compile.js';
import { createNode, createPage } from '../core/schema.js';
import { makeProject } from './helpers.js';

const DANGEROUS = /<script|<img|<iframe|<svg|<style|\son\w+\s*=|javascript:|vbscript:|data:text\/html|\sstyle\s*=/i;

describe('rich text', () => {
  test('keeps the inline allow-list and normalises aliases', () => {
    assert.equal(sanitizeRichText('Hello <b>bold</b> &amp; <i>it</i> <b><i>unclosed'), 'Hello <strong>bold</strong> &amp; <em>it</em> <strong><em>unclosed</em></strong>');
  });

  test('drops script/style/svg/iframe with their content, event handlers and style attributes', () => {
    const out = sanitizeRichText('A<script>alert(1)</script><style>body{display:none}</style><svg onload=alert(1)><circle/></svg><iframe src="javascript:1"></iframe><img src=x onerror=alert(1)><b onclick="x()" style="color:red">B</b>');
    assert.equal(out, 'A<strong>B</strong>');
  });

  test('survives nested/obfuscated tag tricks', () => {
    for (const evil of ['<scr<script>ipt>alert(1)</scr</script>ipt>', '<<script>script>alert(1)<</script>/script>', '<!-- <script>alert(1)</script> -->', '<math><mi xlink:href="javascript:alert(1)">x</mi></math>']) {
      assert.doesNotMatch(sanitizeRichText(evil), DANGEROUS, evil);
    }
  });

  test('escapes stray angle brackets and bare ampersands instead of passing them through', () => {
    assert.equal(sanitizeRichText('a < b > c & d &copy; &bogus'), 'a &lt; b &gt; c &amp; d &copy; &amp;bogus');
  });

  test('removes anchors with javascript:, data:text/html and obfuscated schemes but keeps their text', () => {
    for (const href of ['javascript:alert(1)', 'JaVaScRiPt:alert(1)', 'java&#10;script:alert(1)', '&#106;avascript:alert(1)', 'jav\tascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'vbscript:x', '//evil.test']) {
      assert.equal(sanitizeRichText(`<a href="${href}">label</a>`), 'label', href);
    }
  });

  test('keeps safe links, escapes the href and hardens target=_blank', () => {
    assert.equal(sanitizeRichText('<a href="https://ok.example/?a=1&b=2" target="_blank" onclick="x">go</a>'), '<a href="https://ok.example/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">go</a>');
    assert.equal(sanitizeRichText(`<a href='https://ok.example/"onmouseover="x'>q</a>`), '<a href="https://ok.example/&quot;onmouseover=&quot;x">q</a>');
    assert.equal(sanitizeRichText('<a href="/local" target="_blank">x</a>'), '<a href="/local">x</a>', 'target=_blank is only honoured for external links');
  });
});

describe('URLs', () => {
  test('accepts web, mail, phone, anchors, relative paths and page: references', () => {
    assert.equal(sanitizeUrl('https://a.example/x?y=1#z'), 'https://a.example/x?y=1#z');
    assert.equal(sanitizeUrl('mailto:a@b.example'), 'mailto:a@b.example');
    assert.equal(sanitizeUrl('tel:+441234'), 'tel:+441234');
    assert.equal(sanitizeUrl('#top'), '#top');
    assert.equal(sanitizeUrl('/x/y'), '/x/y');
    assert.equal(sanitizeUrl('page:about'), 'page:about');
    assert.equal(sanitizeUrl('page:#faq'), 'page:#faq');
    assert.equal(sanitizeUrl('example.com/a'), 'https://example.com/a', 'bare domains are promoted to https');
  });

  test('rejects script-capable and exotic schemes, including whitespace/case tricks', () => {
    for (const bad of ['javascript:alert(1)', ' JaVa\nScRiPt:alert(1)', 'data:text/html,<script>alert(1)</script>', 'data:image/png;base64,AAAA', 'vbscript:x', 'file:///etc/passwd', 'about:blank', '//evil.test', 'page:a/b', 'page:#1bad', '']) {
      assert.equal(sanitizeUrl(bad), '', JSON.stringify(bad));
    }
  });
});

describe('custom CSS', () => {
  test('rejects each unsafe declaration but keeps the safe ones next to it', () => {
    const { decls, errors } = parseDeclarations(
      ['color: red', '} body { display:none', 'background: url(javascript:alert(1))', 'width: expression(alert(1))', 'margin: 0 </style><script>alert(1)</script>', 'behavior: url(x.htc)', '-moz-binding: url(x)', '@import "evil"', 'background: url(data:text/html,hi)', 'padding: 1px'].join(';\n'),
    );
    assert.deepEqual(decls, [['color', 'red'], ['padding', '1px']]);
    assert.equal(errors.length, 8);
  });
});

describe('compiled output', () => {
  const compileWith = (nodeInit) => {
    const project = makeProject([createNode('section', { name: 'Hero', ...nodeInit, children: nodeInit.children ?? [createNode('text', { name: 'Copy' })] })]);
    return compile(project);
  };
  const everything = (out) => out.css + out.pages.map((p) => p.html).join('\n');

  test('per-node custom CSS cannot break out of its rule or smuggle urls/scripts', () => {
    const out = compileWith({ css: { base: 'color: red; } body { display:none;\nbackground: url(javascript:alert(1));\nwidth: expression(alert(1));\nmargin: 0 </style><script>alert(1)</script>;\npadding: 1px' } });
    const all = everything(out);
    assert.doesNotMatch(all, /display:\s*none|javascript:|expression\(|<script|<\/style/i);
    assert.match(out.css, /\.hero \{[^}]*color: red;[^}]*padding: 1px;[^}]*\}/, 'the safe declarations around the bad ones still apply');
    assert.equal(out.warnings.filter((w) => /^Custom CSS/.test(w.message)).length, 4, 'every rejected declaration is reported, not silently dropped');
  });

  test('typed style values that are not valid for their property are dropped with a warning', () => {
    const payloads = ['red;display:none', 'url(javascript:alert(1))', 'expression(alert(1))', 'red</style><script>alert(1)</script>', '1px;position:fixed', 'url("https://evil.test/x")'];
    const props = ['color', 'bgColor', 'borderColor', 'fontSize', 'width', 'gap', 'paddingTop', 'textAlign', 'opacity', 'x', 'columns'];
    for (const prop of props) {
      for (const payload of payloads) {
        const out = compileWith({ style: { base: { [prop]: payload, layout: 'grid' } } });
        assert.doesNotMatch(everything(out), /display:\s*none|position:\s*fixed|javascript:|expression\(|<script|<\/style|evil\.test/i, `${prop} = ${payload}`);
      }
    }
  });

  // Known core bug (reported): values containing "{" skip validation in color()/number()/font()/shadow()/
  // enumValue()/gradient stops because the token-reference branch returns the string unchanged.
  test('typed colour/number/font/shadow values containing "{" cannot inject CSS', () => {
    const payloads = ['red; } body { display:none', '{</style><script>alert(1)</script>', 'x{background:url(javascript:alert(1))'];
    const props = ['color', 'bgColor', 'borderColor', 'fontFamily', 'lineHeight', 'fontWeight', 'shadow', 'opacity'];
    const leaks = [];
    for (const prop of props) {
      for (const payload of payloads) {
        const out = compileWith({ style: { base: { [prop]: payload } }, states: { hover: { [prop]: payload } } });
        if (/display:\s*none|javascript:|<script|<\/style/i.test(everything(out))) leaks.push(`${prop} = ${payload}`);
      }
    }
    assert.deepEqual(leaks, []);
  });

  test('design tokens cannot break out of their custom property', () => {
    const out = compile(
      makeProject([], (p) => {
        p.tokens.color.bg = { $type: 'color', $value: 'red; } body{display:none' };
        p.tokens.font.family.sans = { $type: 'fontFamily', $value: ['a"; } body { display:none; x: "b'] };
        p.tokens['bad key;}body{display:none'] = { $type: 'color', $value: '#000000' };
      }),
    );
    // Whatever survives must sit inside a quoted font name, never as a rule of its own.
    const css = out.css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/"[^"\n]*"/g, '""');
    assert.doesNotMatch(css, /display:\s*none/);
    assert.doesNotMatch(css, /bad key/);
  });

  test('user attributes are allow-listed and escaped: no style, no on*, no attribute break-outs', () => {
    const out = compileWith({
      attrs: { onclick: 'alert(1)', style: 'color:red', 'aria-label': '"><script>alert(1)</script>', id: 'a" onmouseover="x', 'data-x': '"><img src=x onerror=alert(1)>', class: 'ok bad"onmouseover="x' },
    });
    const html = out.pages[0].html;
    assert.doesNotMatch(html, /onclick|style=|onmouseover|<script|<img/i);
    assert.match(html, /aria-label="&quot;&gt;&lt;script&gt;/, 'aria-label is kept but escaped');
    assert.match(html, /class="hero ok"/, 'only the valid class token survives');
  });

  test('page: links resolve to files and anchors, in buttons and in rich text', () => {
    const about = createPage('About us', 'about');
    about.root.children = [createNode('section', { name: 'Intro', children: [createNode('heading', { props: { level: 1, html: 'About' } })] })];
    const project = makeProject(
      [
        createNode('section', {
          name: 'Hero',
          children: [
            createNode('button', { name: 'To about', props: { html: 'About', href: 'page:about' } }),
            createNode('button', { name: 'To anchor', props: { html: 'Anchor', href: 'page:#faq' } }),
            createNode('button', { name: 'To home', props: { html: 'Home', href: 'page:' } }),
            createNode('text', { name: 'Links', props: { html: '<a href="page:about#team">team</a> <a href="page:#top">top</a>' } }),
          ],
        }),
      ],
      (p) => p.pages.push(about),
    );
    const out = compile(project);
    const html = out.pages[0].html;
    assert.match(html, /<a class="btn hero__to-about" href="about\.html">About<\/a>/);
    assert.match(html, /href="index\.html#faq"/);
    assert.match(html, /class="btn hero__to-home" href="index\.html"/);
    assert.match(html, /<a href="about\.html#team">team<\/a> <a href="index\.html#top">top<\/a>/);
    assert.doesNotMatch(html, /page:/);
    assert.equal(out.warnings.filter((w) => w.level !== 'info').length, 0);
  });

  test('a link to a page that does not exist warns and degrades to #', () => {
    const out = compile(
      makeProject([
        createNode('section', {
          name: 'Hero',
          children: [createNode('button', { props: { html: 'Gone', href: 'page:nope' } }), createNode('text', { name: 'Copy', props: { html: '<a href="page:also-gone">x</a>' } })],
        }),
      ]),
    );
    const html = out.pages[0].html;
    assert.match(html, /href="#">Gone</);
    assert.match(html, /<a href="#">x<\/a>/);
    const missing = out.warnings.filter((w) => w.level === 'warn' && /page that no longer exists/.test(w.message));
    assert.deepEqual(missing.map((w) => /"([^"]+)"/.exec(w.message)[1]).sort(), ['also-gone', 'nope']);
  });
});

describe('regressions found by the independent test pass', () => {
  test('file names stay relative paths; real domains are still promoted to https', () => {
    assert.equal(sanitizeUrl('about.html'), 'about.html');
    assert.equal(sanitizeUrl('docs/brochure.pdf'), 'docs/brochure.pdf');
    assert.equal(sanitizeUrl('example.com'), 'https://example.com');
    assert.equal(sanitizeUrl('example.com/files/brochure.pdf'), 'https://example.com/files/brochure.pdf');
  });

  test('page: references with spaces are rejected instead of silently rewritten', () => {
    assert.equal(sanitizeUrl('page:a b'), '');
  });

  test('protocol-relative url() is rejected in custom CSS', () => {
    assert.equal(parseDeclarations('background: url(//evil.test/x.png)').decls.length, 0);
    assert.equal(parseDeclarations('background: url(/img/x.png)').decls.length, 1);
  });

  test('an unknown node type in a saved project is dropped instead of crashing the compiler', () => {
    const project = makeProject([createNode('section', { name: 'Hero', children: [createNode('heading', { props: { level: 1, html: 'Hi' } })] })]);
    project.pages[0].root.children.push({ id: 'x1', type: 'bogus', name: 'Bogus', children: [] });
    assert.doesNotThrow(() => compile(project));
  });

  test('a node name cannot close the CSS comment or the style element', () => {
    const out = compile(makeProject([createNode('section', { name: 'x */ body{display:none} /* </style><script>alert(1)</script>', children: [createNode('heading', { props: { level: 1, html: 'Hi' } })] })]));
    assert.doesNotMatch(out.css, /<\/style|<script/i);
    assert.doesNotMatch(out.css.replace(/\/\*[\s\S]*?\*\//g, ''), /display:\s*none/);
  });
});
