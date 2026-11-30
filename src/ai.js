/* AI 연출 — 원본 개요를 장 묶음(12장)으로 나눠 AI 에 묻고, 받은 설계 JSON 을 합친다.
 *   길 두 가지
 *   ① 웹 로그인(설치형 앱): 각자 claude.ai·chatgpt.com·gemini 에 로그인한 창에 앱이 프롬프트를 넣고 답을 읽는다(window.HSMD_NATIVE).
 *   ② API 키: 각 회사 API 를 브라우저에서 바로 부른다. 키는 이 PC 의 이 브라우저(앱)에만 저장된다.
 *   웹 도구는 빌드 도구 없이 한 파일로 돌아야 하므로 SDK 대신 fetch 로 부른다.
 */
'use strict';
const AI_CHUNK = 12;
const AI_PROVIDERS = {
  claude: { label: 'Claude', model: 'claude-opus-5-5', keyHint: 'sk-ant-…', keyUrl: 'https://console.anthropic.com/settings/keys' },
  chatgpt: { label: 'ChatGPT', model: 'gpt-5', keyHint: 'sk-…', keyUrl: 'https://platform.openai.com/api-keys' },
  gemini: { label: 'Gemini', model: 'gemini-2.5-pro', keyHint: 'AIza…', keyUrl: 'https://aistudio.google.com/apikey' }
};
const AI_SYSTEM = '너는 사용자가 준 작업 지침을 그대로 따르는 발표자료 연출 설계자이자 디자이너다. 출력은 ###BEGIN### 줄과 ###END### 줄 사이에 요청한 것(JSON 또는 HTML 파일) 하나뿐이다.';

/* ── 디자인 컨셉 ── AI 새 디자인에는 brief 로, 기본 디자인에는 cls(플레이어 스타일)로 쓴다 */
const DESIGN_CONCEPTS = [
  { id: 'hsref', name: '한서 ESG 보고서형', cls: 'c-ref', tip: '레퍼런스 스타일: 종이색·분류 3색·짙은 강조 카드',
    brief: '디자인 지침의 레퍼런스(한서대 ESG 발표 HTML)와 같은 결로: 종이색 바탕과 흰 카드, 분류 3색(원본 색 우선)과 3색 막대, 머리 라벨+결론형 제목, 짙은 강조 카드(결과·총점·요약 패널), 아주 큰 숫자, 사진은 크게, 배치 패턴 A~N 을 장마다 바꿔 가며, 단계 공개·탭·카드 이동 같은 눌러 보는 기능.' },
  { id: 'report', name: '단정한 보고서', cls: 'c-report', tip: '남색·흰 바탕, 표·그래프 중심',
    brief: '공공기관 성과 보고서. 흰 바탕에 남색 주조색, 넉넉한 여백과 정돈된 12단 그리드. 제목은 굵은 고딕, 본문은 읽기 쉬운 크기. 장식은 얇은 선과 작은 번호 정도로 절제하고, 그래프와 표가 주인공이 되게 한다.' },
  { id: 'editorial', name: '매거진 에디토리얼', cls: 'c-editorial', tip: '큰 세리프 제목, 비대칭 배치',
    brief: '잡지 에디토리얼. 제목은 큰 명조(Noto Serif KR 등 세리프)와 본문 고딕의 대비, 비대칭 배치와 과감한 여백, 큰 장 번호와 얇은 가는 선, 사진은 크게 잘라 쓴다. 따뜻한 미색 바탕과 진한 먹색 글자, 포인트 색 하나.' },
  { id: 'swiss', name: '스위스 미니멀', cls: 'c-swiss', tip: '굵은 고딕·흑백·강한 그리드',
    brief: '스위스 국제주의 타이포그래피. 흰 바탕·검정 글자와 포인트 색 한 가지, 아주 굵은 고딕 제목과 큰 숫자, 엄격한 그리드와 직각(둥근 모서리 없음), 굵은 가로 막대 선으로 구획한다. 장식은 기하 도형만.' },
  { id: 'dark', name: '다크 프리미엄', cls: 'c-dark', tip: '어두운 바탕, 빛나는 숫자',
    brief: '다크 프리미엄 키노트. 짙은 남흑색 바탕에 밝은 글자, 청록·금색 같은 포인트 색 1~2개, 핵심 숫자는 크게 빛나듯(은은한 글로우), 그래프는 가는 선과 그라데이션 없는 단색 막대. 장 전환은 부드러운 페이드와 미끄러짐.' },
  { id: 'data', name: '데이터 스토리', cls: 'c-data', tip: '숫자가 주인공, 큰 차트와 주석',
    brief: '데이터 저널리즘. 장마다 가장 중요한 숫자 하나를 화면을 가득 채울 만큼 크게, 그래프는 넓게 그리고 핵심 지점에 짧은 주석 말풍선을 단다(주석은 원문 글만). 회색 기본에 강조색 하나로 주인공 항목만 칠한다.' },
  { id: 'warm', name: '따뜻한 캠퍼스', cls: 'c-warm', tip: '부드러운 색, 둥근 카드',
    brief: '따뜻하고 친근한 대학 홍보 발표. 크림색 바탕, 초록·하늘색 같은 부드러운 색, 크게 둥근 카드와 알약 모양 표식, 사진을 둥글게 잘라 쓴다. 글꼴은 둥근 느낌의 고딕. 과하지 않은 통통 튀는 등장.' },
  { id: 'free', name: 'AI 에게 맡기기', cls: '', tip: '내용을 보고 AI 가 정함', brief: '' }
];
function conceptOf(id) { return DESIGN_CONCEPTS.find(c => c.id === id) || DESIGN_CONCEPTS[0]; }

