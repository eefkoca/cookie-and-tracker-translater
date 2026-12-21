import { appendFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { validateExplainRequest } from './validate.js';
import { LruCache, cacheKey } from './cache.js';
import { templateProvider } from './providers.js';

export const MAX_BODY_BYTES = 32 * 1024;
export const MAX_VALIDATION_BYTES = 512 * 1024;

export function createApp({ provider = templateProvider, fallback = templateProvider, cache = new LruCache(), logger = console,
                            rateLimit = { windowMs: 60000, max: 60 }, validation = null } = {}) {
  const hitsByIp = new Map();
  const stats = { requests: 0, errors: 0, fallbacks: 0, consentMissing: 0 };
  const validationReports = new Map();   // pageHost + startedAt -> latest report (validation mode only)

  function json(res, status, obj) {
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify(obj));
  }
  function cors(req, res) {
    const origin = req.headers.origin || '';
    if (origin.startsWith('chrome-extension://')) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', 'POST, GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, X-PT-Consent');
    return origin === '' || origin.startsWith('chrome-extension://');
  }
  function limited(ip) {
    const now = Date.now();
    const arr = (hitsByIp.get(ip) || []).filter(t => now - t < rateLimit.windowMs);
    arr.push(now); hitsByIp.set(ip, arr);
    return arr.length > rateLimit.max;
  }
  async function readBody(req, max) {
    let raw = '', size = 0;
    for await (const chunk of req) { size += chunk.length; if (size > max) return { tooLarge: true }; raw += chunk; }
    try { return { body: JSON.parse(raw) }; } catch { return { invalid: true }; }
  }

  return async function handler(req, res) {
    const started = process.hrtime.bigint();
    const allowedOrigin = cors(req, res);
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
    if (req.method === 'GET' && req.url === '/health') {
      return json(res, 200, { status: 'ok', provider: provider.name, validation: !!validation, cacheSize: cache.size, cacheHits: cache.hits, cacheMisses: cache.misses, ...stats });
    }

    // ---- validation mode (only when the server was started with VALIDATION=1) ----
    if (req.url.startsWith('/api/v1/validation/')) {
      if (!validation) return json(res, 404, { error: 'validation mode disabled' });
      if (req.method === 'GET' && req.url === '/api/v1/validation/export') {
        return json(res, 200, { count: validationReports.size, reports: [...validationReports.values()] });
      }
      if (req.method === 'POST' && req.url === '/api/v1/validation/report') {
        if (!allowedOrigin) return json(res, 403, { error: 'origin not allowed' });
        const r = await readBody(req, MAX_VALIDATION_BYTES);
        if (r.tooLarge) return json(res, 413, { error: 'payload too large' });
        if (r.invalid || typeof r.body?.pageHost !== 'string') return json(res, 400, { error: 'invalid report' });
        const k = `${r.body.pageHost}|${r.body.startedAt}`;
        validationReports.set(k, r.body);
        if (validation.file) { mkdirSync(path.dirname(validation.file), { recursive: true }); appendFileSync(validation.file, JSON.stringify(r.body) + '\n'); }
        return json(res, 200, { ok: true, stored: validationReports.size });
      }
      return json(res, 404, { error: 'not found' });
    }

    if (req.url !== '/api/v1/explain') return json(res, 404, { error: 'not found' });
    if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
    if (!allowedOrigin) return json(res, 403, { error: 'origin not allowed' });
    if (limited(req.socket.remoteAddress)) return json(res, 429, { error: 'rate limit exceeded' });
    stats.requests++;

    const r = await readBody(req, MAX_BODY_BYTES);
    if (r.tooLarge) { stats.errors++; return json(res, 413, { error: 'payload too large' }); }
    if (r.invalid) { stats.errors++; return json(res, 400, { error: 'invalid JSON' }); }
    const body = r.body;
    const v = validateExplainRequest(body);
    if (!v.ok) { stats.errors++; return json(res, 422, { error: 'validation failed', details: v.errors }); }

    // Defence in depth: an external AI provider is used only if the client declares recorded user consent.
    const consent = req.headers['x-pt-consent'] === 'v1';
    const useProvider = provider === templateProvider || consent ? provider : templateProvider;
    if (!consent && provider !== templateProvider) stats.consentMissing++;

    const k = cacheKey(body) + '|' + useProvider.name;
    const noCache = req.headers['x-pt-no-cache'] === '1';
    const hit = noCache ? undefined : cache.get(k);
    if (hit) return json(res, 200, { source: hit.source, cached: true, explanation: hit.explanation, serverMs: ms(started) });

    let source = useProvider.name, out;
    try { out = await useProvider.explain(body, { noCache }); }
    catch (err) {
      stats.fallbacks++;
      logger.warn?.(`[backend] provider ${useProvider.name} failed: ${err.message}; using ${fallback.name}`);
      out = await fallback.explain(body); source = `${fallback.name} (fallback: ${err.message})`;
    }
    if (!consent && provider !== templateProvider) source = `${source} (no consent header)`;
    cache.set(k, { source, explanation: out.explanation });
    logger.log?.(`[backend] explain ok: ${body.trackers.length} trackers, context=${body.siteContext}, source=${source}, ${ms(started)} ms`);
    return json(res, 200, { source, cached: false, explanation: out.explanation, meta: out.meta || null, serverMs: ms(started) });
  };
}
const ms = (start) => Number((process.hrtime.bigint() - start) / 1000n) / 1000;
