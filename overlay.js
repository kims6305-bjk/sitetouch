// 화면 수정기 편집 화면. 편집 주소의 HTML 맨 앞에 끼워져 사이트 위에 뜬다.
(() => {
  'use strict';
  // React가 서버 HTML과 비교하기 전에 흔적을 지운다. 화면은 페이지가 다 뜬 뒤에 붙인다.
  document.currentScript?.remove();
  if (window.top !== window || window.__screenEdit) return;
  window.__screenEdit = true;

  const KEY = '__screenEdit';
  const request = window.fetch.bind(window);
  const mouse = matchMedia('(hover: hover) and (pointer: fine)');
  const phone = matchMedia('(max-width: 700px)');
  const here = () => location.pathname + location.search;
  const copy = (v) => JSON.parse(JSON.stringify(v));
  const squash = (s) => s.replace(/\s+/g, ' ').trim();
  const cut = (s, n) => Array.from(s).slice(0, n).join('');

  // 아래 세 자리는 server.py가 채운다. 문장은 모두 server.py의 TEXT 표에 있다.
  const TEXT = TEXT_TABLE;
  const APP = APP_NAME;
  let lang = 'PAGE_LANG';
  function t(key, args = {}) {
    const v = { ...args, s: args.n === 1 ? '' : 's' };
    return (TEXT[`ui.${key}`] || [key, key])[lang === 'en' ? 1 : 0].replace(/\{(\w+)\}/g, (m, k) => (k in v ? String(v[k]) : m));
  }
  const TAGS = {
    a: 'link', button: 'button', img: 'image', svg: 'icon', p: 'text', span: 'text', strong: 'text', em: 'text', b: 'text', li: 'list_item', ul: 'list', ol: 'list',
    input: 'input', textarea: 'input', nav: 'menu', header: 'header', footer: 'footer', video: 'video', table: 'table', td: 'cell', th: 'cell', label: 'label',
  };
  const tagName = (tag) => t(`tag_${/^h[1-6]$/.test(tag) ? 'heading' : TAGS[tag] || 'box'}`);

  // ------------------------------------------------------------ 상태
  // changes: 시험 변경(요소마다 하나), sent: 보낸 요청과 그때의 변경 사본
  const empty = () => ({ on: false, side: 'right', folded: false, changes: [], sent: [], flash: '' });
  const load = () => {
    try { return { ...empty(), ...JSON.parse(localStorage.getItem(KEY)) }; } catch { return empty(); }
  };
  let state = load();
  let undoStack = [];
  let redoStack = [];
  let lastEdit = { what: '', at: 0 };
  let comparing = false; // 고치기 전 모습을 보는 중
  let selected = null; // {el, selector}
  let saving = false;

  function store() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { toast(t('no_storage')); }
  }

  /** 시험 변경을 바꾸는 유일한 길. 같은 값을 이어서 만지면 되돌리기 한 번으로 묶는다. */
  function change(what, work) {
    const before = copy(state.changes);
    comparing = false;
    work();
    state.changes = state.changes.filter((c) => !isEmpty(c));
    const now = Date.now();
    if (what !== lastEdit.what || now - lastEdit.at > 1000) undoStack = [...undoStack.slice(-99), before];
    lastEdit = { what, at: now };
    redoStack = [];
    store();
    apply();
    sync();
  }

  function travel(from, to) {
    if (!from.length) return;
    to.push(copy(state.changes));
    state.changes = from.pop();
    lastEdit = { what: '', at: 0 };
    comparing = false;
    store();
    apply();
    sync();
  }
  const undo = () => travel(undoStack, redoStack);
  const redo = () => travel(redoStack, undoStack);

  const isEmpty = (c) => !Object.keys(c.styles).length && !c.textChange && !c.moved && !c.notes.length;
  const mine = () => state.changes.filter((c) => c.path === here());

  /** 변경에서 이미 보낸 부분을 뺀 나머지. 다 빠지면 null. */
  function minus(c, sentList) {
    const left = copy(c);
    for (const snap of sentList.flatMap((s) => s.items).filter((i) => i.id === c.id)) {
      for (const [name, v] of Object.entries(snap.styles)) if (left.styles[name]?.after === v.after) delete left.styles[name];
      if (snap.textChange && left.textChange?.after === snap.textChange.after) left.textChange = null;
      if (snap.moved && left.moved?.x === snap.moved.x && left.moved.y === snap.moved.y) left.moved = null;
      left.notes = left.notes.filter((n) => !snap.notes.some((m) => m.id === n.id && m.text === n.text));
    }
    return isEmpty(left) ? null : left;
  }
  const unsent = () => mine().map((c) => minus(c, state.sent)).filter(Boolean);
  // 코드는 이미 고쳐졌고 눈으로 볼 일만 남은 요청은 시험 모습을 걷어 실제 화면을 보여준다
  const lifted = () => state.sent.filter((s) => s.status === 'needs_check' && ['look', 'unchecked'].includes(s.verdict));

  /** 끝난 요청의 시험 변경만 걷는다. 보낸 뒤 새로 바꾼 값은 남긴다. */
  function settle(done) {
    state.sent = state.sent.filter((s) => s !== done);
    state.changes = state.changes.map((c) => {
      const left = minus(c, [done]);
      const snap = done.items.find((i) => i.id === c.id);
      if (left?.steps) left.steps = left.steps.map((s) => ({ ...s, alt: renamed(s, done.items) }));
      if (!left || !snap) return left;
      for (const [name, v] of Object.entries(snap.styles)) if (left.styles[name]) left.styles[name].before = v.after;
      if (snap.textChange) {
        left.text = cut(squash(snap.textChange.after), 80);
        if (left.textChange) left.textChange.before = snap.textChange.after;
      }
      if (snap.moved && left.moved) { left.moved.x -= snap.moved.x; left.moved.y -= snap.moved.y; }
      return left;
    }).filter(Boolean);
    undoStack = [];
    redoStack = [];
  }

  // ------------------------------------------------------------ 요소 찾기
  const quoteAttr = (v) => `"${v.replace(/["\\\n\r\f]/g, (c) => `\\${c.charCodeAt(0).toString(16)} `)}"`;
  const classOf = (el) => el.getAttribute('class');
  const shapeSelector = (tag, cls) => CSS.escape(tag) + (cls === null ? ':not([class])' : `[class=${quoteAttr(cls)}]`);
  const sameShape = (el) => [...document.querySelectorAll(shapeSelector(el.localName, classOf(el)))].filter((e) => e !== host);

  function selectorOf(el) {
    const parts = [];
    for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
      if (e === document.body) { parts.unshift('body'); break; }
      if (e.id && !/[:«»]|\d{3}/.test(e.id) && document.querySelectorAll(`#${CSS.escape(e.id)}`).length === 1) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      const alike = e.parentElement ? [...e.parentElement.children].filter((x) => x.localName === e.localName) : [e];
      parts.unshift(CSS.escape(e.localName) + (alike.length > 1 ? `:nth-of-type(${alike.indexOf(e) + 1})` : ''));
    }
    return parts.join(' > ');
  }
  function resolve(selector, tag) {
    let el = null;
    try { el = document.querySelector(selector); } catch { /* 저장된 값이 깨졌으면 없는 셈 */ }
    return el && (!tag || el.localName === tag) ? el : null;
  }
  const changeOf = (el) => mine().find((c) => resolve(c.selector, c.tag) === el)
    || mine().find((c) => c.scope === 'all' && c.tag === el.localName && c.cls === classOf(el));

  /** React 개발 모드면 가까운 컴포넌트 이름들. */
  function components(el) {
    const names = [];
    const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
    const add = (n) => { if (typeof n === 'string' && /^[A-Z]\w*$/.test(n) && !names.includes(n)) names.push(cut(n, 100)); };
    for (let f = key && el[key]; f && names.length < 5; f = f.return) {
      if (!('_debugOwner' in f)) return [];
      const t = f.type?.render || f.type?.type || f.type;
      if (typeof t === 'function') add(t.displayName || t.name);
      if (Array.isArray(f._debugInfo)) f._debugInfo.forEach((i) => add(i.name));
    }
    return names.slice(0, 5);
  }

  const isTextOnly = (el) => el.childNodes.length > 0 && [...el.childNodes].every((n) => n.nodeType === 3 || n.nodeType === 8 || n === host)
    && squash(el.textContent) !== '' && el.textContent.length <= 4000 && !['textarea', 'script', 'style'].includes(el.localName);

  const canWrite = (el) => isTextOnly(el) || !!changeOf(el)?.textChange; // 글을 다 지운 순간에도 이어서 쓸 수 있게

  // ------------------------------------------------------------ 이 화면까지 누른 순서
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

  const MOST = 20; // server.py와 같은 상한. 넘으면 더 기억하지 않고, 안 열린 화면은 확인 필요가 된다
  let trail = []; // 새로 열면 비는 것이 맞아서 저장하지 않는다. {step, before: 누르기 전 화면}
  let trailPath = here();
  let pressing = null; // 손가락을 댄 순간의 모습. 누르는 동안 글자가 바뀌어도 처음 것을 적는다

  /** 지금 보이는 것들을 숫자 하나로. 글은 남기지 않는다. ponytail: 시계처럼 저절로 바뀌는 글이 있으면 순서가 줄지 않는다 */
  function sight() {
    let sum = 0;
    for (const el of document.body?.querySelectorAll('*') || []) {
      if (el === host || !seen(el)) continue;
      const about = [...el.attributes].filter((a) => a.name !== 'value' && !/^(false|closed)$/.test(a.value) && (a.value || !/^(class|style)$/.test(a.name))).map((a) => a.name + a.value);
      const text = el.localName + about + [...el.childNodes].map((n) => (n.nodeType === 3 ? n.nodeValue : '')).join('');
      for (let i = 0; i < text.length; i += 1) sum = (Math.imul(sum, 31) + text.charCodeAt(i)) | 0;
    }
    return sum;
  }
  const seen = (el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && r.right > 0 && r.left < innerWidth && r.bottom + scrollY > 0 && el.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) !== false;
  };

  /** 지금 화면까지의 순서. 앞에서 본 화면으로 돌아왔으면 그 사이에 누른 것은 뺀다. */
  function steps(now = sight()) {
    if (trailPath !== here()) { trailPath = here(); trail = []; }
    const back = trail.findIndex((s) => s.before === now);
    if (back >= 0) trail = trail.slice(0, back);
    return trail.map((s) => s.step);
  }

  function describe(target) {
    const el = pressed(target);
    const text = clip(said(el));
    const label = labelOf(el);
    const selector = selectorOf(el);
    const typed = [...document.querySelectorAll('input, textarea')].filter(typing).map((i) => squash(i.value)).filter((v) => v.length > 1);
    if (!selector || selector.length > 2000 || unsafe(el)) return null;
    if (el.querySelector('[contenteditable]') || typed.some((v) => `${squash(said(el))} ${label}`.includes(v))) return null; // 입력한 글이 섞인 것
    const step = { selector, tag: el.localName, text, alt: '', label, cls: shapeOf(el) };
    step.same = [...document.getElementsByTagName(step.tag)].filter((e) => alike(e, step)).length;
    return { el, step, before: sight() };
  }
  function remember(e) {
    const { target } = e;
    if (!e.isTrusted || e.button || e.composedPath()[0] !== target || target.nodeType !== 1) return; // 프로그램이 만든 클릭과 안을 볼 수 없는 부품은 뺀다
    const now = pressing?.el === pressed(target) ? pressing : describe(target);
    pressing = null;
    if (!now) return;
    steps(now.before);
    if (trail.length < MOST) trail.push(now);
  }

  /** 이 도구로 그 단추의 글을 바꿨으면 다른 쪽 이름. ponytail: 저장하고 또 바꾼 단추는 한 번 치만 안다 */
  function renamed(step, list) {
    for (const c of list.filter((x) => x.textChange)) {
      const inside = resolve(c.selector, c.tag);
      if (c.selector !== step.selector && !c.selector.startsWith(`${step.selector} > `) && !(inside && resolve(step.selector, step.tag)?.contains(inside))) continue;
      const names = [squash(c.textChange.before), squash(c.textChange.after)].sort((a, b) => b.length - a.length);
      const at = names.findIndex((n) => n && step.text.includes(n));
      const alt = at < 0 ? '' : clip(step.text.replace(names[at], () => names[1 - at]));
      if (alt && !risky(alt)) return alt;
    }
    return step.alt;
  }

  // ------------------------------------------------------------ 시험 모습 입히기
  // 요소의 style을 건드리지 않고 문서 스타일시트로 입힌다. 요소를 다시 그려도 그대로 입혀지고 CSP에도 걸리지 않는다.
  const trial = new CSSStyleSheet();
  const still = new CSSStyleSheet(); // 값을 읽는 동안 서서히 바뀌는 효과를 끈다
  const chrome = new CSSStyleSheet(); // 편집 중에만 필요한 페이지 규칙
  still.replaceSync('*, *::before, *::after { transition: none !important }');
  still.disabled = true;
  const keepSheets = () => {
    const now = document.adoptedStyleSheets;
    if (![trial, still, chrome].every((s) => now.includes(s))) {
      document.adoptedStyleSheets = [...now.filter((s) => ![trial, still, chrome].includes(s)), trial, still, chrome];
    }
  };
  const boost = (n) => ':not(#__screen_edit)'.repeat(n); // 사이트 규칙보다 앞서게

  function rule(c) {
    const lines = Object.entries(c.styles).map(([name, v]) => `${name}: ${v.set} !important`);
    if (c.moved) {
      const { x, y, base, inline } = c.moved;
      const [bx, by = '0px'] = base === 'none' ? ['0px'] : base.split(' ');
      lines.push(inline ? `position: relative !important; left: ${x}px !important; top: ${y}px !important`
        : `translate: calc(${bx} + ${x}px) calc(${by} + ${y}px) !important`);
    }
    if (!lines.length) return '';
    const where = c.scope === 'all' ? shapeSelector(c.tag, c.cls) + boost(3) : c.selector + boost(4);
    return `${where} { transition: none !important; ${lines.join('; ')} }`;
  }

  const written = new Map(); // 글을 바꿔 둔 요소 → {after, nodes: 원래 글}
  function putText(el, text) {
    const nodes = [...el.childNodes].filter((n) => n.nodeType === 3);
    const all = nodes.map((n) => n.nodeValue);
    const [, head, tail] = el.textContent.match(/^(\s*)[^]*?(\s*)$/);
    written.set(el, { after: text, nodes: nodes.map((n, i) => [n, all[i]]) });
    nodes.forEach((n, i) => { n.nodeValue = i ? '' : head + text + tail; }); // 노드는 그대로 두고 글만 바꿔야 React가 놀라지 않는다
  }
  function takeBack(el) {
    const { after, nodes } = written.get(el);
    if (el.textContent.trim() === after) nodes.forEach(([n, v]) => { n.nodeValue = v; });
    written.delete(el);
  }

  function apply() {
    keepSheets();
    const off = lifted();
    const active = comparing ? [] : mine().map((c) => minus(c, off)).filter(Boolean);
    const css = active.map(rule).join('\n');
    if (css !== apply.css) { trial.replaceSync(css); apply.css = css; }
    const wanted = new Map();
    for (const c of active) {
      const el = c.textChange && resolve(c.selector, c.tag);
      if (el) wanted.set(el, c.textChange);
    }
    for (const el of [...written.keys()]) if (!el.isConnected || wanted.get(el)?.after !== written.get(el).after) takeBack(el);
    for (const [el, { before, after }] of wanted) {
      if (isTextOnly(el) && el.textContent.trim() === before && before !== after) putText(el, after);
    }
  }

  const paint = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  function rgb(value) { // oklch 같은 표기도 rgb로
    paint.clearRect(0, 0, 1, 1);
    paint.fillStyle = value;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = paint.getImageData(0, 0, 1, 1).data;
    return a === 255 ? `rgb(${r}, ${g}, ${b})` : `rgba(${r}, ${g}, ${b}, ${+(a / 255).toFixed(3)})`;
  }
  const FIRST = { 'border-width': 'border-top-width', 'border-color': 'border-top-color', 'border-style': 'border-top-style' };
  const tidy = (value) => value.split(' / ')[0].replace(/-?\d*\.?\d+(e[+-]?\d+)?/g, (n) => String(+Math.max(-9999, Math.min(9999, +n)).toFixed(2)));
  function read(el, name) {
    const value = getComputedStyle(el).getPropertyValue(FIRST[name] || name);
    if (name.includes('color')) return rgb(value);
    const text = tidy(value).replace('-webkit-', '');
    return text.includes('calc') ? '0px' : text;
  }
  /** 시험 변경을 잠깐 걷고 읽은 원래 값. */
  function original(el, name) {
    const known = changeOf(el)?.styles[name];
    if (known) return known.before;
    still.disabled = false;
    trial.disabled = true;
    const value = read(el, name);
    trial.disabled = false;
    read(el, name);
    still.disabled = true;
    return value;
  }

  function ensure(el) {
    let c = changeOf(el);
    const way = selected?.el === el && selected.steps;
    if (c && way) c.steps = way;
    if (!c) {
      c = {
        id: Math.random().toString(36).slice(2), path: here(), selector: selectorOf(el), tag: el.localName, cls: classOf(el), classes: [...el.classList],
        component: components(el), text: cut(squash(el.textContent), 80), scope: 'one', count: sameShape(el).length, styles: {}, textChange: null, moved: null, notes: [],
        steps: way || steps(),
      };
      state.changes.push(c);
    }
    return c;
  }

  /** 값 바꾸기. 실제로 그 값이 먹었는지 다시 읽어 적는다. */
  function setStyles(pairs, what) {
    const el = selected?.el;
    if (!el) return;
    const names = Object.keys(pairs);
    if (!names.every((n) => CSS.supports(n, pairs[n]) && !/[;{}!]/.test(pairs[n]))) { toast(t('bad_value')); sync(); return; }
    change(what || `${selectorOf(el)} ${names}`, () => {
      if (pairs['border-width'] && parseFloat(pairs['border-width']) > 0 && /none|hidden/.test(read(el, 'border-style'))) pairs['border-style'] = 'solid';
      const before = Object.fromEntries(Object.keys(pairs).map((n) => [n, original(el, n)]));
      const c = ensure(el);
      for (const [n, v] of Object.entries(pairs)) c.styles[n] = { before: before[n], after: v, set: v };
      apply();
      let stuck = false;
      for (const n of Object.keys(pairs)) {
        const after = read(el, n);
        if (after === before[n]) { delete c.styles[n]; stuck ||= names.includes(n) && rgbSafe(n, pairs[n]) !== before[n]; } else c.styles[n].after = after;
      }
      if (stuck) toast(t('stuck'));
    });
  }
  const rgbSafe = (name, v) => (name.includes('color') ? rgb(v) : tidy(v));

  function setText(text) {
    const el = selected?.el;
    if (!el || !canWrite(el)) return;
    change(`text ${selectorOf(el)}`, () => {
      const c = ensure(el);
      const before = c.textChange?.before ?? el.textContent.trim();
      c.textChange = text === before || text === squash(before) ? null : { before, after: text };
    });
  }

  // ------------------------------------------------------------ 저장과 진행 상태
  const toItem = (c) => ({
    selector: c.selector, tag: c.tag, classes: c.classes, component: c.component, text: c.text, scope: c.scope, count: Math.max(1, c.count),
    styles: Object.fromEntries(Object.entries(c.styles).map(([n, v]) => [n, { before: v.before, after: v.after }])),
    textChange: c.textChange, moved: c.moved && { x: c.moved.x, y: c.moved.y }, notes: c.notes.map((n) => n.text),
    steps: (c.steps || []).map((s) => ({ ...s, alt: renamed(s, mine()) })),
  });
  const wellFormed = (k, v) => (typeof v === 'string' && v.toWellFormed ? v.toWellFormed() : v);

  async function call(url, body) {
    const answer = await request(url, body && {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Screen-Edit': '1' }, body: JSON.stringify(body, wellFormed),
    });
    const value = await answer.json().catch(() => ({}));
    if (!answer.ok) throw Error(value.error || t('no_answer'));
    return value;
  }

  const draft = () => root.querySelector('[data-note]')?.value.trim(); // 붙이기를 안 누른 메모

  async function save() {
    const items = unsent();
    if (saving || !items.length) return;
    if (items.some((c) => c.textChange && !c.textChange.after.trim())) { toast(t('empty_words')); return; }
    saving = true;
    sync();
    try {
      const path = here();
      const { requests } = await call('/__edit/save', { path, viewport: { w: innerWidth, h: innerHeight }, items: items.map(toItem) });
      state.sent.push(...requests.map((r) => ({
        id: r.id, path, kind: r.kind, status: 'queued', label: t(r.kind === 'direct' ? 'saving_now' : 'sending_now'), message: '', prompt: '', verdict: '',
        items: r.items.map((i) => items[i]),
      })));
      lastEdit = { what: '', at: 0 };
      store();
    } catch (e) {
      toast(t('save_failed', { why: e instanceof TypeError ? t('offline') : e.message }));
    }
    saving = false;
    sync();
    watchSoon(300);
  }

  let watchTimer;
  const watchSoon = (ms) => { clearTimeout(watchTimer); watchTimer = setTimeout(watch, ms); };
  async function watch() {
    if (!state.sent.length) return;
    let real = false;
    try {
      const { requests } = await call(`/__edit/state?ids=${state.sent.map((s) => s.id).join(',')}`);
      for (const s of [...state.sent]) {
        const now = requests.find((r) => r.id === s.id);
        const status = now ? now.status : 'cancelled';
        if (status === 'done' || status === 'reverted') {
          settle(s);
          state.flash = now.label;
          real = true;
        } else if (status === 'cancelled') {
          state.sent = state.sent.filter((x) => x !== s);
          toast(t('cancelled'));
        } else if (s.status !== status || ['message', 'label', 'prompt'].some((k) => s[k] !== now[k])) {
          real ||= status === 'needs_check';
          Object.assign(s, { status, label: now.label, message: now.message, prompt: now.prompt, verdict: now.verdict });
        }
      }
      store();
      if (!real || busy()) { apply(); sync(); }
    } catch { /* 잠깐 끊긴 것. 다음에 다시 본다 */ }
    if (real) showReal();
    watchSoon(document.hidden ? 8000 : 2000);
  }
  let halfTyped = false; // 숫자·색 칸에 쓰다 만 값이 있는지
  const busy = () => !!drag || halfTyped || root?.activeElement?.localName === 'textarea';
  function showReal() { // 글을 쓰는 중이면 새로고침으로 끊지 않는다
    if (busy()) toast(t('reload_hint', { what: state.flash || t('code_changed') }), [t('reload'), () => location.reload()]);
    else {
      if (selected) state.again = [selected.selector, selected.el.localName]; // 보던 요소를 이어서 보게
      store();
      location.reload();
    }
  }

  // ------------------------------------------------------------ 화면 만들기
  let host; let root; let panel; let box; let hoverBox; let toastBox; let opener;
  let fields = []; // 선택이 바뀌지 않는 동안 값만 갱신하는 함수들
  let tab = 'text';
  let view = 'edit'; // edit | list
  let wide = {}; // 여백을 네 방향으로 펼쳤는지

  function h(tag, props, ...kids) {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (k === 'class') e.className = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (k === 'label') { e.setAttribute('aria-label', v); if (tag === 'button') e.title = v; } else if (typeof v === 'boolean') e[k] = v;
      else e.setAttribute(k, v);
    }
    e.append(...kids.flat(Infinity).filter((k) => k !== null && k !== undefined && k !== false));
    return e;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function icon(d) {
    const svg = document.createElementNS(NS, 'svg');
    const path = document.createElementNS(NS, 'path');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    path.setAttribute('d', d);
    svg.append(path);
    return svg;
  }
  const ICONS = {
    undo: 'M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-3', redo: 'M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h3', fold: 'M6 9l6 6 6-6', unfold: 'M6 15l6-6 6 6',
    side: 'M4 5h16v14H4zM9 5v14', close: 'M6 6l12 12M18 6L6 18', up: 'M12 19V5M6 11l6-6 6 6', pen: 'M4 20l4-1L19 8l-3-3L5 16zM14 7l3 3',
  };

  let toastTimer;
  function toast(words, action) {
    if (!toastBox) return;
    toastBox.replaceChildren(h('span', {}, words), action ? h('button', { onclick: action[1] }, action[0]) : '');
    toastBox.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toastBox.hidden = true; }, action ? 15000 : 4500);
  }

  /** 숫자 칸: − 입력 +. names가 여럿이면 함께 바꾼다. */
  function number(label, names, { step = 1, min = -Infinity, max = Infinity, unit = 'px', auto } = {}) {
    const el = selected.el;
    const scale = unit === '%' ? 100 : 1;
    const current = (n) => {
      const v = read(el, n);
      if (v === 'normal') return auto ? auto() : 0;
      return +(parseFloat(v) * scale).toFixed(2);
    };
    const put = (get) => setStyles(Object.fromEntries(names.map((n) => {
      const v = +Math.max(min, Math.min(max, get(n))).toFixed(2);
      return [n, unit === '%' ? String(+(v / 100).toFixed(4)) : v + unit];
    })));
    const typed = () => {
      const v = parseFloat(input.value.replace(',', '.'));
      if (Number.isFinite(v)) { if (names.some((n) => current(n) !== v)) put(() => v); } else fill();
    };
    const input = h('input', {
      type: 'text', inputmode: 'decimal', autocomplete: 'off', label: unit ? `${label} (${unit})` : label, onchange: typed,
      onkeydown: (e) => {
        if (e.isComposing || e.keyCode === 229) return;
        if (e.key === 'Enter') typed();
        if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); const by = e.key === 'ArrowUp' ? step : -step; put((n) => current(n) + by); fill(); }
      },
    });
    const fill = () => {
      const all = names.map(current);
      const none = all.some(Number.isNaN);
      const mixed = new Set(all).size > 1;
      input.value = none || mixed ? '' : String(all[0]);
      input.placeholder = none ? t('auto') : mixed ? t('mixed') : '';
      line.classList.toggle('changed', names.some((n) => changeOf(el)?.styles[n]));
      for (const b of line.querySelectorAll('button, input')) b.disabled = none;
    };
    const line = h('div', { class: 'field' }, h('span', { class: 'name' }, label), h('div', { class: 'step' },
      h('button', { label: t('less', { name: label }), onclick: () => put((n) => current(n) - step) }, '−'), input,
      h('button', { label: t('more', { name: label }), onclick: () => put((n) => current(n) + step) }, '+')));
    fields.push(() => { if (root.activeElement !== input) fill(); });
    fill();
    return line;
  }

  const hex = (v) => `#${v.match(/[\d.]+/g).slice(0, 3).map((n) => (+n).toString(16).padStart(2, '0')).join('')}`;
  const isClear = (v) => /, 0\)$/.test(v) && v.startsWith('rgba');
  function color(name) {
    const el = selected.el;
    const label = t(name);
    const picker = h('input', { type: 'color', label: t('pick', { name: label }), oninput: () => setStyles({ [name]: picker.value }) });
    const typed = () => { const v = input.value.trim(); if (v && v !== shown()) { setStyles({ [name]: v === t('none') ? 'transparent' : v }); input.value = shown(); } };
    const input = h('input', {
      type: 'text', autocomplete: 'off', spellcheck: 'false', label: t('type', { name: label }), onchange: typed,
      onkeydown: (e) => { if (e.key === 'Enter' && !e.isComposing && e.keyCode !== 229) typed(); },
    });
    const shown = () => { const v = read(el, name); return isClear(v) ? t('none') : v.startsWith('rgba') ? v : hex(v); };
    const fill = () => {
      picker.value = hex(read(el, name));
      picker.classList.toggle('clear', isClear(read(el, name)));
      if (root.activeElement !== input) input.value = shown();
      line.classList.toggle('changed', !!changeOf(el)?.styles[name]);
    };
    const line = h('div', { class: 'field' }, h('span', { class: 'name' }, label), h('div', { class: 'step color' }, picker, input));
    fields.push(fill);
    fill();
    return line;
  }

  function choices(label, options, get, set) {
    const buttons = options.map(([value, text]) => h('button', { onclick: () => set(value) }, text));
    const fill = () => buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(options[i][0] === get())));
    fields.push(fill);
    fill();
    return h('div', { class: 'choices', role: 'group', 'aria-label': label }, buttons);
  }

  function spacing(kind, min) {
    const more = h('button', {
      class: 'link', 'aria-expanded': String(!!wide[kind]), onclick: () => { wide[kind] = !wide[kind]; build(); },
    }, t(wide[kind] ? 'merge' : 'sides'));
    const cells = wide[kind] ? [['top', ['top']], ['bottom', ['bottom']], ['left', ['left']], ['right', ['right']]] : [['y', ['top', 'bottom']], ['x', ['left', 'right']]];
    return [h('div', { class: 'sub' }, h('span', {}, t(kind)), more),
      h('div', { class: 'grid' }, cells.map(([name, sides]) => number(t(`${kind}-${name}`), sides.map((s) => `${kind}-${s}`), { step: 2, min })))];
  }

  function textEditor() {
    const el = selected.el;
    if (!canWrite(el)) return h('p', { class: 'hint' }, t('words_inside'));
    const input = h('textarea', {
      rows: '2', label: t('words'), oninput: () => setText(input.value),
      onkeydown: (e) => { // 한글 조합 중 Enter는 글자를 끝내는 키일 뿐이다
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229) { e.preventDefault(); input.blur(); }
      },
    });
    const fill = () => { if (root.activeElement !== input) input.value = changeOf(el)?.textChange?.after ?? squash(el.textContent); };
    fields.push(fill);
    fill();
    return h('div', { class: 'field' }, h('span', { class: 'name' }, t('words')), input);
  }

  function noteEditor() {
    const el = selected.el;
    let editing = null;
    const add = () => {
      const text = input.value.trim();
      if (!text) return;
      const id = editing;
      editing = null;
      input.value = '';
      change(`note ${Date.now()}`, () => {
        const c = ensure(el);
        const old = c.notes.find((n) => n.id === id);
        if (old) old.text = text; else c.notes.push({ id: Math.random().toString(36).slice(2), text });
      });
    };
    const input = h('textarea', {
      rows: '2', maxlength: '2000', label: t('note'), placeholder: t('note_example'), 'data-note': '', onblur: add, oninput: sync,
      onkeydown: (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && mouse.matches) { e.preventDefault(); add(); } },
    });
    const list = h('div', { class: 'notes' });
    const button = h('button', { onclick: add });
    const fill = () => {
      const notes = changeOf(el)?.notes || [];
      button.textContent = t(editing ? 'note_save' : 'note_add');
      list.replaceChildren(...notes.map((n) => h('div', { class: 'note' }, h('p', {}, n.text),
        h('button', { class: 'link', onclick: () => { editing = n.id; input.value = n.text; fill(); input.focus(); } }, t('note_edit')),
        h('button', {
          class: 'link danger',
          onclick: () => {
            if (editing === n.id) { editing = null; input.value = ''; }
            change('note delete', () => { const c = ensure(el); c.notes = c.notes.filter((x) => x.id !== n.id); });
          },
        }, t('delete')))));
    };
    fields.push(fill);
    fill();
    return [list, input, button];
  }

  function editor() {
    if (!selected) {
      return [h('div', { class: 'empty' }, h('strong', {}, t('start')), h('p', {}, t(mouse.matches ? 'start_mouse' : 'start_touch')))];
    }
    const { el } = selected;
    const layout = getComputedStyle(el).display;
    const count = sameShape(el).length;
    const sections = {
      text: () => [
        textEditor(),
        h('div', { class: 'grid' }, number(t('font-size'), ['font-size'], { min: 1, max: 400 }),
          number(t('font-weight'), ['font-weight'], { step: 100, min: 100, max: 900, unit: '' }),
          number(t('line-height'), ['line-height'], { min: 1, auto: () => Math.round(parseFloat(read(el, 'font-size')) * 1.3) }),
          number(t('letter-spacing'), ['letter-spacing'], { step: 0.5 })),
        choices(t('text-align'), ['left', 'center', 'right'].map((v) => [v, t(v)]), () => read(el, 'text-align').replace('start', 'left').replace('end', 'right'),
          (v) => setStyles({ 'text-align': v }))],
      color: () => [h('div', { class: 'grid' }, color('color'), color('background-color'), color('border-color'),
        number(t('opacity'), ['opacity'], { step: 5, min: 0, max: 100, unit: '%' }))],
      space: () => [spacing('padding', 0), spacing('margin'),
        /flex|grid/.test(layout) && h('div', { class: 'grid' }, number(t('gap'), ['gap'], { step: 2, min: 0 }))],
      shape: () => [h('div', { class: 'grid' }, number(t('width'), ['width'], { step: 4, min: 0 }), number(t('height'), ['height'], { step: 4, min: 0 }),
        number(t('border-radius'), ['border-radius'], { step: 2, min: 0 }), number(t('border-width'), ['border-width'], { min: 0 }))],
      note: noteEditor,
    };
    const name = h('div', { class: 'who' }, h('strong', {}, tagName(el.localName)), h('span', {}, cut(squash(el.textContent), 40) || el.localName));
    const reset = h('button', { onclick: () => { change('reset', () => { const c = changeOf(el); state.changes = state.changes.filter((x) => x !== c); }); build(); } }, t('reset'));
    fields.push(() => { reset.disabled = !changeOf(el); });
    reset.disabled = !changeOf(el);
    return [
      h('div', { class: 'target' }, name, h('button', { class: 'icon', label: t('deselect'), onclick: () => select(null) }, icon(ICONS.close)),
        h('button', { onclick: outer, disabled: el === document.body }, icon(ICONS.up), t('parent')), reset),
      count > 1 && choices(t('scope'), [['one', t('scope_one')], ['all', t('scope_all', { n: count })]], () => changeOf(el)?.scope || selected.scope || 'one', setScope),
      h('div', { class: 'tabs', role: 'tablist' }, Object.keys(sections).map((k) => h('button', {
        role: 'tab', 'aria-selected': String(k === tab), onclick: () => { tab = k; build(); },
      }, t(`tab_${k}`)))),
      Object.entries(sections).map(([k, make]) => h('section', { class: k === tab ? 'now' : '', 'aria-label': t(`tab_${k}`) }, h('h3', {}, t(`tab_${k}`)), make())),
    ];
  }

  function setScope(scope) {
    selected.scope = scope;
    const { el } = selected;
    if (!changeOf(el)) { sync(); return; }
    change('scope', () => {
      const c = changeOf(el);
      if (scope === 'one' && resolve(c.selector, c.tag) !== el) { // 무리 중 다른 것을 보고 있었다면 그 요소로 옮긴다
        Object.assign(c, { selector: selectorOf(el), text: cut(squash(el.textContent), 80), textChange: null, steps: selected.steps || steps() });
      }
      Object.assign(c, { scope, count: sameShape(el).length });
    });
  }

  function changeList() {
    const list = mine();
    if (!list.length) return [h('div', { class: 'empty' }, h('strong', {}, t('empty')), h('p', {}, t('empty_more')))];
    const plain = (n, v) => (isClear(v) ? t('none') : v.startsWith('rgb(') ? hex(v) : n === 'opacity' ? `${Math.round(v * 100)}%`
      : TEXT[`ui.${v === 'start' ? 'left' : v}`] ? t(v === 'start' ? 'left' : v) : v);
    const line = (text, remove) => h('div', { class: 'line' }, h('span', {}, text), h('button', { class: 'icon', label: t('delete_one', { name: text }), onclick: remove }, icon(ICONS.close)));
    return list.map((c) => {
      const el = resolve(c.selector, c.tag);
      const drop = (work) => () => change('item delete', work);
      return h('div', { class: 'item' },
        h('div', { class: 'row between' },
          h('button', { class: 'link who', disabled: !el, onclick: () => { view = 'edit'; select(el); el.scrollIntoView({ block: 'center' }); } },
            h('strong', {}, tagName(c.tag)), h('span', {}, c.text || c.tag)),
          h('button', { class: 'link danger', onclick: drop(() => { state.changes = state.changes.filter((x) => x.id !== c.id); }) }, t('delete_all'))),
        h('p', { class: 'hint' }, [c.scope === 'all' && t('scope_all', { n: c.count }), !el && t('not_here'), !minus(c, state.sent) && t('sent')].filter(Boolean).join(' · ')),
        Object.entries(c.styles).map(([n, v]) => line(`${t(n)} ${plain(n, v.before)} → ${plain(n, v.after)}`, drop(() => { delete c.styles[n]; }))),
        c.textChange && line(t('words_line', { before: cut(squash(c.textChange.before), 60), after: cut(c.textChange.after, 60) }), drop(() => { c.textChange = null; })),
        c.moved && line(t('moved_line', { x: c.moved.x, y: c.moved.y }), drop(() => { c.moved = null; })),
        c.notes.map((n) => line(t('note_line', { text: n.text }), drop(() => { c.notes = c.notes.filter((x) => x !== n); }))));
    });
  }

  /** http 주소에서는 새 복사 기능이 막혀 있어서 예전 방식으로 한 번 더 해 본다. */
  async function copyText(text) {
    try { await navigator.clipboard.writeText(text); return true; } catch { /* 아래 방법으로 */ }
    const area = h('textarea', { class: 'copying', readonly: '' });
    area.value = text;
    root.append(area);
    area.select();
    area.setSelectionRange(0, text.length);
    let good = false;
    const put = (e) => { e.stopImmediatePropagation(); e.preventDefault(); e.clipboardData.setData('text/plain', text); }; // 사이트가 복사를 가로채지 못하게
    window.addEventListener('copy', put, true);
    try { good = document.execCommand('copy'); } catch { /* 못 하면 직접 고르게 */ }
    window.removeEventListener('copy', put, true);
    area.remove();
    return good;
  }

  function progress() {
    return state.sent.map((s) => {
      const act = (text, url) => h('button', {
        onclick: async ({ target }) => {
          target.disabled = true;
          try { await call(url, { id: s.id }); } catch (x) { toast(x.message); target.disabled = false; }
          watchSoon(0);
        },
      }, text);
      return h('div', { class: `sent ${s.status}` }, h('div', { class: 'row between' }, h('strong', {}, s.label),
        s.prompt && h('button', { class: 'main', onclick: async () => toast(t(await copyText(s.prompt) ? 'copied' : 'copy_failed')) }, t('copy'))),
      s.prompt && h('p', { class: 'prompt' }, s.prompt), s.message && h('p', {}, s.message),
        s.status === 'send_failed' && act(t('resend'), '/__edit/resend'), s.status === 'needs_check' && act(t('confirm'), '/__edit/confirm'));
    });
  }

  let parts;
  /** 패널 뼈대를 새로 그린다. 선택이나 보기가 바뀔 때만. */
  function build() {
    if (!root) return;
    fields = [];
    const keep = parts?.body.scrollTop || 0;
    const bar = (label, name, run) => h('button', { class: 'icon', label, onclick: run }, icon(ICONS[name]));
    parts = {
      undo: bar(t('undo'), 'undo', undo),
      redo: bar(t('redo'), 'redo', redo),
      compare: h('button', { class: 'small', onclick: () => { comparing = !comparing; apply(); sync(); } }),
      body: h('div', { class: 'body' }, view === 'edit' ? editor() : changeList()),
      sent: h('div', { class: 'progress', 'aria-live': 'polite' }),
      list: h('button', { onclick: () => { view = view === 'edit' ? 'list' : 'edit'; build(); } }),
      save: h('button', { class: 'main', onclick: save }),
      lang: h('button', { class: 'lang', label: t('lang_label'), onclick: switchLang }, t('lang')),
    };
    if (view === 'list') fields.push(() => parts.body.replaceChildren(...changeList()));
    panel.replaceChildren(
      h('header', {},
        h('button', { class: 'switch', role: 'switch', 'aria-checked': 'true', label: t('turn_off'), onclick: toggle }, h('i', {}), t('on')),
        h('span', { class: 'gap' }), parts.undo, parts.redo, parts.compare,
        h('button', { class: 'icon wide-only', label: t('side'), onclick: () => { state.side = state.side === 'right' ? 'left' : 'right'; store(); sync(); } }, icon(ICONS.side)),
        bar(t(state.folded ? 'unfold' : 'fold'), state.folded ? 'unfold' : 'fold', () => { state.folded = !state.folded; store(); build(); })),
      parts.body, parts.sent, h('footer', {}, parts.lang, parts.list, parts.save));
    parts.body.scrollTop = keep;
    sync();
  }

  function switchLang() { // 쿠키는 포트가 달라도 함께 쓰여서 목록 화면도 따라 바뀐다
    lang = lang === 'en' ? 'ko' : 'en';
    document.cookie = `screen_editor_lang=${lang}; path=/; max-age=31536000; samesite=lax`;
    nameOpener();
    build();
    watchSoon(0);
  }
  function nameOpener() {
    host.lang = lang;
    opener.title = t('turn_on');
    opener.setAttribute('aria-label', t('turn_on'));
  }

  /** 뼈대는 두고 값만 맞춘다. 쓰고 있는 입력칸은 건드리지 않는다. */
  function sync() {
    if (!root) return;
    host.style.setProperty('display', 'block', 'important');
    panel.hidden = !state.on;
    opener.hidden = state.on;
    panel.classList.toggle('left', state.side === 'left');
    panel.classList.toggle('folded', state.folded);
    fields.forEach((f) => f());
    const waiting = unsent().length;
    parts.undo.disabled = !undoStack.length;
    parts.redo.disabled = !redoStack.length;
    parts.compare.textContent = t(comparing ? 'see_after' : 'see_before');
    parts.compare.setAttribute('aria-pressed', String(comparing));
    parts.compare.disabled = !mine().length;
    parts.list.textContent = view === 'edit' ? t('changes', { n: mine().length }) : t('back');
    parts.save.textContent = saving ? t('sending') : waiting ? t('save_n', { n: waiting }) : t('save');
    parts.save.disabled = saving || !(waiting || draft());
    const cards = JSON.stringify([lang, state.sent.map((s) => [s.id, s.status, s.label, s.message, s.prompt])]);
    if (cards !== parts.cards) { parts.cards = cards; parts.sent.replaceChildren(...progress()); } // 문장을 고르는 중에 다시 그리면 풀린다
    opener.replaceChildren(icon(ICONS.pen), state.sent.length ? state.sent[state.sent.length - 1].label : t('open'));
    const extra = state.on && phone.matches ? `html::after { content: "" !important; display: block !important; height: ${panel.offsetHeight}px !important }` : '';
    const css = state.on ? `iframe { pointer-events: none !important } ${extra}` : ''; // 시트에 가린 맨 아래도 올려 볼 수 있게
    if (css !== sync.css) { chrome.replaceSync(css); sync.css = css; }
    place();
  }

  /** 선택 테두리를 요소 위치에 맞춘다. */
  function place() {
    if (!root) return;
    if (selected && !selected.el.isConnected) {
      const again = resolve(selected.selector, selected.el.localName);
      if (again) { selected.el = again; build(); return; }
    }
    const show = (b, el) => {
      b.hidden = !el || !state.on || !el.isConnected;
      if (b.hidden) return;
      const r = el.getBoundingClientRect();
      Object.assign(b.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    show(box, selected?.el);
    show(hoverBox, hovered !== selected?.el && !drag ? hovered : null);
    const v = window.visualViewport; // 폰 키보드가 올라오면 시트도 그 위로
    const lift = phone.matches && v && v.scale < 1.05 ? Math.max(0, innerHeight - v.height - v.offsetTop) : 0;
    panel.style.setProperty('--lift', `${Math.round(lift)}px`);
    panel.style.setProperty('--room', `${Math.round(lift ? v.height : innerHeight)}px`);
  }

  function select(el) {
    selected = el ? { el, selector: selectorOf(el), steps: seen(el) && steps() } : null; // 숨은 것을 목록에서 골랐으면 전에 적은 순서를 둔다
    hovered = null;
    if (el) view = 'edit';
    if (el && state.folded && phone.matches) state.folded = false;
    if (parts) parts.body.scrollTop = 0;
    build();
    if (el && phone.matches) { // 시트에 가리면 위로 올려 보이게
      const r = el.getBoundingClientRect();
      const top = panel.getBoundingClientRect().top;
      if (r.bottom > top - 8 && r.top > 60) {
        const y = Math.max(16, (top - r.height) / 2);
        const old = el.style.scrollMarginTop;
        el.style.scrollMarginTop = `${y}px`;
        el.scrollIntoView({ block: 'start', behavior: 'instant' });
        el.style.scrollMarginTop = old;
        if (!el.getAttribute('style')) el.removeAttribute('style');
        place();
      }
    }
  }
  function outer() {
    const up = selected?.el.parentElement;
    if (up && up !== document.documentElement) select(up);
  }
  function toggle() {
    state.on = !state.on;
    comparing = false;
    if (!state.on) { selected = null; hovered = null; }
    store();
    apply();
    build();
    (state.on ? panel.querySelector('.switch') : opener).focus({ preventScroll: true });
  }

  // ------------------------------------------------------------ 누르기·끌기·단축키
  let hovered = null;
  let press = null; // 누른 자리
  let drag = null; // {kind: 'move'|'size', ...}
  const ours = (e) => host && e.composedPath().includes(host);
  const active = () => state.on && root;

  function pick(x, y) {
    let el = document.elementFromPoint(x, y);
    if (el === host) return null;
    el = el?.closest('svg') || el;
    return el && el !== document.documentElement ? el : document.body;
  }

  function startDrag(kind, e) {
    const { el } = selected;
    const style = getComputedStyle(el);
    if (kind === 'size' && style.display === 'inline') { toast(t('inline')); return; }
    const old = changeOf(el)?.moved;
    drag = {
      kind, x: e.clientX, y: e.clientY, id: `drag ${Date.now()}`, width: parseFloat(style.width), height: parseFloat(style.height),
      moved: old || { x: 0, y: 0, base: style.translate, inline: style.display === 'inline' },
    };
  }
  function moveDrag(e) {
    const dx = Math.round(e.clientX - drag.x);
    const dy = Math.round(e.clientY - drag.y);
    lastEdit = { what: lastEdit.what, at: Date.now() }; // 한 번 끈 것은 되돌리기도 한 번
    if (drag.kind === 'size') {
      const { width, height } = drag;
      setStyles({ ...(dx && { width: `${Math.max(1, Math.round(width + dx))}px` }), ...(dy && { height: `${Math.max(1, Math.round(height + dy))}px` }) }, drag.id);
      return;
    }
    change(drag.id, () => {
      const x = drag.moved.x + dx;
      const y = drag.moved.y + dy;
      ensure(selected.el).moved = x || y ? { ...drag.moved, x, y } : null;
    });
  }

  const on = (names, run, options) => names.split(' ').forEach((n) => window.addEventListener(n, run, { capture: true, ...options }));
  const block = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };

  /** 이 도구를 누른 것을 사이트에 알리지 않는다. 바깥을 누르면 닫히는 팝업이 닫히지 않게. 우리 단추에는 사본을 건넨다. */
  function keep(e) {
    e.stopImmediatePropagation();
    const at = e.composedPath()[0];
    if (!e.isTrusted || !/^(pointerdown|mousedown|click)$/.test(e.type) || (e.type === 'click' && typing(at)) || at.type === 'color') return;
    const { detail, clientX, clientY, button, buttons } = e;
    if (!at.dispatchEvent(new e.constructor(e.type, { bubbles: true, cancelable: true, detail, clientX, clientY, button, buttons }))) e.preventDefault();
  }
  // 패널로 초점이 옮겨 온 것도 마찬가지다. 초점을 잃으면 닫히거나 도로 가져가는 팝업이 있다.
  on('focusin focusout focus blur', (e) => { if (host && (e.relatedTarget === host || (ours(e) && e.type.startsWith('focus')))) e.stopImmediatePropagation(); });
  on('contextmenu', (e) => { if (ours(e)) keep(e); });
  on('wheel touchmove touchcancel', (e) => { if (ours(e)) keep(e); }, { passive: true });

  // 켜져 있는 동안 사이트의 링크·버튼·입력은 동작하지 않는다. 손가락 스크롤은 막지 않는다.
  on('click dblclick auxclick mousedown mouseup submit dragstart', (e) => {
    if (ours(e)) keep(e);
    else if (active()) block(e);
    else if (e.type === 'click') remember(e);
  });
  on('touchstart touchend', (e) => { if (ours(e)) keep(e); else if (active()) e.stopImmediatePropagation(); }, { passive: true });
  on('pointerdown', (e) => {
    if (ours(e)) { keep(e); return; }
    if (!active()) { pressing = e.isTrusted && e.isPrimary && e.target.nodeType === 1 ? describe(e.target) : null; return; }
    e.stopImmediatePropagation();
    if (typing(root.activeElement)) root.activeElement.blur(); // 쓰던 값을 먼저 반영
    if (!e.isPrimary || e.button) return;
    press = { x: e.clientX, y: e.clientY, inside: e.pointerType === 'mouse' && selected && selected.el !== document.body && selected.el.contains(pick(e.clientX, e.clientY)) };
  });
  on('pointermove', (e) => {
    if (!active()) return;
    if (drag) { block(e); moveDrag(e); return; }
    if (ours(e)) { if (hovered) { hovered = null; place(); } return; }
    e.stopImmediatePropagation();
    if (press?.inside && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 4) { startDrag('move', { clientX: press.x, clientY: press.y }); press = null; return; }
    if (e.pointerType === 'mouse' && !e.buttons) { hovered = pick(e.clientX, e.clientY); place(); }
  });
  on('pointerup', (e) => {
    if (active() && drag) { block(e); drag = null; press = null; sync(); return; }
    if (ours(e)) { keep(e); return; }
    if (!active()) return;
    e.stopImmediatePropagation();
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) <= 8) { const el = pick(e.clientX, e.clientY); if (el) select(el); }
    press = null;
  });
  on('pointercancel', () => { press = null; drag = null; });
  on('scroll resize', () => place(), { passive: true });

  const typing = (el) => !!el && (el.isContentEditable || el.localName === 'textarea' || el.localName === 'select'
    || (el.localName === 'input' && !/^(button|checkbox|radio|color|range|submit|reset)$/.test(el.type)));

  on('keydown', (e) => {
    const target = e.composedPath()[0];
    if (!root || e.isComposing || e.keyCode === 229) return;
    if (typing(target)) {
      if (e.code === 'Escape' && ours(e)) { target.blur(); block(e); }
      return;
    }
    const plain = !e.altKey && !e.ctrlKey && !e.metaKey;
    const run = (work) => { block(e); work(); };
    if (e.code === 'KeyE' && e.altKey && !e.ctrlKey && !e.metaKey) run(toggle); // 글자가 아니라 키 자리로 봐서 한글 자판에서도 된다
    else if (!state.on) return;
    else if (e.code === 'Escape' && plain) run(() => { drag = null; select(null); });
    else if (e.code === 'KeyC' && plain && selected) run(openNote);
    else if (e.code === 'KeyZ' && (e.metaKey || e.ctrlKey) && !e.altKey) run(e.shiftKey ? redo : undo);
  });
  function openNote() {
    tab = 'note';
    view = 'edit';
    state.folded = false;
    build();
    panel.querySelector('[data-note]').focus();
  }

  // ------------------------------------------------------------ 모양
  const STYLE = `
:host { all: initial }
* { box-sizing: border-box; margin: 0 }
[hidden] { display: none !important }
.panel, .opener, .toast { font: 14px/1.45 -apple-system, "Apple SD Gothic Neo", "Noto Sans KR", Roboto, sans-serif; color: #1c2430; letter-spacing: 0; text-align: left;
  -webkit-text-size-adjust: 100%; word-break: keep-all; overflow-wrap: anywhere }
button, input, textarea { font: inherit; color: inherit; letter-spacing: inherit }
button { display: inline-flex; align-items: center; justify-content: center; gap: 6px; min-height: 34px; padding: 0 12px; border: 1px solid #d3d9e2; border-radius: 9px;
  background: #fff; font-weight: 600; cursor: pointer; touch-action: manipulation; -webkit-tap-highlight-color: transparent }
@media (hover: hover) { button:hover:not(:disabled) { background: #f0f3f8 } button.main:hover:not(:disabled) { background: #1d49b8 } }
button:disabled { opacity: .42; cursor: default }
button.main { background: #2457d6; border-color: #2457d6; color: #fff }
button.icon { width: 34px; padding: 0; border-color: transparent; background: none; flex: none }
button.link { border: 0; background: none; padding: 0 6px; color: #2457d6 }
button.danger { color: #b3261e }
button.small { padding: 0 8px; font-size: 13px; white-space: nowrap }
button[aria-pressed=true], .tabs button[aria-selected=true] { background: #e6eeff; border-color: #2457d6; color: #1a45b0 }
:focus-visible { outline: 3px solid #7ea6ff; outline-offset: 1px }
svg { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; flex: none }
input, textarea { width: 100%; min-width: 0; min-height: 34px; padding: 6px 8px; border: 1px solid #d3d9e2; border-radius: 9px; background: #fff }
textarea { resize: vertical; display: block; min-height: 58px }
input::placeholder, textarea::placeholder { color: #6b7684 }
.panel { position: fixed; top: 12px; right: 12px; width: 344px; max-height: calc(100vh - 24px); display: flex; flex-direction: column; background: #fff;
  border: 1px solid #cdd4de; border-radius: 16px; box-shadow: 0 10px 34px #0b152840, 0 1px 3px #0b152833; overflow: hidden }
.panel.left { right: auto; left: 12px }
header, footer { display: flex; align-items: center; gap: 4px; padding: 8px 10px; flex: none }
header { border-bottom: 1px solid #e6eaf0; gap: 0 }
footer { border-top: 1px solid #e6eaf0; gap: 8px; padding: 10px 12px } footer button { flex: 1; min-height: 40px } footer .lang { flex: none; width: 46px; padding: 0; font-size: 13px }
.gap { flex: 1 }
.switch { border-color: transparent; background: none; padding: 0 4px; white-space: nowrap }
.switch i { width: 34px; height: 20px; border-radius: 10px; background: #2457d6; position: relative }
.switch i::after { content: ""; position: absolute; right: 2px; top: 2px; width: 16px; height: 16px; border-radius: 50%; background: #fff }
.body { overflow: auto; overscroll-behavior: contain; padding: 12px; display: grid; gap: 12px; align-content: start; min-height: 0 }
.body > * { min-width: 0 }
.folded .body, .folded .progress, .folded footer { display: none }
.folded header { border-bottom: 0 }
.empty { padding: 14px 4px; display: grid; gap: 4px } .empty strong { font-size: 16px }
.hint, .empty p { color: #55606e; font-size: 13px }
.target, .row, .sub { display: flex; align-items: center; gap: 8px }
.target { flex-wrap: wrap } .target > button { flex: 1 } .target > .icon { flex: none } .target .who { flex-basis: calc(100% - 50px) }
.row > button { flex: 1 } .between { justify-content: space-between } .between > button { flex: none }
.who { display: flex; gap: 8px; align-items: baseline; min-width: 0; flex: 1; justify-content: flex-start }
.who strong { flex: none; font-size: 15px } .who span { color: #55606e; font-weight: 400; overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
.item .who { flex: 1; padding: 0 }
.tabs { display: none }
section { display: grid; gap: 10px; border-top: 1px solid #e6eaf0; padding-top: 12px }
h3 { font-size: 13px; color: #55606e; font-weight: 700 }
.sub { justify-content: space-between; font-weight: 600 }
.grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px } .grid > *, .field { min-width: 0 }
.field { display: grid; gap: 4px } .name { font-size: 13px; color: #3e4957 }
.changed .name { color: #2457d6; font-weight: 700 }
.step { display: flex; border: 1px solid #d3d9e2; border-radius: 9px; overflow: hidden; background: #fff }
.step:focus-within { border-color: #2457d6 }
.step button { border: 0; border-radius: 0; width: 34px; padding: 0; font-size: 18px; font-weight: 500; flex: none; background: #f5f7fa }
.step input { border: 0; border-radius: 0; text-align: center; padding: 0 2px; flex: 1 }
.step :focus-visible { outline-offset: -3px }
.step.color input[type=text] { text-align: left; padding: 0 8px }
input[type=color] { width: 38px; padding: 5px; flex: none; cursor: pointer; background: none }
input[type=color].clear { opacity: .35 }
.choices { display: flex } .choices button { flex: 1; border-radius: 0; margin-left: -1px; padding: 0 6px }
.choices button:first-child { border-radius: 9px 0 0 9px; margin: 0 } .choices button:last-child { border-radius: 0 9px 9px 0 }
.choices button[aria-pressed=true] { position: relative; z-index: 1 }
.notes { display: grid; gap: 6px } .notes:empty { display: none }
.note { display: flex; align-items: center; gap: 2px; background: #fff7dd; border-radius: 9px; padding: 4px 4px 4px 10px } .note p { flex: 1; white-space: pre-wrap }
.item { display: grid; gap: 4px; padding-bottom: 10px; border-bottom: 1px solid #e6eaf0 } .item .hint:empty { display: none }
.line { display: flex; align-items: center; gap: 6px } .line span { flex: 1; min-width: 0 }
.progress { display: grid; gap: 6px; padding: 0 12px 10px; max-height: 150px; overflow: auto; flex: none } .progress:empty { display: none }
.sent { background: #e6eeff; border-radius: 10px; padding: 9px 12px; display: grid; gap: 6px } .sent.needs_check, .sent.send_failed { background: #fff0d1 }
.prompt { background: #fff; border-radius: 8px; padding: 8px 10px; font: 12px/1.5 ui-monospace, Menlo, Consolas, monospace; user-select: text }
.copying { position: fixed; left: 0; top: 0; width: 1px; height: 1px; min-height: 0; padding: 0; border: 0; opacity: 0; font-size: 16px }
.sent strong { color: #1a45b0 } .sent.needs_check strong, .sent.send_failed strong { color: #7a4f00 }
.opener { position: fixed; right: 16px; bottom: 16px; min-height: 48px; padding: 0 18px; border-radius: 24px; border: 2px solid #fff; background: #2457d6; color: #fff;
  font-size: 15px; font-weight: 700; box-shadow: 0 4px 18px #0b152859 }
@media (hover: hover) { .opener.opener:hover { background: #1d49b8 } }
.box { position: fixed; pointer-events: none; outline: 2px solid #2f6bff; box-shadow: 0 0 0 3px #fff, 0 0 0 4px #2f6bff66; border-radius: 2px }
.box.hover { outline: 1px dashed #2f6bff; box-shadow: 0 0 0 1px #ffffffb3 }
.handle { position: absolute; right: -9px; bottom: -9px; width: 18px; height: 18px; border-radius: 5px; border: 2px solid #fff; background: #2f6bff; cursor: nwse-resize;
  pointer-events: auto; box-shadow: 0 1px 4px #0006 }
.toast { position: fixed; left: 50%; top: 16px; transform: translateX(-50%); max-width: min(440px, calc(100vw - 24px)); width: max-content; background: #1c2430; color: #fff;
  padding: 11px 16px; border-radius: 12px; display: flex; gap: 12px; align-items: center; box-shadow: 0 6px 24px #0005 }
.toast button { background: #fff; color: #1c2430; border: 0; flex: none }
@media (max-width: 700px) {
  .panel, .panel.left { left: 0; right: 0; top: auto; bottom: var(--lift, 0px); width: auto; max-height: calc(var(--room, 100vh) / 2); border-radius: 18px 18px 0 0; border-width: 1px 0 0 }
  button { min-height: 44px } button.icon { width: 44px } button.link { min-width: 44px } input, textarea { min-height: 44px; font-size: 16px }
  .step button { width: 44px } input[type=color] { width: 46px }
  header { padding: 4px 6px } footer { padding: 6px 12px calc(6px + env(safe-area-inset-bottom)) } footer button { min-height: 44px }
  .body { padding: 8px 12px; gap: 8px } .wide-only, h3 { display: none }
  .target { flex-wrap: nowrap; gap: 6px } .target .who { flex: 1 } .target > button { flex: none; padding: 0 10px } .target > .icon { order: 1; padding: 0 }
  .tabs { display: flex; gap: 4px } .tabs button { flex: 1; padding: 0; border-color: transparent; background: #f2f4f8 }
  section { display: none; border: 0; padding: 0 } section.now { display: grid }
  .handle { display: none } .opener { bottom: calc(16px + env(safe-area-inset-bottom)) } .progress { max-height: 104px }
}
@media (hover: none) { .handle { display: none } }
`;

  const modals = new Set(); // 열린 순서대로
  /** 브라우저 기본 모달이 열리면 그 밖은 보이지도 눌리지도 않는다. 열려 있는 동안만 그 안의 맨 위층으로 들어간다. */
  function dock() {
    const open = [...document.querySelectorAll(':is(dialog:modal, [popover]:not([popover=manual]):popover-open)')];
    for (const m of modals) if (!open.includes(m)) modals.delete(m);
    open.forEach((m) => modals.add(m));
    const top = [...modals].filter((m) => m.localName === 'dialog' && m.matches(':modal')).pop();
    const home = [...modals].filter((m) => !top || top.contains(m)).pop() || document.documentElement;
    if (host.parentNode === home) return;
    home.append(host);
    if (home === document.documentElement) host.removeAttribute('popover'); // 평소 자리
    else { host.setAttribute('popover', 'manual'); host.showPopover?.(); }
  }

  function mount() {
    host = document.createElement('screen-edit-panel');
    for (const [k, v] of Object.entries({ all: 'initial', position: 'fixed', 'z-index': '2147483647', left: '0', top: '0', width: '0', height: '0' })) host.style.setProperty(k, v, 'important');
    root = host.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    panel = h('aside', { class: 'panel', 'aria-label': APP });
    panel.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
    panel.addEventListener('click', (e) => { // 단추를 누르면 쓰던 칸의 값을 먼저 반영한다
      if (e.target.closest('button') && typing(root.activeElement)) root.activeElement.blur();
    }, true);
    panel.addEventListener('input', (e) => { halfTyped = e.target.type === 'text'; });
    panel.addEventListener('change', () => { halfTyped = false; });
    opener = h('button', { class: 'opener', onclick: toggle });
    hoverBox = h('div', { class: 'box hover' });
    const handle = h('div', { class: 'handle', onpointerdown: (e) => { e.preventDefault(); e.stopPropagation(); startDrag('size', e); } });
    box = h('div', { class: 'box' }, handle);
    toastBox = h('div', { class: 'toast', role: 'status' });
    toastBox.hidden = true;
    root.append(hoverBox, box, panel, opener, toastBox);
    nameOpener();
    for (const n of ['keydown', 'keyup', 'keypress', 'input']) host.addEventListener(n, (e) => e.stopPropagation());
    dock();
    window.visualViewport?.addEventListener('resize', place);
    phone.addEventListener('change', build);
    apply();
    build();
    const again = state.again && state.on && resolve(...state.again);
    if (again) select(again);
    if (state.flash) toast(state.flash);
    if (state.flash || state.again) { state.flash = ''; delete state.again; store(); }
    watchSoon(0);

    let path = here();
    let queued = false;
    const refresh = () => {
      queued = false;
      dock();
      if (path !== here()) { path = here(); trail = []; selected = null; undoStack = []; redoStack = []; apply(); build(); return; } // 다른 화면으로 갔다
      apply();
      place();
    };
    const soon = () => { if (!queued) { queued = true; requestAnimationFrame(refresh); } };
    new MutationObserver(soon).observe(document, { subtree: true, childList: true, characterData: true, attributeFilter: ['open'] });
    on('toggle', soon);
    setInterval(refresh, 500); // 주소만 바뀌거나 그림이 늦게 떠서 자리가 밀린 경우
    window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); apply(); build(); watchSoon(0); } });
  }

  // 시험 스타일은 깜빡이지 않게 바로 입히고(HTML은 그대로다), 패널과 문구는 다 뜬 뒤에.
  keepSheets();
  trial.replaceSync(mine().map((c) => minus(c, lifted())).filter(Boolean).map(rule).join('\n'));
  const ready = () => (window.requestIdleCallback || setTimeout)(() => setTimeout(mount, 0), { timeout: 2000 });
  if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready, { once: true });
})();
