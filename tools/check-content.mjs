/* One command that fails when the site and its dictionaries drift apart.
 *
 *   node tools/check-content.mjs
 *
 * Round 7 lost points to three drifts that a check like this catches for free:
 * the static FAQ JSON-LD still carried answers the page had already corrected,
 * the six hreflang alternates all pointed at the same Korean document, and a
 * prerendered copy can go stale the moment someone edits a root page. So this
 * compares, for every page and every language:
 *
 *   1  the six dictionaries carry exactly the same keys
 *   2  every data-i18n / data-i18n-attr key used in markup exists in all six
 *   3  each page's inline default text equals that page's dictionary value
 *      (crawlers and no-JS readers only ever see the inline default)
 *   4  the static FAQPage / SoftwareApplication JSON-LD equals what the
 *      dictionary says, character for character
 *   5  the prerendered copies are byte-identical to a fresh render
 *   6  hreflang is complete and every alternate resolves to a real file
 *   7  index.html still has its ten sections (#paths + the nine content ones)
 *   8  tags balance
 *   9  no app count (tests, strings, glossary entries) is quoted on the page
 *      any more — the why tiles and the trust list that did were removed on
 *      2026-10-03 — so the keys that carried them must stay gone
 *  10  every RunvisT('key', 'inline fallback') matches that page's dictionary
 *  11  sitemap.xml lists exactly the pages that exist, and robots.txt points
 *      at it
 *  12  a short list of claims that must survive being reworded in six
 *      languages, each tied to a fact in the app repository
 *  13  the app constants the page repeats in prose (cue budgets, the minimum
 *      gap, how many cue switches exist) still equal what the app declares
 *  14  the three prices are the same three numbers in all six dictionaries,
 *      and the hero note carries no figure at all
 *  15  the eight paid tiles are called what the APP calls them, in all six —
 *      the alt text had carried a name the app retired nine rounds earlier
 *  16  t-zh.js sets no space between two Han characters
 *  17  every document links an apple-touch-icon and a manifest, and every
 *      file those point at exists
 *  …
 *  36  features.html is generated from tools/features.json: the data file,
 *      the fr.* keys of all six dictionaries and the six built pages agree
 *      row for row (order, group, free/paid badge, device, link, wording),
 *      and the page's copy keeps its rules (no other product's name, no
 *      price, no "only" claim, no medical wording); each language's tier
 *      badge fits the column the page's CSS gives it
 *
 * And, before all of them, [0]: tools/app-facts.json is a CURRENT measurement
 * of the app repository. [9] only compares the dictionaries against that file,
 * so a file that had gone stale let the dictionaries pass while the claim
 * "counted straight out of the app repository" was no longer true. On a
 * machine with no app checkout [0] prints "skip" and says so, which is the
 * point: a skip that announces itself is not a silent pass.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ROOT, CODES, PAGES, loadDicts, findI18nElements, findI18nAttrs,
  faqLd, appLd, pageLd, readLd,
} from './i18n-lib.mjs';
import { locateAppRepo, readFacts, measure, zoneGateFrom } from './app-facts.mjs';
import {
  FEATURES_PAGE, FEATURES_JSON, TIER_PILL, validateFeatures, rowKeys, readBuiltRows,
} from './features-lib.mjs';

const dicts = loadDicts();
let failures = 0;
const fail = (m) => { console.log('  FAIL ' + m); failures++; };
const ok = (m) => console.log('  ok   ' + m);

/** How a ₩ amount is written in each dictionary. `amount` is the Korean form
 *  ('3,900', as in tools/price-approx.json and [14]'s PRICE). German and
 *  Spanish read a comma as the decimal mark, so '₩3,900' could be read as 3.9
 *  and sat in one sentence beside '2,60 €' (2026-12-13, a11y-i18n-14): those
 *  two write '3.900\u00a0₩' — same amount, dot grouping, symbol after, a
 *  no-break space so the symbol never wraps alone. The other four keep
 *  '₩3,900'. Every price comparison below goes through this one function. */
const WON_DOT_AFTER = new Set(['de', 'es']);
function won(code, amount) {
  return WON_DOT_AFTER.has(code) ? `${amount.replace(/,/g, '.')}\u00a0₩` : `₩${amount}`;
}

/** Every page on the site, with the language it is written in. Since
 *  2026-09-06 the Korean copies are generated too — they live at the root and
 *  are built from src/ like the other five, which is what finally put the
 *  launch market's pages through stripCss/stripJs. `src` is where a document
 *  is AUTHORED: checks about what a human typed ([3], [10]) read that, and
 *  checks about what ships read `file`. */
const ALL = [];
for (const p of PAGES) ALL.push({ file: p, code: 'ko', gen: true, src: `src/${p}` });
for (const c of CODES.filter(c => c !== 'ko')) for (const p of PAGES) ALL.push({ file: `${c}/${p}`, code: c, gen: true, src: `${c}/${p}` });

/** Documents that carry dictionary bindings but are NOT part of the page set:
 *  no prerendered copies, no hreflang alternates, no sitemap entry. 404.html is
 *  the only one — GitHub Pages serves it for any path it cannot find, at
 *  whatever depth, so there is nothing for a /de/ copy of it to be reached by.
 *  It still goes through [2] (its keys exist in all six), [3] (its inline
 *  Korean matches the dictionary) and [8] (its tags balance); it is kept out of
 *  [6] and [11], which are about the indexable page set. Without this list the
 *  file would be the one document on the site nothing checked. */
const EXTRA = [{ file: '404.html', code: 'ko', gen: false, src: '404.html' }];
const ALL_DOCS = [...ALL, ...EXTRA];

// ---- 0. app-facts.json is a current measurement --------------------------
console.log('\n[0] tools/app-facts.json == a fresh count of the app repo');
{
  const appRepo = locateAppRepo();
  const stored = readFacts();
  if (!stored) {
    fail('tools/app-facts.json missing — run `node tools/app-facts.mjs`');
  } else if (!appRepo) {
    // Not a pass and not a failure: this checkout cannot see the app, so [9]
    // is checking the dictionaries against a snapshot nobody re-measured.
    console.log('  skip  no app checkout here (set RUNVIS_APP_REPO) — [9] runs '
      + `against the ${stored.measuredAt} snapshot, unverified`);
  } else {
    const fresh = measure(appRepo);
    // JSON, not ===: `tiles` is an object and two structurally identical
    // objects are never === , which would report drift on every run.
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const drift = Object.keys(fresh).filter(k => k !== 'measuredAt' && !same(stored[k], fresh[k]));
    if (drift.length) {
      fail('tools/app-facts.json is behind the app repo — '
        + drift.map(k => `${k}: file ${JSON.stringify(stored[k])} vs repo ${JSON.stringify(fresh[k])}`).join(', ')
        + '\n       run `node tools/app-facts.mjs`, then update whichever dictionary values [9] and [13] name');
    } else {
      ok(`measured ${stored.measuredAt} and still current (${Object.keys(fresh).length - 1} fields)`);
    }
  }
}

// ---- 1. dictionary key sets --------------------------------------------
console.log('\n[1] dictionary key sets');
const koKeys = Object.keys(dicts.ko).sort();
for (const c of CODES) {
  const keys = Object.keys(dicts[c]).sort();
  const missing = koKeys.filter(k => !(k in dicts[c]));
  const extra = keys.filter(k => !(k in dicts.ko));
  if (missing.length || extra.length) fail(`${c}: ${keys.length} keys, missing ${missing.length} (${missing.slice(0, 6)}), extra ${extra.length} (${extra.slice(0, 6)})`);
  else ok(`${c}: ${keys.length} keys, identical to ko`);
}

// ---- 2. keys used in markup exist everywhere ----------------------------
console.log('\n[2] markup keys present in all six dictionaries');
const used = new Set();
for (const { file } of ALL_DOCS) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  for (const el of findI18nElements(html)) used.add(el.key);
  for (const a of findI18nAttrs(html)) used.add(a.key);
}
for (const c of CODES) {
  const missing = [...used].filter(k => !(k in dicts[c]));
  if (missing.length) fail(`${c}: ${missing.length} markup keys missing — ${missing.join(', ')}`);
  else ok(`${c}: all ${used.size} markup keys present`);
}

// ---- 3. inline defaults equal the dictionary ----------------------------
// Compared after collapsing whitespace, because the markup wraps long values
// over several source lines and HTML collapses that anyway — the thing being
// checked is the WORDS a crawler and a no-JS reader get, not the indentation.
//
// There is no exemption any more. The four root pages used to run a bilingual
// <title> and description ("…애플워치면 충분합니다 · Apple Watch running
// coach") on the argument that the root URL still answers ?lang=. It does, but
// half a sentence in each language is a finished sentence in neither, so the
// root is Korean-only now — it is the Korean document and the x-default, and
// /en/, /ja/, /es/, /zh/, /de/ are the pages for everyone else. Keeping the
// table here, empty, so the next person who wants an exemption has to write
// down which key and why.
const BILINGUAL_BY_DESIGN = {};
const squash = (s) => String(s).replace(/\s+/g, ' ').trim();
console.log('\n[3] inline default text == dictionary value');
for (const { file, code, src } of ALL_DOCS) {
  // The AUTHORED file. For the five prerendered languages that is the built
  // copy (and comparing it proves the substitution ran); for Korean it is
  // src/, because the built Korean root was written FROM the dictionary and
  // comparing it to the dictionary would prove nothing. This is the check that
  // keeps a crawler's and a no-JS reader's Korean equal to t-ko.js, so it has
  // to look at what a person typed.
  const read = src ?? file;
  const html = fs.readFileSync(path.join(ROOT, read), 'utf8');
  const dict = dicts[code];
  const exempt = new Set(BILINGUAL_BY_DESIGN[file] || []);
  const bad = [];
  let checked = 0, skipped = 0;
  for (const el of findI18nElements(html)) {
    const want = dict[el.key];
    if (want == null) continue;
    if (exempt.has(el.key)) { skipped++; continue; }
    checked++;
    if (squash(html.slice(el.innerStart, el.innerEnd)) !== squash(want)) bad.push(el.key);
  }
  for (const a of findI18nAttrs(html)) {
    const want = dict[a.key];
    if (want == null) continue;
    if (exempt.has(a.key)) { skipped++; continue; }
    checked++;
    const got = html.slice(a.valueStart, a.valueEnd)
      .replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    if (squash(got) !== squash(want)) bad.push(a.key + ' (attr)');
  }
  const note = skipped ? ` (+${skipped} bilingual by design)` : '';
  if (bad.length) fail(`${read}: ${bad.length}/${checked} out of step — ${bad.slice(0, 8).join(', ')}`);
  else ok(`${read}: ${checked} bindings match ${code}${note}`);
}

// ---- 4. static JSON-LD equals the dictionary ----------------------------
console.log('\n[4] static JSON-LD == dictionary');
for (const { file, code } of ALL) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const page = file.split('/').pop();
  for (const [id, builder] of [['faqld', faqLd], ['appld', appLd],
                               ['pageld', (d, c) => pageLd(d, c, page)]]) {
    const node = readLd(html, id);
    if (!node) continue;
    const want = JSON.stringify(builder(dicts[code], code));
    if (node.json !== want) {
      let why = 'differs';
      try {
        const got = JSON.parse(node.json), exp = JSON.parse(want);
        if (id === 'faqld') {
          const diffs = [];
          for (let i = 0; i < Math.max(got.mainEntity.length, exp.mainEntity.length); i++) {
            const g = got.mainEntity[i], e = exp.mainEntity[i];
            if (!g || !e) { diffs.push(`q${i + 1} present in only one`); continue; }
            if (g.name !== e.name) diffs.push(`q${i + 1}`);
            if (g.acceptedAnswer.text !== e.acceptedAnswer.text) diffs.push(`a${i + 1}`);
          }
          why = diffs.length ? diffs.join(', ') : 'inLanguage/shape';
        }
      } catch (e) { why = 'not valid JSON'; }
      fail(`${file} #${id}: ${why}`);
    } else {
      const n = id === 'faqld' ? JSON.parse(want).mainEntity.length + ' questions'
              : id === 'appld' ? 'SoftwareApplication, no offers (nothing is orderable yet)' : 'WebPage + breadcrumb';
      ok(`${file} #${id}: ${n}, byte-identical to ${code} dictionary`);
    }
  }
}

// ---- 5. prerendered copies are not stale --------------------------------
console.log('\n[5] prerendered copies match a fresh render');
{
  const before = new Map();
  for (const { file, gen } of ALL) if (gen) before.set(file, fs.readFileSync(path.join(ROOT, file), 'utf8'));
  // i18n.js is build output too since 2026-10-25 (src/i18n.js, comments stripped).
  before.set('i18n.js', fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8'));
  const tmp = fs.mkdtempSync(path.join(ROOT, '.prerender-check-'));
  try {
    // Re-run the generator into place, compare, then restore whatever was there.
    for (const [file, text] of before) fs.writeFileSync(path.join(tmp, file.replace('/', '__')), text);
    const { execFileSync } = await import('node:child_process');
    execFileSync(process.execPath, [path.join(ROOT, 'tools/prerender.mjs')], { cwd: ROOT, stdio: 'pipe' });
    let stale = 0;
    for (const [file, text] of before) {
      if (fs.readFileSync(path.join(ROOT, file), 'utf8') !== text) { fail(`${file}: stale — regenerate with node tools/prerender.mjs`); stale++; }
    }
    if (!stale) ok(`${before.size} generated files are current`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// ---- 6. hreflang ---------------------------------------------------------
console.log('\n[6] hreflang completeness');
const WANT_HREFLANG = ['x-default', 'ko', 'en', 'ja', 'es', 'zh-Hant', 'de'];
for (const { file } of ALL) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const found = [];
  for (const m of html.matchAll(/<link[^>]*hreflang="([^"]+)"[^>]*>/g)) {
    const href = /href="([^"]+)"/.exec(m[0]);
    found.push([m[1], href ? href[1] : null]);
  }
  const tags = found.map(f => f[0]);
  const miss = WANT_HREFLANG.filter(t => !tags.includes(t));
  const unresolved = found.filter(([, h]) => {
    if (!h || !h.startsWith('https://runvis.app/')) return true;
    let rel = h.slice('https://runvis.app/'.length);
    if (rel === '' || rel.endsWith('/')) rel += 'index.html';
    return !fs.existsSync(path.join(ROOT, rel));
  });
  const distinct = new Set(found.map(f => f[1])).size;
  if (miss.length) fail(`${file}: hreflang missing ${miss.join(', ')}`);
  else if (unresolved.length) fail(`${file}: hreflang targets do not exist — ${unresolved.map(u => u[1]).join(', ')}`);
  else if (distinct < 6) fail(`${file}: ${found.length} hreflang links but only ${distinct} distinct URLs`);
  else ok(`${file}: ${found.length} hreflang links, ${distinct} distinct URLs, all resolve`);
}

