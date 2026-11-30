/* HS Motion Deck 2 — 설치형 앱
 *   화면: web/index.html (웹 도구와 같은 파일, build.py 가 복사)
 *   AI: webai.js (각자 로그인한 웹 AI 창에 프롬프트를 넣고 답을 읽는다)
 *   업데이트: GitHub Releases (electron-updater) — 받아 두었다가 앱을 끌 때 적용
 */
'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const webai = require('./webai');
const SITE = (() => { try { return require('./site.json').site; } catch (e) { return ''; } })();

/* 개발 시험은 설치본과 다른 저장 폴더를 쓴다(설치본이 켜져 있어도 시험이 돌도록) */
if (process.env.HSMD_USERDATA && !app.isPackaged) app.setPath('userData', process.env.HSMD_USERDATA);
let win = null;
const tmp = name => { const d = path.join(app.getPath('userData'), 'tmp'); fs.mkdirSync(d, { recursive: true }); return path.join(d, name); };
const log = m => { try { fs.appendFileSync(path.join(app.getPath('userData'), 'hsmd.log'), `[${new Date().toISOString()}] ${m}\n`); } catch (e) {} };

function createWindow() {
  win = new BrowserWindow({
    width: 1440, height: 920, minWidth: 1100, minHeight: 700, title: 'HS Motion Deck', backgroundColor: '#f3f5f9', show: false, autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', 'icon.png'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  win.setMenu(null);
  win.loadFile(path.join(__dirname, 'web', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('file:')) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.on('closed', () => { win = null; });
  webai.setNotify(id => { if (win) win.webContents.send('ai:changed', id); });
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.whenReady().then(() => {
    createWindow();
    if (SITE) webai.refreshRemote(SITE);
    setTimeout(initUpdate, 5000);
    if (process.env.HSMD_SELFTEST && !app.isPackaged) selfTest(process.env.HSMD_SELFTEST);
    if (process.env.HSMD_FAKEAI && !app.isPackaged) (async () => {
      const out = {}, F = process.env.HSMD_FAKEAI_OUT;
      const trace = m => fs.appendFileSync(F + '.trace.txt', `[${new Date().toISOString().slice(11, 19)}] ${m}\n`);
      try {
        await webai._fake(process.env.HSMD_FAKEAI + '?mode=artifact');
        out.artifactJson = await webai.ask('fake', '시험 질문 ###BEGIN### 과 ###END### 사이', { timeoutMs: 60000, trace });
        trace('--- html');
        await webai._fake(process.env.HSMD_FAKEAI + '?mode=artifact');
        out.artifactHtml = await webai.ask('fake', '새 디자인의 발표 엔진 만들기', { expect: 'html', timeoutMs: 60000, trace });
        trace('--- text');
        await webai._fake(process.env.HSMD_FAKEAI + '?mode=text');
        out.textJson = await webai.ask('fake', '시험 질문', { timeoutMs: 60000, trace });
      } catch (e) { out.error = e.stack; }
      fs.writeFileSync(F, JSON.stringify(out, null, 2));
      app.quit();
    })();
  });
}
app.on('window-all-closed', () => app.quit());
process.on('uncaughtException', e => log('UNCAUGHT ' + (e && e.stack || e)));

/* 개발 시험(설치본에서는 돌지 않는다): 화면을 찍고, AI 사이트 세 곳을 열어 상태를 적은 뒤 끈다 */
async function selfTest(dir) {
  const out = { at: new Date().toISOString() }, wait = ms => new Promise(r => setTimeout(r, ms));
  try {
    fs.mkdirSync(dir, { recursive: true });
    await wait(4000);
    out.main = await win.webContents.executeJavaScript(`({ native: typeof HSMD_NATIVE, state: document.querySelector('#aiState').textContent, run: document.querySelector('#aiRun').disabled, ver: document.querySelector('#ver').textContent })`);
    fs.writeFileSync(path.join(dir, 'main.png'), (await win.webContents.capturePage()).toPNG());
    if (process.env.HSMD_SAMPLE) {
      const b64 = fs.readFileSync(process.env.HSMD_SAMPLE).toString('base64');
      await win.webContents.executeJavaScript(`(async () => { const b = Uint8Array.from(atob('${b64}'), c => c.charCodeAt(0)); await HSMD_TOOL.takeFile(new File([b], 'sample.pptx')); })()`);
      await wait(4000);
      out.afterFile = await win.webContents.executeJavaScript(`({ msg: document.querySelector('#msg').textContent, run: document.querySelector('#aiRun').disabled, bad: document.querySelectorAll('#checks li.bad').length })`);
      fs.writeFileSync(path.join(dir, 'main-file.png'), (await win.webContents.capturePage()).toPNG());
      out.pdf = await new Promise(async res => {
        const f = tmp('pdf.html'); fs.writeFileSync(f, await win.webContents.executeJavaScript('HSMD_TOOL.S.html'));
        const w = new BrowserWindow({ show: false, width: 1600, height: 900 });
        await w.loadFile(f, { hash: 'pdf' });
        for (let i = 0; i < 40; i++) { if (await w.webContents.executeJavaScript('!!window.__HSMD_READY__')) break; await wait(250); }
        const buf = await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
        fs.writeFileSync(path.join(dir, 'deck.pdf'), buf); w.destroy();
        res({ bytes: buf.length, pages: (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length });
      });
    }
    out.ai = {};
    for (const id of webai.providers()) {
      const st = await webai.status(id);
      const r = await webai.ask(id, 'test', { timeoutMs: 1000 });
      out.ai[id] = { status: st, ask: { ok: r.ok, code: r.code } };
      await webai.login(id); await wait(7000);
      const { BrowserWindow: BW } = require('electron');
      const w = BW.getAllWindows().find(x => x.getTitle().startsWith(st.label));
      if (w) { out.ai[id].url = w.webContents.getURL(); out.ai[id].ua = w.webContents.getUserAgent(); fs.writeFileSync(path.join(dir, `ai-${id}.png`), (await w.webContents.capturePage()).toPNG()); w.hide(); }
    }
  } catch (e) { out.error = e.stack; }
  fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(out, null, 2));
  app.quit();
}

function initUpdate() {
  if (!app.isPackaged) return;
  try {
    const { autoUpdater } = require('electron-updater');
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on('error', e => log('update error ' + (e && e.message)));
    autoUpdater.on('update-downloaded', i => {
      try { new Notification({ title: 'HS Motion Deck 업데이트 준비됨', body: `새 버전 ${i.version} 이(가) 앱을 끌 때 적용됩니다.` }).show(); } catch (e) {}
    });
    autoUpdater.checkForUpdates().catch(e => log('update check ' + e.message));
    setInterval(() => autoUpdater.checkForUpdates().catch(() => {}), 4 * 60 * 60 * 1000);
  } catch (e) { log('update init ' + e.message); }
}

/* ── AI ── */
ipcMain.handle('ai:status', (_e, id) => webai.status(id));
ipcMain.handle('ai:login', (_e, id) => webai.login(id));
ipcMain.handle('ai:ask', async (_e, id, text, o) => {
  try {
    const r = await webai.ask(id, String(text || ''), {
      expect: o && ['html', 'sections'].includes(o.expect) ? o.expect : 'json', timeoutMs: o && ['html', 'sections'].includes(o.expect) ? 20 * 60 * 1000 : undefined,
      onProgress: p => { if (win && !win.isDestroyed()) win.webContents.send('ai:progress', p); }
    });
    log(`ask ${id} ${o && o.expect || 'json'} ${r.ok ? 'ok ' + r.text.length : r.code + ' ' + r.error}` + (r.diag ? '\n  진단: ' + JSON.stringify(r.diag) : ''));
    if (win) win.focus();
    delete r.diag;
    return r;
  }
  catch (e) { log('ask ERR ' + e.stack); return { ok: false, code: 'ERROR', error: e.message }; }
});
ipcMain.handle('app:version', () => app.getVersion());

/* ── 발표·PDF ── */
ipcMain.handle('deck:present', (_e, html) => {
  const f = tmp('present.html'); fs.writeFileSync(f, html);
  const w = new BrowserWindow({ width: 1600, height: 900, title: '발표 — F 키로 전체 화면', backgroundColor: '#0b0f1a', autoHideMenuBar: true, webPreferences: { contextIsolation: true, sandbox: true } });
  w.setMenu(null);
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  w.webContents.on('before-input-event', (e, i) => { if (i.type === 'keyDown' && (i.key === 'F11' || i.key === 'Escape')) { if (i.key === 'F11' || w.isFullScreen()) { w.setFullScreen(i.key === 'F11' ? !w.isFullScreen() : false); e.preventDefault(); } } });
  w.loadFile(f);
  return { ok: true };
});
ipcMain.handle('deck:pdf', async (_e, html, name, n) => {
  const r = await dialog.showSaveDialog(win, { title: 'PDF 저장', defaultPath: path.join(app.getPath('documents'), name || '발표자료.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return { ok: false, canceled: true };
  const f = tmp('pdf.html'); fs.writeFileSync(f, html);
  const w = new BrowserWindow({ show: false, width: 1600, height: 900, webPreferences: { contextIsolation: true, sandbox: true } });
  try {
    await w.loadFile(f, { hash: 'pdf' });
    for (let i = 0; i < 40; i++) { if (await w.webContents.executeJavaScript('!!window.__HSMD_READY__')) break; await new Promise(s => setTimeout(s, 250)); }
    await new Promise(s => setTimeout(s, 400));
    const buf = await w.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true, margins: { marginType: 'none' } });
    fs.writeFileSync(r.filePath, buf);
    shell.showItemInFolder(r.filePath);
    return { ok: true, path: r.filePath, pages: n };
  } catch (e) { log('pdf ' + e.stack); return { ok: false, error: e.message }; }
  finally { w.destroy(); }
});
