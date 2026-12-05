// Checks the LLM configuration in .env: lists available models and makes one test call.
// Usage: npm run llm:check
import { loadAllEnv } from '../backend/env.js';
import { makeLlmProvider } from '../backend/providers.js';
loadAllEnv();
const { LLM_API_KEY: key, LLM_BASE_URL: base = 'https://api.openai.com/v1', LLM_MODEL: model } = process.env;
if (!key || key.startsWith('paste')) { console.error('LLM_API_KEY is missing. Copy .env.example to .env and paste your key.'); process.exit(1); }
console.log(`Endpoint: ${base}\nModel:    ${model}`);
try {
  const r = await fetch(`${base.replace(/\/+$/, '')}/models`, { headers: { Authorization: `Bearer ${key}` } });
  const j = await r.json();
  const ids = (j.data || []).map(m => m.id.replace(/^models\//, '')).filter(id => /flash|mini|gpt/i.test(id));
  console.log(`Models available (${r.status}): ${ids.slice(0, 25).join(', ') || JSON.stringify(j).slice(0, 300)}`);
} catch (e) { console.log(`Could not list models: ${e.message}`); }
const p = makeLlmProvider({ apiKey: key, baseUrl: base, model });
const sample = { schemaVersion: 1, siteContext: 'health', score: { score: 70, grade: 'C' },
  trackers: [{ domain: 'doubleclick.net', company: 'Google', category: 'advertising', setsCookies: true },
             { domain: 'hotjar.com', company: 'Hotjar', category: 'session_replay', setsCookies: false }] };
const t0 = Date.now();
try {
  const out = await p.explain(sample);
  console.log(`\nOK — ${Date.now() - t0} ms, tokens: ${JSON.stringify(out.meta.usage)}`);
  console.log(JSON.stringify(out.explanation, null, 2));
} catch (e) { console.error(`\nTest call FAILED after ${Date.now() - t0} ms: ${e.message}`); process.exit(1); }
