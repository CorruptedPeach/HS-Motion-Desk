/* 분석관·연출가 — 판독 결과를 「연출 설계 JSON」(작업 지침의 JSON 형식)으로 바꾼다.
 *   규칙 연출: AI 없이 내용 형태로 유형을 고른다(kpi·before_after·hbar·vbar·line·share·table·ranking·bullets·process·timeline·cards).
 *   원문에 없는 숫자·해석은 만들지 않는다. 제목은 원본 제목을 그대로 쓴다(결론형 제목은 AI 설계나 장 목록에서 고쳐 쓴다).
 *   issues: 표 합계 불일치·머리글 중복·범위/단위 표기 불일치·그리지 못한 개체·합친 장.
 */
'use strict';
const UNIT = '(?:%p|%|퍼센트|명|원|천원|만원|백만원|억원|조원|억|조|만|천|개교|개소|개국|개사|개|건|점|위|배|회|년|개월|월|일|시간|분|학점|과목|팀|곳|가구|㎡|km|kg|톤|달러|불|p|pt|등급|대|척|편|권|석|호)';
const NUMTOK = /[-+]?\d[\d,]*(?:\.\d+)?/g;
const NUMPARA = new RegExp('^\\s*(?:약|총|연|월|평균|최대|최소|누적)?\\s*[▲▼△▽+\\-]?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s*' + UNIT + '?\\s*[↑↓▲▼]?\\s*(?:\\([^)]*\\))?\\s*$');
const DELTA = new RegExp('(▲|▼|△|▽|↑|↓|증가|감소|상승|하락)\\s*([+\\-]?\\d[\\d,]*(?:\\.\\d+)?\\s*' + UNIT + '?)');
const ARROWS = /→|->|⇒|➡|➔|▶|►/g;
const ARROW = new RegExp('([-+]?\\d[\\d,]*(?:\\.\\d+)?\\s*' + UNIT + '?)\\s*(?:→|->|⇒|➡|➔|▶|►)\\s*([-+]?\\d[\\d,]*(?:\\.\\d+)?\\s*' + UNIT + '?)');
const DATE = /^\s*((?:19|20)\d{2}(?:\s*년도?)?(?:\s*[.\-/]?\s*\d{1,2}\s*월?(?:\s*[.\-/]?\s*\d{1,2}\s*일?)?)?\.?|\d{1,2}\s*월|[1-4]\s*분기|[1-4]Q|Q[1-4]|상반기|하반기|\d{1,2}\s*[~∼\-]\s*\d{1,2}\s*월)(?=\s|[:.)\]–-]|$)\s*[:.)\]–-]?\s*/;
const STEP = /^\s*(①|②|③|④|⑤|⑥|⑦|⑧|⑨|⑩|STEP\s*\d+|Step\s*\d+|\d+\s*단계|단계\s*\d+|\d{1,2}[.)])\s*/;
const NUMCELL = new RegExp('^\\s*[(]?[-+▲▼△▽]?\\s*\\d[\\d,]*(?:\\.\\d+)?\\s*' + UNIT + '?[)]?\\s*$');
const LOWER_BETTER = /(비용|오류|사고|민원|이탈|중도|탈락|부채|결함|순위|대기|지연|불만|위반|결석|사망|재해)/;
const DEFAULT_PALETTE = { primary: '#1c4f9c', secondary: '#2f8f83', alert: '#d98a00', prev: '#b7bfcc', up: '#1f8a4c', down: '#c8371e', category_colors: {} };
const HEAVY = ['hbar', 'vbar', 'line', 'share', 'table', 'image', 'free'];

const normNum = t => { const v = parseFloat(String(t).replace(/,/g, '')); return isFinite(v) ? String(Math.abs(v)) : null; };
const numsIn = s => (String(s == null ? '' : s).match(NUMTOK) || []).map(normNum).filter(Boolean);
const pad2 = n => String(n).padStart(2, '0');
const txtOf = b => b.paras.map(p => p.text).join('\n');
function iconFor(t) {
  const low = LOWER_BETTER.test(t);
  if (/(감소|하락|축소|저하|줄었|줄어|낮아|악화|부진)/.test(t)) return low ? 'up' : 'down';
  if (/(증가|상승|향상|확대|개선|성장|늘었|늘어|높아|달성|최고|최대)/.test(t)) return low ? 'down' : 'up';
  if (/(유지|동일|보합|변동\s*없)/.test(t)) return 'flat';
  if (/(문제|위험|미흡|부족|주의|한계|우려|지연|리스크|취약|어려)/.test(t)) return 'warn';
  return 'info';
}
function richLine(t) {
  const m = String(t).match(/^([^:：\n]{1,16})\s*[:：]\s*([\s\S]+)$/);
  if (m && !/\d$/.test(m[1].trim())) return '<b>' + m[1].trim() + '</b>: ' + m[2].trim();
  return String(t);
}

