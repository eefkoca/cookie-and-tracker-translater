// Cookie and Tracker Translator — Manifest V3 background service worker.
// Observes (does not block) network requests with chrome.webRequest, matches request hostnames
// against the local tracker dataset, records Set-Cookie responses, computes the privacy score,
// and serves results to the popup. Blocking ("Tracker Shield") is done with declarativeNetRequest.
import { hostnameOf, registrableDomain, isThirdParty, setPublicSuffixRules } from './lib/domain.js';
import { TrackerDb } from './lib/trackerDb.js';
import { computeScore, categoryCounts } from './lib/score.js';
import { classifySite, CONTEXTS } from './lib/context.js';
import { templateExplain } from './lib/explain.js';
import { buildExplainPayload } from './lib/payload.js';
import { CONFIG } from './config.js';

// Ring buffer of recent log lines (also printed to the service-worker console) for diagnostics/E2E evidence.
globalThis.__ptLogs = [];
const log = (...a) => {
  const line = `${new Date().toISOString()} ${CONFIG.logPrefix} ${a.join(' ')}`;
  console.log(line);
  globalThis.__ptLogs.push(line); if (globalThis.__ptLogs.length > 500) globalThis.__ptLogs.shift();
};
let db = null;
const loadJson = (f) => fetch(chrome.runtime.getURL(f)).then(r => r.json());
const dbReady = Promise.all([
  loadJson('data/trackers.json').then(data => { db = new TrackerDb(data); log(`tracker dataset v${db.version} loaded: ${db.size} domains`); }),
  loadJson('data/psl.json').then(psl => { setPublicSuffixRules(psl.rules); log(`public suffix list ${psl.version} loaded: ${psl.count} rules`); })
    .catch(e => log(`PSL not loaded (${e.message}) — using fallback suffixes`))
]);

// ---------- settings (privacy by default: AI off, site type not shared, validation off) ----------
export const DEFAULT_SETTINGS = { aiConsent: null, shareSiteType: false, validationMode: false };
export const CONSENT_VERSION = 1;
async function getSettings() {
  const s = (await chrome.storage.local.get('settings')).settings || {};
  return { ...DEFAULT_SETTINGS, ...s };
}
async function updateSettings(patch) {
  const s = { ...(await getSettings()), ...patch };
  await chrome.storage.local.set({ settings: s });
  log(`settings updated: ai=${!!s.aiConsent?.granted} shareSiteType=${s.shareSiteType} validation=${s.validationMode}`);
  return s;
}
const hasConsent = (s) => s.aiConsent?.granted === true && s.aiConsent?.version === CONSENT_VERSION;

// ---------- per-tab state (memory + chrome.storage.session so it survives SW restarts) ----------
const tabs = new Map();
const key = (tabId) => `tab:${tabId}`;

function newTabState(pageUrl) {
  const pageHost = hostnameOf(pageUrl);
  return { pageUrl, pageHost, context: classifySite(pageHost), contextSource: 'auto',
           trackers: {}, unknown: {}, thirdPartyHosts: {}, firstPartyRequests: 0, totalRequests: 0, startedAt: Date.now() };
}
async function getTab(tabId) {
  if (tabs.has(tabId)) return tabs.get(tabId);
  const stored = (await chrome.storage.session.get(key(tabId)))[key(tabId)];
  if (stored) tabs.set(tabId, stored);
  return stored || null;
}
const pendingSave = new Set();
function save(tabId) {
  if (pendingSave.has(tabId)) return;
  pendingSave.add(tabId);
  setTimeout(() => {
    pendingSave.delete(tabId);
    const s = tabs.get(tabId);
    if (s) chrome.storage.session.set({ [key(tabId)]: s });
    updateBadge(tabId);
    maybeReportForValidation(tabId);
  }, 250);
}

// ---------- request observation ----------
chrome.webRequest.onBeforeRequest.addListener((details) => {
  if (details.tabId < 0) return; // requests not tied to a tab (e.g. the extension itself)
  handleRequest(details);
}, { urls: ['<all_urls>'] });

async function handleRequest(details) {
  await dbReady;
  if (!/^https?:/.test(details.url)) return; // ignore chrome-extension://, data:, file: etc.
  if (details.type === 'main_frame') {
    if ((await getSettings()).validationMode && (await getTab(details.tabId))) {
      clearTimeout(validationTimers.get(details.tabId)); validationTimers.delete(details.tabId);
      await sendValidationReport(details.tabId, true);   // final state of the page being left
    }
    tabs.set(details.tabId, newTabState(details.url));
    log(`tab ${details.tabId}: navigation to ${hostnameOf(details.url)} — state reset`);
    save(details.tabId);
    return;
  }
  const state = await getTab(details.tabId);
  if (!state) return;
  const host = hostnameOf(details.url);
  if (!host || !/^https?:/.test(details.url)) return;
  state.totalRequests++;
  if (!isThirdParty(host, state.pageHost)) { state.firstPartyRequests++; save(details.tabId); return; }
  state.thirdPartyHosts ||= {};
  state.thirdPartyHosts[host] = (state.thirdPartyHosts[host] || 0) + 1;
  const hit = db.match(host);
  if (hit) {
    const t = state.trackers[hit.domain] ||= { domain: hit.domain, company: hit.company, category: hit.category,
      ...(hit.note ? { note: hit.note } : {}), hosts: [], requests: 0, setsCookies: false, blocked: 0, types: [] };
    t.requests++;
    if (!t.hosts.includes(host)) t.hosts.push(host);
    if (!t.types.includes(details.type)) t.types.push(details.type);
    log(`tab ${details.tabId}: tracker ${host} -> ${hit.company} [${hit.category}] (${details.type})`);
  } else {
    const rd = registrableDomain(host);
    state.unknown[rd] = (state.unknown[rd] || 0) + 1;
  }
  save(details.tabId);
}

