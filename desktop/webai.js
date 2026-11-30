/* 웹 AI — API 키가 아니라 각자 로그인한 claude.ai · chatgpt.com · gemini 창에 프롬프트를 넣고 답을 읽는다.
 *   로그인: 사이트마다 따로 저장되는 세션(persist:ai-<이름>). 사용자가 직접 로그인한다(비밀번호는 앱이 보지 않는다).
 *   묻기: 새 대화를 열고 → 입력칸에 글을 넣고 → 보내기 → 화면 글에서 ###BEGIN### ~ ###END### 사이를 읽는다.
 *   화면 요소는 selectors.json. 사이트가 바뀌면 Pages 의 selectors.json 만 고치면 된다(refreshRemote).
 */
'use strict';
const { app, BrowserWindow, session, net } = require('electron');
const path = require('path');
let SEL = require('./selectors.json');

const wins = {};
let notify = () => {};
let quitting = false;
app.on('before-quit', () => { quitting = true; });

function chromeUA() {
  return session.defaultSession.getUserAgent().replace(/\s(Electron|HSMotionDeck\w*|hs-motion-deck[\w-]*)\/\S+/gi, '');
}
function part(id) {
  const s = session.fromPartition('persist:ai-' + id);
  if (!s.__hsmd) { s.setUserAgent(chromeUA()); s.__hsmd = true; }
  return s;
}
function cfg(id) { const c = SEL[id]; if (!c) throw new Error('알 수 없는 AI: ' + id); return c; }

async function refreshRemote(site) {
  try {
    const r = await net.fetch(site.replace(/\/?$/, '/') + 'selectors.json', { cache: 'no-store' });
    if (!r.ok) return;
    const j = await r.json();
    if (j && j.version >= (SEL.version || 0) && j.claude && j.chatgpt && j.gemini) SEL = j;
  } catch (e) { /* 인터넷이 없으면 들어 있는 판을 쓴다 */ }
}

async function status(id) {
  const c = cfg(id);
  const cs = await part(id).cookies.get({ url: c.cookieUrl });
  return { loggedIn: cs.some(k => c.cookies.includes(k.name) && k.value), label: c.label };
}

function getWin(id) {
  if (wins[id] && !wins[id].isDestroyed()) return wins[id];
  const c = cfg(id);
  const w = new BrowserWindow({
    width: 1120, height: 860, show: false, title: `${c.label} — HS Motion Deck`, autoHideMenuBar: true,
    webPreferences: { partition: 'persist:ai-' + id, contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false }
  });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(({ url }) => {
    /* 구글·애플 로그인 팝업은 같은 세션 창으로 연다 */
    return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, webPreferences: { partition: 'persist:ai-' + id, contextIsolation: true, sandbox: true } } };
  });
  w.on('close', e => { if (!quitting) { e.preventDefault(); w.hide(); notify(id); } });
  w.on('page-title-updated', e => e.preventDefault());
  wins[id] = w;
  return w;
}

async function login(id) {
  const c = cfg(id), w = getWin(id);
  const u = w.webContents.getURL();
  if (!u || u === 'about:blank') await w.loadURL(c.home).catch(() => {});
  w.show(); w.focus();
  return { ok: true };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
async function js(w, code) { try { return await w.webContents.executeJavaScript(code, true); } catch (e) { return null; } }
const q = list => JSON.stringify(list);
function looseJson(t) {
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) return null;
  const s = t.slice(a, b + 1);
  try { return JSON.parse(s); } catch (e) { try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) { return null; } }
}

