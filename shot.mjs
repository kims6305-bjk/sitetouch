// 촬영과 계산값 읽기. 편집 도구를 거치지 않고 실행 서버에 직접 붙는다.
// 쓰기: node shot.mjs 할일.json 결과.json
//   할일: {url, viewport:{w,h}, items:[저장 본문의 items], locale, out}   결과: {items:[null | {text, styles, same:[styles], seen} | {stuck: 이유}]}
//   항목에 steps(그 화면까지 누른 순서)가 있으면 그대로 밟은 뒤에 찍는다. 밟는 동안 페이지는 데이터를 바꾸는 요청을 내보내지 못한다.
//   할일이 {check:true}면 브라우저가 뜨는지만 본다. 브라우저를 못 띄우면 결과는 {missing:'chrome'}
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const home = process.env.SCREEN_EDITOR_PLAYWRIGHT || dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(join(resolve(home), 'node_modules', 'x.js'))('playwright-core');
const [jobFile, resultFile] = process.argv.slice(2);
const job = JSON.parse(readFileSync(jobFile, 'utf8'));
const args = (process.env.SCREEN_EDITOR_CHROME_ARGS || '').split(/\s+/).filter(Boolean);

// 페이지 안에서 돈다. 항목마다 요소를 찾고, 못 찾으면 null. at을 주면 그 항목이 사용자에게 보이는지만 답한다.
function look({ items, at }) {
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  const cut = (s) => Array.from(squash(s)).slice(0, 80).join('');
  const start = (el) => cut(el.textContent);
  // 자릿수를 맞추고, 끝없이 둥근 모서리(3.3e+07px) 같은 큰 수는 줄인다. overlay.js와 같은 규칙.
  const tidy = (value) => value.split(' / ')[0].replace(/-?\d*\.?\d+(e[+-]?\d+)?/g, (n) => String(+Math.max(-9999, Math.min(9999, +n)).toFixed(2)));
  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const color = (value) => { // oklch 같은 표기도 rgb로
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = value;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
  };
  const first = { 'border-width': 'border-top-width', 'border-color': 'border-top-color', 'border-style': 'border-top-style' };
  const styles = (el, names) => {
    const now = getComputedStyle(el);
    return Object.fromEntries(names.map((n) => {
      const value = now.getPropertyValue(first[n] || n);
      return [n, n.includes('color') ? color(value) : tidy(value).replace('-webkit-', '')];
    }));
  };
  const find = (item) => {
    const texts = [item.textChange?.after, item.text, item.textChange?.before].filter(Boolean).map(cut);
    let el = null;
    try { el = document.querySelector(item.selector); } catch { /* 못 읽는 선택자 */ }
    if (el && el.tagName.toLowerCase() !== item.tag.toLowerCase()) el = null;
    if (el && (!texts.length || texts.includes(start(el)))) return el;
    const all = [...document.getElementsByTagName(item.tag)];
    for (const text of texts) {
      const same = all.filter((e) => start(e) === text);
      if (same.length === 1) return same[0];
    }
    // 글자는 달라졌지만 class가 그대로면 같은 요소로 본다 (시계·숫자처럼 바뀌는 글)
    return el && [...el.classList].join(' ') === item.classes.join(' ') ? el : null;
  };
  const found = items.map(find);
  const shape = (e) => `${e.localName} ${e.getAttribute('class')}`;
  const faded = (el) => items.some((it, i) => it.styles.opacity && found[i] && (found[i] === el || (it.scope === 'all' && shape(found[i]) === shape(el)))); // 사용자가 스스로 바꾼 투명도
  const opacity = (el) => { let v = 1; for (let e = el; e; e = e.parentElement) if (!faded(e)) v *= getComputedStyle(e).opacity; return v; };
  const solid = (el, drawn) => { // 뒤가 비치지 않는 것. drawn: 장식(pointer-events: none)이 아닌 것
    const s = getComputedStyle(el);
    const back = color(s.backgroundColor);
    return opacity(el) > 0.95 && (/^(img|video|canvas|iframe)$/.test(el.localName) || !back.startsWith('rgba') || +back.split(', ')[3].slice(0, -1) > 0.95
      || (drawn && s.backgroundImage !== 'none'));
  };
  /** 화면에 들어온 자리마다 맨 위부터 훑어, 불투명한 것에 덮이지 않은 곳이 하나라도 있는지. */
  const uncovered = (el) => {
    const inside = document.createRange();
    inside.selectNodeContents(el);
    const spots = [el, inside].flatMap((x) => [...x.getClientRects()].map((r) => [Math.max(0, r.left), Math.max(0, r.top), Math.min(innerWidth, r.right), Math.min(innerHeight, r.bottom)])
      .filter(([l, t, r, b]) => r - l >= 1 && b - t >= 1).slice(0, 8))
      .flatMap(([l, t, r, b]) => [0.5, 0.1, 0.3, 0.7, 0.9].flatMap((y) => [0.5, 0.1, 0.3, 0.7, 0.9].map((x) => [l + (r - l) * x, t + (b - t) * y])));
    const all = new CSSStyleSheet(); // 누를 수 없게 해 둔 것도 자리를 찾을 수 있게 잠깐 켠다
    all.replaceSync('*, *::before, *::after { pointer-events: auto !important }');
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, all];
    const piles = spots.map(([x, y]) => document.elementsFromPoint(x, y));
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== all);
    const picture = el.closest('svg')?.parentElement; // 가는 선 그림은 선 사이가 비어 있다
    return piles.some((pile) => {
      const mine = pile.findIndex((e) => el.contains(e) || e === picture);
      return mine >= 0 && !pile.slice(0, mine).some((e) => solid(e, getComputedStyle(e).pointerEvents !== 'none'));
    });
  };
  /** 사용자가 밀 수 있는 것만 밀어서 볼 수 있는지. overflow: hidden은 코드로만 밀리므로 제자리에 둔다. */
  const visible = (el) => {
    const box = getComputedStyle(el).display === 'contents' ? el.firstElementChild || el.parentElement : el;
    if (!box.checkVisibility({ visibilityProperty: true })) return false;
    return ['center', 'start', 'end'].some((block) => {
      const held = [];
      for (let e = box.parentElement; e; e = e.parentElement) held.push([e, e.scrollLeft, e.scrollTop]);
      box.scrollIntoView({ block, inline: 'center', behavior: 'instant' });
      for (const [e, left, top] of held) {
        let s = getComputedStyle(e);
        if (e === document.documentElement && s.overflowX === 'visible') s = getComputedStyle(document.body); // 화면 전체의 스크롤은 body 규칙을 따른다
        const [x, y] = [s.overflowX === 'hidden', s.overflowY === 'hidden'];
        if (x || y) e.scrollTo({ left: x ? left : e.scrollLeft, top: y ? top : e.scrollTop, behavior: 'instant' });
      }
      return opacity(box) >= 0.02 && uncovered(box); // 밀어서 보일 때 나타나는 것도 있어 민 다음에 본다
    });
  };
  if (at !== undefined) return !!found[at] && visible(found[at]);
  return items.map((item, i) => {
    const el = found[i];
    if (!el) return null;
    const names = Object.keys(item.styles);
    const same = [...document.getElementsByTagName(el.tagName)].filter((e) => e.getAttribute('class') === el.getAttribute('class'));
    return { text: el.textContent, styles: styles(el, names), same: item.scope === 'all' ? same.map((e) => styles(e, names)) : [] };
  });
}

