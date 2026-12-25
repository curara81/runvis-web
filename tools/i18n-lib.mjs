/* Shared helpers for the prerender build step and the content checker.
 *
 * Both of them need the same two things: the six dictionaries as plain
 * objects, and a way to walk the [data-i18n] elements of a page without
 * pulling in an HTML parser. The walker below is deliberately narrow — it only
 * understands the markup this site actually writes — and every assumption it
 * makes is asserted rather than silently worked around, because a build step
 * that quietly mangles one tag is worse than one that stops.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CODES = ['ko', 'en', 'ja', 'es', 'zh', 'de'];
export const PAGES = ['index.html', 'run.html', 'how-it-works.html', 'features.html', 'privacy.html', 'terms.html', 'about.html'];

/** Where the five pages are AUTHORED. Until 2026-09-06 they were authored at
 *  the root and the root was also what Korean readers were served, so the one
 *  market the app launches in first was the only one that got the unstripped
 *  file: 60,429 B gzipped against 31,532 B for /en/, and the gap grew every
 *  round because every new comment landed here (2026-09-06 라운드 16, -1.3 and
 *  a [회귀] of 라운드 15's -1.5). Splitting source from build makes Korean the
 *  sixth output of the same pipeline instead of the exception to it — the
 *  comments stay in src/, where the next reader of the markup wants them, and
 *  stripCss/stripJs reach the Korean root for the first time.
 *
 *  Edit src/. Never edit the built copies: every one of them opens with a
 *  banner naming its source, and check-content [5] regenerates and compares. */
export const SRC = path.resolve(ROOT, 'src');

/** Where a page is authored (always src/) and where a language's copy is
 *  written (the root for Korean, /<code>/ for the other five). */
export const srcPath = (page) => path.join(SRC, page);
export const outPath = (code, page) => path.join(ROOT, code === 'ko' ? '' : code, page);

/** <html lang> / og:locale / JSON-LD inLanguage per code. */
export const HTML_LANG = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hant', de: 'de' };

/** hreflang tag per code — the same six the pages' <head> declares, plus the
 *  x-default that points at Korean. Identical to HTML_LANG today; kept apart
 *  because one is a document attribute and the other an alternate-link tag,
 *  and they are free to diverge (zh-Hant-TW, en-GB …). */
export const HREFLANG = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hant', de: 'de' };
export const OG_LOCALE = { ko: 'ko_KR', en: 'en_US', ja: 'ja_JP', es: 'es_ES', zh: 'zh_TW', de: 'de_DE' };

/** The device frames that exist per language (i18n.js SHOTS, kept in step).
 *  Five iPhone + four Apple Watch on the page (six were captured; the evidence
 *  and start frames left the landing page on 2026-10-03, their files stay in
 *  assets/). The watch set stopped being Korean-only once
 *  tools/_docs/watch-capture.md's procedure was proven to work. */
export const SHOTS = new Set([
  'framed-phone-dash', 'framed-phone-detail', 'framed-phone-glance',
  'framed-phone-plan', 'framed-phone-race',
  'framed-watch-hero',
  'framed-watch-pace', 'framed-watch-hr', 'framed-watch-map',
  // 2026-12-18: 아이폰 설정의 '워치 시작 화면' · 워치 준비 완료 화면의 목표 고르기
  'framed-phone-startscreen', 'framed-watch-goal',
]);

/** Markets whose hero loop has its own runner (assets/hero-loop.<code>.mp4/.webm
 *  and hero-poster.<code>.jpg/.webp). Since 2026-09-27 the English, Spanish and
 *  German pages show a runner who looks like their market; ko/ja/zh share the
 *  base files, whose runner is Korean. i18n.js HERO_LANGS is the runtime copy. */
export const HERO_LANGS = new Set(['en', 'es', 'de']);
export const HERO_FILES = ['hero-loop.webm', 'hero-loop.mp4', 'hero-poster.jpg', 'hero-poster.webp'];