// Set-Cookie headers are only exposed to webRequest when "extraHeaders" is requested.
chrome.webRequest.onHeadersReceived.addListener(async (details) => {
  if (details.tabId < 0 || details.type === 'main_frame') return;
  const hasCookie = (details.responseHeaders || []).some(h => h.name.toLowerCase() === 'set-cookie');
  if (!hasCookie) return;
  await dbReady;
  const state = await getTab(details.tabId);
  const hit = db.match(hostnameOf(details.url));
  if (state && hit && state.trackers[hit.domain]) {
    state.trackers[hit.domain].setsCookies = true;
    log(`tab ${details.tabId}: ${hit.domain} set a third-party cookie`);
    save(details.tabId);
  }
}, { urls: ['<all_urls>'] }, ['responseHeaders', 'extraHeaders']);

// Requests cancelled by the Tracker Shield surface here with ERR_BLOCKED_BY_CLIENT.
chrome.webRequest.onErrorOccurred.addListener(async (details) => {
  if (details.tabId < 0 || details.error !== 'net::ERR_BLOCKED_BY_CLIENT') return;
  await dbReady;
  const state = await getTab(details.tabId);
  const hit = db.match(hostnameOf(details.url));
  if (state && hit && state.trackers[hit.domain]) { state.trackers[hit.domain].blocked++; save(details.tabId); }
}, { urls: ['<all_urls>'] });

chrome.tabs.onRemoved.addListener((tabId) => { tabs.delete(tabId); chrome.storage.session.remove(key(tabId)); });

// ---------- report ----------
async function buildReport(tabId) {
  await dbReady;
  const state = await getTab(tabId);
  if (!state) return { ok: false, reason: 'no-data' };
  const shield = await getShield();
  const all = Object.values(state.trackers);
  const active = all.filter(t => !(shield[t.category] && t.blocked > 0 && t.blocked >= t.requests));
  const ctx = CONTEXTS[state.context] || CONTEXTS.general;
  const unknownCount = Object.keys(state.unknown).length;
  const score = computeScore(active, db.categories, ctx, unknownCount);
  const unshielded = computeScore(all, db.categories, ctx, unknownCount);
  return {
    ok: true, tabId, pageHost: state.pageHost, context: state.context, contextSource: state.contextSource,
    contextLabel: ctx.label, sensitive: ctx.sensitive,
    trackers: all, unknownThirdParties: unknownCount, totalRequests: state.totalRequests,
    firstPartyRequests: state.firstPartyRequests, counts: categoryCounts(all),
    score, unshieldedScore: unshielded, categories: db.categories, datasetVersion: db.version, shield,
    aiConsent: hasConsent(await getSettings())
  };
}

const BADGE_COLORS = { A: '#1a9850', B: '#66bd63', C: '#fdae61', D: '#f46d43', F: '#d73027' };
async function updateBadge(tabId) {
  const r = await buildReport(tabId);
  if (!r.ok) return;
  chrome.action.setBadgeText({ tabId, text: r.score.grade }).catch(() => {});
  chrome.action.setBadgeBackgroundColor({ tabId, color: BADGE_COLORS[r.score.grade] }).catch(() => {});
}