// 페이지 안에서 돈다. 순서의 다음 단추를 찾는다. 하나로 확신할 수 없으면 비슷한 것을 고르지 않는다.
function aim({ step, why }) {
  // ---- 누를 것 가리기. overlay.js와 shot.mjs가 똑같이 쓰고 RISKY는 server.py에도 있다. 한쪽만 고치면 시험이 실패한다.
  const RISKY = /(?<![a-z])(?:send|submit|save|delete|remove|erase|destroy|discard|reset|clear|trash|pay|payment|check ?out|buy|purchase|order|transfer|withdraw|deposit|donate|refund|reserve|subscribe|unsubscribe|subscription|log ?in|log ?out|log ?off|sign ?in|sign ?out|sign ?up|register|join|agree|accept|consent|allow|approve|confirm|publish|post|upload|invite|apply)(?:t?ed|t?ing|e?s|d)?(?![a-z])|보내|보낸|전송|발송|제출|저장|삭제|지우|제거|비우기|초기화|폐기|결제|결재|구매|구입|주문|이체|송금|입금|출금|인출|충전|환불|후원|기부|예약|신청|접수|등록|가입|탈퇴|해지|로그인|로그아웃|동의|수락|승인|허용|확정|구독|게시|발행|업로드|올리기|초대|참여|투표|적용/i;
  const risky = (...names) => names.some((name) => {
    const text = (name || '').normalize('NFKC').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[\s_\u200b-\u200d\u2060\ufeff-]+/g, ' ');
    return RISKY.test(text) || RISKY.test(text.replace(/ /g, ''));
  });
  const clip = (s, n = 80) => Array.from((s || '').replace(/\s+/g, ' ').trim()).slice(0, n).join('');
  const said = (el) => (el.localName === 'input' ? el.value : el.textContent);
  const labelOf = (el) => clip(el.getAttribute('aria-label') || el.getAttribute('title'));
  const shapeOf = (el) => clip(el.getAttribute('class'), 300);
  /** 실제로 눌리는 것: 가까운 단추나 링크. 없으면 손가락 커서가 시작되는 상자. */
  const pressed = (at) => {
    const near = at.closest(`button, a, area, summary, input, select, textarea, option, label, [contenteditable=""], [contenteditable=true],
      [role=button], [role=tab], [role^=menuitem], [role=option], [role=switch], [role=link]`);
    let el = near || at.closest('svg') || at;
    while (!near && el.parentElement && getComputedStyle(el.parentElement).cursor === 'pointer') el = el.parentElement;
    return el;
  };
  /** 기억하지도 대신 누르지도 않을 것: 입력칸, 폼 제출, 다른 주소로 가는 링크, 되돌리기 어려워 보이는 단추. */
  const unsafe = (el) => {
    if (el.isContentEditable || el.matches('html, input:not([type=button]), select, textarea, option, label') || (el.form && el.type !== 'button')) return true;
    const link = el.closest('a, area');
    const href = link?.getAttribute('href') ?? '';
    const stays = !href || /^\s*javascript:/i.test(href) || (href.includes('#') && String(link.href).split('#')[0] === location.href.split('#')[0]);
    if (link && (link.hasAttribute('download') || !/^(_self)?$/i.test(link.getAttribute('target') || '') || link.hasAttribute('xlink:href') || !stays)) return true;
    const names = [el, ...el.querySelectorAll('*')].flatMap((e) => [...e.attributes].filter((a) => /^(id|name|title|alt|aria-label|(xlink:)?href|data-.*)$/.test(a.name)).map((a) => a.value));
    const labels = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => id && document.getElementById(id)?.textContent);
    return risky(said(el), ...names, ...labels, clip(said(el)) || labelOf(el) ? '' : shapeOf(el)); // 글자가 없는 아이콘 단추는 class라도 본다
  };
  const alike = (el, step) => {
    const text = clip(said(el));
    if (labelOf(el) !== step.label) return false;
    if (text || step.text) return text === step.text || (step.alt !== '' && text === step.alt);
    return step.label !== '' || shapeOf(el) === step.cls;
  };
  // ---- 여기까지 같다
  const all = [...document.getElementsByTagName(step.tag)].filter((e) => alike(e, step));
  let el = null;
  try { el = document.querySelector(step.selector); } catch { /* 못 읽는 선택자 */ }
  if (!all.includes(el)) el = null;
  if (!el || !/^#\S+$/.test(step.selector)) el = all.length !== step.same ? null : el || (all.length === 1 ? all[0] : null); // 자기 id가 없으면 같은 것의 수도 맞아야 한다
  const risk = el && unsafe(el);
  let spot = null;
  if (el && !risk) {
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    const r = el.getBoundingClientRect();
    const parts = [0.5, 0.3, 0.7, 0.1, 0.9];
    spot = parts.flatMap((y) => parts.map((x) => [r.left + r.width * x, r.top + r.height * y])).find(([x, y]) => { const top = document.elementFromPoint(x, y); return top && pressed(top) === el; });
    spot = spot && { x: spot[0] - r.left - el.clientLeft, y: spot[1] - r.top - el.clientTop };
  }
  const problem = !all.length ? 'gone' : !el ? 'unsure' : risk ? 'risky' : spot ? '' : 'covered';
  return problem && problem !== 'risky' && !why ? null : { el, problem, ...spot };
}

