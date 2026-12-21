import { templateExplain } from '../extension/lib/explain.js';
import { SYSTEM_PROMPT, buildUserPrompt } from './prompt.js';

// Provider 1: deterministic templates (offline, zero cost) — default and fallback.
export const templateProvider = {
  name: 'template',
  async explain(req) { return { explanation: templateExplain(req) }; }
};

// Extract the JSON object from a model reply (some models wrap it in ```json fences or add text).
export function parseModelJson(text) {
  if (typeof text !== 'string') throw new Error('empty model reply');
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{'), end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) throw new Error('no JSON object in model reply');
  return JSON.parse(candidate.slice(start, end + 1));
}

// Provider 2: any OpenAI-compatible Chat Completions endpoint, e.g.
//   Google Gemini: LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai  LLM_MODEL=<gemini flash model>
//   OpenAI:        LLM_BASE_URL=https://api.openai.com/v1                               LLM_MODEL=gpt-4o-mini
// Optional request parameters (response_format, reasoning_effort) are dropped automatically if the endpoint rejects them.
const WEIGHT = { fingerprinting: 25, session_replay: 15, advertising: 12, social: 8, analytics: 5, essential: 0 };
// For very large pages only the most privacy-relevant trackers are sent to the model (prompt size drives latency);
// the remaining ones receive deterministic template sentences, so every tracker is still explained.
export function splitForLlm(trackers, maxTrackers) {
  const ranked = [...trackers].sort((a, b) => (WEIGHT[b.category] ?? 0) - (WEIGHT[a.category] ?? 0) || a.domain.localeCompare(b.domain));
  return { llm: ranked.slice(0, maxTrackers), rest: ranked.slice(maxTrackers) };
}

// Provider 2: any OpenAI-compatible Chat Completions endpoint, e.g.
//   Google Gemini: LLM_BASE_URL=https://generativelanguage.googleapis.com/v1beta/openai  LLM_MODEL=gemini-3.5-flash-lite
//   OpenAI:        LLM_BASE_URL=https://api.openai.com/v1                               LLM_MODEL=gpt-4o-mini
// Optional request parameters (response_format, reasoning_effort) are dropped automatically if the endpoint rejects them.
// One retry is made for HTTP 429/503 within the same time budget (Report #3 live evaluation showed transient 503s).
// Sentence memory (Report #4): a tracker's sentence depends only on the company, category and role, not on the page,
// so a sentence written once by the model is reused on later pages. Only trackers without a remembered sentence are
// sent to the model (shorter output = lower latency); if all are remembered, no model call is made. The memory holds no
// browsing data (no page, no user), is kept in RAM only and is bypassed by the X-PT-No-Cache header.
export class SentenceMemory {
  constructor(max = 5000) { this.max = max; this.map = new Map(); this.hits = 0; }
  key(t, locale) { return `${t.domain}|${t.category}|${t.note || ''}|${locale || 'en'}`; }
  get(t, locale) { const k = this.key(t, locale); const v = this.map.get(k); if (v) { this.map.delete(k); this.map.set(k, v); this.hits++; } return v; }
  set(t, locale, text) { const k = this.key(t, locale); this.map.delete(k); this.map.set(k, text); if (this.map.size > this.max) this.map.delete(this.map.keys().next().value); }
}

export function makeLlmProvider({ apiKey, baseUrl = 'https://api.openai.com/v1', model = 'gpt-4o-mini', timeoutMs = 25000, maxTrackers = 30,
                                  reasoningEffort = process.env.LLM_REASONING_EFFORT, fetchImpl = fetch, sleep = (ms) => new Promise(r => setTimeout(r, ms)),
                                  memory = new SentenceMemory() }) {
  baseUrl = baseUrl.replace(/\/+$/, '');
  let useResponseFormat = true, useReasoning = !!reasoningEffort;
  async function call(req, budgetMs) {
    const body = { model, temperature: 0.2,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(req) }] };
    if (useResponseFormat) body.response_format = { type: 'json_object' };
    if (useReasoning) body.reasoning_effort = reasoningEffort;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), Math.max(1, budgetMs));
    try {
      return await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(body)
      });
    } catch (e) { if (e.name === 'AbortError') throw new Error(`LLM timeout after ${timeoutMs} ms`); throw e; }
    finally { clearTimeout(t); }
  }
  return {
    name: `llm:${model}`,
    async explain(fullReq, { noCache = false } = {}) {
      const started = Date.now();
      const left = () => timeoutMs - (Date.now() - started);
      const remembered = new Map();
      if (!noCache) for (const t of fullReq.trackers) { const s = memory.get(t, fullReq.locale); if (s) remembered.set(t.domain, s); }
      const fresh = fullReq.trackers.filter(t => !remembered.has(t.domain));
      const memItems = fullReq.trackers.filter(t => remembered.has(t.domain)).map(t => ({ domain: t.domain, category: t.category, text: remembered.get(t.domain) }));
      if (!fresh.length) {   // every sentence known: no model call; summary and warning from the deterministic template
        const tpl = templateExplain(fullReq);
        return { explanation: { summary: tpl.summary, items: memItems, warnings: tpl.warnings },
                 meta: { providerMs: Date.now() - started, droppedItems: 0, usage: null, sentToModel: 0, templateFilled: 0, retries: 0, remembered: memItems.length } };
      }
      const { llm, rest } = splitForLlm(fresh, maxTrackers);
      const pageCategories = {}; for (const t of fullReq.trackers) pageCategories[t.category] = (pageCategories[t.category] || 0) + 1;
      const req = { ...fullReq, trackers: llm, totalTrackers: fullReq.trackers.length, pageCategories };
      let res = await call(req, left()), retries = 0;
      if (res.status === 400 && (useResponseFormat || useReasoning)) {   // endpoint does not support an optional parameter
        useResponseFormat = false; useReasoning = false;
        res = await call(req, left());
      }
      if ((res.status === 429 || res.status === 503) && left() > 3000) {
        const ra = Number(res.headers?.get?.('retry-after'));
        await sleep(Math.min(Number.isFinite(ra) && ra > 0 ? ra * 1000 : 2000, left() - 2000));
        retries++; res = await call(req, left());
      }
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
      const data = await res.json();
      const parsed = parseModelJson(data.choices?.[0]?.message?.content);
      if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.items)) throw new Error('LLM output failed schema check');
      // Guard against hallucinated trackers: keep only items whose domain was in the request.
      const allowed = new Set(llm.map(x => x.domain));
      const before = parsed.items.length;
      parsed.items = parsed.items.filter(i => i && typeof i.text === 'string' && allowed.has(i.domain));
      parsed.warnings = Array.isArray(parsed.warnings) ? parsed.warnings.filter(w => typeof w === 'string') : [];
      for (const i of parsed.items) { const t = llm.find(x => x.domain === i.domain); if (t) memory.set(t, fullReq.locale, i.text); }
      // trackers the model skipped or that were not sent get template sentences
      const covered = new Set([...parsed.items.map(i => i.domain), ...memItems.map(i => i.domain)]);
      const missing = fullReq.trackers.filter(t => !covered.has(t.domain));
      const filler = missing.length ? templateExplain({ ...fullReq, trackers: missing }).items : [];
      const order = new Map(fullReq.trackers.map((t, i) => [t.domain, i]));
      const items = [...parsed.items, ...memItems, ...filler].sort((a, b) => (order.get(a.domain) ?? 1e9) - (order.get(b.domain) ?? 1e9));
      return { explanation: { summary: parsed.summary, items, warnings: parsed.warnings },
               meta: { providerMs: Date.now() - started, droppedItems: before - parsed.items.length, usage: data.usage || null,
                       sentToModel: llm.length, templateFilled: filler.length, retries, remembered: memItems.length } };
    }
  };
}