/* 묻기 — 결과 { ok, text } 또는 { ok:false, code, error } */
async function ask(id, prompt, opts = {}) {
  const tr = opts.trace || (() => {});
  const c = cfg(id), w = getWin(id);
  const st = await status(id);
  tr('status ' + JSON.stringify(st));
  if (!st.loggedIn) return { ok: false, code: 'LOGGED_OUT', error: `${c.label} 에 로그인되어 있지 않습니다.` };
  await w.loadURL(c.home).catch(() => {});
  w.showInactive();
  /* 입력칸 기다리기 */
  let ok = false;
  for (let i = 0; i < 60 && !ok; i++) {
    const url = w.webContents.getURL();
    if (c.loginUrl.some(p => url.includes(p))) return { ok: false, code: 'LOGGED_OUT', error: `${c.label} 로그인이 풀렸습니다.` };
    ok = await js(w, `!!(${q(c.composer)}.map(s => document.querySelector(s)).find(Boolean))`);
    if (!ok) await sleep(500);
  }
  tr('composer ' + ok + ' ' + w.webContents.getURL());
  if (!ok) return { ok: false, code: 'COMPOSER', error: `${c.label} 입력칸을 찾지 못했습니다(사이트 화면이 바뀌었을 수 있음).` };
  await sleep(800);
  /* 글 넣기: 진짜 키보드 입력처럼(insertText) → 안 들어가면 execCommand */
  await js(w, `(() => { const el = ${q(c.composer)}.map(s => document.querySelector(s)).find(Boolean); el.focus(); return true; })()`);
  w.webContents.focus();
  await w.webContents.insertText(prompt);
  await sleep(600);
  const typed = await js(w, `(() => { const el = ${q(c.composer)}.map(s => document.querySelector(s)).find(Boolean); return el ? (el.innerText || el.value || '').length : 0; })()`);
  if (!typed || typed < Math.min(200, prompt.length * 0.5)) {
    await js(w, `(() => { const el = ${q(c.composer)}.map(s => document.querySelector(s)).find(Boolean); el.focus(); document.execCommand('insertText', false, ${JSON.stringify(prompt)}); return true; })()`);
    await sleep(600);
  }
  /* 보내기 */
  let sent = false;
  for (let i = 0; i < 20 && !sent; i++) {
    sent = await js(w, `(() => { for (const s of ${q(c.send)}) { const b = document.querySelector(s); if (b && !b.disabled && b.getAttribute('aria-disabled') !== 'true') { b.click(); return true; } } return false; })()`);
    if (!sent) await sleep(500);
  }
  tr('typed ' + typed + ' sent ' + sent);
  if (!sent) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); }
  /* 답 기다리기
   *   ① 화면 글에서 ###BEGIN###~###END### 를 읽는다
   *   ② 답이 끝났는데(멈춤 버튼 없음) 화면에서 못 읽으면 — 아티팩트·코드 창에 들어갔거나 화면에 일부만 보일 때 —
   *      답의 「복사」 버튼을 눌러 클립보드로 전체를 받는다(사용자 클립보드는 되돌려 놓는다)
   *   ③ 그래도 못 읽으면 무엇이 보였는지 진단을 남긴다 */
  const t0 = Date.now(), limit = new RegExp(c.limit, 'i'), maxMs = opts.timeoutMs || 10 * 60 * 1000;
  const good = b => opts.expect === 'html' ? /<\/html>/i.test(b) && /<section|hsmd-data/i.test(b)
    : opts.expect === 'sections' ? /<section[\s>]/i.test(b) && /<\/section>/i.test(b)
    : (o => !!o && Array.isArray(o.slides))(looseJson(b));
  const fromText = t => { const i = t.lastIndexOf('###BEGIN###'), j = t.lastIndexOf('###END###'); if (j > i && i >= 0) { const b = t.slice(i + 11, j); if (good(b)) return b; } return null; };
  const done = b => ({ ok: true, text: '###BEGIN###\n' + b + '\n###END###' });
  const progress = opts.onProgress || (() => {});
  let last = '', same = 0, idle = 0, txt = '', gen = false, copyTried = 0, copied = '', prevTxt = '', stale = 0;
  while (Date.now() - t0 < maxMs) {
    await sleep(2500);
    txt = (await js(w, 'document.body ? document.body.innerText : ""')) || '';
    gen = !!(await js(w, `!!${q(c.stop)}.map(s => document.querySelector(s)).find(Boolean)`));
    /* 멈춤 버튼이 남아 있어도 화면 글이 60초 동안 그대로면 끝난 것으로 본다 */
    stale = txt === prevTxt ? stale + 1 : 0; prevTxt = txt;
    if (gen && stale >= 24) gen = false;
    progress({ id, sec: Math.round((Date.now() - t0) / 1000), writing: gen });
    tr(`poll gen=${gen} len=${txt.length} idle=${idle}`);
    const b = fromText(txt);
    if (b) {
      if (b === last) same++; else { same = 0; last = b; }
      if (!gen && same >= 1) return done(b);
      continue;
    }
    idle = gen ? 0 : idle + 1;
    if (idle < 3 || Date.now() - t0 < 20000) continue;
    /* 답이 끝난 것 같은데 화면에서 못 읽음 */
    if (limit.test(txt.slice(-1500))) return { ok: false, code: 'LIMIT', error: `${c.label} 사용량 한도에 걸렸습니다.` };
    if (copyTried < 3) {
      copyTried++;
      copied = await copyLast(w);
      tr('copied ' + (copied || '').length + ' ' + (copied || '').slice(0, 60).replace(/\s+/g, ' '));
      if (copied) {
        const b2 = fromText(copied) || (good(copied) ? copied : null);
        if (b2) return done(b2);
      }
    }
    if (idle >= 12) {
      /* 끊긴 답이라도 JSON·HTML 처럼 보이면 넘긴다(도구가 읽어 보고 안 되면 한 번 더 묻는다) */
      const looks = t => opts.expect === 'html' ? /<!DOCTYPE html|<html/i.test(t) : opts.expect === 'sections' ? /<section[\s>]/i.test(t) : /\{[\s\S]*"slides"/.test(t);
      if (copied && looks(copied)) return { ok: true, text: copied };
      const i = txt.lastIndexOf('###BEGIN###');
      if (i >= 0 && looks(txt.slice(i))) return { ok: true, text: txt.slice(i) };
      return { ok: false, code: 'UNREADABLE', error: `${c.label} 의 답을 읽지 못했습니다(답 화면 모양이 예상과 다름 — 기록을 남겼습니다).`, diag: await diag(w, txt, gen, copied) };
    }
  }
  return { ok: false, code: 'TIMEOUT', error: `${c.label} 답을 ${Math.round(maxMs / 60000)}분 안에 받지 못했습니다.`, diag: await diag(w, txt, gen, copied) };
}