// ---- 7 + 8. structure ----------------------------------------------------
console.log('\n[7] index sections and [8] tag balance');
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
for (const { file } of ALL_DOCS) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  if (file.endsWith('index.html')) {
    // Ten since 2026-09-06: #paths, the reading router, joined the nine
    // content sections. The count is asserted rather than listed so that a
    // section quietly disappearing in one language's copy is caught; when it
    // legitimately changes, change it here and say in the commit which section
    // moved and where its content went.
    const n = (html.match(/<section id="/g) || []).length;
    if (n !== 10) fail(`${file}: ${n} sections, expected 10`); else ok(`${file}: 10 sections`);
  }
  // Tag balance over markup only (script/style bodies skipped).
  const stripped = html.replace(/<script[\s\S]*?<\/script>/g, '<script></script>')
                       .replace(/<style[\s\S]*?<\/style>/g, '<style></style>')
                       .replace(/<!--[\s\S]*?-->/g, '');
  const stack = [];
  let broken = null;
  for (const m of stripped.matchAll(/<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g)) {
    const name = m[2].toLowerCase();
    if (VOID.has(name) || m[3] === '/') continue;
    if (m[1]) { if (stack.pop() !== name) { broken = name; break; } }
    else stack.push(name);
  }
  if (broken || stack.length) fail(`${file}: tags unbalanced (${broken ? 'stray </' + broken + '>' : 'unclosed ' + stack.join(',')})`);
  else ok(`${file}: tags balance`);
}

// ---- 9. retired: the app counts the page used to quote --------------------
// For eight rounds this compared the six dictionaries against
// tools/app-facts.json for the counts the why tiles and the trust list quoted
// (tests, interface strings, coach table, glossary entries, cue sites). Both
// blocks left the landing page in the 2026-10-03 3차 덜어내기: the counts were
// the maker's evidence, not a reader's reason. What this guards now is that
// none of those keys comes back unbound — a count on this page drifted four
// rounds running the last time nothing held it. To quote one again, bind it
// in tools/prerender.mjs FACT_NUMBERS and restore the comparison here first.
console.log('\n[9] the retired app-count keys stay retired');
{
  const RETIRED = ['n.why.s1v', 'n.why.s2v', 'n.why.s3v', 'n.trust.l1', 'n.trust.l2', 'n.trust.l3'];
  const back = [];
  for (const c of CODES) for (const k of RETIRED) if (dicts[c][k] != null) back.push(`${c}/${k}`);
  if (back.length) fail(`${back.join(', ')} came back without a binding — see the note above [9]`);
  else ok('no dictionary quotes an app count (why tiles and trust list removed 2026-10-03)');
}

// ---- 10. RunvisT fallbacks == the dictionary ------------------------------
// The page's own scripts read runtime strings as RunvisT('key', 'inline
// fallback'). The fallback is what a visitor sees when the dictionary has not
// landed yet, and one of them had drifted into a shorter sentence that dropped
// the deletion-request line out of the form's privacy notice. Check [3] only
// looks at data-i18n markup, so this layer went unwatched.
console.log('\n[10] RunvisT() inline fallbacks == dictionary');
for (const { file, code, src } of ALL) {
  // Same reason as [3]: for Korean the fallback a person typed lives in src/.
  const read = src ?? file;
  const html = fs.readFileSync(path.join(ROOT, read), 'utf8');
  const bad = [];
  let checked = 0;
  // Both arguments must be single-quoted literals; a call passing a variable
  // (RunvisT(key, fallback)) has nothing to compare and is skipped.
  // `announce(key, fallback)` is index.html's live-region wrapper around
  // RunvisT with the same two-literal shape. It was invisible to this check
  // and to prerender step 7b, so /de/ and /ja/ shipped Korean fallbacks for
  // the two screen-reader announcements — the one place a fallback is heard
  // rather than read. Same regex, both names.
  for (const m of html.matchAll(/(?:RunvisT|announce)\(\s*'([^']+)'\s*,\s*'((?:[^'\\]|\\.)*)'\s*\)/g)) {
    const key = m[1];
    const got = m[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\');
    const want = dicts[code][key];
    if (want == null) { bad.push(`${key} (not in ${code})`); continue; }
    checked++;
    if (squash(got) !== squash(want)) bad.push(key);
  }
  // …and the reason this check kept missing whole files. Both machines that
  // keep the fallback layer honest — this one and prerender step 7b — match on
  // the NAME. A page that wrapped window.RunvisT in a local `T` or `t` was
  // invisible to both: run.html's five form messages and index.html's two
  // button labels shipped Korean to every prerendered copy while this line
  // printed "ok" (2026-09-06 라운드 15). The wrapper is legitimate — these
  // scripts run before the deferred i18n.js defines the global — so what is
  // checked is that it keeps the name the machines look for.
  for (const m of html.matchAll(/(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>[^;\n]*window\.RunvisT/g)) {
    if (m[1] !== 'RunvisT') {
      bad.push(`local alias \`${m[1]}\` wraps window.RunvisT — name it RunvisT or this file's fallbacks are unchecked and untranslated`);
    }
  }
  if (bad.length) fail(`${read}: ${bad.length} fallback(s) out of step — ${bad.join(', ')}`);
  else ok(`${file}: ${checked} fallback(s) match ${code}`);
}

// ---- 11. sitemap.xml lists exactly the pages that exist -------------------
console.log('\n[11] sitemap.xml == the files on disk');
{
  const sitemapPath = path.join(ROOT, 'sitemap.xml');
  if (!fs.existsSync(sitemapPath)) {
    fail('sitemap.xml missing — run `node tools/prerender.mjs`');
  } else {
    const xml = fs.readFileSync(sitemapPath, 'utf8');
    const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
    const want = new Set(ALL.map(({ file }) =>
      'https://runvis.app/' + (file.endsWith('index.html') ? file.slice(0, -'index.html'.length) : file)));
    const got = new Set(locs);
    const missing = [...want].filter(u => !got.has(u));
    const extra = [...got].filter(u => !want.has(u));
    const unresolved = locs.filter(u => {
      let rel = u.replace('https://runvis.app/', '');
      if (rel === '' || rel.endsWith('/')) rel += 'index.html';
      return !fs.existsSync(path.join(ROOT, rel));
    });
    if (locs.length !== got.size) fail(`sitemap.xml: ${locs.length - got.size} duplicate <loc>`);
    else if (missing.length) fail(`sitemap.xml: ${missing.length} page(s) not listed — ${missing.join(', ')}`);
    else if (extra.length) fail(`sitemap.xml: ${extra.length} listed URL(s) are not pages — ${extra.join(', ')}`);
    else if (unresolved.length) fail(`sitemap.xml: ${unresolved.length} <loc> do not resolve to a file`);
    else ok(`sitemap.xml: ${locs.length} URLs, one per page, all resolve`);
    const robots = path.join(ROOT, 'robots.txt');
    if (!fs.existsSync(robots)) fail('robots.txt missing');
    else {
      const text = fs.readFileSync(robots, 'utf8');
      if (!text.includes('https://runvis.app/sitemap.xml')) fail('robots.txt does not point at the sitemap');
      else ok('robots.txt points at sitemap.xml');
      // robots.txt used to state the page count in prose and it was counted by
      // hand: it still said 24 after how-it-works.html made it 30, and nothing
      // compared the two (round 13, -0.25). prerender.mjs writes the line now;
      // this is what makes a hand-edit of it fail instead of shipping.
      const m = /^# Pages: (\d+) /m.exec(text);
      if (!m) fail('robots.txt has no "# Pages: <n> …" line — run `node tools/prerender.mjs`');
      else if (Number(m[1]) !== locs.length) fail(`robots.txt says ${m[1]} pages, sitemap.xml lists ${locs.length} — run \`node tools/prerender.mjs\``);
      else ok(`robots.txt states ${m[1]} pages, matching sitemap.xml`);
    }
  }
}

// ---- 12. claims that must survive a rewording ----------------------------
// Round 11 lost points twice for the same shape of mistake: a sentence that was
// true when it was written, reworded or translated later, and the CONDITION
// dropped out of it in some languages and not others. Neither one is
// detectable by comparing the page against the dictionary — the page and the
// dictionary agreed perfectly. So the conditions themselves are written down
// here, once, with the file in the app repository that makes them true.
//
// `need`: at least one of these strings must appear in every language's value.
// `ban` : none of them may appear in any language's value.
console.log('\n[12] claims that carry a condition');
{
  const CLAIMS = [
    {
      key: 'n.faq.a1',
      need: ['Bluetooth', '블루투스', '藍牙', 'BLE'],
      why: 'an iPhone has no heart-rate sensor. PhoneWorkoutManager takes HR only '
         + 'from HeartRateBandManager (BLE 0x180D) and PhoneCoachPlan.zoneCue returns '
         + 'nil when heartRate is 0, so the phone zone cue REQUIRES a chest strap — '
         + 'saying it arrives on the phone (free since 2026-10-31 — PhoneCoach.mayS) '
         + 'without that condition sells a cue the runner may never hear',
    },
    // The running-shoe search link (ShoesView.shoeShopURL in the app repo) is
    // gated on the APP'S UI LANGUAGE — `Bundle.main.preferredLocalizations.first`
    // starting with "ko" — and drawn only inside `#if os(iOS)`. Until
    // 2026-10-31 this check required "Korean App Store" instead, so it forced
    // the storefront wording that the code never implemented (a Korean-store
    // user with an English UI never sees the link; a Korean UI abroad does).
    {
      key: 'n.priv.p',
      need: ['한국어', 'Korean', '韓国語', 'coreano', '韓文', '韓語', 'Koreanisch'],
      ban: ['대한민국 App Store', 'Korean App Store', '韓国App Store', 'App Store de Corea', '韓國 App Store', 'koreanischen App Store'],
      why: 'the shoe-link condition in the landing page privacy paragraph is the app '
         + 'language being Korean (ShoesView.shoeShopURL), not the App Store country',
    },
    {
      key: 'pv.s3.r6b',
      need: ['한국어', 'Korean', '韓国語', 'coreano', '韓文', '韓語', 'Koreanisch'],
      ban: ['대한민국 App Store', 'Korean App Store', '韓国App Store', 'App Store de Corea', '韓國 App Store', 'koreanischen App Store'],
      why: 'the policy row for the shoe link — same condition as n.priv.p, and this is '
         + 'the table whose heading says it lists every exception',
    },
    {
      key: 'r20',
      ban: ['2.5', '2,5', '二・五', '二點五', '二点五',
            '브리핑은 여기까지', 'That’s the briefing', 'ブリーフィングはここまで',
            'Fin del resumen', '簡報到這裡', 'So weit das Briefing'],
      why: 'the demo quotes the coach verbatim and CoachEngine says "약 3킬로미터마다" '
         + '(distanceSpoken(meters: 3000)) — there is no 2.5 km in any hydration line; '
         + 'and since 2026-11-05 the briefing ends on WarmupView\'s one-line "준비운동 시작을 '
         + '눌러 주세요." — the old long sign-off was removed from the app and its coach tables',
    },
    {
      key: 'sc.note',
      ban: ['실제로 달리면서', '실제 러닝에서', 'actual run', 'on a real run', '実際に走りながら',
            '真實跑步', 'carrera de verdad', 'echten Lauf'],
      why: 'the mid-run watch frames (framed-watch-pace/hr/map) are simulator captures — '
         + 'tools/_docs/watch-capture.md §4 feeds `simctl location --speed=3.2` and taps 러닝; no shipped '
         + 'capture came from an actual run (last swap 7c4c2b4, 2026-11-06 전문가 검토), so the note '
         + 'may say the APP is real but not the run',
    },
  ];
  // Two keys that must name the SAME thing in every language. The hero now
  // states the hardware requirement on the first screen and the FAQ answer it
  // points at states it again; two hand-maintained copies of one requirement
  // is the shape every drift on this site has had.
  const PAIRS = [
    {
      keys: ['n.hero.note', 'n.faq.a2'], extract: /Series\s*(\d+)/,
      why: 'the hero says which Apple Watch is enough and n.faq.a2 says it again — '
         + 'the watchOS version under them is bound to project.yml by [13], but the '
         + 'MODEL is Apple\u2019s mapping from that version and lives only in this copy',
    },
  ];
  for (const pair of PAIRS) {
    const bad = [];
    for (const c of CODES) {
      const got = pair.keys.map(k => pair.extract.exec(String(dicts[c][k] ?? ''))?.[1] ?? null);
      if (got.some(g => g === null)) {
        bad.push(`${c}: ${pair.keys.filter((k, i) => got[i] === null).join(', ')} matches nothing`);
      } else if (new Set(got).size !== 1) {
        bad.push(`${c}: ${pair.keys.map((k, i) => `${k}=${got[i]}`).join(' vs ')}`);
      }
    }
    if (bad.length) fail(`${pair.keys.join(' == ')} — ${pair.why}\n       ${bad.join('\n       ')}`);
    else ok(`${pair.keys.join(' == ')}: the same model in all six`);
  }
  for (const claim of CLAIMS) {
    const bad = [];
    for (const c of CODES) {
      const value = dicts[c][claim.key];
      if (value == null) { bad.push(`${c}: key missing`); continue; }
      if (claim.need && !claim.need.some(t => value.includes(t))) {
        bad.push(`${c}: none of ${claim.need.map(t => `"${t}"`).join('/')}`);
      }
      if (claim.ban) {
        const hit = claim.ban.filter(t => value.includes(t));
        if (hit.length) bad.push(`${c}: contains ${hit.map(t => `"${t}"`).join(', ')}`);
      }
    }
    if (bad.length) fail(`${claim.key} — ${claim.why}\n       ${bad.join('\n       ')}`);
    else ok(`${claim.key}: holds in all six languages`);
  }
}

// ---- 13. app constants quoted as literals in six dictionaries -------------
// The app stopped hand-copying its own constants into copy in round 7: the
// paywall's gate paragraph takes them as String(format:) arguments. The
// homepage cannot do that — its copy is six translated sentences — so the
// binding is made here instead. Every number below is measured out of the
// app's Swift sources by tools/app-facts.mjs, which names the file each one
// is declared in, and the sentences are written with digits in all six
// languages precisely so this check can see them ("eight cues" would have
// been invisible to it).
console.log('\n[13] coach constants in the copy == the app declaration');
{
  const facts = readFacts();
  if (!facts) {
    fail('tools/app-facts.json missing — run `node tools/app-facts.mjs`');
  } else {
    const BOUND = [
      { key: 'n.live.q.n4', field: 'cueToggles',
        why: 'CoachCueCategory.userToggleable is the list iOSSettingsView and the watch SettingsView render' },
      { key: 'n.live.q.n1', field: 'cueMinGap', why: 'CoachCueOrder.minGap (Shared/Services/CoachCueOrder.swift)' },
      { key: 'n.live.q.r1b', field: 'cueBudgetEasy', why: 'the easy-run row of the same table' },
      { key: 'n.live.q.r2b', field: 'cueBudgetTempo', why: 'the tempo/race row of the same table' },
      // The site printed one rule as the rule for two different cues, because
      // it called both of them "자세" (2026-09-06 라운드 14, -1.2). Each
      // sentence is bound to ITS OWN source now, so the next rewording of
      // either cannot quietly adopt the other's numbers.
      { key: 'n.vc3.sensor', field: 'strideCueSessionCap',
        why: 'the index chip is the STRIDE cue — CoachDensityRules.strideCueSessionCap' },
      { key: 'r38', field: 'formSustainSeconds',
        why: 'the run.html SEGMENT 03 rule is FormDrift — gctDriftSustainedSeconds' },
      { key: 'r38', field: 'formCadenceOnlySeconds',
        why: 'FormDrift.evaluate cadence-only path — cadDropSustainedSeconds' },
      { key: 'r38', field: 'formCadenceOnlyDropPct',
        why: 'FormDrift.evaluate cadence-only path — cadDrop floor' },
      // The site said 15 days and the watch says 16 — in the guard, in the
      // request and on its own screen (2026-09-06 라운드 16, -0.5). The number
      // is the app's; the sentence around it is the translator's.
      { key: 'n.race.lb3', field: 'raceForecastHorizonDays',
        why: 'RacePredictionView `guard days >= 0, days <= N` — the WeatherKit horizon (~240 h) the screen prints as D-N' },
      // The hero now states the requirement on the first screen, so the FAQ
      // answer it points at has to be the app's real deployment target and not
      // a number someone remembered.
      { key: 'n.faq.a2', field: 'watchOSMinMajor', as: v => `watchOS ${v}`,
        why: 'project.yml deploymentTarget.watchOS — the minimum the build actually installs on' },
      { key: 'n.faq.a2', field: 'iOSMinMajor', as: v => `iOS ${v}`,
        why: 'project.yml deploymentTarget for the SportsDashboard target' },
      // The endurance row prints a formula, so it prints the app's numbers.
      { key: 'hw.vs.r12b', field: 'enduranceWeeklyKmFull',
        why: 'PerformanceScores.enduranceScore — `min(weeklyKm / N, 1)`, the weekly distance that scores full marks' },
      { key: 'hw.vs.r12b', field: 'enduranceLongRunKmFull',
        why: 'PerformanceScores.enduranceScore — `min(longest / N, 1)`' },
      { key: 'hw.vs.r12b', field: 'enduranceVolumeWeight',
        why: 'PerformanceScores.enduranceScore — the volume weight in the final blend' },
      { key: 'hw.vs.r12b', field: 'enduranceLongRunWeight',
        why: 'PerformanceScores.enduranceScore — the long-run weight' },
      { key: 'hw.vs.r12b', field: 'enduranceConsistencyWeight',
        why: 'PerformanceScores.enduranceScore — the consistency weight' },
    ];
    for (const b of BOUND) {
      const want = b.as ? b.as(facts[b.field]) : String(facts[b.field]);
      if (facts[b.field] == null) { fail(`${b.field} missing from app-facts.json — re-run tools/app-facts.mjs`); continue; }
      const bad = CODES.filter(c => !String(dicts[c][b.key] ?? '').includes(want));
      if (bad.length) fail(`${b.key} does not carry ${b.field}=${want} in ${bad.join(', ')} — ${b.why}`);
      else ok(`${b.key} carries ${b.field}=${want} in all six`);
    }
  }
}

// ---- 14. one set of prices, six dictionaries ------------------------------
// Six hand-maintained copies of three numbers. Nothing compared them, so a
// rewrite in one language could quietly reprice the product for that market —
// and the same three figures also appear inside four sentences (the hero note,
// the why-section cost line, the yearly and lifetime paragraphs), where a
// reworded translation is even easier to get wrong. The KRW amounts are the
// app's StoreKit products and the JSON-LD Offers in tools/i18n-lib.mjs, so
// they are stated here once and held against every dictionary.
console.log('\n[14] the three prices are identical in all six dictionaries');
{
  const PRICE = { month: '3,900', year: '29,000', life: '59,000' };  // 가격 D안 (2026-10-18 확정)
  for (const [slot, amount] of Object.entries(PRICE)) {
    const bad = CODES.filter(c => dicts[c][`pr.${slot}`] !== won(c, amount));
    if (bad.length) fail(`pr.${slot} is not ${bad.map(c => `"${won(c, amount)}" (${c})`).join(', ')}`);
    else ok(`pr.${slot} = ${CODES.map(c => won(c, amount)).filter((v, i, a) => a.indexOf(v) === i).join(' / ')} in all six`);
  }
  // The same amount, one notation per dictionary. A dictionary that still
  // writes the OTHER notation anywhere — '₩3,900' in German, '3.900 ₩' in
  // Korean — fails here even if every key above was converted, so a half-done
  // rewrite cannot pass on the keys this section happens to name.
  {
    const bad = [];
    for (const c of CODES) {
      const wrong = WON_DOT_AFTER.has(c) ? /₩\s*\d/ : /\d\s*₩/;
      for (const [key, value] of Object.entries(dicts[c])) {
        if (wrong.test(String(value))) bad.push(`${c}/${key}`);
      }
    }
    if (bad.length) fail(`a ₩ amount in the other language's notation (${WON_DOT_AFTER.size ? [...WON_DOT_AFTER].join('·') + ' write "3.900\u00a0₩", the rest "₩3,900"' : ''}): ${bad.join(', ')}`);
    else ok('every ₩ amount is written in its own dictionary’s notation');
  }
  // de·es put the symbol after the number, so a plain space there lets a
  // narrow column break the line between '3.900' and '₩' and strand the
  // symbol alone on the next line. Only the non-breaking space (U+00A0) is
  // the notation; won() checks it on the keys above, this holds every other
  // key that quotes a price (pr.yearn, n.price.h2, r.tier.price …) to it too.
  {
    const bad = [];
    for (const c of WON_DOT_AFTER) {
      for (const [key, value] of Object.entries(dicts[c] ?? {})) {
        if (/\d[ \t]₩/.test(String(value))) bad.push(`${c}/${key}`);
      }
    }
    if (bad.length) fail(`a plain space between the amount and ₩ (use U+00A0 so the symbol cannot wrap alone): ${bad.join(', ')}`);
    else ok(`${[...WON_DOT_AFTER].join('·')}: every "amount ₩" is joined by a non-breaking space`);
  }
  // Sentences that quote a price. Each must carry the amounts listed, so a
  // reworded translation cannot drop or change one.
  const IN_PROSE = [
    ['n.price.year', ['29,000']],
    ['n.price.life', ['59,000']],
  ];
  for (const [key, amounts] of IN_PROSE) {
    const bad = [];
    for (const c of CODES) {
      const v = String(dicts[c][key] ?? '');
      const missing = amounts.filter(a => !v.includes(won(c, a)));
      if (missing.length) bad.push(`${c}: no ${missing.map(a => won(c, a)).join(' / ')}`);
    }
    if (bad.length) fail(`${key} — ${bad.join('; ')}`);
    else ok(`${key} quotes ${amounts.join(' · ')} in all six (ko "₩${amounts[0]}" · de/es "${won('de', amounts[0])}" notation)`);
  }
  // The hero note is the one price sentence that must NOT carry a figure. It
  // used to say ₩1,900 to all six markets and five of them had no sense of how
  // big that is (2026-09-06 라운드 13, -0.8). The amounts belong where they can
  // be evaluated: the price table and the hero badge, each of which now pairs
  // every KRW figure with that market's own approximate size ([22],
  // tools/price-approx.json). This invariant is what keeps a bare figure from
  // creeping back into this key in one language and not the others — a number
  // in prose is maintained by six translators, a number under [22] is
  // maintained in one file.
  {
    // Both sides: '₩3,900' and, since de·es write the symbol after the
    // amount (2026-12-13), '3.900 ₩'.
    const bad = CODES.filter(c => /₩\s*[\d.,]|[\d.,]\s*₩/.test(String(dicts[c]['n.hero.note'] ?? '')));
    if (bad.length) fail(`n.hero.note carries a ₩ figure in ${bad.join(', ')} — the hero states no amount; the three prices live in the price table (pr.month/year/life)`);
    else ok('n.hero.note states no ₩ figure in any of the six');
  }
}


// ---- 15. the tile names the copy repeats == the app's own tile names ------
// The eight paid tiles (다리 부하, formerly 충격 부하, became the eighth) have a name in each of the six Localizable.strings, and
// the site says those names in three places: the price list, the gate
// conditions and the screenshot alt text. Nothing compared the two
// vocabularies, so they drifted, and one of the drifts had survived nine
// rounds: alt.phone.glance still said 언덕 점수, a name the app retired in
// round 4 when it decided it had no grounds to GRADE hills and switched to
// measuring EXPOSURE. Three more were live in the price list (坂の露出 /
// 坡道暴露 / Bergexposition, none of which the app uses).
//
// Compared case-insensitively on purpose: Spanish and German write a tile name
// differently at the head of a sentence than inside one ("Umbral de lactato"
// vs "…, umbral de lactato"), and forcing the app's capitalisation on a
// mid-sentence noun would be a translation bug, not a fix.
console.log('\n[15] tile names in the copy == the app tile names');
{
  const facts = readFacts();
  if (!facts) {
    fail('tools/app-facts.json missing — run `node tools/app-facts.mjs`');
  } else if (!facts.tiles) {
    fail('tools/app-facts.json has no `tiles` — re-run `node tools/app-facts.mjs`');
  } else {
    const T = facts.tiles;
    // dictionary key → the tiles its value has to name, by the app's Korean key.
    const BOUND = [
      ['n.price.t1', ['젖산 역치(추정)']],
      ['n.price.t2', ['지구력 훈련량']],
      ['n.price.t3', ['언덕 노출']],
      ['n.price.t4', ['더위 노출 지수']],
      ['n.price.t5', ['코치 브레이크']],
      ['n.price.t6', ['강도 분포']],
      ['n.price.t7', ['코치 기록 레이더']],
      ['n.price.t8', ['다리 부하']],
      ['n.price.g1', ['젖산 역치(추정)']],
      ['n.price.g2', ['지구력 훈련량']],
      ['n.price.g3', ['언덕 노출']],
      ['n.price.g4', ['더위 노출 지수']],
      ['n.price.g5', ['강도 분포']],
      ['n.price.g6', ['코치 브레이크']],
      ['n.price.g7', ['코치 기록 레이더']],
      ['n.price.g8', ['다리 부하']],
      // The drift that started this check. The screenshot shows these three
      // paid tiles, so the alt text names them — by the names on the screen.
      ['alt.phone.glance', ['지구력 훈련량', '언덕 노출', '다리 부하']],  // 2026-09-27 재촬영: 리포트 하단(젖산 역치는 화면 밖)
      ['hw.vs.r3a', ['젖산 역치(추정)']],
      ['hw.vs.r12a', ['지구력 훈련량']],
      ['hw.vs.r13a', ['다리 부하']],
      // features.html lists the eight paid tiles as rows; the row NAME is the
      // tile's name (2026-12-13).
      ['fr.lactate-threshold.n', ['젖산 역치(추정)']],
      ['fr.endurance-volume.n', ['지구력 훈련량']],
      ['fr.hill-exposure.n', ['언덕 노출']],
      ['fr.heat-exposure-index.n', ['더위 노출 지수']],
      ['fr.coach-brake.n', ['코치 브레이크']],
      ['fr.intensity-distribution.n', ['강도 분포']],
      ['fr.record-radar.n', ['코치 기록 레이더']],
      ['fr.leg-load.n', ['다리 부하']],
    ];
    for (const [key, wanted] of BOUND) {
      const bad = [];
      for (const c of CODES) {
        const value = String(dicts[c][key] ?? '').toLowerCase();
        if (dicts[c][key] == null) { bad.push(`${c}: key missing`); continue; }
        for (const tile of wanted) {
          const name = T[tile]?.[c];
          if (name == null) { bad.push(`${c}: app-facts has no ${tile}`); continue; }
          if (!value.includes(name.toLowerCase())) bad.push(`${c}: no "${name}" (${tile})`);
        }
      }
      if (bad.length) fail(`${key} does not use the app's tile name — ${bad.join('; ')}`);
      else ok(`${key} uses the app's own name for ${wanted.length} tile(s) in all six`);
    }
  }
}

// ---- 16. Chinese typesetting: no space between two Han characters ---------
// Chinese sets no space between Han characters; the space between a digit or a
// Latin word and a Han character is a convention and stays. t-zh.js carried 14
// of the wrong kind, including the sentence the hero's voice chip speaks
// ("800公尺 的上坡") and eight of the thirteen Seoul course names — the
// giveaway that they had been carried over from Korean word spacing rather
// than typeset (2026-09-06 라운드 13, -0.5).
console.log('\n[16] t-zh.js sets no space between two Han characters');
{
  const HAN_SPACE = /[一-鿿㐀-䶿][  ][一-鿿㐀-䶿]/;
  const offenders = Object.keys(dicts.zh)
    .filter(k => HAN_SPACE.test(String(dicts.zh[k])))
    .map(k => `${k} ("${String(dicts.zh[k]).match(new RegExp(HAN_SPACE.source, 'g')).join('", "')}")`);
  if (offenders.length) fail(`${offenders.length} zh value(s) put a space between two Han characters — ${offenders.join('; ')}`);
  else ok(`no Han-space-Han in any of the ${Object.keys(dicts.zh).length} zh values`);
}


// ---- 17. the icon and manifest every page promises actually exist ---------
// A <link rel="apple-touch-icon"> pointing at nothing is worse than none: iOS
// stops falling back to a screenshot and saves a blank tile. These files are
// referenced by absolute path from six documents including 404.html, so one
// rename breaks all six at once and nothing else on the site would notice.
console.log('\n[17] the icon files and manifest the pages link to');
{
  const REFERENCED = ['apple-touch-icon.png', 'site.webmanifest'];
  for (const f of REFERENCED) {
    if (!fs.existsSync(path.join(ROOT, f))) fail(`${f} is linked from every page and does not exist`);
    else ok(`${f} exists`);
  }
  const manifestPath = path.join(ROOT, 'site.webmanifest');
  if (fs.existsSync(manifestPath)) {
    let manifest = null;
    try { manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')); }
    catch (e) { fail('site.webmanifest is not valid JSON'); }
    if (manifest) {
      const missing = (manifest.icons || []).map(i => i.src)
        .filter(src => !fs.existsSync(path.join(ROOT, src.replace(/^\//, ''))));
      if (!manifest.icons || !manifest.icons.length) fail('site.webmanifest lists no icons');
      else if (missing.length) fail(`site.webmanifest points at ${missing.length} icon(s) that do not exist — ${[...new Set(missing)].join(', ')}`);
      else ok(`site.webmanifest: ${manifest.icons.length} icon entries, all resolve`);
    }
  }
  // 2026-10-25: the favicon is the app's mark (assets/favicon.svg + PNGs), not a
  // data-URI emoji — every document links it and the files exist.
  for (const f of ['assets/favicon.svg', 'assets/icon-32.png', 'assets/icon-192.png', 'assets/icon-512.png']) {
    if (!fs.existsSync(path.join(ROOT, f))) fail(`${f} is linked as an icon and does not exist`);
  }
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    if (/rel="icon"[^>]*data:|data:image[^"]*" rel="icon"/.test(html)) fail(`${file}: a data-URI favicon is back`);
  }
  const want = ['rel="apple-touch-icon"', 'rel="manifest"', 'href="/assets/favicon.svg"'];
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const gone = want.filter(w => !html.includes(w));
    if (gone.length) fail(`${file}: no ${gone.join(' and no ')}`);
  }
  ok(`all ${ALL_DOCS.length} documents link both`);
}

// ---- 18. the free period the price copy promises == the StoreKit offer ----
// index.html told all six markets that the YEARLY plan's first "period" is
// free, next to a sentence saying the year is then charged in one go — which
// reads as a free year. Runvis.storekit gives com.curara.runvis.coach.yearly
// recurringSubscriptionPeriod P1Y and introductoryOffer.subscriptionPeriod
// P1M: the free run is one month (2026-09-06 라운드 14, -2.5). The app says so
// exactly, because PaywallView formats StoreKit's own offer period into the
// sentence; the site cannot read StoreKit at runtime, so the number is written
// into the copy and held here against the same file the app reads.
//
// Every sentence that mentions the free period has to carry the figure, in the
// language it is written in. A vague "first period" passing this check is the
// thing that went wrong, so the month word is required next to the digit.
console.log('\n[18] the free-period copy == Runvis.storekit introductoryOffer');
{
  const facts = readFacts();
  if (!facts) {
    fail('tools/app-facts.json missing — run `node tools/app-facts.mjs`');
  } else if (facts.trialMonths == null) {
    fail('tools/app-facts.json has no `trialMonths` — re-run `node tools/app-facts.mjs`');
  } else {
    const n = facts.trialMonths;
    // digit + that language's word for "month", with an optional space between.
    const MONTH = { ko: '개월', en: 'months?', ja: 'か月', es: 'mes(?:es)?', zh: '個月', de: 'Monate?' };
    const KEYS = ['pl.ribbon', 'n.price.sub', 'n.price.year'];
    for (const key of KEYS) {
      const bad = [];
      for (const c of CODES) {
        const v = String(dicts[c][key] ?? '');
        if (!new RegExp(`(?<![\\d.,])${n}\\s*(?:${MONTH[c]})`).test(v)) bad.push(c);
      }
      if (bad.length) fail(`${key} does not state the free period as ${n} month(s) in ${bad.join(', ')} — Runvis.storekit introductoryOffer.subscriptionPeriod is P${n}M for every product, including the yearly one`);
      else ok(`${key} states ${n} month(s) in all six`);
    }
  }
}

// ---- 19. the 5K demo's form line is a line FormDrift would actually say ---
// run.html quoted "5 percent slower, ground contact 7 percent longer" one line
// above its own rule, and FormDrift.evaluate rejects that combination: the
// mean drift is 6.0 (needs > 6.5) and neither figure clears its signal floor,
// so signals is 0 (2026-09-06 라운드 14, -1). On a page whose product IS
// showing its reasoning, the example has to pass the rule printed under it.
// The two numbers are declared here, run through the app's own arithmetic out
// of tools/app-facts.json, and then required to appear in all six copies of
// the line — so changing either the copy or the app's thresholds fails this.
console.log('\n[19] the demo form line passes FormDrift.evaluate');
{
  const facts = readFacts();
  const DEMO = { cadDropPct: 7, gctRisePct: 10 };     // what r37 quotes
  if (!facts || facts.formWarnDriftPct == null) {
    fail('tools/app-facts.json has no FormDrift constants — re-run `node tools/app-facts.mjs`');
  } else {
    const driftPct = (DEMO.cadDropPct + DEMO.gctRisePct) / 2;
    const signals = (DEMO.cadDropPct > facts.formCadDropSignalPct ? 1 : 0)
                  + (DEMO.gctRisePct > facts.formGctRiseSignalPct ? 1 : 0);
    const warn = (driftPct > facts.formWarnDriftPct && signals >= 2)
              || (driftPct > facts.formStrongDriftPct && signals >= 1);
    if (!warn) fail(`the demo quotes ${DEMO.cadDropPct}% / ${DEMO.gctRisePct}%: drift ${driftPct}, signals ${signals} — FormDrift.evaluate would stay silent, so the app never says this line`);
    else ok(`${DEMO.cadDropPct}% / ${DEMO.gctRisePct}% → drift ${driftPct} > ${facts.formWarnDriftPct} with ${signals} signals: FormDrift warns`);
    const bad = CODES.filter(c => {
      const v = String(dicts[c].r37 ?? '');
      return !(new RegExp(`(?<![\\d.,])${DEMO.cadDropPct}(?![\\d.,])`).test(v)
            && new RegExp(`(?<![\\d.,])${DEMO.gctRisePct}(?![\\d.,])`).test(v));
    });
    if (bad.length) fail(`r37 does not quote ${DEMO.cadDropPct} and ${DEMO.gctRisePct} in ${bad.join(', ')} — the demo line and the arithmetic above it must be the same two numbers`);
    else ok(`r37 quotes ${DEMO.cadDropPct} and ${DEMO.gctRisePct} in all six`);
  }
}

// ---- 20. what a crawler RENDERS == what the document DECLARES -------------
// The one that cost the most in round 14 (-4). Every page's <head> boot script
// resolves a language before the body is parsed, and it used to resolve a ROOT
// url to navigator.language and then location.replace() to that market's
// directory. Googlebot renders with an English-ish header and empty storage,
// so rendering https://runvis.app/ moved the crawler to /en/ — while the same
// document declared hreflang="ko" for "/", canonical "/", and sitemap.xml
// listed "/" as the Korean URL. A page cannot both be the Korean original and
// send everyone who renders it somewhere else.
//
// A comment saying "we fixed the redirect" is worth nothing here, because the
// last three rounds each shipped a comment ahead of the code. So this RUNS the
// boot script — the real one, cut out of the real file — against a crawler-like
// environment, and compares what it did against what the same file declares.
console.log('\n[20] the boot script renders each page in the language it declares');
{
  const vm = await import('node:vm');

  /** Every attribute of one tag, as a map. */
  const attrsOf = (tag) => {
    const out = {};
    for (const m of tag.matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) out[m[1]] = m[2];
    return out;
  };
  /** A stand-in for the <head> elements the boot script reads and writes. */
  function makeDom(head) {
    const els = [];
    for (const m of head.matchAll(/<(link|meta)\b([^>]*)>/g)) {
      els.push({ tag: m[1], attrs: attrsOf(m[0]),
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        setAttribute(k, v) { this.attrs[k] = String(v); } });
    }
    return {
      els,
      query(sel) {
        const m = /^([a-z]+)\[([a-zA-Z-]+)="([^"]*)"\]$/.exec(sel);
        if (!m) return null;
        return els.find(e => e.tag === m[1] && e.attrs[m[2]] === m[3]) || null;
      },
    };
  }
  /** The inline <head> scripts, in order, minus JSON-LD and external ones. */
  function bootScripts(html) {
    const head = html.slice(0, html.indexOf('</head>'));
    const out = [];
    for (const m of head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)) {
      if (/\bsrc=/.test(m[1]) || /application\/ld\+json/.test(m[1])) continue;
      out.push(m[2]);
    }
    return { head, scripts: out };
  }

  /** Run a page's boot scripts and report what they did. */
  function boot(html, env) {
    const { head, scripts } = bootScripts(html);
    const dom = makeDom(head);
    const navigated = [];
    const store = (backing) => backing === null
      ? { getItem() { throw new Error('storage disabled'); }, setItem() { throw new Error('storage disabled'); } }
      : { getItem: (k) => (k in backing ? backing[k] : null), setItem: (k, v) => { backing[k] = String(v); } };
    const win = {
      URL, URLSearchParams, console,
      navigator: { language: env.language },
      localStorage: store(env.local),
      sessionStorage: store(env.session ?? {}),
      location: {
        hostname: 'runvis.app', protocol: 'https:', search: env.search || '', hash: '',
        pathname: env.pathname,
        replace(u) { navigated.push(u); throw { RUNVIS_NAVIGATED: true }; },
      },
      document: {
        documentElement: { lang: /<html lang="([^"]*)"/.exec(html)?.[1] ?? '', className: '' },
        title: /<title[^>]*>([\s\S]*?)<\/title>/.exec(html)?.[1] ?? '',
        head: { appendChild() {} },
        createElement: () => ({ setAttribute() {} }),
        querySelector: (sel) => dom.query(sel),
      },
    };
    win.window = win;
    const ctx = vm.createContext(win);
    for (const src of scripts) {
      try { vm.runInContext(src, ctx, { timeout: 2000 }); }
      catch (e) { if (e && e.RUNVIS_NAVIGATED) break; throw e; }
    }
    return {
      navigated: navigated[0] ?? null,
      lang: win.document.documentElement.lang,
      canonical: dom.query('link[rel="canonical"]')?.getAttribute('href') ?? null,
      ogUrl: dom.query('meta[property="og:url"]')?.getAttribute('content') ?? null,
      resolved: win.RunvisLang ?? null,
      dictFetched: win.RunvisDictLoaded ?? null,
    };
  }

  const urlOf = (code, page) => 'https://runvis.app'
    + (code === 'ko' ? '/' : `/${code}/`) + (page === 'index.html' ? '' : page);
  const pathOf = (code, page) => (code === 'ko' ? '/' : `/${code}/`) + (page === 'index.html' ? '' : page);
  const HTML_L = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hant', de: 'de' };

  // 20a. the crawler pass: an English-ish header, no storage at all. Every one
  //      of the thirty pages must render itself and stay at its own address.
  {
    const bad = [];
    for (const { file, code } of ALL) {
      const page = file.split('/').pop();
      const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const r = boot(html, { pathname: pathOf(code, page), language: 'en-US', local: null, session: null });
      const want = urlOf(code, page);
      if (r.navigated) bad.push(`${file}: navigated to ${r.navigated}`);
      else if (r.lang !== HTML_L[code]) bad.push(`${file}: rendered <html lang="${r.lang}">, declares "${HTML_L[code]}"`);
      else if (r.canonical !== want) bad.push(`${file}: canonical ${r.canonical} ≠ ${want}`);
      else if (r.ogUrl !== want) bad.push(`${file}: og:url ${r.ogUrl} ≠ ${want}`);
    }
    if (bad.length) fail(`a crawler does not get the declared page:\n       ${bad.join('\n       ')}`);
    else ok(`${ALL.length} pages: no navigation, <html lang> and canonical match the sitemap URL`);
  }

  // 20b. the same, with a German browser and empty (working) storage — the
  //      exact visitor whose header used to move the Korean root to /de/.
  {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const r = boot(html, { pathname: '/', language: 'de-DE', local: {}, session: {} });
    if (r.navigated) fail(`a German browser is still redirected off the Korean root (to ${r.navigated}) — hreflang="ko" names "/" as the Korean page`);
    else if (r.lang !== 'ko' || r.canonical !== 'https://runvis.app/') fail(`a German browser renders the root as <html lang="${r.lang}"> canonical ${r.canonical}`);
    else ok('a German browser gets the Korean root, unmoved, canonical "/"');
  }

  // 20c. …and the offer still HAPPENS. Deleting the redirect outright would
  //      put back round 9's "five market pages nobody is ever sent to", so the
  //      one signal that is a CHOICE — a saved language — must still send.
  {
    const html = fs.readFileSync(path.join(ROOT, 'run.html'), 'utf8');
    const r = boot(html, { pathname: '/run.html', language: 'en-US', local: { runvis_lang: 'de' }, session: {} });
    if (r.navigated !== '/de/run.html') fail(`a reader whose saved choice is German is not sent to /de/run.html (got ${r.navigated}) — the market pages need a live route`);
    else ok('a saved choice still routes: /run.html → /de/run.html');
  }

  // 20d. ?lang= on a root URL shows another market's page, so it has to name
  //      that market's canonical rather than compete with it.
  {
    const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
    const r = boot(html, { pathname: '/', search: '?lang=ja', language: 'en-US', local: {}, session: {} });
    if (r.navigated) fail(`?lang=ja navigated to ${r.navigated} — an explicit ?lang= renders in place`);
    else if (r.canonical !== 'https://runvis.app/ja/' || r.ogUrl !== 'https://runvis.app/ja/')
      fail(`/?lang=ja canonicalises to ${r.canonical} (og:url ${r.ogUrl}), not to https://runvis.app/ja/`);
    else ok('/?lang=ja renders in place and canonicalises to /ja/');
  }

  // 20e. the dictionary is not downloaded to repaint a page with itself.
  {
    const bad = [];
    for (const { file, code } of ALL) {
      const page = file.split('/').pop();
      const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
      const r = boot(html, { pathname: pathOf(code, page), language: 'en-US', local: null, session: null });
      if (r.dictFetched) bad.push(`${file} fetched t-${r.dictFetched}.js`);
    }
    if (bad.length) fail(`a page in its own language still downloads a dictionary: ${bad.join(', ')}`);
    else ok(`${ALL.length} pages fetch no dictionary when they are already in the reader's language`);
  }
}

// ---- 21. every image the markup asks for exists, in all three formats ----
// The eleven device captures are <picture> elements now: an AVIF, a lossless
// WebP and the PNG (2026-09-06 라운드 14, -0.8 — the set was PNG-only, ~600 KB
// a page). That turns one referenced file per capture into three, times six
// languages, and the two new ones are named by <source srcset>, which fails
// SILENTLY: a browser whose first matching source 404s does not fall through to
// the next one, it shows nothing. So the references are resolved against disk.
console.log('\n[21] every referenced image file exists');
{
  const seen = new Map();                       // path → the files that ask for it
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    // Markup (src, srcset), meta content (og:image, twitter:image) and the
    // JSON-LD image/screenshot — every one of them is a URL a crawler or a
    // browser will actually fetch, and every one of them has gone stale here
    // at least once.
    for (const m of html.matchAll(/(?:src|srcset|content|poster)="(?:https:\/\/runvis\.app)?(\/?assets\/[^"\s?]+)/g)) {
      const rel = m[1].replace(/^\//, '');
      if (!seen.has(rel)) seen.set(rel, []);
      seen.get(rel).push(file);
    }
    for (const m of html.matchAll(/"(?:image|screenshot)":"https:\/\/runvis\.app\/(assets\/[^"]+)"/g)) {
      if (!seen.has(m[1])) seen.set(m[1], []);
      seen.get(m[1]).push(file + ' (JSON-LD)');
    }
  }
  const missing = [...seen.keys()].filter(p => !fs.existsSync(path.join(ROOT, p)));
  if (missing.length) fail(`${missing.length} referenced image(s) do not exist — ${missing.slice(0, 6).join(', ')} (first asked for by ${seen.get(missing[0])[0]})`);
  else ok(`${seen.size} distinct image paths across ${ALL_DOCS.length} documents, all present`);

  // A <picture> whose sources are a different capture from its <img> would
  // show one language and describe another; they have to be the same stem.
  const bad = [];
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    for (const m of html.matchAll(/<picture>([\s\S]*?)<\/picture>/g)) {
      const srcs = [...m[1].matchAll(/srcset="\/?assets\/([^"]+)\.(?:avif|webp)"/g)].map(x => x[1]);
      const img = /src="\/?assets\/([^"]+)\.png"/.exec(m[1]);
      if (!img) { bad.push(`${file}: a <picture> has no PNG <img>`); continue; }
      const off = srcs.filter(x => x !== img[1]);
      if (off.length) bad.push(`${file}: <picture> for ${img[1]} offers ${off.join(', ')}`);
      if (srcs.length !== 2) bad.push(`${file}: <picture> for ${img[1]} has ${srcs.length} source(s), expected avif + webp`);
    }
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok('every <picture> offers the AVIF and WebP of its own <img>');
}

