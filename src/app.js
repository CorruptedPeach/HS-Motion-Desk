/* 화면 — 파일 받기 · 처리 순서(판독 → 분석 → 연출 → 조립 → 검수) · 미리보기 · 저장 */
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TPL = { css: $('#tpl-css').textContent, js: $('#tpl-js').textContent, prompt: $('#tpl-prompt').textContent.trim() };
const store = { get(k, d) { try { const v = localStorage.getItem('hsmd.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('hsmd.' + k, JSON.stringify(v)); } catch (e) {} } };

const S = { src: null, reg: null, rule: null, ai: null, edits: {}, media: {}, userLogo: null, html: '', url: '', base: '', frame: null, building: false };
$('#ver').textContent = 'v' + APP_VERSION;

/* ── 설정 ── */
const opt = {
  /* 화면에는 AI 결과만 — AI 완성본(HTML)이 있으면 그것, 붙여 넣은 AI 설계(JSON)만 있으면 그것, 없으면 아무것도 그리지 않는다 */
  mode: () => S.written ? 'aihtml' : S.ai ? 'ai' : 'none',
  theme: () => ($('#theme .on') || {}).dataset.v || 'light'
};
function loadSettings() {
  const c = store.get('settings', {});
  if (c.theme) $$('#theme button').forEach(b => b.classList.toggle('on', b.dataset.v === c.theme));
  for (const id of ['srcColors', 'agenda', 'srcLogo', 'webfont']) if (typeof c[id] === 'boolean') $('#' + id).checked = c[id];
  for (const id of ['cPri', 'cSec', 'cAl', 'cUp', 'cDn']) if (c[id]) $('#' + id).value = c[id];
  if (c.protag) $('#protag').value = c.protag;
  $('#prompt').value = store.get('prompt', TPL.prompt);
  syncColorInputs();
}
function saveSettings() {
  const c = { theme: opt.theme(), protag: $('#protag').value };
  for (const id of ['srcColors', 'agenda', 'srcLogo', 'webfont']) c[id] = $('#' + id).checked;
  for (const id of ['cPri', 'cSec', 'cAl', 'cUp', 'cDn']) c[id] = $('#' + id).value;
  store.set('settings', c);
}
function syncColorInputs() { $$('.colors input').forEach(i => i.disabled = $('#srcColors').checked && ['cPri', 'cSec'].includes(i.id)); }

/* ── 진행 표시 ── */
function step(i, msg) {
  $$('#steps .st').forEach(e => { const k = +e.dataset.s; e.className = 'st' + (k < i ? ' ok' : k === i ? ' run' : ''); });
  if (msg != null) $('#msg').textContent = msg;
}
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2600); }
const tick = () => new Promise(r => setTimeout(r, 0));

/* ── 파일 받기 ── */
async function takeFile(f) {
  if (!f) return;
  const ext = (f.name.split('.').pop() || '').toLowerCase();
  if (ext === 'ppt') { toast('예전 형식(.ppt)은 PowerPoint 에서 .pptx 로 저장한 뒤 넣어 주세요.'); return; }
  if (['pdf', 'doc', 'docx', 'hwp', 'hwpx'].includes(ext)) { toast('PDF·워드는 「AI 설계」 탭: AI 에 파일을 올리고 받은 JSON 을 붙여 넣으세요.'); selectTab('ai'); return; }
  S.base = f.name.replace(/\.[^.]+$/, '');
  S.edits = {}; S.media = {}; S.ai = null; S.rule = null; S.written = null; S.writtens = [];
  $('#fname').textContent = f.name;
  try {
    step(0, `${f.name} 읽는 중`);
    await tick();
    if (ext === 'json') {
      S.src = null; S.reg = null;
      const obj = parseLooseJson(await f.text());
      S.ai = normalizeAiDesign(obj, null, { deck: designDeck({ type: 'xlsx', sheets: [], name: f.name, title: S.base }, {}).deck, logo: null });
    } else if (ext === 'pptx') S.src = await parsePptx(await f.arrayBuffer(), f.name, m => { $('#msg').textContent = m; });
    else if (ext === 'xlsx') S.src = await parseXlsx(await f.arrayBuffer(), f.name);
    else if (ext === 'csv' || ext === 'tsv') S.src = parseCsv(await f.text(), f.name);
    else throw new Error('지원하지 않는 파일입니다: .' + ext);
    if (S.src) {
      step(1, '장을 분류하고 숫자 대장을 만들고 있습니다'); await tick();
      S.reg = numberRegistry(S.src);
    }
    await make();
  } catch (e) {
    console.error(e);
    step(-1, '실패: ' + e.message);
    renderChecks([{ lv: 'bad', t: '파일을 읽지 못했습니다', d: e.message }]);
    toast('파일을 읽지 못했습니다: ' + e.message);
  }
}

/* ── 만들기 ── */
function designOpts() {
  return {
    protagonist: $('#protag').value.trim() || null, agenda: $('#agenda').checked, sourceColors: $('#srcColors').checked,
    colors: Object.assign($('#srcColors').checked ? {} : { primary: $('#cPri').value, secondary: $('#cSec').value }, { alert: $('#cAl').value, up: $('#cUp').value, down: $('#cDn').value })
  };
}
/* 데이터는 규칙 연출 또는 AI 연출(설계). AI 디자인은 그 데이터에 새 디자인을 입힌 것 */
const useAiData = () => (opt.mode() === 'ai' || opt.mode() === 'aihtml') && !!S.ai;
function currentDesign() {
  let d;
  if (useAiData()) d = S.ai;
  else { if (!S.src) return S.ai; S.rule = designDeck(S.src, designOpts()); d = S.rule; }
  const out = JSON.parse(JSON.stringify(d));
  const cc = conceptOf(store.get('concept', 'auto'));
  out.deck.concept = cc.cls || 'c-report';
  out.deck.theme = cc.id === 'dark' ? 'dark' : opt.theme();
  out.deck.protagonist = $('#protag').value.trim() || out.deck.protagonist || null;
  if (!$('#srcColors').checked) Object.assign(out.deck.palette, { primary: $('#cPri').value, secondary: $('#cSec').value });
  Object.assign(out.deck.palette, { alert: $('#cAl').value, up: $('#cUp').value, down: $('#cDn').value });
  const mode = useAiData() ? 'ai' : 'rule';
  const seen = {};
  out.slides.forEach(s => { const k = mode + ':' + (s.source || []).join() + '|' + (s.tag || '') + '|' + (seen[(s.source || []).join()] = (seen[(s.source || []).join()] || 0) + 1); s._key = k; const e = S.edits[k]; if (e) { if (e.title != null) s.title = e.title; if (e.off) s._off = true; } });
  out._all = out.slides;
  out.slides = out.slides.filter(s => !s._off);
  out.slides.forEach((s, i) => s.id = i + 1);
  return out;
}
/* 원본만 읽은 상태: 미리보기 없이 「AI 로 만들기」만 안내한다 */
function showReady() {
  S.html = null; S.design = null;
  $('#drop').style.display = 'none'; $('#result').classList.remove('on'); $('#ready').hidden = false;
  $('#readyName').textContent = $('#fname').textContent || '원본';
  const s = S.src;
  $('#readyInfo').textContent = !s ? '' : s.type === 'pptx'
    ? `${s.slides.filter(x => !x.hidden).length}장(숨긴 장 ${s.slides.filter(x => x.hidden).length}) · 그림 ${Object.keys(s.media).length}개 · 숫자 ${S.reg ? S.reg.all.size : 0}종을 읽었습니다`
    : `시트 ${s.sheets.length}개 · 숫자 ${S.reg ? S.reg.all.size : 0}종을 읽었습니다`;
  $('#outline').innerHTML = '';
  renderChecks(baseChecksSrc());
  step(5, '원본을 읽었습니다 — 「AI 로 발표자료 만들기」를 누르세요');
  aiRefresh();
}
async function make() {
  if (opt.mode() === 'none') { if (S.src) showReady(); return; }
  if (S.building) { S.again = true; return; }
  S.building = true;
  try {
    step(2, opt.mode() === 'ai' && S.ai ? 'AI 설계를 씁니다' : '장마다 유형을 고르고 있습니다'); await tick();
    const d = currentDesign();
    if (!d) { step(-1, '먼저 원본 파일이나 AI 설계 JSON 을 넣어 주세요.'); return; }
    if (S.src && $('#srcColors').checked) { $('#cPri').value = d.deck.palette.primary; $('#cSec').value = d.deck.palette.secondary; }
    step(3, `${d.slides.length}장을 조립하고 있습니다`); await tick();
    const media = await collectMedia(d);
    const written = opt.mode() === 'aihtml' && S.written;
    const html = written ? await buildWrittenHtml(S.written) : buildHtml(d, media);
    S.html = html; S.design = d; S.isWritten = !!written;
    S.frame = null;
    /* 미리보기는 격리(sandbox)된 틀에서 — AI 가 만든 코드도 이 도구의 저장값(API 키 등)에 손대지 못한다 */
    $('#pv').srcdoc = html;
    $('#drop').style.display = 'none'; $('#ready').hidden = true; $('#result').classList.add('on');
    step(4, '만든 발표자료를 열어 확인하고 있습니다');
    if (S.isWritten) renderOutlineWritten(html); else renderOutline(d);
    renderChecks(baseChecks(d, html));
    aiRefresh();
    setTimeout(() => { if (!S.frame && S.html === html) { renderChecks(baseChecks(d, html).concat([{ lv: 'warn', t: '미리보기 응답 없음', d: '화면 넘침 검사를 하지 못했습니다' }])); step(5, '완료'); } }, 6000);
  } catch (e) {
    console.error(e); step(-1, '실패: ' + e.message); toast('만들지 못했습니다: ' + e.message);
  } finally {
    S.building = false;
    if (S.again) { S.again = false; make(); }
  }
}
addEventListener('message', ev => {
  const m = ev.data; if (!m || m.hsmd !== 'ready' || !S.design || ev.source !== $('#pv').contentWindow) return;
  S.frame = m;
  const extra = [];
  extra.push(m.overflow && m.overflow.length ? { lv: 'warn', t: `화면 넘침 ${m.overflow.length}장`, d: `넘치는 장: ${m.overflow.join(', ')} — AI 로 다시 만들거나 원본 글을 줄이세요` } : { lv: 'ok', t: '화면 넘침 없음', d: '모든 장이 한 화면에 들어갑니다' });
  if (m.errors && m.errors.length) extra.push({ lv: 'bad', t: `그리기 오류 ${m.errors.length}건`, d: m.errors.slice(0, 5).join(' / ') });
  renderChecks(baseChecks(S.design, S.html).concat(extra));
  step(5, `완료 — ${m.slides}장`);
});

/* ── 그림 ── */
const b64 = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return btoa(s); };
async function mediaUri(id) {
  if (S.media[id]) return S.media[id];
  const m = S.src && S.src.media[id]; if (!m) return null;
  const u8 = await S.src.zip.bytes(m.path), mime = MIME[m.ext] || 'application/octet-stream';
  let uri = null;
  if (m.ext !== 'svg') {
    try {
      const bmp = await createImageBitmap(new Blob([u8], { type: mime }));
      const k = Math.min(1, 1920 / bmp.width, 1200 / bmp.height);
      if (k < 1 || m.ext === 'bmp' || u8.length > 1.5e6) {
        const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(bmp.width * k)); c.height = Math.max(1, Math.round(bmp.height * k));
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        uri = (m.ext === 'jpg' || m.ext === 'jpeg') ? c.toDataURL('image/jpeg', 0.86) : c.toDataURL('image/png');
        if (m.ext === 'png' && uri.length > u8.length * 1.4) uri = null;
      }
    } catch (e) { uri = null; }
  }
  return (S.media[id] = uri || `data:${mime};base64,${b64(u8)}`);
}
async function collectMedia(d) {
  const ids = new Set(), out = {};
  const walk = o => { if (!o || typeof o !== 'object') return; if (Array.isArray(o)) return o.forEach(walk); if (o.kind === 'image' && o.src_ref) ids.add(o.src_ref); if (o.img) ids.add(o.img); for (const k in o) if (o[k] && typeof o[k] === 'object') walk(o[k]); };
  walk(d.slides);
  for (const id of ids) { const u = await mediaUri(id); if (u) out[id] = u; }
  if (S.userLogo) out.__logo = S.userLogo;
  else if ($('#srcLogo').checked && d.logo) { const u = await mediaUri(d.logo); if (u) out.__logo = u; }
  return out;
}