/** Elements that never have content, so never carry translatable inner text. */
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input',
  'link', 'meta', 'param', 'source', 'track', 'wbr']);

/** Load t-<code>.js the way the browser does, into a plain object. */
export function loadDicts() {
  const sandbox = { window: {} };
  sandbox.window.RunvisOnDict = () => {};
  vm.createContext(sandbox);
  for (const code of CODES) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, `t-${code}.js`), 'utf8'), sandbox);
  }
  const dicts = sandbox.window.RUNVIS_I18N;
  for (const code of CODES) if (!dicts[code]) throw new Error(`dictionary missing: ${code}`);
  return dicts;
}

/** Strip tags and collapse whitespace — the same `plain()` i18n.js uses. */
export function plain(html) {
  return String(html).replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').trim();
}

/** Escape for an attribute value written with double quotes. */
export function attrEscape(v) {
  return String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
}

/**
 * Byte ranges of <script>…</script> and <style>…</style> bodies. The page's own
 * boot code contains the literal `'[data-i18n="'+k+'"]'`, so a scan that did
 * not skip script bodies would try to translate a selector.
 */
function codeRanges(html) {
  const ranges = [];
  for (const tag of ['script', 'style']) {
    const open = '<' + tag, close = '</' + tag;
    let i = html.indexOf(open);
    while (i >= 0) {
      const bodyStart = html.indexOf('>', i);
      const bodyEnd = html.indexOf(close, bodyStart);
      if (bodyStart < 0 || bodyEnd < 0) break;
      ranges.push([bodyStart, bodyEnd]);
      i = html.indexOf(open, bodyEnd);
    }
  }
  return ranges;
}
const inRanges = (ranges, at) => ranges.some(([a, b]) => at > a && at < b);

/**
 * Every [data-i18n] element in `html`, as {key, tag, innerStart, innerEnd}.
 * innerStart/innerEnd bound the element's content, which is what i18n.js
 * overwrites with innerHTML at runtime.
 */
export function findI18nElements(html) {
  const out = [];
  const skip = codeRanges(html);
  const marker = 'data-i18n="';
  for (let at = html.indexOf(marker); at >= 0; at = html.indexOf(marker, at + 1)) {
    if (inRanges(skip, at)) continue;
    // `data-i18n-attr="` also starts with `data-i18n` but not with `data-i18n="`.
    const keyEnd = html.indexOf('"', at + marker.length);
    if (keyEnd < 0) throw new Error('unterminated data-i18n at ' + at);
    const key = html.slice(at + marker.length, keyEnd);
    const tagStart = html.lastIndexOf('<', at);
    if (tagStart < 0) throw new Error('no tag start for ' + key);
    const nameMatch = /^<([a-zA-Z][a-zA-Z0-9]*)/.exec(html.slice(tagStart, tagStart + 24));
    if (!nameMatch) throw new Error('no tag name for ' + key);
    const tag = nameMatch[1].toLowerCase();
    const openEnd = html.indexOf('>', keyEnd);
    if (openEnd < 0) throw new Error('unterminated open tag for ' + key);
    if (VOID.has(tag)) continue;                       // nothing to translate inside
    // Matching close tag, counting nested elements of the SAME name only.
    let depth = 1, i = openEnd + 1, innerEnd = -1;
    const open = '<' + tag, close = '</' + tag;
    while (i < html.length) {
      const nO = html.indexOf(open, i), nC = html.indexOf(close, i);
      if (nC < 0) break;
      if (nO >= 0 && nO < nC) { depth++; i = nO + open.length; continue; }
      depth--;
      if (depth === 0) { innerEnd = nC; break; }
      i = nC + close.length;
    }
    if (innerEnd < 0) throw new Error('no closing </' + tag + '> for ' + key);
    out.push({ key, tag, innerStart: openEnd + 1, innerEnd });
  }
  return out;
}