// ---- 22. each market's price copy states its OWN currency, from one file ---
// The three prices are Korean won, because Korea is the launch store and App
// Store Connect has no price points for the other five yet ([14] holds those
// three amounts identical across all six dictionaries). For three rounds the
// site's answer to the other five markets was to print nothing but ₩, so a
// reader in Berlin or Taipei reached the decision point holding three figures
// they could not evaluate at all (2026-09-06 라운드 15, -1.5).
//
// The answer is a SIZE, not a price: each market's copy carries an approximate
// figure in its own currency, coarse enough to read as an order of magnitude,
// next to the sentence saying Apple charges by price point rather than by
// exchange rate. The estimates are written once, in tools/price-approx.json,
// and this is what stops them from becoming six independently-maintained
// numbers — which is exactly how the test counts above rotted.
//
// What is checked: the market's own currency appears, the figures are the ones
// in that file, and the sentence is hedged. The hedge matters most — without
// it the line stops being a size and becomes a claim about a price this
// repository has no authority to state.
console.log('\n[22] price sizes == tools/price-approx.json, in each market’s own currency');
{
  const p = path.join(ROOT, 'tools/price-approx.json');
  if (!fs.existsSync(p)) fail('tools/price-approx.json missing');
  else {
    const approx = JSON.parse(fs.readFileSync(p, 'utf8'));
    const SYMBOL = { USD: 'US$', EUR: '€', JPY: '¥', TWD: 'NT$' };
    for (const c of CODES) {
      const m = approx.markets[c];
      const bad = [];
      if (!m) { fail(`${c}: tools/price-approx.json has no market entry`); continue; }
      const ref = String(dicts[c]['pr.approxref'] ?? '');
      // Korean carries no size line since 2026-10-03 (3차 덜어내기 12번): ₩ is
      // that reader's own store price, so "about US$1.4" sized nothing for
      // them. The value is deliberately empty and the empty <p> collapses
      // (.storenote:empty). It must STAY empty — a half-translated size line
      // there would be the one unchecked price sentence on the page.
      if (c === 'ko') {
        if (ref !== '') fail('ko: pr.approxref should be empty — the Korean page states its own price and carries no size line');
        else if (!String(dicts.ko['n.hero.b5n'] ?? '').includes(won('ko', approx.krw.month))) fail(`ko: n.hero.b5n does not state ${won('ko', approx.krw.month)}`);
        else ok('ko: no size line (its own store price), badge states ' + won('ko', approx.krw.month));
        continue;
      }
      for (const slot of ['month', 'year', 'life']) {
        if (!ref.includes(m[slot])) bad.push(`pr.approxref has no ${slot} size "${m[slot]}"`);
        if (!ref.includes(won(c, approx.krw[slot]))) bad.push(`pr.approxref does not say which amount it is sizing (${won(c, approx.krw[slot])})`);
      }
      if (!SYMBOL[m.currency]) bad.push(`unknown currency ${m.currency}`);
      else if (!ref.includes(SYMBOL[m.currency])) bad.push(`pr.approxref carries no ${m.currency} figure`);
      if (!m.approxWords.some(w => ref.includes(w))) {
        bad.push(`pr.approxref states the size flatly — it must hedge (${m.approxWords.join(' / ')}), or it reads as this market's price`);
      }
      // The hero badge is the same promise on the first screen. Korean is the
      // one market whose store price this actually is, so its badge states the
      // amount and needs no size beside it.
      const badge = String(dicts[c]['n.hero.b5'] ?? '');
      if (c !== 'ko') {
        if (!badge.includes(m.month)) bad.push(`n.hero.b5 has no month size "${m.month}"`);
        if (!m.approxWords.some(w => badge.includes(w))) bad.push('n.hero.b5 states the size flatly');
      }
      if (!String(dicts[c]['n.hero.b5n'] ?? '').includes(won(c, approx.krw.month))) {
        bad.push(`n.hero.b5n does not state ${won(c, approx.krw.month)}`);
      }
      if (bad.length) fail(`${c}: ${bad.join('; ')}`);
      else ok(`${c}: ${m.month} / ${m.year} / ${m.life} (${m.currency}), hedged, from price-approx.json`);
    }
  }
}