/* ── 질문 만들기 ── */
function aiPrompts(src, basePrompt, protag) {
  const head = basePrompt.replace(/OUTPUT_MODE\s*=\s*\w+/, 'OUTPUT_MODE = json');
  const ns = src ? visibleSlideNos(src) : [];
  const groups = [];
  if (src && src.type === 'pptx' && ns.length > AI_CHUNK) for (let i = 0; i < ns.length; i += AI_CHUNK) groups.push(ns.slice(i, i + AI_CHUNK));
  else groups.push(null);
  return groups.map((only, k) => {
    const rules = [
      '아래 「입력」은 원본 파일에서 프로그램이 뽑은 내용이다. 이것만 근거로 쓴다.',
      'image 요소의 src_ref 에는 [그림 img…] 의 이름(예: img3_2)을 그대로 쓴다.',
      'slides 의 source 에는 원본 슬라이드 번호를 「원본 위치: 슬라이드 N」 꼴로 적는다.'
    ];
    if (protag) rules.push(`주인공 항목: ${protag}`);
    if (only) {
      rules.push(`원본이 길어 ${groups.length}번에 나눠 묻는다. 이번은 ${k + 1}번째: 슬라이드 ${only[0]}~${only[only.length - 1]} 만 설계한다.`);
      if (k === 0) rules.push('표지와(5장 이상이면) 목차는 이번 묶음에서 만든다. 목차는 전체 흐름을 보고 정한다.');
      else rules.push('표지·목차는 앞 묶음에서 만들었으니 다시 만들지 않는다. deck 은 {} 로 둬도 된다. 마무리 장은 마지막 묶음에서만 만든다.');
    }
    rules.push('출력 형식: 첫 줄에 ###BEGIN###, 그다음 JSON 하나, 마지막 줄에 ###END###. 그 밖의 설명·코드 울타리는 쓰지 않는다.');
    rules.push('아티팩트(Artifacts)·캔버스(Canvas)·파일 첨부·미리보기 기능을 쓰지 않는다. 답변 본문에 글로 그대로 적는다(프로그램이 답변 글을 읽는다). 줄바꿈 없이 한 줄로 이어 써도 된다.');
    return { label: only ? `연출 ${k + 1}/${groups.length} (슬라이드 ${only[0]}~${only[only.length - 1]})` : '연출', only,
      text: head + '\n\n# 이번 작업\n' + rules.map(r => '- ' + r).join('\n') + '\n\n# 입력\n' + (src ? outlineText(src, only) : '(원본 없음)') };
  });
}
function mergeAnswers(parts) {
  const out = { deck: {}, slides: [], issues: [] };
  parts.forEach((p, k) => {
    if (k === 0 || (!Object.keys(out.deck).length && p.deck)) out.deck = p.deck || {};
    (p.slides || []).forEach(s => out.slides.push(s));
    (p.issues || []).forEach(i => out.issues.push(i));
  });
  return out;
}