// 끝나는 움직임은 끝 모습으로, 끝없는 움직임은 멈춘다.
const settle = () => document.getAnimations().forEach((a) => {
  try { a.finish(); } catch { a.cancel(); }
});
const quiet = () => new Promise((done) => { // 화면이 0.3초 동안 안 바뀌면 다 그려진 것
  const end = () => { watch.disconnect(); clearTimeout(limit); done(); };
  let timer = setTimeout(end, 300);
  const limit = setTimeout(end, 5000);
  const watch = new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(end, 300); });
  watch.observe(document, { subtree: true, childList: true, characterData: true, attributes: true });
});

const path = process.env.SCREEN_EDITOR_CHROME;
const answer = (value) => writeFileSync(resultFile, JSON.stringify(value));
// 순서를 밟은 페이지는 닫지 않고 브라우저째 끊는다. 닫으면 떠날 때 보내는 신호(pagehide)가 막기 전에 빠져나간다.
const walks = job.items?.some((i) => i.steps?.length);
let server;
const launch = async () => {
  if (path && !existsSync(path)) throw Error(`no such file: ${path}`);
  const options = { ...(path ? { executablePath: path } : { channel: 'chrome' }), args };
  if (!walks) return chromium.launch(options);
  server = await chromium.launchServer({ ...options, host: '127.0.0.1' });
  return chromium.connect(server.wsEndpoint());
};
const browser = await launch().catch((e) => {
  console.error(e.message); // 이유는 data/logs 에 남는다
  answer({ missing: 'chrome' });
});
try {
  if (browser && job.check) answer({ ready: true });
  else if (browser) for (let left = 3; ; left -= 1) { // 코드를 고친 직후엔 개발 서버가 페이지를 새로고침한다. 그때 끊기면 다시 찍는다
    try { await shoot(left); break; } catch (e) { if (!left || !/context was destroyed|navigation/i.test(e.message)) throw e; }
  }
} finally {
  await (server ? server.kill() : browser?.close());
}