/* ── HTML 한 파일로 ── */
function buildHtml(d, media) {
  const data = { deck: d.deck, slides: d.slides.map(s => { const o = Object.assign({}, s); delete o._key; delete o._off; return o; }), media };
  const json = JSON.stringify(data).replace(/</g, '\\u003c').split(String.fromCharCode(0x2028)).join('\\u2028').split(String.fromCharCode(0x2029)).join('\\u2029');
  const iss = (d.issues || []).map(i => `- [${i.slide ? '장 ' + i.slide : '전체'}] ${i.type}: ${i.detail}${i.fixed ? ' (고침)' : ''}`).join('\n').replace(/--/g, '—').replace(/>/g, '›');
  const extraFont = d.deck.concept === 'c-editorial' ? '&family=Noto+Serif+KR:wght@500;700;900' : '';
  const font = $('#webfont').checked ? '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin><link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+KR:wght@400;500;600;700' + extraFont + '&display=swap" rel="stylesheet">' : '';
  return '<!DOCTYPE html>\n<!--\n HS Motion Deck ' + APP_VERSION + ' · issues\n' + (iss || '- 없음') + '\n-->\n<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="generator" content="HS Motion Deck ' + APP_VERSION + '"><title>' + escH(d.deck.title || '발표자료') + '</title>' + font + '<style>' + TPL.css + '</style></head><body>' +
    '<div id="stage"></div><script id="deck-data" type="application/json">' + json + '<\/script><script>' + TPL.js + '<\/script></body></html>';
}