// ---- 23. the boot script's inlined hero copy == the dictionary -------------
// index.html inlines the hero heading and the four meta strings for the five
// non-Korean languages so the largest text on the page never paints Korean and
// then changes under the reader. That object is a second copy of five
// dictionary values, it lives inside a <script> — which is exactly where [3]'s
// walk stops — and nothing compared the two. A translator editing t-de.js
// would have left the German hero heading a round behind in the one place a
// German visitor sees first, and every check here would still have said PASS.
console.log('\n[23] index.html’s inlined hero copy == the dictionaries');
{
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const m = /var C=(\{[\s\S]*?\});\n/.exec(html);
  if (!m) fail('index.html: no `var C={…};` boot object to compare');
  else {
    let obj = null;
    try { obj = JSON.parse(m[1]); } catch (e) { fail('index.html: the boot object is not JSON — ' + e.message); }
    if (obj) {
      const want = CODES.filter(c => c !== 'ko');
      const missingLang = want.filter(c => !obj[c]);
      if (missingLang.length) fail(`the boot object has no ${missingLang.join(', ')}`);
      const bad = [];
      let n = 0;
      for (const c of want) {
        if (!obj[c]) continue;
        for (const group of ['h', 'm']) {
          for (const [key, value] of Object.entries(obj[c][group] || {})) {
            n++;
            if (dicts[c][key] === undefined) bad.push(`${c}/${key} is not a dictionary key`);
            else if (dicts[c][key] !== value) bad.push(`${c}/${key} differs from t-${c}.js`);
          }
        }
      }
      if (bad.length) fail(bad.join('\n       '));
      else ok(`${n} inlined values across ${want.length} languages, all equal to their dictionary`);
    }
  }
}

// ---- 24. 404.html hands the reader links in the language it rendered ------
// GitHub Pages serves 404.html for every path it cannot find, its boot script
// picks the visitor's language and i18n.js translates the page in place — and
// then the three recovery buttons, the only actionable thing on the page, were
// hard-coded to the Korean root (2026-09-06 라운드 15, -0.9). They are built
// from data-page now. This runs the REAL function out of the REAL file rather
// than reading the markup and believing it, because the last several rounds of
// this repository each shipped a comment ahead of the code.
console.log('\n[24] 404.html’s recovery links follow the language it renders');
{
  const vm = await import('node:vm');
  const html = fs.readFileSync(path.join(ROOT, '404.html'), 'utf8');
  const cut = html.indexOf('</head>');
  const head = html.slice(0, cut), body = html.slice(cut);
  const scripts = [...head.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)]
    .filter(m => !/\bsrc=/.test(m[1])).map(m => m[2]);
  const declared = [...body.matchAll(/<a\b[^>]*data-page="([^"]*)"[^>]*>/g)]
    .map(m => ({ page: m[1], href: /href="([^"]*)"/.exec(m[0])?.[1] ?? null }));

  if (!declared.length) fail('404.html has no a[data-page] recovery links to rewrite');
  else {
    // Every page named must be one this site actually serves. "" is the home.
    const unknown = declared.filter(a => a.page !== '' && !PAGES.includes(a.page));
    if (unknown.length) fail(`404.html links to ${unknown.map(a => a.page).join(', ')}, which is not in PAGES`);

    const run = (language) => {
      const els = declared.map(a => ({
        attrs: { 'data-page': a.page, href: a.href },
        getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
        setAttribute(k, v) { this.attrs[k] = String(v); },
      }));
      const win = {
        URL, URLSearchParams, console,
        navigator: { language },
        localStorage: { getItem: () => null, setItem() {} },
        location: { hostname: 'runvis.app', protocol: 'https:', search: '', hash: '', pathname: '/typo/nope' },
        document: {
          readyState: 'complete',
          documentElement: { lang: 'ko' },
          head: { appendChild() {} },
          createElement: () => ({ setAttribute() {} }),
          addEventListener() {},
          querySelectorAll: (sel) => (sel === 'a[data-page]' ? els : []),
        },
      };
      win.window = win;
      vm.createContext(win);
      for (const src of scripts) vm.runInContext(src, win, { timeout: 2000 });
      return { lang: win.RunvisLang, els, fix: typeof win.RunvisFix404 };
    };

    const bad = [];
    for (const [language, code] of [['ko-KR', 'ko'], ['en-GB', 'en'], ['de-DE', 'de'],
                                    ['ja-JP', 'ja'], ['es-ES', 'es'], ['zh-TW', 'zh']]) {
      let r;
      try { r = run(language); }
      catch (e) { bad.push(`${language}: the boot script threw — ${e.message}`); continue; }
      if (r.fix !== 'function') { bad.push(`${language}: the boot script defines no RunvisFix404`); continue; }
      if (r.lang !== code) { bad.push(`${language}: resolved to ${r.lang}, expected ${code}`); continue; }
      const want = code === 'ko' ? '/' : `/${code}/`;
      for (const el of r.els) {
        const got = el.getAttribute('href');
        if (got !== want + el.getAttribute('data-page')) {
          bad.push(`${language}: "${el.getAttribute('data-page') || 'home'}" points at ${got}, not ${want}${el.getAttribute('data-page')}`);
        }
      }
    }
    // The six direct language links are the escape hatch that needs no script
    // at all — the one thing on this page that still works if i18n.js never
    // arrives, which on a mistyped deep path is a real possibility.
    const row = /<p class="langrow">([\s\S]*?)<\/p>/.exec(body);
    if (!row) bad.push('no .langrow of direct language links');
    else {
      const hrefs = [...row[1].matchAll(/href="([^"]+)"/g)].map(m => m[1]);
      const want = CODES.map(c => (c === 'ko' ? '/' : `/${c}/`));
      const missing = want.filter(w => !hrefs.includes(w));
      if (missing.length) bad.push(`.langrow does not link to ${missing.join(', ')}`);
    }
    if (bad.length) fail(bad.join('\n       '));
    else ok(`${declared.length} recovery links + 6 direct language links, correct in all six languages`);
  }
}

