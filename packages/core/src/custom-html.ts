import postcss, { type AtRule, type Container, type Root } from 'postcss';
import sanitizeHtml from 'sanitize-html';

/**
 * Wide allow-list sanitiser for the admin-authored custom shop start page. Layout, text,
 * media, `<style>` elements and `style` attributes are kept; scripts, frames, plugins, forms,
 * `<base>`/`<meta>`/`<link>`, event handlers and script-capable URLs are removed. Applied on
 * save AND on render (so every step below is idempotent).
 *
 * Media and images load from relative or https URLs only (`http://` is rewritten to `https://`,
 * as `upgrade-insecure-requests` would) – the same rule as the shop's CSP `img-src` / `media-src`.
 *
 * `<style>` sheets are scoped to the custom block (`CUSTOM_HTML_SCOPE`, the class of its wrapper
 * in the shop), always failing closed and never editing serialised CSS as text:
 *  - a sheet with script-like CSS anywhere (also in comments) or that does not parse is dropped;
 *  - comments and nested rules (CSS nesting could escape the prefix) are removed;
 *  - every selector is prefixed (`html`, `body` and `:root` at the start map to the block
 *    itself); a rule whose selector could look outside the block (`:has()`, `:root`/`html`/`body`
 *    inside, combinators inside functional pseudo-classes, `of` in `:nth-*`, sibling combinators
 *    after the block, escapes, `&`) is dropped;
 *  - own `@keyframes` and `@font-face` names are namespaced (`tix-start-…`, uses in sheets and
 *    `style` attributes are rewritten) so they cannot replace the shop's animations and fonts;
 *  - only `@media`, `@supports`, `@container`, `@layer`, `@keyframes`, `@font-face`,
 *    `@starting-style` and `@scope` without a root selector survive.
 * Prefixing is used instead of `@scope (…)`, which is not Baseline widely available yet. The shop
 * renders the block inside a layout- and paint-contained, isolated frame, so `position: fixed`,
 * overflow or a huge `z-index` (also in `style` attributes) stay inside it as well.
 */

/** Class of the element the custom HTML is rendered into (see `start-page.tsx`). */
export const CUSTOM_HTML_SCOPE = '.tix-start-custom';
const NAME_PREFIX = 'tix-start-';

export const CUSTOM_HTML_MAX_LENGTH = 200_000;

const TAGS = [
  'div',
  'section',
  'header',
  'footer',
  'main',
  'article',
  'aside',
  'nav',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'p',
  'span',
  'a',
  'img',
  'picture',
  'source',
  'figure',
  'figcaption',
  'video',
  'audio',
  'ul',
  'ol',
  'li',
  'dl',
  'dt',
  'dd',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'td',
  'th',
  'caption',
  'colgroup',
  'col',
  'blockquote',
  'hr',
  'br',
  'strong',
  'em',
  'b',
  'i',
  'u',
  's',
  'small',
  'sub',
  'sup',
  'mark',
  'code',
  'pre',
  'button',
  'style',
  'details',
  'summary',
];

