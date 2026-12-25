/**
 * 사용 설명서(guide/) — 원문 한 벌을 읽어 웹 페이지를 만든다.
 *
 * 왜 프리렌더(tools/prerender.mjs) 밖에 있나: 설명서는 지금 한국어 한 벌뿐이라 6개 사전에 넣을
 * 번역이 없고, 문장 수백 개를 한 줄짜리 사전에 넣으면 고치기도 어렵다. 그래서 404.html 처럼
 * 42페이지 밖에 따로 두고, 원문(guide/_src/<언어>.md) → guide/index.html 을 이 파일이 맡는다.
 * 다른 언어가 생기면 원문을 하나 더 두고 OUTPUTS 에 한 줄 더한다 — 그것만으로는 안 된다. 함께 고칠 곳: 이 파일의
 * renderGuide 에 한국어로 박힌 틀 글자('쪽' · '차례' · '최신판' · 날짜 모양 · 버튼과 바닥글), check-guide.mjs 의 EXPECTED 와
 * 대조할 앱 언어 표(지금은 ko.lproj 만 읽는다), robots.txt 의 새 PDF 줄, 앱의 UserGuide(주소 · isOffered).
 *
 * 원문 형식 (README '사용 설명서' 절에도 있다)
 *   ---                      머리말: title · subtitle · description · app · updated · url · pdf · sheets · visibility
 *   ---
 *   (머리말 다음, 첫 '## ' 앞의 문단은 맨 위 소개글)
 *   ## 제목                  한 쪽 (제목에는 꾸밈을 쓰지 않는다)
 *   @id p1                   쪽 id (주소 #p1)
 *   @when 첫날               언제 읽는 쪽인지
 *   ### 소제목
 *   문단 · '- ' 목록 · '1. ' 번호 목록 · '> ' 알림 상자
 *   **굵게** · [글자](#p4) · [[화면 문구]]
 *   ```screen iphone|watch   화면 그림 (줄 종류는 SCREEN_FIELDS)
 *   ```words                 낱말 풀이: id | 낱말 | 한 줄 뜻
 *
 * [[화면 문구]] 와 화면 그림 안의 글자는 앱 화면에 실제로 보이는 글자다. tools/check-guide.mjs 가
 * 앱 저장소의 한국어 표와 대조한다. 날마다 달라지는 자리는 ○○, 긴 문장의 앞부분만 옮길 때는 끝에 ….
 * 그림 안에서 숫자나 이름이 들어간 예시 값(7:30 · 12시간 남음)은 앞에 ~ 를 붙인다 — 버튼·제목처럼
 * 글자가 정해진 칸에는 붙일 수 없고(SCREEN_FIELDS 의 ex), 붙인 값도 앱 문장의 틀과 느슨하게 대조한다.
 *
 * 이 파일에 없는 모양의 줄은 글자로 흘려보내지 않고 형식 오류로 알린다(오타 하나가 화면에 그대로 나가지 않게).
 *
 * 표준 라이브러리만 쓴다.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GUIDE_DIR = path.join(ROOT, 'guide');

/**
 * 원문과 스타일이 놓인 폴더(guide/ 아래). 이름이 '_' 로 시작해야 한다.
 * 이 사이트는 GitHub Pages 가 저장소를 Jekyll 로 빌드해 내보낸다(.nojekyll 없음 — 2026-12-25 에 tools/ 의 안내문 두 개가
 * /tools/watch-capture.html 따위로 올라가 있었고 거기에 'Jekyll v3.10.0' 표시가 있었다. tools/_docs/ 로 옮기자 그 주소와
 * /tools/_docs/… 주소가 모두 404 가 됐다). GitHub Pages 의 Jekyll 은 마크다운 파일을 머리말(---)이 있든 없든 '페이지'로 읽어 HTML 로
 * 바꿔 올리고(README 같은 정해진 이름만 빼고), 그 안의 중괄호 문법(Liquid)을 실행한다. 원문이 guide/src/ko.md 에 있으면
 * 꾸밈이 풀리지 않은 설명서가 /guide/src/ko.html 로 하나 더 올라간다(검색 제외 표시도 없이). 원문에 짝이 맞는 중괄호 두 개가
 * 들어가면 그 글자가 사라지고, 닫히지 않은 중괄호나 모르는 태그가 들어가면 사이트 빌드가 통째로 멈춘다.
 * '_' 로 시작하는 파일·폴더는 Jekyll 이 읽지도 올리지도 않는다(어느 깊이의 폴더든). tools/check-guide.mjs [1] 이 이 자리를 지킨다.
 * Jekyll 을 거치지 않는 배포(.nojekyll · 다른 호스팅)에서는 이 폴더도 그대로 올라간다 — 깨지지는 않고 원문이 보일 뿐이다.
 * 이름을 바꾸면 README 와 세 도구의 머리말에 적힌 'guide/_src' 도 고치고, --pdf 로 다시 만든다(산출물 첫 줄의 주석이 바뀐다).
 */
export const SRC_DIR = '_src';

/** 원문 → 산출물. 언어를 더하면 여기에 한 줄. */
export const OUTPUTS = [
  { lang: 'ko', src: `guide/${SRC_DIR}/ko.md`, html: 'guide/index.html' },
];

/**
 * 화면 그림의 줄 종류 → 칸 수(최소, 최대).
 *   ui: 그 칸이 화면 문구인가(앱의 한국어 표와 글자 그대로 대조).
 *   ex: 그 칸에 ~(예시 값)를 쓸 수 있는가. 버튼·제목·탭처럼 글자가 정해진 칸은 false.
 */