/* 마지막 답의 「복사」 버튼으로 전체 글 받기
 *   사이트가 클립보드에 쓰려는 글을 페이지 안에서 가로챈다 — 사용자 클립보드는 건드리지 않고, 창을 앞으로 꺼낼 필요도 없다 */
const HOOK = `(() => {
  window.__hsmdCopied = '';
  const keep = t => { t = String(t == null ? '' : t); if (t.length >= (window.__hsmdCopied || '').length) window.__hsmdCopied = t; };
  const cb = navigator.clipboard;
  if (cb && !cb.__hsmd) {
    const ow = cb.writeText && cb.writeText.bind(cb), owr = cb.write && cb.write.bind(cb);
    try { cb.writeText = t => { keep(t); return ow ? ow(t).catch(() => {}) : Promise.resolve(); }; } catch (e) {}
    try { cb.write = async items => { for (const it of items || []) { try { if (it.types.includes('text/plain')) keep(await (await it.getType('text/plain')).text()); } catch (e) {} } return owr ? owr(items).catch(() => {}) : undefined; }; } catch (e) {}
    try { cb.__hsmd = true; } catch (e) {}
  }
  if (!window.__hsmdCopyEv) {
    window.__hsmdCopyEv = true;
    window.addEventListener('copy', e => { try { const t = e.clipboardData && e.clipboardData.getData('text/plain'); if (t) keep(t); } catch (x) {} });
    const ex = document.execCommand.bind(document);
    document.execCommand = (c, a, v) => { if (String(c).toLowerCase() === 'copy') { const s = String(window.getSelection() || ''); if (s) keep(s); } return ex(c, a, v); };
  }
  return true; })()`;
async function copyLast(w) {
  let got = '';
  try {
    await js(w, HOOK);
    const n = await js(w, `(() => {
      const bs = [...document.querySelectorAll('button,[role="button"]')].filter(b => {
        const s = ((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('data-testid') || '') + ' ' + (b.title || '') + ' ' + (b.innerText || '')).toLowerCase();
        return /copy|복사/.test(s) && !/link|링크|공유|share/.test(s) && b.getClientRects().length;
      });
      window.__hsmdCopy = bs; return bs.length; })()`) || 0;
    for (let k = n - 1; k >= 0 && k >= n - 5; k--) {
      await js(w, `(() => { const b = window.__hsmdCopy[${k}]; b.scrollIntoView({ block: 'center' }); b.click(); return true; })()`);
      await sleep(900);
      const t = (await js(w, 'window.__hsmdCopied || ""')) || '';
      if (t.length > got.length) got = t;
      if (/###END###|<\/html>/i.test(got) || (got.includes('{') && /"slides"/.test(got))) break;
    }
  } catch (e) { /* 복사 실패 */ }
  return got;
}

async function diag(w, txt, gen, copied) {
  const d = await js(w, `({ url: location.href, buttons: [...document.querySelectorAll('button')].slice(-25).map(b => (b.getAttribute('aria-label') || b.getAttribute('data-testid') || b.innerText || '').trim().slice(0, 30)).filter(Boolean), pre: document.querySelectorAll('pre,code').length, iframes: document.querySelectorAll('iframe').length })`) || {};
  return Object.assign(d, { textLen: txt.length, begin: txt.lastIndexOf('###BEGIN###'), end: txt.lastIndexOf('###END###'), generating: gen, copiedLen: (copied || '').length, tail: txt.slice(-400).replace(/\s+/g, ' ') });
}

/* 개발 시험용: 가짜 AI 페이지를 하나의 공급자로 등록 */
async function _fake(url) {
  SEL = Object.assign({}, SEL, { fake: Object.assign({}, SEL.claude, { label: '가짜AI', home: url, cookieUrl: new URL(url).origin, cookies: ['sessionKey'] }) });
  await part('fake').cookies.set({ url: new URL(url).origin, name: 'sessionKey', value: 'test' });
}

module.exports = { _fake, status, login, ask, refreshRemote, setNotify: f => { notify = f; }, providers: () => Object.keys(SEL).filter(k => SEL[k] && SEL[k].home) };
