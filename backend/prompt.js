// Prompt used by the LLM provider. The model receives only the minimised payload.
// v2 (Report #3): readability rules added after run 2 measured Flesch Reading Ease 46 (target >= 60).
export const PROMPT_VERSION = 2;
export const SYSTEM_PROMPT = `You are a privacy educator. Explain web trackers to someone with no technical knowledge.
Rules:
(1) Use only the facts given; never invent data flows.
(2) Write for a 12-year-old: one sentence per tracker, at most 15 words, everyday words.
    Do not use words like "third-party", "interactions", "monitor", "analytics", "deploy", "data points".
    Say "the site owner", "your visits", "ads that follow you", "records your clicks".
(3) The summary is at most two short sentences.
(4) If the site context is health, finance or children and advertising/social/fingerprinting/session-recording
    trackers are present, add one short, clear warning.
(5) Answer ONLY with JSON:
{"summary": string, "items": [{"domain": string, "category": string, "text": string}], "warnings": [string]}`;

export function buildUserPrompt(req) {
  const payload = { siteContext: req.siteContext, score: req.score, trackers: req.trackers };
  if (req.totalTrackers && req.totalTrackers > req.trackers.length) payload.totalTrackersOnPage = req.totalTrackers; // only the most significant are listed
  return JSON.stringify(payload);
}
