/* features.html — one data file, one function that turns it into table rows.
 *
 * tools/features.json says WHICH features the page lists, in what order, and
 * for each one whether it is free, paid or both and where it runs. It holds no
 * copy: the name, the sentence and the free/paid boundary line are dictionary
 * keys (fr.<id>.n / .d / .t) in all six t-<code>.js files, like every other
 * string on the site.
 *
 * src/features.html carries one marker per group — <!--features:rows:today-->
 * — and tools/prerender.mjs replaces each with the rows below BEFORE it fills
 * the dictionaries in, so a row is never typed by hand and the Korean copy is
 * built by the same path as the other five. tools/check-content.mjs [36] reads
 * the same file and holds data == dictionaries == the six built pages.
 *
 * To add a feature: add a row to tools/features.json, add fr.<id>.n/.d (and
 * .t when tier is "mixed") to all six dictionaries with tools/dict-merge.mjs,
 * then run prerender and check-content.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './i18n-lib.mjs';

export const FEATURES_PAGE = 'features.html';
export const FEATURES_JSON = path.join(ROOT, 'tools/features.json');

export const TIERS = ['free', 'paid', 'mixed'];
export const DEVICES = ['watch', 'phone', 'both', 'widget'];
/** Badge class and dictionary key per tier. free/paid reuse the landing page's
 *  own pill keys so the word on this page is the word on the price card. */
export const TIER_PILL = {
  free: { cls: 'free', key: 'n.pill.free' },
  paid: { cls: 'pro', key: 'n.pill.pro' },
  mixed: { cls: 'mix', key: 'fe.pill.mixed' },
};
/** Anchors in how-it-works.html a row may point at. The comparison-table rows
 *  (vs-r1 … vs-r13) explain how a number is computed; the other three are
 *  sections, so their link says "more" rather than "how it is calculated". */
export const HOW_LABEL = (how) => (/^vs-r\d+$/.test(how) || how === 'zones' ? 'fe.how' : 'fe.more');
export const HOW_ANCHOR = /^(vs-r([1-9]|1[0-3])|rules|zones|gpx)$/;
/** Row-count window: the page is an index a reader scans by name, not the
 *  app's full inventory. Outside it, someone should decide on purpose. */
export const ROWS_MIN = 90, ROWS_MAX = 110;

/** Read and validate tools/features.json. Throws on the first structural
 *  problem — prerender must not build a page out of a file it half understands. */
export function loadFeatures(file = FEATURES_JSON) {
  const data = JSON.parse(fs.readFileSync(file, 'utf8'));
  const problems = validateFeatures(data);
  if (problems.length) throw new Error('tools/features.json: ' + problems.join('; '));
  return data;
}

/** Every structural problem in the data, as text. Empty when it is sound. */
export function validateFeatures(data) {
  const out = [];
  if (!data || !Array.isArray(data.groups) || !Array.isArray(data.rows)) return ['needs "groups" and "rows" arrays'];
  if (new Set(data.groups).size !== data.groups.length) out.push('duplicate group id');
  const seen = new Set();
  let lastGroup = -1;
  for (const [i, r] of data.rows.entries()) {
    const at = `rows[${i}]${r && r.id ? ` (${r.id})` : ''}`;
    if (!r || typeof r.id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(r.id)) { out.push(`${at}: id must be lower-case kebab`); continue; }
    if (seen.has(r.id)) out.push(`${at}: duplicate id`);
    seen.add(r.id);
    const g = data.groups.indexOf(r.group);
    if (g < 0) out.push(`${at}: group "${r.group}" is not in groups`);
    else if (g < lastGroup) out.push(`${at}: group "${r.group}" comes after a later group — rows of one group must sit together, in groups order`);
    else lastGroup = g;
    if (!TIERS.includes(r.tier)) out.push(`${at}: tier "${r.tier}"`);
    if (!DEVICES.includes(r.device)) out.push(`${at}: device "${r.device}"`);
    if (typeof r.how !== 'string' || (r.how && !HOW_ANCHOR.test(r.how))) out.push(`${at}: how "${r.how}" is not a how-it-works anchor`);
  }
  for (const g of data.groups) if (!data.rows.some(r => r.group === g)) out.push(`group "${g}" has no rows`);
  if (data.rows.length < ROWS_MIN || data.rows.length > ROWS_MAX) {
    out.push(`${data.rows.length} rows — the page is meant to hold ${ROWS_MIN}–${ROWS_MAX}`);
  }
  return out;
}

/** The dictionary keys one row needs. `.t` exists only for a mixed row. */
export function rowKeys(row) {
  const keys = [`fr.${row.id}.n`, `fr.${row.id}.d`];
  if (row.tier === 'mixed') keys.push(`fr.${row.id}.t`);
  return keys;
}