// ---------- AI explanation (explicit user action + recorded consent only) ----------
// Data minimisation: only registrable tracker domains, company, category, cookie flag and score are sent.
// The site type (e.g. "health") is sent only if the user enabled "Share site type"; otherwise "general".
// The page URL, hostname, path, query string and cookie values are NEVER sent.
async function explain(tabId) {
  const report = await buildReport(tabId);
  if (!report.ok) return report;
  const settings = await getSettings();
  const payload = buildExplainPayload(report, settings);
  const started = performance.now();
  // Local explanation always uses the real site type (it never leaves the device).
  const localPayload = { ...payload, siteContext: report.context };
  if (!hasConsent(settings)) {
    log('explain: no AI consent — local explanation only, nothing sent');
    return { ok: true, source: 'local (no consent)', cached: false, explanation: templateExplain(localPayload),
             latencyMs: Math.round(performance.now() - started), payloadSent: null };
  }
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), CONFIG.backendTimeoutMs);
    const res = await fetch(CONFIG.backendUrl, { method: 'POST', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/json', 'X-PT-Consent': `v${CONSENT_VERSION}` }, body: JSON.stringify(payload) });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`backend HTTP ${res.status}`);
    const body = await res.json();
    // Contextual warnings are computed locally so that they work even when the site type is not shared.
    const localWarnings = templateExplain(localPayload).warnings;
    body.explanation.warnings = [...new Set([...(localWarnings || []), ...(body.explanation.warnings || [])])];
    log(`explain: backend responded in ${Math.round(performance.now() - started)} ms (source=${body.source}, cached=${body.cached})`);
    return { ok: true, ...body, latencyMs: Math.round(performance.now() - started), payloadSent: payload };
  } catch (err) {
    log(`explain: backend unavailable (${err.message}) — using offline templates`);
    return { ok: true, source: 'offline-fallback', cached: false, explanation: templateExplain(localPayload),
             error: err.message, latencyMs: Math.round(performance.now() - started), payloadSent: payload };
  }
}

// ---------- validation mode (developer option, OFF by default) ----------
// Sends the tab report to the LOCAL backend (127.0.0.1) so that real-website tests can be evaluated.
// Never enabled for normal users; the backend accepts these reports only when started with VALIDATION=1.
const validationTimers = new Map();
// Throttled (not debounced): busy pages that never go quiet are still reported at least every 3 s,
// and a final report is sent just before the tab navigates to another page.
async function sendValidationReport(tabId, final = false) {
  const r = await buildReport(tabId);
  const state = await getTab(tabId);
  if (!r.ok || !state) return;
  const body = { tabId, pageHost: r.pageHost, context: r.context, score: r.score, unshieldedScore: r.unshieldedScore,
    trackers: r.trackers, unknown: state.unknown, thirdPartyHosts: state.thirdPartyHosts, totalRequests: r.totalRequests,
    datasetVersion: r.datasetVersion, startedAt: state.startedAt, reportedAt: Date.now(), final };
  return fetch(CONFIG.validationUrl, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    .catch(e => log(`validation report failed: ${e.message}`));
}
async function maybeReportForValidation(tabId) {
  if (validationTimers.has(tabId)) return;
  const settings = await getSettings();
  if (!settings.validationMode) return;
  validationTimers.set(tabId, setTimeout(() => { validationTimers.delete(tabId); sendValidationReport(tabId); }, 3000));
}

// ---------- Tracker Shield (declarativeNetRequest dynamic rules) ----------
async function getShield() { return (await chrome.storage.local.get('shield')).shield || {}; }
const RULE_BASE = { advertising: 1000, fingerprinting: 2000, session_replay: 3000, social: 4000, analytics: 5000 };

async function setShield(category, enabled) {
  await dbReady;
  if (!(category in RULE_BASE)) return { ok: false, reason: 'category not blockable' };
  const shield = await getShield();
  shield[category] = enabled;
  await chrome.storage.local.set({ shield });
  const domains = [...db.index.values()].filter(t => t.category === category).map(t => t.domain);
  const ruleId = RULE_BASE[category];
  await chrome.declarativeNetRequest.updateDynamicRules({
    removeRuleIds: [ruleId],
    addRules: enabled ? [{ id: ruleId, priority: 1, action: { type: 'block' },
      condition: { requestDomains: domains, domainType: 'thirdParty' } }] : []
  });
  log(`shield: ${category} ${enabled ? 'ENABLED' : 'disabled'} (${domains.length} domains)`);
  return { ok: true, shield };
}

// ---------- messaging ----------
chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    switch (msg.type) {
      case 'getReport': return buildReport(msg.tabId);
      case 'setContext': {
        const s = await getTab(msg.tabId);
        if (s && CONTEXTS[msg.context]) { s.context = msg.context; s.contextSource = 'user'; save(msg.tabId); }
        return buildReport(msg.tabId);
      }
      case 'explain': return explain(msg.tabId);
      case 'explainLocal': {   // instant on-device explanation, shown while the AI answer is on its way
        const r = await buildReport(msg.tabId);
        if (!r.ok) return r;
        return { ok: true, source: 'on-device (instant)', cached: false, latencyMs: 0,
          explanation: templateExplain({ ...buildExplainPayload(r, { shareSiteType: true }), siteContext: r.context }) };
      }
      case 'getSettings': return getSettings();
      case 'setConsent': return updateSettings({ aiConsent: msg.granted ? { granted: true, version: CONSENT_VERSION, at: new Date().toISOString() } : null });
      case 'updateSettings': {
        const allowed = {};
        for (const k of ['shareSiteType', 'validationMode']) if (typeof msg.patch?.[k] === 'boolean') allowed[k] = msg.patch[k];
        return updateSettings(allowed);
      }
      case 'setShield': return setShield(msg.category, msg.enabled);
      default: return { ok: false, reason: 'unknown message' };
    }
  })().then(sendResponse, (e) => sendResponse({ ok: false, reason: String(e) }));
  return true; // async response
});

log('service worker started');
