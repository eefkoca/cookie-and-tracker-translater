import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApp, MAX_BODY_BYTES } from '../../backend/app.js';
import { validateExplainRequest } from '../../backend/validate.js';
import { LruCache, cacheKey } from '../../backend/cache.js';
import { makeLlmProvider, parseModelJson } from '../../backend/providers.js';

const quiet = { log() {}, warn() {} };
const good = { schemaVersion: 1, siteContext: 'health', score: { score: 70, grade: 'C' },
  trackers: [{ domain: 'doubleclick.net', company: 'Google', category: 'advertising', setsCookies: true },
             { domain: 'google-analytics.com', company: 'Google', category: 'analytics', setsCookies: false }] };

async function withServer(app, fn) {
  const srv = http.createServer(app); await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  try { return await fn(base); } finally { srv.close(); }
}
const post = (base, body, headers = {}) => fetch(`${base}/api/v1/explain`, { method: 'POST',
  headers: { 'Content-Type': 'application/json', 'X-PT-Consent': 'v1', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });

test('B01 valid request returns plain-language explanation with anomaly warning', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    const res = await post(base, good); const j = await res.json();
    assert.equal(res.status, 200); assert.equal(j.source, 'template'); assert.equal(j.cached, false);
    assert.equal(j.explanation.items.length, 2);
    assert.match(j.explanation.warnings[0], /Contextual anomaly/);
  });
});
test('B02 second identical request is served from cache', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    await post(base, good); const j = await (await post(base, good)).json();
    assert.equal(j.cached, true);
  });
});
test('B03 privacy guard: page URL or unknown fields are rejected (422)', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    const res = await post(base, { ...good, pageUrl: 'https://health.example/diagnosis?id=42' });
    assert.equal(res.status, 422);
    const j = await res.json(); assert.ok(j.details.some(d => d.includes('pageUrl')));
    const res2 = await post(base, { ...good, trackers: [{ ...good.trackers[0], path: '/x' }] });
    assert.equal(res2.status, 422);
  });
});
test('B04 malformed JSON (400), oversize body (413), wrong method (405), unknown route (404)', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    assert.equal((await post(base, '{bad')).status, 400);
    assert.equal((await post(base, 'x'.repeat(MAX_BODY_BYTES + 10))).status, 413);
    assert.equal((await fetch(`${base}/api/v1/explain`)).status, 405);
    assert.equal((await fetch(`${base}/nope`)).status, 404);
  });
});
test('B05 web-page origins are refused (403); extension origin allowed', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    assert.equal((await post(base, good, { Origin: 'https://evil.example' })).status, 403);
    const ok = await post(base, good, { Origin: 'chrome-extension://abcdefghijklmnop' });
    assert.equal(ok.status, 200); assert.equal(ok.headers.get('access-control-allow-origin'), 'chrome-extension://abcdefghijklmnop');
  });
});
test('B06 rate limit returns 429 after the configured maximum', async () => {
  await withServer(createApp({ logger: quiet, rateLimit: { windowMs: 60000, max: 3 } }), async (base) => {
    const codes = []; for (let i = 0; i < 5; i++) codes.push((await post(base, good)).status);
    assert.deepEqual(codes, [200, 200, 200, 429, 429]);
  });
});
test('B07 provider failure falls back to templates (no error shown to user)', async () => {
  const failing = { name: 'llm:test', explain: async () => { throw new Error('quota exceeded'); } };
  await withServer(createApp({ provider: failing, logger: quiet }), async (base) => {
    const j = await (await post(base, good)).json();
    assert.match(j.source, /^template \(fallback: quota exceeded\)$/); assert.ok(j.explanation.summary.length > 0);
  });
});
test('B08 LLM provider: request shape, schema check and hallucination filter (mocked HTTP)', async () => {
  let captured;
  const fakeFetch = async (url, init) => { captured = { url, body: JSON.parse(init.body), auth: init.headers.Authorization };
    return { ok: true, json: async () => ({ choices: [{ message: { content: JSON.stringify({ summary: 's',
      items: [{ domain: 'doubleclick.net', category: 'advertising', text: 'ok' }, { domain: 'invented.example', category: 'advertising', text: 'hallucinated' }],
      warnings: [] }) } }] }) }; };
  const p = makeLlmProvider({ apiKey: 'test-key', baseUrl: 'https://llm.example/v1', model: 'm', fetchImpl: fakeFetch });
  const out = await p.explain(good);
  assert.equal(captured.url, 'https://llm.example/v1/chat/completions');
  assert.equal(captured.auth, 'Bearer test-key');
  assert.ok(!JSON.stringify(captured.body).includes('http'), 'no URLs in prompt');
  assert.deepEqual(out.explanation.items.map(i => i.domain), ['doubleclick.net', 'google-analytics.com']); // hallucinated item dropped, skipped tracker filled from template
  assert.equal(out.meta.droppedItems, 1); assert.equal(out.meta.templateFilled, 1);
});
test('B09 validator and cache key are order-independent', () => {
  assert.equal(validateExplainRequest(good).ok, true);
  assert.equal(validateExplainRequest({ ...good, siteContext: 'casino' }).ok, false);
  const rev = { ...good, trackers: [...good.trackers].reverse() };
  assert.equal(cacheKey(good), cacheKey(rev));
  let t = 0; const c = new LruCache({ max: 2, ttlMs: 10, now: () => t });
  c.set('a', 1); c.set('b', 2); c.set('c', 3); assert.equal(c.get('a'), undefined); assert.equal(c.get('c'), 3);
  t = 11; assert.equal(c.get('c'), undefined);
});

