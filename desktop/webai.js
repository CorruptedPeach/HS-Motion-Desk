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
  const c = cfg(id), w = getWin(id);
  const st = await status(id);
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
  if (!sent) { w.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Enter' }); w.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Enter' }); }
  /* 답 기다리기 */
  const t0 = Date.now(), limit = new RegExp(c.limit, 'i'), maxMs = opts.timeoutMs || 10 * 60 * 1000;
  let last = '', same = 0;
  while (Date.now() - t0 < maxMs) {
    await sleep(2500);
    const txt = (await js(w, 'document.body ? document.body.innerText : ""')) || '';
    const gen = await js(w, `!!${q(c.stop)}.map(s => document.querySelector(s)).find(Boolean)`);
    const i = txt.lastIndexOf('###BEGIN###'), j = txt.lastIndexOf('###END###');
    if (j > i && i >= 0) {
      const body = txt.slice(i + 11, j);
      const good = opts.expect === 'html' ? /<\/html>/i.test(body) && /hsmd-data/.test(body) : (o => o && Array.isArray(o.slides))(looseJson(body));
      if (good) {
        if (body === last) same++; else { same = 0; last = body; }
        if (!gen && same >= 1) return { ok: true, text: '###BEGIN###\n' + body + '\n###END###' };
        continue;
      }
    }
    /* 끝났는데 표시가 없거나 끊긴 경우 — 받은 글 그대로 넘긴다(도구가 한 번 더 묻는다) */
    if (!gen && Date.now() - t0 > 20000) {
      const tail = txt.slice(-1500);
      if (limit.test(tail)) return { ok: false, code: 'LIMIT', error: `${c.label} 사용량 한도에 걸렸습니다.` };
      if (i >= 0 && i > j) { if (txt === last) same++; else { same = 0; last = txt; } if (same >= 2) return { ok: true, text: txt.slice(i) }; }
    }
  }
  return { ok: false, code: 'TIMEOUT', error: `${c.label} 답을 ${Math.round(maxMs / 60000)}분 안에 받지 못했습니다.` };
}

module.exports = { status, login, ask, refreshRemote, setNotify: f => { notify = f; }, providers: () => Object.keys(SEL).filter(k => SEL[k] && SEL[k].home) };
