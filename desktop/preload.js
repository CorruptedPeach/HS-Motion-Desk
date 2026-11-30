/* 화면(도구)에 내보내는 창구 — 도구가 실제로 쓰는 것만 */
'use strict';
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch, ...a) => ipcRenderer.invoke(ch, ...a);
contextBridge.exposeInMainWorld('HSMD_NATIVE', {
  status: id => call('ai:status', id),
  login: id => call('ai:login', id),
  ask: (id, text, o) => call('ai:ask', id, text, o || {}),
  present: html => call('deck:present', html),
  savePdf: (html, name, n) => call('deck:pdf', html, name, n),
  version: () => call('app:version'),
  onProgress: fn => { ipcRenderer.on('ai:progress', (_e, p) => { try { fn(p); } catch (e) {} }); },
  onStatus: fn => { ipcRenderer.on('ai:changed', (_e, id) => { try { fn(id); } catch (e) {} }); }
});