const COMMON = ['class', 'id', 'style', 'title', 'lang', 'dir', 'role', 'aria-*', 'data-*'];
const BAD_CSS = /@import|expression\s*\(|javascript:|vbscript:|behavior\s*:|-moz-binding/i;
const SAFE_DATA_IMAGE = /^\s*data:image\/(png|jpe?g|gif|webp|avif|bmp|svg\+xml)[;,]/i;
const MEDIA_TAGS = new Set(['img', 'source', 'video', 'audio']);
const upgradeUrl = (url: string) => url.replace(/^(\s*)http:\/\//i, '$1https://');
const upgradeSrcset = (srcset: string) => srcset.replace(/(^|,)(\s*)http:\/\//gi, '$1$2https://');

const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: TAGS,
  allowVulnerableTags: true, // <style> is intended
  allowedAttributes: {
    '*': COMMON,
    a: ['href', 'target', 'rel', 'name', 'download'],
    img: ['src', 'srcset', 'sizes', 'alt', 'width', 'height', 'loading', 'decoding'],
    source: ['src', 'srcset', 'sizes', 'media', 'type', 'width', 'height'],
    video: [
      'src',
      'poster',
      'controls',
      'muted',
      'autoplay',
      'loop',
      'playsinline',
      'preload',
      'width',
      'height',
    ],
    audio: ['src', 'controls', 'muted', 'loop', 'preload'],
    td: ['colspan', 'rowspan'],
    th: ['colspan', 'rowspan', 'scope'],
    col: ['span'],
    colgroup: ['span'],
    ol: ['start', 'type', 'reversed'],
    li: ['value'],
    button: ['type', 'disabled'],
    details: ['open'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  // Same origins as the CSP's img-src / media-src (http:// is upgraded in transformTags).
  allowedSchemesByTag: {
    img: ['https', 'data'],
    source: ['https'],
    video: ['https'],
    audio: ['https'],
  },
  allowedSchemesAppliedToAttributes: ['href', 'src', 'poster', 'cite'],
  allowProtocolRelative: false,
  disallowedTagsMode: 'discard',
  // Contents of these are dropped together with the tag (`style` is allowed, so it stays).
  nonTextTags: ['script', 'style', 'textarea', 'option', 'iframe', 'object', 'embed', 'noscript'],
  transformTags: {
    '*': (tagName, attribs) => {
      const a = { ...attribs };
      if (a.style && BAD_CSS.test(a.style)) delete a.style;
      if (tagName === 'a') {
        if (a.target && a.target !== '_blank' && a.target !== '_self') delete a.target;
        if (a.target === '_blank') a.rel = 'noopener noreferrer';
        else delete a.rel;
      }
      if (MEDIA_TAGS.has(tagName)) {
        if (a.src) a.src = upgradeUrl(a.src);
        if (a.poster) a.poster = upgradeUrl(a.poster);
        if (a.srcset) a.srcset = upgradeSrcset(a.srcset);
      }
      if (tagName === 'img' && a.src && /^\s*data:/i.test(a.src) && !SAFE_DATA_IMAGE.test(a.src))
        delete a.src;
      if (tagName === 'button') a.type = 'button';
      // Autoplay only without sound.
      if ((tagName === 'video' || tagName === 'audio') && 'autoplay' in a && !('muted' in a))
        delete a.autoplay;
      return { tagName, attribs: a };
    },
  },
};

const STYLE_BLOCK = /(<style[^>]*>)([\s\S]*?)(<\/style>)/gi;
const STYLE_ATTR = /\sstyle="([^"]*)"/gi;

/**
 * At-rules kept in custom sheets (lower-case, vendor prefix removed); all others are dropped.
 * `@counter-style`, `@font-feature-values`, `@font-palette-values`, `@property`, `@page`,
 * `@view-transition`, `@import` … define or change document-wide things and are removed.
 */
const ALLOWED_AT_RULES = new Set([
  'media',
  'supports',
  'container',
  'layer',
  'keyframes',
  'font-face',
  'starting-style',
  'scope',
]);
/** At-rules whose child rules are not element selectors (keyframe steps). */
const NON_SELECTOR_AT_RULES = new Set(['keyframes']);
/** Words with a meaning of their own in `animation` / `font`: never used as own names. */
const CSS_KEYWORDS = new Set([
  'none',
  'initial',
  'inherit',
  'unset',
  'revert',
  'revert-layer',
  'default',
  'auto',
  'normal',
  'ease',
  'ease-in',
  'ease-out',
  'ease-in-out',
  'linear',
  'step-start',
  'step-end',
  'infinite',
  'reverse',
  'alternate',
  'alternate-reverse',
  'forwards',
  'backwards',
  'both',
  'running',
  'paused',
  'serif',
  'sans-serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'math',
  'emoji',
  'fangsong',
  'ui-serif',
  'ui-sans-serif',
  'ui-monospace',
  'ui-rounded',
]);
const IDENT = /^-?[a-z_][-\w]*$/i;
const ROOT_TOKEN = /^(?:html|body|:root)(?![-\w(])/i;
/** Functional pseudo-classes / -elements whose argument is a selector. */
const NTH_PSEUDO = /^:(?:nth-child|nth-last-child)$/i;

const atName = (rule: AtRule) => rule.name.toLowerCase().replace(/^-[a-z]+-/, '');
const unquote = (value: string) => value.trim().replace(/^(["'])(.*)\1$/, '$2');

/**
 * Splits off leading `html` / `body` / `:root` and returns the selector relative to the custom
 * block: `html body .x` → `.tix-start-custom .x`, `body.dark p` → `.tix-start-custom.dark p`.
 */
function mapRoot(selector: string): string {
  let rest = selector;
  let sep = ' ';
  let matched = false;
  for (;;) {
    const m = ROOT_TOKEN.exec(rest);
    if (!m) break;
    matched = true;
    rest = rest.slice(m[0].length);
    const ws = /^\s+/.exec(rest);
    sep = ws ? ' ' : '';
    rest = rest.slice(ws?.[0].length ?? 0);
  }
  if (!matched) return `${CUSTOM_HTML_SCOPE} ${selector}`;
  if (!rest) return CUSTOM_HTML_SCOPE;
  if (/^[>+~]/.test(rest)) return `${CUSTOM_HTML_SCOPE} ${rest}`;
  return `${CUSTOM_HTML_SCOPE}${sep}${rest}`;
}

/**
 * Selector parts that could look at (or match) elements outside the block are rejected:
 * backslash escapes, `:has()`, `:root` / `:scope` / `html` / `body` / `&` anywhere, combinators
 * inside functional pseudo-classes (`:is(:root *)`, `:not(header *)`), `of S` in `:nth-*()`,
 * and sibling combinators right after the block itself.
 */
function unsafeSelector(scoped: string): boolean {
  const rest = scoped.slice(CUSTOM_HTML_SCOPE.length);
  if (/[\\&]/.test(scoped)) return true;
  if (/:(?:has|root|scope|host|host-context)(?![-\w])/i.test(rest)) return true;
  if (/(^|[\s>+~,(])(?:html|body)(?![-\w])/i.test(rest)) return true;
  if (/^\s*[+~]/.test(rest)) return true;
  // Arguments of functional pseudos: no combinators, no nested selector lists with `of`.
  let depth = 0;
  let quote = '';
  let bracket = 0;
  const stack: { name: string; start: number }[] = [];
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i]!;
    if (quote) {
      if (c === quote) quote = '';
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '[') bracket++;
    else if (c === ']') bracket = Math.max(0, bracket - 1);
    else if (c === '(' && !bracket) {
      const name = /:{1,2}[-\w]+$/.exec(rest.slice(0, i))?.[0] ?? '';
      stack.push({ name, start: i + 1 });
      depth++;
    } else if (c === ')' && !bracket && depth > 0) {
      depth--;
      const frame = stack.pop()!;
      const inner = rest.slice(frame.start, i);
      if (NTH_PSEUDO.test(frame.name)) {
        if (/\bof\b/i.test(inner)) return true;
        continue;
      }
      // Combinator = whitespace / > + ~ not adjacent to a comma.
      const compact = inner.replace(/\s*,\s*/g, ',').replace(/\[[^\]]*\]|"[^"]*"|'[^']*'/g, '');
      if (/[\s>+~]/.test(compact.trim())) return true;
    }
  }
  return quote !== '' || depth !== 0 || bracket !== 0;
}

/** One selector of a list, limited to the custom block (idempotent); null = not allowed. */
export function scopeCustomSelector(selector: string): string | null {
  const s = selector.trim();
  if (!s) return null;
  const scoped =
    s.startsWith(CUSTOM_HTML_SCOPE) && !/[-\w]/.test(s.charAt(CUSTOM_HTML_SCOPE.length))
      ? s
      : mapRoot(s);
  return unsafeSelector(scoped) ? null : scoped;
}

type Node = { parent?: Container | Root | undefined };

function insideAtRule(node: Node, names: Set<string>): boolean {
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent as Container | undefined) {
    if (p.type === 'atrule' && names.has(atName(p as AtRule))) return true;
  }
  return false;
}

function nestedInRule(node: Node): boolean {
  for (let p = node.parent; p && p.type !== 'root'; p = p.parent as Container | undefined) {
    if (p.type === 'rule') return true;
  }
  return false;
}

/** Own names (keyframes, font faces) → namespaced names; identity once prefixed. */
type Names = { keyframes: Map<string, string>; fonts: Map<string, string> };

const namespaced = (name: string) =>
  name.startsWith(NAME_PREFIX) ? name : `${NAME_PREFIX}${name}`;

function collectNames(roots: Root[]): Names {
  const keyframes = new Map<string, string>();
  const fonts = new Map<string, string>();
  for (const root of roots) {
    root.walkAtRules((rule) => {
      const name = atName(rule);
      if (name === 'keyframes') {
        const kf = unquote(rule.params);
        if (IDENT.test(kf) && !CSS_KEYWORDS.has(kf.toLowerCase()))
          keyframes.set(kf, namespaced(kf));
      } else if (name === 'font-face') {
        rule.walkDecls(/^font-family$/i, (decl) => {
          const family = unquote(decl.value);
          if (/^[-\w ]{1,80}$/.test(family) && !CSS_KEYWORDS.has(family.toLowerCase())) {
            fonts.set(family.toLowerCase(), namespaced(family));
          }
        });
      }
    });
  }
  return { keyframes, fonts };
}

function renameAnimations(value: string, names: Map<string, string>): string {
  return value.replace(/[-\w]+/g, (token) => names.get(token) ?? token);
}

/** `font` / `font-family` value: family names (quoted or not) that are own font faces. */
function renameFonts(value: string, fonts: Map<string, string>): string {
  return value
    .split(',')
    .map((segment) => {
      const m = /^(.*?)(\s*)(?:"([^"]+)"|'([^']+)'|([-\w ]+?))(\s*)$/.exec(segment);
      if (!m) return segment;
      const family = (m[3] ?? m[4] ?? m[5] ?? '').trim();
      // Unquoted in `font`: only the trailing words after size can be the family.
      for (const [own, renamed] of fonts) {
        if (family.toLowerCase() === own) return `${m[1]}${m[2]}"${renamed}"${m[6]}`;
        if (!m[3] && !m[4] && family.toLowerCase().endsWith(` ${own}`)) {
          const keep = family.slice(0, family.length - own.length);
          return `${m[1]}${m[2]}${keep}"${renamed}"${m[6]}`;
        }
      }
      return segment;
    })
    .join(',');
}

/** Scopes one parsed sheet in place; false = drop the whole sheet. */
function scopeSheet(root: Root, names: Names): boolean {
  root.walkComments((comment) => {
    comment.remove();
  });
  // Nested rules (CSS nesting, also via nested at-rules) are relative to their parent and could
  // escape the prefix (`:not(&) input`): fail closed and drop them.
  root.walk((node) => {
    if ((node.type === 'rule' || node.type === 'atrule') && nestedInRule(node)) node.remove();
  });
  root.walkAtRules((rule) => {
    const name = atName(rule);
    // `@scope (sel)` would start a scope anywhere in the document; without a root selector it is
    // limited to the parent of the <style> element, i.e. inside the custom block.
    if (!ALLOWED_AT_RULES.has(name) || (name === 'scope' && rule.params.trim() !== '')) {
      rule.remove();
      return;
    }
    if (name === 'keyframes') {
      const renamed = names.keyframes.get(unquote(rule.params));
      if (renamed) rule.params = renamed;
      else rule.remove();
    } else if (name === 'font-face') {
      let ok = false;
      rule.walkDecls(/^font-family$/i, (decl) => {
        const renamed = names.fonts.get(unquote(decl.value).toLowerCase());
        if (renamed) {
          decl.value = `"${renamed}"`;
          ok = true;
        }
      });
      if (!ok) rule.remove();
    }
  });
  root.walkRules((rule) => {
    if (insideAtRule(rule, NON_SELECTOR_AT_RULES)) return;
    const scoped = rule.selectors.map(scopeCustomSelector);
    if (scoped.some((s) => s === null)) rule.remove();
    else rule.selectors = scoped as string[];
  });
  root.walkDecls((decl) => {
    if (names.keyframes.size && /^(-[a-z]+-)?animation(-name)?$/i.test(decl.prop)) {
      decl.value = renameAnimations(decl.value, names.keyframes);
    }
    if (names.fonts.size && /^(font|font-family)$/i.test(decl.prop)) {
      decl.value = renameFonts(decl.value, names.fonts);
    }
  });
  // Re-check the serialised result as a whole (never edited as text afterwards).
  const css = root.toString();
  return !BAD_CSS.test(css) && !/<\/style|\/\*|<!--|-->/i.test(css);
}

function parseSheet(css: string): Root | null {
  // Fail closed: anything script-like anywhere in the raw sheet (also in comments) drops it.
  if (BAD_CSS.test(css) || /<\/style/i.test(css)) return null;
  try {
    return postcss.parse(css);
  } catch {
    return null;
  }
}

/** Inline `style` attribute: keyframe and font renames (quotes are `&quot;` in the markup). */
function renameInline(style: string, names: Names): string {
  const decoded = style.replace(/&quot;/g, '"');
  const renamed = decoded.replace(
    /((?:-[a-z]+-)?(animation(?:-name)?|font(?:-family)?)\s*:)([^;]*)/gi,
    (_d, prop: string, name: string, value: string) => {
      const lower = name.toLowerCase();
      if (lower.startsWith('animation'))
        return `${prop}${renameAnimations(value, names.keyframes)}`;
      return `${prop}${renameFonts(value, names.fonts)}`;
    },
  );
  return renamed.replace(/"/g, '&quot;');
}

export function sanitizeCustomHtml(html: string | null | undefined): string {
  if (!html) return '';
  const clean = sanitizeHtml(html.slice(0, CUSTOM_HTML_MAX_LENGTH), OPTIONS);
  const sheets = new Map<string, Root | null>();
  for (const m of clean.matchAll(STYLE_BLOCK)) {
    const css = m[2] ?? '';
    if (!sheets.has(css)) sheets.set(css, parseSheet(css));
  }
  // Names may be defined in one sheet and used in another or in a style attribute.
  const names = collectNames([...sheets.values()].filter((r): r is Root => r !== null));
  const scoped = new Map<string, string>();
  for (const [css, root] of sheets) {
    if (root && scopeSheet(root, names)) scoped.set(css, root.toString());
  }
  let out = clean.replace(STYLE_BLOCK, (_m, open: string, css: string, close: string) => {
    const sheet = scoped.get(css)?.trim();
    return sheet ? `${open}${sheet}${close}` : '';
  });
  if (names.keyframes.size || names.fonts.size) {
    out = out.replace(STYLE_ATTR, (_m, style: string) => ` style="${renameInline(style, names)}"`);
  }
  return out.trim();
}
