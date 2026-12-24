// 촬영과 계산값 읽기. 편집 도구를 거치지 않고 실행 서버에 직접 붙는다.
// 쓰기: node shot.mjs 할일.json 결과.json
//   할일: {url, viewport:{w,h}, items:[저장 본문의 items], locale, out}   결과: {items:[null | {text, styles, same:[styles]}]}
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

// 페이지 안에서 돈다. 항목마다 요소를 찾고, 못 찾으면 null.
function look({ items, read }) {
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
  if (!read) return found.every(Boolean);
  return items.map((item, i) => {
    const el = found[i];
    if (!el) return null;
    const names = Object.keys(item.styles);
    const same = [...document.getElementsByTagName(el.tagName)].filter((e) => e.getAttribute('class') === el.getAttribute('class'));
    if (i === 0) el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
    return { text: el.textContent, styles: styles(el, names), same: item.scope === 'all' ? same.map((e) => styles(e, names)) : [] };
  });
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
const launch = async () => {
  if (path && !existsSync(path)) throw Error(`no such file: ${path}`);
  return chromium.launch({ ...(path ? { executablePath: path } : { channel: 'chrome' }), args });
};
const browser = await launch().catch((e) => {
  console.error(e.message); // 이유는 data/logs 에 남는다
  answer({ missing: 'chrome' });
});
try {
  if (browser && job.check) answer({ ready: true });
  else if (browser) for (let left = 3; ; left -= 1) { // 코드를 고친 직후엔 개발 서버가 페이지를 새로고침한다. 그때 끊기면 다시 찍는다
    try { await shoot(); break; } catch (e) { if (!left || !/context was destroyed|navigation/i.test(e.message)) throw e; }
  }
} finally {
  await browser?.close();
}

async function shoot() {
  const { w, h } = job.viewport;
  const phone = w <= 700;
  const page = await browser.newPage({
    viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone, bypassCSP: true, reducedMotion: 'reduce', locale: job.locale,
  });
  await page.goto(job.url, { waitUntil: 'load', timeout: 60000 });
  await page.waitForFunction(look, { items: job.items, read: false }, { timeout: 4000 }).catch(() => {});
  await page.evaluate(quiet);
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.evaluate(settle);
  await page.evaluate(look, { items: job.items, read: true }); // 먼저 대상이 보이게 내린 뒤
  await page.evaluate(quiet);
  await page.evaluate(settle);
  const items = await page.evaluate(look, { items: job.items, read: true }); // 멈춘 화면에서 읽는다
  await page.screenshot({ path: job.out, animations: 'disabled' });
  answer({ items });
}
