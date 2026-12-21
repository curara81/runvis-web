/* Check the 13 course GPX files against what the site and the catalog say.
 *
 *   node tools/check-gpx.mjs          # table + PASS/FAIL, exit 1 on any failure
 *
 * For every course in course-catalog.json:
 *   - the file is GPX 1.1 (root element, namespace, one track, every point has
 *     lat/lon in range and a numeric <ele>)
 *   - no two neighbouring points are more than 50 m apart
 *   - the distance printed in src/how-it-works.html and the catalog's km are
 *     both within 0.1 km of the measured length
 *   - the catalog's ascentM is what the app shows for this file
 *   - '편도' (gpx.oneway) is printed for exactly the courses whose start and
 *     end are apart
 *
 * WHY the ascent is recomputed here. The app does not read ascentM from the
 * file: CourseEngine.buildCourse smooths elevation with a 5-POINT moving
 * average and then counts climbs past a 1 m dead band (MetricsEngine
 * .elevationStep). A 5-point window means the number depends on point spacing,
 * so adding points to a file changes what the app shows for it — the catalog
 * has to be recounted whenever a GPX is touched. This is a port of that
 * arithmetic (distance on the WGS-84 ellipsoid, as CLLocation.distance), not
 * the Swift itself.
 *
 * Standard library only, like the other tools here.
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './i18n-lib.mjs';

const MAX_GAP_M = 50, KM_TOL = 0.1, ONE_WAY_M = 50;
const rad = d => d * Math.PI / 180;

function vincenty(p, q) {
  const a = 6378137.0, f = 1 / 298.257223563, b = (1 - f) * a;
  const L = rad(q[1] - p[1]);
  const U1 = Math.atan((1 - f) * Math.tan(rad(p[0]))), U2 = Math.atan((1 - f) * Math.tan(rad(q[0])));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  let lam = L, ss = 0, cs = 0, sg = 0, c2a = 0, c2sm = 0;
  for (let i = 0; i < 200; i++) {
    const sl = Math.sin(lam), cl = Math.cos(lam);
    ss = Math.sqrt((cU2 * sl) ** 2 + (cU1 * sU2 - sU1 * cU2 * cl) ** 2);
    if (ss === 0) return 0;
    cs = sU1 * sU2 + cU1 * cU2 * cl; sg = Math.atan2(ss, cs);
    const sa = cU1 * cU2 * sl / ss; c2a = 1 - sa * sa;
    c2sm = c2a ? cs - 2 * sU1 * sU2 / c2a : 0;
    const C = f / 16 * c2a * (4 + f * (4 - 3 * c2a));
    const next = L + (1 - C) * f * sa * (sg + C * ss * (c2sm + C * cs * (-1 + 2 * c2sm * c2sm)));
    const done = Math.abs(next - lam) < 1e-12;
    lam = next;
    if (done) break;
  }
  const u2 = c2a * (a * a - b * b) / (b * b);
  const A = 1 + u2 / 16384 * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const B = u2 / 1024 * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const ds = B * ss * (c2sm + B / 4 * (cs * (-1 + 2 * c2sm * c2sm) - B / 6 * c2sm * (-3 + 4 * ss * ss) * (-3 + 4 * c2sm * c2sm)));
  return b * A * (sg - ds);
}

// What the app shows: CourseEngine.buildCourse (no downsampling under 600
// points) → smoothElevation (5 points) → courseAscent (1 m dead band).
function appAscent(pts, cum) {
  let idx = pts.map((_, i) => i);
  const total = cum[cum.length - 1];
  if (pts.length > 600 && total > 0) {
    const step = total / 599; idx = [0]; let next = step;
    for (let i = 1; i < pts.length; i++) if (cum[i] >= next) { idx.push(i); next += step; }
    if (cum[idx[idx.length - 1]] < total) idx.push(pts.length - 1);
  }
  let ele = idx.map(i => pts[i][2]);
  if (ele.length > 5) {
    ele = ele.map((_, i) => {
      const lo = Math.max(0, i - 2), hi = Math.min(ele.length - 1, i + 2);
      let s = 0; for (let k = lo; k <= hi; k++) s += ele[k];
      return s / (hi - lo + 1);
    });
  }
  let ref = null, prev = null, up = 0;
  for (const e of ele) {
    if (ref === null) ref = e; else if (Math.abs(e - ref) >= 1.0) ref = e;
    if (prev !== null && ref > prev) up += ref - prev;
    prev = ref;
  }
  return up;
}

function readGpx(file) {
  const xml = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const bad = [];
  if (!/^<\?xml [^>]*\?>/.test(xml.trimStart())) bad.push('no XML declaration');
  const root = xml.match(/<gpx\b[^>]*>/);
  if (!root) bad.push('no <gpx> root');
  else {
    if (!/\bversion="1\.1"/.test(root[0])) bad.push('root is not version="1.1"');
    if (!/\bxmlns="http:\/\/www\.topografix\.com\/GPX\/1\/1"/.test(root[0])) bad.push('GPX 1.1 namespace missing');
    if (!/\bcreator="[^"]+"/.test(root[0])) bad.push('creator missing');
  }
  if (!/<\/gpx>\s*$/.test(xml)) bad.push('does not end with </gpx>');
  for (const tag of ['trk', 'trkseg'])
    if ((xml.match(new RegExp('<' + tag + '>', 'g')) || []).length !== 1 ||
        (xml.match(new RegExp('</' + tag + '>', 'g')) || []).length !== 1) bad.push('expected exactly one <' + tag + '>');
  if (/<script|<!ENTITY|<!DOCTYPE/i.test(xml)) bad.push('unexpected markup');
  const pts = [];
  const opened = (xml.match(/<trkpt\b/g) || []).length;
  for (const m of xml.matchAll(/<trkpt lat="(-?\d+(?:\.\d+)?)" lon="(-?\d+(?:\.\d+)?)"><ele>(-?\d+(?:\.\d+)?)<\/ele><\/trkpt>/g)) {
    const p = [Number(m[1]), Number(m[2]), Number(m[3])];
    if (Math.abs(p[0]) > 90 || Math.abs(p[1]) > 180) bad.push('point out of range');
    pts.push(p);
  }
  if (pts.length !== opened) bad.push((opened - pts.length) + ' <trkpt> without lat/lon/<ele>');
  if (pts.length < 2) bad.push('fewer than 2 points');
  return { pts, bad };
}

const catalog = JSON.parse(fs.readFileSync(path.join(ROOT, 'course-catalog.json'), 'utf8'));
const page = fs.readFileSync(path.join(ROOT, 'src/how-it-works.html'), 'utf8');
const listed = new Map();
for (const m of page.matchAll(/<a href="(gpx\/[^"]+\.gpx)" download>.*?<span style="color:var\(--dim2\)">([0-9.]+)km(.*?)<\/a>/g))
  listed.set(m[1], { km: Number(m[2]), oneWay: m[3].includes('gpx.oneway') });

const onDisk = fs.readdirSync(path.join(ROOT, 'gpx')).filter(f => f.endsWith('.gpx')).map(f => 'gpx/' + f).sort();
const inCatalog = catalog.courses.map(c => c.file).sort();
const failures = [];
if (onDisk.join() !== inCatalog.join()) failures.push('gpx/ and course-catalog.json list different files');
if (listed.size !== catalog.courses.length) failures.push('how-it-works.html lists ' + listed.size + ' files, the catalog ' + catalog.courses.length);

const pad = (s, n) => { s = String(s); const w = [...s].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0); return s + ' '.repeat(Math.max(0, n - w)); };
console.log(pad('course', 22) + pad('points', 8) + pad('max gap', 9) + pad('measured', 10) + pad('page', 7) + pad('catalog', 9) + pad('ascent app/catalog', 20) + pad('shape', 10) + 'result');
for (const c of catalog.courses) {
  const { pts, bad } = readGpx(c.file);
  const why = [...bad];
  let cum = [0], gap = 0;
  for (let i = 1; i < pts.length; i++) { const d = vincenty(pts[i - 1], pts[i]); gap = Math.max(gap, d); cum.push(cum[i - 1] + d); }
  const km = cum[cum.length - 1] / 1000, up = pts.length > 1 ? appAscent(pts, cum) : 0;
  const ends = pts.length > 1 ? vincenty(pts[0], pts[pts.length - 1]) : 0, oneWay = ends > ONE_WAY_M;
  const p = listed.get(c.file);
  if (gap > MAX_GAP_M + 0.05) why.push('gap ' + gap.toFixed(1) + ' m');
  if (!p) why.push('not listed on the page');
  else {
    if (Math.abs(p.km - km) > KM_TOL) why.push('page km off by ' + Math.abs(p.km - km).toFixed(2));
    if (p.oneWay !== oneWay) why.push(oneWay ? "one-way but not labelled" : "labelled one-way but ends meet");
  }
  if (Math.abs(c.km - km) > KM_TOL) why.push('catalog km off by ' + Math.abs(c.km - km).toFixed(2));
  if (Number(km.toFixed(1)) !== c.km) why.push('catalog km is not the 1-decimal the app prints (' + km.toFixed(1) + ')');
  if (Math.round(up) !== c.ascentM) why.push('catalog ascent ' + c.ascentM + ', app shows ' + Math.round(up));
  if (why.length) failures.push(c.name + ': ' + why.join('; '));
  console.log(pad(c.name, 22) + pad(pts.length, 8) + pad(gap.toFixed(1) + ' m', 9) + pad(km.toFixed(3) + ' km', 10) + pad(p ? p.km : '-', 7) + pad(c.km, 9)
    + pad(Math.round(up) + ' / ' + c.ascentM + ' m', 20) + pad(oneWay ? 'one-way' : 'closed', 10) + (why.length ? 'FAIL' : 'ok'));
}
if (failures.length) { console.error('\nFAIL'); for (const f of failures) console.error('  - ' + f); process.exit(1); }
console.log('\nPASS — ' + catalog.courses.length + ' courses: GPX 1.1, gaps ≤ ' + MAX_GAP_M + ' m, distances within ' + KM_TOL + ' km, ascent as the app shows it');
