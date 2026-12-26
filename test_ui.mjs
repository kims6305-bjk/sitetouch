// 편집 화면 시험. 진짜 Chrome으로 PC와 폰을 흉내 낸다.   node test_ui.mjs [ko|en] [이름]
// 묶음을 고르지 않으면 한국어(가짜 사이트, 전달 창구 있음)와 영어(동봉한 데모, 창구 없음)를 함께 돌린다.
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const HERE = dirname(fileURLToPath(import.meta.url));
const PLAYWRIGHT = resolve(process.env.SCREEN_EDITOR_PLAYWRIGHT || HERE);
if (!existsSync(join(PLAYWRIGHT, 'node_modules/playwright-core'))) {
  console.log('playwright-core가 없어요. 이 폴더에서 npm install을 하거나, node_modules가 든 폴더를 SCREEN_EDITOR_PLAYWRIGHT에 적어 주세요.');
  process.exit(2);
}
const { chromium } = createRequire(join(PLAYWRIGHT, 'node_modules', 'x.js'))('playwright-core');
const ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'se-ui-')));
const SHOTS = join(HERE, 'shots');
const GROUP = process.argv[2];
if (GROUP !== 'ko' && GROUP !== 'en') { // 두 묶음은 서로 기대지 않는다
  const run = (name) => new Promise((done) => {
    const part = spawn(process.execPath, [fileURLToPath(import.meta.url), name, ...process.argv.slice(2)], { stdio: ['ignore', 'pipe', 'inherit'] });
    let text = '';
    part.stdout.on('data', (d) => { text += d; });
    part.on('close', (code) => { console.log(`[${name}]\n${text}`); done(code); });
  });
  const codes = await Promise.all(['ko', 'en'].map(run));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const [LIST, EDIT, HOOK] = GROUP === 'ko' ? [28910, 28911, 28991] : [28915, 28916, 0];
const SITE = `http://127.0.0.1:${EDIT}`;
const HOME = `http://127.0.0.1:${LIST}/`;
const PY = 'python3';
const CHROME = {
  ...(process.env.SCREEN_EDITOR_CHROME ? { executablePath: process.env.SCREEN_EDITOR_CHROME } : { channel: 'chrome' }),
  args: (process.env.SCREEN_EDITOR_CHROME_ARGS || '--no-sandbox').split(' '),
};
mkdirSync(SHOTS, { recursive: true });

// ---------------------------------------------------------------- 가짜 사이트
const put = (name, text) => { mkdirSync(dirname(join(ROOT, name)), { recursive: true }); writeFileSync(join(ROOT, name), text); };
const card = (t, d) => `<article class="card"><h3>${t}</h3><p>${d}</p><a class="more" href="/other.html">자세히</a></article>`;
const page = (body, head = '') => `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>동네 점심</title><link rel="icon" href="data:,"><link rel="stylesheet" href="/style.css">${head}</head><body>${body}<script src="/site.js"></script></body></html>`;
put('src/index.html', page(`<nav><b>동네 점심</b><a id="menu" href="/other.html">메뉴 모음</a></nav>
<main><h1 id="title">오늘 뭐 먹지?</h1><p class="lead">걸어서 십 분 안에 있는 가게만 모았어요.</p>
<p><input id="search" placeholder="가게 이름"> <button id="find" onclick="window.pressed = (window.pressed || 0) + 1">찾아보기</button></p>
<div id="cards">${card('국밥집', '뜨끈한 국물')}${card('파스타 가게', '점심 세트')}${card('샐러드 바', '가벼운 한 끼')}</div>
<section id="far"><h2>멀리 있는 가게</h2><p id="deep">버스로 두 정거장</p></section>
<div id="scroller"><p>옆으로 미는 목록 하나 둘 셋 넷 다섯 여섯 일곱 여덟 아홉 열</p></div>
<footer><p id="end">문의는 전화로</p></footer></main>`));
put('src/other.html', page('<main><h1>메뉴 모음</h1></main>'));
put('src/dark.html', page('<main><h1>밤 화면</h1><p class="lead">어두운 사이트</p><button>누르기</button></main>', '<link rel="stylesheet" href="/dark.css">'));
put('src/csp.html', page('<main><h1 id="title">잠긴 화면</h1><p>규칙이 엄격한 곳</p></main>',
  '<meta http-equiv="Content-Security-Policy" content="default-src \'self\'; img-src data:">'));
put('src/dark.css', 'body { background: #10141b; color: #e8ecf2 } .lead { color: #aab }');
put('src/style.css', `* { letter-spacing: 0 } html { scroll-behavior: smooth }
body { margin: 0; font: 16px/1.6 -apple-system, "Apple SD Gothic Neo", sans-serif; color: #222; background: #fffaf3 }
nav { display: flex; gap: 40px; padding: 16px 24px; background: #ffe2bd } main { padding: 24px; max-width: 760px }
button { font-size: 40px; text-transform: uppercase; background: orange; transition: all .4s } #find { font-size: 16px; padding: 8px 14px }
aside { display: none !important } input { font-size: 16px; padding: 8px }
#cards { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px } .card { background: #fff; border-radius: 12px; padding: 16px }
.card h3 { margin: 0; font-size: 18px } #far { margin-top: 700px } #scroller { overflow-x: auto; white-space: nowrap; width: 200px }
`);
put('src/site.js', `// 프레임워크처럼 카드를 통째로 다시 그린다
window.redraw = () => { const c = document.getElementById('cards'); c.innerHTML = c.innerHTML.replace(/고친 국밥/g, '국밥집');
  const t = document.getElementById('title'); const n = document.createElement('h1'); n.id = 'title'; n.textContent = '오늘 뭐 먹지?'; t.replaceWith(n) };
document.addEventListener('keydown', (e) => { window.keys = (window.keys || '') + e.code });`);
// 눌러야 나오는 화면들. 팝업은 바깥을 누르거나 초점을 잃으면 닫힌다.
const green = (id, text) => `<p id="${id}" style="background:rgb(0, 200, 83)">${text}</p>`;
put('src/views.html', page(`<main><h1 id="base">화면 모음</h1><button id="b-pop">팝업 보기</button> <button id="b-late">늦은 팝업</button> <button id="b-modal">기본 모달</button>
<button id="b-over" popovertarget="over">가벼운 창</button> <button id="b-order">주문하기</button> <button id="b-write">조회 기록</button> <button id="b-fake">대신 누름</button>
<div role="tablist"><button role="tab" id="t1">첫째 탭</button><button role="tab" id="t2">둘째 탭</button></div><section id="p1">첫째 내용</section><section id="p2" hidden>${green('in-tab', '탭 속 글')}</section>
<details><summary>더 알아보기</summary>${green('in-fold', '접힌 글')}</details>
<form id="f" onsubmit="return false"><input id="who"><input id="pw" type="password"><button id="b-form">다음</button></form>
<button id="b-del">Delete it</button> <button id="b-icon" class="btn-logout"><i>&nbsp;</i></button> <a id="a-out" href="/other.html" onclick="event.preventDefault()">다른 쪽</a> <a id="a-in" href="#p1">안쪽 자리</a>
<div id="late" class="pop" hidden>${green('in-late', '늦게 온 글')}</div><div id="order" class="pop" hidden>${green('in-order', '위험한 단추 뒤 글')}</div>
<template id="tpl"><div id="pop" class="pop" tabindex="-1">${green('in-pop', '팝업 속 글')}<button id="b-x">팝업 닫기</button></div></template>
<dialog id="modal">${green('in-modal', '모달 속 글')}<button id="b-close">모달 닫기</button></dialog><div id="over" popover>${green('in-over', '가벼운 창 글')}</div></main>`,
'<style>.pop { position: fixed; top: 90px; left: 40px; width: 300px; padding: 20px; background: #fff; border: 1px solid } main button { font-size: 14px }</style><script src="/views.js" defer></script>'));
put('src/views.js', `const $ = (id) => document.getElementById(id);
const post = () => fetch('/write', { method: 'POST', body: 'x' });
$('b-pop').onclick = () => { // 눌러야 DOM에 생긴다
  document.body.append($('tpl').content.cloneNode(true));
  let pop = $('pop'); const away = (e) => { if (!pop?.contains(e.target)) shut(); };
  const shut = () => { const old = pop; pop = null; old?.remove(); for (const n of ['pointerdown', 'mousedown', 'click', 'touchstart', 'focusin']) window.removeEventListener(n, away, true); };
  setTimeout(() => { for (const n of ['pointerdown', 'mousedown', 'click', 'touchstart', 'focusin']) window.addEventListener(n, away, true); });
  pop.focus(); pop.addEventListener('focusout', (e) => { if (!pop?.contains(e.relatedTarget)) shut(); }); $('b-x').onclick = shut;
};
$('b-late').onclick = () => setTimeout(() => { $('late').hidden = false; }, 1500);
$('b-order').onclick = () => { $('order').hidden = false; };
$('b-modal').onclick = () => $('modal').showModal(); $('b-close').onclick = () => $('modal').close();
$('b-write').onclick = () => { post(); $('late').hidden = false; };
$('b-fake').onclick = () => $('t2').click();
for (const n of [1, 2]) $('t' + n).onclick = () => { $('p1').hidden = n !== 1; $('p2').hidden = n !== 2; };
`);
put('app.py', `import http.server, sys
class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a): super().__init__(*a, directory='src')
    def log_message(self, *a): pass
    def do_POST(self):
        with open(sys.argv[2], 'a') as f: f.write(self.path + '\\n')
        self.rfile.read(int(self.headers.get('Content-Length') or 0))
        self.send_response(204)
        self.end_headers()
    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        if self.path.startswith('/csp'): self.send_header('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; img-src data:")
        super().end_headers()
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[1])), H).serve_forever()
`);
put('hidden/keep', '');
put('sites.json', JSON.stringify([{
  id: 'demo', name: '동네 점심', live_url: 'https://example.invalid', source: ROOT, exclude: ['data', 'hidden'], sources: ['src/*.html', 'src/*.css'],
  run: [PY, 'app.py', '{port}', join(ROOT, 'hidden/writes.log')], edit_port: EDIT, start_path: '/index.html', deploy: [PY, '-c', 'print("올림")'], hint: '연습용',
}]));
if (GROUP === 'en') cpSync(join(HERE, 'demo'), join(ROOT, 'shop'), { recursive: true });
const env = {
  ...process.env, SCREEN_EDITOR_PORT: String(LIST), SCREEN_EDITOR_DATA: join(ROOT, 'data'), SCREEN_EDITOR_SITES: join(ROOT, 'sites.json'), SCREEN_EDITOR_PLAYWRIGHT: PLAYWRIGHT,
  SCREEN_EDITOR_CHROME_ARGS: CHROME.args.join(' '), SCREEN_EDITOR_LANG: GROUP, PYTHONDONTWRITEBYTECODE: '1',
};
for (const name of ['HOST', 'WEBHOOK', 'WEBHOOK_TOKEN_FILE']) delete env[`SCREEN_EDITOR_${name}`];
if (HOOK) env.SCREEN_EDITOR_WEBHOOK = `http://127.0.0.1:${HOOK}/say`;
else { // 영어 묶음은 처음 쓰는 사람처럼 add로 연결한다
  rmSync(join(ROOT, 'sites.json'));
  execFileSync(PY, [join(HERE, 'server.py'), 'add', join(ROOT, 'shop'), '--name', 'Juniper Street Bakery'], { env });
}

// ---------------------------------------------------------------- 도우미
let ran = 0; let passed = 0;
async function test(name, work) {
  if (process.argv[3] && !new RegExp(process.argv[3]).test(name)) return;
  ran += 1;
  try { await work(); passed += 1; console.log(`통과  ${name}`); } catch (e) {
    console.log(`실패  ${name}\n${String(e.stack).split('\n').slice(0, 14).join('\n')}`);
  }
}
const WAIT = 150000; // 도구가 사이트를 기다리는 시간(READY_SECONDS)보다 길게. 느린 CI 컴퓨터에서 먼저 포기하지 않는다
async function until(check, what, ms = WAIT) {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => { setTimeout(r, 100); })) { // 새로고침되는 순간의 오류는 다시 본다
    const v = await Promise.resolve().then(check).catch((e) => { if (!/context was destroyed|navigation/.test(e.message)) throw e; });
    if (v) return v;
  }
  throw Error(`시간 초과: ${what}`);
}
// 리눅스 Chromium은 Input.synthesizeScrollGesture를 무시해서 손가락 이벤트를 직접 보낸다.
async function swipe(cdp, x, y, dx, dy) {
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y }]);
  for (let i = 1; i <= 10; i++) { await send('touchMove', [{ x: x + dx * i / 10, y: y + dy * i / 10 }]); await new Promise((r) => { setTimeout(r, 16); }); }
  await send('touchEnd', []);
}
const errors = [];
async function open(context, path = '/index.html', on = true) {
  const p = await context.newPage();
  p.on('console', (m) => { if (['error', 'warning'].includes(m.type()) && !m.location().url.includes('/__edit/save')) errors.push(`${path}: ${m.text()}`); });
  p.on('pageerror', (e) => errors.push(`${path}: ${e}`));
  p.on('dialog', (d) => d.accept());
  await p.goto(SITE + path);
  await p.locator('.opener').waitFor({ state: 'attached' });
  if (on && await p.locator('.opener').isVisible()) await p.locator('.opener').click();
  return p;
}
const css = (p, sel, prop) => p.locator(sel).first().evaluate((e, n) => getComputedStyle(e).getPropertyValue(n), prop);
const ui = (p, label) => p.locator(`.panel [aria-label="${label}"]`);
const press = (p, text) => p.locator('.panel button', { hasText: text }).first().click();
const field = async (p, label, value) => { await ui(p, label).fill(value); await ui(p, label).press('Enter'); };
const who = (p) => p.locator('.target .who').innerText();
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.__screenEdit));
/** 전후 보기 글자가 무엇이든 머리줄의 모든 버튼이 패널 안에 있고 서로 겹치지 않는다. */
async function headerFits(p) {
  const up = ui(p, '글자 크기 늘리기');
  await up.click();
  for (const text of ['수정 전 보기', '수정 후 보기']) {
    const bad = await p.locator('.panel').evaluate((panel, label) => {
      const boxes = [...panel.querySelectorAll('header button')].filter((b) => b.offsetParent).map((b) => [b, b.getBoundingClientRect()]);
      const side = panel.getBoundingClientRect();
      const out = boxes.filter(([b, r], i) => r.left < side.left || r.right > side.right || b.scrollWidth > b.clientWidth + 1 || r.height > 46 || (i && r.left < boxes[i - 1][1].right - 0.5));
      return [boxes.some(([b]) => b.textContent === label) ? '' : `${label} 없음`, ...out.map(([b]) => b.outerHTML.slice(0, 80))].filter(Boolean);
    }, text);
    assert.deepEqual(bad, [], `머리줄 (${text})`);
    await press(p, text);
  }
  await ui(p, '되돌리기').click();
}
const requests = () => { try { return readdirSync(join(ROOT, 'data/requests')).sort(); } catch { return []; } };
const readRequest = (id, name) => JSON.parse(readFileSync(join(ROOT, 'data/requests', id, name), 'utf8'));
const finish = (id) => {
  const did = GROUP === 'ko' ? '화면 고침' : 'Shorter headline, green button';
  try { return execFileSync(PY, [join(HERE, 'server.py'), 'finish', id, '-m', did], { env }).toString(); } catch (e) { return e.stdout.toString(); }
};
async function key(p, code, k, modifiers = 0) { // 한글 자판: 글자는 한글, 자리는 그대로
  const cdp = await p.context().newCDPSession(p);
  for (const type of ['rawKeyDown', 'keyUp']) await cdp.send('Input.dispatchKeyEvent', { type, code, key: k, modifiers, windowsVirtualKeyCode: 229 - 160 });
  await cdp.detach();
}
const still = (p) => p.evaluate(() => new Promise((done) => { // 스크롤이 여러 장면 연속 그대로면 멈춘 것
  let last = -1; let same = 0;
  const look = () => { same = scrollY === last ? same + 1 : 0; last = scrollY; if (same > 12) done(); else requestAnimationFrame(look); };
  look();
}));
const settled = (p) => p.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }));