/** Every data-i18n-attr binding, as {attr, key, valueStart, valueEnd}. */
export function findI18nAttrs(html) {
  const out = [];
  const skip = codeRanges(html);
  const marker = 'data-i18n-attr="';
  for (let at = html.indexOf(marker); at >= 0; at = html.indexOf(marker, at + 1)) {
    if (inRanges(skip, at)) continue;
    const end = html.indexOf('"', at + marker.length);
    const spec = html.slice(at + marker.length, end);
    const tagStart = html.lastIndexOf('<', at);
    const openEnd = html.indexOf('>', end);
    for (const pair of spec.split(',')) {
      const bits = pair.split(':');
      if (bits.length !== 2) continue;
      const attr = bits[0].trim(), key = bits[1].trim();
      // Locate that attribute inside this one open tag.
      const openTag = html.slice(tagStart, openEnd);
      const m = new RegExp('\\b' + attr.replace(/[^\w-]/g, '') + '="').exec(openTag);
      if (!m) continue;
      const vs = tagStart + m.index + m[0].length;
      const ve = html.indexOf('"', vs);
      out.push({ attr, key, valueStart: vs, valueEnd: ve });
    }
  }
  return out;
}

/** Apply a list of {start,end,text} edits to `html`, right to left. */
export function spliceAll(html, edits) {
  const sorted = [...edits].sort((a, b) => b.start - a.start);
  let out = html;
  for (const e of sorted) out = out.slice(0, e.start) + e.text + out.slice(e.end);
  return out;
}

/** The FAQPage JSON-LD this page should be carrying, for one language. */
// The numbers are keys, not positions: q4, q5, q7 and q10 were removed on
// 2026-10-03 and the survivors kept their keys (renumbering would have
// rewritten six dictionaries and every check that names one). So walk the
// slots and take the ones that exist — a question without its answer, or the
// reverse, is still an error. check-content [2] holds the six key sets equal,
// so a slot cannot exist in one language and not another.
export function faqLd(dict, code, max = 20) {
  const items = [];
  for (let i = 1; i <= max; i++) {
    const q = dict['n.faq.q' + i], a = dict['n.faq.a' + i];
    if (!q && !a) continue;
    if (!q || !a) throw new Error(`FAQ ${code}: n.faq.q${i}/a${i} — one without the other`);
    items.push({ '@type': 'Question', name: plain(q), acceptedAnswer: { '@type': 'Answer', text: plain(a) } });
  }
  if (!items.length) throw new Error(`FAQ ${code}: no n.faq.q*/a* pairs`);
  return { '@context': 'https://schema.org', '@type': 'FAQPage', inLanguage: HTML_LANG[code], mainEntity: items };
}

/**
 * The SoftwareApplication JSON-LD, for one language. Prices stay in KRW and
 * now say so structurally: `eligibleRegion: KR`. Korea is the launch store and
 * the only one whose prices are decided, so a German-language page publishing
 * three bare KRW Offers was telling a search engine that a Berlin reader pays
 * ₩1,900 — a number Apple will not charge them. The region makes the offer
 * true where it is true. The other stores get their own Offers when App Store
 * Connect has them; nothing here is converted from an exchange rate.
 */
