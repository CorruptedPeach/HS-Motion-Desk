/* 판독관 — 원본 파일을 읽는다. PowerPoint 없이 브라우저만으로.
 *   ZIP: 브라우저 내장 DecompressionStream('deflate-raw') 로 푼다(외부 라이브러리 없음).
 *   PPTX: 장 순서·숨김·제목·글(수준·크기·굵기)·그림·표·차트(카테고리·계열·값·서식)·SmartArt 글·발표자 노트·테마 색
 *   XLSX/CSV: 시트별 표
 */
'use strict';
const RNS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', bmp: 'image/bmp', webp: 'image/webp', svg: 'image/svg+xml' };
const WEB_IMG = ['png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'svg'];

/* ── ZIP ── */
async function openZip(buf) {
  const dv = new DataView(buf), u8 = new Uint8Array(buf), td = new TextDecoder();
  let eo = -1;
  for (let i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eo = i; break; }
  if (eo < 0) throw new Error('ZIP 형식이 아닙니다(손상되었거나 다른 형식).');
  const n = dv.getUint16(eo + 10, true);
  let p = dv.getUint32(eo + 16, true);
  const files = {};
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true), lho = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nl));
    files[name] = { method, csize, lho };
    p += 46 + nl + xl + cl;
  }
  const cache = {};
  async function bytes(name) {
    const f = files[name]; if (!f) throw new Error('없는 부분: ' + name);
    if (cache[name]) return cache[name];
    const nl = dv.getUint16(f.lho + 26, true), xl = dv.getUint16(f.lho + 28, true), st = f.lho + 30 + nl + xl;
    const raw = u8.subarray(st, st + f.csize);
    let out;
    if (f.method === 0) out = raw.slice();
    else if (f.method === 8) out = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new Error('지원하지 않는 압축 방식: ' + f.method);
    return (cache[name] = out);
  }
  return { names: Object.keys(files), has: n => !!files[n], bytes, text: async n => td.decode(await bytes(n)) };
}

/* ── XML ── */
const xml = t => new DOMParser().parseFromString(t, 'application/xml');
const kids = (el, n) => el ? [...el.children].filter(c => c.localName === n) : [];
const kid = (el, n) => { if (!el) return null; for (const c of el.children) if (c.localName === n) return c; return null; };
const kpath = (el, ...ns) => { for (const n of ns) { el = kid(el, n); if (!el) return null; } return el; };
const all = (el, n) => el ? [...el.getElementsByTagNameNS('*', n)] : [];
const one = (el, n) => el ? (el.getElementsByTagNameNS('*', n)[0] || null) : null;
const rid = (el, n) => el ? (el.getAttribute('r:' + n) || el.getAttributeNS(RNS, n)) : null;
const at = (el, n) => el ? el.getAttribute(n) : null;
function resolvePart(base, target) {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/'); parts.pop();
  for (const p of target.split('/')) { if (p === '..') parts.pop(); else if (p && p !== '.') parts.push(p); }
  return parts.join('/');
}
async function relsOf(zip, part) {
  const i = part.lastIndexOf('/'), rp = part.slice(0, i) + '/_rels/' + part.slice(i + 1) + '.rels', out = {};
  if (!zip.has(rp)) return out;
  for (const r of all(xml(await zip.text(rp)), 'Relationship')) {
    const ext = at(r, 'TargetMode') === 'External';
    out[at(r, 'Id')] = { type: at(r, 'Type') || '', target: ext ? at(r, 'Target') : resolvePart(part, at(r, 'Target')), ext };
  }
  return out;
}