/* AI 완성본: 그림 자리(img3_2·__logo)를 실제 그림으로, 만든 도구 표시를 넣는다 */
async function buildWrittenHtml(h) {
  const ids = new Set(); h.replace(/\b(img\d+_\d+)\b/g, (m, id) => { ids.add(id); return m; });
  const map = {}; for (const id of ids) { const u = await mediaUri(id); if (u) map[id] = u; }
  let logo = null;
  if (/__logo/.test(h)) logo = S.userLogo || (S.rule && S.rule.logo ? await mediaUri(S.rule.logo) : null);
  h = h.replace(/(src\s*=\s*["']|url\(\s*["']?)(img\d+_\d+)(?=["')\s])/g, (m, a, id) => map[id] ? a + map[id] : m);
  h = h.replace(/(src\s*=\s*["']|url\(\s*["']?)__logo(?=["')\s])/g, (m, a) => a + (logo || 'data:image/gif;base64,R0lGODlhAQABAAAAACw='));
  return h.replace(/<head[^>]*>/i, m => m + '<meta name="generator" content="HS Motion Deck ' + APP_VERSION + ' · AI 완성본">');
}
/* AI 완성본의 숫자 대조 — 화면 글과 data-count 같은 값만 본다(쪽 번호 같은 작은 정수는 뺀다) */
function auditHtml(html, reg) {
  const doc = new DOMParser().parseFromString(html.replace(/data:[^"')\s]+/g, ''), 'text/html');
  doc.querySelectorAll('script,style').forEach(e => e.remove());
  const secs = [...doc.querySelectorAll('section')], used = new Map(), small = secs.length + 2;
  const add = (s, w) => numsIn(s).forEach(k => { if (/^\d+$/.test(k) && +k <= small) return; if (!used.has(k)) used.set(k, w); });
  secs.forEach((sec, i) => {
    add(sec.textContent, i + 1);
    sec.querySelectorAll('[data-count],[data-from],[data-to],[data-value]').forEach(e => ['data-count', 'data-from', 'data-to', 'data-value'].forEach(at => { if (e.hasAttribute(at)) add(e.getAttribute(at), i + 1); }));
  });
  const invented = [...used].filter(([k]) => !reg.all.has(k)).map(([k, w]) => ({ num: k, slide: w }));
  const missing = [...reg.content].filter(([k]) => !used.has(k) && !(/^\d+$/.test(k) && +k <= small)).map(([k, n]) => ({ num: k, src: n }));
  return { invented, missing, usedCount: used.size, regCount: reg.content.size, slides: secs.length,
    titles: secs.map(s => s.getAttribute('data-title') || ((s.querySelector('h1,h2') || {}).textContent || '').trim()) };
}
function withMode(html, mode) {
  const tag = '<script>window.HSMD_MODE=' + JSON.stringify(mode) + '<\/script>';
  return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + tag) : tag + html;
}
/* 웹에서 발표·인쇄: 격리된 틀 안에서 연다 */
function openSandboxed(html, mode) {
  const w = window.open('', '_blank');
  if (!w) { toast('팝업이 막혔습니다. 주소창의 팝업 허용을 눌러 주세요.'); return; }
  w.document.write('<!DOCTYPE html><meta charset="utf-8"><title>' + escH((S.design && S.design.deck.title) || '발표') + '</title><style>html,body{margin:0;height:100%;background:#0b0f1a;overflow:hidden}iframe{border:0;width:100%;height:100%}</style><iframe sandbox="allow-scripts allow-modals" allow="fullscreen"></iframe>');
  w.document.close();
  const f = w.document.querySelector('iframe');
  f.srcdoc = mode ? withMode(html, mode) : html;
  f.onload = () => { try { f.focus(); } catch (e) {} };
}

/* ── 검수 ── */
function baseChecksSrc() {
  const C = [];
  if (S.src && S.src.type === 'pptx') C.push({ lv: 'ok', t: `판독: ${S.src.slides.length}장`, d: `그림 ${Object.keys(S.src.media).length}개 · 숫자 ${S.reg ? S.reg.all.size : 0}종` });
  else if (S.src) C.push({ lv: 'ok', t: `판독: 시트 ${S.src.sheets.length}개`, d: S.src.sheets.map(s => `${s.name} ${s.rows.length}행`).join(' · ') });
  if (S.src && S.src.skipped.length) C.push({ lv: 'warn', t: `읽지 못한 개체 ${S.src.skipped.length}건`, d: S.src.skipped.slice(0, 6).map(x => `장 ${x.n} ${x.what}`).join(' · ') });
  C.push({ lv: 'info', t: 'AI 완성본을 기다립니다', d: '만들어지면 숫자 대조·화면 넘침을 검사합니다' });
  return C;
}
function baseChecks(d, html) {
  const C = [];
  if (S.src) {
    if (S.src.type === 'pptx') {
      const vis = S.src.slides.filter(s => !s.hidden).length;
      C.push({ lv: 'ok', t: `판독: ${S.src.slides.length}장 (숨긴 장 ${S.src.slides.length - vis})`, d: `그림 ${Object.keys(S.src.media).length}개 · 표 ${S.src.slides.reduce((t, s) => t + s.shapes.filter(x => x.kind === 'table').length, 0)}개 · 차트 ${S.src.slides.reduce((t, s) => t + s.shapes.filter(x => x.kind === 'chart').length, 0)}개` });
      if (!S.isWritten) C.push({ lv: 'ok', t: `장 수: 원본 보이는 장 ${vis} → 발표 ${d.slides.length}장`, d: (d._all.length - d.slides.length ? `뺀 장 ${d._all.length - d.slides.length} · ` : '') + '나눈 장·목차·합친 장은 장 목록에서 확인' });
    } else C.push({ lv: 'ok', t: `판독: 시트 ${S.src.sheets.length}개`, d: S.src.sheets.map(s => `${s.name} ${s.rows.length}행`).join(' · ') });
    if (S.src.skipped.length) C.push({ lv: 'warn', t: `그리지 못한 개체 ${S.src.skipped.length}건`, d: S.src.skipped.slice(0, 6).map(x => `장 ${x.n} ${x.what}`).join(' · ') });
    const a = S.isWritten ? auditHtml(html, S.reg) : auditDesign(d, S.reg);
    if (S.isWritten) C.push({ lv: 'ok', t: `AI 완성본 ${a.slides}장`, d: '원본 내용을 편집해 다시 짠 장 수입니다' });
    if (a.invented.length) C.push({ lv: 'bad', t: `원문에 없는 숫자 ${a.invented.length}개`, d: a.invented.slice(0, 12).map(x => `${x.num}(장 ${x.slide})`).join(', ') + ' — 지침 위반입니다. 설계를 고치세요' });
    else C.push({ lv: 'ok', t: '숫자 대조: 원문에 없는 숫자 없음', d: `화면 숫자 ${a.usedCount}종 모두 원본에 있습니다` });
    if (a.missing.length) C.push({ lv: 'warn', t: `원본 숫자 ${a.missing.length}개가 화면에 없음`, d: a.missing.slice(0, 12).map(x => `${x.num}(원본 ${x.src}쪽)`).join(', ') + (a.missing.length > 12 ? ' …' : '') });
    else C.push({ lv: 'ok', t: '빠진 숫자 없음', d: `원본 숫자 ${a.regCount}종이 모두 들어갔습니다` });
  } else C.push({ lv: 'info', t: '원본 없이 JSON 만으로 만들었습니다', d: '숫자 대조를 하지 못했습니다' });
  const ext = (html.match(/(?:src|href)\s*=\s*["']?(https?:[^"'\s>]+)/gi) || []).filter(u => !/fonts\.(googleapis|gstatic)\.com/.test(u));
  C.push(ext.length ? { lv: 'bad', t: `바깥 연결 ${ext.length}개`, d: ext.slice(0, 3).join(' ') } : { lv: 'ok', t: '바깥 연결 없음', d: $('#webfont').checked ? 'Google Fonts 만 불러옵니다(없어도 맑은 고딕으로 열림)' : '완전히 오프라인으로 열립니다' });
  if (S.isWritten) C.push({ lv: 'info', t: 'AI 가 쓴 완성본', d: '숫자 대조는 화면 글 기준입니다. 쪽 번호 같은 작은 정수는 대조에서 뺐습니다' });
  const mb = new Blob([html]).size / 1048576;
  C.push({ lv: mb > 30 ? 'warn' : 'ok', t: `용량 ${mb.toFixed(1)}MB`, d: mb > 30 ? '그림이 많아 큽니다' : '한 파일로 주고받기 알맞습니다' });
  if (!S.isWritten) for (const i of d.issues || []) C.push({ lv: i.fixed ? 'info' : 'warn', t: `점검: ${i.type}`, d: `${i.slide ? '장 ' + i.slide + ' · ' : ''}${i.detail}` });
  return C;
}
function renderChecks(list) {
  $('#checks').innerHTML = list.map(c => `<li class="${c.lv}"><i>${c.lv === 'ok' ? '✓' : c.lv === 'bad' ? '!' : c.lv === 'warn' ? '!' : 'i'}</i><span>${escH(c.t)}<small>${escH(c.d || '')}</small></span></li>`).join('');
}
const TYPE_KO = { title: '표지', section: '장', agenda: '목차', kpi: '수치', before_after: '전후', hbar_compare: '가로막대', vbar_trend: '세로막대', line_trend: '선', share: '구성비', ranking: '순위', table: '표', bullets: '목록', process: '절차', timeline: '연혁', cards: '카드', image: '그림', free: '원본배치' };
function renderOutline(d) {
  $('#outline').innerHTML = d._all.map((s, i) => `<li class="${s._off ? 'off' : ''}" data-k="${escH(s._key)}"><input type="checkbox" ${s._off ? '' : 'checked'} title="이 장 넣기"><span class="ty" title="${escH(s.type)}">${escH(TYPE_KO[s.type] || s.type)}</span><input type="text" value="${escH(s.title)}" title="${escH((s.source || []).join(', ') + (s.original_title && s.original_title !== s.title ? ' · 원래 제목: ' + s.original_title : ''))}"></li>`).join('');
}
function renderOutlineWritten(html) {
  const a = auditHtml(html, S.reg || { all: new Set(), content: new Map() });
  $('#outline').innerHTML = a.titles.map((t, i) => `<li><span class="no">${i + 1}</span><span class="ty">AI</span><span>${escH(t || '(제목 없음)')}</span></li>`).join('');
}
let editT = null;
$('#outline').addEventListener('input', e => {
  const li = e.target.closest('li'); if (!li) return;
  const k = li.dataset.k, ed = S.edits[k] || (S.edits[k] = {});
  if (e.target.type === 'checkbox') { ed.off = !e.target.checked; li.classList.toggle('off', ed.off); }
  else ed.title = e.target.value;
  clearTimeout(editT); editT = setTimeout(make, e.target.type === 'checkbox' ? 50 : 700);
});

/* ── 저장·발표 ── */
function download(name, blob) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000); }
$('#saveHtml').onclick = () => { if (!S.html) return; download(`${S.base || '발표자료'}_동적발표.html`, new Blob([S.html], { type: 'text/html' })); toast('HTML 을 내려받았습니다 — 더블클릭하면 열립니다'); };
$('#saveJson').onclick = () => { if (!S.design) return; const d = { deck: S.design.deck, slides: S.design.slides.map(s => { const o = Object.assign({}, s); delete o._key; return o; }), issues: S.design.issues || [] }; download(`${S.base || '발표자료'}_설계.json`, new Blob([JSON.stringify(d, null, 2)], { type: 'application/json' })); };
$('#present').onclick = () => { if (!S.html) return; if (window.HSMD_NATIVE) return window.HSMD_NATIVE.present(S.html); openSandboxed(S.html); };
$('#savePdf').onclick = async () => {
  if (!S.html) return;
  if (window.HSMD_NATIVE) { toast('PDF 를 만들고 있습니다…'); const r = await window.HSMD_NATIVE.savePdf(withMode(S.html, 'pdf'), `${S.base || '발표자료'}_동적발표.pdf`, (S.frame && S.frame.slides) || S.design.slides.length); if (r && r.ok) toast(`PDF 저장: ${r.pages || ''}쪽`); else if (r && !r.canceled) toast('PDF 실패: ' + (r.error || '')); return; }
  openSandboxed(S.html, 'print'); toast('인쇄 창에서 「PDF로 저장」 · 「배경 그래픽」을 켜 주세요');
};
$('#newFile').onclick = () => { $('#result').classList.remove('on'); $('#ready').hidden = true; $('#drop').style.display = ''; $('#file').value = ''; step(-1, '파일을 넣으면 시작합니다.'); };

/* ── AI 설계 ── */
function selectTab(t) { $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.t === t)); $$('.pane').forEach(p => p.classList.toggle('on', p.id === 'p-' + t)); }
$$('.tabs button').forEach(b => b.onclick = () => selectTab(b.dataset.t));
$('#editPrompt').onclick = () => { $('#promptBox').hidden = !$('#promptBox').hidden; };
$('#prompt').addEventListener('input', () => store.set('prompt', $('#prompt').value));
$('#resetPrompt').onclick = () => { $('#prompt').value = TPL.prompt; store.set('prompt', TPL.prompt); toast('처음 지침으로 되돌렸습니다'); };
$('#copyPrompt').onclick = async () => {
  if (!S.src) { toast('먼저 원본 파일을 넣어 주세요(PDF·워드는 AI 에 직접 올리세요).'); return; }
  const prot = $('#protag').value.trim();
  const cc = conceptOf(store.get('concept', 'auto'));
  const req = [cc.brief ? `컨셉 「${cc.name}」 — ${cc.brief}` : '', $('#aiReq').value.trim()].filter(Boolean).join('\n');
  const text = writeFirstPrompt(S.src, $('#wprompt').value, req, prot, [null]);
  try { await navigator.clipboard.writeText(text); toast(`복사했습니다(${text.length.toLocaleString()}자). AI 대화창에 붙여 넣으세요.`); }
  catch (e) { const t = document.createElement('textarea'); t.value = text; document.body.appendChild(t); t.select(); document.execCommand('copy'); t.remove(); toast('복사했습니다'); }
};
$('#applyAi').onclick = async () => {
  try {
    const raw = $('#aiJson').value;
    const asHtml = engineFromText(raw);
    if (asHtml) {
      S.written = asHtml;
      $('#aiMsg').textContent = `AI 완성본 HTML 을 읽었습니다(${Math.round(asHtml.length / 1024)}KB).`;
      if (!$('#fname').textContent) $('#fname').textContent = 'AI 완성본';
      await make(); selectTab('chk'); return;
    }
    const obj = parseLooseJson(raw);
    const ours = S.src ? designDeck(S.src, designOpts()) : designDeck({ type: 'xlsx', sheets: [], name: 'AI', title: '발표자료' }, designOpts());
    S.ai = normalizeAiDesign(obj, S.src, ours);
    if (S.src) S.ai.issues = (S.ai.issues || []).concat(ours.issues.filter(i => i.type === 'uncertain_read'));
    if (!S.base) S.base = (S.ai.deck.title || '발표자료').slice(0, 40);
    S.edits = {};
    $('#aiMsg').textContent = `AI 설계 ${S.ai.slides.length}장을 읽었습니다.`;
    if (!$('#fname').textContent) $('#fname').textContent = S.ai.deck.title || 'AI 설계';
    await make(); selectTab('chk');
  } catch (e) { $('#aiMsg').textContent = '읽지 못했습니다: ' + e.message; }
};

/* ── 옵션 변경 → 다시 만들기 ── */
let optT = null;
const remake = () => { saveSettings(); syncColorInputs(); if (S.src || S.ai) { clearTimeout(optT); optT = setTimeout(make, 250); } };
$$('#theme button').forEach(b => b.onclick = () => { $$('#theme button').forEach(x => x.classList.toggle('on', x === b)); remake(); });
['srcColors', 'agenda', 'srcLogo', 'webfont', 'cPri', 'cSec', 'cAl', 'cUp', 'cDn'].forEach(id => $('#' + id).addEventListener('change', remake));
$('#protag').addEventListener('change', remake);
$('#logoBtn').onclick = () => $('#logoFile').click();
$('#logoFile').onchange = async () => {
  const f = $('#logoFile').files[0]; if (!f) return;
  const u8 = new Uint8Array(await f.arrayBuffer());
  S.userLogo = `data:${f.type || 'image/png'};base64,${b64(u8)}`;
  $('#logoName').textContent = f.name; remake();
};

/* ── 끌어 놓기 ── */
const dz = $('#drop');
$('#pick').onclick = () => $('#file').click();
$('#file').onchange = () => takeFile($('#file').files[0]);
['dragenter', 'dragover'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach(t => document.addEventListener(t, e => { e.preventDefault(); if (t === 'drop' || e.target === dz) dz.classList.remove('over'); }));
document.addEventListener('drop', e => { const f = e.dataTransfer && e.dataTransfer.files[0]; if (f) takeFile(f); });
$('#helpLink').onclick = e => { e.preventDefault(); alert('HS Motion Deck 사용법\n\n1. PPT(.pptx)·엑셀(.xlsx)·CSV 를 끌어다 놓습니다.\n2. 왼쪽 「AI 로 발표자료 만들기」를 누르면 AI 가 완성본을 씁니다(로그인 또는 API 키 필요).\n3. 오른쪽 「검수」에서 숫자 대조·화면 넘침을 봅니다.\n4. 앱 연동 없이: 「AI 설계」 탭에서 프롬프트를 복사해 AI 에 보내고 받은 HTML 을 붙여 넣습니다.\n5. HTML 저장(더블클릭으로 열림) · PDF 저장(인쇄 창에서 PDF로 저장).\n\n발표 조작: → ← 스페이스 PageUp/Down Home End · F 전체 화면 · N 발표자 노트'); };
if (!('DecompressionStream' in window)) { $('#msg').textContent = '이 브라우저는 너무 오래되었습니다. 최신 Chrome·Edge 로 열어 주세요.'; }
/* ── AI 연출(내 계정 로그인 · API 키) ── */
const NATIVE = window.HSMD_NATIVE || null;
const aiCfg = store.get('ai', { provider: 'claude', via: NATIVE ? 'web' : 'api', keys: {}, models: {} });
if (!NATIVE && aiCfg.via === 'web') aiCfg.via = 'api';
function aiSave() { store.set('ai', aiCfg); }
async function aiRefresh() {
  $$('#aiProv button').forEach(b => b.classList.toggle('on', b.dataset.v === aiCfg.provider));
  $$('#aiVia button').forEach(b => b.classList.toggle('on', b.dataset.v === aiCfg.via));
  $('#aiWeb').hidden = aiCfg.via !== 'web'; $('#aiApi').hidden = aiCfg.via !== 'api';
  const P = AI_PROVIDERS[aiCfg.provider];
  $('#aiKey').value = aiCfg.keys[aiCfg.provider] || ''; $('#aiKey').placeholder = `${P.label} API 키 (${P.keyHint})`;
  $('#aiModel').value = aiCfg.models[aiCfg.provider] || P.model;
  $('#aiKeyLink').href = P.keyUrl;
  let ready = false;
  if (aiCfg.via === 'web') {
    if (!NATIVE) {
      $('#aiDot').className = 'dot'; $('#aiState').textContent = '설치형 앱에서만 됩니다'; $('#aiLogin').hidden = true;
      $('#aiWebNote').innerHTML = '웹 페이지에서는 다른 사이트를 조작할 수 없습니다. 설치형 앱을 쓰거나 「API 키」를 고르세요. 「AI 설계」 탭의 복사·붙여넣기는 어디서나 됩니다.';
    } else {
      $('#aiLogin').hidden = false; $('#aiWebNote').textContent = '로그인 창에서 평소처럼 로그인하면 이 PC 에 기억됩니다. 연출할 때 그 창에 앱이 프롬프트를 넣고 답을 읽어 옵니다.';
      $('#aiState').textContent = '확인 중…';
      try { const st = await NATIVE.status(aiCfg.provider); ready = !!st.loggedIn; $('#aiDot').className = 'dot ' + (ready ? 'ok' : 'bad'); $('#aiState').textContent = ready ? `${P.label} 로그인됨` : `${P.label} 로그인 필요`; $('#aiLogin').textContent = ready ? '계정 창 열기' : '로그인'; }
      catch (e) { $('#aiState').textContent = '상태 확인 실패: ' + e.message; }
    }
  } else ready = !!aiCfg.keys[aiCfg.provider];
  $('#aiRun').disabled = !(ready && S.src) || S.aiBusy;
  $('#aiDesign').disabled = !(ready && S.src) || S.aiBusy;
  $('#readyGo').disabled = $('#aiDesign').disabled; $('#readyGo').textContent = S.aiBusy ? 'AI 가 쓰는 중…' : ready ? 'AI 로 발표자료 만들기' : 'AI 로그인(또는 API 키)이 필요합니다';
  $('#aiRun').dataset.ready = ready ? '1' : '';
}
$$('#aiProv button').forEach(b => b.onclick = () => { aiCfg.provider = b.dataset.v; aiSave(); aiRefresh(); });
$$('#aiVia button').forEach(b => b.onclick = () => { aiCfg.via = b.dataset.v; aiSave(); aiRefresh(); });
$('#aiKey').addEventListener('change', () => { aiCfg.keys[aiCfg.provider] = $('#aiKey').value.trim(); aiSave(); aiRefresh(); });
$('#aiModel').addEventListener('change', () => { aiCfg.models[aiCfg.provider] = $('#aiModel').value.trim(); aiSave(); });
$('#aiLogin').onclick = async () => { if (NATIVE) { await NATIVE.login(aiCfg.provider); aiRefresh(); } };
if (NATIVE && NATIVE.onStatus) NATIVE.onStatus(() => aiRefresh());
if (NATIVE && NATIVE.onProgress) NATIVE.onProgress(p => {
  if (!S.aiBusy) return;
  const m = Math.floor(p.sec / 60), s = p.sec % 60, P = AI_PROVIDERS[p.id] || { label: 'AI' };
  const t = `${P.label} ${p.writing ? '답 쓰는 중' : '답 확인 중'}… ${m ? m + '분 ' : ''}${s}초`;
  $('#aiRunMsg').dataset.base = $('#aiRunMsg').dataset.base || '';
  $('#aiRunMsg').textContent = ($('#aiRunMsg').dataset.base ? $('#aiRunMsg').dataset.base + ' · ' : '') + t;
});
$('#aiRun').onclick = async () => {
  if (S.aiBusy) return;
  if (!S.src) { toast('먼저 원본 파일을 넣어 주세요.'); return; }
  S.aiBusy = true; $('#aiRun').disabled = true;
  const cfg = { provider: aiCfg.provider, via: aiCfg.via, key: aiCfg.keys[aiCfg.provider], model: aiCfg.models[aiCfg.provider] || AI_PROVIDERS[aiCfg.provider].model };
  const msg = t => { $('#aiRunMsg').textContent = t; $('#aiRunMsg').dataset.base = t; $('#msg').textContent = t; };
  try {
    step(2, '');
    const r = await runAiDesign(cfg, S.src, $('#prompt').value, $('#protag').value.trim(), (t) => msg(t));
    $('#aiJson').value = JSON.stringify(r.merged, null, 2);
    const ours = designDeck(S.src, designOpts());
    S.ai = normalizeAiDesign(r.merged, S.src, ours);
    S.ai.issues = (S.ai.issues || []).concat(ours.issues.filter(i => i.type === 'uncertain_read'));
    S.edits = {};
    msg(`AI 연출 ${S.ai.slides.length}장 받음 (질문 ${r.asks}번)`);
    await make(); selectTab('chk');
  } catch (e) {
    console.error(e);
    msg('AI 연출 실패: ' + e.message + (e.code === 'LOGGED_OUT' ? ' — 「로그인」을 눌러 다시 로그인하세요' : e.code === 'LIMIT' ? ' — 사용량 한도입니다. 잠시 뒤에 하거나 다른 AI 를 고르세요' : ''));
    toast('AI 연출 실패 — 다시 눌러 주세요');
  } finally { S.aiBusy = false; aiRefresh(); }
};

/* ── 디자인 컨셉 고르기 ── */
/* 작성 지침(AI 완성본에 쓰임) */
const WPROMPT_DEFAULT = $('#tpl-wprompt').textContent.trim();
$('#wprompt').value = store.get('wprompt', WPROMPT_DEFAULT);
$('#editWPrompt').onclick = () => { $('#wpromptBox').hidden = !$('#wpromptBox').hidden; };
$('#wprompt').addEventListener('input', () => store.set('wprompt', $('#wprompt').value));
$('#resetWPrompt').onclick = () => { $('#wprompt').value = WPROMPT_DEFAULT; store.set('wprompt', WPROMPT_DEFAULT); toast('처음 작성 지침으로 되돌렸습니다'); };
$('#saveWPrompt').onclick = () => download('발표자료_작성_프롬프트.txt', new Blob(['﻿' + $('#wprompt').value], { type: 'text/plain' }));
const CONCEPT_SWATCH = { auto: 'linear-gradient(90deg,#fff 0 48%,#1c4f9c 48% 52%,#F5F3EE 52% 92%,#E3A33B 92%)', briefing: 'linear-gradient(90deg,#fff 0 55%,#26BDE2 55% 64%,#FCC30B 64% 73%,#4C9F38 73% 82%,#19486A 82%)', story: 'linear-gradient(90deg,#16263D 0 30%,#F5F3EE 30% 70%,#3F7E44 70% 80%,#2B669C 80% 90%,#B7791F 90%)', report: 'linear-gradient(90deg,#1c4f9c 0 40%,#fff 40%)', editorial: 'linear-gradient(90deg,#f6f1e7 0 70%,#a23b2a 70%)', swiss: 'linear-gradient(90deg,#111 0 30%,#fff 30% 80%,#e63312 80%)', dark: 'linear-gradient(90deg,#0f1830 0 75%,#3fbf8a 75%)', data: 'linear-gradient(90deg,#c9ced8 0 60%,#1c4f9c 60%)', warm: 'linear-gradient(90deg,#fbf6ec 0 50%,#7bbf8e 50% 75%,#8cc3e8 75%)', free: 'repeating-linear-gradient(45deg,#eef3fb 0 6px,#dfe7f5 6px 12px)' };
function renderConcepts() {
  const cur = store.get('concept', 'auto');
  $('#concepts').innerHTML = DESIGN_CONCEPTS.map(c => `<button data-v="${c.id}" class="${c.id === cur ? 'on' : ''}" title="${escH(c.brief || c.tip)}"><i style="background:${CONCEPT_SWATCH[c.id]}"></i><b>${escH(c.name)}</b><span>${escH(c.tip)}</span></button>`).join('');
}
$('#concepts').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  store.set('concept', b.dataset.v); renderConcepts();
  if (S.written) toast('「AI 로 발표자료 만들기」를 다시 누르면 이 컨셉으로 새로 씁니다'); else if (S.ai) make();
});
renderConcepts();
$('#aiReq').value = store.get('aiReq', '');
$('#aiReq').addEventListener('change', () => store.set('aiReq', $('#aiReq').value));
$('#aiDesign').onclick = async () => {
  if (S.aiBusy || !S.src) return;
  S.aiBusy = true; aiRefresh();
  const cfg = { provider: aiCfg.provider, via: aiCfg.via, key: aiCfg.keys[aiCfg.provider], model: aiCfg.models[aiCfg.provider] || AI_PROVIDERS[aiCfg.provider].model };
  const msg = t => { $('#aiRunMsg').textContent = t; $('#aiRunMsg').dataset.base = t; $('#msg').textContent = t; if ($('#readyMsg')) $('#readyMsg').textContent = t; };
  try {
    step(2, '');
    const cc = conceptOf(store.get('concept', 'auto'));
    const req = [cc.brief ? `컨셉 「${cc.name}」 — ${cc.brief}` : '', $('#aiReq').value.trim() ? '덧붙임: ' + $('#aiReq').value.trim() : ''].filter(Boolean).join('\n');
    const r = await runAiWrite(cfg, S.src, $('#wprompt').value, req, $('#protag').value.trim(), t => msg(t));
    S.written = r.html; S.writtens = (S.writtens || []).concat([r.html]).slice(-5);
    msg(`AI 완성본을 받았습니다 (${Math.round(r.html.length / 1024)}KB · 요청 ${r.asks}번) — 다시 누르면 다른 판이 나옵니다`);
    await make(); selectTab('chk');
  } catch (e) {
    console.error(e);
    msg('AI 완성본 실패: ' + e.message + (e.code === 'LOGGED_OUT' ? ' — 「로그인」을 눌러 다시 로그인하세요' : e.code === 'LIMIT' ? ' — 사용량 한도입니다' : ''));
    toast('AI 완성본 실패 — 다시 눌러 주세요');
  } finally { S.aiBusy = false; aiRefresh(); }
};

