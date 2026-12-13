/* Add keys to one dictionary (t-<code>.js) from a JSON file, without touching
 * the bytes of any value that is already there.
 *
 *   node tools/dict-merge.mjs <code> <file.json>            # add new keys
 *   node tools/dict-merge.mjs <code> <file.json> --replace  # …and overwrite keys that differ
 *   node tools/dict-merge.mjs <code> <file.json> --dry-run  # say what would change, write nothing
 *
 * <file.json> is a flat object: { "fr.shoes.n": "Shoes", … }.
 *
 * WHY. The dictionaries are one long line of `"key": "value", …` inside a
 * statement the browser runs, so nobody edits them by hand, and a script that
 * re-serialised the whole object would rewrite every value's spelling of
 * quotes and escapes — a diff of 600 lines for one added key. This appends new
 * pairs before the closing brace and, with --replace, rewrites one value in
 * place. Running it twice is a no-op.
 *
 * A key that already exists with a DIFFERENT value is an error unless
 * --replace is given: a translation must not be overwritten by accident.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { ROOT, CODES } from './i18n-lib.mjs';

const args = process.argv.slice(2);
const flags = new Set(args.filter(a => a.startsWith('--')));
const [code, file] = args.filter(a => !a.startsWith('--'));
if (!CODES.includes(code) || !file) {
  console.error('usage: node tools/dict-merge.mjs <' + CODES.join('|') + '> <file.json> [--replace] [--dry-run]');
  process.exit(2);
}
const incoming = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
for (const [k, v] of Object.entries(incoming)) {
  if (typeof v !== 'string' || !v.trim()) { console.error(`dict-merge: ${k} is not a non-empty string`); process.exit(1); }
}

const dictPath = path.join(ROOT, `t-${code}.js`);
let src = fs.readFileSync(dictPath, 'utf8');

function load(text) {
  const sandbox = { window: { RunvisOnDict() {} } };
  vm.createContext(sandbox);
  vm.runInContext(text, sandbox);
  return sandbox.window.RUNVIS_I18N[code];
}
const before = load(src);

/** [start, end) of the JSON string literal that is `key`'s value. */
function valueRange(text, key) {
  const needle = JSON.stringify(key) + ': ';
  const at = text.indexOf(needle);
  if (at < 0) return null;
  const j = at + needle.length;
  if (text[j] !== '"') throw new Error(`dict-merge: ${code}/${key} is not a string`);
  let k = j + 1;
  for (;;) {
    if (text[k] === undefined) throw new Error(`dict-merge: ${code}/${key} is unterminated`);
    if (text[k] === '\\') { k += 2; continue; }
    if (text[k] === '"') { k++; break; }
    k++;
  }
  return [j, k];
}

const added = [], replaced = [], same = [], refused = [];
for (const [key, value] of Object.entries(incoming)) {
  if (key in before) {
    if (before[key] === value) { same.push(key); continue; }
    if (!flags.has('--replace')) { refused.push(key); continue; }
    const r = valueRange(src, key);
    if (!r) throw new Error(`dict-merge: ${code}/${key} is in the object but not found as text`);
    src = src.slice(0, r[0]) + JSON.stringify(value) + src.slice(r[1]);
    replaced.push(key);
  } else {
    added.push(key);
  }
}
if (refused.length) {
  console.error(`dict-merge: ${refused.length} key(s) already exist in t-${code}.js with a different value — `
    + `${refused.slice(0, 8).join(', ')}${refused.length > 8 ? ' …' : ''}\n  pass --replace to overwrite them`);
  process.exit(1);
}
if (added.length) {
  // The object closes with `};` on the line before the RunvisOnDict call.
  const tail = '};\nif(window.RunvisOnDict)';
  const at = src.lastIndexOf(tail);
  if (at < 0) throw new Error(`dict-merge: t-${code}.js does not end the way this script expects`);
  const pairs = added.map(k => `${JSON.stringify(k)}: ${JSON.stringify(incoming[k])}`).join(', ');
  src = src.slice(0, at) + ', ' + pairs + src.slice(at);
}

// Prove the result is still the dictionary it claims to be before writing it.
const after = load(src);
for (const [k, v] of Object.entries(incoming)) {
  if (after[k] !== v) throw new Error(`dict-merge: ${code}/${k} did not round-trip`);
}
for (const [k, v] of Object.entries(before)) {
  if (!(k in incoming) && after[k] !== v) throw new Error(`dict-merge: ${code}/${k} changed and was not asked to`);
}
if (Object.keys(after).length !== Object.keys(before).length + added.length) {
  throw new Error('dict-merge: key count is off after the merge');
}

const summary = `t-${code}.js: +${added.length} added, ${replaced.length} replaced, ${same.length} already equal `
  + `(${Object.keys(after).length} keys)`;
if (flags.has('--dry-run')) { console.log('dry run — ' + summary); process.exit(0); }
if (added.length || replaced.length) fs.writeFileSync(dictPath, src);
console.log(summary);