async function korean() {
  const pc = await browser.newContext({ viewport: { width: 1280, height: 850 }, locale: 'ko-KR' });
  pc.setDefaultTimeout(WAIT);
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'ko-KR' });
  phone.setDefaultTimeout(WAIT);

  await test('목록에서 화면 수정을 누르면 새 탭에 열린다', async () => {
    const p = await pc.newPage();
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`목록: ${m.text()}`); });
    await p.goto(HOME);
    const [tab] = await Promise.all([p.waitForEvent('popup'), p.getByRole('button', { name: '화면 수정' }).click()]);
    await tab.waitForURL(`${SITE}/index.html`);
    assert.equal(await tab.locator('#title').innerText(), '오늘 뭐 먹지?');
    await tab.close(); await p.close();
  });

  await test('끄면 평소처럼, 켜면 링크와 버튼이 멈추고 선택된다', async () => {
    const p = await open(pc, '/index.html', false);
    assert.equal(await p.locator('script[src*="__edit"]').count(), 0, '스크립트 흔적을 남기지 않음');
    await p.click('#find');
    assert.equal(await p.evaluate(() => window.pressed), 1);
    await p.locator('.opener').click();
    await p.click('#find');
    assert.equal(await p.evaluate(() => window.pressed), 1, '켜면 버튼이 안 눌린다');
    assert.match(await who(p), /버튼[^]*찾아보기/);
    await p.click('#menu');
    assert.equal(new URL(p.url()).pathname, '/index.html', '링크도 안 간다');
    await p.locator('.card h3').first().click();
    await press(p, '바깥쪽 선택');
    assert.match(await who(p), /상자[^]*국밥집/);
    await p.locator('.switch').click();
    await p.click('#menu');
    await p.waitForURL('**/other.html');
    await p.close();
  });

  await test('값 편집: 숫자 버튼, 직접 입력, 색, 여백, 테두리, 간격', async () => {
    const p = await open(pc);
    await p.click('#find');
    await ui(p, '글자 크기 늘리기').click();
    await ui(p, '글자 크기 늘리기').click();
    assert.equal(await css(p, '#find', 'font-size'), '18px');
    await field(p, '글자 크기 (px)', '21');
    assert.equal(await css(p, '#find', 'font-size'), '21px');
    await field(p, '배경색 직접 입력', '#112233');
    assert.equal(await css(p, '#find', 'background-color'), 'rgb(17, 34, 51)');
    await ui(p, '글자색 고르기').evaluate((e) => { e.value = '#ff0000'; e.dispatchEvent(new Event('input', { bubbles: true })); });
    assert.equal(await css(p, '#find', 'color'), 'rgb(255, 0, 0)');
    await field(p, '안쪽 상하 (px)', '20');
    assert.deepEqual([await css(p, '#find', 'padding-top'), await css(p, '#find', 'padding-bottom'), await css(p, '#find', 'padding-left')], ['20px', '20px', '14px']);
    await press(p, '네 방향');
    await field(p, '안쪽 왼쪽 (px)', '30');
    assert.equal(await css(p, '#find', 'padding-left'), '30px');
    await field(p, '투명도 (%)', '50');
    assert.equal(await css(p, '#find', 'opacity'), '0.5');
    await field(p, '글자 굵기', '700');
    await field(p, '모서리 (px)', '9');
    assert.equal(await css(p, '#find', 'border-radius'), '9px');
    const list = await saved(p);
    assert.deepEqual(list.changes[0].styles['font-size'], { before: '16px', after: '21px', set: '21px' }, '서서히 바뀌는 효과가 있어도 전 값이 정확');
    await p.click('.lead');
    await field(p, '테두리 굵기 (px)', '3');
    assert.deepEqual([await css(p, '.lead', 'border-top-width'), await css(p, '.lead', 'border-top-style')], ['3px', 'solid']);
    await p.locator('.card').first().click({ position: { x: 4, y: 4 } });
    await press(p, '바깥쪽 선택');
    await field(p, '항목 사이 간격 (px)', '30');
    assert.equal(await css(p, '#cards', 'gap'), '30px');
    await field(p, '글자색 직접 입력', 'red;} body{display:none');
    assert.equal(await css(p, 'body', 'display'), 'block');
    assert.ok(await p.locator('.toast').isVisible(), '이상한 값은 거절');
    assert.equal(await ui(p, '글자색 직접 입력').inputValue(), '#222222', '칸도 원래 값으로');
    await p.close();
  });

  await test('문구와 메모, 조합 중 Enter', async () => {
    await pc.newPage().then(async (p) => { await p.goto(`${SITE}/other.html`); await p.evaluate(() => localStorage.clear()); await p.close(); });
    const p = await open(pc);
    await p.locator('.card').first().click({ position: { x: 4, y: 4 } });
    assert.equal(await p.locator('.panel', { hasText: '안쪽 글자를 눌러 주세요' }).count(), 1);
    await p.click('#title');
    const text = ui(p, '문구');
    await text.fill('');
    await text.focus();
    const cdp = await pc.newCDPSession(p);
    await cdp.send('Input.imeSetComposition', { text: '점심', selectionStart: 2, selectionEnd: 2 });
    const enter = (loc) => loc.evaluate((e) => e.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true, composed: true, cancelable: true,
    })));
    assert.equal(await enter(text), true, '조합 중 Enter를 가로채지 않음');
    assert.equal(await text.evaluate((e) => e.getRootNode().activeElement === e), true, '아직 쓰는 중');
    await cdp.send('Input.insertText', { text: '점심 뭐 먹지?' });
    assert.equal(await p.locator('#title').innerText(), '점심 뭐 먹지?');
    await text.press('Enter');
    assert.equal(await text.evaluate((e) => e.getRootNode().activeElement === e), false, '조합이 끝난 Enter는 마침');
    const note = ui(p, '메모').last();
    await note.fill('더 크게');
    await enter(note);
    assert.equal((await saved(p)).changes[0].notes.length, 0, '조합 중 Enter로 메모가 붙지 않음');
    await note.press('Enter');
    await note.fill('가운데로');
    await press(p, '메모 붙이기');
    assert.deepEqual((await saved(p)).changes[0].notes.map((n) => n.text), ['더 크게', '가운데로']);
    await p.locator('.note', { hasText: '더 크게' }).getByRole('button', { name: '고치기' }).click();
    await note.fill('조금만 크게');
    await press(p, '메모 고치기');
    await p.locator('.note', { hasText: '가운데로' }).getByRole('button', { name: '지우기' }).click();
    assert.deepEqual((await saved(p)).changes[0].notes.map((n) => n.text), ['조금만 크게']);
    await p.close();
  });

  await test('새로고침해도, 요소를 다시 그려도 남고 다른 경로에선 안 보인다', async () => {
    const p = await open(pc);
    await p.click('#title');
    await field(p, '글자 크기 (px)', '50');
    await p.reload();
    await until(() => p.locator('#title').innerText().then((t) => t === '점심 뭐 먹지?'), '문구 다시 입히기');
    assert.equal(await css(p, '#title', 'font-size'), '50px');
    await p.click('#title');
    await p.evaluate(() => window.redraw());
    await until(() => p.locator('#title').innerText().then((t) => t === '점심 뭐 먹지?'), '다시 그린 뒤');
    assert.equal(await css(p, '#title', 'font-size'), '50px');
    await ui(p, '글자 크기 늘리기').click();
    assert.equal(await css(p, '#title', 'font-size'), '51px', '새 요소를 이어서 고침');
    await p.evaluate(() => history.pushState(null, '', '/index.html?page=2'));
    await until(() => css(p, '#title', 'font-size').then((v) => v === '32px'), '다른 경로');
    assert.equal(await p.locator('#title').innerText(), '오늘 뭐 먹지?');
    assert.equal(await p.locator('.panel footer button').nth(1).innerText(), '변경 0개');
    await p.evaluate(() => history.back());
    await until(() => css(p, '#title', 'font-size').then((v) => v === '51px'), '돌아오면 다시');
    await p.close();
  });

  await test('되돌리기, 다시 하기, 원래대로, 전후 비교, 변경 목록', async () => {
    const p = await open(pc);
    await p.click('.lead');
    await field(p, '글자 크기 (px)', '20');
    await field(p, '자간 (px)', '2');
    await ui(p, '되돌리기').click();
    assert.equal(await css(p, '.lead', 'letter-spacing'), await css(p, 'nav', 'letter-spacing'));
    await p.keyboard.press('ControlOrMeta+Shift+KeyZ');
    assert.equal(await css(p, '.lead', 'letter-spacing'), '2px');
    await press(p, '수정 전 보기');
    assert.deepEqual([await css(p, '.lead', 'font-size'), await p.locator('#title').innerText()], ['16px', '오늘 뭐 먹지?']);
    await press(p, '수정 후 보기');
    assert.equal(await css(p, '.lead', 'font-size'), '20px');
    await p.locator('.panel footer button').nth(1).click();
    assert.match(await p.locator('.panel .body').innerText(), /글자 크기 16px → 20px/);
    await ui(p, '자간 기본 → 2px 지우기').click();
    assert.notEqual(await css(p, '.lead', 'letter-spacing'), '2px');
    await p.locator('.panel footer button').nth(1).click();
    await press(p, '원래대로');
    assert.equal(await css(p, '.lead', 'font-size'), '16px');
    assert.equal(await css(p, '#title', 'font-size'), '51px', '다른 요소는 그대로');
    await p.close();
  });

  await test('같은 모양 모두', async () => {
    const p = await open(pc);
    await p.locator('.card h3').nth(1).click();
    assert.equal(await p.getByRole('button', { name: '같은 모양 3개 모두' }).count(), 1);
    await field(p, '글자 크기 (px)', '25');
    const sizes = () => p.locator('.card h3').evaluateAll((l) => l.map((e) => getComputedStyle(e).fontSize));
    assert.deepEqual(await sizes(), ['18px', '25px', '18px']);
    await press(p, '같은 모양 3개 모두');
    assert.deepEqual(await sizes(), ['25px', '25px', '25px']);
    await p.locator('.card h3').nth(2).click();
    await press(p, '이것만');
    assert.deepEqual(await sizes(), ['18px', '18px', '25px']);
    await press(p, '원래대로');
    await p.close();
  });

  await test('PC에서 끌어 옮기기와 크기 손잡이', async () => {
    const p = await open(pc);
    await p.click('.lead');
    const box = async () => p.locator('.lead').boundingBox();
    const from = await box();
    await p.mouse.move(from.x + 50, from.y + 10);
    await p.mouse.down();
    await p.mouse.move(from.x + 70, from.y + 20, { steps: 4 });
    await p.mouse.move(from.x + 90, from.y + 25, { steps: 4 });
    await p.mouse.up();
    let to = await box();
    assert.deepEqual([to.x - from.x, to.y - from.y], [40, 15]);
    const { moved } = (await saved(p)).changes.find((c) => c.tag === 'p');
    assert.deepEqual([moved.x, moved.y], [40, 15]);
    await p.mouse.move(to.x + to.width, to.y + to.height);
    await p.mouse.down();
    await p.mouse.move(to.x + to.width - 100, to.y + to.height + 30, { steps: 5 });
    await p.mouse.up();
    const small = await box();
    assert.deepEqual([Math.round(small.width - to.width), Math.round(small.height - to.height)], [-100, 30]);
    await ui(p, '되돌리기').click();
    to = await box();
    assert.equal(to.width, from.width, '한 번 끈 것은 한 번에 되돌림');
    await ui(p, '되돌리기').click();
    assert.equal((await box()).x, from.x);
    assert.equal(await p.locator('.lead').getAttribute('style'), null, '요소의 style은 건드리지 않음');
    await p.close();
  });

  await test('한글 자판 단축키, 입력 중에는 쉬기', async () => {
    const p = await open(pc, '/index.html', false);
    if (await p.locator('.panel').isVisible()) await p.locator('.switch').click();
    await key(p, 'KeyE', 'ㄷ', 1);
    assert.ok(await p.locator('.panel').isVisible(), 'Alt+ㄷ으로 켜기');
    await p.click('#deep');
    await key(p, 'KeyC', 'ㅊ');
    const note = p.locator('[data-note]');
    assert.equal(await note.evaluate((e) => e.getRootNode().activeElement === e), true, 'ㅊ으로 메모');
    await key(p, 'KeyE', 'ㄷ', 1);
    assert.ok(await p.locator('.panel').isVisible(), '글 쓰는 중에는 단축키가 안 먹음');
    assert.equal(await note.inputValue(), '', '단축키 글자가 메모에 들어가지 않음');
    await p.keyboard.press('Escape');
    await ui(p, '글자 크기 늘리기').click();
    assert.equal(await css(p, '#deep', 'font-size'), '17px');
    await key(p, 'KeyZ', 'ㅋ', 4);
    assert.equal(await css(p, '#deep', 'font-size'), '16px', 'Cmd+ㅋ');
    await key(p, 'KeyZ', 'ㅋ', 12);
    assert.equal(await css(p, '#deep', 'font-size'), '17px', 'Cmd+Shift+ㅋ');
    await key(p, 'KeyZ', 'ㅋ', 2);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('.target').count(), 0, 'Esc로 선택 해제');
    await key(p, 'KeyE', 'ㄷ', 1);
    assert.ok(await p.locator('.opener').isVisible());
    await p.focus('#search');
    await key(p, 'KeyE', 'ㄷ', 1);
    assert.ok(await p.locator('.opener').isVisible(), '사이트 입력칸에서도 쉰다');
    await p.locator('.opener').click();
    await p.close();
  });

  await test('페이지와 스타일이 섞이지 않는다', async () => {
    const p = await open(pc);
    assert.equal(await p.locator('.panel').isVisible(), true, '사이트의 aside 숨김 규칙이 안 먹음');
    const cut = await p.locator('.panel').evaluate((r) => [...r.querySelectorAll('header, header button, footer')].filter((e) => e.offsetParent && (e.scrollWidth > e.clientWidth + 1
      || e.getBoundingClientRect().right > r.getBoundingClientRect().right - 4 && e.localName === 'button')).map((e) => e.outerHTML.slice(0, 60)));
    assert.deepEqual(cut, [], '머리줄이 잘리지 않음');
    await p.click('#title');
    await headerFits(p);
    const b = await p.locator('.panel footer .main').evaluate((e) => { const s = getComputedStyle(e); return [s.fontSize, s.textTransform, s.backgroundColor]; });
    assert.deepEqual(b, ['14px', 'none', 'rgb(36, 87, 214)']);
    await p.locator('.switch').click();
    const look = () => p.evaluate(() => [...document.body.querySelectorAll('*')].map((e) => {
      const s = getComputedStyle(e);
      return [s.fontSize, s.color, s.display, e.offsetWidth, e.offsetTop].join();
    }).join('|'));
    const off = await look(); // 아래에서 패널을 켠 뒤와 비교
    await p.locator('.opener').click();
    assert.equal(await look(), off);
    const frame = await p.evaluate(async () => {
      const f = document.createElement('iframe'); f.src = '/other.html'; document.body.append(f);
      await new Promise((r) => { f.onload = r; }); await new Promise((r) => { setTimeout(r, 400); });
      return f.contentDocument.querySelectorAll('screen-edit-panel').length;
    });
    assert.equal(frame, 0, '최상위 창에서만');
    await p.close();
  });

  await test('CSP가 엄격한 페이지와 어두운 페이지', async () => {
    const p = await open(pc, '/csp.html');
    await p.click('#title');
    await field(p, '글자 크기 (px)', '44');
    assert.equal(await css(p, '#title', 'font-size'), '44px');
    assert.equal(await css(p, '#title', 'color'), 'rgb(34, 34, 34)', '사이트 자신의 스타일은 그대로');
    assert.equal(await p.locator('.panel').evaluate((e) => getComputedStyle(e).backgroundColor), 'rgb(255, 255, 255)');
    assert.equal(await p.evaluate(() => fetch('/index.html').then(() => 'ok', () => 'blocked')), 'blocked', '사이트 CSP는 살아 있다');
    errors.splice(0, errors.length, ...errors.filter((e) => !/index\.html/.test(e))); // 바로 위에서 일부러 낸 것
    await press(p, '원래대로');
    await p.close();
    const d = await open(pc, '/dark.html');
    await d.click('h1');
    await d.close();
  });

  // ---------------- 눌러야 나오는 화면
  const fresh = async () => { // 저장된 것 없이 화면 모음을 연다
    const clean = await pc.newPage();
    await clean.goto(`${SITE}/style.css`);
    await clean.evaluate(() => localStorage.clear());
    await clean.close();
    return open(pc, '/views.html', false);
  };
  const on = (p) => p.locator('.opener').click();
  const off = (p) => p.locator('.switch').click();
  const rewrite = async (p, sel, text) => { await p.click(sel); await ui(p, '문구').fill(text); };
  const way = async (p, sel) => (await saved(p)).changes.find((c) => c.selector === sel).steps.map((s) => s.text || s.cls);
  const store = async (p) => { // 저장하고 끝날 때까지. 새 요청의 번호
    const old = requests();
    await p.locator('.panel footer .main').click();
    const id = await until(() => requests().find((r) => !old.includes(r)), '요청');
    const s = await until(() => { const v = readRequest(id, 'status.json'); return !['queued', 'processing'].includes(v.status) && v; }, '처리', 150000);
    return { id, s, result: s.status === 'done' && readRequest(id, 'result.json') };
  };
  const writes = () => { try { return readFileSync(join(ROOT, 'hidden/writes.log'), 'utf8').split('\n').filter(Boolean).length; } catch { return 0; } };
  const greenIn = async (id, name) => { // 사진에 대상의 바탕색이 얼마나 있는지
    const p = await pc.newPage();
    const count = await p.evaluate(async (src) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0;
      for (let i = 0; i < d.length; i += 4) n += Math.abs(d[i]) < 6 && Math.abs(d[i + 1] - 200) < 6 && Math.abs(d[i + 2] - 83) < 6;
      return n;
    }, `data:image/png;base64,${readFileSync(join(ROOT, 'data/requests', id, name)).toString('base64')}`);
    await p.close();
    return count;
  };

  await test('여는 순서: 팝업·탭·접기·모달·늦은 팝업을 한 번에 저장해도 각각 확인된다', async () => {
    const p = await fresh();
    await p.click('#b-pop');
    await on(p);
    assert.equal(await p.locator('#in-pop').count(), 1, '편집을 켜도 바깥을 누르면 닫히는 팝업이 남는다');
    await rewrite(p, '#in-pop', '팝업 속 새 글');
    await ui(p, '글자 크기 늘리기').click();
    await ui(p, '되돌리기').click();
    assert.equal(await p.locator('#in-pop').innerText(), '팝업 속 새 글', '패널을 만지는 동안에도 남는다');
    await off(p);
    await p.click('#b-x');
    await p.click('#t2');
    await key(p, 'KeyE', 'ㄷ', 1);
    await rewrite(p, '#in-tab', '탭 속 새 글');
    await off(p);
    await p.click('summary');
    await on(p);
    await rewrite(p, '#in-fold', '접힌 새 글');
    await off(p);
    await p.click('#b-late');
    await p.locator('#in-late').waitFor();
    await on(p);
    await rewrite(p, '#in-late', '늦게 온 새 글');
    await off(p);
    await p.evaluate(() => { document.getElementById('late').hidden = true; });
    await p.click('#b-modal');
    await on(p);
    await rewrite(p, '#in-modal', '모달 속 새 글');
    assert.deepEqual([await way(p, '#in-pop'), await way(p, '#in-tab'), await way(p, '#in-fold'), await way(p, '#in-late'), await way(p, '#in-modal')],
      [['팝업 보기'], ['둘째 탭'], ['둘째 탭', '더 알아보기'], ['둘째 탭', '더 알아보기', '늦은 팝업'], ['둘째 탭', '더 알아보기', '기본 모달']], '닫은 화면은 순서에서 빠진다');
    const { id, s, result } = await store(p);
    assert.deepEqual([s.kind, s.status, result.verdict, result.checked], ['direct', 'done', 'pass', 5], JSON.stringify([s, result]));
    for (const name of ['before.png', 'after.png']) assert.ok(await greenIn(id, name) > 2000, `${name}에 첫 항목이 보임`);
    writeFileSync(join(SHOTS, 'opened-after.png'), readFileSync(join(ROOT, 'data/requests', id, 'after.png')));
    assert.match(readFileSync(join(ROOT, 'data/requests', id, 'request.md'), 'utf8'), /둘째 탭" ` → ` "더 알아보기" ` → ` "늦은 팝업"/);
    await p.close();
  });

  await test('여는 순서: 새로고침 뒤 저장, 고친 단추를 거쳐도 찾는다', async () => {
    const p = await fresh();
    await on(p);
    await rewrite(p, '#b-modal', '기본 창 열기');
    await off(p);
    await p.click('#b-modal');
    await on(p);
    await rewrite(p, '#in-modal', '모달 속 고친 글');
    await p.reload();
    await p.locator('.panel').waitFor();
    await rewrite(p, '#base', '화면 전부');
    assert.deepEqual([await way(p, '#in-modal'), await way(p, '#base')], [['기본 창 열기'], []], '새로 연 뒤에 고친 것은 처음부터 센다');
    await off(p);
    await p.click('#t2');
    await p.evaluate(() => history.pushState(null, '', '/views.html?n=2'));
    await on(p);
    await p.click('#in-tab');
    await field(p, '글자 크기 (px)', '20');
    assert.deepEqual(await way(p, '#in-tab'), [], '다른 경로로 가면 처음부터 센다');
    await p.evaluate(() => history.back());
    await until(() => p.locator('.panel footer .main').innerText().then((t) => t === '저장 (3)'), '돌아옴');
    const { s, result } = await store(p);
    assert.deepEqual([s.status, result.verdict, result.checked], ['done', 'pass', 3], JSON.stringify([s, result]));
    await p.close();
  });

  await test('모달 안에서 고치고, 닫고 다시 여는 것은 그대로', async () => {
    const p = await fresh();
    const home = () => p.locator('screen-edit-panel').evaluate((e) => [e.parentNode.localName, e.hasAttribute('popover')]);
    await p.click('#b-modal');
    await on(p);
    assert.equal(await p.locator('#modal').evaluate((e) => e.matches(':modal')), true);
    await p.click('#in-modal');
    await field(p, '글자 크기 (px)', '30');
    assert.equal(await css(p, '#in-modal', 'font-size'), '30px');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#modal').evaluate((e) => e.open), true, '편집 중 Esc는 선택만 푼다');
    await off(p);
    for (const shut of [() => p.click('#b-close'), () => p.keyboard.press('Escape')]) {
      await shut();
      await until(async () => (await home()).join() === 'html,false', '닫히면 제자리');
      assert.equal(await p.locator('#modal').evaluate((e) => e.open), false);
      assert.ok(await p.locator('.opener').isVisible());
      await p.click('#b-modal');
      await until(async () => (await home()).join() === 'dialog,true', '다시 열어도 위에');
    }
    await p.click('#b-close');
    await p.click('#b-over'); // 바깥을 누르면 브라우저가 스스로 닫는 창
    await until(async () => (await home())[1], '가벼운 창 안으로');
    await on(p);
    await p.click('#in-over');
    assert.match(await who(p), /가벼운 창 글/);
    await p.close();
  });

  await test('안전: 기억하지 않는 클릭과 입력한 값', async () => {
    const p = await fresh();
    const sent = [];
    p.on('request', (r) => { if (r.url().endsWith('/__edit/save')) sent.push(r.postData()); });
    await p.fill('#who', 'kim-아무개-7');
    await p.fill('#pw', 'hunter2-비밀');
    for (const word of ['보내기', '저장', '삭제', '결제', '주문', '계좌 이체', '로그인', '로그아웃', '동의함', 'Send', 'Save', 'Delete', 'Pay now', 'Order', 'Transfer', 'Log in', 'Sign out', 'I agree']) {
      await p.evaluate((w) => { const b = document.getElementById('b-late'); b.textContent = w; b.onclick = () => { b.dataset.n = `${(+b.dataset.n || 0) + 1}번`; }; }, word);
      await p.click('#b-late');
      assert.match(await p.locator('#b-late').getAttribute('data-n'), /번/, '사이트에서는 그대로 눌린다');
    }
    await p.evaluate(() => { document.getElementById('b-late').textContent = `${document.getElementById('who').value} 님 보기`; });
    await p.click('#b-late'); // 입력한 글이 섞인 단추
    for (const sel of ['#who', '#pw', '#b-form', '#b-del', '#b-icon', '#a-out', '#b-order']) await p.click(sel, { position: { x: 5, y: 5 } });
    await p.evaluate(() => document.getElementById('t2').click());
    await p.evaluate(() => document.getElementById('t1').click());
    await on(p);
    await rewrite(p, '#in-order', '위험한 단추 뒤 새 글');
    assert.deepEqual(await way(p, '#in-order'), [], '위험한 단추·제출·링크·입력칸·가짜 클릭');
    await off(p);
    await p.evaluate(() => { document.getElementById('order').hidden = true; });
    await p.click('#a-in'); // 대조군
    await p.click('#b-fake');
    await on(p);
    await p.click('#in-tab');
    await field(p, '글자 크기 (px)', '21');
    assert.deepEqual(await way(p, '#in-tab'), ['대신 누름'], '평범한 단추는 기억하고, 그것이 만든 가짜 클릭은 뺀다');
    await press(p, '원래대로');
    const { id, s } = await store(p);
    assert.equal(s.status, 'delegated', '확인하지 못한 글은 바로 저장하지 않는다');
    assert.match(readFileSync(join(ROOT, 'data/requests', id, 'request.md'), 'utf8'), /보이지 않아/);
    const file = join(ROOT, 'data/work/demo/src/views.html');
    writeFileSync(file, readFileSync(file, 'utf8').replace('위험한 단추 뒤 글', '위험한 단추 뒤 새 글'));
    const result = JSON.parse(finish(id));
    assert.deepEqual([result.verdict, result.checks[0].result], ['fail', 'hidden'], '값이 맞아도 안 보이면 통과가 아니다');
    await fetch(`${HOME}api/confirm`, { method: 'POST', headers: { Origin: HOME.slice(0, -1), 'X-Screen-Edit': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ id }) });
    const everywhere = [JSON.stringify(await p.evaluate(() => ({ ...localStorage }))), ...sent,
      execFileSync('/bin/sh', ['-c', `cat data/requests/*/*.json data/requests/*/*.md data/logs/* 2>/dev/null; true`], { cwd: ROOT, maxBuffer: 1e8 }).toString()].join('\n');
    assert.ok(sent.length === 1 && everywhere.includes('위험한 단추 뒤 새 글'), '찾는 자리가 맞음');
    for (const secret of ['hunter2', 'kim-아무개']) assert.ok(!everywhere.includes(secret), secret);
    await p.close();
  });

  await test('안전: 다시 밟을 때 쓰기 요청이 나가지 않는다', async () => {
    const p = await fresh();
    const none = writes();
    await p.click('#b-write');
    await until(() => writes() === none + 1, '대조군: 그냥 누르면 한 건');
    await on(p);
    await rewrite(p, '#in-late', '늦게 온 다른 글');
    assert.deepEqual(await way(p, '#in-late'), ['조회 기록']);
    await ui(p, '글자 크기 늘리기').click(); // 전달로 보내 finish까지 같은 순서를 밟게
    const { id, s } = await store(p);
    assert.equal(s.status, 'delegated');
    const file = join(ROOT, 'data/work/demo/src/views.html');
    writeFileSync(file, readFileSync(file, 'utf8').replace('늦게 온 새 글', '늦게 온 다른 글').replace('id="in-late" style="', 'id="in-late" style="font-size: 17px; '));
    const result = JSON.parse(finish(id));
    assert.deepEqual([result.verdict, result.checked], ['pass', 2], JSON.stringify(result));
    for (const name of ['before.png', 'after.png']) assert.ok(await greenIn(id, name) > 2000, `${name}에 보임`);
    assert.equal(writes(), none + 1, '촬영 두 번에 0건');
    await until(async () => (await saved(p)).sent.length === 0, '걷힘'); // 다음 시험의 화면을 새로고침하지 않게
    await p.close();
  });

  await test('저장: 실패하면 남고, 나눠 보내고, 끝난 것만 걷는다', async () => {
    const p = await open(pc);
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await p.locator('.opener').click();
    await p.click('.lead');
    await ui(p, '문구').fill('걸어갈 수 있는 가게만 모았어요.');
    await p.click('#deep');
    await field(p, '글자 크기 (px)', '30');
    await p.route('**/__edit/save', (r) => r.abort());
    await press(p, '저장 (2)');
    await p.locator('.toast', { hasText: '저장하지 못했어' }).waitFor();
    assert.deepEqual([await css(p, '#deep', 'font-size'), (await saved(p)).changes.length], ['30px', 2], '실패해도 안 잃음');
    await p.unroute('**/__edit/save');
    const before = requests().length;
    await press(p, '저장 (2)');
    await until(() => p.locator('.sent').count().then((n) => n === 2), '두 요청으로 나뉨');
    assert.ok(await p.locator('.panel footer .main').isDisabled(), '보낸 것은 다시 안 보냄');
    await field(p, '글자색 직접 입력', '#0000ff'); // 보낸 뒤 새로 바꾼 것
    await field(p, '글자 크기 (px)', '34');
    assert.equal(requests().length, before + 2);
    const [direct, delegate] = ['direct', 'delegate'].map((k) => requests().slice(before).find((id) => readRequest(id, 'request.json').items[0].textChange ? k === 'direct' : k === 'delegate'));
    const first = await until(() => { const s = readRequest(direct, 'status.json'); return !['queued', 'processing'].includes(s.status) && s; }, '바로 저장', WAIT);
    assert.equal(first.status, 'done', JSON.stringify(first));
    await until(() => readRequest(delegate, 'status.json').status === 'delegated', '전달', WAIT);
    await p.locator('.sent', { hasText: '에이전트가 고치는 중' }).waitFor({ timeout: WAIT });
    await until(async () => (await saved(p)).changes.length === 1, '바로 저장한 것만 걷힘');
    await until(() => p.locator('.lead').innerText().then((t) => t === '걸어갈 수 있는 가게만 모았어요.'), '실제 화면');
    await p.locator('.panel').waitFor();
    assert.match(await who(p), /버스로/, '새로고침해도 보던 요소를 이어서');
    const item = readRequest(delegate, 'request.json').items[0];
    assert.deepEqual([item.selector, item.styles], ['#deep', { 'font-size': { before: '16px', after: '30px' } }]);
    const file = join(ROOT, 'data/work/demo/src/style.css');
    writeFileSync(file, `${readFileSync(file, 'utf8')}#deep { font-size: 30px }\n`);
    assert.equal(JSON.parse(finish(delegate)).verdict, 'pass');
    await until(async () => (await saved(p)).sent.length === 0, '다 됐어');
    await until(() => p.locator('.panel').isVisible(), '다시 뜸');
    const left = (await saved(p)).changes;
    assert.deepEqual(left.map((c) => Object.fromEntries(Object.entries(c.styles).map(([n, v]) => [n, [v.before, v.after]]))),
      [{ color: ['rgb(34, 34, 34)', 'rgb(0, 0, 255)'], 'font-size': ['30px', '34px'] }], '보낸 뒤 바꾼 것은 남는다');
    assert.equal(await css(p, '#deep', 'color'), 'rgb(0, 0, 255)');
    await p.close();
  });

  await test('메모만 보낸 요청은 직접 확인한다', async () => {
    const p = await open(pc);
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    await p.locator('.opener').click();
    await p.click('#end');
    await p.locator('[data-note]').fill('안내를 더 친절하게');
    await p.locator('.panel footer .main').click(); // 붙이기를 안 눌러도 메모를 잃지 않는다
    await p.locator('.sent').waitFor();
    const id = requests().at(-1);
    assert.deepEqual(readRequest(id, 'request.json').items[0].notes, ['안내를 더 친절하게']);
    await until(() => readRequest(id, 'status.json').status === 'delegated', '전달', WAIT);
    const file = join(ROOT, 'data/work/demo/src/index.html');
    writeFileSync(file, readFileSync(file, 'utf8').replace('문의는 전화로', '궁금하면 전화 주세요'));
    assert.equal(JSON.parse(finish(id)).verdict, 'look');
    await p.locator('.sent', { hasText: '확인 필요' }).waitFor({ timeout: WAIT });
    await until(() => p.locator('#end').innerText().then((t) => t === '궁금하면 전화 주세요'), '실제 화면');
    await press(p, '직접 봤어요, 괜찮아요');
    await until(async () => (await saved(p)).changes.length === 0, '걷힘');
    await p.close();
  });

  await test('폰: 시트, 크기, 가림, 스크롤, 넘침', async () => {
    const p = await open(phone, '/index.html', false);
    assert.ok((await p.locator('.opener').boundingBox()).height >= 44);
    await p.locator('.opener').tap();
    await p.locator('#title').tap();
    assert.match(await who(p), /제목/);
    const sheet = () => p.locator('.panel').boundingBox();
    for (const t of ['글자', '색', '여백', '모양', '메모']) {
      await p.getByRole('tab', { name: t }).tap();
      const s = await sheet();
      assert.ok(s.height <= 422 && Math.round(s.y + s.height) === 844 && s.width === 390, `${t} 시트 ${JSON.stringify(s)}`);
      const small = await p.locator('.panel').evaluate((root) => [...root.querySelectorAll('button, input, textarea')].filter((e) => e.offsetParent)
        .filter((e) => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 43.5 || (e.localName !== 'button' && parseFloat(getComputedStyle(e).fontSize) < 16); })
        .map((e) => `${e.getAttribute('aria-label') || e.textContent} ${e.offsetWidth}x${e.offsetHeight}`));
      assert.deepEqual(small, [], t);
      const over = await p.locator('.panel').evaluate((root) => [root, ...root.querySelectorAll('.body, header, footer, .grid')]
        .filter((e) => e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.localName));
      assert.deepEqual(over, [], `${t} 가로 넘침`);
      if (t === '글자') await p.screenshot({ path: join(SHOTS, 'phone-edit-ko.png') });
    }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
    // 시트에 가리는 맨 아래 요소도 위로 올라와 보인다
    await p.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await ui(p, '접기').tap();
    await p.evaluate(() => { window.scrollBy({ top: document.querySelector('#end').getBoundingClientRect().bottom - 740, behavior: 'instant' }); });
    const spot = await p.locator('#end').boundingBox();
    await p.touchscreen.tap(spot.x + 30, spot.y + 10);
    await settled(p);
    const [e, s] = [await p.locator('#end').boundingBox(), await sheet()];
    assert.ok(e.y >= 0 && e.y + e.height <= s.y, `선택 요소가 시트 위에 보임 ${JSON.stringify([e, s])}`);
    // 손가락 스크롤
    const cdp = await phone.newCDPSession(p);
    const from = await p.evaluate(() => window.scrollY);
    await swipe(cdp, 150, 200, 0, 150);
    await until(async () => await p.evaluate(() => window.scrollY) < from - 80, '화면이 따라 움직임', 5000);
    assert.match(await who(p), /문의|전화/, '미는 동작이 선택을 바꾸지 않음');
    // 앞에서 민 화면이 관성으로 더 흐르는 동안 자리를 재면 빗나간다. 멈춘 뒤, 시트와 먼 화면 위쪽에 놓고 민다.
    await still(p);
    await p.evaluate(() => window.scrollBy({ top: document.querySelector('#scroller').getBoundingClientRect().top - 120, behavior: 'instant' }));
    await still(p);
    const inner = await p.locator('#scroller').boundingBox();
    assert.ok(inner.y >= 0 && inner.y + inner.height < (await sheet()).y, '미는 자리가 시트에 가리지 않음');
    await swipe(cdp, 150, inner.y + 20, -80, 0);
    await until(() => p.locator('#scroller').evaluate((x) => x.scrollLeft > 30), '안쪽 목록도 밀림', 5000);
    await p.locator('#title').scrollIntoViewIfNeeded();
    await still(p);
    await p.locator('#title').tap();
    await p.getByRole('tab', { name: '글자' }).tap();
    await headerFits(p);
    assert.equal(await p.locator('.handle').isVisible(), false, '폰에는 끌기 손잡이가 없음');
    await p.close();
  });

  await test('폰: 값 바꾸고 저장까지', async () => {
    const p = await open(phone);
    await p.locator('.card h3').first().tap();
    await p.getByRole('tab', { name: '글자' }).tap();
    await ui(p, '글자 크기 늘리기').tap();
    assert.equal(await css(p, '.card h3', 'font-size'), '19px');
    await ui(p, '문구').fill('할매 국밥');
    await press(p, '저장 (1)');
    await p.locator('.sent').waitFor();
    const { items: [item], viewport } = readRequest(requests().at(-1), 'request.json');
    assert.deepEqual([item.scope, item.count, item.textChange, item.text, viewport.w], ['one', 3, { before: '국밥집', after: '할매 국밥' }, '국밥집', 390]);
    await p.close();
  });

  await test('목록 화면: 기록, 차이, 배포 확인, 폰 넘침 없음', async () => {
    for (const [context, name] of [[pc, 'pc'], [phone, 'phone']]) {
      const p = await context.newPage();
      p.on('console', (m) => { if (m.type() === 'error') errors.push(`목록: ${m.text()}`); });
      p.on('pageerror', (e) => errors.push(`목록: ${e}`));
      await p.goto(HOME);
      await p.locator('summary', { hasText: '변경 기록' }).click();
      await p.locator('.photos img').first().waitFor();
      const wide = () => p.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      assert.ok(await wide() <= 0, `${name} 가로 넘침 ${await wide()}`);
      await p.locator('.photos img').evaluateAll((l) => Promise.all(l.map((i) => { i.loading = 'eager'; return i.decode(); })));
      await p.getByRole('button', { name: '배포', exact: true }).click();
      await p.locator('dialog pre .add').first().waitFor();
      assert.match(await p.locator('dialog').innerText(), /끝나지 않았거나/);
      assert.equal(await p.locator('dialog button', { hasText: '배포하기' }).count(), 0, '처리 중이면 배포 버튼이 없음');
      assert.ok(await wide() <= 0);
      await p.locator('dialog button', { hasText: '닫기' }).click();
      if (name === 'phone') {
        p.on('dialog', (d) => d.accept());
        await until(() => readRequest(requests().at(-1), 'status.json').status === 'delegated', '전달', WAIT);
        await p.getByRole('button', { name: '요청 취소' }).first().click();
        await p.locator('.pill.cancelled').first().waitFor();
        await p.getByRole('button', { name: '배포', exact: true }).click();
        await p.locator('dialog button', { hasText: '배포하기' }).click();
        await p.locator('dialog button', { hasText: '네, 올려 주세요' }).click();
        await p.getByText('배포했어요.').waitFor();
        assert.match(readFileSync(join(ROOT, 'src/index.html'), 'utf8'), /걸어갈 수 있는 가게만/);
      }
      await p.close();
    }
  });
}