export const SCREEN_FIELDS = {
  bar:       { min: 1, max: 1, ui: [true], ex: [false] },
  label:     { min: 1, max: 1, ui: [true], ex: [false] },
  headline:  { min: 1, max: 1, ui: [true], ex: [false] },
  text:      { min: 1, max: 1, ui: [true], ex: [true] },
  primary:   { min: 1, max: 1, ui: [true], ex: [false] },
  secondary: { min: 1, max: 1, ui: [true], ex: [false] },
  link:      { min: 1, max: 1, ui: [true], ex: [false] },
  lock:      { min: 1, max: 1, ui: [true], ex: [false] },
  badge:     { min: 1, max: 1, ui: [true], ex: [false] },
  choice:    { min: 2, max: 3, ui: [true, true, true], ex: [false, false, false] },
  card:      { min: 1, max: 3, ui: [true, true, true], ex: [false, true, true] },
  row:       { min: 1, max: 2, ui: [true, true], ex: [true, true] },
  ring:      { min: 2, max: 2, ui: [false, true], ex: [true, false] },
  tabs:      { min: 2, max: 5, ui: [true, true, true, true, true], ex: [false, false, false, false, false] },
  gap:       { min: 0, max: 0, ui: [], ex: [] },
};

/** 페이지가 스스로 쓰는 id — 쪽 id 로 쓰면 주소가 겹친다. */
const RESERVED_IDS = new Set(['main', 'toc', 'send', 'sendmsg']);

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// 글자 꾸밈 세 가지. [[ ]] 안에는 대괄호를 쓰지 않는다(겹친 괄호를 엉뚱하게 자르지 않게).
const UI_RE = /\[\[([^\[\]]+)\]\]/g;
// 주소 칸에는 대괄호·꺾쇠·따옴표·제어 문자를 받지 않는다(주소 안에 [[ ]] 를 넣어 속성 값을 깨뜨리지 못하게).
const LINK_RE = /\[([^\[\]]+)\]\((#[a-z][a-z0-9-]*|https:\/\/[^)\s\[\]<>"\u0000-\u001f]+|mailto:[^)\s\[\]<>"\u0000-\u001f]+)\)/g;
const BOLD_RE = /\*\*(.+?)\*\*/g;

/** 꾸밈으로 읽히지 못하고 글자로 남을 표시를 찾는다. 돌려주는 값: 문제 설명 목록. */
export function inlineProblems(text) {
  let s = text.replace(UI_RE, ' ');
  // 굵게는 링크 글자 안에서, 그리고 링크 밖에서 따로 짝을 맞춘다(페이지를 그릴 때 그렇게 읽는다).
  // 링크 안팎에 걸쳐 쓴 ** 는 어느 쪽에서도 짝을 찾지 못해 글자로 남는다.
  let acrossLink = false;
  s = s.replace(LINK_RE, (_, t) => { if (t.replace(BOLD_RE, '$1').includes('**')) acrossLink = true; return ' '; }).replace(BOLD_RE, '$1');
  const out = [];
  if (s.includes('[[') || s.includes(']]')) out.push('짝이 맞지 않는 [[ ]]');
  if (s.includes('](')) out.push('읽을 수 없는 링크 — [글자](#p4) · [글자](https://…) · [글자](mailto:…) 만 돼요');
  if (s.includes('**') || acrossLink) out.push('짝이 맞지 않는 **');
  return out;
}

/** 원문을 읽어 구조로 만든다. 형식 오류는 errors 에 모은다(던지지 않는다 — 검사 도구가 한꺼번에 보여 준다). */
export function parseGuide(src) {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  // quotes: 앱과 글자 그대로 대조할 화면 문구 · examples: ~ 가 붙은 예시 값 · figures: 그림 안의 모든 칸(금지어 검사용)
  const doc = { meta: Object.create(null), intro: [], pages: [], errors: [], quotes: [], examples: [], figures: [], links: [] };
  // 보이지 않는 제어 문자는 받지 않는다(탭은 된다). 글자 꾸밈을 풀 때 쓰는 자리 표시(NUL)와 섞이면 안 된다.
  lines.forEach((l, n) => { if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(l)) doc.errors.push(`${n + 1}줄: 보이지 않는 제어 문자가 들어 있어요`); });
  let i = 0;
  if (lines[0] === '---') {
    i = 1;
    for (; i < lines.length && lines[i] !== '---'; i++) {
      const m = /^([A-Za-z]+):\s*(.*)$/.exec(lines[i]);
      if (m) doc.meta[m[1]] = m[2].trim();
      else if (lines[i].trim()) doc.errors.push(`${i + 1}줄: 머리말은 '이름: 값' 꼴이어야 해요`);
    }
    if (i >= lines.length) doc.errors.push('머리말이 닫히지 않았어요(--- 가 하나뿐)');
    i++;
  }
  let page = null;
  const where = () => (page ? page.id || page.title : '소개글');
  const push = block => (page ? page.blocks : doc.intro).push(block);
  const quote = (text, kind) => doc.quotes.push({ text, kind, page: where() });

  /** 본문 한 덩이: 화면 문구를 모으고, 꾸밈이 깨진 곳을 오류로. */
  const prose = (text, lineNo) => {
    for (const m of text.matchAll(UI_RE)) quote(m[1], 'inline');
    // 링크는 페이지를 그릴 때와 같은 순서로 읽는다: [[ ]] 를 먼저 걷어 낸 글에서(링크 글자 안의 화면 문구도 링크의 일부다).
    // 검사 도구가 원문에 정규식을 따로 돌리면 '[ [[설정]] 보기 ](#없는쪽)' 같은 링크를 보지 못한다.
    for (const m of text.replace(UI_RE, '\u0001').matchAll(LINK_RE)) doc.links.push({ text: m[1].replace(/\u0001|\*\*/g, '').trim(), href: m[2], page: where() });
    for (const p of inlineProblems(text)) doc.errors.push(`${lineNo}줄: ${p}`);
  };

  for (; i < lines.length; i++) {
    const line = lines[i];
    if (!line.trim()) continue;

    let m;
    if ((m = /^## (.*\S)\s*$/.exec(line))) {
      const title = m[1].trim();
      if (/\[\[|\]\]|\*\*|\]\(/.test(title)) doc.errors.push(`${i + 1}줄: 쪽 제목에는 꾸밈([[ ]] · ** · 링크)을 쓸 수 없어요`);
      page = { title, id: '', when: '', blocks: [], line: i + 1 };
      doc.pages.push(page);
      continue;
    }
    if ((m = /^@(id|when)\s+(.*\S)\s*$/.exec(line))) {
      if (!page) doc.errors.push(`${i + 1}줄: @${m[1]} 는 '## 제목' 아래에 와야 해요`);
      else if (page[m[1]]) doc.errors.push(`${i + 1}줄: @${m[1]} 가 한 쪽에 두 번 나와요`);
      else page[m[1]] = m[2].trim();
      continue;
    }
    if ((m = /^### (.*\S)\s*$/.exec(line))) { push({ t: 'h3', text: m[1].trim() }); prose(m[1], i + 1); continue; }

    if ((m = /^```(\w+)[ \t]*(\w*)[ \t]*$/.exec(line))) {
      const kind = m[1], arg = m[2], start = i + 1, body = [];
      for (i++; i < lines.length && !/^```\s*$/.test(lines[i]); i++) body.push(lines[i]);
      if (i >= lines.length) doc.errors.push(`${start}줄: \`\`\`${kind} 블록이 닫히지 않았어요`);
      if (kind === 'screen') {
        if (arg !== 'iphone' && arg !== 'watch') doc.errors.push(`${start}줄: 화면 그림은 'screen iphone' 이나 'screen watch' 여야 해요`);
        const rows = [];
        body.forEach((raw, k) => {
          const ln = raw.trim();
          if (!ln) return;
          const at = start + k + 1;
          const mm = /^(\w+)(?::\s*(.*))?$/.exec(ln);
          const type = mm && mm[1];
          const spec = type && Object.hasOwn(SCREEN_FIELDS, type) ? SCREEN_FIELDS[type] : null;
          if (!spec) { doc.errors.push(`${at}줄: 화면 그림에 없는 줄 종류 '${ln.split(':')[0]}'`); return; }
          let rest = (mm[2] || '').trim(), callout = '', selected = 0;
          const c = /(?:^|\s+)#(\d+)$/.exec(rest);
          if (c) { callout = c[1]; rest = rest.slice(0, c.index).trim(); }
          if (callout && Number(callout) < 1) doc.errors.push(`${at}줄: 번호 딱지는 1부터예요 (#${callout})`);
          if (callout && (type === 'tabs' || type === 'gap')) doc.errors.push(`${at}줄: '${type}' 줄에는 번호 딱지(#${callout})를 붙일 수 없어요`);
          if (type === 'tabs') { const s = /\s+@(\d+)$/.exec(rest); if (s) { selected = Number(s[1]); rest = rest.slice(0, s.index).trim(); } }
          if (spec.max === 0 && rest) doc.errors.push(`${at}줄: '${type}' 줄에는 글을 적을 수 없어요`);
          const cells = spec.max === 0 ? [] : rest.split(/\s+\|\s+/).map(x => x.trim()).filter(x => x !== '');
          if (cells.length < spec.min || cells.length > spec.max) {
            doc.errors.push(`${at}줄: '${type}' 줄은 칸이 ${spec.min}${spec.max !== spec.min ? '~' + spec.max : ''}개여야 해요`);
          }
          if (type === 'tabs' && (selected < 0 || selected > cells.length)) doc.errors.push(`${at}줄: 고른 탭 @${selected} 이 탭 수(${cells.length})를 넘어요`);
          const fields = cells.map((cell, n) => {
            const example = cell.startsWith('~');
            const text = example ? cell.slice(1).trim() : cell;
            if (example && !spec.ex[n]) doc.errors.push(`${at}줄: '${type}' 줄의 ${n + 1}번째 칸에는 ~(예시)를 쓸 수 없어요 — 화면 글자 그대로 적고, 달라지는 자리는 ○○ 로`);
            if (!text) doc.errors.push(`${at}줄: 빈 칸이 있어요`);
            doc.figures.push({ text, page: where() });
            if (example) doc.examples.push({ text, kind: `screen:${type}`, page: where() });
            else if (spec.ui[n]) quote(text, `screen:${type}`);
            return { text, example };
          });
          rows.push({ type, fields, callout, selected });
        });
        push({ t: 'screen', device: arg, rows });
      } else if (kind === 'words') {
        const words = [];
        body.forEach((raw, k) => {
          if (!raw.trim()) return;
          const at = start + k + 1;
          const cells = raw.split(/\s+\|\s+/).map(x => x.trim());
          if (cells.length !== 3 || !/^[a-z0-9-]+$/.test(cells[0]) || !cells[1] || !cells[2]) { doc.errors.push(`${at}줄: 낱말 풀이는 'id | 낱말 | 한 줄 뜻' 꼴이어야 해요`); return; }
          if (/\[\[|\]\]|\*\*|\]\(/.test(cells[1])) doc.errors.push(`${at}줄: 낱말 칸에는 꾸밈을 쓸 수 없어요`);
          words.push({ id: cells[0], word: cells[1], line: cells[2] });
          prose(cells[2], at);
        });
        push({ t: 'words', words });
      } else {
        doc.errors.push(`${start}줄: 모르는 블록 \`\`\`${kind}`);
      }
      continue;
    }

    if (/^- /.test(line) || /^\d+\. /.test(line)) {
      const ordered = /^\d+\. /.test(line);
      const re = ordered ? /^\d+\. (.*)$/ : /^- (.*)$/;
      const items = [], at = [];
      for (; i < lines.length; i++) {
        const mm = re.exec(lines[i]);
        if (mm) { items.push(mm[1].trim()); at.push(i + 1); }
        else if (/^\s{2,}\S/.test(lines[i]) && items.length) items[items.length - 1] += ' ' + lines[i].trim();
        else break;
      }
      i--;
      items.forEach((x, k) => { if (!x) doc.errors.push(`${at[k]}줄: 빈 목록 줄`); prose(x, at[k]); });
      push({ t: ordered ? 'ol' : 'ul', items });
      continue;
    }

    if (/^>/.test(line)) {
      const parts = [], at = i + 1;
      for (; i < lines.length && /^>/.test(lines[i]); i++) parts.push(lines[i].replace(/^> ?/, '').trim());
      i--;
      const text = parts.join(' ').trim();
      if (!text) doc.errors.push(`${at}줄: 빈 알림 상자`);
      prose(text, at);
      push({ t: 'note', text });
      continue;
    }

    // 여기까지 왔는데 특별한 줄처럼 시작하면 모양이 틀린 것이다 — 글자로 흘려보내지 않는다.
    // (전에는 이런 줄에서 문단 읽기가 한 줄도 먹지 못하고 같은 줄을 끝없이 다시 읽었다.)
    if (/^(#|@|```|\* )/.test(line)) {
      doc.errors.push(`${i + 1}줄: 읽을 수 없는 줄 '${line.trim().slice(0, 40)}' — '## 제목' · '### 소제목' · '@id' · '@when' · '\`\`\`screen iphone' · '\`\`\`words' · '- 목록' 꼴만 돼요`);
      continue;
    }

    const parts = [], at = i + 1;
    for (; i < lines.length && lines[i].trim() && !/^(#|@|```|- |\* |\d+\. |>)/.test(lines[i]); i++) parts.push(lines[i].trim());
    if (!parts.length) { doc.errors.push(`${at}줄: 읽을 수 없는 줄`); continue; }   // 위에서 다 걸렀지만, 한 줄도 못 먹고 돌아가는 일은 없게 한다
    i--;
    const text = parts.join(' ');
    prose(text, at);
    push({ t: 'p', text });
  }

  // 구조 확인
  const seen = new Set();
  for (const p of doc.pages) {
    if (!p.id) doc.errors.push(`${p.line}줄: '${p.title}' 쪽에 @id 가 없어요`);
    else if (!/^[a-z][a-z0-9-]*$/.test(p.id)) doc.errors.push(`${p.line}줄: @id 는 영문 소문자·숫자·붙임표만 (${p.id})`);
    else if (RESERVED_IDS.has(p.id)) doc.errors.push(`${p.line}줄: @id ${p.id} 는 페이지가 쓰는 이름이라 쓸 수 없어요`);
    else if (seen.has(p.id)) doc.errors.push(`${p.line}줄: @id ${p.id} 가 두 번 나와요`);
    seen.add(p.id);
    if (!p.blocks.length) doc.errors.push(`${p.line}줄: '${p.title}' 쪽에 본문이 없어요`);
  }
  for (const p of doc.pages) for (const b of p.blocks) if (b.t === 'words') for (const w of b.words) {
    const id = 'w-' + w.id;
    if (seen.has(id)) doc.errors.push(`낱말 id ${w.id} 가 두 번 나오거나 쪽 id 와 겹쳐요`);
    seen.add(id);
  }
  // sheets 도 꼭 있어야 한다 — 없으면 '한 쪽 = 한 장'을 아무도 지키지 않는다.
  for (const k of ['title', 'app', 'updated', 'url', 'pdf', 'sheets']) if (!doc.meta[k]) doc.errors.push(`머리말에 ${k} 가 없어요`);
  if (doc.meta.url) {
    let good = /^https:\/\/[^\s/]+\/(?:[^\s]*\/)?$/.test(doc.meta.url);
    if (good) { try { good = new URL(doc.meta.url).protocol === 'https:'; } catch { good = false; } }   // 'https://[/' 처럼 모양만 맞는 주소
    if (!good) doc.errors.push(`머리말의 url 은 https:// 로 시작하고 / 로 끝나는 주소여야 해요 (${doc.meta.url})`);
  }
  // pdf 는 폴더 없는 파일 이름만 — '../' 가 들어가면 찍은 PDF 가 guide/ 밖의 파일을 덮어쓴다.
  if (doc.meta.pdf && !/^[A-Za-z0-9][A-Za-z0-9._-]*\.pdf$/.test(doc.meta.pdf)) doc.errors.push(`머리말의 pdf 는 폴더 없이 파일 이름만 적어요(영문·숫자·._- , .pdf 로 끝) (${doc.meta.pdf})`);
  if (doc.meta.visibility && doc.meta.visibility !== 'public' && doc.meta.visibility !== 'unlisted') doc.errors.push(`머리말의 visibility 는 public 이나 unlisted 여야 해요 (${doc.meta.visibility})`);
  if (doc.meta.sheets && !/^[1-9]\d*$/.test(doc.meta.sheets)) doc.errors.push(`머리말의 sheets 는 PDF 장수(숫자)여야 해요 (${doc.meta.sheets})`);
  return doc;
}

/** 쪽 번호: p0 … p13 은 0 … 13, 그 밖(낱말 풀이)은 빈 글자. */
export const pageNo = id => { const m = /^p(\d+)$/.exec(id); return m ? m[1] : ''; };

/** 본문 한 줄의 글자 꾸밈을 HTML 로. 링크 글자 안의 [[ ]] 와 ** 도 된다. */
function inline(text) {
  const hold = [];
  const keep = html => { hold.push(html); return `\u0000${hold.length - 1}\u0000`; };
  const bold = s => s.replace(BOLD_RE, '<strong>$1</strong>');
  // 원문의 NUL 은 자리 표시와 헷갈리므로 지운다(파서가 제어 문자를 형식 오류로 알린다).
  let s = text.replace(/\u0000/g, '').replace(UI_RE, (_, t) => keep(`<b class="ui">${esc(t)}</b>`));
  s = s.replace(LINK_RE, (_, t, href) => keep(`<a href="${esc(href)}">${bold(esc(t))}</a>`));
  s = bold(esc(s));
  // 나중에 넣은 것(링크)부터 푼다 — 링크 글자 안의 화면 문구는 그다음 차례에 풀린다.
  // 도는 횟수가 넣어 둔 조각 수로 정해져 있어, 어떤 입력에서도 끝난다(전에는 '남아 있는 동안' 돌았다).
  for (let n = hold.length - 1; n >= 0; n--) s = s.split(`\u0000${n}\u0000`).join(hold[n]);
  return s;
}

function screenHtml(block) {
  const out = [];
  // 번호 딱지: 화면 읽기 프로그램에는 '1번'으로 읽힌다(그림 한 장으로 이름을 준다).
  const n = row => (row.callout ? `<span class="n" role="img" aria-label="${row.callout}번">${row.callout}</span>` : '');
  for (const row of block.rows) {
    const f = row.fields.map(x => esc(x.text));
    switch (row.type) {
      case 'bar': out.push(`<div class="s-bar">${f[0]}${n(row)}</div>`); break;
      case 'label': out.push(`<div class="s-label">${f[0]}${n(row)}</div>`); break;
      case 'headline': out.push(`<div class="s-headline">${f[0]}${n(row)}</div>`); break;
      case 'text': out.push(`<div class="s-text">${f[0]}${n(row)}</div>`); break;
      case 'primary': out.push(`<div class="s-btn s-primary">${f[0]}${n(row)}</div>`); break;
      case 'secondary': out.push(`<div class="s-btn s-secondary">${f[0]}${n(row)}</div>`); break;
      case 'link': out.push(`<div class="s-link">${f[0]}${n(row)}</div>`); break;
      // 자물쇠는 그림(::before)뿐이라, 눈에 보이지 않는 글자로도 적는다.
      case 'lock': out.push(`<div class="s-lock"><span class="vh">잠김: </span>${f[0]}${n(row)}</div>`); break;
      case 'badge': out.push(`<div class="s-badge"><span>${f[0]}</span>${n(row)}</div>`); break;
      case 'choice': out.push(`<div class="s-choice">${f.map(x => `<span>${x}</span>`).join('')}${n(row)}</div>`); break;
      case 'card': out.push(`<div class="s-card"><b>${f[0]}</b>${f[1] ? `<span class="v">${f[1]}</span>` : ''}${f[2] ? `<span class="s">${f[2]}</span>` : ''}${n(row)}</div>`); break;
      case 'row': out.push(`<div class="s-row"><b>${f[0]}</b>${f[1] ? `<span>${f[1]}</span>` : ''}${n(row)}</div>`); break;
      case 'ring': out.push(`<div class="s-ring"><span class="num">${f[0]}</span><span>${f[1]}</span>${n(row)}</div>`); break;
      case 'tabs': out.push(`<div class="s-tabs">${f.map((x, k) => `<span${k + 1 === row.selected ? ' class="on"' : ''}>${x}</span>`).join('')}</div>`); break;
      case 'gap': out.push('<div class="s-gap"></div>'); break;
    }
  }
  const name = block.device === 'watch' ? '워치 화면' : '아이폰 화면';
  return `<figure class="scr scr-${block.device}"><div class="scr-dev" role="group" aria-label="${name} 그림">${out.join('')}</div><figcaption>${name}을 단순하게 옮긴 그림</figcaption></figure>`;
}

function blocksHtml(blocks) {
  return blocks.map(b => {
    switch (b.t) {
      case 'p': return `<p>${inline(b.text)}</p>`;
      case 'h3': return `<h3>${inline(b.text)}</h3>`;
      case 'ul': return `<ul>${b.items.map(x => `<li>${inline(x)}</li>`).join('')}</ul>`;
      case 'ol': return `<ol>${b.items.map(x => `<li>${inline(x)}</li>`).join('')}</ol>`;
      case 'note': return `<p class="note">${inline(b.text)}</p>`;
      case 'screen': return screenHtml(b);
      case 'words': return `<dl class="words">${b.words.map(w => `<div id="w-${w.id}"><dt>${esc(w.word)}</dt><dd>${inline(w.line)}</dd></div>`).join('')}</dl>`;
      default: return '';
    }
  }).join('\n');
}

const koDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || ''); return m ? `${m[1]}년 ${Number(m[2])}월 ${Number(m[3])}일` : iso; };

const CSS_PATH = path.join(GUIDE_DIR, SRC_DIR, 'guide.css');
const CSS = fs.existsSync(CSS_PATH) ? fs.readFileSync(CSS_PATH, 'utf8') : '';

/** 주석과 빈 줄을 뺀 CSS (사이트의 다른 페이지처럼 산출물에는 주석을 싣지 않는다). */
const minCss = css => css.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').map(l => l.trim()).filter(Boolean).join('\n');

/** CSS 문자열 값(@page 여백 상자의 content). <style> 안에 들어가므로 '<' 도 풀어 적는다. */
const cssStr = v => '"' + String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/[\\"]/g, '\\$&').replace(/</g, '\\3c ') + '"';

/** <script> 안에 넣는 글자: JSON 에 더해 '<' 를 풀어 적는다(값에 </script> 가 있어도 스크립트가 끊기지 않게). */
const js = v => JSON.stringify(v).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

/** PDF 장마다 바닥에 찍는 두 글(왼쪽: 무엇의 어느 판인지 · 오른쪽: 최신판이 있는 곳). check-guide 가 길이를 본다. */
export function footText(m) {
  return { left: `${m.title} · 앱 ${m.app} 기준 · ${koDate(m.updated)} 고침`, right: `최신판 ${String(m.url).replace(/^https:\/\//, '')}` };
}

/** 구조 → 완성된 HTML 한 장. */
export function renderGuide(doc, { lang = 'ko' } = {}) {
  const m = doc.meta;
  const unlisted = (m.visibility || 'unlisted') !== 'public';
  const title = m.title;
  const desc = m.description || m.subtitle || title;
  const url = m.url;
  // 바닥글 링크는 사이트 주소를 통째로 적는다 — PDF 는 file:// 로 연 페이지를 찍어서, '/privacy.html' 은
  // 받는 사람 기기의 파일 주소(file:///privacy.html)로 굳는다.
  if (!CSS.trim()) throw new Error(`guide/${SRC_DIR}/guide.css 가 없거나 비어 있어요 — 모양 없이는 페이지와 PDF 를 만들지 않아요`);
  const origin = new URL(url).origin;
  const stamp = `앱 ${m.app} 기준 · ${koDate(m.updated)} 고침`;
  const toc = doc.pages.map(p => {
    const no = pageNo(p.id);
    return `<li><a href="#${p.id}"><span class="no">${no !== '' ? no + '쪽' : '부록'}</span><span class="tt">${esc(p.title)}</span>${p.when ? `<span class="wh">${esc(p.when)}</span>` : ''}</a></li>`;
  }).join('');
  const pages = doc.pages.map(p => {
    const no = pageNo(p.id);
    return `<section class="pg" id="${p.id}">
<header class="pg-h"><span class="pg-no">${no !== '' ? no + '쪽' : '부록'}</span>${p.when ? `<span class="pg-wh">${esc(p.when)}</span>` : ''}</header>
<h2>${esc(p.title)}</h2>
${blocksHtml(p.blocks)}
<p class="up noprint"><a href="#toc">차례로</a></p>
</section>`;
  }).join('\n');
  const mailto = `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(url)}`;
  // PDF 의 장마다 바닥에 '어느 버전 기준인지 · 최신판이 어디 있는지'를 찍는다. PDF 는 한 번 나가면 고칠 수 없고 한 장씩
  // 따로 돌기도 해서, 표지에만 적어 두면 낡은 장을 알아볼 길이 없다. 여백 상자는 쪽 여백 안에 찍혀 본문을 밀지 않는다
  // (크롬 131부터. 사파리와 파이어폭스는 그리지 않는다 — 내보내는 PDF 는 크롬으로 찍고, build-guide.mjs 가 크롬 버전을 본다).
  // 글자 모양은 guide.css 의 @page 에 있고, 표지(첫 장)는 같은 말이 크게 적혀 있어 뺀다.
  const foot = footText(m);
  const pageFoot = `@page{@bottom-left{content:${cssStr(foot.left)}}@bottom-right{content:${cssStr(foot.right)}}}
@page:first{@bottom-left{content:none}@bottom-right{content:none}}`;

  return `<!DOCTYPE html>
<!-- 만든 파일 — 손으로 고치지 마세요. 원문: guide/${SRC_DIR}/${lang}.md · 틀: tools/guide-lib.mjs · 다시 만들기: node tools/build-guide.mjs -->
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#000000">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${unlisted ? 'noindex' : 'index,follow'}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Runvis">
<meta property="og:locale" content="${lang === 'ko' ? 'ko_KR' : esc(lang)}">
<meta property="og:image" content="${esc(origin)}/assets/og-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" href="/assets/favicon.svg" type="image/svg+xml">
<link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="manifest" href="/site.webmanifest">
<style>
${minCss(CSS)}
${pageFoot}
</style>
</head>
<body>
<a class="skip noprint" href="#main">본문으로 건너뛰기</a>
<div class="cover" aria-hidden="true">
<p class="cover-brand">Runvis</p>
<p class="cover-title">${esc(title.replace(/^Runvis\s*/, ''))}</p>
${m.subtitle ? `<p class="cover-sub">${esc(m.subtitle)}</p>` : ''}
<p class="cover-meta">${esc(stamp)}</p>
<p class="cover-url">늘 최신판은 여기에 있어요<br><b>${esc(url.replace(/^https:\/\//, ''))}</b></p>
<p class="cover-foot">이 PDF는 받은 날의 내용이에요. 앱이 바뀌면 설명서도 바뀌니, 화면과 다르면 위 주소의 최신판을 보세요.</p>
</div>
<main class="wrap" id="main">
<div class="topbar noprint"><a class="back" href="/">← Runvis 홈으로</a></div>
<h1>${esc(title)}</h1>
${m.subtitle ? `<p class="lead">${esc(m.subtitle)}</p>` : ''}
<p class="stamp">${esc(stamp)}</p>
<div class="intro">
${blocksHtml(doc.intro)}
</div>
<div class="acts noprint">
<a class="act" href="${esc(m.pdf)}" download>PDF로 받기</a>
<button class="act" type="button" id="send">나에게 보내기</button>
<a class="act-sub" href="${esc(mailto)}">메일 쓰기 화면으로 보내기</a>
<p class="acts-note" id="sendmsg" role="status">보내기는 내 기기의 공유 화면과 메일 앱이 해요. Runvis는 메일 주소나 연락처를 받지 않아요.</p>
</div>
<nav class="toc" id="toc" aria-label="차례">
<h2 class="toc-h">차례</h2>
<ol>${toc}</ol>
</nav>
${pages}
<footer class="foot">
<p>문의 <a href="mailto:help@runvis.app">help@runvis.app</a> · <a href="${esc(origin)}/privacy.html">개인정보 처리방침</a> · <a href="${esc(origin)}/terms.html">이용약관</a></p>
<p>Runvis는 의료기기가 아닙니다. 기록을 Runvis 서버로 보내지 않아요.</p>
<p>쿠라라 스튜디오 (CURARA Studio) · ${esc(stamp)}</p>
</footer>
</main>
<script>
(function(){
  var b=document.getElementById("send"),msg=document.getElementById("sendmsg");
  if(!b)return;
  var url=${js(url)},title=${js(title)};
  var done=function(){msg.textContent="설명서 링크를 복사했어요. 메일이나 메신저에 붙여 넣어 나에게 보내면 돼요.";};
  var show=function(){msg.textContent="이 링크를 복사해 나에게 보내면 돼요: "+url;};
  var copy=function(){
    if(navigator.clipboard&&navigator.clipboard.writeText){navigator.clipboard.writeText(url).then(done,show);}else{show();}
  };
  b.addEventListener("click",function(){
    if(navigator.share){
      navigator.share({title:title,url:url}).catch(function(e){if(e&&e.name==="AbortError")return;copy();});
      return;
    }
    copy();
  });
})();
</script>
</body>
</html>
`;
}

export const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');

/** PDF 의 장수. 크롬(Skia)이 찍은 PDF 는 쪽 객체가 압축되지 않은 '/Type /Page' 로 들어 있다. PDF 가 아니면 0. */
export function pdfSheets(buf) {
  if (!buf || buf.length < 8 || buf.subarray(0, 5).toString('latin1') !== '%PDF-') return 0;
  // 끝이 잘린 파일(찍다가 죽은 크롬)은 PDF 로 치지 않는다. 이 함수는 PDF 를 다 읽는 해석기가 아니라, 우리 빌드가 찍은
  // 파일의 장수를 세는 어림이다 — 놓인 파일이 그 파일인지는 build.json 의 지문(pdfSha)이 지킨다.
  if (!buf.subarray(Math.max(0, buf.length - 1024)).toString('latin1').includes('%%EOF')) return 0;
  return (buf.toString('latin1').match(/\/Type\s*\/Page(?![A-Za-z])/g) || []).length;
}

/** 장마다 찍는 바닥글(@page 여백 상자)을 그리는 가장 낮은 크롬. 더 낮으면 바닥글만 조용히 빠진 PDF 가 나온다(장수는 같다). */
export const MIN_FOOTER_CHROME = 131;

/** 이 PDF 를 찍은 크롬의 주 버전 — PDF 에 적힌 만든 도구('Skia/PDF m159')에서 읽는다. 읽지 못하면 0. */
export function pdfPrintedBy(buf) {
  const m = /\/Producer\s*\(Skia\/PDF m(\d+)/.exec(buf.toString('latin1'));
  return m ? Number(m[1]) : 0;
}

/**
 * 쪽(id)마다 PDF 의 몇째 장에서 시작하는가 — Map(id → 장 번호, 1부터). 크롬이 찍은 PDF 는 페이지 안의 링크가 가리키는 id 를
 * '이름 붙은 목적지'(Catalog 의 /Dests)로 적어 두고, 사전 객체는 압축하지 않는다. 읽지 못하면 null(그때는 장수만 본다).
 * 왜 필요한가: 장수의 합만 보면, 한 쪽이 다음 장으로 넘친 날 낱말 풀이가 한 장 줄어 합이 같아지는 경우를 놓친다
 * (2026-12-25 검토에서 사본으로 재현).
 */
export function pdfPageStarts(buf) {
  if (!pdfSheets(buf)) return null;
  const text = buf.toString('latin1');
  const objs = new Map();
  for (const m of text.matchAll(/(?:^|[\r\n])(\d+) 0 obj\b([\s\S]*?)endobj/g)) objs.set(Number(m[1]), m[2]);
  let catalog = null;
  for (const body of objs.values()) if (/\/Type\s*\/Catalog\b/.test(body)) { catalog = body; break; }
  if (!catalog) return null;
  const pagesRef = /\/Pages\s+(\d+) 0 R/.exec(catalog), destsRef = /\/Dests\s+(\d+) 0 R/.exec(catalog);
  if (!pagesRef || !destsRef) return null;
  const order = [];
  const walk = (n, depth) => {
    const body = objs.get(n);
    if (!body || depth > 12 || order.length > 20000) return false;
    if (/\/Type\s*\/Pages\b/.test(body)) {
      const kids = /\/Kids\s*\[([^\]]*)\]/.exec(body);
      if (!kids) return false;
      for (const k of kids[1].matchAll(/(\d+) 0 R/g)) if (!walk(Number(k[1]), depth + 1)) return false;
      return true;
    }
    order.push(n);
    return true;
  };
  if (!walk(Number(pagesRef[1]), 0) || !order.length) return null;
  const dests = objs.get(Number(destsRef[1]));
  if (!dests) return null;
  const starts = new Map();
  for (const m of dests.matchAll(/\/([^\s\/\[\]<>()]+)\s*\[\s*(\d+) 0 R/g)) {
    const at = order.indexOf(Number(m[2]));
    if (at >= 0) starts.set(m[1], at + 1);
  }
  return starts.size ? starts : null;
}

/**
 * 쪽마다 제 장에서 시작하는가: 표지 1장 · 소개와 차례 1장 · 그다음부터 한 쪽에 한 장(낱말 풀이만 여러 장).
 *   ids: 찍힌 순서의 쪽 id. 돌려주는 값: 어긋난 첫 쪽을 알리는 글 · 모두 맞으면 '' · 읽지 못했으면 null.
 */
export function pageStartProblem(starts, ids) {
  // 쪽 하나라도 자리를 읽지 못하면 '모름'이다 — 읽힌 쪽만 보고 맞다고 하지 않는다(차례가 모든 쪽을 링크하므로 평소에는 다 읽힌다).
  if (!starts || !ids.length || ids.some(id => !starts.has(id))) return null;
  const FIRST = 3;
  for (let i = 0; i < ids.length; i++) {
    const got = starts.get(ids[i]);
    if (got !== FIRST + i) {
      const no = pageNo(ids[i]);
      const why = got > FIRST + i
        ? '그 앞의 쪽이 한 장을 넘겼어요. 그 쪽의 글을 줄이세요'
        : '그 앞에서 장이 덜 나뉘었어요. 표지와 차례가 한 장에 붙었는지, 쪽 사이의 장 나누기가 빠졌는지 보세요';
      return `${no !== '' ? no + '쪽이' : '낱말 풀이가'} PDF 의 ${got}장에서 시작해요(${FIRST + i}장이어야 해요) — ${why}`;
    }
  }
  return '';
}

/**
 * 놓여 있는 PDF 가 지금 페이지로 찍은 그 파일인가. build-guide --check 와 check-guide [7] 이 같이 쓴다.
 *   html: 지금 원문으로 만든 페이지 · record: guide/build.json 의 이 언어 칸 · want: 머리말의 sheets(없으면 0) · ids: 쪽 id(찍힌 순서)
 * 돌려주는 값: { ok, message, startsUnknown, printerUnknown }
 *   startsUnknown: 쪽이 시작하는 장을 읽지 못해 장수만 본 경우 · printerUnknown: 어느 크롬으로 찍었는지 읽지 못한 경우
 */
export function pdfState({ html, pdfPath, pdfRel, record, want, ids = [] }) {
  const again = ' — node tools/build-guide.mjs --pdf';
  if (!fs.existsSync(pdfPath)) return { ok: false, message: `${pdfRel} 이 없어요${again}` };
  const buf = fs.readFileSync(pdfPath);
  const sheets = pdfSheets(buf);
  if (!sheets) return { ok: false, message: `${pdfRel} 이 PDF 가 아니에요${again}` };
  if (!record || record.pdfOf !== sha256(html)) return { ok: false, message: `${pdfRel} 이 지금 페이지보다 오래됐어요${again}` };
  if (record.pdfSha !== sha256(buf)) return { ok: false, message: `${pdfRel} 이 찍어 둔 그 파일이 아니에요(build.json 의 지문과 다름)${again}` };
  if (record.sheets !== sheets) return { ok: false, message: `${pdfRel} 은 ${sheets}장인데 build.json 에는 ${record.sheets}장으로 적혀 있어요${again}` };
  if (want && sheets !== want) return { ok: false, message: `${pdfRel} 이 ${sheets}장이에요 — 머리말의 sheets 는 ${want}. 한 쪽이 다음 장으로 넘쳤는지 보세요` };
  const off = pageStartProblem(pdfPageStarts(buf), ids);
  if (off) return { ok: false, message: `${pdfRel}: ${off}` };
  const printer = pdfPrintedBy(buf);
  if (printer && printer < MIN_FOOTER_CHROME) return { ok: false, message: `${pdfRel} 은 크롬 ${printer} 로 찍은 파일이에요 — 장마다 찍는 바닥글은 크롬 ${MIN_FOOTER_CHROME}부터 그려요. 새 크롬으로 다시 찍으세요${again}` };
  return { ok: true, startsUnknown: off === null, printerUnknown: !printer, message: `${pdfRel} 은 지금 페이지로 찍은 것 (${sheets}장 · ${(buf.length / 1024).toFixed(0)} KB${off === null ? '' : ' · 쪽마다 제 장에서 시작'})` };
}