/* ── API 키로 묻기 ── */
async function apiAsk(provider, key, model, text, signal) {
  if (!key) throw new Error('API 키를 넣어 주세요.');
  const P = AI_PROVIDERS[provider], m = model || P.model;
  let r, j;
  if (provider === 'claude') {
    r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true', 'anthropic-beta': 'server-side-fallback-2026-07-01' },
      /* 긴 답(디자인 HTML)도 끊기지 않게 스트리밍으로 받는다 */
      body: JSON.stringify({ model: m, max_tokens: 64000, stream: true, system: AI_SYSTEM, output_config: { effort: 'medium' }, fallbacks: 'default', messages: [{ role: 'user', content: text }] })
    });
    if (!r.ok) { j = await r.json().catch(() => ({})); throw new Error(`Claude API ${r.status}: ${(j.error && j.error.message) || r.statusText}`); }
    const rd = r.body.getReader(), dec = new TextDecoder();
    let buf = '', out = '', stop = null, stopDetails = null;
    for (;;) {
      const { done, value } = await rd.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let nl;
      while ((nl = buf.indexOf('\n\n')) >= 0) {
        const chunk = buf.slice(0, nl); buf = buf.slice(nl + 2);
        const line = chunk.split('\n').find(l => l.startsWith('data:'));
        if (!line) continue;
        let ev; try { ev = JSON.parse(line.slice(5)); } catch (e) { continue; }
        if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') out += ev.delta.text;
        else if (ev.type === 'message_delta' && ev.delta) { stop = ev.delta.stop_reason || stop; stopDetails = ev.delta.stop_details || stopDetails; }
        else if (ev.type === 'error') throw new Error('Claude API: ' + ((ev.error && ev.error.message) || '스트림 오류'));
      }
    }
    if (stop === 'refusal') throw new Error('Claude 가 이 요청을 거절했습니다' + (stopDetails && stopDetails.category ? ` (${stopDetails.category})` : ''));
    if (stop === 'max_tokens') return out + '\n(답이 길이 한도에서 끊겼습니다)';
    return out;
  }
  if (provider === 'chatgpt') {
    r = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + key },
      body: JSON.stringify({ model: m, messages: [{ role: 'system', content: AI_SYSTEM }, { role: 'user', content: text }] })
    });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`OpenAI API ${r.status}: ${(j.error && j.error.message) || r.statusText}`);
    return ((j.choices || [])[0] || {}).message ? j.choices[0].message.content || '' : '';
  }
  if (provider === 'gemini') {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
      method: 'POST', signal,
      headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
      body: JSON.stringify({ systemInstruction: { parts: [{ text: AI_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text }] }], generationConfig: { maxOutputTokens: 60000 } })
    });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gemini API ${r.status}: ${(j.error && j.error.message) || r.statusText}`);
    const c = (j.candidates || [])[0];
    return c && c.content ? (c.content.parts || []).map(p => p.text || '').join('') : '';
  }
  throw new Error('알 수 없는 AI: ' + provider);
}

/* ── 새 디자인: AI 가 「발표 엔진」 HTML 을 새로 만든다. 데이터(검수된 JSON)는 프로그램이 넣는다 ── */
/* 디자인 지침(레퍼런스에서 뽑은 것) + 데이터 형식(작업 지침의 JSON 형식 부분) + 프로그램과의 약속 */
function enginePrompt(design, basePrompt, req, designPrompt) {
  const spec = (basePrompt.match(/# JSON 형식[\s\S]*?(?=\n# HTML 모드|\n# 금지|$)/) || [''])[0];
  const head = (designPrompt || basePrompt.replace(/OUTPUT_MODE\s*=\s*\w+/, 'OUTPUT_MODE = html')) + (spec ? '\n\n# 데이터 형식(참고)\n' + spec.replace(/^# JSON 형식[^\n]*\n/, '') : '');
  const data = { deck: design.deck, slides: design.slides.map(s => { const o = Object.assign({}, s); for (const k in o) if (k[0] === '_') delete o[k]; return o; }) };
  const kinds = [...new Set(data.slides.flatMap(s => (s.elements || []).map(e => e.kind)))];
  const types = [...new Set(data.slides.map(s => s.type))];
  return head + `

