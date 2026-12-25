#!/usr/bin/env node
/**
 * 사용 설명서 만들기: guide/_src/<언어>.md → guide/index.html (+ 전체본 PDF).
 *
 *   node tools/build-guide.mjs          웹 페이지만 다시 만든다
 *   node tools/build-guide.mjs --pdf    웹 페이지를 만든 뒤 크롬으로 PDF 도 뽑는다
 *   node tools/build-guide.mjs --check  아무것도 쓰지 않고, 산출물이 원문과 같은지만 본다(다르면 종료 코드 1)
 *
 * PDF 는 같은 HTML 을 인쇄용 스타일(@media print — 흰 바탕, 표지, 쪽마다 새 장)로 찍은 것이다. 원문이 한 벌이라
 * 웹과 PDF 가 다른 말을 할 수 없다. 크롬이 필요하다(맥 기본 경로, 다른 곳이면 CHROME=경로).
 * PDF 는 만들 때마다 바이트가 달라지므로(만든 시각이 들어간다) guide/build.json 에 '어느 페이지로 찍었는지'(pdfOf),
 * '찍힌 파일의 지문'(pdfSha), '장수'(sheets)를 적어 두고, --check 와 tools/check-guide.mjs 가 놓여 있는 파일과 견준다.
 *
 * 한 쪽 = 한 장: 머리말의 sheets 가 PDF 의 장수다. 글이 늘어 한 쪽이 다음 장으로 넘치면 장수가 달라져 여기서 멈춘다 —
 * 그 쪽의 글을 줄이거나(낱말 풀이가 늘어난 것이면) sheets 를 고친다. 장수의 합만 보면 한 쪽이 넘친 날 낱말 풀이가 한 장
 * 줄어든 경우를 놓치므로, 쪽마다 제 장에서 시작하는지도 PDF 에서 읽어 본다(guide-lib.mjs 의 pdfPageStarts).
 *
 * 크롬 옵션: --no-pdf-header-footer 는 크롬이 스스로 붙이는 머리글·바닥글(날짜·파일 주소)을 끈다 — 장마다 찍히는 한 줄은
 * 페이지의 @page 여백 상자다(guide-lib.mjs 의 pageFoot). --generate-pdf-document-outline 은 제목(h1~h3)으로 PDF 책갈피를 만든다.
 *
 * PDF 는 임시 자리에 찍어 PDF 가 맞는지 본 뒤에야 guide/ 로 옮긴다. 전에는 '크롬이 0으로 끝났고 파일이 있다'만 보아서,
 * 새로 찍지 못했는데도 옛 PDF 가 남아 있으면 성공으로 적혔다.
 *
 * 표준 라이브러리만 쓴다.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { ROOT, GUIDE_DIR, OUTPUTS, parseGuide, renderGuide, sha256, pdfSheets, pdfState, pdfPageStarts, pageStartProblem, pdfPrintedBy, MIN_FOOTER_CHROME } from './guide-lib.mjs';

const args = new Set(process.argv.slice(2));
const CHECK = args.has('--check'), PDF = args.has('--pdf');
const stampPath = path.join(GUIDE_DIR, 'build.json');
// build.json 이 없거나, 읽히지 않거나, 객체가 아니면(null · 배열) 빈 기록으로 본다.
const readStamp = () => { try { const j = JSON.parse(fs.readFileSync(stampPath, 'utf8')); return j && typeof j === 'object' && !Array.isArray(j) ? j : {}; } catch { return {}; } };

const MIN_CHROME = MIN_FOOTER_CHROME;
/** 크롬의 주 버전(--version 으로 묻는다). 읽지 못하면 0 — 그때는 찍힌 PDF 에 적힌 버전으로 한 번 더 본다. */
function chromeMajor(chrome) {
  const r = spawnSync(chrome, ['--version'], { encoding: 'utf8', timeout: 20000 });
  if (r.error || r.status !== 0) return 0;
  // 'Google Chrome 159.0.8154.113' · 'Chromium 131.0.6778.85' 의 그 숫자만 믿는다. 경고 줄에 섞인 다른 버전(1.2.3)을 크롬으로 읽으면
  // 새 크롬을 낮은 크롬으로 보고 멈춘다 — 모르겠으면 0 을 돌려주고 찍힌 PDF 에서 다시 본다.
  const out = r.stdout || '';
  const m = /(?:Chrome|Chromium)\D*?(\d+)\.\d+\.\d+/i.exec(out) || /\b(\d+)\.\d+\.\d+\.\d+\b/.exec(out);
  return m ? Number(m[1]) : 0;
}