function late(e) { // 시간이 다 된 것은 오류가 아니라 '없음'
  if (e.name !== 'TimeoutError') throw e;
  return null;
}

/** 순서가 같은 항목끼리 한 화면에서 본다. 사진은 첫 항목이 있는 화면. */
async function shoot(left) {
  const groups = new Map();
  job.items.forEach((item, i) => { const key = JSON.stringify(item.steps || []); groups.set(key, [...(groups.get(key) || []), i]); });
  const items = [];
  for (const [key, numbers] of groups) {
    const seen = await visit(JSON.parse(key), numbers.map((i) => job.items[i]), numbers[0] === 0, left);
    numbers.forEach((i, n) => { items[i] = seen[n]; });
  }
  answer({ items });
}

/** 순서를 밟는 동안 페이지가 데이터를 바꾸거나 다른 곳으로 가지 못하게 막는다. shut을 부른 때부터 막고, again은 새로고침하려 했는지. */
async function guard(page) {
  const gate = { shut: false, again: false };
  const leaves = (r) => { // 이 화면을 떠나거나 새 창을 여는 요청. 안쪽 틀은 빼고
    if (!r.isNavigationRequest()) return false;
    try {
      if (r.frame().page() === page && r.frame().parentFrame()) return false;
      gate.again ||= r.frame().page() === page && r.url().split('#')[0] === page.url().split('#')[0];
    } catch { /* 아직 틀이 없으면 새 창이다 */ }
    return true;
  };
  await page.context().route(() => true, (route) => {
    const r = route.request();
    const stop = gate.shut && (!['GET', 'HEAD', 'OPTIONS'].includes(r.method()) || leaves(r));
    return (stop ? route.abort('aborted') : route.continue()).catch(() => {}); // 끝나는 중
  });
  await page.context().routeWebSocket(() => true, (ws) => { // 자동 새로고침용 연결은 살려 두되 페이지가 보내는 말은 버린다
    if (gate.shut && new URL(ws.url()).host !== new URL(job.url).host) { ws.close().catch(() => {}); return; }
    const site = ws.connectToServer();
    ws.onMessage((m) => { if (!gate.shut) site.send(m); });
  });
  // ponytail: 워커 안에서 여는 WebSocket과 GET으로 데이터를 바꾸는 주소는 구별하지 못한다
  await page.context().addInitScript(() => {
    window.open = () => null;
    delete window.WebTransport;
    Navigator.prototype.sendBeacon = () => true;
    const file = (e) => e.target.closest?.('a[download]') && e.preventDefault(); // 내려받기 요청도 위에서 잡히지 않는다
    window.addEventListener('click', file, true);
    const { click } = HTMLElement.prototype;
    const { dispatchEvent } = EventTarget.prototype;
    HTMLAnchorElement.prototype.click = function press() { if (!this.hasAttribute('download')) click.call(this); };
    HTMLAnchorElement.prototype.dispatchEvent = function send(e) { return e.type === 'click' && this.hasAttribute('download') ? false : dispatchEvent.call(this, e); };
    if (window.SharedWorker) window.SharedWorker = class extends EventTarget { port = new MessageChannel().port1; }; // 공유 워커의 요청은 위에서 잡히지 않는다
  });
  return gate;
}