test('B10 consent gate: without X-PT-Consent the external LLM is never called', async () => {
  let called = 0;
  const llm = { name: 'llm:test', explain: async () => { called++; return { explanation: { summary: 'x', items: [], warnings: [] } }; } };
  await withServer(createApp({ provider: llm, logger: quiet }), async (base) => {
    const res = await fetch(`${base}/api/v1/explain`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(good) });
    const j = await res.json();
    assert.equal(called, 0); assert.match(j.source, /no consent header/);
    await post(base, good); assert.equal(called, 1);
  });
});
test('B11 Gemini-style replies: ```json fences parsed; 400 on optional params retried without them', async () => {
  const bodies = [];
  const fakeFetch = async (url, init) => {
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.response_format || b.reasoning_effort) return { ok: false, status: 400, json: async () => ({}) };
    return { ok: true, status: 200, json: async () => ({ usage: { total_tokens: 321 }, choices: [{ message: { content:
      'Here you go:\n```json\n{"summary":"s","items":[{"domain":"doubleclick.net","category":"advertising","text":"t"}],"warnings":["w"]}\n```' } }] }) };
  };
  const p = makeLlmProvider({ apiKey: 'k', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', model: 'gemini-x', reasoningEffort: 'low', fetchImpl: fakeFetch });
  const out = await p.explain(good);
  assert.equal(bodies.length, 2); assert.ok(bodies[0].response_format && bodies[0].reasoning_effort);
  assert.ok(!bodies[1].response_format && !bodies[1].reasoning_effort);
  assert.equal(out.explanation.items.length, 2); assert.equal(out.meta.usage.total_tokens, 321);
  assert.deepEqual(parseModelJson('{"a":1}'), { a: 1 });
  assert.throws(() => parseModelJson('no json here'));
});
test('B12 validation endpoints: disabled by default (404); when enabled store and export reports', async () => {
  await withServer(createApp({ logger: quiet }), async (base) => {
    assert.equal((await fetch(`${base}/api/v1/validation/export`)).status, 404);
  });
  await withServer(createApp({ logger: quiet, validation: { file: null } }), async (base) => {
    const rep = { pageHost: 'www.example.com', startedAt: 1, trackers: [], thirdPartyHosts: { 'cdn.x.net': 2 } };
    const r1 = await fetch(`${base}/api/v1/validation/report`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' }, body: JSON.stringify(rep) });
    assert.equal(r1.status, 403);
    const r2 = await fetch(`${base}/api/v1/validation/report`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(rep) });
    assert.equal(r2.status, 200);
    const ex = await (await fetch(`${base}/api/v1/validation/export`)).json();
    assert.equal(ex.count, 1); assert.equal(ex.reports[0].pageHost, 'www.example.com');
  });
});
test('B13 tracker note field: allowed value accepted, anything else rejected', () => {
  const withNote = { ...good, trackers: [{ domain: 'forter.com', company: 'Forter', category: 'fingerprinting', note: 'fraud / bot detection' }] };
  assert.equal(validateExplainRequest(withNote).ok, true);
  assert.equal(validateExplainRequest({ ...withNote, trackers: [{ ...withNote.trackers[0], note: 'https://site/page' }] }).ok, false);
});

test('B14 large pages: only the 30 most significant trackers go to the model; 503 is retried once within the time budget', async () => {
  const many = Array.from({ length: 40 }, (_, i) => ({ domain: `t${i}.example`, company: 'X', category: i < 5 ? 'fingerprinting' : 'analytics', setsCookies: false }));
  const req = { ...good, trackers: many };
  const calls = []; let n = 0;
  const fakeFetch = async (url, init) => {
    const b = JSON.parse(init.body); calls.push(b); n++;
    if (n === 1) return { ok: false, status: 503, headers: { get: () => '1' }, json: async () => ({}) };
    const sent = JSON.parse(b.messages[1].content);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ summary: 's',
      items: sent.trackers.map(t => ({ domain: t.domain, category: t.category, text: 'x' })), warnings: [] }) } }] }) };
  };
  const p = makeLlmProvider({ apiKey: 'k', model: 'm', fetchImpl: fakeFetch, sleep: async () => {}, maxTrackers: 30 });
  const out = await p.explain(req);
  const sent = JSON.parse(calls[1].messages[1].content);
  assert.equal(calls.length, 2); assert.equal(out.meta.retries, 1);
  assert.equal(sent.trackers.length, 30); assert.equal(sent.totalTrackersOnPage, 40);
  assert.ok(sent.trackers.slice(0, 5).every(t => t.category === 'fingerprinting'));   // most significant first
  assert.equal(out.explanation.items.length, 40); assert.equal(out.meta.templateFilled, 10);
});
test('B15 prompt v4: role hints for tag managers, monitoring and fraud protection; whole-page categories sent', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => { const b = JSON.parse(init.body); calls.push(b); const sent = JSON.parse(b.messages[1].content);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ summary: 's',
      items: sent.trackers.map(t => ({ domain: t.domain, category: t.category, text: `${t.domain} text` })), warnings: [] }) } }] }) }; };
  const p = makeLlmProvider({ apiKey: 'k', model: 'm', fetchImpl: fakeFetch, sleep: async () => {} });
  await p.explain({ ...good, trackers: [
    { domain: 'googletagmanager.com', company: 'Google', category: 'analytics', setsCookies: false },
    { domain: 'nr-data.net', company: 'New Relic', category: 'analytics', setsCookies: false },
    { domain: 'perfdrive.com', company: 'Radware Bot Manager', category: 'fingerprinting', setsCookies: false, note: 'fraud / bot detection' },
    { domain: 'criteo.com', company: 'Criteo', category: 'advertising', setsCookies: true }] });
  const sent = JSON.parse(calls[0].messages[1].content);
  assert.deepEqual(sent.trackers.map(t => t.role ?? null), ['fraud and bot protection', null, 'tag manager', 'monitoring']);
  assert.deepEqual(sent.pageCategories, { analytics: 2, fingerprinting: 1, advertising: 1 });
  assert.match(calls[0].messages[0].content, /Only session_replay may mention recording clicks/);
});
test('B16 sentence memory: a later page with known trackers needs no model call; X-PT-No-Cache bypasses the memory', async () => {
  let calls = 0;
  const fakeFetch = async (url, init) => { calls++; const sent = JSON.parse(JSON.parse(init.body).messages[1].content);
    return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content: JSON.stringify({ summary: 's',
      items: sent.trackers.map(t => ({ domain: t.domain, category: t.category, text: `${t.domain} text` })), warnings: [] }) } }] }) }; };
  const provider = makeLlmProvider({ apiKey: 'k', model: 'm', fetchImpl: fakeFetch, sleep: async () => {} });
  await withServer(createApp({ provider, logger: quiet }), async (base) => {
    await post(base, good);                                                    // page 1: model writes 2 sentences
    const page2 = { ...good, siteContext: 'general', trackers: [...good.trackers, { domain: 'criteo.com', company: 'Criteo', category: 'advertising', setsCookies: true }] };
    const j2 = await (await post(base, page2)).json();                         // page 2: only criteo.com is new
    assert.equal(calls, 2); assert.equal(j2.meta.sentToModel, 1); assert.equal(j2.meta.remembered, 2);
    assert.deepEqual(j2.explanation.items.map(i => i.domain), page2.trackers.map(t => t.domain));   // page order kept
    const page3 = { ...good, siteContext: 'news' };                            // page 3: everything known -> no call
    const j3 = await (await post(base, page3)).json();
    assert.equal(calls, 2); assert.equal(j3.meta.sentToModel, 0); assert.equal(j3.explanation.items[0].text, 'doubleclick.net text');
    await post(base, page3, { 'X-PT-No-Cache': '1' });                         // bypass: model called again
    assert.equal(calls, 3);
  });
});