export function appLd(dict, code) {
  // Each language's OWN home, the way pageLd already did it. This said
  // `https://runvis.app/` in all six, so /de/index.html published a
  // SoftwareApplication whose url disagreed with its own rel=canonical and
  // og:url two lines above (2026-09-06 라운드 16, -0.9). The image and the
  // screenshot beside it had been split by language for two rounds; only the
  // address was missed. [29] compares the two AS THEY SIT IN THE FILE, because
  // [4] re-runs this same function and can therefore only see self-consistency.
  const home = `https://runvis.app${code === 'ko' ? '/' : `/${code}/`}`;
  return {
    '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Runvis',
    applicationCategory: 'HealthApplication', operatingSystem: 'watchOS, iOS',
    inLanguage: HTML_LANG[code], url: home,
    description: plain(dict['meta.desc'] || ''),
    // The share card and this market's own home screenshot, so a rich result
    // has a picture that is not the Korean build. Both are language-suffixed
    // the same way: the six cards are drawn by tools/og_cards.py out of the six
    // n.hero.h1 values, so a rich result and a link preview say what this
    // market's page says (2026-09-06 라운드 14, -0.3).
    image: `https://runvis.app/assets/og-card${code === 'ko' ? '' : '.' + code}.png`,
    screenshot: `https://runvis.app/assets/framed-phone-dash${code === 'ko' ? '' : '.' + code}.png`,
    author: { '@type': 'Organization', name: 'Runvis', url: home },
    // NO `offers`. There were three, at ₩1,900 / ₩15,000 / ₩39,000, marked
    // `availability: PreOrder`. PreOrder is a promise that the thing can be
    // ordered NOW and delivered later, and nothing on this site can be
    // ordered: the only control on the page is an email field, there is no App
    // Store listing, no TestFlight public link and no announced date. So a
    // reader who saw three prices in a search result and clicked arrived at a
    // form (2026-09-06 라운드 16, -1). Structured data is the one part of the
    // page a reader acts on before reading it, which makes it the worst place
    // to state an offer that does not exist.
    //
    // What brings it back, and only then: an App Store product URL. On launch
    // day, restore an Offer per plan with `price`, `priceCurrency: 'KRW'`,
    // `eligibleRegion` Korea (the only store whose prices are decided),
    // `availability: 'https://schema.org/InStock'` and `url` set to that
    // listing — the `url` is the part that was missing, not the availability
    // value. The prices themselves are already checked against six
    // dictionaries by [14] and against each market's own size by [22]; they do
    // not need a second home here to stay honest.
  };
}

/** Which dictionary keys carry the name and description of each sub-page. */
export const PAGE_META = {
  'run.html': { title: 'r1', desc: 'r2' },
  'how-it-works.html': { title: 'hw.meta.title', desc: 'hw.meta.desc' },
  'features.html': { title: 'fe.meta.title', desc: 'fe.meta.desc' },
  'privacy.html': { title: 'pv.meta.title', desc: 'pv.meta.desc' },
  'terms.html': { title: 'tm.meta.title', desc: 'tm.meta.desc' },
  'about.html': { title: 'ab.meta.title', desc: 'ab.meta.desc' },
};

/**
 * WebPage + BreadcrumbList for run.html / privacy.html / terms.html. Those
 * three carried no structured data at all in any of the six languages, so a
 * crawler had a title and nothing that said where the page sits or what site
 * it belongs to. index.html keeps its SoftwareApplication and FAQPage instead
 * — returns null for it, and for anything else.
 */
export function pageLd(dict, code, page) {
  const meta = PAGE_META[page];
  if (!meta) return null;
  const home = `https://runvis.app${code === 'ko' ? '/' : `/${code}/`}`;
  const self = `${home}${page}`;
  const name = plain(dict[meta.title] || '');
  return {
    '@context': 'https://schema.org', '@type': 'WebPage',
    name, description: plain(dict[meta.desc] || ''),
    inLanguage: HTML_LANG[code], url: self,
    isPartOf: { '@type': 'WebSite', name: 'Runvis', url: home },
    breadcrumb: {
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Runvis', item: home },
        { '@type': 'ListItem', position: 2, name, item: self },
      ],
    },
  };
}

/** Read the JSON out of <script id="..." type="application/ld+json">. */
export function readLd(html, id) {
  const open = `<script id="${id}" type="application/ld+json">`;
  const i = html.indexOf(open);
  if (i < 0) return null;
  const j = html.indexOf('</script>', i);
  return { start: i + open.length, end: j, json: html.slice(i + open.length, j).trim() };
}