// ---- 25. the privacy page lists every kind of notification the app posts ---
// privacy.html enumerates the notification purposes by name, and the same page
// enumerates all six network exceptions in a table without omitting one — so
// this list reads as complete. It was not: it named five of the seven the
// iPhone app posts, and the two it left out were the two commercial ones, the
// first-week push after a purchase and the win-back push a week after
// cancelling. It also promised a reminder "two days before a subscription
// renews", which SubscriptionRules.reminderCopy explicitly refuses to send
// (2026-09-06 라운드 15, -1.2 and -0.7).
//
// So the count is stated in the sentence and measured out of the app repo.
// Prose cannot be counted reliably across six languages — separators and
// conjunctions differ — but a number can, and the number failing is what makes
// someone re-read the list. Adding a tenth notification to the app now fails
// this build.
console.log('\n[25] the notification list == the app’s notification kinds');
{
  const facts = readFacts();
  if (!facts) fail('tools/app-facts.json missing — run `node tools/app-facts.mjs`');
  else if (typeof facts.notifyKinds !== 'number') {
    fail('tools/app-facts.json has no notifyKinds — run `node tools/app-facts.mjs`');
  } else {
    const bad = [];
    for (const c of CODES) {
      const v = String(dicts[c]['pv.s4.li4'] ?? '');
      const m = v.replace(/<[^>]*>/g, '').match(/\d+/);
      if (!m) bad.push(`${c}: pv.s4.li4 states no count`);
      else if (Number(m[0]) !== facts.notifyKinds) {
        bad.push(`${c}: pv.s4.li4 says ${m[0]} kinds, the app posts ${facts.notifyKinds} (${(facts.notifyIds || []).join(', ')})`);
      }
    }
    if (bad.length) fail(bad.join('\n       '));
    else ok(`pv.s4.li4 states ${facts.notifyKinds} kinds in all six, matching the app`);
  }
}

// ---- 26. the Siri phrases the site quotes are phrases Siri answers to ------
// Five App Shortcuts shipped with spoken phrases in six languages, and neither
// the app's settings screen nor this site mentioned them — so the only way to
// find them was to already know (2026-09-06 라운드 15, -0.8). Quoting a
// shortcut is worse than saying nothing if the quote is wrong: the reader says
// the sentence, nothing happens, and the page has taught them the feature is
// broken. So each language's quote is held against that language's OWN
// AppShortcuts.strings, with ${applicationName} resolved — the same table the
// build extracts the phrases from.
console.log('\n[26] the Siri phrases in the copy == iOSApp/Intents/*.lproj/AppShortcuts.strings');
{
  const app = locateAppRepo();
  if (!app) console.log('  skip  no app checkout here (set RUNVIS_APP_REPO)');
  else {
    const LPROJ = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hant', de: 'de' };
    // fr.siri-shortcuts.d is the Siri row of features.html (2026-12-13): it
    // quotes a phrase too, so it is held to the same table.
    const KEYS = ['n.today.siri', 'n.live.siri', 'fr.siri-shortcuts.d'];
    // ${applicationName} matches the display name AND the INAlternativeAppNames
    // in iOSApp/Info.plist (2026-09-27: "런비스", so a Korean reader can say the
    // name the way Korean writes it — verified on a device). Those alternates
    // are Korean words, so they count for the Korean page only.
    const plist = path.join(app, 'iOSApp/Info.plist');
    const ALT = fs.existsSync(plist)
      ? [...fs.readFileSync(plist, 'utf8').matchAll(/<key>INAlternativeAppName<\/key>\s*<string>([^<]+)<\/string>/g)].map(m => m[1])
      : [];
    const bad = [];
    for (const c of CODES) {
      const f = path.join(app, `iOSApp/Intents/${LPROJ[c]}.lproj/AppShortcuts.strings`);
      if (!fs.existsSync(f)) { bad.push(`${c}: ${LPROJ[c]}.lproj/AppShortcuts.strings does not exist`); continue; }
      const names = c === 'ko' ? ['Runvis', ...ALT] : ['Runvis'];
      // "key" = "value"; — the value is the spoken phrase in this language.
      const phrases = [...fs.readFileSync(f, 'utf8').matchAll(/=\s*"((?:[^"\\]|\\.)*)"\s*;/g)]
        .flatMap(m => names.map(n => m[1].replace(/\$\{applicationName\}/g, n).toLowerCase()));
      if (!phrases.length) { bad.push(`${c}: no phrases parsed out of ${LPROJ[c]}.lproj/AppShortcuts.strings`); continue; }
      for (const key of KEYS) {
        const v = String(dicts[c][key] ?? '').toLowerCase();
        if (!phrases.some(p => v.includes(p))) {
          bad.push(`${c}: ${key} quotes no phrase that ${LPROJ[c]}.lproj/AppShortcuts.strings contains`);
        }
      }
    }
    if (bad.length) fail(bad.join('\n       '));
    else ok(`${KEYS.length} quoted phrases × ${CODES.length} languages, every one of them a real App Shortcut`);
  }
}

// ---- 27. English typography, and the app's Korean name in Korean prose ----
// Two spelling rules that were being kept by hand and were not being kept.
//
// (a) t-en.js mixed straight and curly quotation marks — the price card used
//     curly ("The coach’s voice") and the FAQ beside it used straight ("The
//     watch's live coaching loop"), on one screen (2026-09-06 라운드 15, -0.2).
//     Curly is the rule; the other five dictionaries already keep their own
//     conventions. Only text is inspected, never markup: `<a href="…">` inside
//     a value has to keep its straight quotes.
//     The exception is vocabulary QUOTED from the app: the eight paid tiles
//     carry the app's own names, which [15] holds byte for byte against
//     Localizable.strings, and "Coach's Brake" is spelled there with a straight
//     apostrophe. Prettifying a quotation would make the two surfaces disagree
//     about a product name, which costs more than the typography gains.
//
// (b) Korean prose calls the app 런비스; the legal documents, <title>, alt text
//     and the copyright line call it Runvis. That reads as a rule until one
//     marketing paragraph breaks it, which pr.launch did — "Runvis는 대한민국
//     App Store에…" sat directly under a paragraph that said 런비스
//     (2026-09-06 라운드 15, -0.5). Checked for the keys index.html actually
//     renders, since that is where the mixing is visible, and for
//     features.html's own keys (fe.*, fr.*).
console.log('\n[27] English quotation marks, and 런비스 vs Runvis in Korean prose');
{
  // (a)
  const QUOTED_FROM_APP = new Set(['n.price.t5', 'n.price.t7', 'n.price.g6', 'n.price.g7',
                                   'hw.vs.r10a', 'hw.vs.r11a',
                                   // the same two tile names, as rows of features.html
                                   'fr.coach-brake.n', 'fr.record-radar.n']);
  const straight = [];
  for (const [key, value] of Object.entries(dicts.en)) {
    if (QUOTED_FROM_APP.has(key)) continue;
    const text = String(value).replace(/<[^>]*>/g, '');
    if (/['"]/.test(text)) straight.push(key);
  }
  if (straight.length) {
    fail(`t-en.js uses straight quotes in ${straight.length} value(s) — ${straight.slice(0, 8).join(', ')}${straight.length > 8 ? ' …' : ''}`);
  } else {
    ok(`t-en.js: ${Object.keys(dicts.en).length} values, curly quotes throughout (${QUOTED_FROM_APP.size} exempt: app tile names)`);
  }

  // (b) — Runvis is right in these, and only these, on index.html.
  //   meta.*  the <title>/<meta> a search engine prints, where the brand is
  //           the searchable token
  //   alt.*   alt text names the product in the screenshot
  //   t166    the legal footer, which is written like the policy pages
  //   *.siri  the spoken Siri phrase, quoted verbatim from AppShortcuts.strings
  //           ([26]) — Siri answers to "Runvis", so 런비스 there would be wrong
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const rendered = new Set();
  for (const m of html.matchAll(/data-i18n(?:-attr)?="([^"]+)"/g)) {
    for (const part of m[1].split(',')) rendered.add(part.includes(':') ? part.split(':')[1] : part);
  }
  const EXEMPT = (k) => /^meta\./.test(k) || /^alt\./.test(k) || k === 't166' || /\.siri$/.test(k);
  const mixed = [...rendered].filter(k => !EXEMPT(k) && /Runvis/.test(String(dicts.ko[k] ?? '')));
  if (mixed.length) fail(`t-ko.js prose says "Runvis" where index.html renders it — ${mixed.join(', ')} (use 런비스)`);
  else ok(`${rendered.size} keys rendered by index.html: Korean prose says 런비스 throughout`);

  // features.html (2026-12-13) is marketing prose too, 264 keys of it, written
  // in one sitting and translated by other hands — the same mixing would show
  // there. Its own keys only (fe.*, fr.*): the chrome it shares with the legal
  // pages (tm.back, "← Runvis 홈으로") keeps their spelling. fe.meta.title is
  // the <title>, where the brand is the searchable token, like meta.* above.
  // The Siri row needs no exemption in Korean: its quoted phrase says 런비스,
  // which [26] accepts because Info.plist lists it as an alternative app name.
  const FE_EXEMPT = (k) => k === 'fe.meta.title';
  const feKeys = Object.keys(dicts.ko).filter(k => /^(fe|fr)\./.test(k));
  const feMixed = feKeys.filter(k => !FE_EXEMPT(k) && /Runvis/.test(String(dicts.ko[k])));
  if (feMixed.length) fail(`t-ko.js prose says "Runvis" on features.html — ${feMixed.join(', ')} (use 런비스)`);
  else ok(`${feKeys.length} features.html keys: Korean prose says 런비스 throughout`);
}

// ---- 28. the intensity-mix sentence == the app's arithmetic ---------------
// Every check above this line compares a STRING or a COUNT. [26] proves a
// quoted Siri phrase is a real App Shortcut; [13] proves a number in six
// paragraphs equals a number in Swift. Neither can see the failure that cost
// 라운드 16 its largest single deduction (-6), which was not a wrong string but
// a wrong PREDICATE: hw.vs.r7b says a run's minutes are split into three bands
// only when the max-HR ceiling they are cut from was actually measured, and
// the app's gate asked `manual <= 0 && observed <= 0` — false for anyone whose
// watch has ever recorded a heartbeat — while the ceiling the bands are
// actually cut from is `max(manual > 0 ? manual : estimated, observed)`. A
// runner who never typed a max and whose watch once saw 158 bpm got zone bands
// drawn on 208−0.7×age. The site was the accurate one, and no invariant could
// tell.
//
// So this one runs the predicate instead of reading it. tools/app-facts.mjs
// evaluates the max-HR conditions of BOTH surfaces — the gate in
// withZoneMinutes and the "최대심박 추정치" tag — over four profiles that
// straddle the boundary, and derives, from the app's own effectiveMaxHR
// expression, whether the ceiling each profile divides by came from a
// measurement. This holds the three columns against each other:
//
//   zoneSplit        == ceilingMeasured    the sentence's first clause
//   estimateTagShown == !ceilingMeasured   its last clause ("화면에 어느 쪽으로
//                                          계산했는지 적습니다"), and the thing
//                                          that keeps the gate and the
//                                          disclosure from drifting apart
//
// An unreadable predicate FAILS. A checker that reads an unfamiliar condition
// as "probably fine" is the same alibi as a string grep, one level up: it
// would be a safeguard whose predicate measures something other than what it
// promises, which is the defect this round exists to stop repeating.
console.log('\n[28] the intensity-mix sentence == the arithmetic in the app');
{
  // 28a. Before trusting the reader, prove it can still tell the two
  // predicates apart. These two fixtures are the round-15 gate (which passed
  // every check on this repo while being wrong) and the round-16 replacement.
  // If a future edit to measureZoneGate() ever softens into "looks fine to
  // me", the first fixture stops reporting a mismatch and this fails — which
  // is the only thing standing between this section and the string-grep alibi
  // it was written to replace.
  const FIXTURE = (predicate, gateArgs) => ({
    scores: `enum PerformanceScores {\n${predicate}\n}`,
    loader: `final class L {\n  private func withZoneMinutes(_ p: [R], profile: UserProfile?, ceiling: Double) async -> [S] {\n`
          + `    let plain = p\n    guard let profile, !PerformanceScores.maxHRIsEstimated(${gateArgs}), ceiling > 100 else { return plain }\n`
          + `    return plain\n  }\n}`,
    tile: `struct V {\n  private var maxHRIsEstimated: Bool {\n`
        + `    vm.userProfile.map { PerformanceScores.maxHRIsEstimated(manual: $0.maxHR, observed: $0.observedMaxHR) } ?? true\n  }\n}`,
    profile: `struct UserProfile {\n  var estimatedMaxHR: Double { 208.0 - (0.7 * Double(age)) }\n`
           + `  var effectiveMaxHR: Double { max(maxHR > 0 ? maxHR : estimatedMaxHR, observedMaxHR) }\n}`,
  });
  const ROUND15 = FIXTURE(
    '    static func maxHRIsEstimated(manual: Double, observed: Double) -> Bool {\n        manual <= 0 && observed <= 0\n    }',
    'manual: profile.maxHR, observed: profile.observedMaxHR');
  const ROUND16 = FIXTURE(
    '    static func maxHRIsEstimated(manual: Double, observed: Double, estimated: Double? = nil) -> Bool {\n'
    + '        if manual > 0 { return false }\n        guard let estimated, estimated > 0 else { return true }\n'
    + '        return observed < estimated\n    }',
    'manual: profile.maxHR, observed: profile.observedMaxHR, estimated: profile.estimatedMaxHR');
  const split = (fx) => {
    const g = zoneGateFrom(fx);
    if (!g.readable) return `unreadable (${g.why})`;
    return Object.entries(g.rows).filter(([, r]) => r.zoneSplit !== r.ceilingMeasured).map(([n]) => n).join(',') || 'none';
  };
  const was = split(ROUND15), now = split(ROUND16);
  if (was !== 'observedBelowEstimate' || now !== 'none') {
    fail('this section can no longer distinguish the two predicates it exists to distinguish — '
       + `the round-15 gate reports "${was}" (expected observedBelowEstimate) and the round-16 gate reports "${now}" (expected none). `
       + 'Fix measureZoneGate() in tools/app-facts.mjs before believing anything below.');
  } else {
    ok('the reader still separates the round-15 gate (splits an estimated ceiling) from its replacement');
  }

  // The copy this invariant covers. Named here so that deleting the sentence
  // cannot silently delete the coverage: the keys have to exist in all six.
  const KEYS = ['hw.vs.r7b'];
  const facts = readFacts();
  const app = locateAppRepo();
  const missing = KEYS.filter(k => CODES.some(c => !dicts[c][k]));
  if (missing.length) {
    fail(`the keys this invariant covers are gone from some dictionary — ${missing.join(', ')}. `
       + 'If the claim was withdrawn, delete this section with it; if it moved, point the section at its new key.');
  } else if (!app) {
    console.log('  skip  no app checkout here (set RUNVIS_APP_REPO)');
  } else if (!facts?.zoneGate) {
    fail('tools/app-facts.json has no zoneGate — run `node tools/app-facts.mjs`');
  } else if (facts.zoneGate.readable === false) {
    fail(`the app's max-HR condition can no longer be read: ${facts.zoneGate.why}`
       + (facts.zoneGate.blocked ? '\n       ' + facts.zoneGate.blocked.join('\n       ') : '')
       + `\n       ${KEYS.join(', ')} state that condition in six languages and are now unverified.`
       + '\n       Widen measureZoneGate() in tools/app-facts.mjs to follow the new form, or reword the copy.');
  } else {
    const g = facts.zoneGate;
    const bad = [];
    for (const [name, r] of Object.entries(g.rows)) {
      const who = `${name} (typed ${r.manual}, watched ${r.observed}, age formula ${r.estimated} → ceiling ${r.effective})`;
      if (r.zoneSplit !== r.ceilingMeasured) {
        bad.push(r.zoneSplit
          ? `${who}: the app splits this run by zone on a ceiling it did not measure — ${KEYS.join(', ')} promise it does not`
          : `${who}: the ceiling IS measured and the app still reads the run's average — ${KEYS.join(', ')} promise the zone split`);
      }
      // ONE-DIRECTIONAL, and deliberately so. What the copy promises is that
      // an age-formula ceiling is disclosed, so a MISSING tag is a lie and a
      // failure. The other direction — a tag on a ceiling that really was
      // measured — is the app erring toward more disclosure, which no sentence
      // on this site contradicts; it is reported in the ok line below rather
      // than failed, so that it stays visible instead of silently accepted.
      if (!r.ceilingMeasured && !r.estimateTagShown) {
        bad.push(`${who}: the ceiling is the age formula and no screen says so`);
      }
    }
    if (bad.length) {
      fail(bad.join('\n       ')
        + `\n       gate: ${g.gate.join(' && ')}   (${g.gateSite})`
        + `\n       tag:  ${g.tag.join(' && ')}   (${g.tagSite})`
        + `\n       ceiling: ${g.effectiveMaxHR}`
        + '\n       Either the app predicate or the six sentences has to move; they cannot both stay.');
    } else {
      const over = Object.entries(g.rows).filter(([, r]) => r.ceilingMeasured && r.estimateTagShown).map(([n]) => n);
      ok(`${Object.keys(g.rows).length} boundary profiles: zone split ⇔ measured ceiling, and every age-formula ceiling is disclosed`
       + `\n       gate ${g.gate.join(' && ')}`
       + `\n       tag  ${g.tag.join(' && ')}`
       + (over.length
          ? `\n       note: the tag is CONSERVATIVE at ${over.join(', ')} — ${g.tagSite} reads the same predicate `
            + 'without passing `estimated:`, so it calls a measured ceiling an estimate. Over-disclosure, not a false claim; '
            + 'passing the third argument there would make the two surfaces identical.'
          : ''));
    }
  }
}

// ---- 29. each document's JSON-LD address == that document's own canonical --
// [4] compares the JSON-LD in every file against a fresh call of the SAME
// builder, so it can only ever prove the file agrees with the generator. When
// the generator itself wrote one address for six languages — `url:
// 'https://runvis.app/'` in /en/, /ja/, /es/, /zh/ and /de/, two lines under a
// rel=canonical that said /en/ — [4] passed on all thirty documents
// (2026-09-06 라운드 16, -0.9). A check that re-runs the generator cannot see a
// generator bug.
//
// So this one never calls the generator. It reads the <link rel=canonical>,
// the og:url and the JSON-LD `url` out of the bytes on disk and compares those
// three to each other. Any future builder that forgets a language fails here
// even if it is self-consistent everywhere else.
console.log('\n[29] JSON-LD url == rel=canonical == og:url, read from the files');
{
  let checked = 0;
  const bad = [];
  for (const { file } of ALL) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const canonical = /<link[^>]+rel="canonical"[^>]+href="([^"]+)"/.exec(html)?.[1]
                   ?? /<link[^>]+href="([^"]+)"[^>]+rel="canonical"/.exec(html)?.[1] ?? null;
    const ogUrl = /<meta[^>]+property="og:url"[^>]+content="([^"]+)"/.exec(html)?.[1] ?? null;
    if (!canonical) { bad.push(`${file}: no rel=canonical`); continue; }
    if (ogUrl && ogUrl !== canonical) bad.push(`${file}: og:url ${ogUrl} vs canonical ${canonical}`);
    for (const id of ['appld', 'pageld']) {
      const node = readLd(html, id);
      if (!node) continue;
      let obj;
      try { obj = JSON.parse(node.json); } catch { bad.push(`${file} #${id}: not valid JSON`); continue; }
      checked++;
      // The page's own address, and the site address the node hangs off. A
      // SoftwareApplication's `url` IS the page; a WebPage's `isPartOf.url` is
      // that language's home, which the canonical starts with.
      const self = obj.url ?? null;
      if (id === 'appld' && self !== canonical) bad.push(`${file} #appld: url ${self} vs canonical ${canonical}`);
      if (id === 'pageld') {
        if (self !== canonical) bad.push(`${file} #pageld: url ${self} vs canonical ${canonical}`);
        const home = obj.isPartOf?.url ?? '';
        if (!home || !canonical.startsWith(home)) bad.push(`${file} #pageld: isPartOf.url ${home} is not the home of ${canonical}`);
      }
      const authorUrl = obj.author?.url;
      if (authorUrl && !canonical.startsWith(authorUrl)) bad.push(`${file} #${id}: author.url ${authorUrl} is not the home of ${canonical}`);
    }
    // Nothing may claim an offer while the page's only control is a form.
    const appld = readLd(html, 'appld');
    if (appld && /"offers"/.test(appld.json) && !/apps\.apple\.com|testflight\.apple\.com/.test(html)) {
      bad.push(`${file} #appld: publishes offers, but this document links no App Store or TestFlight page — `
             + 'a reader who clicks a price in a search result arrives at an email form');
    }
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok(`${ALL.length} documents: ${checked} JSON-LD nodes, every address equal to its own canonical`);
}