/** One <tr>. Elements that carry data-i18n are left EMPTY: prerender step 1
 *  fills them from the dictionary, for Korean as for the other five.
 *
 *  A data-i18n element must not contain another one (the build replaces its
 *  whole inner HTML), which is why td.fdesc has no key of its own.
 *
 *  The explicit ARIA roles are there because the phone layout turns the table
 *  into cards with display:grid/block, and a browser drops table semantics
 *  from an element whose display is no longer table-*. The roles keep "row,
 *  row header, cell" for a screen reader at every width.
 *
 *  The link's accessible name is its own text plus the row name
 *  (aria-labelledby), so twenty links that all read "see how it is calculated"
 *  are twenty different links in a links list. */
export function rowHtml(row) {
  const pill = TIER_PILL[row.tier];
  const id = row.id;
  const note = row.tier === 'mixed' ? `<span class="tiernote" data-i18n="fr.${id}.t"></span>` : '';
  const how = row.how
    ? `<a class="how" id="fh-${id}" aria-labelledby="fh-${id} fn-${id}" href="how-it-works.html#${row.how}" data-i18n="${HOW_LABEL(row.how)}"></a>`
    : '';
  return `<tr id="f-${id}" role="row" data-tier="${row.tier}" data-dev="${row.device}">`
    + `<th scope="row" role="rowheader" id="fn-${id}" data-i18n="fr.${id}.n"></th>`
    + `<td class="fdesc" role="cell"><span data-i18n="fr.${id}.d"></span>${note}${how}</td>`
    + `<td class="ftier" role="cell"><span class="pill ${pill.cls}" data-i18n="${pill.key}"></span></td>`
    + `<td class="fdev" role="cell" data-i18n="fe.dev.${row.device}"></td>`
    + `</tr>`;
}

const MARKER = /<!--features:rows:([a-z0-9-]+)-->/g;

/** Replace every <!--features:rows:<group>--> in `html` with that group's
 *  rows. Each group must have exactly one marker; a marker for an unknown
 *  group, a group with no marker, or a marker used twice stops the build —
 *  step 9 strips HTML comments, so a marker left behind would simply vanish
 *  and the page would ship a table with no rows. */
export function expandFeatureRows(html, data = loadFeatures()) {
  const used = new Map();
  const out = html.replace(MARKER, (whole, group) => {
    if (!data.groups.includes(group)) throw new Error(`features: marker for unknown group "${group}"`);
    used.set(group, (used.get(group) || 0) + 1);
    return data.rows.filter(r => r.group === group).map(rowHtml).join('\n');
  });
  for (const g of data.groups) {
    if (!used.has(g)) throw new Error(`features: src/${FEATURES_PAGE} has no <!--features:rows:${g}--> marker`);
    if (used.get(g) > 1) throw new Error(`features: marker for "${g}" appears ${used.get(g)} times`);
  }
  if (out.includes('<!--features:rows')) throw new Error('features: an unexpanded rows marker is left in the page');
  return out;
}

/** The rows as they sit in a BUILT page: [{id, tier, device, group, pillKey,
 *  devKey, how, keys}] in document order. Read with string scans, like the
 *  rest of the checker, so it sees the file a visitor is served. */
export function readBuiltRows(html) {
  const rows = [];
  // Group = the nearest preceding <section … data-group="…">.
  const sections = [...html.matchAll(/<section\b[^>]*\bdata-group="([^"]+)"[^>]*>/g)].map(m => ({ at: m.index, group: m[1] }));
  for (const m of html.matchAll(/<tr id="f-([^"]+)"([^>]*)>([\s\S]*?)<\/tr>/g)) {
    const attrs = m[2], body = m[3];
    const sec = sections.filter(s => s.at < m.index).pop();
    rows.push({
      id: m[1],
      tier: /data-tier="([^"]*)"/.exec(attrs)?.[1] ?? null,
      device: /data-dev="([^"]*)"/.exec(attrs)?.[1] ?? null,
      group: sec ? sec.group : null,
      pillKey: /<span class="pill [^"]*" data-i18n="([^"]+)"/.exec(body)?.[1] ?? null,
      devKey: /<td class="fdev"[^>]* data-i18n="([^"]+)"/.exec(body)?.[1] ?? null,
      how: /<a class="how"[^>]* href="how-it-works\.html#([^"]+)"/.exec(body)?.[1] ?? '',
      keys: [...body.matchAll(/data-i18n="(fr\.[^"]+)"/g)].map(k => k[1]),
    });
  }
  return rows;
}