const HANGUL = /[ㄱ-ㅎㅏ-ㅣ가-힣]/;
/** 그 안의 모든 글과 이름표에서 한글이 든 것만. */
const hangul = (loc) => loc.evaluate((root) => {
  const words = [];
  for (const e of [root, ...root.querySelectorAll('*')]) {
    if (['SCRIPT', 'STYLE'].includes(e.tagName)) continue;
    for (const n of e.childNodes) if (n.nodeType === 3) words.push(n.nodeValue);
    for (const a of e.attributes) words.push(a.value);
    if (e.value) words.push(String(e.value));
  }
  return words.filter((w) => /[ㄱ-ㅎㅏ-ㅣ가-힣]/.test(w));
});
const clean = async (loc, what) => {
  assert.ok((await loc.evaluate((e) => e.textContent.trim().length)) > 0, `${what}: 볼 글이 있음`);
  assert.deepEqual(await hangul(loc), [], what);
};

async function english() {
  const pc = await browser.newContext({ viewport: { width: 1280, height: 850 }, locale: 'en-US', permissions: ['clipboard-read', 'clipboard-write'] });
  pc.setDefaultTimeout(WAIT);
  const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, locale: 'en-GB' });
  phone.setDefaultTimeout(WAIT);
  const shadow = (p) => p.locator('screen-edit-panel').locator('.panel, .opener, .toast');
  const allClean = async (p, what) => { for (const part of await shadow(p).all()) if (await part.isVisible()) await clean(part, what); };

  await test('영어: 켜는 중 화면과 목록에 한글이 없다', async () => {
    const wait = await pc.newPage();
    const answer = await wait.goto(`${SITE}/index.html`);
    if (answer.status() === 503) assert.ok(!HANGUL.test(await answer.text().then((t) => t.replace(/<script[^]*?<\/script>|<style[^]*?<\/style>/g, ''))), '켜는 중 화면');
    await wait.close();
    const p = await pc.newPage();
    await p.goto(HOME);
    await p.getByRole('button', { name: 'Apply to source' }).waitFor();
    assert.equal(await p.title(), 'sitetouch');
    assert.equal(await p.locator('html').getAttribute('lang'), 'en');
    await clean(p.locator('body'), '목록');
    const [tab] = await Promise.all([p.waitForEvent('popup'), p.getByRole('button', { name: 'Edit' }).click()]);
    await tab.waitForURL(`${SITE}/`);
    await tab.close(); await p.close();
  });

  await test('영어: 편집 화면 곳곳에 한글이 없다', async () => {
    const p = await open(pc);
    await allClean(p, '처음');
    await p.click('.button');
    assert.match(await who(p), /Link[^]*See what's baking/);
    await allClean(p, '글 선택');
    await ui(p, 'Increase Font size').click();
    await field(p, 'Type Background', '#2f6b4f');
    await press(p, 'Each side');
    await allClean(p, '값 바꿈');
    await field(p, 'Type Text color', 'nope');
    await p.locator('.toast').waitFor();
    await allClean(p, '알림');
    await p.locator('.card').first().click({ position: { x: 4, y: 4 } });
    assert.match(await p.locator('.choices').first().innerText(), /All 3 similar/);
    await allClean(p, '상자 선택');
    await p.click('h1');
    await ui(p, 'Wording').fill('Bread worth the walk');
    await p.locator('[data-note]').fill('Give this more room');
    await press(p, 'Add note');
    const count = p.locator('.panel footer button').nth(1);
    assert.equal(await count.innerText(), '2 changes');
    await count.click();
    assert.match(await p.locator('.panel .body').innerText(), /Wording “Bread worth waking up for” → “Bread worth the walk”/);
    await allClean(p, '변경 목록');
    await count.click();
    await headerFitsEnglish(p);
    await p.locator('h2').first().click();
    await ui(p, 'Increase Font size').click();
    await p.locator('.panel .body').evaluate((e) => { e.scrollTop = 0; });
    await p.locator('.toast').waitFor({ state: 'hidden' });
    await p.screenshot({ path: join(SHOTS, 'pc-edit-en.png') });
    await p.close();
  });

  await test('언어 단추: 바로 바뀌고, 새로고침해도, 목록에서도 기억한다', async () => {
    const p = await open(pc);
    await p.click('h1');
    await ui(p, 'Switch to Korean').click();
    assert.equal(await p.locator('.panel .switch').innerText(), '편집 중');
    assert.ok(await ui(p, '글자 크기 늘리기').isVisible());
    await p.reload();
    await p.locator('.panel .switch', { hasText: '편집 중' }).waitFor();
    const list = await pc.newPage();
    await list.goto(HOME);
    await list.getByRole('button', { name: '원본에 적용' }).waitFor();
    await list.getByRole('button', { name: '영어로 보기' }).click();
    await list.getByRole('button', { name: 'Apply to source' }).waitFor();
    await p.reload();
    await p.locator('.panel .switch', { hasText: 'Editing' }).waitFor();
    await list.close(); await p.close();
    for (const [locale, word] of [['ko-KR', '화면 수정'], ['ja-JP', 'Edit']]) {
      const other = await browser.newContext({ locale });
      const q = await other.newPage();
      await q.goto(HOME);
      await q.getByRole('button', { name: word, exact: true }).waitFor();
      await other.close();
    }
  });

  await test('창구 없음: 붙여넣을 한 문장과 복사 단추', async () => {
    const p = await open(pc);
    await press(p, 'Save (3)');
    await p.locator('.sent .prompt').waitFor({ timeout: WAIT });
    const id = requests().at(-1);
    const want = `Read ${join(ROOT, 'data/requests', id, 'request.md')} and do what it says.`;
    assert.equal(await p.locator('.sent .prompt').innerText(), want);
    assert.match(await p.locator('.sent strong').innerText(), /Paste this to your agent/);
    await allClean(p, '보낸 뒤');
    await p.setViewportSize({ width: 390, height: 700 }); // 폰 크기에서도 복사 단추가 바로 보인다
    await until(() => p.locator('.sent button', { hasText: 'Copy' }).evaluate((b) => { // 크기가 바뀌면 패널을 다시 그린다
      const r = b.getBoundingClientRect();
      return b.isConnected && b.getRootNode().elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === b;
    }), '복사 단추가 가려지지 않음', 5000);
    await p.setViewportSize({ width: 1280, height: 850 });
    const paste = () => p.evaluate(() => navigator.clipboard.readText());
    const wipe = () => p.evaluate(() => navigator.clipboard.writeText('-'));
    await wipe();
    await press(p, 'Copy');
    await p.locator('.toast', { hasText: 'Copied' }).waitFor();
    assert.equal(await paste(), want);
    // http 주소에서는 새 복사 기능이 없다. 사이트가 복사를 가로채도 된다
    await wipe();
    await p.evaluate(() => {
      window.realRead = navigator.clipboard.readText.bind(navigator.clipboard);
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      document.addEventListener('copy', (e) => { e.clipboardData.setData('text/plain', 'site'); e.preventDefault(); });
    });
    await p.locator('.toast').evaluate((e) => { e.hidden = true; });
    await press(p, 'Copy');
    await p.locator('.toast', { hasText: 'Copied' }).waitFor();
    assert.equal(await p.evaluate(() => window.realRead()), want, '예전 방식으로도 복사됨');
    await p.close();
    const list = await pc.newPage();
    await list.addInitScript(() => { const c = navigator.clipboard; window.realRead = () => c.readText(); Object.defineProperty(navigator, 'clipboard', { value: undefined }); });
    await list.goto(HOME);
    await list.locator('summary', { hasText: '1 request' }).click();
    await list.evaluate(() => document.execCommand('copy'));
    await list.getByRole('button', { name: 'Copy', exact: true }).click();
    await list.locator('#toast', { hasText: 'Copied' }).waitFor();
    assert.equal(await list.evaluate(() => window.realRead()), want, '목록에서도');
    await list.close();
  });

  await test('영어: 끝내고, 직접 확인하고, 원본에 적용한다', async () => {
    const id = requests().at(-1);
    const css = join(ROOT, 'data/work/shop/style.css');
    const html = join(ROOT, 'data/work/shop/index.html');
    const { items } = readRequest(id, 'request.json');
    const by = (sel) => items.find((i) => i.tag === sel).styles;
    const more = `.hero .button { font-size: ${by('a')['font-size'].after}; background-color: ${by('a')['background-color'].after} }\nh2 { font-size: ${by('h2')['font-size'].after} }\n`;
    writeFileSync(css, readFileSync(css, 'utf8') + more);
    writeFileSync(html, readFileSync(html, 'utf8').replace('waking up for', 'the walk'));
    const result = JSON.parse(finish(id));
    assert.deepEqual([result.verdict, result.counts.ok, result.counts.look], ['pass', 4, 1], JSON.stringify(result));
    const p = await pc.newPage();
    p.on('dialog', (d) => d.accept());
    p.on('console', (m) => { if (m.type() === 'error') errors.push(`목록: ${m.text()}`); });
    await p.goto(HOME);
    await p.locator('summary').click();
    await p.locator('.photos img').first().waitFor();
    await p.locator('.photos img').evaluateAll((l) => Promise.all(l.map((i) => { i.loading = 'eager'; return i.decode(); })));
    assert.match(await p.locator('.item').innerText(), /Check: passed \(4 matched, 1 to look at\)/);
    await clean(p.locator('body'), '기록까지 펼친 목록');
    await p.screenshot({ path: join(SHOTS, 'list-en.png'), fullPage: true });
    await p.getByRole('button', { name: 'Code changes' }).click();
    await p.locator('dialog pre .add').first().waitFor();
    await clean(p.locator('dialog'), '코드 차이');
    await p.locator('dialog button', { hasText: 'Close' }).click();
    await p.getByRole('button', { name: 'Apply to source' }).click();
    await p.locator('dialog button', { hasText: 'Apply' }).waitFor();
    await clean(p.locator('dialog'), '적용 미리 보기');
    await p.locator('dialog button', { hasText: 'Apply' }).click();
    await clean(p.locator('dialog'), '적용 확인');
    await p.locator('dialog button', { hasText: 'Yes, apply' }).click();
    await p.getByText('Applied to the source.').waitFor();
    await p.getByText('Everything is applied').waitFor();
    assert.match(readFileSync(join(ROOT, 'shop/index.html'), 'utf8'), /Bread worth the walk/);
    await p.close();
  });

  await test('영어 폰: 넘치거나 잘리는 것이 없다', async () => {
    const p = await open(phone);
    await p.locator('h1').tap();
    for (const name of ['Text', 'Color', 'Space', 'Shape', 'Note']) {
      await p.getByRole('tab', { name }).tap();
      const over = await p.locator('.panel').evaluate((root) => [root, ...root.querySelectorAll('.body, header, footer, .grid, button, .name')]
        .filter((e) => e.offsetParent !== null && e.scrollWidth > e.clientWidth + 1).map((e) => e.className || e.textContent));
      assert.deepEqual(over, [], name);
      await allClean(p, name);
    }
    const list = await phone.newPage();
    await list.goto(HOME);
    await list.locator('summary').click();
    assert.ok(await list.evaluate(() => document.documentElement.scrollWidth <= innerWidth), '목록 가로 넘침');
    await list.close(); await p.close();
  });
}
const headerFitsEnglish = async (p) => {
  const bad = await p.locator('.panel').evaluate((panel) => [...panel.querySelectorAll('header button, footer button')].filter((b) => b.offsetParent
    && (b.scrollWidth > b.clientWidth + 1 || b.getBoundingClientRect().right > panel.getBoundingClientRect().right || b.offsetHeight > 46)).map((b) => b.textContent || b.title));
  assert.deepEqual(bad, [], '머리줄과 바닥줄');
};

const hook = HOOK && http.createServer((q, r) => { q.resume(); r.end('ok'); }).listen(HOOK, '127.0.0.1');
const server = spawn(PY, [join(HERE, 'server.py'), 'serve'], { env, stdio: ['ignore', 'inherit', 'inherit'] });
let browser;
try {
  await until(() => fetch(HOME).then((r) => r.ok, () => false), 'serve 시작');
  browser = await chromium.launch(CHROME);
  await (GROUP === 'ko' ? korean() : english());
  await test('콘솔 오류 0', async () => { assert.deepEqual(errors, []); });
} finally {
  await browser?.close();
  server.kill('SIGTERM');
  await new Promise((r) => { if (server.exitCode !== null) r(); else server.once('exit', r); });
  if (hook) { hook.close(); hook.closeAllConnections(); }
  rmSync(ROOT, { recursive: true, force: true });
}
console.log(`실행 ${ran}개, 통과 ${passed}개`);
process.exit(ran > 0 && passed === ran ? 0 : 1);
