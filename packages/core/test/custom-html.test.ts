import { describe, expect, it } from 'vitest';
import { scopeCustomSelector, sanitizeCustomHtml } from '../src/custom-html';

describe('sanitizeCustomHtml', () => {
  it('removes scripts, frames, plugins, forms and head elements', () => {
    const out = sanitizeCustomHtml(
      '<div>a</div><script>alert(1)</script><iframe src="https://x.example">fb</iframe>' +
        '<object data="x"></object><embed src="x"><form action="/x"><input name="a"><textarea>t</textarea></form>' +
        '<base href="https://evil.example"><meta http-equiv="refresh" content="0"><link rel="stylesheet" href="x">',
    );
    expect(out).not.toMatch(
      /script|iframe|object|embed|<form|<input|textarea|<base|<meta|<link|alert|fb/,
    );
    expect(out).toContain('<div>a</div>');
  });

  it('removes event handlers and script-capable URLs', () => {
    const out = sanitizeCustomHtml(
      '<img src="https://x.example/a.png" onerror="alert(1)" onclick="x()">' +
        '<a href="javascript:alert(1)">j</a><a href="vbscript:x">v</a><a href="data:text/html,x">d</a>' +
        '<a href="https://ok.example">ok</a><a href="/events">rel</a>',
    );
    expect(out).not.toMatch(/onerror|onclick|javascript|vbscript|data:text/);
    expect(out).toContain('href="https://ok.example"');
    expect(out).toContain('href="/events"');
  });

  it('keeps style elements and style attributes but drops CSS imports', () => {
    const out = sanitizeCustomHtml(
      '<style>.tix-start-custom h1{color:red}</style><p style="color:blue;margin:0">x</p>' +
        '<style>@import url(https://evil.example/a.css); p{color:red}</style>',
    );
    expect(out).toContain('<style>.tix-start-custom h1{color:red}</style>');
    expect(out).toContain('style="color:blue;margin:0"');
    expect(out).not.toContain('@import');
  });

  it('adds rel to target=_blank links', () => {
    const out = sanitizeCustomHtml(
      '<a href="https://x.example" target="_blank" rel="opener">x</a>',
    );
    expect(out).toContain('target="_blank"');
    expect(out).toContain('rel="noopener noreferrer"');
  });

  it('allows data:image in img only', () => {
    const png = 'data:image/png;base64,iVBORw0KGgo=';
    expect(sanitizeCustomHtml(`<img src="${png}" alt="">`)).toContain(png);
    expect(sanitizeCustomHtml('<img src="data:text/html;base64,PHNjcmlwdD4=">')).not.toContain(
      'data:',
    );
    expect(
      sanitizeCustomHtml('<video src="data:video/mp4;base64,AAAA" controls></video>'),
    ).not.toContain('data:');
  });

  it('keeps layout, media and data attributes; buttons never submit; autoplay needs muted', () => {
    const out = sanitizeCustomHtml(
      '<section class="a" id="b" data-x="1" aria-label="l"><picture><source srcset="/api/media/1 1x"><img src="/api/media/1" alt="" loading="lazy"></picture>' +
        '<video controls autoplay src="/api/media/2"></video><video muted autoplay loop src="/api/media/2"></video>' +
        '<button type="submit" onclick="x()">go</button></section>',
    );
    expect(out).toContain('data-x="1"');
    expect(out).toContain('aria-label="l"');
    expect(out).toContain('srcset="/api/media/1 1x"');
    expect(out).toContain('<button type="button">go</button>');
    expect(out.match(/autoplay/g)).toHaveLength(1);
  });

  it('returns an empty string for empty input', () => {
    expect(sanitizeCustomHtml(undefined)).toBe('');
    expect(sanitizeCustomHtml('')).toBe('');
  });
  it('keeps the CSS of an already scoped sheet byte for byte', () => {
    const out = sanitizeCustomHtml('<style>.tix-start-custom h1{color:red}</style>');
    expect(out).toBe('<style>.tix-start-custom h1{color:red}</style>');
  });

  it('scopes every selector of a style sheet to the custom block', () => {
    const out = sanitizeCustomHtml(
      '<style>button{color:red} header, .cart > li{display:none} body{margin:0}' +
        ' :root{--primary:red} html body .x{top:0} a[href^="https"]{color:blue}' +
        ' @media (min-width: 40rem){ footer{display:none} }' +
        ' .card{ & .title{color:red} }</style>',
    );
    expect(out).toContain('.tix-start-custom button{color:red}');
    expect(out).toContain('.tix-start-custom header, .tix-start-custom .cart > li{display:none}');
    expect(out).toContain('.tix-start-custom{margin:0}');
    expect(out).toContain('.tix-start-custom{--primary:red}');
    expect(out).toContain('.tix-start-custom .x{top:0}');
    expect(out).toContain('.tix-start-custom a[href^="https"]{color:blue}');
    expect(out).toContain('@media (min-width: 40rem){ .tix-start-custom footer{display:none} }');
    // Nested rules could escape the prefix: they are dropped (fail closed).
    expect(out).toContain('.tix-start-custom .card{ }');
    expect(out).not.toContain('.title');
  });

  it('scopes selectors idempotently (sanitised on save and on render)', () => {
    const input =
      '<style>@keyframes spin{from{opacity:0}to{opacity:1}} p, :root{animation:spin 1s}' +
      ' .tix-start-customer{color:red} body > h1{color:blue}</style>' +
      '<p style="animation: spin 2s linear">x</p>';
    const once = sanitizeCustomHtml(input);
    expect(sanitizeCustomHtml(once)).toBe(once);
    expect(once).toContain('.tix-start-custom .tix-start-customer{color:red}');
    expect(once).toContain('.tix-start-custom > h1{color:blue}');
    expect(scopeCustomSelector('.tix-start-custom .a')).toBe('.tix-start-custom .a');
    expect(scopeCustomSelector('.tix-start-customx')).toBe('.tix-start-custom .tix-start-customx');
  });

  it('namespaces own keyframes and their uses, keeps the shop animations untouched', () => {
    const out = sanitizeCustomHtml(
      '<style>@keyframes spin{to{transform:rotate(1turn)}} .a{animation:spin 1s infinite}' +
        ' .b{animation-name:pulse}</style><div style="animation:spin 2s">x</div>',
    );
    expect(out).toContain('@keyframes tix-start-spin{');
    expect(out).toContain('.tix-start-custom .a{animation:tix-start-spin 1s infinite}');
    // `pulse` is not defined by the sheet: it refers to the shop's own animation and stays.
    expect(out).toContain('.tix-start-custom .b{animation-name:pulse}');
    expect(out).toContain('style="animation:tix-start-spin 2s"');
    expect(out).not.toMatch(/@keyframes spin\b/);
  });

  it('drops at-rules that reach beyond the block and sheets that do not parse', () => {
    const out = sanitizeCustomHtml(
      '<style>@property --primary{syntax:"<color>";inherits:false;initial-value:red}' +
        ' @page{margin:0} @view-transition{navigation:auto} @scope (header){a{color:red}}' +
        ' @scope{p{color:green}} @font-face{font-family:X;src:url(data:font/woff2;base64,AA==)}' +
        ' @charset "utf-8"; @counter-style lower-roman{system:cyclic;symbols:x}' +
        ' @font-palette-values --p{font-family:X} p{color:red}</style>' +
        '<style>p{color:red</style><style>.ok{}</style>',
    );
    expect(out).not.toMatch(
      /@property|@page|@view-transition|@scope \(header\)|@charset|@counter-style|@font-palette/,
    );
    expect(out).toContain('@scope{.tix-start-custom p{color:green}}');
    expect(out).toContain('@font-face{font-family:"tix-start-X";');
    expect(out).toContain('.tix-start-custom p{color:red}');
    expect(out).not.toContain('color:red</style');
    expect(out).toContain('<style>.tix-start-custom .ok{}</style>');
  });

  it('loads media and images over https only (http is upgraded), like the CSP', () => {
    const out = sanitizeCustomHtml(
      '<video src="http://cdn.example/v.mp4" poster="http://cdn.example/p.jpg" controls></video>' +
        '<audio src="https://cdn.example/a.mp3" controls></audio>' +
        '<video><source src="http://cdn.example/v.webm" type="video/webm"></video>' +
        '<picture><source srcset="http://cdn.example/a.avif 1x, http://cdn.example/b.avif 2x"><img src="http://cdn.example/a.png" alt=""></picture>' +
        '<a href="http://example.org">link</a><video src="ftp://x.example/v.mp4"></video>',
    );
    expect(out).not.toMatch(/(src|poster|srcset)="[^"]*http:\/\//);
    expect(out).toContain('src="https://cdn.example/v.mp4"');
    expect(out).toContain('poster="https://cdn.example/p.jpg"');
    expect(out).toContain('src="https://cdn.example/v.webm"');
    expect(out).toContain('srcset="https://cdn.example/a.avif 1x, https://cdn.example/b.avif 2x"');
    expect(out).toContain('src="https://cdn.example/a.png"');
    expect(out).toContain('href="http://example.org"');
    expect(out).not.toContain('ftp:');
  });

  it('drops nested rules, which could escape the prefix (also via nested at-rules)', () => {
    const out = sanitizeCustomHtml(
      '<style>p{ :not(&) input[value^=a]{background:url(https://evil.example/a)} }' +
        ' p{ :is(&) ~ * {color:red} } p{ @media screen { :not(&) input{color:red} } }' +
        ' p{ & , input{color:red} } :root{ :has(input) & {x:y} }</style>',
    );
    expect(out).not.toMatch(/input|:not|:is|:has|&|evil/);
    expect(out).toContain('.tix-start-custom p{ }');
  });

  it('never edits serialised CSS as text: script-like CSS or comments drop the whole sheet', () => {
    const payloads = [
      '<style>/* *javajavascript:script:/ input[value^=a]{background:url(https://evil.example/a)} /* */</style><p>x</p>',
      '<style>/* *javascript:/ input[value^=a]{background:url(https://evil.example/a)} /* */</style><p>x</p>',
      '<style>.a{x:/javajavascript:script:*}.b{content:"*/} input{background:red} .c{"}</style>',
      '<style>.a{} @imp@importort url(https://evil.example/x.css);</style>',
      '<style>@IMPORT url(x.css); p{color:red}</style>',
      '<style>.a{x:/expression(*}</style>',
      '<style><!-- input{a:b} --></style>',
    ];
    for (const payload of payloads) {
      const once = sanitizeCustomHtml(payload);
      expect(once, payload).not.toMatch(/input|evil|@import|expression|javascript/i);
      expect(sanitizeCustomHtml(once), payload).toBe(once);
    }
    // Plain comments are removed, the rules stay.
    expect(sanitizeCustomHtml('<style>/* note */ p{color:red}</style>')).toBe(
      '<style>.tix-start-custom p{color:red}</style>',
    );
  });

  it('rejects selectors that can observe or match outside the block', () => {
    const out = sanitizeCustomHtml(
      '<style>.tix-start-custom:is(:root:has(input[name=q][value^="a"]) *){background:url(https://evil.example/a)}' +
        ' div:is(html:has(input) *){color:red} p:not(header *){color:red} li:nth-child(2n of header li){a:b}' +
        ' body ~ footer{a:b} .tix-start-custom + main{a:b} .x\:y{a:b} p:has(img){a:b}' +
        ' p:is(.a, .b){color:green} li:nth-child(2n + 1){color:blue}</style>',
    );
    expect(out).not.toMatch(/:root|:has|html|header|footer|main|evil|\\/);
    expect(out).toContain('.tix-start-custom p:is(.a, .b){color:green}');
    expect(out).toContain('.tix-start-custom li:nth-child(2n + 1){color:blue}');
    expect(scopeCustomSelector('.tix-start-custom:is(:root *)')).toBeNull();
    expect(scopeCustomSelector('body.dark p')).toBe('.tix-start-custom.dark p');
    expect(scopeCustomSelector('html body .x')).toBe('.tix-start-custom .x');
    expect(scopeCustomSelector('body > h1')).toBe('.tix-start-custom > h1');
  });

  it('namespaces own font faces and their uses', () => {
    const out = sanitizeCustomHtml(
      '<style>@font-face{font-family:"My Font";src:url(data:font/woff2;base64,AA==)}' +
        ' h1{font-family:"My Font", serif} p{font:bold 16px/1.2 My Font, sans-serif}' +
        ' small{font-family:system-ui}</style><b style="font-family: &quot;My Font&quot;">x</b>',
    );
    expect(out).toContain('@font-face{font-family:"tix-start-My Font";');
    expect(out).toContain('.tix-start-custom h1{font-family:"tix-start-My Font", serif}');
    expect(out).toContain(
      '.tix-start-custom p{font:bold 16px/1.2 "tix-start-My Font", sans-serif}',
    );
    expect(out).toContain('.tix-start-custom small{font-family:system-ui}');
    expect(out).toContain('style="font-family:&quot;tix-start-My Font&quot;"');
    expect(sanitizeCustomHtml(out)).toBe(out);
  });

  it('does not take CSS keywords as own keyframe names', () => {
    const out = sanitizeCustomHtml(
      '<style>@keyframes ease{to{opacity:0}} @keyframes linear{} .a{animation:x 1s ease infinite}</style>',
    );
    expect(out).not.toContain('@keyframes');
    expect(out).toContain('.tix-start-custom .a{animation:x 1s ease infinite}');
  });

  it('is idempotent over a corpus (sanitised on save and again on render)', () => {
    const corpus = [
      '<style>button{color:red} header, .cart > li{display:none} body{margin:0} :root{--p:red}</style>',
      '<style>@keyframes spin{to{transform:rotate(1turn)}} .a{animation:spin 1s}</style><i style="animation:spin 2s">x</i>',
      '<style>@media (min-width: 40rem){ footer{display:none} } @supports (display:grid){ html .g{display:grid} }</style>',
      '<style>@font-face{font-family:Inter;src:url(data:font/woff2;base64,AA==)} p{font-family:Inter}</style>',
      '<style>p{ :not(&) input{x:y} } .ok{color:red}</style>',
      '<style>/* *javajavascript:script:/ input{x:y} /* */</style>',
      '<style>.tix-start-custom:is(:root:has(input) *){x:y} body.dark p{a:b}</style>',
      '<style>@scope{p{color:green}} @scope (header){a{b:c}} @layer x{ input{a:b} }</style>',
      '<video src="http://cdn.example/v.mp4" controls></video><style>p{color:red</style>',
      '<div style="color:blue">a</div><style>.a{content:"</p>"}</style>',
    ];
    for (const input of corpus) {
      const once = sanitizeCustomHtml(input);
      expect(sanitizeCustomHtml(once), input).toBe(once);
    }
  });
});