# 이번 작업: 새 디자인의 발표 엔진 만들기
- 아래 「데이터」(위 JSON 형식, 이미 검수됨)를 그리는 단일 HTML 파일을 **새로 디자인해** 만든다. 흔한 보고서 틀(제목+글머리표+카드 반복)에 머물지 말고, 내용에 어울리는 새로운 시각 언어(배치의 리듬, 크기 대비, 글꼴 조합, 도형·선·여백, 장 전환)를 정해 장마다 변주한다. 단 위 디자인 지침(1920×1080 무대, 장 머리 구조, 배치 패턴, 숫자·그래프 동기화, 속도 곡선, 금지 사항)은 지킨다.
- 디자인 요청: ${req && req.trim() ? req.trim() : '내용과 청중에 맞게 자유롭게(단정하되 지루하지 않게)'}
- 이 데이터에 나오는 장 유형: ${types.join(', ')} / 요소: ${kinds.join(', ')}
- 계약(프로그램이 이 자리에 데이터를 넣는다. 반드시 지킨다):
  1. <script id="hsmd-data" type="application/json">{}<\/script> 와 <script id="hsmd-media" type="application/json">{}<\/script> 를 그대로 둔다(내용은 {}).
  2. 스크립트는 JSON.parse(document.getElementById('hsmd-data').textContent) 로 {deck, slides} 를 읽어 그린다. 그림은 hsmd-media 의 {이름: dataURI} 에서 image 요소의 src_ref 로 찾고, 로고는 media.__logo(있을 때만) 이다.
  3. 지침의 모든 장 유형과 요소 kind(kpi, hbar, vbar, line, share, table, bullets, process, timeline, cards, callout, note, image, agenda, free)를 그릴 수 있어야 한다(나중에 데이터가 바뀌어도 그려지도록). 모르는 kind 는 글로 보여 준다. 값은 숫자 또는 "1,234명" 같은 글자일 수 있다 — 글자면 원문 그대로 보여 주고 숫자 부분만 센다. vbar 는 values 또는 series, line 은 series, free 는 boxes(x·y·w·h 는 0~1 비율, paras 글, img 그림 이름).
  4. window.HSMD_MODE 가 'print' 또는 'pdf' 이면(또는 location.hash 가 #print·#pdf) 모든 장을 움직임 없이 최종 상태로 차례대로 1920×1080 한 쪽씩(@page{size:1920px 1080px;margin:0}) 보여 준다(대기 화면·자동 오프닝은 빼고, 단계 공개는 모두 켠 상태). 'print' 일 때만 다 그린 뒤 window.print() 를 부른다.
  5. 다 그리면 window.__HSMD_READY__ = true 로 두고, window.parent !== window 이면 parent.postMessage({hsmd:'ready', slides: 장 수, overflow: [넘친 장 번호], errors: [그리기 오류]}, '*') 를 보낸다.
  6. 데이터의 글·숫자를 바꾸거나 원문에 없는 글·숫자를 덧붙이지 않는다(장식용 기호·쪽 번호 제외).
  7. 외부 연결은 Google Fonts 만. 슬라이드별 그리기는 try/catch 로 감싼다. 데이터를 화면에 넣을 때 이스케이프한다(<b> 만 예외).
- 출력: 첫 줄 ###BEGIN###, 그다음 <!DOCTYPE html> 부터 </html> 까지 파일 전체, 마지막 줄 ###END###. 아티팩트·캔버스·미리보기 기능을 쓰지 말고 답변 안에 코드 그대로 적는다. 설명은 쓰지 않는다.

# 데이터(디자인 참고용. 실제 데이터는 프로그램이 hsmd-data 에 넣는다)
${JSON.stringify(data)}`;
}
function engineFromText(t) {
  let s = String(t || '');
  const m = s.match(/###BEGIN###([\s\S]*?)(?:###END###|$)/); if (m) s = m[1];
  const a = s.search(/<!DOCTYPE html|<html[\s>]/i), b = s.toLowerCase().lastIndexOf('</html>');
  if (a < 0 || b < a) return null;
  return s.slice(a, b + 7);
}
async function runAiEngine(cfg, design, basePrompt, req, onStep, signal, designPrompt) {
  const text = enginePrompt(design, basePrompt, req, designPrompt);
  onStep(`${AI_PROVIDERS[cfg.provider].label}: 새 디자인을 만드는 중… (1~3분)`);
  let html = engineFromText(await aiAskOnce(cfg, text, signal, 'html'));
  if (!html || !/id=["']hsmd-data["']/.test(html)) {
    onStep('디자인 답이 약속한 형식이 아니라 한 번 더 묻습니다');
    html = engineFromText(await aiAskOnce(cfg, text + '\n\n# 다시 요청\n앞선 답에서 HTML 전체를 찾지 못했거나 <script id="hsmd-data"> 자리가 없었습니다. 계약 1~7을 지켜 ###BEGIN### 과 ###END### 사이에 파일 전체만 적어 주세요.', signal, 'html'));
  }
  if (!html) throw new Error('AI 답에서 HTML 파일을 찾지 못했습니다.');
  if (!/id=["']hsmd-data["']/.test(html)) throw new Error('AI 디자인에 데이터 자리(hsmd-data)가 없습니다.');
  return html;
}

/* ── 한 번 묻기(웹 로그인 또는 API) ── */
async function aiAskOnce(cfg, text, signal, expect) {
  if (cfg.via === 'web') {
    if (!window.HSMD_NATIVE) throw new Error('웹 로그인 연동은 설치형 앱에서만 됩니다.');
    const r = await window.HSMD_NATIVE.ask(cfg.provider, text, { expect: expect || 'json' });
    if (!r || !r.ok) { const e = new Error((r && r.error) || 'AI 응답 없음'); e.code = r && r.code; throw e; }
    return r.text;
  }
  return apiAsk(cfg.provider, cfg.key, cfg.model, text, signal);
}

/* ── 전체 실행: 묶음마다 묻고, JSON 을 못 읽으면 한 번 더 묻는다 ── */
async function runAiDesign(cfg, src, basePrompt, protag, onStep, signal) {
  const qs = aiPrompts(src, basePrompt, protag), parts = [], raw = [];
  for (let k = 0; k < qs.length; k++) {
    const q = qs[k];
    onStep(`${AI_PROVIDERS[cfg.provider].label}: ${q.label} 묻는 중…`, k, qs.length);
    let text = await aiAskOnce(cfg, q.text, signal), obj = null;
    raw.push(text);
    try { obj = parseLooseJson(text); } catch (e) { obj = null; }
    if (!obj || !Array.isArray(obj.slides)) {
      onStep(`${q.label}: 답을 JSON 으로 읽지 못해 한 번 더 묻습니다`, k, qs.length);
      text = await aiAskOnce(cfg, q.text + '\n\n# 다시 요청\n앞선 답을 프로그램이 JSON 으로 읽지 못했습니다. 설명 없이 ###BEGIN### 과 ###END### 사이에 JSON 하나만 적어 주세요.', signal);
      raw.push(text);
      obj = parseLooseJson(text);
      if (!Array.isArray(obj.slides)) throw new Error(`${q.label}: slides 가 없는 답입니다`);
    }
    parts.push(obj);
  }
  return { merged: mergeAnswers(parts), raw, asks: qs.length };
}
