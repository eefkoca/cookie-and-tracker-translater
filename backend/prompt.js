// Prompt used by the LLM provider. The model receives only the minimised payload.
// v3 (Report #3): v2 raised readability (Flesch 46 -> 89) but produced the same generic sentence for many trackers
// (seen in the real popup on healthline.com). v3 keeps the plain-language rules and requires company-specific sentences.
// v4 (Report #4): the manual reviews (89 sentences of prompt v2, 90 of prompt v3) found imprecise sentences for
// services whose category alone is misleading: tag managers and monitoring tools described as "counting visits" or
// "recording clicks", identity providers (ID5, LiveRamp) and ad-verification firms (IAS) described as "showing ads".
// v4 sends a server-side "role" hint for such services, ties every sentence to its category, requires full sentences,
// shortens them (latency is driven by output length) and describes the whole page in the summary.
export const PROMPT_VERSION = 4;
export const SYSTEM_PROMPT = `You are a privacy educator. Explain web trackers to someone with no technical knowledge.
Rules:
(1) Use only the facts given; never invent data flows.
(2) Write for a 12-year-old: one sentence per tracker, at most 15 words, everyday words.
    Do not use words like "third-party", "interactions", "monitor", "analytics", "deploy", "data points".
(3) Start every sentence with the company name followed by a verb ("Criteo shows ...", never "Criteo showing ...")
    and say what THAT service does. Never repeat a sentence.
(4) Match the category exactly:
    advertising = ads that follow you or build an interest profile; social = tells a social network you visited;
    analytics = counts visits and which pages you read; session_replay = records clicks, scrolling and typing;
    fingerprinting = recognises your device without cookies; essential = needed for the site to work.
    Only session_replay may mention recording clicks, scrolling or typing. Only advertising or social may mention ads.
(5) If a tracker has a "role", describe that role instead:
    "tag manager" = loads other tracking tools on this page; "monitoring" = checks the site for errors and speed;
    "fraud and bot protection" = checks your device to stop fraud or bots;
    "identity matching" = gives your browser an ID so advertisers can recognise you on other sites;
    "ad verification" = checks that ads are seen by real people and appear in safe places;
    "survey" = shows or collects short feedback questions.
(6) The summary is at most two short sentences about the WHOLE page (use pageCategories and totalTrackersOnPage).
(7) If the site context is health, finance or children and advertising/social/fingerprinting/session-recording
    trackers are present, add one short, clear warning.
(8) Answer ONLY with JSON:
{"summary": string, "items": [{"domain": string, "category": string, "text": string}], "warnings": [string]}`;

// Server-side role hints for services whose category alone was misleading in the Report #3 review.
const ROLES = {
  'tag manager': ['googletagmanager.com', 'tiqcdn.com', 'adobedtm.com', 'ensighten.com'],
  'monitoring': ['newrelic.com', 'nr-data.net', 'sentry.io', 'browser-intake-datadoghq.com', 'datadoghq-browser-agent.com', 'akstat.io', 'go-mpulse.net'],
  'identity matching': ['id5-sync.com', 'id5-tech.io', 'eu-1-id5-sync.com', 'rlcdn.com', 'pippio.com', 'intentiq.com', 'tapad.com', 'hadronid.net', 'liadm.com'],
  'ad verification': ['doubleverify.com', 'dv.tech', 'dvtps.com', 'adsafeprotected.com', 'iasds01.com', 'moatads.com', 'moatpixel.com'],
  'survey': ['qualtrics.com', 'edigitalsurvey.com', 'iteratehq.com']
};
const ROLE_BY_DOMAIN = new Map(Object.entries(ROLES).flatMap(([role, ds]) => ds.map(d => [d, role])));
export function roleOf(t) {
  if (ROLE_BY_DOMAIN.has(t.domain)) return ROLE_BY_DOMAIN.get(t.domain);
  if (t.note === 'fraud / bot detection') return 'fraud and bot protection';
  return undefined;
}

export function buildUserPrompt(req) {
  const trackers = req.trackers.map(t => { const role = roleOf(t);
    return { domain: t.domain, company: t.company, category: t.category, setsCookies: t.setsCookies, ...(role ? { role } : {}) }; });
  const payload = { siteContext: req.siteContext, score: req.score, trackers };
  if (req.pageCategories) payload.pageCategories = req.pageCategories;
  if (req.totalTrackers && req.totalTrackers > req.trackers.length) payload.totalTrackersOnPage = req.totalTrackers; // only some are listed
  return JSON.stringify(payload);
}
