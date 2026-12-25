#!/usr/bin/env node
/**
 * 사용 설명서 검사 — 설명서의 말이 앱 화면과 같은지 본다.
 *
 * 설명서는 "화면에서 이 글자를 찾아 누르세요"라고 말하는 글이라, 버튼 이름 하나가 앱과 달라지면 읽는 사람이
 * 거기서 막힌다. 그래서 [[화면 문구]] 와 화면 그림 안의 글자를 앱 저장소의 한국어 표 **값**과 글자 단위로 대조한다.
 * 앱에서 문구를 고치면 이 검사가 떨어지고, 그때 설명서 원문(guide/_src/ko.md)을 같이 고친다.
 *
 *   node tools/check-guide.mjs            실패가 있으면 종료 코드 1
 *   node tools/check-guide.mjs --verbose  쪽 길이와 그림의 예시 값까지
 *
 *  [1] 원문이 사이트에 그대로 올라가지 않는 자리('_' 로 시작하는 폴더)에 있는가 · 원문 형식과 쪽 구성(0~13쪽 + 낱말 풀이, 그 밖의 쪽 없음) · 그림의 번호가 그 쪽의 번호 목록 안에 있는가
 *  [2] 화면 문구 == 앱의 한국어 표의 값(Localizable.strings · .stringsdict)
 *      ○○ = 날마다 달라지는 자리(%d · %@ …), 끝의 … = 문장의 앞부분만 옮김(8자 이상, 앱 문장 한두 개에만 걸려야 한다)
 *      낱말 풀이의 낱말도 같은 표와 대조하고, 그림의 ~예시 값은 앱 문장의 틀과 느슨하게 맞춘다(경고)
 *  [3] 쓰지 않기로 한 말(앱의 BANNED_TERMS · 다른 회사 이름 · 의료 표현 · 과장 · 가격 숫자 · 아직 없는 기능 · '런비스')
 *  [4] 쪽 사이 링크가 실제 쪽을 가리키고, 'N쪽'이라고 쓴 링크가 N쪽으로 가는가
 *  [5] 쪽 길이(경고만)
 *  [6] 설명서의 기준 버전과 앱 버전(경고만)
 *  [7] guide/index.html 과 PDF 가 지금 원문으로 만든 그 파일인가(PDF 는 지문과 장수까지) · 링크 전용인 동안 robots.txt 가
 *      PDF 를 긁지 않게 막고 있는가
 *  [8] 앱이 여는 설명서 주소 == 이 설명서의 주소
 *
 * 왜 한국어 표의 '값'만 보는가: 이 앱은 한국어 문장을 번역 키로 쓰고, 화면 문구를 바꿀 때 키는 두고 값만 바꾸는 일이
 * 많다(내부 식별자를 지키려고). 그러면 옛 문장이 Swift 코드에 키로 남는다. 코드 안의 글자까지 '있음'으로 치면
 * 화면에서 사라진 옛 이름이 통과한다(2026-12-25 검토에서 값 세 개를 바꿔 확인). 그래서 코드에만 있는 글자는 실패다.
 * 표를 거치지 않고 화면에 나오는 글자를 꼭 옮겨야 하면 LITERAL_OK 에 이유와 함께 적는다.
 *
 * 앱 저장소 찾기는 tools/app-facts.mjs 와 같다: $RUNVIS_APP_REPO → ../SportsDashboard → ~/Developer/SportsDashboard.
 * 표준 라이브러리만 쓴다.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ROOT, OUTPUTS, parseGuide, renderGuide, pageNo, pdfState, footText } from './guide-lib.mjs';

const VERBOSE = process.argv.includes('--verbose');
let failures = 0, warnings = 0;
const ok = m => console.log('  ✓ ' + m);
const fail = m => { failures++; console.log('  ✗ ' + m); };
const warn = m => { warnings++; console.log('  ! ' + m); };

function appRepo() {
  const tries = [process.env.RUNVIS_APP_REPO, path.resolve(ROOT, '..', 'SportsDashboard'), path.join(os.homedir(), 'Developer', 'SportsDashboard')].filter(Boolean);
  for (const dir of tries) if (fs.existsSync(path.join(dir, 'Tests')) && fs.existsSync(path.join(dir, 'Shared'))) return dir;
  return null;
}

/**
 * GitHub Pages 의 Jekyll 이 '페이지'로 읽어 HTML 로 바꿔 올릴 파일을 찾는다: 마크다운 파일(머리말이 있든 없든 — GitHub Pages 는
 * 머리말 없는 마크다운도 페이지로 만든다)과, 첫 줄이 머리말('---')인 파일. 이름이 . _ # ~ 로 시작하거나 ~ 로 끝나는 파일·폴더는
 * Jekyll 이 건너뛴다(guide-lib.mjs 의 SRC_DIR 주석). 심볼릭 링크는 가리키는 곳이 다시 올라갈 수 있어 무엇을 가리키든 잡는다.
 * 일부러 Jekyll 보다 엄하게 본다: BOM 뒤의 머리말과 README.md 도 잡는다(이 폴더에 있을 이유가 없다).
 *   only: 주면 앞머리가 그 조건에 맞는 파일만 고른다(저장소 전체에서 '설명서 원문처럼 보이는 것'만 찾을 때). 이때 링크·못 읽은 파일은 넘긴다.
 *   skip: 건너뛸 경로.
 */