function chromePath() {
  const tries = [process.env.CHROME,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome', '/usr/bin/chromium'].filter(Boolean);
  return tries.find(p => fs.existsSync(p)) || null;
}

let failed = false;
const stamp = readStamp();

for (const out of OUTPUTS) {
  const srcPath = path.join(ROOT, out.src);
  const src = fs.readFileSync(srcPath, 'utf8');
  const doc = parseGuide(src);
  if (doc.errors.length) {
    console.error(`✗ ${out.src}: 형식 오류 ${doc.errors.length}건`);
    for (const e of doc.errors) console.error('   ' + e);
    failed = true;
    continue;
  }
  let html;
  try { html = renderGuide(doc, { lang: out.lang }); }
  catch (e) { console.error(`✗ ${out.src}: ${e.message}`); failed = true; continue; }
  const htmlPath = path.join(ROOT, out.html);
  const pdfRel = path.posix.join(path.posix.dirname(out.html), doc.meta.pdf);
  const pdfPath = path.join(ROOT, pdfRel);
  // PDF 는 페이지와 같은 폴더에만 놓는다(머리말의 pdf 는 파서가 파일 이름만 받지만, 한 번 더 본다).
  if (path.dirname(pdfPath) !== path.dirname(htmlPath)) { console.error(`✗ ${out.src}: PDF 자리가 ${path.posix.dirname(out.html)}/ 밖이에요 (${pdfRel})`); failed = true; continue; }
  const want = Number(doc.meta.sheets || 0);
  // PDF 는 HTML 을 찍은 것이라, 지문은 원문이 아니라 만들어진 HTML 로 잡는다(틀이나 스타일만 바뀌어도 다시 찍게).
  const print = sha256(html);

  if (CHECK) {
    const cur = fs.existsSync(htmlPath) ? fs.readFileSync(htmlPath, 'utf8') : null;
    if (cur !== html) { console.error(`✗ ${out.html} 이 원문과 달라요 — node tools/build-guide.mjs`); failed = true; }
    else console.log(`✓ ${out.html} == ${out.src}`);
    const st = pdfState({ html, pdfPath, pdfRel, record: stamp[out.lang], want, ids: doc.pages.map(p => p.id) });
    if (!st.ok) { console.error('✗ ' + st.message); failed = true; } else console.log('✓ ' + st.message);
    continue;
  }

  fs.mkdirSync(path.dirname(htmlPath), { recursive: true });
  fs.writeFileSync(htmlPath, html);
  console.log(`build-guide: ${out.html} (${doc.pages.length}쪽, 화면 문구 ${doc.quotes.length}개, ${(Buffer.byteLength(html) / 1024).toFixed(1)} KB)`);

  if (PDF) {
    const chrome = chromePath();
    if (!chrome) { console.error('✗ 크롬을 찾지 못했어요 — CHROME=경로 로 알려 주세요'); failed = true; continue; }
    const major = chromeMajor(chrome);
    if (major && major < MIN_CHROME) { console.error(`✗ 크롬 ${major} 로는 찍지 않아요 — 장마다 찍는 바닥글은 크롬 ${MIN_CHROME}부터 그려요. 크롬을 올리거나 CHROME=경로 로 새 크롬을 알려 주세요`); failed = true; continue; }
    if (!major) console.log(`build-guide: (알림) 크롬 버전을 읽지 못했어요 — ${MIN_CHROME} 보다 낮으면 장마다 찍는 바닥글이 빠져요. 찍힌 PDF 의 바닥을 눈으로 보세요`);
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'runvis-guide-'));
    const tmpPdf = path.join(work, 'guide.pdf');
    const r = spawnSync(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      `--user-data-dir=${path.join(work, 'profile')}`, '--no-pdf-header-footer', '--generate-pdf-document-outline', `--print-to-pdf=${tmpPdf}`,
      pathToFileURL(htmlPath).href], { encoding: 'utf8', timeout: 120000 });
    const buf = fs.existsSync(tmpPdf) ? fs.readFileSync(tmpPdf) : null;
    const sheets = pdfSheets(buf);
    if (r.status !== 0 || !sheets) {
      console.error(`✗ PDF 를 만들지 못했어요 (크롬 종료 코드 ${r.status}${r.error ? ' · ' + r.error.message : ''})\n${(r.stderr || '').split('\n').slice(-6).join('\n')}`);
      fs.rmSync(work, { recursive: true, force: true });
      failed = true;
      continue;
    }
    if (want && sheets !== want) {
      // 넘친 PDF 는 guide/ 에 놓지 않는다. 눈으로 볼 수 있게 임시 자리에 남겨 둔다.
      console.error(`✗ PDF 가 ${sheets}장이에요 — 머리말의 sheets 는 ${want}. 한 쪽이 다음 장으로 넘쳤는지 보고, 글을 줄이거나 sheets 를 고치세요\n   찍힌 파일: ${tmpPdf}`);
      fs.rmSync(path.join(work, 'profile'), { recursive: true, force: true });
      failed = true;
      continue;
    }
    const off = pageStartProblem(pdfPageStarts(buf), doc.pages.map(p => p.id));
    if (off) {
      console.error(`✗ ${off}\n   찍힌 파일: ${tmpPdf}`);
      fs.rmSync(path.join(work, 'profile'), { recursive: true, force: true });
      failed = true;
      continue;
    }
    if (off === null) console.log('build-guide: (알림) PDF 에서 쪽이 시작하는 장을 읽지 못했어요 — 장수만 확인했어요');
    const printer = pdfPrintedBy(buf);
    if (printer && printer < MIN_CHROME) {
      console.error(`✗ 크롬 ${printer} 로 찍힌 PDF 예요 — 장마다 찍는 바닥글은 크롬 ${MIN_CHROME}부터 그려요. 크롬을 올리거나 CHROME=경로 로 새 크롬을 알려 주세요`);
      fs.rmSync(work, { recursive: true, force: true });   // 볼 것이 없는 파일이라 남기지 않는다
      failed = true;
      continue;
    }
    try {
      fs.copyFileSync(tmpPdf, pdfPath);
    } catch (e) {
      console.error(`✗ PDF 를 ${pdfRel} 에 놓지 못했어요 (${e.message})`);
      fs.rmSync(work, { recursive: true, force: true });
      failed = true;
      continue;
    }
    fs.rmSync(work, { recursive: true, force: true });
    stamp[out.lang] = { pdf: pdfRel, pdfOf: print, pdfSha: sha256(buf), sheets, app: doc.meta.app, updated: doc.meta.updated };
    fs.writeFileSync(stampPath, JSON.stringify(stamp, null, 2) + '\n');
    console.log(`build-guide: ${pdfRel} (${sheets}장 · ${(buf.length / 1024).toFixed(0)} KB)`);
  } else if ((stamp[out.lang] || {}).pdfOf !== print) {
    console.log(`build-guide: PDF 는 예전 페이지로 찍은 것이에요 — 내보내기 전에 node tools/build-guide.mjs --pdf`);
  }
}

process.exit(failed ? 1 : 0);