/* ── 새 버전 알림 ── Pages 의 version.json 과 빌드 번호를 견준다.
 *   Pages 에서 연 사람: 새로고침하면 최신판. 내려받은 사본: 최신판 주소로 안내. */
const onSite = location.href.startsWith(SITE_URL);
if (!onSite) $('#offline').hidden = true;
async function checkUpdate() {
  if (!/^https:/.test(SITE_URL)) return;
  try {
    const r = await fetch(SITE_URL + 'version.json', { cache: 'no-store' });
    if (!r.ok) return;
    const v = await r.json();
    if (!(+v.build > APP_BUILD)) return;
    const u = $('#upd');
    u.innerHTML = `새 버전 v${escH(v.version)} (${escH(v.date || '')})` + (onSite ? '<a href="#" id="updGo">새로고침</a>' : `<a href="${escH(SITE_URL)}" target="_blank" rel="noopener">최신판 열기</a><a href="${escH(SITE_URL)}HS-Motion-Deck.html" download>내려받기</a>`);
    u.hidden = false;
    const go = $('#updGo'); if (go) go.onclick = e => { e.preventDefault(); location.reload(); };
  } catch (e) { /* 인터넷이 없으면 조용히 넘어간다 */ }
}
if (!NATIVE) { checkUpdate(); setInterval(checkUpdate, 30 * 60 * 1000); }
$('#ver').textContent = 'v' + APP_VERSION + (APP_BUILD ? '.' + APP_BUILD : '');

loadSettings();
aiRefresh();
window.HSMD_TOOL = { takeFile, S, aiRefresh };
$('#readyGo').onclick = () => $('#aiDesign').click();
$('#readyNew').onclick = () => $('#newFile').click();
