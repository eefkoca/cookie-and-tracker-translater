// Live LLM evaluation (Report #3, task N4). Requires the backend running with LLM_API_KEY set.
// Builds one explanation request per real website collected in validation mode and measures
// latency, schema validity, hallucination filtering, coverage, category consistency and readability.
// Usage: npm run eval:llm      Output: evidence/realworld/llm-eval.json and llm-eval.csv
import { readFileSync, writeFileSync } from 'node:fs';
import { fleschReadingEase } from './lib/readability.js';

const BACKEND = process.env.BACKEND || 'http://127.0.0.1:8787';
const IN = process.argv[2] || 'evidence/realworld/reports.jsonl';
const DELAY_MS = Number(process.env.EVAL_DELAY_MS || 4500);   // stays below free-tier requests-per-minute limits
const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.ceil(p / 100 * s.length) - 1)]; };
const KEYWORDS = {
  advertising: /\b(ad|ads|advert\w*|marketing|profile|target\w*|retarget\w*|follow you)\b/i,
  analytics: /\b(statistic\w*|analy\w*|measur\w*|count\w*|usage|visit\w*|traffic|perform\w*)\b/i,
  session_replay: /\b(record\w*|replay\w*|mouse|click\w*|scroll\w*|keystroke\w*|session\w*|video)\b/i,
  social: /\b(social|share|sharing|network|like|facebook|twitter|instagram|linkedin|profile)\b/i,
  fingerprinting: /\b(fingerprint\w*|device|identif\w*|recogni[sz]\w*|fraud|bot)\b/i,
  essential: /\b(necessary|essential|function\w*|secur\w*|consent|payment|required|cookie banner|protect\w*)\b/i
};
const SENSITIVE = new Set(['health', 'finance', 'children']);
const SHARING = new Set(['advertising', 'social', 'fingerprinting', 'session_replay']);

const lines = readFileSync(IN, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
const latest = new Map();      // first complete visit per site (largest request count for that visit)
for (const r of lines) {
  const k = r.pageHost.replace(/^www\./, '');
  const prev = latest.get(k);
  if (!prev || (prev.startedAt === r.startedAt && r.totalRequests >= prev.totalRequests) || (!prev.trackers.length && r.trackers.length)) latest.set(k, r);
}
const reports = [...latest.values()].filter(r => r.trackers.length > 0);
console.log(`${reports.length} sites with trackers from ${IN}`);

const health = await fetch(`${BACKEND}/health`).then(r => r.json()).catch(() => null);
if (!health || !health.provider.startsWith('llm:')) { console.error('Backend not running with an LLM provider (check .env and npm run backend).'); process.exit(1); }

const results = [];
for (const [i, r] of reports.entries()) {
  const payload = { schemaVersion: 1, siteContext: r.context, score: { score: r.score.score, grade: r.score.grade },
    trackers: r.trackers.slice(0, 100).map(t => ({ domain: t.domain, company: t.company, category: t.category, setsCookies: !!t.setsCookies, ...(t.note ? { note: t.note } : {}) })), locale: 'en' };
  const t0 = performance.now();
  const res = await fetch(`${BACKEND}/api/v1/explain`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-PT-Consent': 'v1', 'X-PT-No-Cache': '1' }, body: JSON.stringify(payload) });
  const body = await res.json();
  const latencyMs = Math.round(performance.now() - t0);
  // cache check: identical second request without the no-cache header
  const t1 = performance.now();
  const cached = await fetch(`${BACKEND}/api/v1/explain`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-PT-Consent': 'v1' }, body: JSON.stringify(payload) }).then(x => x.json());
  const cacheMs = Math.round(performance.now() - t1);
  const e = body.explanation || { summary: '', items: [], warnings: [] };
  const live = typeof body.source === 'string' && body.source.startsWith('llm:') && !body.source.includes('fallback');
  const covered = new Set(e.items.map(x => x.domain));
  const consistent = e.items.filter(it => { const t = payload.trackers.find(x => x.domain === it.domain); return t && KEYWORDS[t.category].test(it.text); }).length;
  const needsWarning = SENSITIVE.has(payload.siteContext) && payload.trackers.some(t => SHARING.has(t.category));
  const text = [e.summary, ...e.items.map(x => x.text)].join(' ');
  const row = { site: r.pageHost, context: payload.siteContext, trackers: payload.trackers.length, status: res.status, source: body.source, live,
    latencyMs, providerMs: body.meta?.providerMs ?? null, cacheHit: cached.cached === true, cacheMs, tokens: body.meta?.usage?.total_tokens ?? null,
    droppedHallucinated: body.meta?.droppedItems ?? 0, coverage: payload.trackers.length ? covered.size / payload.trackers.length : 1,
    categoryConsistency: e.items.length ? consistent / e.items.length : null, needsWarning, hasWarning: (e.warnings || []).length > 0,
    flesch: fleschReadingEase(text), wordsPerItem: e.items.length ? text.split(/\s+/).length / (e.items.length + 1) : null,
    summary: e.summary, warnings: e.warnings, items: e.items };
  results.push(row);
  console.log(`${String(i + 1).padStart(2)} ${r.pageHost.padEnd(28)} ${row.live ? 'LLM ' : 'FALLBACK'} ${latencyMs} ms  coverage ${(row.coverage * 100).toFixed(0)}%  consistency ${row.categoryConsistency === null ? '-' : (row.categoryConsistency * 100).toFixed(0) + '%'}  FRE ${row.flesch?.toFixed(0)}`);
  await sleep(DELAY_MS);
}
const live = results.filter(r => r.live);
const lat = live.map(r => r.latencyMs);
const summary = {
  date: new Date().toISOString(), provider: health.provider, sites: results.length, liveResponses: live.length,
  fallbacks: results.length - live.length,
  latencyMs: lat.length ? { p50: pct(lat, 50), p95: pct(lat, 95), max: Math.max(...lat), mean: Math.round(lat.reduce((a, b) => a + b, 0) / lat.length) } : null,
  cacheHitRate: results.filter(r => r.cacheHit).length / results.length,
  cacheMsMedian: pct(results.map(r => r.cacheMs), 50),
  hallucinatedItemsDropped: results.reduce((a, r) => a + r.droppedHallucinated, 0),
  meanCoverage: live.reduce((a, r) => a + r.coverage, 0) / (live.length || 1),
  meanCategoryConsistency: live.reduce((a, r) => a + (r.categoryConsistency ?? 0), 0) / (live.length || 1),
  warningRecall: (() => { const n = live.filter(r => r.needsWarning); return n.length ? n.filter(r => r.hasWarning).length / n.length : null; })(),
  meanFlesch: live.reduce((a, r) => a + (r.flesch ?? 0), 0) / (live.length || 1),
  totalTokens: live.reduce((a, r) => a + (r.tokens || 0), 0)
};
writeFileSync('evidence/realworld/llm-eval.json', JSON.stringify({ summary, results }, null, 2));
const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
writeFileSync('evidence/realworld/llm-eval.csv', ['site,context,trackers,live,latency_ms,coverage,consistency,flesch,summary']
  .concat(results.map(r => [r.site, r.context, r.trackers, r.live, r.latencyMs, r.coverage.toFixed(2), r.categoryConsistency?.toFixed(2), r.flesch?.toFixed(1), r.summary].map(esc).join(','))).join('\n'));
console.log('\nSUMMARY', JSON.stringify(summary, null, 2));
