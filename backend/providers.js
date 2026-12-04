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
export function makeLlmProvider({ apiKey, baseUrl = 'https://api.openai.com/v1', model = 'gpt-4o-mini', timeoutMs = 12000,
                                  reasoningEffort = process.env.LLM_REASONING_EFFORT, fetchImpl = fetch }) {
  baseUrl = baseUrl.replace(/\/+$/, '');
  let useResponseFormat = true, useReasoning = !!reasoningEffort;
  async function call(req) {
    const body = { model, temperature: 0.2,
      messages: [{ role: 'system', content: SYSTEM_PROMPT }, { role: 'user', content: buildUserPrompt(req) }] };
    if (useResponseFormat) body.response_format = { type: 'json_object' };
    if (useReasoning) body.reasoning_effort = reasoningEffort;
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      return await fetchImpl(`${baseUrl}/chat/completions`, {
        method: 'POST', signal: ctrl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` }, body: JSON.stringify(body)
      });
    } finally { clearTimeout(t); }
  }
  return {
    name: `llm:${model}`,
    async explain(req) {
      const started = Date.now();
      let res = await call(req);
      if (res.status === 400 && (useResponseFormat || useReasoning)) {   // endpoint does not support an optional parameter
        useResponseFormat = false; useReasoning = false;
        res = await call(req);
      }
      if (!res.ok) throw new Error(`LLM HTTP ${res.status}`);
      const data = await res.json();
      const parsed = parseModelJson(data.choices?.[0]?.message?.content);
      if (typeof parsed.summary !== 'string' || !Array.isArray(parsed.items)) throw new Error('LLM output failed schema check');
      // Guard against hallucinated trackers: keep only items whose domain was in the request.
      const allowed = new Set(req.trackers.map(x => x.domain));
      const before = parsed.items.length;
      parsed.items = parsed.items.filter(i => i && typeof i.text === 'string' && allowed.has(i.domain));
      parsed.warnings = Array.isArray(parsed.warnings) ? parsed.warnings.filter(w => typeof w === 'string') : [];
      return { explanation: { summary: parsed.summary, items: parsed.items, warnings: parsed.warnings },
               meta: { providerMs: Date.now() - started, droppedItems: before - parsed.items.length, usage: data.usage || null } };
    }
  };
}
