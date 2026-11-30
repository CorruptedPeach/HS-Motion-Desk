/* HS Motion Deck 발표 플레이어 — 단일 HTML 안에서 돈다. 데이터: #deck-data(JSON)
 * 조작: → ← 스페이스 PageUp/Down Home End · F 전체 화면 · N 발표자 노트
 * 연출: 슬라이드에 들어올 때마다 처음부터 다시 재생. 그래프와 숫자는 같은 지연·지속·속도 곡선.
 */
(function () {
  'use strict';
  var D = JSON.parse(document.getElementById('deck-data').textContent);
  var deck = D.deck || {}, SL = D.slides || [], MEDIA = D.media || {};
  var EASE = 'cubic-bezier(.33,1,.68,1)';
  var REDUCE = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var HM = String(window.HSMD_MODE || '');
  var PRINT = /print|pdf/.test(location.hash) || /print|pdf/.test(HM) || !!window.__PRINT__;
  var AUTOPRINT = PRINT && !/pdf/.test(location.hash) && HM !== 'pdf';
  var BUDGET = 2500;
  var protag = String(deck.protagonist || '').trim();
  var stage = document.getElementById('stage');
  var cur = 0, token = 0, timers = [], posts = [], errors = [], overflow = [];

  /* ── 팔레트 ── */
  var pal = deck.palette || {}, rs = document.documentElement.style;
  ['primary', 'secondary', 'alert', 'prev', 'up', 'down'].forEach(function (k) { if (pal[k]) rs.setProperty('--' + k, pal[k]); });
  if (deck.theme === 'dark') document.body.classList.add('dark');
  if (/^c-[a-z]+$/.test(deck.concept || '')) document.body.classList.add(deck.concept);
  var SERIES = [pal.primary || '#1c4f9c', pal.secondary || '#2f8f83', pal.alert || '#d98a00', '#6d8fc9', '#7bb7a4', '#c9a227', '#8a94a6', '#d0675a'];
  var catColors = pal.category_colors || {};

  /* ── 도우미 ── */
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function rich(s) { return esc(s).replace(/&lt;(\/?)b&gt;/g, '<$1b>').replace(/\n/g, '<br>'); }
  function fmt(v, d, comma) {
    var s = Math.abs(v).toFixed(d);
    if (comma) { var p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); s = p.join('.'); }
    return (v < 0 && Number(s.replace(/,/g, '')) !== 0 ? '-' : '') + s;
  }
  function toNum(v) {
    if (v == null || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? v : null;
    var m = String(v).replace(/,/g, '').match(/[-+]?\d*\.?\d+/);
    return m ? parseFloat(m[0]) : null;
  }
  /* 값 → 화면 글자. 문자열이면 원문 그대로, 숫자면 decimals·쉼표·앞뒤 글자로 */
  function vtext(v, o) {
    o = o || {};
    if (v == null || v === '') return '';
    if (typeof v === 'string') return v;
    var d = o.decimals != null ? o.decimals : ((String(v).split('.')[1] || '').length);
    var c = o.comma != null ? o.comma : Math.abs(v) >= 1000;
    return (o.prefix || '') + fmt(v, d, c) + (o.suffix || '');
  }
  function countable(t) {
    t = String(t);
    if (/\d\s*[-~–]\s*\d/.test(t)) return false;             // 범위
    if (/\d{2,4}[.\/-]\d{1,2}([.\/-]\d{1,2})?/.test(t)) return false; // 날짜
    if (/^\s*0\d/.test(t)) return false;                     // 코드·전화
    if (/(19|20)\d{2}\s*년/.test(t)) return false;
    return /\d/.test(t);
  }
  /* 숫자 칸: 최종 글자는 원문 그대로. data-d(기준 지연)·data-o(고정 지연)·data-t(지속) */
  function cnt(fin, d, t, from, extra) {
    fin = String(fin == null ? '' : fin);
    var m = fin.match(/^(.*?)([-+]?\d[\d,]*\.?\d*)(.*)$/);
    if (!m || !countable(fin)) return '<span class="num" data-a="in" data-d="' + d + '" data-o="' + ((extra && extra.o) || 0) + '">' + esc(fin) + '</span>';
    var ns = m[2], to = parseFloat(ns.replace(/,/g, ''));
    var dec = (ns.split('.')[1] || '').length, comma = /,/.test(ns) ? 1 : 0;
    if (from == null || !isFinite(from)) from = 0;
    return '<span class="num cnt" data-d="' + d + '" data-o="' + ((extra && extra.o) || 0) + '" data-t="' + t + '" data-from="' + from + '" data-to="' + to +
      '" data-dec="' + dec + '" data-comma="' + comma + '" data-pre="' + esc(m[1]) + '" data-suf="' + esc(m[3]) + '" data-fin="' + esc(fin) + '">' + esc(fin) + '</span>';
  }
  function isMe(s) { return !!protag && String(s || '').indexOf(protag) >= 0; }
  var ICON = {
    up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>',
    down: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7l6 6 4-4 8 8"/><path d="M15 17h6v-6"/></svg>',
    flat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 12h16"/><path d="M16 8l4 4-4 4"/></svg>',
    warn: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l10 18H2z"/><path d="M12 10v5"/><path d="M12 18h.01"/></svg>',
    info: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5h.01"/></svg>'
  };
  function a(kind, d, t, o) { return ' data-a="' + kind + '" data-d="' + (d || 0) + '"' + (t ? ' data-t="' + t + '"' : '') + (o ? ' data-o="' + o + '"' : ''); }

  /* ── 요소 그리기 ── 각 함수는 HTML 을 돌려주고, 크기를 재야 하는 것은 posts 에 넣는다 */
  var R = {};
  R.kpi = function (g, i0, slide) {
    var one = g.items.length === 1, dur = one ? 1600 : 1100, ba = slide.type === 'before_after';
    if (ba && one) return R.beforeAfter(g.items[0], i0);
    var h = '<div class="kpis' + (one ? ' one' : '') + '">';
    g.items.forEach(function (e, j) {
      var d = 150 + 90 * (i0 + j), fin = vtext(e.value, e);
      var cf = e.count && e.count.from != null ? e.count.from : (ba && e.prev != null ? toNum(e.prev) : 0);
      var cdur = (e.count && e.count.duration) || dur;
      h += '<div class="kpi"' + a('in', d) + '><div class="kl">' + rich(e.label) + '</div><div class="kv">' + cnt(fin, d + 150, cdur, cf) + '</div>';
      if (e.prev != null && e.prev !== '') h += '<div class="kp">이전 ' + esc(vtext(e.prev, e)) + '</div>';
      h += badge(e.delta, e.better, d + 150, cdur) + '</div>';
    });
    return h + '</div>';
  };
  function badge(dl, better, d, t) {
    if (!dl || dl.value == null || dl.value === '') return '';
    var dir = dl.direction || (toNum(dl.value) < 0 ? 'down' : 'up');
    var good = dir === 'up' ? better !== 'lower' : better === 'lower';
    var txt = typeof dl.value === 'string' ? dl.value.replace(/^[-+]/, '') : vtext(Math.abs(dl.value), { suffix: dl.suffix || '' });
    if (typeof dl.value === 'string' && dl.suffix && txt.indexOf(dl.suffix) < 0) txt += dl.suffix;
    return '<div class="badge ' + (good ? 'good' : 'bad') + '"' + a('in', d) + '>' + (dir === 'up' ? '▲' : dir === 'down' ? '▼' : '–') + ' ' + cnt(txt, d, t, 0) + '</div>';
  }
  R.beforeAfter = function (e, i0) {
    var d = 150 + 90 * i0, prevT = vtext(e.prev, e), fin = vtext(e.value, e), pv = toNum(e.prev);
    var dur = (e.count && e.count.duration) || 1600;
    return '<div class="ba-l"' + a('in', d) + '>' + rich(e.label) + '</div><div class="ba"><div class="bx old"' + a('in', d) + '><div class="bl">' + esc(e.prev_label || '이전') + '</div><div class="bv num">' + esc(prevT) +
      '</div></div><div class="arr"' + a('in', d + 200) + '>→</div><div class="bx new"' + a('in', d + 300) + '><div class="bl">' + esc(e.curr_label || '현재') + '</div><div class="bv">' + cnt(fin, d + 400, dur, pv) +
      '</div>' + badge(e.delta, e.better, d + 400, dur) + '</div></div>';
  };
  R.hbar = function (g, i0) {
    var e = g.items[0], rows = e.rows || [], tm = e.timing || {};
    var dur = tm.duration || 1100, base = tm.base_delay != null ? tm.base_delay : 350, step = tm.step || 90, pair = (tm.pair_offset != null ? tm.pair_offset : 0.5) * 1000;
    var hasPrev = rows.some(function (r) { return r.prev != null && r.prev !== ''; });
    var mx = toNum(e.max) || Math.max.apply(null, rows.map(function (r) { return Math.max(Math.abs(toNum(r.curr) || 0), Math.abs(toNum(r.prev) || 0)); }).concat([1e-9]));
    var anyMe = rows.some(function (r) { return r.bold || isMe(r.label); });
    var h = '';
    if (hasPrev && e.legend && e.legend.length) h += '<div class="legend"><span><i style="background:var(--prev)"></i>' + esc(e.legend[0] || '이전') + '</span><span><i style="background:var(--primary)"></i>' + esc(e.legend[1] || '현재') + '</span></div>';
    h += '<div class="hb">';
    rows.forEach(function (r, j) {
      var d = base + step * j, me = r.bold || isMe(r.label);
      h += '<div class="row' + (me ? ' me' : '') + '"' + a('in', 150 + 60 * j) + '><div class="rl">' + rich(r.label) + '</div><div class="tr">';
      if (hasPrev) {
        var pw = Math.min(100, Math.abs(toNum(r.prev) || 0) / mx * 100);
        h += '<div class="bar pv"' + a('w', d, dur) + ' data-v="' + pw.toFixed(2) + '%"><span class="v">' + cnt(vtext(r.prev, e), d, dur, 0) + '</span></div>';
      }
      var dc = hasPrev ? d + pair : d, cw = Math.min(100, Math.abs(toNum(r.curr) || 0) / mx * 100);
      h += '<div class="bar' + (anyMe && !me ? ' dim' : '') + '"' + a('w', dc, dur) + ' data-v="' + cw.toFixed(2) + '%"><span class="v">' + cnt(vtext(r.curr, e), dc, dur, 0) + '</span></div></div></div>';
    });
    return h + '</div>';
  };
  R.vbar = function (g) {
    var e = g.items[0], cats = e.categories || [], tm = e.timing || {};
    var dur = tm.duration || 1100, base = tm.base_delay != null ? tm.base_delay : 300, step = tm.step || 110;
    var series = e.series && e.series.length ? e.series : [{ name: '', values: e.values || [] }];
    var multi = series.length > 1, all = [];
    series.forEach(function (s) { (s.values || []).forEach(function (v) { all.push(Math.abs(toNum(v) || 0)); }); });
    var mx = Math.max.apply(null, all.concat([1e-9])) * 1.0;
    var hiLast = e.highlight_last !== false && !multi;
    var h = multi ? '<div class="legend">' + series.map(function (s, k) { return '<span><i style="background:' + SERIES[k % SERIES.length] + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '';
    h += '<div class="vb' + (multi ? ' multi' : '') + '"><div class="plot">';
    cats.forEach(function (c, j) {
      h += '<div class="grp">';
      series.forEach(function (s, k) {
        var v = (s.values || [])[j], d = base + step * j + (multi ? 60 * k : 0), pct = Math.abs(toNum(v) || 0) / mx * 100;
        var hi = hiLast ? j === cats.length - 1 : isMe(c);
        var st = multi ? ' style="background:' + SERIES[k % SERIES.length] + '"' : (isMe(c) ? ' style="opacity:1"' : '');
        h += '<div class="col' + (hi ? ' hi' : '') + '"' + st + a('h', d, dur) + ' data-v="' + pct.toFixed(2) + '%"><span class="v">' + cnt(vtext(v, e), d, dur, 0) + '</span></div>';
      });
      h += '</div>';
    });
    h += '</div><div class="cats">' + cats.map(function (c) { return '<div>' + esc(c) + '</div>'; }).join('') + '</div></div>';
    return h;
  };
  R.line = function (g, i0) {
    var e = g.items[0], id = 'ln' + Math.random().toString(36).slice(2, 8);
    var series = (e.series && e.series.length) ? e.series : [{ name: '', values: e.values || [] }];
    var h = series.length > 1 ? '<div class="legend">' + series.map(function (s, k) { return '<span><i style="background:' + SERIES[k % SERIES.length] + '"></i>' + esc(s.name) + '</span>'; }).join('') + '</div>' : '';
    posts.push(function () { drawLine(document.getElementById(id), e, series); });
    return h + '<div class="ln" id="' + id + '"></div>';
  };
  function drawLine(box, e, series) {
    if (!box) return;
    var W = box.clientWidth || 1000, H = box.clientHeight || 420, cats = e.categories || [];
    var dur = (e.timing && e.timing.duration) || 1400, base = (e.timing && e.timing.base_delay) || 300;
    var all = []; series.forEach(function (s) { (s.values || []).forEach(function (v) { var n = toNum(v); if (n != null) all.push(n); }); });
    if (!all.length) return;
    var mn = Math.min.apply(null, all), mx = Math.max.apply(null, all);
    var lo = (mn >= 0 && mn <= mx * 0.6) ? 0 : mn - (mx - mn) * 0.18, hi = mx + (mx - mn || Math.abs(mx) || 1) * 0.12;
    if (hi === lo) hi = lo + 1;
    var L = 30, Rr = 50, T = 46, B = 44, n = Math.max(cats.length, 1);
    var X = function (j) { return L + (n === 1 ? (W - L - Rr) / 2 : (W - L - Rr) * j / (n - 1)); };
    var Y = function (v) { return T + (H - T - B) * (1 - (v - lo) / (hi - lo)); };
    var s = '<svg viewBox="0 0 ' + W + ' ' + H + '" xmlns="http://www.w3.org/2000/svg">';
    for (var gI = 0; gI <= 4; gI++) { var gy = T + (H - T - B) * gI / 4; s += '<line x1="' + L + '" x2="' + (W - Rr) + '" y1="' + gy + '" y2="' + gy + '" stroke="var(--line)" stroke-width="1"/>'; }
    cats.forEach(function (c, j) { s += '<text x="' + X(j) + '" y="' + (H - 12) + '" text-anchor="middle" font-size="17" fill="var(--muted)">' + esc(c) + '</text>'; });
    series.forEach(function (se, k) {
      var col = SERIES[k % SERIES.length], pts = [];
      (se.values || []).forEach(function (v, j) { var nv = toNum(v); if (nv != null) pts.push([X(j), Y(nv), v, j]); });
      if (!pts.length) return;
      var segs = [0]; for (var q = 1; q < pts.length; q++) segs.push(segs[q - 1] + Math.hypot(pts[q][0] - pts[q - 1][0], pts[q][1] - pts[q - 1][1]));
      var tot = segs[segs.length - 1] || 1, d0 = base + 150 * k;
      s += '<path d="M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join(' L') + '" fill="none" stroke="' + col + '" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"' + a('draw', d0, dur) + '/>';
      pts.forEach(function (p, q) {
        /* 선 끝이 그 점에 닿는 순간: easeOutCubic 의 역함수 */
        var f = segs[q] / tot, off = Math.round(dur * (1 - Math.pow(1 - f, 1 / 3)));
        var last = q === pts.length - 1, me = isMe(cats[p[3]]);
        s += '<g' + a('pop', d0, 300, off) + ' style="transform-origin:' + p[0].toFixed(1) + 'px ' + p[1].toFixed(1) + 'px"><circle cx="' + p[0] + '" cy="' + p[1] + '" r="' + (last || me ? 9 : 6) + '" fill="var(--bg)" stroke="' + col + '" stroke-width="4"/>' +
          '<text x="' + p[0] + '" y="' + (p[1] - 18) + '" text-anchor="middle" font-size="' + (last ? 22 : 17) + '" font-weight="700" fill="' + (last ? col : 'var(--fg)') + '">' + esc(vtext(p[2], e)) + '</text></g>';
      });
    });
    box.innerHTML = s + '</svg>';
  }
  R.share = function (g) {
    var e = g.items[0], parts = (e.parts || []).filter(function (p) { return toNum(p.value) != null; });
    var sum = parts.reduce(function (t, p) { return t + Math.abs(toNum(p.value)); }, 0) || 1, unit = e.unit || '';
    var lab = function (p) { var t = vtext(p.value, e); return (typeof p.value === 'number' && unit && t.indexOf(unit) < 0) ? t + unit : t; };
    var col = function (p, k) { return p.color || catColors[p.label] || SERIES[k % SERIES.length]; };
    var acc = 0, base = 300, total = 1100;
    if (e.style === 'stacked_bar') {
      var h = '<div class="sb">';
      parts.forEach(function (p, k) {
        var f = Math.abs(toNum(p.value)) / sum, d = base + Math.round(total * acc), t = Math.max(180, Math.round(total * f)); acc += f;
        h += '<div class="sg" style="background:' + col(p, k) + '"' + a('w', d, t) + ' data-v="' + (f * 100).toFixed(2) + '%">' + (f > 0.06 ? cnt(lab(p), d, t, 0) : '') + '</div>';
      });
      h += '</div><div class="sh" style="margin-top:26px;align-items:flex-start"><div class="lg">';
      parts.forEach(function (p, k) { h += '<div' + a('in', 150 + 60 * k) + '><i style="background:' + col(p, k) + '"></i>' + rich(p.label) + '<b>' + esc(lab(p)) + '</b></div>'; });
      return h + '</div></div>';
    }
    var r = 70, C = 2 * Math.PI * r, svg = '<svg viewBox="0 0 200 200"><circle cx="100" cy="100" r="' + r + '" fill="none" stroke="var(--line)" stroke-width="34"/>', lg = '<div class="lg">';
    var big = parts.slice().sort(function (x, y) { return Math.abs(toNum(y.value)) - Math.abs(toNum(x.value)); })[0];
    parts.forEach(function (p, k) {
      var f = Math.abs(toNum(p.value)) / sum, d = base + Math.round(total * acc), t = Math.max(180, Math.round(total * f)), len = C * f;
      svg += '<circle cx="100" cy="100" r="' + r + '" fill="none" stroke="' + col(p, k) + '" stroke-width="34" transform="rotate(-90 100 100)" stroke-dashoffset="' + (-C * acc).toFixed(2) + '" stroke-dasharray="' + len.toFixed(2) + ' ' + C.toFixed(2) + '" data-c="' + C.toFixed(2) + '"' + a('seg', d, t) + ' data-v="' + len.toFixed(2) + ' ' + C.toFixed(2) + '"/>';
      lg += '<div' + a('in', d) + '><i style="background:' + col(p, k) + '"></i>' + rich(p.label) + '<b>' + cnt(lab(p), d, t, 0) + '</b></div>';
      acc += f;
    });
    if (big) svg += '<text x="100" y="96" text-anchor="middle" font-size="13" fill="var(--muted)">' + esc(String(big.label).slice(0, 12)) + '</text><text x="100" y="120" text-anchor="middle" font-size="22" font-weight="700" fill="var(--fg)">' + esc(lab(big)) + '</text>';
    return '<div class="sh">' + svg + '</svg>' + lg + '</div></div>';
  };
  R.table = function (g, i0, slide) {
    var e = g.items[0], cols = e.columns || [], rows = e.rows || [], rank = slide.type === 'ranking';
    var numC = (e.numeric_columns || []).map(function (c) { return typeof c === 'number' ? c : cols.indexOf(c); });
    var hl = e.highlight_row_contains || protag, step = rank ? 90 : (rows.length > 6 ? (e.reveal_step || 0.25) * 1000 : 90);
    var fsz = rows.length > 16 ? 14 : rows.length > 11 ? 16 : rows.length > 7 ? 18 : 20;
    var h = '<table class="tb" style="--tfs:' + fsz + 'px">';
    if (cols.length) h += '<thead><tr' + a('in', 150) + '>' + cols.map(function (c, k) { return '<th' + (numC.indexOf(k) >= 0 ? ' class="n"' : '') + '>' + rich(c) + '</th>'; }).join('') + '</tr></thead>';
    h += '<tbody>';
    rows.forEach(function (r, j) {
      var me = hl && r.join(' ').indexOf(hl) >= 0;
      h += '<tr' + (me ? ' class="me"' : '') + a('in', 250 + step * j, 400) + '>' + r.map(function (c, k) { return '<td class="' + (numC.indexOf(k) >= 0 ? 'n' : '') + (rank && k === 0 ? ' rk' : '') + '">' + rich(c) + '</td>'; }).join('') + '</tr>';
    });
    return h + '</tbody></table>';
  };
  R.bullets = function (g, i0) {
    var h = '<ul class="bl">', j = 0;
    g.items.forEach(function (e) {
      (e.items || []).forEach(function (it) {
        var ic = ICON[it.icon] ? it.icon : 'info', lv = Math.min(2, it.level || it.lvl || 0);
        h += '<li class="l' + lv + '"' + a('in', 150 + 90 * (i0 + j++)) + '><span class="ic ' + ic + '">' + (lv ? '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4" fill="currentColor"/></svg>' : ICON[ic]) + '</span><span>' + rich(it.html != null ? it.html : it.text) + '</span></li>';
      });
    });
    return h + '</ul>';
  };
  R.process = function (g, i0) {
    var st = g.items[0].steps || [], h = '<div class="pr">';
    st.forEach(function (s, j) {
      if (j) h += '<div class="ar"' + a('in', 150 + 90 * j) + '>→</div>';
      h += '<div class="st"' + a('in', 150 + 90 * j) + '><div' + a('lit', 500 + 300 * j) + ' class="lt"></div><div class="sn">STEP ' + (j + 1) + '</div><div class="stt">' + rich(s.title) + '</div>' + (s.text ? '<div class="stx">' + rich(s.text) + '</div>' : '') + '</div>';
    });
    return h + '</div>';
  };
  R.timeline = function (g) {
    var pts = g.items[0].points || [], h = '<div class="tl"><div class="ax"' + a('w', 150, 600) + ' data-v="100%"></div><div class="pts">';
    pts.forEach(function (p, j) {
      h += '<div class="pt"' + a('in', 450 + 150 * j) + '><div class="dot"></div><div class="wh">' + rich(p.when) + '</div>' + (p.title ? '<div class="tt">' + rich(p.title) + '</div>' : '') + (p.text ? '<div class="tx">' + rich(p.text) + '</div>' : '') + '</div>';
    });
    return h + '</div></div>';
  };
  R.cards = function (g, i0) {
    var e = g.items[0], it = e.items || [], n = e.columns || Math.min(4, it.length <= 4 ? it.length : 3) || 1;
    var h = '<div class="cds" style="grid-template-columns:repeat(' + n + ',1fr)">';
    it.forEach(function (c, j) {
      var col = c.color || catColors[c.badge] || SERIES[j % 2 ? 1 : 0];
      h += '<div class="cd"' + a('in', 150 + 90 * (i0 + j)) + '><div class="band" style="background:' + esc(col) + '"></div><div class="cin">' + (c.badge ? '<span class="bdg">' + rich(c.badge) + '</span>' : '') +
        (c.title ? '<div class="ct">' + rich(c.title) + '</div>' : '') + (c.fields || []).map(function (f) { return '<div class="cf">' + (f.label ? '<b>' + rich(f.label) + '</b> ' : '') + rich(f.text) + '</div>'; }).join('') +
        (c.text ? '<div class="cf">' + rich(c.text) + '</div>' : '') + '</div></div>';
    });
    return h + '</div>';
  };
  R.callout = function (g, i0) {
    return g.items.map(function (e, j) { var w = e.tone === 'warn'; return '<div class="co' + (w ? ' warn' : '') + '"' + a('in', 150 + 90 * (i0 + j)) + '><span class="ic ' + (w ? 'warn' : 'info') + '">' + ICON[w ? 'warn' : 'info'] + '</span><div>' + rich(e.html || e.text) + '</div></div>'; }).join('');
  };
  R.note = function (g, i0) { return g.items.map(function (e) { return '<div class="nt"' + a('in', 400) + '>' + rich(e.text) + '</div>'; }).join(''); };
  R.image = function (g, i0) {
    return '<div class="ims">' + g.items.map(function (e, j) {
      var src = MEDIA[e.src_ref] || '';
      return '<figure' + a('in', 150 + 90 * (i0 + j)) + '>' + (src ? '<img src="' + src + '" alt="' + esc(e.alt || '') + '">' : '<div class="nt">그림 없음: ' + esc(e.src_ref) + '</div>') + (e.caption ? '<figcaption>' + rich(e.caption) + '</figcaption>' : '') + '</figure>';
    }).join('') + '</div>';
  };
  R.agenda = function (g) {
    var it = g.items[0].items || [];
    return '<ol class="ag">' + it.map(function (x, j) { return '<li' + a('in', 150 + 90 * j) + '><b>' + esc(x.no || String(j + 1).padStart(2, '0')) + '</b><span>' + rich(x.title) + '</span></li>'; }).join('') + '</ol>';
  };
  /* 원본 배치 다시 그리기 — 구조를 확신하지 못한 장. 위치는 원본 비율 그대로, 읽는 순서로 등장 */
  R.free = function (g) {
    var e = g.items[0], ar = (e.w || 16) / (e.h || 9), bx = e.boxes || [], wpt = e.wpt || 960;
    var h = '<div class="fr"><div class="cv" style="aspect-ratio:' + ar + '">';
    bx.forEach(function (b, j) {
      var st = 'left:' + (b.x * 100).toFixed(2) + '%;top:' + (b.y * 100).toFixed(2) + '%;width:' + (b.w * 100).toFixed(2) + '%;height:' + (b.h * 100).toFixed(2) + '%;';
      if (b.fill) st += 'background:' + b.fill + ';';
      if (b.color) st += 'color:' + b.color + ';';
      if (b.radius) st += 'border-radius:8px;';
      st += 'justify-content:' + (b.anchor === 'ctr' ? 'center' : b.anchor === 'b' ? 'flex-end' : 'flex-start') + ';text-align:' + (b.align || 'left') + ';';
      var inner = b.img ? '<img src="' + (MEDIA[b.img] || '') + '" alt="">' : (b.paras || []).map(function (p) {
        var fz = ((p.size || 18) / wpt * 100).toFixed(3);
        return '<div class="para" style="font-size:' + fz + 'cqw;' + (p.bold ? 'font-weight:700;' : '') + (p.lvl ? 'padding-left:' + (p.lvl * 2) + 'cqw;' : '') + '">' + rich(p.text) + '</div>';
      }).join('');
      h += '<div class="bx" style="' + st + '"' + a('in', 150 + Math.min(70, 1800 / Math.max(bx.length, 1)) * j, 500) + '>' + inner + '</div>';
    });
    return h + '</div></div>';
  };

  var GROW = { hbar: 1, vbar: 1, line: 1, share: 1, image: 1, timeline: 1, process: 1, free: 1, table: 0, agenda: 1 };
  function groupEls(els) {
    var out = [];
    els.forEach(function (e) {
      if (!e || !e.kind) return;
      var last = out[out.length - 1];
      if (last && ['kpi', 'image', 'bullets', 'callout'].indexOf(e.kind) >= 0 && last.kind === e.kind && (last.col || '') === (e.col || '')) last.items.push(e);
      else out.push({ kind: e.kind, col: e.col, items: [e] });
    });
    return out;
  }
  function renderEls(groups, slide) {
    var i = 0;
    return groups.map(function (g) {
      var f = R[g.kind];
      var inner;
      try { inner = f ? f(g, i, slide) : '<div class="nt">알 수 없는 요소: ' + esc(g.kind) + '</div>'; }
      catch (err) { errors.push('장 ' + slide.id + ' ' + g.kind + ': ' + err.message); inner = '<div class="err">이 요소를 그리지 못했습니다 (' + esc(g.kind) + ')</div>'; }
      var cap = g.items[0].caption && ['hbar', 'vbar', 'line', 'share', 'table'].indexOf(g.kind) >= 0 ? '<div class="cap"' + a('in', 150 + 90 * i) + '>' + rich(g.items[0].caption) + '</div>' : '';
      i += g.items.length;
      return '<div class="el k-' + g.kind + (GROW[g.kind] ? ' grow' : '') + '">' + cap + inner + '</div>';
    }).join('');
  }
  function renderSlide(s, k) {
    var els = (s.elements || []), logo = MEDIA.__logo, pg = '<div class="pg">' + (k + 1) + '</div>';
    if (s.type === 'title') {
      var sub = s.subtitle || '', by = s.presenter || deck.presenter || '';
      return (logo ? '<img class="clogo" src="' + logo + '" alt=""' + a('in', 0) + '>' : '') +
        '<div class="deco d1"' + a('in', 500) + '></div><div class="deco d2"' + a('pop', 1000, 600) + '></div><div class="deco d3"' + a('pop', 1500, 600) + '></div>' +
        '<div class="cover">' + (s.tag ? '<div class="ctag"' + a('in', 0) + '>' + rich(s.tag) + '</div>' : '') + '<h1' + a('in', 100) + '>' + rich(s.title) + '</h1>' +
        (sub ? '<div class="csub"' + a('in', 350) + '>' + rich(sub) + '</div>' : '') + (by ? '<div class="cby"' + a('in', 600) + '>' + rich(by) + '</div>' : '') +
        renderEls(groupEls(els), s) + '</div>';
    }
    if (s.type === 'section') {
      return '<div class="sec"><div class="sno"' + a('left', 100, 700) + '>' + esc(s.number_label || '') + '</div><h1' + a('left', 250, 700) + '>' + rich(s.title) + '</h1>' +
        (s.subtitle ? '<div class="ssub"' + a('left', 400, 700) + '>' + rich(s.subtitle) + '</div>' : '') + '<div class="sbar"' + a('w', 500, 700) + ' data-v="120px"></div>' + renderEls(groupEls(els), s) + '</div>' + pg;
    }
    var notes = els.filter(function (e) { return e.kind === 'note'; }), body = els.filter(function (e) { return e.kind !== 'note'; });
    var groups = groupEls(body), lay = s.layout || 'full', bd;
    if (lay === 'split_left_right' && groups.length > 1) {
      var L = [], Rt = [];
      if (groups.some(function (g) { return g.col; })) groups.forEach(function (g) { (g.col === 'right' ? Rt : L).push(g); });
      else groups.forEach(function (g, j) { (j < Math.ceil(groups.length / 2) ? L : Rt).push(g); });
      bd = '<div class="bd split"><div class="col">' + renderEls(L, s) + '</div><div class="col">' + renderEls(Rt, s) + '</div></div>';
    } else if (lay === 'grid' && groups.length > 1) bd = '<div class="bd grid">' + renderEls(groups, s) + '</div>';
    else bd = '<div class="bd">' + renderEls(groups, s) + '</div>';
    return '<div class="hd">' + (s.number_label || s.tag ? '<div class="lab"' + a('in', 0) + '>' + (s.number_label ? '<span>' + esc(s.number_label) + '</span>' : '') + (s.tag ? '<span class="tag">' + rich(s.tag) + '</span>' : '') + '</div>' : '') +
      '<h2' + a('in', 0) + '>' + rich(s.title) + '</h2></div>' + (logo ? '<img class="hlogo" src="' + logo + '" alt="">' : '') + bd +
      (notes.length ? '<div class="ft">' + R.note({ items: notes }, 0) + '</div>' : '') + pg;
  }

  /* ── 무대 만들기 ── */
  var html = '';
  SL.forEach(function (s, k) {
    var inner;
    try { inner = renderSlide(s, k); }
    catch (err) { errors.push('장 ' + (s.id || k + 1) + ': ' + err.message); inner = '<div class="hd"><h2>' + esc(s.title) + '</h2></div><div class="bd"><div class="err">이 장을 그리지 못했습니다.</div></div>'; }
    html += '<section class="slide t-' + esc(s.type || 'bullets') + '" data-k="' + k + '">' + inner + '</section>';
  });
  stage.innerHTML = html + '<div id="prog"></div><div id="nav"><button id="bp" aria-label="이전">‹</button><span id="pn"></span><button id="bn" aria-label="다음">›</button></div><div id="notes"></div>';
  var slides = [].slice.call(stage.querySelectorAll('.slide'));

  /* 넘침 맞추기: 글자 크기 → (표) 행 높이 순으로 줄인다. 그래도 넘치면 기록 */
  function fit(sec) {
    var bd = sec.querySelector('.bd'); if (!bd) return;
    var over = function () { if (bd.scrollHeight > bd.clientHeight + 2) return true; return [].some.call(bd.querySelectorAll('.el,.col'), function (x) { return x.scrollHeight > x.clientHeight + 2 && getComputedStyle(x).overflow !== 'visible'; }) || bd.scrollWidth > bd.clientWidth + 2; };
    var f = 1, set = function (v) { f = v; sec.style.setProperty('--fs', v.toFixed(2)); };
    while (over() && f > 0.66) set(f - 0.05);
    if (over()) { overflow.push(+sec.dataset.k + 1); return; }
    /* 내용이 적으면 글자를 키운다 — 본문 19~22px 지침 안에서(21px × 1.05). 차트처럼 늘어나는 요소가 있으면 그대로 */
    if (bd.querySelector('.el.grow')) return;
    var used = function () {
      var cols = bd.classList.contains('split') ? [].slice.call(bd.children) : [bd], m = 0;
      cols.forEach(function (c) { var k = c.children; if (!k.length) return; var top = k[0].getBoundingClientRect().top, bot = k[k.length - 1].getBoundingClientRect().bottom; m = Math.max(m, bot - top); });
      return m / (bd.getBoundingClientRect().height || 1);
    };
    while (f < 1.05 && used() < 0.62) { set(f + 0.05); if (over()) { set(f - 0.05); break; } }
  }
  slides.forEach(function (sec) { sec.style.visibility = 'hidden'; sec.style.display = 'flex'; fit(sec); sec.style.visibility = ''; });
  posts.forEach(function (p) { try { p(); } catch (err) { errors.push('그리기: ' + err.message); } });

  /* ── 재생 ── */
  function clear() { token++; timers.forEach(clearTimeout); timers = []; }
  function dly(e, f) { return Math.round((+e.dataset.d || 0) * f + (+e.dataset.o || 0)); }
  function prep(e) {
    var k = e.dataset.a; e.style.transition = 'none';
    if (k === 'in') { e.style.opacity = 0; e.style.transform = 'translateY(14px)'; }
    else if (k === 'left') { e.style.opacity = 0; e.style.transform = 'translateX(-60px)'; }
    else if (k === 'pop') { e.style.opacity = 0; e.style.transform = 'scale(.6)'; }
    else if (k === 'w') e.style.width = '0';
    else if (k === 'h') e.style.height = '0';
    else if (k === 'draw') { var Ln = e.getTotalLength ? e.getTotalLength() : 2000; e.style.strokeDasharray = Ln; e.style.strokeDashoffset = Ln; }
    else if (k === 'seg') e.style.strokeDasharray = '0 ' + e.dataset.c;
    else if (k === 'lit') e.parentNode.classList.remove('lit');
  }
  function fin(e) {
    var k = e.dataset.a; e.style.transition = 'none';
    if (k === 'in' || k === 'left' || k === 'pop') { e.style.opacity = 1; e.style.transform = 'none'; }
    else if (k === 'w') e.style.width = e.dataset.v;
    else if (k === 'h') e.style.height = e.dataset.v;
    else if (k === 'draw') { e.style.strokeDasharray = 'none'; e.style.strokeDashoffset = 0; }
    else if (k === 'seg') e.style.strokeDasharray = e.dataset.v;
    else if (k === 'lit') e.parentNode.classList.add('lit');
  }
  function go(e, d) {
    var k = e.dataset.a, t = +e.dataset.t || 600;
    var tr = function (p) { e.style.transition = p.map(function (x) { return x + ' ' + t + 'ms ' + EASE + ' ' + d + 'ms'; }).join(','); };
    if (k === 'in' || k === 'left' || k === 'pop') { tr(['opacity', 'transform']); e.style.opacity = 1; e.style.transform = 'none'; }
    else if (k === 'w') { tr(['width']); e.style.width = e.dataset.v; }
    else if (k === 'h') { tr(['height']); e.style.height = e.dataset.v; }
    else if (k === 'draw') { tr(['stroke-dashoffset']); e.style.strokeDashoffset = 0; }
    else if (k === 'seg') { tr(['stroke-dasharray']); e.style.strokeDasharray = e.dataset.v; }
    else if (k === 'lit') timers.push(setTimeout(function () { e.parentNode.classList.add('lit'); }, d));
  }
  function count(e, d, my) {
    var from = +e.dataset.from || 0, to = +e.dataset.to, dec = +e.dataset.dec || 0, cm = e.dataset.comma === '1', t = +e.dataset.t || 1100;
    var pre = e.dataset.pre || '', suf = e.dataset.suf || '', end = e.dataset.fin, t0 = performance.now() + d;
    e.textContent = pre + fmt(from, dec, cm) + suf;
    (function step(now) {
      if (my !== token) return;
      var p = Math.min(1, Math.max(0, (now - t0) / t));
      if (p >= 1) { e.textContent = end; return; }
      if (p > 0) e.textContent = pre + fmt(from + (to - from) * (1 - Math.pow(1 - p, 3)), dec, cm) + suf;
      requestAnimationFrame(step);
    })(performance.now());
  }
  function play(sec) {
    clear();
    var my = token, items = [].slice.call(sec.querySelectorAll('[data-a]')), cnts = [].slice.call(sec.querySelectorAll('.cnt'));
    if (REDUCE || PRINT) { items.forEach(fin); cnts.forEach(function (e) { e.textContent = e.dataset.fin; }); return; }
    /* 한 장 2.5초 안에: 지연만 줄인다(지속시간·동기화 간격은 그대로) */
    var maxD = 0, maxEnd = 0;
    items.concat(cnts).forEach(function (e) { var d = +e.dataset.d || 0, o = +e.dataset.o || 0, t = +e.dataset.t || 600; maxD = Math.max(maxD, d); maxEnd = Math.max(maxEnd, d + o + t); });
    var f = 1;
    if (maxEnd > BUDGET && maxD > 0) { var spare = BUDGET - (maxEnd - maxD); f = Math.max(0.25, Math.min(1, spare / maxD)); }
    items.forEach(prep);
    void sec.offsetWidth;
    requestAnimationFrame(function () {
      if (my !== token) return;
      items.forEach(function (e) { go(e, dly(e, f)); });
      cnts.forEach(function (e) { count(e, dly(e, f), my); });
    });
  }
  function show(k, instant) {
    k = Math.max(0, Math.min(slides.length - 1, k));
    slides.forEach(function (s, j) { s.classList.toggle('on', j === k); });
    cur = k;
    document.getElementById('prog').style.width = ((k + 1) / slides.length * 100) + '%';
    document.getElementById('pn').textContent = (k + 1) + ' / ' + slides.length;
    var nt = document.getElementById('notes'), sn = SL[k] && SL[k].speaker_note;
    nt.textContent = sn || '(이 장에는 발표자 노트가 없습니다)';
    try { if (!instant) history.replaceState(null, '', '#' + (k + 1)); } catch (e) {}
    play(slides[k]);
  }
  function next() { if (cur < slides.length - 1) show(cur + 1); }
  function prev() { if (cur > 0) show(cur - 1); }
  function scale() {
    if (PRINT) return;
    var s = Math.min(innerWidth / 1600, innerHeight / 900);
    stage.style.transform = 'scale(' + s + ') translate(-50%,-50%)';
    stage.style.transformOrigin = '0 0';
    stage.style.left = '50%'; stage.style.top = '50%';
    stage.style.transform = 'translate(-50%,-50%) scale(' + s + ')';
    stage.style.transformOrigin = '50% 50%';
  }
  if (PRINT) {
    document.body.classList.add('print');
    document.documentElement.style.overflow = 'visible';
    document.documentElement.style.height = 'auto';
    slides.forEach(function (s) { s.classList.add('on'); play(s); });
    var doPrint = function () { window.__HSMD_READY__ = true; if (AUTOPRINT) setTimeout(function () { window.print(); }, 400); };
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(doPrint); else doPrint();
  } else {
    scale(); addEventListener('resize', scale);
    document.addEventListener('keydown', function (e) {
      var k = e.key;
      if (k === 'ArrowRight' || k === 'ArrowDown' || k === ' ' || k === 'PageDown' || k === 'Enter') { e.preventDefault(); next(); }
      else if (k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || k === 'Backspace') { e.preventDefault(); prev(); }
      else if (k === 'Home') show(0); else if (k === 'End') show(slides.length - 1);
      else if (k === 'f' || k === 'F') { if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen(); else document.exitFullscreen(); }
      else if (k === 'n' || k === 'N') document.getElementById('notes').classList.toggle('on');
    });
    document.getElementById('bn').onclick = function (e) { e.stopPropagation(); next(); };
    document.getElementById('bp').onclick = function (e) { e.stopPropagation(); prev(); };
    stage.addEventListener('click', function (e) { if (e.target.closest('#nav')) return; next(); });
    var tx = null;
    addEventListener('touchstart', function (e) { tx = e.touches[0].clientX; }, { passive: true });
    addEventListener('touchend', function (e) { if (tx == null) return; var dx = e.changedTouches[0].clientX - tx; if (Math.abs(dx) > 50) (dx < 0 ? next : prev)(); tx = null; });
    var h0 = parseInt((location.hash || '').slice(1), 10);
    show(isFinite(h0) && h0 > 0 ? h0 - 1 : 0, true);
  }
  window.HSMD = { show: show, count: function () { return slides.length; }, overflow: overflow, errors: errors };
  try { if (window.parent !== window) window.parent.postMessage({ hsmd: 'ready', slides: slides.length, overflow: overflow, errors: errors }, '*'); } catch (e) {}
})();