/** 순서를 하나씩 누른다. 못 누르면 멈추고 이유를 돌려준다. 앞 클릭의 결과가 늦으면 다음 단추가 나타날 때까지 기다린다. */
async function walk(page, steps, phone) {
  for (const step of steps) {
    const got = await page.waitForFunction(aim, { step }, { timeout: 10000 }).catch(late);
    const { problem, x, y } = got ? await got.evaluate((v) => ({ ...v, el: null })) : await page.evaluate(aim, { step, why: true });
    if (!got || problem) return problem || 'covered';
    try { await (await got.getProperty('el')).asElement()[phone ? 'tap' : 'click']({ position: { x, y }, timeout: 5000 }); } catch (e) {
      if (/context was destroyed|navigation/i.test(e.message)) throw e;
      return 'covered';
    }
  }
  return '';
}

async function visit(steps, targets, photo, left) {
  const { w, h } = job.viewport;
  const phone = w <= 700;
  const page = await browser.newPage({
    viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, bypassCSP: true, reducedMotion: 'reduce', locale: job.locale,
    ...(steps.length && { serviceWorkers: 'block', acceptDownloads: false }),
  });
  const gate = steps.length ? await guard(page) : {};
  await page.goto(job.url, { waitUntil: 'load', timeout: 60000 });
  let stuck = '';
  if (steps.length) {
    await page.evaluate(quiet);
    gate.shut = true;
    stuck = await walk(page, steps, phone);
  }
  const end = Date.now() + (steps.length ? 10000 : 4000); // 늦게 나타나는 것을 기다리는 한도. 항목들이 나눠 쓴다
  const shown = [];
  const see = (at, ms) => page.waitForFunction(look, { items: targets, at }, { timeout: Math.max(1, ms) }).then(() => true, late);
  if (!stuck) for (const at of targets.keys()) shown[at] = await see(at, end - Date.now());
  await page.evaluate(quiet);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.evaluate(settle);
  if (!stuck) for (const at of [...targets.keys()].reverse()) shown[at] = !!shown[at] && !!await see(at, 1500); // 다 그려진 뒤에도 보여야 한다. 첫 항목이 마지막이라 사진에 남는다
  await page.evaluate(quiet);
  await page.evaluate(settle);
  if (!stuck) shown[0] = await page.evaluate(look, { items: targets, at: 0 });
  const items = await page.evaluate(look, { items: targets }); // 멈춘 화면에서 읽는다
  if (photo) await page.screenshot({ path: job.out, animations: 'disabled' });
  if (gate.again && left) throw Error('navigation'); // 개발 서버가 새 코드로 새로고침하려 했다
  return items.map((item, i) => (stuck ? { stuck } : item && { ...item, seen: shown[i] }));
}