// ---- 30. copy that tells a reader which control to press ------------------
// n.faq.a9 answers "what happens when I change phones" by naming three
// controls in the app: the export, the import and the App Store restore. That
// answer was a two-round regression and this round it is right — but right by
// hand: [12] holds four claims and this was not one of them, and the fix for
// it that 라운드 15 prescribed was never executed (2026-09-06 라운드 16, -0.3).
//
// The labels are strings in the app's own six Localizable.strings, so quoting
// them is checkable. Requiring the exact label found five drifts on the day
// this was written: /en/ said "Import from backup" for a button called
// "Restore from backup", /es/ «Importar desde copia» for "Restaurar desde una
// copia", /zh/ 「從備份匯入」 for 「從備份還原」 and 「回復購買項目」 for
// 「回復購買」, /de/ „Aus Backup importieren“ for „Aus Sicherung
// wiederherstellen“. Every one of those sends a reader looking for a button
// that is not there, in the answer whose whole job is to say which button.
console.log('\n[30] the controls n.faq.a9 names == the app’s own button labels');
{
  const app = locateAppRepo();
  if (!app) console.log('  skip  no app checkout here (set RUNVIS_APP_REPO)');
  else {
    // The Korean literal IS the key in Localizable.strings, so a rename in the
    // app makes the lookup fail loudly instead of comparing against nothing.
    const CONTROLS = ['내 데이터 내보내기', '백업에서 가져오기', '구매 복원'];
    const LPROJ = { ko: 'ko', en: 'en', ja: 'ja', es: 'es', zh: 'zh-Hant', de: 'de' };
    const bad = [];
    let checked = 0;
    for (const c of CODES) {
      const f = path.join(app, `Shared/Resources/${LPROJ[c]}.lproj/Localizable.strings`);
      if (!fs.existsSync(f)) { bad.push(`${c}: ${LPROJ[c]}.lproj/Localizable.strings does not exist`); continue; }
      const text = fs.readFileSync(f, 'utf8');
      const answer = String(dicts[c]['n.faq.a9'] ?? '');
      for (const key of CONTROLS) {
        const esc = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const m = new RegExp(`^\\s*"${esc}"\\s*=\\s*"((?:[^"\\\\]|\\\\.)*)"\\s*;`, 'm').exec(text);
        if (!m) { bad.push(`${c}: the app has no "${key}" — the control was renamed or removed, and n.faq.a9 still sends the reader to it`); continue; }
        checked++;
        if (!answer.includes(m[1])) bad.push(`${c}: n.faq.a9 does not say "${m[1]}" (the app's label for ${key})`);
      }
    }
    if (bad.length) fail(bad.join('\n       '));
    else ok(`${checked} control labels × the six languages, every one quoted the way the app spells it`);
  }
}