function jekyllPages(dir, rel, { only = null, skip = () => false } = {}) {
  const hits = [];
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return only ? [] : [`${rel || '.'}/ (읽지 못함)`]; }
  for (const f of entries) {
    if (/^[._#~]/.test(f.name) || f.name.endsWith('~')) continue;
    const p = path.join(dir, f.name), r = rel ? `${rel}/${f.name}` : f.name;
    if (skip(r)) continue;
    if (f.isSymbolicLink()) { if (!only) hits.push(`${r} (심볼릭 링크)`); continue; }
    if (f.isDirectory()) { hits.push(...jekyllPages(p, r, { only, skip })); continue; }
    if (!f.isFile()) continue;
    let head;
    try {
      const fd = fs.openSync(p, 'r');
      try { const buf = Buffer.alloc(4096); head = buf.subarray(0, fs.readSync(fd, buf, 0, buf.length, 0)).toString('utf8'); } finally { fs.closeSync(fd); }
    } catch { if (!only) hits.push(`${r} (읽지 못함)`); continue; }
    const front = /^\uFEFF?---[^\S\r\n]*\r?\n/.test(head);
    if (!front && !/\.(?:md|markdown|mkdown|mkdn|mkd)$/i.test(f.name)) continue;
    if (only && !only(head)) continue;
    hits.push(r);
  }
  return hits;
}
/**
 * Jekyll 설정의 include 목록이 그 폴더를 다시 읽게 하는가. include 는 '_' 로 시작해 건너뛰던 것을 되살리는 설정이다.
 * 한 줄 목록([a, b] — 여러 줄에 걸쳐 적어도 된다)과 여러 줄 목록(- a)을 읽는다. 항목은 그 폴더의 경로(guide/_src)와 이름(_src)
 * 둘 다에 통째로 견주고, 항목의 * 와 ? 는 아무 글자(빗금 포함)로 본다 — 'assets/*' 나 'other/_src' 처럼 다른 자리를 가리키는 항목에는 걸리지 않는다.
 * Jekyll 의 동작을 어림한 것이다: 설정 파일을 두게 되면 라이브에서 원문 주소가 열리는지 직접 볼 것.
 */
function configIncludes(text, relDir) {
  const targets = [relDir, relDir.split('/').pop()];
  const bare = line => line.replace(/#.*$/, '');
  const hit = item => {
    const glob = item.replace(/^\.?\//, '').replace(/\/+$/, '');
    if (!glob) return false;
    const re = new RegExp('^' + glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.') + '$');
    return targets.some(t => re.test(t));
  };
  const lines = text.replace(/^\uFEFF/, '').split(/\r\n?|\n/);
  for (let i = 0; i < lines.length; i++) {
    const m = /^\s*include\s*[:=]\s*(.*)$/.exec(lines[i]);   // 들여 쓴 설정 파일도 읽는다(다른 키 아래의 include 까지 걸려도 해는 없다)
    if (!m) continue;
    const items = [m[1]];
    const first = bare(m[1]);
    if (first.includes('[') && !first.includes(']')) {
      // '[' 만 열고 줄을 바꾼 목록: ']' 가 나오는 줄까지가 항목이다
      for (let j = i + 1; j < lines.length; j++) { items.push(lines[j]); if (bare(lines[j]).includes(']')) break; }
    } else {
      for (let j = i + 1; j < lines.length && /^\s*(?:-|#|$)/.test(lines[j]); j++) items.push(lines[j]);
    }
    for (const item of items) {
      for (const part of bare(item).replace(/^\s*-\s*/, '').split(/[\s,[\]"']+/)) if (part && hit(part)) return true;
    }
  }
  return false;
}

/** 7.5pt 로 찍는 바닥글 한 줄의 어림 너비(pt). 찍힌 PDF 에서 잰 값: 한글 6.5 · 영문과 숫자 4~4.7 · 빈칸 2.2. 조금 넉넉히 친다. */
const footWidth = s => [...s].reduce((w, ch) => w + (ch.codePointAt(0) >= 0x1100 ? 6.5 : ch === ' ' ? 2.25 : 4.5), 0);
/** A4 에서 양쪽 여백 16mm 를 뺀 글 너비(pt). guide.css 의 @page 와 같아야 한다. */
const FOOT_ROOM = 504;

/** 설명서 원문의 머리말처럼 보이는가(sheets 와 pdf 를 함께 적은 머리말은 이 설명서뿐이다). */
const looksLikeGuideSource = head => /^\uFEFF?---[^\S\r\n]*\r?\n/.test(head) && /^sheets:[^\S\r\n]*\d/m.test(head) && /^pdf:[^\S\r\n]*\S+\.pdf/m.test(head);

/**
 * robots.txt 를 RFC 9309 대로 읽는다: 로봇 이름(소문자) → 그 로봇에게 적용되는 규칙들. 같은 이름의 묶음은 합치고,
 * 묶음은 규칙 뒤에 오는 User-agent 줄에서 새로 시작한다. 파일이 없으면 null.
 */
function robotsGroups() {
  let text;
  try { text = fs.readFileSync(path.join(ROOT, 'robots.txt'), 'utf8'); } catch { return null; }
  const groups = new Map();
  let agents = [], inRules = false;
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r\n?|\n/)) {
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(raw.replace(/#.*$/, '').trim());
    if (!m) continue;
    const key = m[1].toLowerCase(), val = m[2].trim();
    if (key === 'user-agent') {
      if (!val) continue;   // 이름이 빈 줄은 없는 줄이다(빈 이름의 묶음을 만들지 않는다)
      if (inRules) { agents = []; inRules = false; }
      const name = val.toLowerCase();
      agents.push(name);
      if (!groups.has(name)) groups.set(name, []);
    } else if (key === 'allow' || key === 'disallow') {
      inRules = true;
      if (val) for (const name of agents) groups.get(name).push({ allow: key === 'allow', pattern: val });
    }
  }
  return groups;
}
/**
 * 견주기 전의 손질(RFC 9309 2.2.2): %로 적은 글자 가운데 그냥 써도 되는 글자(영문 · 숫자 · - . _ ~)는 풀고, 나머지 %XX 는 대문자로,
 * ASCII 밖의 글자는 %로 적는다. '/guide/%72unvis…' 와 '/guide/runvis…' 는 같은 주소다.
 */
const robotsNorm = s => s
  .replace(/[^\x00-\x7F]+/g, m => { try { return encodeURIComponent(m); } catch { return m; } })
  .replace(/%([0-9A-Fa-f]{2})/g, (m, h) => { const ch = String.fromCharCode(parseInt(h, 16)); return /[A-Za-z0-9._~-]/.test(ch) ? ch : '%' + h.toUpperCase(); });
/**
 * 그 규칙들로 주소가 허용되는가. 가장 긴 규칙이 이기고, 길이가 같으면 허용이 이긴다. 규칙의 * 는 아무 글자, 끝의 $ 는 주소의 끝.
 * 길이는 * 와 $ 까지 센 규칙 글자 수다 — 구글 문서의 예('allow: /page' 와 'disallow: /*.htm' 이면 뒤쪽이 더 길어 이긴다)와 같다.
 */
function robotsAllows(rules, pathname) {
  const target = robotsNorm(pathname);
  let best = null, bestLen = -1;
  for (const r of rules) {
    const pattern = robotsNorm(r.pattern);
    const anchored = pattern.endsWith('$');
    const body = anchored ? pattern.slice(0, -1) : pattern;
    const re = new RegExp('^' + body.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + (anchored ? '$' : ''));
    if (!re.test(target)) continue;
    if (pattern.length > bestLen || (pattern.length === bestLen && r.allow && !best.allow)) { best = r; bestLen = pattern.length; }
  }
  return best ? best.allow : true;
}
/** 그 로봇을 사이트에서 통째로 내보낸 묶음인가: 모두 막는 줄(Disallow: / 나 /*)이 있고 허용하는 줄이 하나도 없다. */
const robotsBansAll = rules => rules.some(r => !r.allow && /^\/\*?$/.test(r.pattern)) && !rules.some(r => r.allow);
/**
 * 로봇마다(따로 묶음이 없는 로봇은 '*') PDF 와 페이지가 어떻게 되는지.
 *   open: PDF 를 긁을 수 있는 로봇 · shut: 페이지를 못 읽는 로봇(통째로 내보낸 이름 있는 로봇은 뺀다 — 그 로봇은 어차피 아무것도 읽지 않는다.
 *   'Disallow: /' 에 'Allow: /다른곳/' 이 함께 있으면 통째로 내보낸 것이 아니므로 페이지를 막은 것으로 본다)
 */
function robotsVerdict(groups, pdfPath, pagePath) {
  const open = [], shut = [];
  for (const name of new Set(['*', ...groups.keys()])) {
    const rules = groups.get(name) || [];
    if (robotsAllows(rules, pdfPath)) open.push(name);
    if (!robotsAllows(rules, pagePath) && (name === '*' || !robotsBansAll(rules))) shut.push(name);
  }
  return { open, shut };
}

const EXPECTED = { ko: [...Array.from({ length: 14 }, (_, n) => `p${n}`), 'words'] };
/** 쪽 길이 상한(화면 그림을 뺀 글자 수). 13쪽 '이럴 땐'은 여덟 가지를 담아 더 길다. */
const LIMIT = id => (id === 'p13' ? 1600 : id === 'words' ? 3600 : 1100);

/** 한국어 표에 없고 코드 안의 글자로만 화면에 나오는 문구 — 비워 두는 것이 정상이다. { '문구': '왜 표에 없는가' } */
const LITERAL_OK = {};

/**
 * 낱말 풀이의 낱말 가운데 화면에 그 글자 그대로는 없는 것. 나머지 낱말은 앱의 표와 대조한다
 * (앱이 기능 이름을 바꾸면 낱말 풀이도 같이 떨어지게).
 */
const WORDS_NOT_ON_SCREEN = {
  '세션': "화면은 '다음 세션: …' · '세션 · 약 ○○' 처럼 문장 안에서만 쓴다",
  '워밍업 · 쿨다운': '두 낱말을 한 줄에 풀었다(화면에는 따로 나온다)',
  '기록만 하는 러닝': "화면에는 버튼 문장 '기록만 하는 러닝 시작 — 워치에서 열려요' 안에 있다",
  '크라운': '워치의 부품 이름 — 화면 글자가 아니다',
  '미세먼지 등급': "화면은 '미세먼지 보통'처럼 등급만 적는다",
  '계획 대비 점수': "화면에는 '플랜 구간 실행 + 계획 대비 점수' 같은 문장 안에 있다",
};

/** 그림의 ~예시 값 가운데 앱 문장의 틀로는 맞춰 볼 수 없는 것. { '예시': '왜' } */
const EXAMPLES_OK = {
  '워밍업 5분 · 가볍게 10분 · 쿨다운 5분': "구간 이름과 시간을 코드에서 이어 붙인 줄(QuickSessionSheet 의 미리 보기) — 표에는 '워밍업' · '쿨다운' · '○○분'이 따로 있다",
};

// ---- 앱의 한국어 화면 문구 -------------------------------------------------
/** 빈칸을 접고, ○ 가 몇 개든 '달라지는 자리' 하나로 본다(원문은 ○ · ○○ 를 섞어 쓴다). */
const squash = s => s.replace(/\s+/g, ' ').replace(/○+/g, '○○').trim();
// 이스케이프는 앞에서부터 한 번에 읽는다(따로따로 바꾸면 '\\\\n' — 백슬래시 글자 뒤의 n — 을 줄바꿈으로 잘못 읽는다).
const unescapeStrings = s => s.replace(/\\([\s\S])/g, (m, c) => (c === 'n' || c === 't' ? ' ' : c === '"' || c === "'" || c === '\\' ? c : m));
// 서식 자리도 '%%' 와 한 번에 읽는다(먼저 %% 를 % 로 바꾸면 '%%d' 가 서식 자리로 읽힌다).
const SLOT = /%%|%(?:\d+\$)?(?:[-+ 0#]*\d*(?:\.\d+)?)(?:l{0,2}[du]|[@sf])/g;
const fillSlots = s => s.replace(SLOT, m => (m === '%%' ? '%' : '○○'));
/** 표의 값 → 비교용 글자: 서식 자리는 ○○, 줄바꿈은 빈칸. */
const canonValue = v => squash(fillSlots(unescapeStrings(v)));
const canonLiteral = v => squash(fillSlots(unescapeStrings(v.replace(/\\\((?:[^()]|\([^()]*\))*\)/g, '○○'))));
const escapeRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** ○ · 빈칸 · 기호를 뺀 글자 수 — 무엇을 가리키는지 알 수 있는 문구인가. */
const letters = s => s.replace(/[○\s]/g, '').replace(/[^\p{L}\p{N}]/gu, '').length;

/**
 * 주석을 뺀 소스(Swift · .strings). 한 글자씩 읽는다: 문자열("…" · """…""" · #"…"#) 안의 // 와 /* 는 글자이고,
 * 줄 주석 안의 /* 는 주석을 열지 않으며, 블록 주석은 겹쳐 쓸 수 있다.
 * 전에는 블록 주석을 정규식으로 먼저 지워서, 줄 주석 속의 `Views/*.swift` 한 줄이 그 아래 진짜 코드를 다음 닫는 표시까지 지웠다
 * (앱의 RunvisDesignSystem.swift 에 실제로 그런 줄이 있다 — 2026-12-25 Gemini 검토).
 */
function stripSwiftComments(text) {
  const n = text.length;
  let out = '', i = 0;
  /** start 가 여는 따옴표일 때 문자열이 끝난 다음 자리. hashes: #"…"# 의 # 개수(이때 백슬래시는 글자다). */
  const stringEnd = (start, hashes) => {
    const triple = text.startsWith('"""', start);
    const close = (triple ? '"""' : '"') + '#'.repeat(hashes);
    let j = start + (triple ? 3 : 1);
    while (j < n) {
      if (text.startsWith(close, j)) return j + close.length;
      if (!triple && text[j] === '\n') return j;                  // 닫히지 않은 한 줄 문자열은 줄 끝에서 멈춘다
      if (text[j] === '\\' && !hashes) {
        if (text[j + 1] !== '(') { j += 2; continue; }
        let depth = 1; j += 2;                                    // \( … ) 안에는 다시 코드와 문자열이 온다
        while (j < n && depth > 0) {
          if (text[j] === '"') { j = stringEnd(j, 0); continue; }
          if (!triple && text[j] === '\n') return j;
          if (text[j] === '(') depth++; else if (text[j] === ')') depth--;
          j++;
        }
        continue;
      }
      j++;
    }
    return n;
  };
  while (i < n) {
    const c = text[i], d = text[i + 1];
    if (c === '/' && d === '/') { while (i < n && text[i] !== '\n') i++; continue; }
    if (c === '/' && d === '*') {
      let depth = 1; i += 2;
      while (i < n && depth > 0) {
        if (text[i] === '/' && text[i + 1] === '*') { depth++; i += 2; }
        else if (text[i] === '*' && text[i + 1] === '/') { depth--; i += 2; }
        else { if (text[i] === '\n') out += '\n'; i++; }
      }
      out += ' ';
      continue;
    }
    if (c === '#' && (d === '"' || d === '#')) {
      const hashes = /^#+/.exec(text.slice(i, i + 8))[0].length;
      if (text[i + hashes] === '"') { const end = stringEnd(i + hashes, hashes); out += text.slice(i, end); i = end; continue; }
    }
    if (c === '"') { const end = stringEnd(i, 0); out += text.slice(i, end); i = end; continue; }
    out += c; i++;
  }
  return out;
}

/** 앱 코드가 사는 폴더 — 화면 글자를 모을 때([2])와 설명서 주소를 찾을 때([8]) 같은 곳을 훑는다. */
const APP_SOURCE_DIRS = ['Shared', 'iOSApp', 'WatchApp', 'RunvisWidgets', 'RunvisWatchWidgets'];

function loadAppStrings(app) {
  const table = new Set(), literal = new Set(), keyValue = new Map();
  const stringsFile = path.join(app, 'Shared/Resources/ko.lproj/Localizable.strings');
  // 주석을 먼저 걷어 낸다 — 여러 줄 주석 안에 남겨 둔 옛 줄('"옛 키" = "옛 값";')이 화면 문구로 세어지지 않게.
  const text = stripSwiftComments(fs.readFileSync(stringsFile, 'utf8'));
  for (const m of text.matchAll(/^[ \t]*"((?:[^"\\]|\\.)*)"\s*=\s*"((?:[^"\\]|\\.)*)"\s*;/gm)) {
    const v = canonValue(m[2]);
    table.add(v);
    keyValue.set(canonValue(m[1]), v);
  }
  const dictFile = path.join(app, 'Shared/Resources/ko.lproj/Localizable.stringsdict');
  if (fs.existsSync(dictFile)) {
    for (const m of fs.readFileSync(dictFile, 'utf8').matchAll(/<string>([^<]*)<\/string>/g)) {
      const v = m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>');
      if (/[가-힣]/.test(v)) table.add(canonValue(v.replace(/%#@\w+@/g, '○○')));
    }
  }
  const walk = dir => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (!/^(Resources|Assets\.xcassets|Preview Content)$/.test(f.name)) walk(p); }
      else if (f.name.endsWith('.swift')) {
        for (const m of stripSwiftComments(fs.readFileSync(p, 'utf8')).matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) if (/[가-힣]/.test(m[1])) literal.add(canonLiteral(m[1]));
      }
    }
  };
  for (const d of APP_SOURCE_DIRS) if (fs.existsSync(path.join(app, d))) walk(path.join(app, d));
  // 틀: 달라지는 자리(○○)가 있는 표의 값 → 정규식. 글자가 거의 없는 틀('○○분')은 자리에 한글이 아닌 값만 받는다.
  const templates = [];
  for (const v of table) {
    if (!v.includes('○○') || letters(v) < 1) continue;
    const slot = letters(v) >= 2 ? '.+?' : '[^가-힣]+?';
    templates.push(new RegExp('^' + v.split('○○').map(escapeRe).join(slot) + '$'));
  }
  return { table, literal, keyValue, templates };
}

/** 설명서의 한 문구가 앱에 있는가. 돌려주는 값: { where: 'table' | 'literal' | null, note } */
function findQuote(q, strings) {
  const text = squash(q);
  if (text.includes('○') && letters(text) < 2) return { where: null, note: '달라지는 자리(○○)뿐이라 무엇을 가리키는지 알 수 없어요' };
  if (strings.table.has(text)) return { where: 'table' };
  if (text.endsWith('…')) {
    const head = text.slice(0, -1).trim();
    if (head.length < 8) return { where: null, note: '… 앞부분이 8자보다 짧아요 — 더 길게 옮기세요' };
    const hits = [...strings.table].filter(v => v.startsWith(head));
    if (hits.length > 2) return { where: null, note: `… 앞부분이 앱 문장 ${hits.length}개에 걸려요 — 한 문장만 가리키게 더 길게 옮기세요` };
    if (hits.length) return { where: 'table' };
    if ([...strings.literal].some(v => v.startsWith(head))) return { where: 'literal' };
    return { where: null };
  }
  if (strings.literal.has(text)) return { where: 'literal' };
  return { where: null };
}
function nearest(q, strings) {
  const text = squash(q).replace(/…$/, '');
  const key = text.slice(0, Math.min(6, text.length));
  const hits = [];
  for (const v of strings.table) if (v.includes(key) || (v.length > 3 && text.includes(v))) hits.push(v);
  return hits.sort((a, b) => Math.abs(a.length - text.length) - Math.abs(b.length - text.length)).slice(0, 3);
}

/** 그림의 ~예시 값이 앱 문장의 틀에 맞는가(느슨하게). 숫자·단위뿐이면 볼 것이 없다. */
function exampleFits(raw, strings) {
  const one = s => {
    const t = squash(s);
    if (!/[가-힣]/.test(t)) return true;
    if (strings.table.has(t)) return true;
    if (strings.templates.some(re => re.test(t))) return true;
    // 값 + 붙는 문구('12' + '시간 남음 · 추정')로 만든 줄
    const tail = t.replace(/^[\d.,:/\s–-]+/, '');
    return tail !== t && strings.table.has(tail);
  };
  if (one(raw)) return true;
  // 앱이 ' · ' 로 이어 붙인 줄: 이웃한 토막끼리 묶어, 묶음마다 표의 값이나 틀에 맞으면 된다
  // ('어젯밤' + '기준 범위 학습 중 · 3/7일', '○○ 측정소 · ○○ 기준' + '자료: …').
  const parts = squash(raw).split(' · ');
  if (parts.length < 2 || parts.length > 8) return false;
  const fits = from => {
    if (from === parts.length) return true;
    for (let to = from + 1; to <= parts.length; to++) {
      if (to - from === parts.length) continue;   // 통째는 위에서 봤다
      if (one(parts.slice(from, to).join(' · ')) && fits(to)) return true;
    }
    return false;
  };
  return fits(0);
}

// ---- 쓰지 않기로 한 말 ------------------------------------------------------
const OTHER_BRANDS = ['가민', 'Garmin', '코로스', 'COROS', '순토', 'Suunto', '스트라바', 'Strava', '나이키', 'Nike', '런데이', 'Runday',
  '삼성 헬스', 'Samsung Health', '핏빗', 'Fitbit', 'WHOOP', '후프', 'Oura', '오우라', 'Zwift', '즈위프트', 'TrainingPeaks',
  '폴라', 'Polar', 'Firstbeat', '퍼스트비트', 'Stryd'];
const MEDICAL = ['진단', '치료', '질환', '질병', '처방', '환자', '증상', '의학', '부상을 예방', '부상 예방', '부상을 막', '부상 방지', '건강에 좋', '면역',
  '부정맥', '과훈련', '과호흡', '통증', '병원'];
const HYPE = ['유일', '최초', '최고의', '완벽', '세계 최', '업계 최', '혁신', '1위', '100% 정확', '보장'];
// 아직 팔지 않는 상품의 이름은 여기에 적지 않는다 — 이 파일은 공개 저장소와 사이트에 그대로 실린다. 그런 이름까지 막으려면
// 목록을 앱 저장소(비공개) 쪽에 두고 bannedFromApp 처럼 읽어 올 것.
const NOT_SHIPPED = ['실내 사이클'];
const WRONG_PRIVACY = ['기기 밖으로 나가지', '기기 밖으로 보내지'];
const WRONG_NAME = ['런비스'];
// 숫자 뒤의 '원'은 뒤에 무엇이 붙든 가격으로 본다('100원인 요금'). 설명서에는 가격 숫자가 아예 없어야 하므로,
// '3원칙'처럼 걸리는 말이 생기면 풀어 쓴다(놓치는 것보다 한 번 더 묻는 쪽이 낫다).
const PRICE = [/\d[\d,]*\s*(?:만|천)?\s*원/, /₩\s*\d/, /\$\s*\d/, /KRW/i, /첫 달 무료/, /무료 체험/, /공짜/,
  /첫\s*(?:1\s*개월|한\s*달|달)(?:은|는|간|에는)?\s*(?:무료|공짜)/];
/** 영문 낱말은 앞뒤가 영문자가 아닐 때만(앱의 금지어 검사와 같은 경계). 한글은 포함만 본다. */
const wordRe = t => (/[A-Za-z]/.test(t) ? new RegExp(`(?<![A-Za-z])${escapeRe(t)}(?![A-Za-z])`, 'i') : new RegExp(escapeRe(t)));

/** 앱의 금지 낱말과 문맥 예외(tools/check-i18n.py 의 BANNED_TERMS · BANNED_CONTEXT_OK)를 읽는다. */
function bannedFromApp(app) {
  const file = path.join(app, 'tools/check-i18n.py');
  if (!fs.existsSync(file)) return { terms: [], context: Object.create(null) };
  const text = fs.readFileSync(file, 'utf8');
  // 닫는 줄을 못 찾으면 빈 글로 본다(전에는 파일 끝까지 읽어, 뒤쪽 코드의 정규식이 문맥 예외로 읽힐 수 있었다).
  const block = (name, close) => { const s = text.indexOf(name); if (s < 0) return ''; const e = text.indexOf('\n' + close, s); return e < 0 ? '' : text.slice(s, e); };
  const terms = [...block('BANNED_TERMS = (', ')').matchAll(/\(\s*"((?:[^"\\]|\\.)*)"\s*,\s*"(ci|cs|sub)"/g)].map(m => ({ term: m[1], mode: m[2] }));
  const context = Object.create(null);
  for (const m of block('BANNED_CONTEXT_OK = {', '}').matchAll(/"((?:[^"\\]|\\.)*)"\s*:\s*re\.compile\(r"((?:[^"\\]|\\.)*)"\)/g)) {
    let pattern = m[2], flags = 'g';
    if (pattern.startsWith('(?i)')) { pattern = pattern.slice(4); flags += 'i'; }
    try { context[m[1]] = new RegExp(pattern, flags); } catch { /* 옮길 수 없는 정규식이면 예외 없이 더 엄하게 본다 */ }
  }
  return { terms, context };
}
/** 앱의 검사(find_banned)와 같은 판정: sub 는 포함, ci·cs 는 영문 경계, 문맥 예외 안이면 건너뛴다. */
function bannedHit(text, { term, mode }, context) {
  const re = mode === 'sub' ? new RegExp(escapeRe(term), 'g') : new RegExp(`(?<![A-Za-z])${escapeRe(term)}(?![A-Za-z])`, mode === 'ci' ? 'gi' : 'g');
  const okRe = Object.hasOwn(context, term) ? context[term] : null;
  const okSpans = okRe ? [...text.matchAll(okRe)].map(m => [m.index, m.index + m[0].length]) : [];
  for (const m of text.matchAll(re)) {
    const s = m.index, e = s + m[0].length;
    if (!okSpans.some(([a, b]) => a <= s && b >= e)) return true;
  }
  return false;
}

/** 쪽의 글만(화면 그림은 빼고). */
function proseOf(blocks) {
  const out = [];
  for (const b of blocks) {
    if (b.t === 'p' || b.t === 'h3' || b.t === 'note') out.push(b.text);
    else if (b.t === 'ul' || b.t === 'ol') out.push(...b.items);
    else if (b.t === 'words') for (const w of b.words) out.push(w.word + ' ' + w.line);
  }
  return out.join('\n');
}
/** 그림 안의 모든 칸(예시 값까지). */
function figureOf(blocks) {
  const out = [];
  for (const b of blocks) if (b.t === 'screen') for (const row of b.rows) for (const f of row.fields) out.push(f.text);
  return out.join('\n');
}
/** 그림 안의 예시 값(~)만. 앱 문구가 아니라 우리가 지어 넣은 값이라 '우리가 쓴 말'로 검사한다. */
function examplesOf(blocks) {
  const out = [];
  for (const b of blocks) if (b.t === 'screen') for (const row of b.rows) for (const f of row.fields) if (f.example) out.push(f.text);
  return out.join('\n');
}
const stripUi = s => s.replace(/\[\[[^\[\]]+\]\]/g, ' ');

// ---------------------------------------------------------------------------
const app = appRepo();
for (const out of OUTPUTS) {
  console.log(`\n사용 설명서 (${out.lang}) — ${out.src}`);
  const src = fs.readFileSync(path.join(ROOT, out.src), 'utf8');
  const doc = parseGuide(src);

  console.log('\n[1] 원문 형식과 쪽 구성');
  if (!out.src.split('/').slice(0, -1).some(seg => seg.startsWith('_'))) fail(`원문(${out.src})이 사이트에 그대로 올라가는 자리에 있어요 — '_' 로 시작하는 폴더에 두세요(guide-lib.mjs 의 SRC_DIR)`);
  else {
    const top = out.html.split('/')[0];
    const stray = jekyllPages(path.join(ROOT, top), top);
    // 설명서 폴더 밖에 놓인 원문 사본(예: 맨 위의 ko.md)도 Jekyll 은 페이지로 올린다.
    const copies = jekyllPages(ROOT, '', { only: looksLikeGuideSource, skip: r => r === top || r === 'node_modules' || r === 'vendor' });
    // '_' 폴더를 건너뛰는 것은 Jekyll 의 기본 동작이다. 설정 파일의 include 에 넣으면 다시 읽는다.
    const included = ['_config.yml', '_config.yaml', '_config.toml'].filter(c => {
      try { return configIncludes(fs.readFileSync(path.join(ROOT, c), 'utf8'), path.posix.dirname(out.src)); } catch { return false; }
    });
    if (stray.length) fail(`${top}/ 에 Jekyll 이 페이지로 바꿔 올릴 파일이 있어요: ${stray.join(', ')} — '_' 로 시작하는 폴더로 옮기세요`);
    if (copies.length) fail(`설명서 원문처럼 보이는 파일이 ${top}/ 밖에 있어요: ${copies.join(', ')} — Jekyll 이 페이지로 바꿔 올려요`);
    if (included.length) fail(`${included.join(', ')} 의 include 에 원문 폴더가 들어 있어요 — Jekyll 이 원문을 페이지로 바꿔 올려요`);
    if (!stray.length && !copies.length && !included.length) ok(`원문은 사이트에 올라가지 않는 폴더에 있음 (${path.posix.dirname(out.src)}/)`);
    // Jekyll 을 거치지 않는 배포(.nojekyll · 다른 호스팅)에서는 '_' 폴더도 그대로 올라간다. 깨지지는 않고 원문이 보일 뿐이다.
    if (fs.existsSync(path.join(ROOT, '.nojekyll'))) warn(`.nojekyll 이 있어요 — Jekyll 을 거치지 않으면 ${path.posix.dirname(out.src)}/ 가 그대로 올라가 원문이 보여요(깨지지는 않아요)`);
  }
  if (doc.errors.length) { for (const e of doc.errors) fail(e); }
  else ok(`형식 오류 없음 — ${doc.pages.length}쪽`);
  const ids = doc.pages.map(p => p.id);
  const want = EXPECTED[out.lang] || [];
  const missing = want.filter(x => !ids.includes(x));
  const extra = ids.filter(x => x && !want.includes(x));
  const order = ids.filter(x => want.includes(x)).join(',') === want.filter(x => ids.includes(x)).join(',');
  if (missing.length) fail(`빠진 쪽: ${missing.join(', ')}`);
  else if (extra.length) fail(`차례에 없는 쪽: ${extra.join(', ')} — 쪽을 늘리려면 이 도구의 EXPECTED 와 README 를 함께 고치세요`);
  else if (!order) fail(`쪽 순서가 차례와 달라요: ${ids.join(', ')}`);
  else ok(`쪽 구성: ${ids.join(' ')}`);
  for (const p of doc.pages) if (pageNo(p.id) !== '' && !p.when) fail(`${p.id}: @when 이 없어요`);
  {
    // 소개글의 약속: 그림 속 번호는 그 쪽의 번호 목록('누를 것')의 번호와 같다.
    const off = [];
    for (const p of doc.pages) {
      const steps = Math.max(0, ...p.blocks.filter(b => b.t === 'ol').map(b => b.items.length));
      for (const b of p.blocks) if (b.t === 'screen') for (const row of b.rows) {
        if (row.callout && Number(row.callout) > steps) off.push(`${p.id}: 그림의 번호 ${row.callout} — 이 쪽의 번호 목록은 ${steps}번까지예요`);
      }
    }
    if (off.length) for (const o of off) fail(o);
    else ok('그림의 번호가 모두 그 쪽의 번호 목록 안에 있음');
  }

  console.log('\n[2] 화면 문구 == 앱의 한국어 표');
  if (!app) fail('앱 저장소를 찾지 못했어요 — RUNVIS_APP_REPO 로 알려 주세요');
  else {
    const strings = loadAppStrings(app);
    const bad = new Map(), onlyLiteral = new Map();
    const seen = new Map();
    for (const q of doc.quotes) {
      const key = squash(q.text);
      if (!seen.has(key)) seen.set(key, findQuote(q.text, strings));
      const hit = seen.get(key);
      const bucket = !hit.where ? bad : (hit.where === 'literal' && !Object.hasOwn(LITERAL_OK, key)) ? onlyLiteral : null;
      if (bucket) { if (!bucket.has(key)) bucket.set(key, { pages: new Set(), note: hit.note }); bucket.get(key).pages.add(q.page); }
    }
    if (bad.size) {
      fail(`앱에서 찾지 못한 화면 문구 ${bad.size}개`);
      for (const [text, { pages, note }] of bad) {
        console.log(`       [${[...pages].join(', ')}] ${text}${note ? '  — ' + note : ''}`);
        if (!note) for (const n of nearest(text, strings)) console.log(`           비슷한 앱 문구: ${n}`);
      }
    }
    if (onlyLiteral.size) {
      fail(`한국어 표의 값에는 없고 코드 안의 글자로만 있는 문구 ${onlyLiteral.size}개 — 화면에서 이름이 바뀐 옛 문구일 수 있어요`);
      for (const [text, { pages }] of onlyLiteral) {
        const now = strings.keyValue.get(text.replace(/…$/, ''));
        console.log(`       [${[...pages].join(', ')}] ${text}${now && now !== text ? `  — 지금 화면에 나오는 값: ${now}` : '  — 표를 거치지 않는 글자면 LITERAL_OK 에 이유와 함께'}`);
      }
    }
    if (!bad.size && !onlyLiteral.size) ok(`화면 문구 ${doc.quotes.length}개(서로 다른 것 ${seen.size}개) 모두 앱의 한국어 표에 있음 — 표의 값 ${strings.table.size}개와 대조`);

    // 낱말 풀이의 낱말
    const wordsOff = [];
    let wordCount = 0, offScreen = 0;
    for (const p of doc.pages) for (const b of p.blocks) if (b.t === 'words') for (const w of b.words) {
      wordCount++;
      const key = squash(w.word);
      if (strings.table.has(key)) continue;
      if (Object.hasOwn(WORDS_NOT_ON_SCREEN, key)) offScreen++; else wordsOff.push(key);
    }
    if (wordsOff.length) fail(`낱말 풀이의 낱말이 앱 화면의 글자와 달라요: ${wordsOff.join(' · ')} — 화면에 그대로는 없는 낱말이면 WORDS_NOT_ON_SCREEN 에 이유와 함께`);
    else ok(`낱말 풀이 ${wordCount}개: 화면의 글자와 같음(그중 ${offScreen}개는 화면에 그대로는 없는 낱말로 적어 둠)`);

    // 그림의 예시 값
    const loose = doc.examples.filter(e => !Object.hasOwn(EXAMPLES_OK, squash(e.text)) && !exampleFits(e.text, strings));
    if (loose.length) {
      warn(`앱 문장의 틀에 맞춰 보지 못한 예시 값 ${loose.length}개 — 앱이 문장을 바꿔도 이 그림은 알려 주지 않아요`);
      for (const e of loose) console.log(`       [${e.page}] ~${e.text}`);
    } else ok(`그림의 예시 값 ${doc.examples.length}개: 숫자뿐이거나 앱 문장의 틀에 맞음`);
    if (VERBOSE) for (const e of doc.examples) console.log(`       (예시) [${e.page}] ${e.text}`);
  }

  console.log('\n[3] 쓰지 않기로 한 말');
  {
    const banned = app ? bannedFromApp(app) : { terms: [], context: Object.create(null) };
    if (app && !banned.terms.length) fail('앱의 금지 낱말(BANNED_TERMS)을 하나도 읽지 못했어요 — tools/check-i18n.py 의 모양이 바뀌었는지 보세요');
    const hits = [];
    /** raw: 화면 문구·그림까지 포함한 글 · plain: 우리가 쓴 말만 — [[ ]] 와 그림의 화면 글자는 뺀다(화면 문구는 [2] 가 앱과 대조한다).
     *  그림의 예시 값(~)은 우리가 지어 넣은 말이라 plain 에 든다. */
    const scan = (where, raw, plain) => {
      for (const b of banned.terms) if (bannedHit(plain, b, banned.context)) hits.push(`[${where}] 앱의 금지 낱말 '${b.term}'`);
      for (const t of MEDICAL) if (plain.includes(t)) hits.push(`[${where}] 의료 표현 '${t}'`);
      for (const t of HYPE) if (plain.includes(t)) hits.push(`[${where}] 과장 '${t}'`);
      for (const t of WRONG_PRIVACY) if (plain.includes(t)) hits.push(`[${where}] '${t}…' — 'Runvis 서버로 보내지 않아요'로`);
      for (const t of OTHER_BRANDS) if (wordRe(t).test(raw)) hits.push(`[${where}] 다른 회사 이름 '${t}'`);
      for (const t of NOT_SHIPPED) if (raw.includes(t)) hits.push(`[${where}] 지금 화면에 없는 기능 '${t}'`);
      for (const t of WRONG_NAME) if (raw.includes(t)) hits.push(`[${where}] 앱 이름은 화면과 같이 'Runvis' ('${t}')`);
      for (const re of PRICE) { const m = re.exec(raw); if (m) hits.push(`[${where}] 가격·무료 기간 표현 '${m[0]}'`); }
    };
    {
      const head = [doc.meta.title, doc.meta.subtitle, doc.meta.description].filter(Boolean).join('\n');
      scan('소개글', head + '\n' + proseOf(doc.intro) + '\n' + figureOf(doc.intro), head + '\n' + stripUi(proseOf(doc.intro)) + '\n' + examplesOf(doc.intro));
    }
    for (const p of doc.pages) {
      const head = p.title + '\n' + (p.when || '');
      scan(p.id, head + '\n' + proseOf(p.blocks) + '\n' + figureOf(p.blocks), head + '\n' + stripUi(proseOf(p.blocks)) + '\n' + examplesOf(p.blocks));
    }
    if (hits.length) { fail(`${hits.length}건`); for (const h of hits) console.log('       ' + h); }
    else ok(`없음 — 앱의 금지 낱말 ${banned.terms.length}개 + 다른 회사 이름 · 의료 · 과장 · 가격 · 없는 기능 · 앱 이름 (그림과 '언제' 줄까지)`);
  }

  console.log('\n[4] 쪽 사이 링크');
  {
    const anchors = new Set(['toc', 'main', ...ids]);
    for (const p of doc.pages) for (const b of p.blocks) if (b.t === 'words') for (const w of b.words) anchors.add('w-' + w.id);
    // 링크는 파서가 페이지를 그릴 때와 같은 방법으로 모은 것을 본다(글자 안에 [[ ]] 나 ** 가 든 링크까지).
    const links = doc.links.filter(l => l.href.startsWith('#')).map(l => ({ text: l.text, to: l.href.slice(1) }));
    const broken = links.filter(l => !anchors.has(l.to));
    const wrongNo = links.filter(l => { const m = /^(\d+)쪽$/.exec(l.text.trim()); return m && l.to !== 'p' + m[1]; });
    if (broken.length) fail(`없는 곳을 가리키는 링크: ${[...new Set(broken.map(l => '#' + l.to))].join(', ')}`);
    if (wrongNo.length) fail(`쪽 번호와 가는 곳이 다른 링크: ${wrongNo.map(l => `[${l.text}](#${l.to})`).join(', ')}`);
    if (!broken.length && !wrongNo.length) ok(`링크 ${links.length}개 모두 실제 쪽·낱말을 가리키고, 'N쪽' 링크는 N쪽으로 감`);
  }

  console.log('\n[5] 쪽 길이 (경고만)');
  {
    const long = [];
    for (const p of doc.pages) {
      const n = proseOf(p.blocks).replace(/\[\[|\]\]|\*\*|\s/g, '').length;
      if (n > LIMIT(p.id)) long.push(`${p.id} ${n}자 (기준 ${LIMIT(p.id)}자)`);
      else if (VERBOSE) console.log(`       ${p.id} ${n}자`);
    }
    if (long.length) warn(`긴 쪽: ${long.join(' · ')}`); else ok('모든 쪽이 기준 안 (PDF 에서 한 쪽이 한 장에 들어가는지는 [7] 이 본다)');
  }

  console.log('\n[6] 기준 버전 (경고만)');
  if (app) {
    const plist = fs.readFileSync(path.join(app, 'iOSApp/Info.plist'), 'utf8');
    const m = /<key>CFBundleShortVersionString<\/key>\s*<string>([^<]+)<\/string>/.exec(plist);
    if (!m) warn('앱 버전을 읽지 못했어요');
    else if (m[1] !== doc.meta.app) warn(`설명서는 앱 ${doc.meta.app} 기준인데 앱은 ${m[1]} — 달라진 화면이 없는지 보고 머리말의 app · updated 를 고치세요`);
    else ok(`설명서와 앱이 같은 버전 (${m[1]})`);
  }

  console.log('\n[7] 산출물');
  let html = null;
  if (!doc.errors.length) { try { html = renderGuide(doc, { lang: out.lang }); } catch (e) { fail(e.message); } }
  if (html !== null) {
    const htmlPath = path.join(ROOT, out.html);
    if (!fs.existsSync(htmlPath) || fs.readFileSync(htmlPath, 'utf8') !== html) fail(`${out.html} 이 원문과 달라요 — node tools/build-guide.mjs`);
    else ok(`${out.html} == 원문`);
    const pdfRel = path.posix.join(path.posix.dirname(out.html), doc.meta.pdf);
    let stamp = {};
    try { const j = JSON.parse(fs.readFileSync(path.join(ROOT, 'guide/build.json'), 'utf8')); if (j && typeof j === 'object' && !Array.isArray(j)) stamp = j; } catch { /* 없음 */ }
    const st = pdfState({ html, pdfPath: path.join(ROOT, pdfRel), pdfRel, record: stamp[out.lang], want: Number(doc.meta.sheets || 0), ids: doc.pages.map(p => p.id) });
    if (st.ok) ok(st.message); else fail(st.message);
    if (st.ok && st.startsUnknown) warn('PDF 에서 쪽이 시작하는 장을 읽지 못했어요 — 장수만 확인했어요(한 쪽이 넘쳤는지 눈으로 보세요)');
    if (st.ok && st.printerUnknown) warn('PDF 를 어느 크롬으로 찍었는지 읽지 못했어요 — 장마다 바닥글이 찍혔는지 눈으로 보세요');
    // 바닥글 두 글은 한 줄에 나란히 선다(줄바꿈 없음). 제목이 길어지면 서로 겹친다.
    {
      const foot = footText(doc.meta), need = footWidth(foot.left) + footWidth(foot.right) + 24;
      if (need > FOOT_ROOM) warn(`PDF 바닥글이 한 줄에 들어가지 않을 수 있어요(어림 ${Math.round(need)}pt, 자리 ${FOOT_ROOM}pt) — 머리말의 title 을 줄이거나 찍힌 PDF 의 바닥을 눈으로 보세요`);
    }
    // PDF 에는 검색 제외 표시(noindex)를 달 수 없다 — GitHub Pages 에는 응답 머리글을 바꾸는 설정이 없다. 링크 전용인 동안은
    // robots.txt 로 긁어 가지 않게 둔다. 이것은 긁는 것만 막는다: 다른 사이트가 PDF 주소를 링크하면 주소만 검색에 나올 수 있다.
    // 페이지는 막으면 안 된다 — 막으면 검색 로봇이 페이지의 noindex 를 읽지 못한다.
    {
      const unlisted = html.includes('content="noindex"');
      const groups = robotsGroups();
      const who = names => names.map(n => (n === '*' ? "'User-agent: *' 묶음" : `'${n}' 묶음`)).join(', ');
      if (!groups) { if (unlisted) fail(`robots.txt 가 없어요 — 링크 전용인 동안 'Disallow: /${pdfRel}' 로 PDF 를 긁지 않게 두세요`); }
      else {
        const { open, shut } = robotsVerdict(groups, '/' + pdfRel, new URL(doc.meta.url).pathname);
        if (shut.length) fail(`robots.txt 가 설명서 페이지(${new URL(doc.meta.url).pathname})까지 막고 있어요 — ${who(shut)}. 막으면 검색 로봇이 페이지를 읽지 못해요. PDF 한 줄만 막으세요`);
        if (unlisted) {
          if (open.length) fail(`robots.txt 가 ${pdfRel} 을 막지 않아요 — ${who(open)}. 링크 전용인 동안 검색 로봇이 긁어 가지 않게 'Disallow: /${pdfRel}' 를 두세요`);
          else if (!shut.length) ok(`robots.txt 가 ${pdfRel} 만 긁지 않게 막고 있음 (페이지는 열려 있음)`);
        } else if (!open.includes('*')) {
          console.log(`       공개 페이지예요. robots.txt 는 ${pdfRel} 을 계속 막고 있어요 — 검색 결과를 페이지로 모으려면 그대로 두고, PDF 도 검색에 나오게 하려면 그 줄을 지우세요.`);
        }
      }
    }
    if (html.includes('content="noindex"')) console.log('       지금은 검색에 안 잡히는 링크 전용 페이지예요(머리말 visibility: unlisted). 공개할 때 README \'사용 설명서\' 절을 보세요.');
  }

  console.log('\n[8] 앱이 여는 설명서 주소');
  if (app) {
    const wantWeb = doc.meta.url, wantPdf = doc.meta.url + doc.meta.pdf;
    // ① 입구가 쓰는 두 주소를 그 파일에서 직접 읽는다(경로나 도메인이 통째로 틀려도 잡히게).
    const entry = path.join(app, 'iOSApp/Services/UserGuide.swift');
    // 입구가 없는 것은 경고다: 설명서는 앱보다 먼저 홈페이지에 올라가므로(README), 입구가 아직 없는 앱과도 맞춰 볼 수 있어야 한다.
    if (!fs.existsSync(entry)) warn('앱에 설명서 입구(iOSApp/Services/UserGuide.swift)가 없어요 — 입구를 넣은 뒤 다시 보세요');
    else {
      const code = stripSwiftComments(fs.readFileSync(entry, 'utf8'));   // 주석에 남은 옛 선언을 읽지 않게
      const read = name => { const m = new RegExp(`static\\s+let\\s+${name}\\s*=\\s*URL\\(string:\\s*"([^"]+)"\\)`).exec(code); return m ? m[1] : null; };
      const web = read('webURL'), pdf = read('pdfURL');
      if (web === null || pdf === null) fail(`UserGuide.swift 에서 ${web === null ? 'webURL' : 'pdfURL'} 을 읽지 못했어요 — 선언 모양이 바뀌었는지 보세요`);
      else {
        if (web !== wantWeb) fail(`앱이 여는 설명서 주소가 달라요: ${web} (설명서는 ${wantWeb})`);
        if (pdf !== wantPdf) fail(`앱이 여는 PDF 주소가 달라요: ${pdf} (설명서는 ${wantPdf})`);
        if (web === wantWeb && pdf === wantPdf) ok('앱의 webURL · pdfURL 이 설명서와 같음');
      }
    }
    // ② 다른 곳에 따로 적힌 설명서 주소가 없는가.
    const found = new Set();
    const walk = dir => { for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) walk(p);
      else if (f.name.endsWith('.swift')) for (const m of stripSwiftComments(fs.readFileSync(p, 'utf8')).matchAll(/https?:\/\/(?:www\.)?runvis\.app\/guide[^"\s)]*/g)) found.add(m[0]);
    } };
    for (const d of APP_SOURCE_DIRS) if (fs.existsSync(path.join(app, d))) walk(path.join(app, d));
    const wrong = [...found].filter(u => u !== wantWeb && u !== wantPdf);
    if (wrong.length) fail(`앱 코드에 설명서와 다른 주소가 있어요: ${wrong.join(', ')}`);
  }
}

console.log(`\n${failures ? '✗ 실패 ' + failures + '건' : '✓ 통과'}${warnings ? ' · 경고 ' + warnings + '건' : ''}`);
process.exit(failures ? 1 : 0);
