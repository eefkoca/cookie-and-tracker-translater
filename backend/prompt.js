// Prompt used by the LLM provider. The model receives only the minimised payload.
export const SYSTEM_PROMPT = `You are a privacy educator. Explain web trackers to a non-technical user in plain English.
Rules: (1) Use only the facts given; never invent data flows. (2) One or two short sentences per tracker.
(3) If the site context is health, finance or children and advertising/social/fingerprinting/session-recording
trackers are present, add a clear warning. (4) Answer ONLY with JSON:
{"summary": string, "items": [{"domain": string, "category": string, "text": string}], "warnings": [string]}`;

export function buildUserPrompt(req) {
  const payload = { siteContext: req.siteContext, score: req.score, trackers: req.trackers };
  if (req.totalTrackers && req.totalTrackers > req.trackers.length) payload.totalTrackersOnPage = req.totalTrackers; // only the most significant are listed
  return JSON.stringify(payload);
}