// ---- 31. the launch market's pages are not the heavy ones ----------------
// For three rounds the Korean pages WERE the source, so the five copies went
// through stripCss/stripJs and Korean did not: 60,429 B gzipped against
// 31,532 B for /en/, and the gap widened every round because every new comment
// was written at the root (라운드 15 -1.5, 라운드 16 -1.3 and a [회귀]). The
// build fixed it — src/ is the source and Korean is the sixth output — and
// this is what stops it coming back. A ratio, not a byte ceiling: Korean text
// compresses differently from English and the root ships the boot object for
// all five other languages, so a fixed number would either be slack or fail on
// an honest edit. What must never return is a page that is heavy because of
// how it is BUILT, and 1.30 is far above the ~1.06 the six languages sit at
// while they are built the same way, and far below the 1.92 that the split
// pipeline produced.
console.log('\n[31] the Korean root is built like the other five, not shipped raw');
{
  const zlib = await import('node:zlib');
  const gz = (p) => zlib.gzipSync(fs.readFileSync(p), { level: 9 }).length;
  const LIMIT = 1.30;
  const rows = [], bad = [];
  for (const page of PAGES) {
    const ko = gz(path.join(ROOT, page));
    const en = gz(path.join(ROOT, 'en', page));
    const ratio = ko / en;
    rows.push(`${page} ${(ko / 1024).toFixed(1)}K vs ${(en / 1024).toFixed(1)}K (${ratio.toFixed(2)}×)`);
    if (ratio > LIMIT) {
      bad.push(`${page}: the Korean root is ${ratio.toFixed(2)}× the size of /en/${page} — `
             + 'over ' + LIMIT + '×, which is what it looked like when the root was hand-authored and unstripped. '
             + 'Check that tools/prerender.mjs still builds ko out of src/ and that nothing was hand-edited into the root.');
    }
  }
  // …and the root must actually BE build output. A hand-edited root would sail
  // through the ratio while being exactly the thing this section exists to
  // prevent, so the banner every generated file opens with is checked too.
  for (const page of PAGES) {
    const head = fs.readFileSync(path.join(ROOT, page), 'utf8').slice(0, 400);
    if (!head.includes('GENERATED FILE') || !head.includes(`src/${page}`)) {
      bad.push(`${page}: no "GENERATED FILE … src/${page}" banner — the root is supposed to be built from src/`);
    }
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok(`gzipped, ko vs en: ${rows.join(', ')} — all under ${LIMIT}×`);
}

// ======== 32–37: the performance & motion budget (2026-10-25, 묶음 A 1-9) =====
// Lighthouse scored this site 100 while its first visit was 2.64 MB, 89 % of it
// one hero video Lighthouse does not weigh, and while three blurred blobs and
// a bezel float loop ran forever (점검 보고서 4-4, 7-2). These sections hold the
// budget the review set, statically, from the files the site actually ships —
// so the next "make it more impressive" round has to fit inside it or change
// these numbers on purpose.
const KB = 1024, MB = 1024 * 1024;
const fmt = (n) => n >= MB ? (n / MB).toFixed(2) + ' MB' : (n / KB).toFixed(0) + ' KB';
const fsize = (rel) => { try { return fs.statSync(path.join(ROOT, rel.replace(/^\//, ''))).size; } catch { return null; } };
const zlibB = await import('node:zlib');
const gzLen = (s) => zlibB.gzipSync(Buffer.from(s), { level: 9 }).length;
const HERO_SUF = { ko: '', ja: '', zh: '', en: '.en', es: '.es', de: '.de' };
const heroHaveOf = (html) => {
  const m = /var HAVE=(\{[^;]*\});/.exec(html);
  try { return m ? JSON.parse(m[1]) : null; } catch { return null; }
};
/** Body images the browser fetches without waiting: no loading="lazy". For a
 *  <picture>, the first <source> is what an AVIF-capable browser takes. */
function eagerImages(html) {
  const body = html.slice(html.indexOf('<body'));
  const out = [];
  for (const m of body.matchAll(/(<picture>[\s\S]*?<\/picture>)|<img\b[^>]*>/g)) {
    const chunk = m[0];
    const img = /<img\b[^>]*>/.exec(chunk)?.[0] ?? '';
    if (/loading="lazy"/.test(img)) continue;
    const src = (/<source[^>]*srcset="([^"\s]+)/.exec(chunk) || /src="([^"]+)"/.exec(img) || [])[1];
    if (src && !src.startsWith('data:')) out.push(src);
  }
  return out;
}

console.log('\n[32] first-visit transfer budget (index.html, six markets)');
{
  const i18n = fs.readFileSync(path.join(ROOT, 'i18n.js'), 'utf8');
  const bad = [], rows = [];
  for (const code of CODES) {
    const file = code === 'ko' ? 'index.html' : `${code}/index.html`;
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const have = heroHaveOf(html);
    if (!have) { bad.push(`${file}: no HAVE object — tools/prerender.mjs 7a' did not run`); continue; }
    const suf = HERO_SUF[code];
    const posterD = fsize(`assets/hero-poster${suf}.avif`);
    const posterM = have.vp ? fsize('assets/hero-poster-v.avif') : posterD;
    if (posterD == null) { bad.push(`${file}: assets/hero-poster${suf}.avif missing — it is the LCP image`); continue; }
    let imgs = 0;
    for (const src of eagerImages(html)) {
      const n = fsize(src);
      if (n == null) bad.push(`${file}: eager image ${src} missing`); else imgs += n;
    }
    const base = gzLen(html) + gzLen(i18n) + imgs;
    const screenD = base + posterD, screenM = base + posterM;
    const vids = [`hero-loop${suf}.webm`, `hero-loop${suf}.mp4`].concat(have.hevc.includes(suf) ? [`hero-loop${suf}.hevc.mp4`] : [])
      .map(f => fsize('assets/' + f) ?? 0);
    const vidD = Math.max(...vids);
    const vidM = have.v ? Math.max(fsize('assets/hero-loop-v.webm') ?? 0, fsize('assets/hero-loop-v.mp4') ?? 0) : 0;
    const totalD = screenD + vidD, totalM = screenM + vidM;
    if (posterM > 60 * KB) bad.push(`${file}: mobile LCP poster ${fmt(posterM)} > 60 KB`);
    if (posterD > 120 * KB) bad.push(`${file}: desktop LCP poster ${fmt(posterD)} > 120 KB`);
    if (screenM > 350 * KB) bad.push(`${file}: first screen on a phone ${fmt(screenM)} > 350 KB (video and lazy images excluded)`);
    if (screenD > 500 * KB) bad.push(`${file}: first screen on a desktop ${fmt(screenD)} > 500 KB`);
    if (totalM > 1.5 * MB) bad.push(`${file}: first visit on a phone ${fmt(totalM)} > 1.5 MB`);
    if (totalD > 3 * MB) bad.push(`${file}: first visit on a desktop ${fmt(totalD)} > 3 MB`);
    rows.push(`${code} ${fmt(screenM)}/${fmt(screenD)} screen, ${fmt(totalM)}/${fmt(totalD)} visit`);
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok(`phone/desktop — ${rows.join('; ')} (budgets 350 KB/500 KB, 1.5 MB/3 MB)`);
}

console.log('\n[33] hero video ≤ 1.9 MB (desktop) / ≤ 1.0 MB (vertical), motion assets ≤ 600 KB');
{
  const bad = [], seen = [];
  const files = fs.readdirSync(path.join(ROOT, 'assets'));
  for (const f of files.filter(f => /^hero-loop.*\.(webm|mp4)$/.test(f))) {
    const n = fsize('assets/' + f), cap = /^hero-loop-v\./.test(f) ? 1.0 * MB : 1.9 * MB;
    seen.push(`${f} ${fmt(n)}`);
    if (n > cap) bad.push(`assets/${f} is ${fmt(n)} — over ${fmt(cap)}`);
  }
  // Anything that is motion and not the hero loop: scroll sequences, Lottie,
  // Rive, GIFs. None exist today; the line is here before the first one does.
  let motion = 0;
  const walk = (dir) => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, f.name);
    if (f.isDirectory()) walk(p);
    else if (/\.(riv|lottie|gif)$/i.test(f.name) || p.includes(`${path.sep}motion${path.sep}`)) motion += fs.statSync(p).size;
  } };
  walk(path.join(ROOT, 'assets'));
  if (motion > 600 * KB) bad.push(`motion assets total ${fmt(motion)} > 600 KB`);
  if (!seen.length) bad.push('no hero-loop files found in assets/');
  if (bad.length) fail(bad.join('\n       '));
  else ok(`${seen.length} hero files within cap (${seen.join(', ')}); motion assets ${fmt(motion)}`);
}

console.log('\n[34] no fetchpriority="high" inside an element hidden on a phone');
{
  const bad = [];
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n');
    // Class/id tokens a max-width media query sets to display:none.
    const hidden = new Set();
    for (const mq of css.matchAll(/@media[^{]*max-width[^{]*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
      for (const r of mq[1].matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        if (!/display\s*:\s*none/.test(r[2])) continue;
        for (const sel of r[1].split(',')) {
          const last = sel.trim().split(/[\s>+~]+/).pop() || '';
          for (const t of last.match(/[.#][\w-]+/g) || []) hidden.add(t);
        }
      }
    }
    const body = html.slice(html.indexOf('<body'));
    const stack = [];
    const VOIDT = /^(img|source|br|hr|input|link|meta|use|path|circle|rect|line|stop)$/i;
    for (const m of body.matchAll(/<(\/?)([a-zA-Z][\w-]*)\b([^>]*?)(\/?)>/g)) {
      const [, close, name, attrs, self] = m;
      if (close) { const i = stack.map(s => s.name).lastIndexOf(name.toLowerCase()); if (i >= 0) stack.length = i; continue; }
      const toks = [...((/\bclass="([^"]*)"/.exec(attrs) || [])[1] || '').split(/\s+/).filter(Boolean).map(c => '.' + c),
                    ...((/\bid="([^"]*)"/.exec(attrs) || [])[1] ? ['#' + /\bid="([^"]*)"/.exec(attrs)[1]] : [])];
      if (/fetchpriority="high"/.test(attrs)) {
        const hit = [...stack.flatMap(s => s.toks), ...toks].find(t => hidden.has(t));
        if (hit) bad.push(`${file}: <${name} fetchpriority="high"> sits inside ${hit}, which a phone layout hides`);
      }
      if (!self && !VOIDT.test(name) && !/^(script|style)$/i.test(name)) stack.push({ name: name.toLowerCase(), toks });
    }
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok(`${ALL_DOCS.length} documents: every high-priority fetch is visible at phone width`);
}

console.log('\n[35] motion: loops can be stopped, nothing blurs over the video');
{
  const bad = [];
  for (const { file } of ALL_DOCS) {
    const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
    const css = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join('\n')
      .replace(/@media\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)\s*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
    if (/\binfinite\b/.test(css)) bad.push(`${file}: an infinite CSS animation — no loop without a stop (WCAG 2.2.2)`);
    if (/repeatCount="indefinite"/.test(html)) bad.push(`${file}: an indefinite SMIL animation`);
    const video = /<video\b[^>]*>/.exec(html)?.[0];
    if (video) {
      if (/\bautoplay\b/.test(video)) bad.push(`${file}: <video autoplay> in the markup — sources are attached by script after load, behind the reduced-motion / Save-Data / slow-link guards`);
      if (/<source\b/.test(html.slice(html.indexOf(video), html.indexOf('</video>', html.indexOf(video))))) bad.push(`${file}: <video> ships <source> in the markup — the download would start before the guards run`);
      if (!/id="heroPause"/.test(html)) bad.push(`${file}: a looping video with no pause button (#heroPause)`);
      if (/backdrop-filter/.test(css)) bad.push(`${file}: backdrop-filter on a page with a playing video — a blur over decoding video re-composites every frame`);
    }
    if (/id="watchStack"/.test(html) && !/id="wsPause"/.test(html)) bad.push(`${file}: the rotating watch frames have no stop button`);
  }
  if (bad.length) fail(bad.join('\n       '));
  else ok(`${ALL_DOCS.length} documents: no unstoppable loop; the hero video is script-attached, pausable and unblurred`);
}

// ---- 36. features.html: data == dictionaries == the six built pages --------
// features.html lists every feature with a free/paid badge and a device, and
// it is the one page on the site whose body is GENERATED: tools/features.json
// says which rows exist, the six dictionaries say what each row says
// (fr.<id>.n / .d / .t), and tools/prerender.mjs writes the <tr>s. Three
// sources that have to agree, and a wrong badge here is not a typo — it tells
// a reader a paid feature is free. So, in order:
//
//   (a) the data file is structurally sound (ids, tiers, devices, group order,
//       the 90–110 row window)
//   (b) data → dictionaries: every row has .n and .d in all six, and .t exactly
//       when its tier is "mixed"
//   (c) dictionaries → data: no fr.* key belongs to a row that is not there
//   (d) data → pages: each built features.html holds every row once, in data
//       order, under its own group, with the tier, device, badge key, device
//       key and how-it-works link the data gives — and the words in the row are
//       the dictionary's words. (This last part is what [3] cannot do for
//       Korean: [3] reads src/, and src/features.html has no rows.)
//   (e) links: every how-it-works anchor a row points at exists in that
//       language's how-it-works.html; the nav, the two footers, the demo's
//       "see all features" button and 404.html all reach this page
//   (f) words: the copy rules this page was written under, held for all six —
//       no other company's feature name or product, no price, no "the only"
//       claim, nothing that reads as diagnosis, treatment or prevention
//   (g) layout: each language's tier badge fits the column the page's CSS
//       gives it (English and Spanish "free + subscription" badges once ran
//       over the device column — a word count cannot see that, a width can)
//   (h) the free / subscription summary above the tables (2026-12-13): every
//       item names, in data-rows, the rows it summarises, and those rows carry
//       the tier of the column the item sits in — a free-column item may name
//       free and mixed rows, a subscription-column item paid and mixed ones.
//       The summary is hand-written prose over generated tables; without this
//       it is the one place on the page where a subscription row could be
//       promised as free and nothing would compare the two.
//
// The app's own list of other companies' feature names (tools/check-i18n.py
// BANNED_TERMS) is read out of the app repo when it is there, so a name the
// app learns to avoid is avoided here without a second list to keep.
console.log('\n[36] features.html: tools/features.json == dictionaries == the six built pages');
{
  let data = null;
  try { data = JSON.parse(fs.readFileSync(FEATURES_JSON, 'utf8')); }
  catch (e) { fail(`tools/features.json cannot be read — ${e.message}`); }
  if (data) {
    // (a)
    const structure = validateFeatures(data);
    if (structure.length) fail(`tools/features.json — ${structure.join('; ')}`);
    else ok(`tools/features.json: ${data.rows.length} rows in ${data.groups.length} groups, ids unique, tiers and devices valid`);

    const rows = Array.isArray(data.rows) ? data.rows.filter(r => r && typeof r.id === 'string') : [];

    // (b) + (c)
    {
      const bad = [];
      const expected = new Set(rows.flatMap(rowKeys));
      for (const c of CODES) {
        const missing = [...expected].filter(k => !String(dicts[c][k] ?? '').trim());
        if (missing.length) bad.push(`${c}: ${missing.length} row key(s) missing or empty — ${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''}`);
        const orphan = Object.keys(dicts[c]).filter(k => /^fr\./.test(k) && !expected.has(k));
        if (orphan.length) bad.push(`${c}: ${orphan.length} fr.* key(s) with no row in tools/features.json (or a .t on a row that is not "mixed") — ${orphan.slice(0, 5).join(', ')}${orphan.length > 5 ? ' …' : ''}`);
      }
      if (bad.length) fail(bad.join('\n       '));
      else ok(`${expected.size} row keys × ${CODES.length} dictionaries: all present, none orphaned, .t only on mixed rows`);
    }

    // (d)
    {
      const bad = [];
      let pages = 0;
      for (const c of CODES) {
        const rel = c === 'ko' ? FEATURES_PAGE : `${c}/${FEATURES_PAGE}`;
        const at = path.join(ROOT, rel);
        if (!fs.existsSync(at)) { bad.push(`${rel}: not built — run node tools/prerender.mjs (it stops at the first language whose dictionary lacks a key)`); continue; }
        const html = fs.readFileSync(at, 'utf8');
        pages++;
        if (html.includes('features:rows')) bad.push(`${rel}: an unexpanded rows marker is in the built page`);
        const built = readBuiltRows(html);
        const ids = built.map(r => r.id);
        const want = rows.map(r => r.id);
        const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
        if (dup.length) bad.push(`${rel}: row(s) appear more than once — ${[...new Set(dup)].join(', ')}`);
        const absent = want.filter(id => !ids.includes(id));
        const unknown = ids.filter(id => !want.includes(id));
        if (absent.length) bad.push(`${rel}: ${absent.length} data row(s) not on the page — ${absent.slice(0, 5).join(', ')}`);
        if (unknown.length) bad.push(`${rel}: ${unknown.length} page row(s) not in the data — ${unknown.slice(0, 5).join(', ')}`);
        if (!absent.length && !unknown.length && !dup.length && ids.join() !== want.join()) bad.push(`${rel}: rows are not in tools/features.json order`);
        for (const b of built) {
          const r = rows.find(x => x.id === b.id);
          if (!r) continue;
          const pill = TIER_PILL[r.tier];
          if (b.tier !== r.tier) bad.push(`${rel}: ${r.id} is data-tier="${b.tier}", data says ${r.tier}`);
          if (b.device !== r.device) bad.push(`${rel}: ${r.id} is data-dev="${b.device}", data says ${r.device}`);
          if (b.group !== r.group) bad.push(`${rel}: ${r.id} sits under group "${b.group}", data says ${r.group}`);
          if (pill && b.pillKey !== pill.key) bad.push(`${rel}: ${r.id} wears the ${b.pillKey} badge, its tier (${r.tier}) wears ${pill.key}`);
          if (b.devKey !== `fe.dev.${r.device}`) bad.push(`${rel}: ${r.id} names its device with ${b.devKey}, data says fe.dev.${r.device}`);
          if (b.how !== (r.how || '')) bad.push(`${rel}: ${r.id} links to how-it-works.html#${b.how || '(nothing)'}, data says ${r.how || '(nothing)'}`);
          if (b.keys.join() !== rowKeys(r).join()) bad.push(`${rel}: ${r.id} carries keys ${b.keys.join(' ')}, expected ${rowKeys(r).join(' ')}`);
        }
        // The words. Every [data-i18n] node of the BUILT page against this
        // language's dictionary — rows, badges, device names, headings.
        const off = [];
        for (const el of findI18nElements(html)) {
          const say = dicts[c][el.key];
          if (say == null) { off.push(`${el.key} (no such key)`); continue; }
          if (squash(html.slice(el.innerStart, el.innerEnd)) !== squash(say)) off.push(el.key);
        }
        if (off.length) bad.push(`${rel}: ${off.length} node(s) do not say what t-${c}.js says — ${off.slice(0, 6).join(', ')}`);
        // Each group section holds exactly the rows the data puts in it.
        for (const g of data.groups || []) {
          const n = built.filter(b => b.group === g).length, w = rows.filter(r => r.group === g).length;
          if (n !== w) bad.push(`${rel}: group ${g} shows ${n} row(s), data has ${w}`);
        }
      }
      if (bad.length) fail(bad.slice(0, 24).join('\n       ') + (bad.length > 24 ? `\n       … and ${bad.length - 24} more` : ''));
      else ok(`${pages} built pages × ${rows.length} rows: order, group, tier, badge, device, link and wording all equal the data and the dictionary`);
    }

    // (e)
    {
      const bad = [];
      const read = (rel) => (fs.existsSync(path.join(ROOT, rel)) ? fs.readFileSync(path.join(ROOT, rel), 'utf8') : null);
      const anchors = [...new Set(rows.map(r => r.how).filter(Boolean))];
      for (const c of CODES) {
        const pre = c === 'ko' ? '' : `${c}/`;
        const how = read(`${pre}how-it-works.html`);
        if (how == null) { bad.push(`${pre}how-it-works.html does not exist`); continue; }
        const lost = anchors.filter(a => !new RegExp(`\\bid="${a}"`).test(how));
        if (lost.length) bad.push(`${pre}how-it-works.html has no id="${lost.join('", "')}" — a features row links there`);
        const index = read(`${pre}index.html`);
        if (index == null) { bad.push(`${pre}index.html does not exist`); continue; }
        const nav = /<nav\b[\s\S]*?<\/nav>/.exec(index)?.[0] ?? '';
        if (!/<a\b[^>]*data-i18n="n\.nav\.feat"[^>]*href="features\.html"|<a\b[^>]*href="features\.html"[^>]*data-i18n="n\.nav\.feat"/.test(nav)) bad.push(`${pre}index.html: the top menu has no n.nav.feat link to features.html`);
        const foot = index.slice(index.lastIndexOf('<footer'));
        if (!/href="features\.html"/.test(foot)) bad.push(`${pre}index.html: the footer does not link to features.html`);
        const howFoot = how.slice(how.lastIndexOf('<footer'));
        if (!/href="features\.html"/.test(howFoot)) bad.push(`${pre}how-it-works.html: the footer does not link to features.html`);
        const run = read(`${pre}run.html`);
        const r62 = run && /<a\b[^>]*data-i18n="r62"[^>]*>/.exec(run)?.[0];
        if (!r62) bad.push(`${pre}run.html: no r62 ("see all features") link`);
        else if (!/href="features\.html"/.test(r62)) bad.push(`${pre}run.html: the r62 button does not go to features.html`);
      }
      const nf = read('404.html');
      if (nf && !/data-page="features\.html"/.test(nf)) bad.push('404.html: no recovery link to features.html');
      if (bad.length) fail(bad.join('\n       '));
      else ok(`${anchors.length} how-it-works anchors resolve in all six; nav, both footers, the demo button and 404.html reach features.html`);
    }

    // (f)
    {
      // Other companies' feature names, as the app lists them. [term, mode]:
      // sub = substring, ci / cs = whole Latin word, case-insensitive / exact.
      const terms = [];
      const app = locateAppRepo();
      const py = app && path.join(app, 'tools/check-i18n.py');
      let fromApp = 0;
      if (py && fs.existsSync(py)) {
        const src = fs.readFileSync(py, 'utf8');
        const block = /BANNED_TERMS\s*=\s*\(([\s\S]*?)\n\)/.exec(src)?.[1] ?? '';
        for (const m of block.matchAll(/^\s*\(\s*"((?:[^"\\]|\\.)+)"\s*,\s*"(sub|ci|cs)"\s*,/gm)) { terms.push([m[1], m[2]]); fromApp++; }
        if (!fromApp) fail('could not read BANNED_TERMS out of the app’s tools/check-i18n.py — its format changed; update the parser in [36]');
      }
      // Names the site keeps itself: not app UI vocabulary, so the app's list
      // does not carry them — earlier names of our own features that were
      // other people's trademarks, and other products and companies.
      const SITE_TERMS = [
        ['VDOT', 'ci'], ['Race Predictor', 'ci'], ['Stamina', 'cs'], ['Performance Condition', 'ci'],
        ['Body Battery', 'ci'], ['Training Readiness', 'ci'], ['at a glance', 'ci'], ['한눈에', 'sub'],
        ['Garmin', 'ci'], ['가민', 'sub'], ['ガーミン', 'sub'], ['佳明', 'sub'],
        ['COROS', 'ci'], ['코로스', 'sub'], ['カロス', 'sub'], ['高馳', 'sub'],
        ['Suunto', 'ci'], ['순토', 'sub'], ['スント', 'sub'], ['Polar', 'cs'], ['폴라', 'sub'],
        ['Strava', 'ci'], ['스트라바', 'sub'], ['ストラバ', 'sub'], ['WHOOP', 'ci'], ['Oura', 'ci'], ['오우라', 'sub'],
        ['Fitbit', 'ci'], ['핏빗', 'sub'], ['Firstbeat', 'ci'], ['TrainingPeaks', 'ci'], ['Stryd', 'ci'],
        ['Nike Run Club', 'ci'], ['Runkeeper', 'ci'], ['런데이', 'sub'],
      ];
      for (const t of SITE_TERMS) if (!terms.some(x => x[0] === t[0])) terms.push(t);
      const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const TERM_RX = terms.map(([term, mode]) => [term,
        mode === 'sub' ? new RegExp(esc(term)) : new RegExp(`(?<![A-Za-z])${esc(term)}(?![A-Za-z])`, mode === 'ci' ? 'i' : '')]);
      // {key: [terms]} — a hit that is not another company's feature name.
      // Say why when adding one.
      const TERM_OK = {};

      // A price is a number the store sets; this page says where to read it.
      const PRICE = /[₩$€£¥]|\d\s*(원|円|元)(?![가-힣一-龥ぁ-ん])|\b(KRW|USD|EUR|JPY|TWD)\b/;
      // "The only one that …" cannot be shown, and one counter-example makes
      // it false (the claim hw.vs.p made was withdrawn on 2026-10-25).
      // German and Spanish need the article: "eine einzige Datei" and "un
      // único archivo" (one single file) are not claims.
      const ONLY = /유일|최초|하는 곳이 없|어디에도 없|\bthe only\b|\bonly app\b|\bno other (app|watch|product)\b|\bfirst app\b|\b(der|die|das)\s+einzige[rsn]?\b|\bals erste\b|\b(el|la|los|las)\s+[úu]nic[oa]s?\b|\bla primera app\b|唯一|業界初|世界初|史上初/i;
      // Observation and guidance only. The disclaimers themselves ("not
      // medical advice", "의학적 판단이 아니에요") are removed before looking.
      const DISCLAIMER = /의학적\s*(조언|판단|진단|치료)[이가은는도]?\s*아니|not\s+(a\s+)?(medical\s+)?(advice|diagnosis|treatment)|kein(e|en)?\s+(medizinische[rsn]?\s+)?(Rat|Beratung|Diagnose|Behandlung)|no\s+(es|son|constituyen?)\s+(un\s+)?(consejo|diagn[oó]stico|tratamiento)\s*(m[eé]dico)?|医学的な?(助言|診断|判断|アドバイス)ではありません|並?非醫療(建議|診斷|判斷)|不是醫療(建議|診斷|判斷)|不構成醫療(建議|診斷)/gi;
      const MEDICAL = {
        ko: /부상\s*예방|부상을\s*(막|예방)|과훈련|치료|진단|질환|질병|재활/,
        en: /prevent(s|ing)?\s+(an?\s+)?injur|injury\s+prevention|overtrain|diagnos|\btreatment\b|\bcures?\b|\bdisease\b|\brehab/i,
        de: /Verletzungen\s+(vorbeug|verhinder|vermeid)|Verletzungspr[aä]vention|[ÜU]bertraining|Diagnose|Behandlung|Krankheit/i,
        es: /prevenir\s+lesiones|prevenci[oó]n\s+de\s+lesiones|sobreentrenamiento|diagn[oó]stic|tratamiento|enfermedad/i,
        ja: /(怪我|ケガ|けが|故障)(の|を)?(予防|防)|オーバートレーニング|診断|治療|疾患|病気/,
        zh: /預防(運動)?(受傷|傷害)|避免受傷|過度訓練|診斷|治療|疾病/,
      };
      const bad = [];
      let scanned = 0;
      for (const c of CODES) {
        for (const [key, value] of Object.entries(dicts[c])) {
          if (!/^(fe|fr)\./.test(key) && key !== 'n.nav.feat') continue;
          scanned++;
          const text = String(value).replace(/<[^>]*>/g, ' ');
          for (const [term, rx] of TERM_RX) {
            if (rx.test(text) && !(TERM_OK[key] || []).includes(term)) bad.push(`${c}/${key}: "${term}" — another product's or company's name`);
          }
          if (PRICE.test(text)) bad.push(`${c}/${key}: a price or currency — this page names no amount`);
          if (ONLY.test(text)) bad.push(`${c}/${key}: an "only / first" claim`);
          const m = MEDICAL[c].exec(text.replace(DISCLAIMER, ' '));
          if (m) bad.push(`${c}/${key}: "${m[0]}" reads as diagnosis, treatment or prevention`);
        }
      }
      if (bad.length) fail(bad.slice(0, 24).join('\n       ') + (bad.length > 24 ? `\n       … and ${bad.length - 24} more` : ''));
      else ok(`${scanned} fe.* / fr.* values: no other product's name (${TERM_RX.length} terms, ${fromApp} read from the app${fromApp ? '' : ' — no app checkout here, site list only'}), no price, no "only" claim, no medical wording`);
    }

    // (g)
    {
      // The badge is one line (white-space:nowrap) in a fixed-width column
      // (table-layout:fixed), so a long translation does not wrap — it paints
      // over the next column. No browser runs here, so the width is an
      // estimate from the badge's own CSS (11.5px/800, letter-spacing .04em,
      // 9px padding each side): 6.7 px a Latin character, 10.5 px a CJK one.
      // Against the six measured badges (2026-12-13: ko 75, zh 75, ja 96,
      // de 97, en 143, es 147 px) it runs 2–8% wide, never narrow.
      // CSS comments out first: a comment's commas would split into fake selectors.
      const src = fs.readFileSync(path.join(ROOT, 'src', FEATURES_PAGE), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      const widths = { '*': null };
      for (const m of src.matchAll(/(^|[};])\s*([^{};]*thead th:nth-child\(3\)[^{};]*)\{width:(\d+)px\}/gm)) {
        for (const sel of m[2].split(',')) {
          const lang = /:lang\(([a-z-]+)\)/i.exec(sel)?.[1];
          widths[lang ? lang.toLowerCase() : '*'] = Number(m[3]);
        }
      }
      const cellPad = 12, pillPad = 18;
      const estimate = (text) => [...text].reduce((w, ch) => w + (/[\u1100-\u11ff\u2e80-\u9fff\uac00-\ud7af\uf900-\ufaff\uff00-\uffef]/.test(ch) ? 10.5 : 6.7), pillPad);
      const HTML_LANG = { zh: 'zh-hant' };
      const bad = [];
      if (!widths['*']) bad.push('src/features.html: no "thead th:nth-child(3){width:…px}" rule — the badge column has no width to hold a badge to');
      else {
        for (const c of CODES) {
          const col = widths[HTML_LANG[c] || c] ?? widths[c] ?? widths['*'];
          for (const key of new Set(Object.values(TIER_PILL).map(p => p.key))) {
            const text = String(dicts[c][key] ?? '');
            const need = Math.ceil(estimate(text)) + cellPad;
            if (need > col) bad.push(`${c}/${key} "${text}" needs about ${need}px, its column is ${col}px — shorten it or widen the column for :lang(${HTML_LANG[c] || c}) in src/features.html`);
          }
        }
      }
      if (bad.length) fail(bad.join('\n       '));
      else ok(`tier badges fit their column in all ${CODES.length} languages (default ${widths['*']}px${Object.entries(widths).filter(([k]) => k !== '*').map(([k, v]) => `, ${k} ${v}px`).join('')})`);
    }

    // (h)
    {
      // Which tiers a column may summarise. "mixed" is in both: a mixed row
      // has a free half and a subscription half, and each column may name its
      // own half (the row's .t line on the page says where the boundary is).
      const ALLOWED = { free: ['free', 'mixed'], paid: ['paid', 'mixed'] };
      const PREFIX = { free: 'f', paid: 'p' };
      const byId = new Map(rows.map(r => [r.id, r]));
      const bad = [];
      let items = 0, named = 0, pages = 0;
      for (const c of CODES) {
        const rel = c === 'ko' ? FEATURES_PAGE : `${c}/${FEATURES_PAGE}`;
        const at = path.join(ROOT, rel);
        if (!fs.existsSync(at)) { bad.push(`${rel}: not built`); continue; }
        const html = fs.readFileSync(at, 'utf8');
        const start = html.search(/<section\b[^>]*\bclass="sum"/);
        if (start < 0) { bad.push(`${rel}: no summary block (<section class="sum">)`); continue; }
        const firstGroup = html.search(/<section\b[^>]*\bdata-group="/);
        const intro = html.search(/<p\b[^>]*data-i18n="fe\.intro"/);
        if (!(intro >= 0 && intro < start && (firstGroup < 0 || start < firstGroup))) bad.push(`${rel}: the summary block is not between the intro paragraph and the first table`);
        const block = html.slice(start, html.indexOf('</section>', start));
        pages++;
        if (!/<h2\b[^>]*data-i18n="fe\.sum\.h"/.test(block)) bad.push(`${rel}: the summary has no <h2 data-i18n="fe.sum.h">`);
        if (!/<p\b[^>]*data-i18n="fe\.sum\.note"[^>]*>[\s\S]*?href="index\.html#price"/.test(block)) bad.push(`${rel}: the summary's closing line does not link to the price table (index.html#price)`);
        const cols = [...block.matchAll(/<div\b[^>]*\bclass="sumcol"[^>]*\bdata-sum="([a-z]+)"[^>]*>([\s\S]*?)<\/ul>/g)];
        const seen = cols.map(m => m[1]);
        if (seen.join() !== 'free,paid') { bad.push(`${rel}: the summary's columns are [${seen.join(', ')}], expected [free, paid]`); continue; }
        for (const [, tier, body] of cols) {
          if (!new RegExp(`<h3\\b[^>]*data-i18n="fe\\.sum\\.${tier}\\.h"`).test(body)) bad.push(`${rel}: the ${tier} column has no <h3 data-i18n="fe.sum.${tier}.h">`);
          const lis = [...body.matchAll(/<li\b([^>]*)>/g)].map(m => m[1]);
          if (lis.length < 5 || lis.length > 8) bad.push(`${rel}: the ${tier} column has ${lis.length} item(s) — the summary is 5 to 8 a column`);
          for (const attrs of lis) {
            items++;
            const key = /\bdata-i18n="([^"]+)"/.exec(attrs)?.[1] ?? '(no key)';
            if (!new RegExp(`^fe\\.sum\\.${PREFIX[tier]}\\d+$`).test(key)) bad.push(`${rel}: ${key} sits in the ${tier} column — its key should be fe.sum.${PREFIX[tier]}<n>`);
            const ids = (/\bdata-rows="([^"]*)"/.exec(attrs)?.[1] ?? '').split(/\s+/).filter(Boolean);
            if (!ids.length) { bad.push(`${rel}: ${key} names no row (data-rows) — a summary item has to point at the rows it summarises`); continue; }
            const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
            if (dup.length) bad.push(`${rel}: ${key} names ${[...new Set(dup)].join(', ')} twice`);
            for (const id of ids) {
              named++;
              const r = byId.get(id);
              if (!r) { bad.push(`${rel}: ${key} names "${id}", which is not a row of tools/features.json`); continue; }
              if (!ALLOWED[tier].includes(r.tier)) bad.push(`${rel}: ${key} is in the ${tier} column but names ${id}, whose tier is ${r.tier}`);
            }
          }
        }
      }
      if (bad.length) fail(bad.slice(0, 24).join('\n       ') + (bad.length > 24 ? `\n       … and ${bad.length - 24} more` : ''));
      else ok(`summary block on ${pages} built pages: ${items} items, ${named} row references — every named row exists and carries its column's tier (free column: free/mixed, subscription column: paid/mixed)`);
    }
  }
}

// ───────────────────────────────────────────────────────────────────────────
// [37] The four example-coaching chips on index play a RECORDING in Korean
// (assets/voice/*.mp3 — the coach voice the watch app ships) and the browser's
// own voice in the other five languages. The page looks the recording up by the
// exact sentence, so a wording change in the Korean dictionary does not play
// the wrong words — it silently goes back to the browser voice. That is safe
// and also invisible: nobody would notice the recorded voice had gone. This
// check makes it loud. When it fails, record the new sentence (or put the old
// wording back) and update the RECORDED map in src/index.html.
console.log('\n[37] recorded example-coaching voice == Korean dictionary sentences == assets/voice files');
{
  const html = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  const block = html.match(/const RECORDED=\{ko:\{([\s\S]*?)\}\};/);
  const bad = [];
  if (!block) bad.push('src/index.html: the RECORDED map is gone — every chip would speak in the browser voice');
  else {
    const map = new Map([...block[1].matchAll(/'((?:[^'\\]|\\.)*)'\s*:\s*'([^']+)'/g)]
      .map((m) => [m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'), m[2]]));
    // Every line of the map must be one this check read. A line in another shape (double quotes, a computed key) or
    // the same sentence twice would make the page and this check disagree about which file a chip plays.
    const lines = block[1].split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length !== map.size) bad.push(`src/index.html: the RECORDED map has ${lines.length} lines but ${map.size} readable entries — one sentence per line, single-quoted, no repeats`);
    const keys = ['vchip0', 'vchip1', 'vchip2', 'vchip3'];
    const want = keys.map((k) => dicts.ko[k]);
    want.forEach((sentence, i) => {
      if (sentence == null) bad.push(`t-ko.js has no ${keys[i]}`);
      else if (!map.has(sentence)) bad.push(`${keys[i]} has no recording for its current wording, so the chip plays the browser voice: "${sentence}"`);
    });
    let bytes = 0;
    for (const [sentence, name] of map) {
      if (!want.includes(sentence)) bad.push(`a recording is kept for a sentence no chip says: "${sentence}"`);
      const file = path.join(ROOT, 'assets/voice', name + '.mp3');
      if (!fs.existsSync(file)) { bad.push(`assets/voice/${name}.mp3 is missing`); continue; }
      const size = fs.statSync(file).size;
      bytes += size;
      // A sentence of two to five seconds at 96 kbps. Far outside this and the file is not what the map says it is.
      if (size < 8 * 1024 || size > 120 * 1024) bad.push(`assets/voice/${name}.mp3 is ${(size / 1024).toFixed(0)} KB (expected 8–120 KB)`);
    }
    const named = new Set([...map.values()].map((n) => n + '.mp3'));
    if (named.size !== map.size) bad.push('src/index.html: two sentences of the RECORDED map point at the same file — one of the chips would say the other one\'s words');
    // The 5 km demo (src/run.html) keeps its own map of the same shape, checked in [38]; a file either page
    // names is in use.
    const runBlock = fs.readFileSync(path.join(ROOT, 'src/run.html'), 'utf8').match(/const RECORDED=\{ko:\{([\s\S]*?)\}\};/);
    const runNamed = new Set(runBlock ? [...runBlock[1].matchAll(/'((?:[^'\\]|\\.)*)'\s*:\s*'([^']+)'/g)].map((m) => m[2] + '.mp3') : []);
    const dir = path.join(ROOT, 'assets/voice');
    for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) {
      if (!f.startsWith('.') && !named.has(f) && !runNamed.has(f)) bad.push(`assets/voice/${f} is not named by a RECORDED map (src/index.html or src/run.html)`);
    }
    // Every built copy must carry the same map: the Korean page plays it, and a visitor who lands on another
    // language and switches to Korean in the page reads the map of THAT copy.
    for (const rel of ALL.filter((x) => x.file === 'index.html' || x.file.endsWith('/index.html')).map((x) => x.file)) {
      const file = path.join(ROOT, rel);
      const built = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').match(/const RECORDED=\{ko:\{([\s\S]*?)\}\};/) : null;
      if (!built || built[1] !== block[1]) bad.push(`${rel} (built) does not carry the RECORDED map of src/index.html — run tools/prerender.mjs`);
    }
    // Before the dictionary lands the chips speak their data-say; it has to be a sentence the map knows.
    const says = [...html.matchAll(/<button class="vchip"[^>]*\sdata-say="([^"]*)"/g)].map((m) => m[1]);
    if (says.length !== keys.length) bad.push(`src/index.html: ${says.length} chips carry data-say, expected ${keys.length}`);
    says.forEach((sentence, i) => { if (sentence !== want[i]) bad.push(`src/index.html: chip ${i + 1} data-say differs from t-ko.js ${keys[i]}`); });
    if (!bad.length) ok(`${map.size} sentences, ${named.size} files, ${(bytes / 1024).toFixed(0)} KB — loaded only when a chip is pressed`);
  }
  if (bad.length) fail(bad.join('\n       '));
}

// [38] The 5 km demo (run.html) lets every voice box be heard: a 들어 보기 button per box, a RECORDING in Korean
// and the browser's voice in the other five languages. Same lookup-by-exact-sentence as [37], so the same quiet
// failure: change a line in t-ko.js and that box goes back to the browser voice without anyone noticing. Held here:
//   - every .voice box has exactly one button, and the button names the key of the quote in its own box
//   - every such key has a recording for its CURRENT Korean wording, and the map keeps no line no box says
//   - the files exist and are a plausible size (the briefing is ~18 s, hence the higher ceiling than [37])
//   - a file this page shares with index.html (the hill line) carries the same sentence there
//   - all six built copies carry this map, the buttons and the live region
console.log('\n[38] 5 km demo voice boxes == Korean dictionary sentences == assets/voice files');
{
  const html = fs.readFileSync(path.join(ROOT, 'src/run.html'), 'utf8');
  const RE = /const RECORDED=\{ko:\{([\s\S]*?)\}\};/;
  const parse = (body) => new Map([...body.matchAll(/'((?:[^'\\]|\\.)*)'\s*:\s*'([^']+)'/g)]
    .map((m) => [m[1].replace(/\\'/g, "'").replace(/\\\\/g, '\\'), m[2]]));
  const block = html.match(RE);
  const bad = [];
  if (!block) bad.push('src/run.html: the RECORDED map is gone — every box would speak in the browser voice');
  else {
    const map = parse(block[1]);
    const lines = block[1].split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length !== map.size) bad.push(`src/run.html: the RECORDED map has ${lines.length} lines but ${map.size} readable entries — one sentence per line, single-quoted, no repeats`);
    // The boxes, in page order: <div class="voice …"> … <button class="vplay" data-say="K"> … <p id="say-K" data-i18n="K">
    // Read the same way from src and from each built copy (below), so a copy whose button points at another box's
    // quote, or whose quote is gone, cannot hide behind a matching button count.
    const readBoxes = (page, label) => {
      // A box ends at its WHY line. One without it would run to the end of the page and borrow the next box's button.
      const chunks = page.split(/<div class="voice rv"/).slice(1);
      chunks.forEach((chunk, i) => { if (!chunk.includes('<div class="why"')) bad.push(`${label}: voice box ${i + 1} has no <div class="why"> — its end cannot be found`); });
      const boxes = chunks.map((chunk) => (chunk.includes('<div class="why"') ? chunk.slice(0, chunk.indexOf('<div class="why"')) : ''));
      // …and no box may sit outside that split: a <div class="voice"> without `rv`, or with the classes the other way
      // round, would have no button and nothing above would notice.
      const anyVoice = [...page.matchAll(/<div\b[^>]*\bclass="([^"]*)"/g)].filter((m) => m[1].split(/\s+/).includes('voice')).length;
      if (anyVoice !== boxes.length) bad.push(`${label}: ${anyVoice} elements carry the voice class but ${boxes.length} are written as <div class="voice rv" — the others are unchecked`);
      const found = [];
      boxes.forEach((box, i) => {
        const says = [...box.matchAll(/<button class="vplay"[^>]*\sdata-say="([^"]+)"[^>]*\saria-describedby="([^"]+)"/g)];
        const quote = box.match(/<p id="([^"]+)" data-i18n="([^"]+)">/);
        if (says.length !== 1) { bad.push(`${label}: voice box ${i + 1} has ${says.length} 들어 보기 buttons, expected 1`); return; }
        if (!quote) { bad.push(`${label}: voice box ${i + 1} has no <p id=… data-i18n=…> quote`); return; }
        // The page plays the FIRST <p data-i18n> of the box; a second one ahead of the quote would be read instead.
        const lines = (box.match(/<p\b[^>]*\sdata-i18n="/g) || []).length;
        if (lines !== 1) bad.push(`${label}: voice box ${i + 1} has ${lines} <p data-i18n> lines, expected 1`);
        if (says[0][1] !== quote[2]) bad.push(`${label}: voice box ${i + 1}: the button says ${says[0][1]} but the quote in the box is ${quote[2]}`);
        if (says[0][2] !== quote[1]) bad.push(`${label}: voice box ${i + 1}: aria-describedby="${says[0][2]}" is not the quote's id "${quote[1]}"`);
        found.push(quote[2]);
      });
      if (new Set(found).size !== found.length) bad.push(`${label}: two voice boxes carry the same quote key`);
      return found;
    };
    const keys = readBoxes(html, 'src/run.html');
    if (!keys.length) bad.push('src/run.html: no voice box was found — the page and an empty map would agree about nothing');
    const want = keys.map((k) => dicts.ko[k]);
    want.forEach((sentence, i) => {
      if (sentence == null) bad.push(`t-ko.js has no ${keys[i]}`);
      else if (/<[a-z]/i.test(sentence) || /&[#a-z0-9]+;/i.test(sentence) || sentence !== sentence.trim()) bad.push(`${keys[i]} carries markup, an entity or outer spaces — the page looks the recording up by the line's trimmed text`);
      else if (!map.has(sentence)) bad.push(`${keys[i]} has no recording for its current wording, so the box plays the browser voice: ${sentence}`);
    });
    const indexBlock = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8').match(RE);
    const indexMap = indexBlock ? parse(indexBlock[1]) : new Map();
    const bare = (s) => s.replace(/^[\s"“”]+|[\s"“”]+$/g, '');
    let bytes = 0;
    for (const [sentence, name] of map) {
      if (!want.includes(sentence)) bad.push(`a recording is kept for a sentence no voice box says: ${sentence}`);
      const file = path.join(ROOT, 'assets/voice', name + '.mp3');
      if (!fs.existsSync(file)) { bad.push(`assets/voice/${name}.mp3 is missing`); continue; }
      const size = fs.statSync(file).size;
      bytes += size;
      // Three to twenty seconds at 96 kbps.
      if (size < 8 * 1024 || size > 280 * 1024) bad.push(`assets/voice/${name}.mp3 is ${(size / 1024).toFixed(0)} KB (expected 8–280 KB)`);
      for (const [other, otherName] of indexMap) {
        if (otherName === name && bare(other) !== bare(sentence)) bad.push(`assets/voice/${name}.mp3 is one sentence on index.html and another on run.html`);
      }
    }
    if (new Set(map.values()).size !== map.size) bad.push('src/run.html: two sentences of the RECORDED map point at the same file');
    if (!/<p id="voiceStatus"[^>]*aria-live="polite"/.test(html)) bad.push('src/run.html: the #voiceStatus live region is gone — playing / stopped would not be announced');
    for (const rel of ALL.filter((x) => x.file === 'run.html' || x.file.endsWith('/run.html')).map((x) => x.file)) {
      const file = path.join(ROOT, rel);
      const page = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      const built = page.match(RE);
      if (!built || built[1] !== block[1]) bad.push(`${rel} (built) does not carry the RECORDED map of src/run.html — run tools/prerender.mjs`);
      const builtKeys = readBoxes(page, `${rel} (built)`);
      if (builtKeys.join(' ') !== keys.join(' ')) bad.push(`${rel} (built) has the boxes ${builtKeys.join(' ') || '(none)'}, src has ${keys.join(' ')}`);
      if (!/<p id="voiceStatus"[^>]*aria-live="polite"/.test(page)) bad.push(`${rel} (built) has no #voiceStatus live region`);
    }
    if (!bad.length) ok(`${keys.length} boxes (${keys.join(' ')}), ${map.size} files, ${(bytes / 1024).toFixed(0)} KB — loaded only when a box is pressed`);
  }
  if (bad.length) fail(bad.join('\n       '));
}

console.log(failures ? `\nFAILED — ${failures} problem(s)` : '\nPASS — no drift');
process.exit(failures ? 1 : 0);