/* ── 장마다 블록 정리: 장식(로고·쪽 번호·반복 꼬리말) 걷기 · 제목 찾기 · 읽는 순서 ── */
function prepSlides(src) {
  const { W, H } = src, vis = src.slides.filter(s => !s.hidden);
  const rep = {}, imgRep = {};
  const tkey = sh => sh.paras.map(p => p.text).join('|') + '@' + Math.round(sh.y / H * 10);
  for (const s of vis) {
    const seen = new Set(), seenI = new Set();
    for (const sh of s.shapes) {
      if (sh.kind === 'text' && !/title/i.test(sh.phType || '')) { const k = tkey(sh); if (!seen.has(k)) { seen.add(k); rep[k] = (rep[k] || 0) + 1; } }
      if (sh.kind === 'pic' && !seenI.has(sh.path)) { seenI.add(sh.path); imgRep[sh.path] = (imgRep[sh.path] || 0) + 1; }
    }
  }
  const lim = Math.max(3, Math.ceil(vis.length * 0.45));
  let logo = null, logoN = 0;
  for (const [p, c] of Object.entries(imgRep)) if (c >= lim && c > logoN) { logo = p; logoN = c; }
  const ord = a => Math.round((a.y || 0) / (H * 0.06)) * 1e7 + (a.x || 0);
  const slides = src.slides.map(s => {
    const o = { n: s.n, hidden: s.hidden, notes: s.notes, title: '', sub: '', texts: [], pics: [], tables: [], charts: [], diagrams: [], foot: [], lines: 0, arrows: 0, filled: 0, chrome: [], all: [] };
    for (const sh of s.shapes) {
      const txt = sh.kind === 'text' ? txtOf(sh) : '';
      const chrome = ['dt', 'ftr', 'sldNum'].includes(sh.phType) ||
        (sh.kind === 'text' && !/title/i.test(sh.phType || '') && rep[tkey(sh)] >= lim && txt.length < 80) ||
        (sh.kind === 'text' && /^\s*[-–]?\s*\d{1,3}\s*[-–]?\s*$/.test(txt) && (sh.y > H * 0.82 || sh.y < H * 0.08)) ||
        (sh.kind === 'pic' && (imgRep[sh.path] >= lim || sh.w * sh.h > W * H * 0.85));
      if (chrome) { o.chrome.push(sh); continue; }
      o.all.push(sh);
      if (sh.kind === 'text') o.texts.push(sh);
      else if (sh.kind === 'pic') { if (sh.w * sh.h >= W * H * 0.004) o.pics.push(sh); }
      else if (sh.kind === 'table') o.tables.push(sh);
      else if (sh.kind === 'chart') o.charts.push(sh);
      else if (sh.kind === 'diagram') o.diagrams.push(sh);
      else if (sh.kind === 'line') o.lines++;
      if (/arrow|chevron/i.test(sh.prst || '')) o.arrows++;
      if ((sh.kind === 'shape' || sh.kind === 'text') && sh.fill) o.filled++;
    }
    let t = o.texts.find(x => x.phType === 'title' || x.phType === 'ctrTitle');
    if (!t) {
      const cand = o.texts.filter(x => !x.nopos && x.y < H * 0.24 && txtOf(x).length <= 90 && x.paras.length <= 3);
      const sz = x => Math.max(...x.paras.map(p => p.size || 18));
      cand.sort((a, b) => (sz(b) - sz(a)) || a.y - b.y);
      t = cand[0];
    }
    if (t) { o.title = txtOf(t).replace(/\s+/g, ' ').trim(); o.isCtr = t.phType === 'ctrTitle'; o.texts = o.texts.filter(x => x !== t); }
    const st = o.texts.find(x => x.phType === 'subTitle');
    if (st) { o.sub = txtOf(st); o.texts = o.texts.filter(x => x !== st); }
    o.foot = o.texts.filter(x => x.y > H * 0.8 && x.paras.every(p => /^\s*(※|\*|주\s*[)）:]|출처|자료\s*[:：]|source)/i.test(p.text) || (p.size && p.size <= 11)));
    o.texts = o.texts.filter(x => !o.foot.includes(x)).sort((a, b) => ord(a) - ord(b));
    o.pics.sort((a, b) => ord(a) - ord(b));
    return o;
  });
  return { slides, logo };
}

/* ── 차트 → 그래프 요소 ── */
function chartEls(c) {
  const cats = c.cats.map(x => String(x)), S = c.series, cap = c.title || '';
  const has = v => v !== '' && v != null;
  if (c.type === 'pie' || c.type === 'doughnut')
    return [{ kind: 'share', style: 'donut', caption: cap, unit: '', parts: cats.map((l, i) => ({ label: l || `항목 ${i + 1}`, value: S[0].vals[i] })).filter(p => has(p.value)) }];
  if (c.type === 'hbar' && S.length <= 2)
    return [{ kind: 'hbar', caption: cap, legend: S.length === 2 ? [S[0].name, S[1].name] : [], rows: cats.map((l, i) => ({ label: l, prev: S.length === 2 ? S[0].vals[i] : null, curr: S[S.length - 1].vals[i], bold: false })), timing: { duration: 1100, base_delay: 350, step: 90, pair_offset: 0.5 }, sync_numbers: true }];
  if ((c.type === 'col' || c.type === 'hbar') && cats.length <= 8)
    return [Object.assign({ kind: 'vbar', caption: cap, categories: cats, highlight_last: S.length === 1, timing: { duration: 1100, base_delay: 300, step: 110 }, sync_numbers: true },
      S.length === 1 ? { values: S[0].vals } : { series: S.map(s => ({ name: s.name, values: s.vals })) })];
  if (['col', 'hbar', 'line', 'area', 'radar'].includes(c.type))
    return [{ kind: 'line', caption: cap, categories: cats, series: S.map(s => ({ name: s.name, values: s.vals })), timing: { duration: 1400 } }];
  return [{ kind: 'table', caption: cap, columns: [''].concat(S.map(s => s.name)), rows: cats.map((l, i) => [l].concat(S.map(s => s.vals[i]))), numeric_columns: S.map((_, j) => j + 1), highlight_row_contains: '', reveal_step: 0.25 }];
}