/* ── 색 ── */
function hexToHsl(h) {
  const r = parseInt(h.slice(1, 3), 16) / 255, g = parseInt(h.slice(3, 5), 16) / 255, b = parseInt(h.slice(5, 7), 16) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let hh = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); hh = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; hh /= 6; }
  return [hh, s, l];
}
function hslToHex(h, s, l) {
  const f = (p, q, t) => { if (t < 0) t += 1; if (t > 1) t -= 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
  let r, g, b; if (!s) r = g = b = l; else { const q = l < .5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; r = f(p, q, h + 1 / 3); g = f(p, q, h); b = f(p, q, h - 1 / 3); }
  return '#' + [r, g, b].map(x => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0')).join('');
}
function luminance(h) { if (!/^#[0-9a-f]{6}$/i.test(h || '')) return 1; const c = [1, 3, 5].map(i => { const v = parseInt(h.slice(i, i + 2), 16) / 255; return v <= .03928 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; }
function colorOf(fill, theme) {
  if (!fill) return null;
  const s = kid(fill, 'srgbClr'), sc = kid(fill, 'schemeClr'), sy = kid(fill, 'sysClr');
  let hex = null, m = null;
  if (s) { hex = '#' + at(s, 'val'); m = s; }
  else if (sc) { let v = at(sc, 'val'); v = { tx1: 'dk1', bg1: 'lt1', tx2: 'dk2', bg2: 'lt2' }[v] || v; hex = theme[v] || null; m = sc; }
  else if (sy) { hex = '#' + (at(sy, 'lastClr') || '000000'); m = sy; }
  if (!hex || !/^#[0-9a-f]{6}$/i.test(hex)) return null;
  const lm = kid(m, 'lumMod'), lo = kid(m, 'lumOff'), al = kid(m, 'alpha');
  if (al && +at(al, 'val') < 40000) return null;
  if (lm || lo) { const [h, sat, l] = hexToHsl(hex); hex = hslToHex(h, sat, Math.min(1, l * (lm ? +at(lm, 'val') / 1e5 : 1) + (lo ? +at(lo, 'val') / 1e5 : 0))); }
  return hex.toLowerCase();
}

/* ── 숫자 서식 ── */
function fmtFixed(v, d, comma) {
  let s = Math.abs(v).toFixed(d);
  if (comma) { const p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = p.join('.'); }
  return (v < 0 && +s.replace(/,/g, '') !== 0 ? '-' : '') + s;
}
function fmtByCode(raw, code) {
  const v = parseFloat(raw);
  if (!isFinite(v)) return String(raw == null ? '' : raw);
  code = String(code || 'General').split(';')[0];
  if (!code || /general/i.test(code)) { const r = String(raw); return /\.\d{7,}/.test(r) ? String(parseFloat(v.toPrecision(10))) : r; }
  const lits = (code.match(/"([^"]*)"/g) || []).map(x => x.slice(1, -1)).join('');
  const bare = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '');
  const pct = /%/.test(bare), m = bare.match(/[0#](\.([0#]+))?/), dec = m && m[2] ? m[2].replace(/#/g, '').length || 0 : 0;
  const comma = /[#0],[#0]/.test(bare);
  return fmtFixed(pct ? v * 100 : v, dec, comma) + (pct ? '%' : '') + lits;
}

/* ── PPTX ── */
async function parsePptx(buf, fileName, onStep) {
  const zip = await openZip(buf);
  if (!zip.has('ppt/presentation.xml')) throw new Error('PowerPoint(.pptx) 파일이 아닙니다.');
  const pres = xml(await zip.text('ppt/presentation.xml'));
  const sz = one(pres, 'sldSz');
  const W = +at(sz, 'cx') || 12192000, H = +at(sz, 'cy') || 6858000;
  const pr = await relsOf(zip, 'ppt/presentation.xml');
  const slideParts = all(pres, 'sldId').map(s => pr[rid(s, 'id')]).filter(Boolean).map(r => r.target);
  /* 테마 색 */
  const theme = {};
  const tf = zip.names.filter(n => /^ppt\/theme\/theme\d*\.xml$/.test(n)).sort()[0];
  if (tf) { const cs = one(xml(await zip.text(tf)), 'clrScheme'); if (cs) for (const c of cs.children) { const s = kid(c, 'srgbClr'), y = kid(c, 'sysClr'); const v = s ? at(s, 'val') : y ? at(y, 'lastClr') : null; if (v) theme[c.localName] = '#' + v.toLowerCase(); } }
  /* 제목 */
  let title = '';
  if (zip.has('docProps/core.xml')) { const t = one(xml(await zip.text('docProps/core.xml')), 'title'); title = t ? t.textContent.trim() : ''; }

  const phCache = {};
  async function phMap(part) {
    if (phCache[part]) return phCache[part];
    const d = xml(await zip.text(part)), map = {};
    for (const sp of all(d, 'sp')) {
      const ph = one(kid(sp, 'nvSpPr'), 'ph'), xf = kpath(sp, 'spPr', 'xfrm');
      if (!ph || !xf) continue;
      const r = rectOf(xf, ID);
      let ty = at(ph, 'type') || 'body'; if (ty === 'ctrTitle') ty = 'title';
      const idx = at(ph, 'idx');
      if (idx != null && !map['i' + idx]) map['i' + idx] = r;
      if (!map['t' + ty]) map['t' + ty] = r;
    }
    const rr = await relsOf(zip, part);
    const up = Object.values(rr).find(r => /\/slideMaster$/.test(r.type));
    if (up) { const mm = await phMap(up.target); for (const k in mm) if (!map[k] && k[0] === 't') map[k] = mm[k]; }
    return (phCache[part] = map);
  }
  const ID = { a: 1, b: 0, c: 1, d: 0 };
  function rectOf(xf, m) {
    const off = kid(xf, 'off'), ext = kid(xf, 'ext');
    if (!off || !ext) return null;
    const x = +at(off, 'x'), y = +at(off, 'y'), w = +at(ext, 'cx'), h = +at(ext, 'cy');
    return { x: m.a * x + m.b, y: m.c * y + m.d, w: m.a * w, h: m.c * h };
  }
  function parasOf(tx) {
    if (!tx) return [];
    const out = [];
    for (const p of kids(tx, 'p')) {
      let t = '', size = null, bold = false, color = null;
      for (const c of p.children) {
        if (c.localName === 'r' || c.localName === 'fld') {
          const tt = kid(c, 't'); t += tt ? tt.textContent : '';
          const rp = kid(c, 'rPr');
          if (rp) { if (size == null && at(rp, 'sz')) size = +at(rp, 'sz') / 100; if (at(rp, 'b') === '1') bold = true; if (!color) color = colorOf(kid(rp, 'solidFill'), theme); }
        } else if (c.localName === 'br') t += '\n';
      }
      const pp = kid(p, 'pPr');
      if (size == null) { const e = kid(p, 'endParaRPr'); if (e && at(e, 'sz')) size = +at(e, 'sz') / 100; }
      t = t.replace(/\u000b/g, '\n').replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').trim();
      if (t) out.push({ text: t, lvl: pp ? +(at(pp, 'lvl') || 0) : 0, size, bold, color, algn: pp ? at(pp, 'algn') : null });
    }
    return out;
  }
  function tableOf(tbl) {
    return kids(tbl, 'tr').map(tr => kids(tr, 'tc').map(tc => (at(tc, 'hMerge') === '1' || at(tc, 'vMerge') === '1') ? '' : parasOf(kid(tc, 'txBody')).map(p => p.text).join('\n')));
  }
  async function chartOf(part) {
    const d = xml(await zip.text(part)), pa = one(d, 'plotArea');
    if (!pa) return null;
    const types = [...pa.children].filter(c => /Chart$/.test(c.localName));
    if (!types.length) return null;
    const t0 = types[0];
    let type = t0.localName.replace('3D', '').replace('Chart', '');
    if (type === 'bar') type = at(kid(t0, 'barDir'), 'val') === 'bar' ? 'hbar' : 'col';
    if (type === 'ofPie') type = 'pie';
    const grouping = at(kid(t0, 'grouping'), 'val') || '';
    const cacheOf = el => {
      if (!el) return { vals: [], fmt: '' };
      const c = one(el, 'numCache') || one(el, 'strCache') || one(el, 'lvl') || one(el, 'numLit') || one(el, 'strLit');
      if (!c) { const v = one(el, 'v'); return { vals: v ? [v.textContent] : [], fmt: '' }; }
      const n = +at(kid(c, 'ptCount'), 'val') || 0, vals = new Array(n).fill(''), fc = kid(c, 'formatCode');
      for (const p of kids(c, 'pt')) { const i = +at(p, 'idx'), v = kid(p, 'v'); vals[i] = v ? v.textContent : ''; if (at(p, 'formatCode')) vals[i] = fmtByCode(vals[i], at(p, 'formatCode')) + '\u0000'; }
      return { vals, fmt: fc ? fc.textContent : '' };
    };
    let cats = [];
    const series = [];
    for (const tn of types) for (const ser of kids(tn, 'ser')) {
      const nm = cacheOf(kid(ser, 'tx')).vals.join(' ').trim();
      const c = cacheOf(kid(ser, 'cat') || kid(ser, 'xVal'));
      if (c.vals.length > cats.length) cats = c.vals.map(x => String(x).replace('\u0000', ''));
      const v = cacheOf(kid(ser, 'val') || kid(ser, 'yVal'));
      const lblFmt = at(kpath(ser, 'dLbls', 'numFmt'), 'formatCode');
      const code = lblFmt && at(kpath(ser, 'dLbls', 'numFmt'), 'sourceLinked') === '0' ? lblFmt : v.fmt;
      series.push({ name: nm || ('계열' + (series.length + 1)), raw: v.vals.map(x => String(x).replace('\u0000', '')), vals: v.vals.map(x => /\u0000$/.test(x) ? x.slice(0, -1) : (x === '' ? '' : fmtByCode(x, code))), fmt: code, kind: tn.localName });
    }
    const root = kid(d.documentElement, 'chart');
    const tt = kid(root, 'title');
    let ctitle = tt ? all(tt, 't').map(x => x.textContent).join('').trim() : '';
    if (!ctitle && tt && !at(kid(root, 'autoTitleDeleted'), 'val') && series.length === 1) ctitle = series[0].name;
    return { type, grouping, cats, series, title: ctitle, combo: types.length > 1 };
  }

  const slides = [], media = {}, skipped = [];
  for (let si = 0; si < slideParts.length; si++) {
    const part = slideParts[si], n = si + 1;
    onStep && onStep(`슬라이드 ${n}/${slideParts.length} 읽는 중`);
    if (!zip.has(part)) continue;
    const doc = xml(await zip.text(part)), R = await relsOf(zip, part);
    const hidden = at(doc.documentElement, 'show') === '0';
    const lay = Object.values(R).find(r => /\/slideLayout$/.test(r.type));
    const ph = lay && zip.has(lay.target) ? await phMap(lay.target) : {};
    const shapes = [];
    let k = 0;
    const addPic = (embed, rect, extra) => {
      const r = R[embed]; if (!r || r.ext) { skipped.push({ n, what: '연결된(바깥) 그림' }); return null; }
      const ext = (r.target.split('.').pop() || '').toLowerCase();
      if (!WEB_IMG.includes(ext)) { skipped.push({ n, what: `그림 형식 ${ext.toUpperCase()}` }); return null; }
      const id = `img${n}_${++k}`;
      media[id] = { path: r.target, ext };
      shapes.push(Object.assign({ kind: 'pic', id, media: id, path: r.target, ...rect }, extra || {}));
      return id;
    };
    async function walk(container, m) {
      for (const el of container.children) {
        const ln = el.localName;
        if (ln === 'AlternateContent') { const ch = kid(el, 'Choice') || kid(el, 'Fallback'); if (ch) await walk(ch, m); continue; }
        if (ln === 'grpSp') {
          const xf = kpath(el, 'grpSpPr', 'xfrm');
          let mm = m;
          if (xf) {
            const off = kid(xf, 'off'), ext = kid(xf, 'ext'), co = kid(xf, 'chOff'), ce = kid(xf, 'chExt');
            if (off && ext && co && ce) {
              const kx = (+at(ce, 'cx')) ? +at(ext, 'cx') / +at(ce, 'cx') : 1, ky = (+at(ce, 'cy')) ? +at(ext, 'cy') / +at(ce, 'cy') : 1;
              mm = { a: m.a * kx, b: m.a * (+at(off, 'x') - +at(co, 'x') * kx) + m.b, c: m.c * ky, d: m.c * (+at(off, 'y') - +at(co, 'y') * ky) + m.d };
            }
          }
          await walk(el, mm); continue;
        }
        if (ln === 'sp') {
          const nv = kid(el, 'nvSpPr'), phe = one(nv, 'ph'), sp = kid(el, 'spPr');
          let rect = rectOf(kid(sp, 'xfrm'), m);
          let phType = null, phIdx = null;
          if (phe) { phType = at(phe, 'type') || 'body'; phIdx = at(phe, 'idx'); if (!rect) { const t = phType === 'ctrTitle' ? 'title' : phType; rect = (phIdx != null && ph['i' + phIdx]) || ph['t' + t] || null; if (rect) rect = { x: m.a * rect.x + m.b, y: m.c * rect.y + m.d, w: m.a * rect.w, h: m.c * rect.h }; } }
          const prst = at(kid(sp, 'prstGeom'), 'prst') || '';
          const fill = kid(sp, 'noFill') ? null : colorOf(kid(sp, 'solidFill'), theme);
          const blip = one(kid(sp, 'blipFill'), 'blip');
          const paras = parasOf(kid(el, 'txBody'));
          const bp = kpath(el, 'txBody', 'bodyPr');
          if (blip && !paras.length && rect) { addPic(rid(blip, 'embed'), rect, { prst }); continue; }
          shapes.push({ kind: paras.length ? 'text' : 'shape', id: `s${n}_${++k}`, phType, phIdx, prst, fill, paras, anchor: at(bp, 'anchor'), ...(rect || { x: 0, y: 0, w: 0, h: 0, nopos: true }) });
          continue;
        }
        if (ln === 'cxnSp') { const r = rectOf(kpath(el, 'spPr', 'xfrm'), m); shapes.push({ kind: 'line', id: `l${n}_${++k}`, ...(r || {}) }); continue; }
        if (ln === 'pic') {
          const nvp = kid(el, 'nvPicPr');
          if (one(nvp, 'videoFile') || one(nvp, 'audioFile')) { skipped.push({ n, what: '동영상·소리' }); }
          const blip = one(kid(el, 'blipFill'), 'blip');
          let rect = rectOf(kpath(el, 'spPr', 'xfrm'), m);
          const phe = one(nvp, 'ph');
          if (!rect && phe) { const r0 = ph['i' + at(phe, 'idx')] || ph['t' + (at(phe, 'type') || 'body')]; if (r0) rect = { x: m.a * r0.x + m.b, y: m.c * r0.y + m.d, w: m.a * r0.w, h: m.c * r0.h }; }
          if (blip) addPic(rid(blip, 'embed'), rect || { x: 0, y: 0, w: W, h: H });
          continue;
        }
        if (ln === 'graphicFrame') {
          const rect = rectOf(kid(el, 'xfrm'), m) || { x: 0, y: 0, w: W, h: H };
          const gd = one(el, 'graphicData'), uri = at(gd, 'uri') || '';
          if (/table/.test(uri)) { const tbl = one(gd, 'tbl'); if (tbl) shapes.push({ kind: 'table', id: `t${n}_${++k}`, rows: tableOf(tbl), ...rect }); }
          else if (/chart/.test(uri)) {
            const ch = one(gd, 'chart'), r = ch && R[rid(ch, 'id')];
            let c = null; try { c = r && zip.has(r.target) ? await chartOf(r.target) : null; } catch (e) { c = null; }
            if (c && c.series.length) shapes.push({ kind: 'chart', id: `c${n}_${++k}`, chart: c, ...rect }); else skipped.push({ n, what: '읽지 못한 차트' });
          } else if (/diagram/.test(uri)) {
            const ri = one(gd, 'relIds'), r = ri && R[rid(ri, 'dm')];
            if (r && zip.has(r.target)) {
              const dd = xml(await zip.text(r.target)), items = [];
              for (const pt of all(dd, 'pt')) { const ty = at(pt, 'type'); if (ty && ty !== 'node') continue; const t = all(pt, 't').map(x => x.textContent).join('').trim(); if (t) items.push(t); }
              if (items.length) shapes.push({ kind: 'diagram', id: `d${n}_${++k}`, items, ...rect });
            }
          } else skipped.push({ n, what: '삽입 개체(OLE 등)' });
        }
      }
    }
    const tree = one(doc, 'spTree');
    if (tree) await walk(tree, ID);
    /* 노트 */
    let notes = '';
    const nr = Object.values(R).find(r => /\/notesSlide$/.test(r.type));
    if (nr && zip.has(nr.target)) {
      const nd = xml(await zip.text(nr.target));
      for (const sp of all(nd, 'sp')) { const phe = one(sp, 'ph'); if (phe && (at(phe, 'type') || 'body') === 'body') notes += parasOf(kid(sp, 'txBody')).map(p => p.text).join('\n') + '\n'; }
      notes = notes.trim();
    }
    slides.push({ n, hidden, shapes, notes });
  }
  return { type: 'pptx', name: fileName, title, W, H, theme, slides, media, skipped, zip };
}

/* ── XLSX ── */
async function parseXlsx(buf, fileName) {
  const zip = await openZip(buf);
  if (!zip.has('xl/workbook.xml')) throw new Error('엑셀(.xlsx) 파일이 아닙니다.');
  let shared = [];
  if (zip.has('xl/sharedStrings.xml')) shared = all(xml(await zip.text('xl/sharedStrings.xml')), 'si').map(si => all(si, 't').map(t => t.textContent).join(''));
  const fmts = {}; const numFmtOf = [];
  if (zip.has('xl/styles.xml')) {
    const st = xml(await zip.text('xl/styles.xml'));
    for (const f of all(st, 'numFmt')) fmts[at(f, 'numFmtId')] = at(f, 'formatCode');
    const xfs = one(st, 'cellXfs');
    for (const x of kids(xfs, 'xf')) numFmtOf.push(at(x, 'numFmtId'));
  }
  const BUILTIN = { 1: '0', 2: '0.00', 3: '#,##0', 4: '#,##0.00', 9: '0%', 10: '0.00%' };
  const wb = xml(await zip.text('xl/workbook.xml')), wr = await relsOf(zip, 'xl/workbook.xml');
  const sheets = [];
  for (const s of all(wb, 'sheet')) {
    const r = wr[rid(s, 'id')]; if (!r || !zip.has(r.target)) continue;
    const d = xml(await zip.text(r.target)), rows = [];
    for (const row of all(d, 'row')) {
      const ri = +at(row, 'r') - 1, arr = [];
      for (const c of kids(row, 'c')) {
        const ref = at(c, 'r') || '', col = ref.replace(/\d+/g, '').split('').reduce((t, ch) => t * 26 + ch.charCodeAt(0) - 64, 0) - 1;
        const t = at(c, 't'), v = kid(c, 'v');
        let val = '';
        if (t === 's') val = shared[+(v && v.textContent)] || '';
        else if (t === 'inlineStr') val = all(c, 't').map(x => x.textContent).join('');
        else if (v) { const sId = at(c, 's'), fid = sId != null ? numFmtOf[+sId] : null, code = fmts[fid] || BUILTIN[fid] || ''; val = t === 'str' || t === 'b' ? v.textContent : fmtByCode(v.textContent, code); }
        arr[col] = val;
      }
      rows[ri] = Array.from(arr, x => x == null ? '' : String(x));
    }
    const clean = rows.filter(r => r && r.some(x => String(x).trim()));
    if (clean.length) sheets.push({ name: at(s, 'name'), rows: clean });
  }
  return { type: 'xlsx', name: fileName, title: fileName.replace(/\.\w+$/, ''), sheets, media: {}, skipped: [] };
}
function parseCsv(text, fileName) {
  const rows = []; let row = [], cur = '', q = false;
  const sep = (text.split('\n')[0].match(/\t/g) || []).length > (text.split('\n')[0].match(/,/g) || []).length ? '\t' : ',';
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true; else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cur); rows.push(row); row = []; cur = ''; }
    else cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return { type: 'xlsx', name: fileName, title: fileName.replace(/\.\w+$/, ''), sheets: [{ name: fileName.replace(/\.\w+$/, ''), rows: rows.filter(r => r.some(x => x.trim())) }], media: {}, skipped: [] };
}
