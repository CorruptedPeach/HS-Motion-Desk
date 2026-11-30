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
const AI_SYSTEM = '너는 사용자가 준 작업 지침을 그대로 따르는 발표자료 연출 설계자다. 출력은 ###BEGIN### 줄과 ###END### 줄 사이의 JSON 하나뿐이다.';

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
      body: JSON.stringify({ model: m, max_tokens: 32000, system: AI_SYSTEM, output_config: { effort: 'medium' }, fallbacks: 'default', messages: [{ role: 'user', content: text }] })
    });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Claude API ${r.status}: ${(j.error && j.error.message) || r.statusText}`);
    if (j.stop_reason === 'refusal') throw new Error('Claude 가 이 요청을 거절했습니다' + (j.stop_details && j.stop_details.category ? ` (${j.stop_details.category})` : ''));
    const t = (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    if (j.stop_reason === 'max_tokens') return t + '\n(답이 길이 한도에서 끊겼습니다)';
    return t;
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
      body: JSON.stringify({ systemInstruction: { parts: [{ text: AI_SYSTEM }] }, contents: [{ role: 'user', parts: [{ text }] }], generationConfig: { maxOutputTokens: 32000 } })
    });
    j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`Gemini API ${r.status}: ${(j.error && j.error.message) || r.statusText}`);
    const c = (j.candidates || [])[0];
    return c && c.content ? (c.content.parts || []).map(p => p.text || '').join('') : '';
  }
  throw new Error('알 수 없는 AI: ' + provider);
}

/* ── 한 번 묻기(웹 로그인 또는 API) ── */
async function aiAskOnce(cfg, text, signal) {
  if (cfg.via === 'web') {
    if (!window.HSMD_NATIVE) throw new Error('웹 로그인 연동은 설치형 앱에서만 됩니다.');
    const r = await window.HSMD_NATIVE.ask(cfg.provider, text);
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