/* ── 표 → 표·순위표·막대·선 ── */
function tableEls(rows, n, issues, where) {
  let R = rows.map(r => r.map(c => String(c == null ? '' : c).trim())).filter(r => r.some(Boolean));
  if (!R.length) return [];
  const nc = Math.max(...R.map(r => r.length));
  R = R.map(r => { const x = r.slice(); while (x.length < nc) x.push(''); return x; });
  const keep = [...Array(nc).keys()].filter(j => R.some(r => r[j]));
  R = R.map(r => keep.map(j => r[j]));
  const w = keep.length, isNum = c => NUMCELL.test(c);
  const yearLike = c => /^((19|20)\d{2}|'\d{2})(년|년도)?$/.test(c.replace(/\s/g, ''));
  const head = R.length > 1 && R[0].every(c => !isNum(c) || yearLike(c));
  const cols = head ? R[0] : [], body = head ? R.slice(1) : R;
  if (cols.length) for (let j = 1; j < cols.length; j++) if (cols[j] && cols[j] === cols[j - 1]) issues.push({ slide: n, type: 'header_duplicate', detail: `${where}: 표 머리글 「${cols[j]}」가 이웃 칸에 두 번 있습니다`, fixed: false });
  const numCols = [...Array(w).keys()].filter(j => { const cs = body.map(r => r[j]).filter(Boolean); return cs.length && cs.filter(isNum).length / cs.length >= 0.6; });
  const pn = c => { const v = parseFloat(String(c).replace(/[^\d.\-]/g, '')); return isFinite(v) ? v : null; };
  const totIdx = body.findIndex(r => /^(합계|총계|계|total|sum|전체)$/i.test(r[0].replace(/\s/g, '')));
  if (totIdx >= 0 && !body.some((r, i) => i !== totIdx && /소\s*계|subtotal/i.test(r[0]))) {
    for (const j of numCols) {
      if (j === 0) continue;
      const tv = pn(body[totIdx][j]); if (tv == null) continue;
      const parts = body.filter((r, i) => i !== totIdx).map(r => pn(r[j]));
      if (parts.some(v => v == null)) continue;
      const sum = parts.reduce((a, b) => a + b, 0);
      if (Math.abs(sum - tv) > Math.max(1, Math.abs(tv) * 0.005)) issues.push({ slide: n, type: 'number_mismatch', detail: `${where}: 「${cols[j] || (j + 1) + '번째 열'}」 합계 ${body[totIdx][j]} ≠ 항목 합 ${+sum.toFixed(4)}`, fixed: false });
    }
  }
  for (const j of numCols) {
    const units = new Set(body.map(r => r[j]).filter(isNum).map(c => (c.match(new RegExp(UNIT + '\\s*[)]?\\s*$')) || [''])[0].replace(/[)\s]/g, '')));
    if (units.size > 1) issues.push({ slide: n, type: 'unit_mismatch', detail: `${where}: 「${cols[j] || (j + 1) + '번째 열'}」 단위가 섞여 있습니다(${[...units].map(u => u || '단위 없음').join(', ')})`, fixed: false });
  }
  const rank = body.length >= 3 && body.every((r, i) => new RegExp('^' + (i + 1) + '\\s*(위|등)?\\.?$').test(r[0]));
  const label0 = !numCols.includes(0);
  if (!rank && label0 && totIdx < 0 && body.length >= 2 && body.length <= 10 && body.every(r => r.slice(1).every(c => !c || isNum(c)))) {
    if (w === 2 && numCols.includes(1)) return [{ kind: 'hbar', caption: cols.filter(Boolean).join(' · '), legend: [], rows: body.map(r => ({ label: r[0], prev: null, curr: r[1], bold: false })), timing: { duration: 1100, base_delay: 350, step: 90, pair_offset: 0.5 }, sync_numbers: true }];
    if (w === 3 && numCols.includes(1) && numCols.includes(2)) return [{ kind: 'hbar', caption: cols[0] || '', legend: [cols[1] || '이전', cols[2] || '현재'], rows: body.map(r => ({ label: r[0], prev: r[1], curr: r[2], bold: false })), timing: { duration: 1100, base_delay: 350, step: 90, pair_offset: 0.5 }, sync_numbers: true }];
  }
  if (cols.length >= 4 && label0 && cols.slice(1).every(c => /^((19|20)\d{2}|'\d{2}|\d{1,2}월|[1-4]분기|Q[1-4])/.test(c.replace(/\s/g, ''))) && body.length <= 4 && body.every(r => r.slice(1).every(c => !c || isNum(c)))) {
    const cats = cols.slice(1), series = body.map(r => ({ name: r[0], values: r.slice(1) }));
    if (series.length === 1 && cats.length <= 7) return [{ kind: 'vbar', caption: cols[0] ? `${cols[0]} · ${series[0].name}` : series[0].name, categories: cats, values: series[0].values, highlight_last: true, timing: { duration: 1100, base_delay: 300, step: 110 }, sync_numbers: true }];
    return [{ kind: 'line', caption: cols[0] || '', categories: cats, series, timing: { duration: 1400 } }];
  }
  return [{ kind: 'table', columns: cols, rows: body, numeric_columns: numCols, highlight_row_contains: '', reveal_step: 0.25, _rank: rank }];
}

/* ── 글 → kpi·전후·연혁·절차·카드·목록·원본 배치 ── */
function textEls(s, ctx) {
  const { W, H } = ctx;
  const blocks = s.texts.map(b => ({ ...b, paras: b.paras.map(p => ({ ...p })) }));
  if (!blocks.length) return { els: [] };
  const els = [];
  let mode = null;
  /* ① 전후 비교 「120 → 145」 */
  const ba = [];
  for (const b of blocks) for (const p of b.paras) { const m = p.text.match(ARROW); if (m && p.text.length <= 70 && (p.text.match(ARROWS) || []).length === 1) ba.push({ b, p, m }); }
  if (ba.length >= 1 && ba.length <= 3) {
    for (const { b, p, m } of ba) {
      let label = p.text.replace(m[0], '').replace(/[:：\-–(（]+\s*$/, '').replace(/^\s*[:：\-–)）]+/, '').trim();
      if (!label) { const o = b.paras.filter(q => q !== p && !q._used); label = o.map(q => q.text).join(' ').trim(); o.forEach(q => q._used = true); }
      p._used = true;
      els.push({ kind: 'kpi', label: label || s.title, prev: m[1].trim(), value: m[2].trim(), better: LOWER_BETTER.test(label) ? 'lower' : 'higher' });
    }
    mode = ba.length === 1 ? 'before_after' : 'kpi';
  }
  let rest = () => blocks.map(b => ({ ...b, paras: b.paras.filter(p => !p._used) })).filter(b => b.paras.length && !b._used);
  /* ② 핵심 수치 카드 */
  if (!mode) {
    const R = rest(), kp = [];
    const labelOnly = R.filter(b => b.paras.length <= 2 && txtOf(b).length <= 30 && !b.paras.some(p => NUMPARA.test(p.text)));
    for (const b of R) {
      if (b.paras.length > 4 || txtOf(b).replace(/\s/g, '').length > 60) continue;
      const np = b.paras.find(p => NUMPARA.test(p.text)); if (!np) continue;
      let delta = null; const others = [];
      for (const p of b.paras) {
        if (p === np) continue;
        const dm = p.text.match(DELTA);
        if (dm && !delta && p.text.replace(dm[0], '').trim().length <= 16) delta = { value: dm[2].trim(), direction: /[▼▽↓]|감소|하락/.test(dm[1]) ? 'down' : 'up', suffix: '', note: p.text.replace(dm[0], '').trim() };
        else others.push(p.text);
      }
      kp.push({ b, np, label: others.join(' '), delta });
    }
    const usedLab = new Set();
    for (const k of kp) {
      if (k.label) continue;
      let best = null, bd = 1e18;
      for (const lb of labelOnly) {
        if (usedLab.has(lb)) continue;
        const dx = Math.abs((k.b.x + k.b.w / 2) - (lb.x + lb.w / 2));
        const dy = lb.y >= k.b.y ? lb.y - (k.b.y + k.b.h) : k.b.y - (lb.y + lb.h);
        if (dx < Math.max(k.b.w, lb.w) * 0.6 && dy < 2.5 * Math.max(k.b.h, lb.h) && Math.abs(dy) < bd) { bd = Math.abs(dy); best = lb; }
      }
      if (best) { usedLab.add(best); k.label = txtOf(best).replace(/\n/g, ' '); k.lab = best; }
    }
    const big = kp.length === 1 && (kp[0].np.size || 0) >= 24;
    if ((kp.length >= 2 && kp.length <= 6) || big) {
      for (const k of kp) {
        k.b.paras.forEach(p => p._used = true);
        if (k.lab) blocks.find(b => b.id === k.lab.id).paras.forEach(p => p._used = true);
        const e = { kind: 'kpi', label: k.label || '', value: k.np.text.trim(), better: LOWER_BETTER.test(k.label) ? 'lower' : 'higher' };
        if (k.delta) { e.delta = { value: k.delta.value, direction: k.delta.direction, suffix: '' }; if (k.delta.note) e.label = (e.label + ' ' + k.delta.note).trim(); }
        els.push(e);
      }
      blocks.forEach(b => { const o = rest().find(x => x.id === b.id); if (!o) b._used = true; });
      mode = 'kpi';
    }
  }
  const R = rest();
  const lv0 = R.flatMap(b => b.paras.filter(p => !p.lvl));
  const flat = R.flatMap(b => b.paras);
  const cxy = b => [b.x + b.w / 2, b.y + b.h / 2];
  /* ③ 연혁(날짜로 시작하는 줄) */
  const dated = lv0.filter(p => DATE.test(p.text));
  const dateOnly = R.filter(b => b.paras.length === 1 && DATE.test(b.paras[0].text) && b.paras[0].text.replace(DATE, '').trim().length === 0);
  if (dated.length >= 3 && dated.length <= 8 && dated.length >= lv0.length * 0.5 && dateOnly.length < 3) {
    const pts = []; const lead = [];
    for (const p of flat) {
      const m = !p.lvl && p.text.match(DATE);
      if (m) pts.push({ when: m[1].trim(), title: p.text.slice(m[0].length).trim(), text: '' });
      else if (pts.length) pts[pts.length - 1].text += (pts[pts.length - 1].text ? '\n' : '') + p.text;
      else lead.push(p.text);
    }
    if (lead.length) els.push({ kind: 'callout', tone: 'info', html: lead.join('\n') });
    els.push({ kind: 'timeline', points: pts });
    return { els, type: 'timeline' };
  }
  if (dateOnly.length >= 3 && dateOnly.length <= 8) {
    const others = R.filter(b => !dateOnly.includes(b)), used = new Set();
    const pts = dateOnly.sort((a, b) => a.x - b.x || a.y - b.y).map(d => {
      let best = null, bd = 1e18;
      for (const o of others) { if (used.has(o)) continue; const [x1, y1] = cxy(d), [x2, y2] = cxy(o); const dist = Math.hypot((x2 - x1) * 1.5, y2 - y1); if (dist < bd && dist < H * 0.45) { bd = dist; best = o; } }
      if (best) used.add(best);
      const bt = best ? best.paras.map(p => p.text) : [];
      return { when: d.paras[0].text.trim(), title: bt[0] || '', text: bt.slice(1).join('\n') };
    });
    const left = others.filter(o => !used.has(o)).flatMap(b => b.paras.map(p => p.text));
    if (left.length) els.push({ kind: 'callout', tone: 'info', html: left.join('\n') });
    els.push({ kind: 'timeline', points: pts });
    return { els, type: 'timeline' };
  }
  /* ④ 절차 */
  const stepped = lv0.filter(p => STEP.test(p.text));
  if (stepped.length >= 3 && stepped.length <= 7 && stepped.length >= lv0.length * 0.6) {
    const steps = [], lead = [];
    for (const p of flat) {
      const m = !p.lvl && p.text.match(STEP);
      if (m) { const t = p.text.slice(m[0].length).split('\n'); steps.push({ title: t[0].trim(), text: t.slice(1).join('\n') }); }
      else if (steps.length) steps[steps.length - 1].text += (steps[steps.length - 1].text ? '\n' : '') + p.text;
      else lead.push(p.text);
    }
    if (lead.length) els.push({ kind: 'callout', tone: 'info', html: lead.join('\n') });
    els.push({ kind: 'process', steps });
    return { els, type: 'process' };
  }
  const row = R.filter(b => !b.nopos);
  if (row.length >= 3 && row.length <= 7 && s.arrows >= 2) {
    const yc = row.map(b => b.y + b.h / 2), my = yc.reduce((a, b) => a + b, 0) / yc.length;
    if (yc.every(y => Math.abs(y - my) < H * 0.09)) {
      els.push({ kind: 'process', steps: row.sort((a, b) => a.x - b.x).map(b => ({ title: b.paras[0].text, text: b.paras.slice(1).map(p => p.text).join('\n') })) });
      return { els, type: 'process' };
    }
  }
  /* ⑤ 카드(머리말 + 내용 상자 3~8개) */
  const headed = R.filter(b => b.paras.length >= 2 && b.paras[0].text.length <= 30);
  const ws = R.map(b => b.w).filter(Boolean);
  if (R.length >= 3 && R.length <= 8 && headed.length === R.length && Math.max(...ws) <= Math.min(...ws) * 2.2) {
    els.push({ kind: 'cards', columns: R.length === 4 ? 4 : R.length <= 3 ? R.length : (R.length % 3 === 0 ? 3 : 4), items: R.map(b => ({ badge: '', color: '', title: b.paras[0].text, fields: [], text: b.paras.slice(1).map(p => p.text).join('\n') })) });
    return { els, type: mode || 'cards' };
  }
  const heads = R.filter(b => b.paras.length === 1 && b.paras[0].text.length <= 24);
  if (heads.length >= 3 && heads.length <= 6) {
    const used = new Set(), items = [];
    for (const h of heads) {
      const below = R.filter(b => !heads.includes(b) && !used.has(b) && b.y >= h.y + h.h * 0.5 && Math.abs((b.x + b.w / 2) - (h.x + h.w / 2)) < Math.max(b.w, h.w) * 0.5).sort((a, b) => a.y - b.y)[0];
      if (!below) break;
      used.add(below); items.push({ badge: '', color: '', title: h.paras[0].text, fields: [], text: txtOf(below) });
    }
    if (items.length === heads.length) {
      const left = R.filter(b => !heads.includes(b) && !used.has(b)).flatMap(b => b.paras.map(p => p.text));
      if (left.length) els.push({ kind: 'callout', tone: 'info', html: left.join('\n') });
      els.push({ kind: 'cards', columns: items.length === 4 ? 4 : Math.min(3, items.length), items });
      return { els, type: mode || 'cards' };
    }
  }
  /* ⑥ 도형으로 짠 복잡한 장 → 원본 배치 다시 그리기 */
  const xs = row.map(b => b.x + b.w / 2), spread = xs.length ? (Math.max(...xs) - Math.min(...xs)) / W : 0;
  if (!mode && R.length >= 6 && (s.filled >= 3 || s.arrows + s.lines >= 2) && spread > 0.35) return { els: [], free: true };
  /* ⑦ 목록 */
  const items = [];
  for (const b of R) {
    const p0 = b.paras[0], others = b.paras.slice(1);
    const lead = b.paras.length >= 2 && p0.text.length <= 30 && !p0.lvl && (p0.bold || (p0.size || 0) > Math.max(...others.map(p => p.size || 0)));
    b.paras.forEach((p, i) => {
      if (lead && i === 0) items.push({ icon: iconFor(p.text), html: '<b>' + p.text + '</b>', level: 0 });
      else items.push({ icon: iconFor(p.text), html: richLine(p.text), level: Math.min(2, (p.lvl || 0) + (lead ? 1 : 0)) });
    });
  }
  if (items.length) els.push({ kind: 'bullets', items });
  return { els, type: mode || 'bullets' };
}

function freeEl(s, ctx) {
  const { W, H } = ctx;
  const boxes = s.all.filter(sh => !sh.nopos && (sh.kind === 'text' || sh.kind === 'pic' || (sh.kind === 'shape' && sh.fill))).map(sh => ({
    x: sh.x / W, y: sh.y / H, w: sh.w / W, h: sh.h / H, fill: sh.fill || null, radius: /round/i.test(sh.prst || ''),
    color: sh.kind === 'text' ? (sh.paras.find(p => p.color) || {}).color || (sh.fill && luminance(sh.fill) < 0.35 ? '#ffffff' : null) : null,
    anchor: sh.anchor, align: sh.kind === 'text' ? ({ ctr: 'center', r: 'right' }[sh.paras[0].algn] || 'left') : 'left',
    img: sh.kind === 'pic' ? sh.media : null,
    paras: sh.kind === 'text' ? sh.paras.map(p => ({ text: p.text, size: p.size || 18, bold: p.bold, lvl: p.lvl })) : null
  })).filter(b => b.w > 0 && b.h > 0);
  return { kind: 'free', w: W, h: H, wpt: W / 12700, boxes };
}

/* ── 덱 설계 ── */
function designDeck(src, opts = {}) {
  const issues = [], out = [];
  for (const sk of src.skipped || []) issues.push({ slide: sk.n || 0, type: 'uncertain_read', detail: `그리지 못한 개체: ${sk.what}`, fixed: false });
  const palette = Object.assign({}, DEFAULT_PALETTE);
  const th = src.theme || {};
  const ok = h => h && luminance(h) > 0.02 && luminance(h) < 0.55;
  if (opts.sourceColors !== false) { if (ok(th.accent1)) palette.primary = th.accent1; if (ok(th.accent2) && th.accent2 !== palette.primary) palette.secondary = th.accent2; }
  if (opts.colors) Object.assign(palette, opts.colors);
  let logo = null;
  if (src.type === 'pptx') {
    const P = prepSlides(src), ctx = { W: src.W, H: src.H };
    if (P.logo) { const id = Object.keys(src.media).find(k => src.media[k].path === P.logo); logo = id || null; }
    const vis = P.slides.filter(s => !s.hidden);
    let sec = null, secNo = 0, prevSig = null;
    vis.forEach((s, vi) => {
      const sig = [s.title, s.texts.map(txtOf).join('|'), s.tables.map(t => JSON.stringify(t.rows)).join(), s.charts.length, s.pics.map(p => p.path).join()].join('#');
      if (prevSig && sig === prevSig && sig.replace(/[#|]/g, '').length > 3) { issues.push({ slide: s.n, type: 'merged', detail: `슬라이드 ${s.n}은 앞 장과 내용이 같아 합쳤습니다`, fixed: true }); return; }
      prevSig = sig;
      const allT = s.texts.flatMap(b => b.paras.map(p => p.text));
      const chars = allT.join('').replace(/\s/g, '').length;
      const heavy = s.tables.length + s.charts.length + s.diagrams.length;
      const base = { source: [`원본 위치: 슬라이드 ${s.n}`], original_title: s.title, speaker_note: s.notes || undefined };
      const foot = s.foot.flatMap(b => b.paras.map(p => p.text));
      const footEls = foot.length ? [{ kind: 'note', text: foot.join('\n') }] : [];
      /* 표지 */
      if (vi === 0 || (s.isCtr && vi < 2 && !heavy)) {
        const lines = allT.slice();
        const title = s.title || lines.shift() || src.title || src.name;
        const sub = s.sub || (lines.length && lines[0].length > 12 ? lines.shift() : '');
        out.push({ ...base, type: 'title', layout: 'full', number_label: '', tag: '', title, subtitle: sub, presenter: lines.join(' · '), elements: footEls });
        return;
      }
      /* 마무리 */
      if (vi === vis.length - 1 && !heavy && chars < 120 && /(감사|thank|Q\s*&\s*A|경청|질의|문의)/i.test(s.title + ' ' + allT.join(' '))) {
        const lines = allT.slice(); const title = s.title || lines.shift();
        out.push({ ...base, type: 'title', layout: 'full', number_label: '', tag: '', title, subtitle: lines.join('\n'), presenter: '', elements: footEls, closing: true });
        return;
      }
      /* 원본 목차 */
      if (/^(목차|차례|contents|agenda|순서|index)$/i.test(s.title.replace(/\s/g, '')) && !heavy) {
        const items = allT.flatMap(t => t.split('\n')).map(t => t.trim()).filter(Boolean).map((t, i) => { const m = t.match(/^\s*(\d{1,2}|[IVX]+|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])\s*[.)]?\s+(.+)$/); return { no: m ? (/^\d+$/.test(m[1]) ? pad2(m[1]) : m[1]) : pad2(i + 1), title: m ? m[2] : t }; });
        out.push({ ...base, type: 'agenda', layout: 'full', number_label: '', tag: '', title: s.title, elements: [{ kind: 'agenda', items }].concat(footEls), _origAgenda: true });
        return;
      }
      /* 장 구분 */
      if (!heavy && !s.pics.length && (s.title || allT.length === 1) && chars <= 40) {
        const t0 = s.title || allT[0];
        const m = t0.match(/^\s*(\d{1,2}|[IVX]{1,4}|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ])\s*[.)]?\s+(.+)$/);
        secNo++;
        const no = m ? (/^\d+$/.test(m[1]) ? pad2(m[1]) : m[1]) : pad2(secNo);
        sec = { no, title: m ? m[2] : t0 };
        out.push({ ...base, type: 'section', layout: 'full', number_label: no, tag: '', title: sec.title, subtitle: (s.title ? allT : allT.slice(1)).join(' '), elements: footEls });
        return;
      }
      /* 본문 */
      let els = [], type = null, free = false, tables = [];
      for (const c of s.charts) els.push(...chartEls(c.chart));
      for (const t of s.tables) for (const e of tableEls(t.rows, s.n, issues, `슬라이드 ${s.n}`)) { if (e.kind === 'table') tables.push(e); else els.push(e); }
      for (const d of s.diagrams) els.push(d.items.length >= 3 && d.items.length <= 7 && d.items.every(x => x.length <= 60) ? { kind: 'process', steps: d.items.map(x => ({ title: x, text: '' })) } : { kind: 'bullets', items: d.items.map(x => ({ icon: iconFor(x), html: richLine(x) })) });
      const tx = textEls(s, ctx);
      if (tx.free && !els.length && !tables.length) { free = true; els = [freeEl(s, ctx)]; type = 'free'; }
      else { type = tx.type; els = (tx.els || []).filter(e => e.kind === 'kpi').concat(els, tables, (tx.els || []).filter(e => e.kind !== 'kpi')); }
      if (!free) for (const p of s.pics) els.push({ kind: 'image', src_ref: p.media, alt: '' });
      const first = els.find(e => HEAVY.includes(e.kind));
      if (tables.some(t => t._rank)) type = 'ranking';
      else if (first && type !== 'before_after') type = { hbar: 'hbar_compare', vbar: 'vbar_trend', line: 'line_trend', share: 'share', table: 'table', image: type === 'bullets' ? 'image' : type, free: 'free' }[first.kind] || type;
      tables.forEach(t => delete t._rank);
      if (!els.length) els.push({ kind: 'note', text: '(이 장에는 옮길 내용이 없습니다)' });
      /* 배치 */
      const hv = els.filter(e => HEAVY.includes(e.kind)), lt = els.filter(e => ['bullets', 'callout', 'cards', 'process', 'timeline'].includes(e.kind));
      let layout = 'full';
      const kp = els.filter(e => e.kind === 'kpi'), onlyImg = hv.length && hv.every(e => e.kind === 'image');
      if (hv.length && lt.length && !lt.some(e => ['process', 'timeline', 'cards'].includes(e.kind))) { layout = 'split_left_right'; els.forEach(e => { e.col = onlyImg ? (e.kind === 'image' ? 'right' : 'left') : (lt.includes(e) ? 'right' : 'left'); }); }
      else if (onlyImg && (kp.length || lt.length)) { layout = 'split_left_right'; els.forEach(e => { e.col = e.kind === 'image' ? 'right' : 'left'; }); }
      else if (hv.length >= 2 && hv.length <= 4 && !lt.length && hv.filter(e => e.kind !== 'image').length >= 2) layout = hv.length === 2 ? 'split_left_right' : 'grid';
      const mk = (elements, part) => ({ ...base, type: type || 'bullets', layout, number_label: sec ? sec.no : '', tag: (sec ? sec.title : '') + (part ? ` (${part})` : ''), title: s.title || (allT[0] || '').slice(0, 60), elements: elements.concat(footEls) });
      /* 넘치면 나누기(최대 2장) */
      const bl = els.find(e => e.kind === 'bullets'), tb = els.find(e => e.kind === 'table');
      const blChars = bl ? bl.items.reduce((t, i) => t + String(i.html).length, 0) : 0;
      if (bl && els.length === 1 && (bl.items.length > 12 || blChars > 760)) {
        let acc = 0, cut = bl.items.length; for (let i = 0; i < bl.items.length; i++) { acc += String(bl.items[i].html).length; if (acc > blChars / 2 && bl.items[i + 1] && !(bl.items[i + 1].level > 0)) { cut = i + 1; break; } }
        out.push(mk([{ ...bl, items: bl.items.slice(0, cut) }], '1/2'), mk([{ ...bl, items: bl.items.slice(cut) }], '2/2'));
      } else if (tb && els.length === 1 && tb.rows.length > 14) {
        const h = Math.ceil(tb.rows.length / 2);
        out.push(mk([{ ...tb, rows: tb.rows.slice(0, h) }], '1/2'), mk([{ ...tb, rows: tb.rows.slice(h) }], '2/2'));
      } else out.push(mk(els));
    });
  } else {
    /* 엑셀·CSV */
    out.push({ source: [src.name], type: 'title', layout: 'full', number_label: '', tag: '', title: src.title, original_title: src.title, subtitle: `시트 ${src.sheets.length}개`, presenter: '', elements: [] });
    src.sheets.forEach((sh, k) => {
      let rows = sh.rows;
      if (rows.length > 41) { issues.push({ slide: out.length + 1, type: 'aggregated', detail: `시트 「${sh.name}」 ${rows.length - 1}행 가운데 앞 40행만 보여 줍니다`, fixed: false }); rows = rows.slice(0, 41); }
      const els = tableEls(rows, out.length + 1, issues, `시트 ${sh.name}`);
      const e = els[0]; if (!e) return;
      const type = e.kind === 'table' ? (e._rank ? 'ranking' : 'table') : { hbar: 'hbar_compare', vbar: 'vbar_trend', line: 'line_trend' }[e.kind];
      delete e._rank;
      const base = { source: [`시트 ${sh.name}`], type, layout: 'full', number_label: pad2(k + 1), tag: '', title: sh.name, original_title: sh.name };
      if (e.kind === 'table' && e.rows.length > 14) { const h = Math.ceil(e.rows.length / 2); out.push({ ...base, tag: '(1/2)', elements: [{ ...e, rows: e.rows.slice(0, h) }] }, { ...base, tag: '(2/2)', elements: [{ ...e, rows: e.rows.slice(h) }] }); }
      else out.push({ ...base, elements: [e] });
    });
  }
  /* 범위 표기 불일치 */
  const ranges = new Map();
  JSON.stringify(out).replace(/(\d+)\s*[-~∼]\s*(\d+)/g, (m, x, y) => { ranges.set(`${x}-${y}`, [+x, +y]); return m; });
  const rl = [...ranges.values()];
  for (let i = 0; i < rl.length; i++) for (let j = i + 1; j < rl.length; j++) {
    const [a, b] = rl[i], [c, d] = rl[j];
    if ((b === d && Math.abs(a - c) === 1) || (a === c && Math.abs(b - d) === 1)) issues.push({ slide: 0, type: 'range_format', detail: `범위 표기가 섞여 있습니다: ${a}-${b} / ${c}-${d}`, fixed: false });
  }
  /* 목차(5장 이상) */
  if (opts.agenda !== false && !out.some(s => s._origAgenda)) {
    const body = out.filter(s => s.type !== 'title');
    if (body.length >= 5) {
      const secs = out.filter(s => s.type === 'section');
      let items = secs.length >= 2 ? secs.map(s => ({ no: s.number_label, title: s.title })) : [];
      if (!items.length) { const seen = new Set(); body.forEach(s => { const t = String(s.title || '').trim(); if (t && !seen.has(t)) { seen.add(t); items.push({ no: pad2(items.length + 1), title: t }); } }); if (items.length > 12) items = []; }
      if (items.length >= 2) { const at0 = out[0] && out[0].type === 'title' ? 1 : 0; out.splice(at0, 0, { source: ['자동: 목차'], type: 'agenda', layout: 'full', number_label: '', tag: '', title: '목차', original_title: '', elements: [{ kind: 'agenda', items }], _auto: true }); }
    }
  }
  out.forEach((s, i) => { s.id = i + 1; delete s._origAgenda; });
  const deck = {
    title: (out[0] && out[0].title) || src.title || src.name, source_type: src.type, stage: { width: 1600, height: 900 }, palette,
    font: 'IBM Plex Sans KR', easing: 'cubic-bezier(.33,1,.68,1)', replay_on_enter: true, trigger: 'navigation', reduced_motion: 'show_final',
    protagonist: opts.protagonist || null
  };
  return { deck, slides: out, issues, logo };
}

/* ── 숫자 대장 · 검수 ── */
function numberRegistry(src) {
  const all = new Set(), content = new Map();
  const add = (s, n, keep) => numsIn(s).forEach(k => { all.add(k); if (keep) content.set(k, content.get(k) || n); });
  if (src.type === 'pptx') {
    const P = prepSlides(src);
    add(src.title, 0, false); add(src.name, 0, false);
    for (const s of P.slides) {
      if (s.hidden) continue;
      const k = s.n;
      [...s.chrome].forEach(sh => sh.paras && sh.paras.forEach(p => add(p.text, k, false)));
      add(s.title, k, true); add(s.sub, k, true); add(s.notes, k, true);
      s.texts.concat(s.foot).forEach(b => b.paras.forEach(p => add(p.text, k, true)));
      s.tables.forEach(t => t.rows.forEach(r => r.forEach(c => add(c, k, true))));
      s.charts.forEach(c => { add(c.chart.title, k, true); c.chart.cats.forEach(x => add(x, k, true)); c.chart.series.forEach(se => { add(se.name, k, true); se.vals.forEach(v => add(v, k, true)); se.raw.forEach(v => add(v, k, false)); }); });
      s.diagrams.forEach(d => d.items.forEach(x => add(x, k, true)));
    }
  } else src.sheets.forEach((sh, i) => { add(sh.name, i + 1, true); sh.rows.forEach(r => r.forEach(c => add(c, i + 1, true))); });
  return { all, content };
}
const SKIP_KEYS = new Set(['timing', 'count', 'stage', 'palette', 'font', 'easing', 'source', 'src_ref', 'id', 'type', 'layout', 'kind', 'icon', 'style', 'color', 'number_label', 'decimals', 'max', 'reveal_step', 'numeric_columns', 'better', 'direction', 'highlight_last', 'sync_numbers', 'theme', 'source_type', 'replay_on_enter', 'trigger', 'reduced_motion', 'category_colors', 'columns_n', 'img', 'boxes_geom', 'w', 'h', 'x', 'y', 'wpt', 'size', 'lvl', 'level', 'no', 'col', 'anchor', 'align', 'fill', 'radius', '_auto', 'closing']);
function collectNums(obj, key, out, where) {
  if (obj == null) return;
  if (Array.isArray(obj)) { obj.forEach(v => collectNums(v, key, out, where)); return; }
  if (typeof obj === 'object') { for (const k in obj) { if (SKIP_KEYS.has(k) || k[0] === '_' || (k === 'columns' && typeof obj[k] === 'number')) continue; collectNums(obj[k], k, out, where); } return; }
  if (typeof obj === 'number') { const k = normNum(obj); if (k) out.has(k) || out.set(k, where); return; }
  if (typeof obj === 'string') numsIn(obj.replace(/<[^>]+>/g, ' ')).forEach(k => { out.has(k) || out.set(k, where); });
}
function auditDesign(design, reg) {
  const used = new Map();
  collectNums(design.deck && design.deck.title, 'title', used, 0);
  (design.slides || []).forEach(s => { if (s._auto) return; collectNums(s, '', used, s.id); });
  const invented = [...used].filter(([k]) => !reg.all.has(k)).map(([k, w]) => ({ num: k, slide: w }));
  const missing = [...reg.content].filter(([k]) => !used.has(k)).map(([k, n]) => ({ num: k, src: n }));
  return { invented, missing, usedCount: used.size, regCount: reg.content.size };
}

/* ── AI 에게 보낼 원본 개요 ── */
function visibleSlideNos(src) {
  return src.type === 'pptx' ? src.slides.filter(s => !s.hidden).map(s => s.n) : [];
}
function outlineText(src, only) {
  const L = [];
  if (src.type === 'pptx') {
    const P = prepSlides(src), all = P.slides.filter(s => !s.hidden);
    const vis = only ? all.filter(s => only.includes(s.n)) : all;
    L.push(`파일: ${src.name} (PPT · 보이는 장 ${all.length} · 숨긴 장 ${P.slides.length - all.length})` + (only ? ` — 이번에 보내는 장: 슬라이드 ${vis.map(s => s.n).join(', ')}` : ''));
    const th = src.theme || {};
    L.push(`원본 테마 색: ${['dk2', 'accent1', 'accent2', 'accent3', 'accent4'].filter(k => th[k]).map(k => `${k} ${th[k]}`).join(', ') || '없음'}`);
    if (P.logo) L.push(`원본 로고: 장마다 되풀이되는 그림(이미 앱이 표지·머리띠에 넣으므로 image 요소로 쓰지 않는다)`);
    for (const s of vis) {
      L.push('', `## 슬라이드 ${s.n}`, `제목: ${s.title || '(없음)'}`);
      if (s.sub) L.push(`부제: ${s.sub.replace(/\n/g, ' / ')}`);
      for (const b of s.texts) for (const p of b.paras) L.push(`${'  '.repeat(p.lvl || 0)}- ${p.text.replace(/\n/g, ' / ')}`);
      for (const t of s.tables) { L.push('[표]'); t.rows.forEach(r => L.push('| ' + r.map(c => String(c).replace(/\n/g, ' ')).join(' | ') + ' |')); }
      for (const c of s.charts) { const ch = c.chart; L.push(`[차트 ${ch.type}${ch.grouping ? '/' + ch.grouping : ''}] 제목: ${ch.title || '(없음)'}`, `  카테고리: ${ch.cats.join(', ')}`); ch.series.forEach(se => L.push(`  계열 「${se.name}」: ${se.vals.join(', ')}`)); }
      for (const d of s.diagrams) L.push(`[도식] ${d.items.join(' → ')}`);
      for (const p of s.pics) L.push(`[그림 ${p.media}] 가로 ${Math.round(p.w / src.W * 100)}% · 세로 ${Math.round(p.h / src.H * 100)}%`);
      for (const f of s.foot) L.push(`[각주] ${txtOf(f).replace(/\n/g, ' / ')}`);
      if (s.notes) L.push(`[발표자 노트] ${s.notes.replace(/\n/g, ' / ')}`);
    }
  } else {
    L.push(`파일: ${src.name} (엑셀/CSV · 시트 ${src.sheets.length}개)`);
    for (const sh of src.sheets) { L.push('', `## 시트 ${sh.name} (${sh.rows.length}행)`); sh.rows.slice(0, 200).forEach(r => L.push('| ' + r.join(' | ') + ' |')); if (sh.rows.length > 200) L.push(`(이하 ${sh.rows.length - 200}행 생략)`); }
  }
  if ((src.skipped || []).length) L.push('', '[판독하지 못한 개체] ' + src.skipped.map(x => `슬라이드 ${x.n}: ${x.what}`).join(', '));
  return L.join('\n');
}

/* ── AI 답 읽기 ── */
function parseLooseJson(text) {
  let t = String(text || '').trim();
  const bm = t.match(/###BEGIN###([\s\S]*?)###END###/); if (bm) t = bm[1];
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
  const a = t.indexOf('{'), b = t.lastIndexOf('}');
  if (a < 0 || b < a) throw new Error('JSON 을 찾지 못했습니다.');
  t = t.slice(a, b + 1);
  try { return JSON.parse(t); } catch (e) {
    const fixed = t.replace(/,\s*([}\]])/g, '$1').replace(/[“”]/g, '"');
    try { return JSON.parse(fixed); } catch (e2) { throw new Error('JSON 형식 오류: ' + e.message); }
  }
}
function normalizeAiDesign(obj, src, ours) {
  if (!obj || !Array.isArray(obj.slides)) throw new Error('slides 배열이 없습니다.');
  const deck = Object.assign({}, ours.deck, obj.deck || {});
  const pal = Object.assign({}, ours.deck.palette);
  const okHex = v => typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v.trim());
  if (obj.deck && obj.deck.palette) for (const k of ['primary', 'secondary', 'alert', 'prev', 'up', 'down']) if (okHex(obj.deck.palette[k])) pal[k] = obj.deck.palette[k];
  if (obj.deck && obj.deck.palette && obj.deck.palette.category_colors) pal.category_colors = obj.deck.palette.category_colors;
  deck.palette = pal;
  deck.stage = { width: 1600, height: 900 };
  const media = (src && src.media) || {};
  const slides = obj.slides.map((s, i) => {
    const o = Object.assign({}, s);
    o.id = i + 1;
    o.elements = Array.isArray(s.elements) ? s.elements.filter(e => e && e.kind) : [];
    o.elements.forEach(e => {
      if (e.kind === 'image' && e.src_ref && !media[e.src_ref]) { const m = String(e.src_ref).match(/img\d+_\d+/); if (m && media[m[0]]) e.src_ref = m[0]; }
    });
    if (!o.title) o.title = o.original_title || '';
    return o;
  });
  return { deck, slides, issues: Array.isArray(obj.issues) ? obj.issues : [], logo: ours.logo };
}
