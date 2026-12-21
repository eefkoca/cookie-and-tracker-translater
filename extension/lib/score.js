// Privacy Score v1.1 — documented, deterministic, reproducible (Report #4 §06, Objective O3).
//
// v1.0 (Reports #2–#3) added a fixed penalty for EVERY tracker, so pages with 20–100 trackers all reached 0/100
// (23 of 30 real sites graded F, Report #3). v1.1 keeps the same weights but uses diminishing penalties, so the score
// still separates "bad" from "very bad" pages:
//
//   S = max(0, round(100 − Σ_c P_c − min(k·C, 15) − a·|A| − min(U, 10)))
//
//   P_c = w_c · (1 + r + r² + … + r^(n_c − 1)) = w_c · (1 − r^n_c) / (1 − r),   r = 0.5
//         → the first tracker of category c costs w_c, each further one half of the previous one (at most 2·w_c)
//   w_c        : category weight (fingerprinting 25, session_replay 15, advertising 12, social 8, analytics 5,
//                essential 0) — from trackers.json; maximum category penalty = 2·w_c
//   C, k = 3   : number of trackers that set a third-party cookie, capped at 15 points
//   A, a = 10  : contextual anomaly — on sensitive sites (health/finance/children) each data-sharing CATEGORY present
//                (advertising, social, fingerprinting, session_replay) costs 10 (at most 40)
//   U          : unknown third-party domains (not in the dataset), 1 point each, capped at 10
//
//   Grade: A ≥ 90, B ≥ 75, C ≥ 60, D ≥ 40, F < 40   (unchanged)
//   For one tracker per category the result is identical to v1.0 (worked examples in Report #2 still hold).
export const SCORE_VERSION = '1.1';
export const DECAY = 0.5;
export const COOKIE_PENALTY = 3;
export const COOKIE_CAP = 15;
export const ANOMALY_PENALTY = 10;
export const UNKNOWN_PENALTY = 1;
export const UNKNOWN_CAP = 10;
const SENSITIVE_DATA_CATEGORIES = new Set(['advertising', 'social', 'fingerprinting', 'session_replay']);

export function grade(score) {
  if (score >= 90) return 'A';
  if (score >= 75) return 'B';
  if (score >= 60) return 'C';
  if (score >= 40) return 'D';
  return 'F';
}

/** Penalty of n trackers of one category with weight w: w · (1 − r^n) / (1 − r). */
export function categoryPenalty(w, n) {
  return n > 0 ? w * (1 - DECAY ** n) / (1 - DECAY) : 0;
}

/**
 * @param {Array<{domain:string, category:string, setsCookies:boolean}>} trackers unique per domain
 * @param {Object} categories weights from dataset
 * @param {{sensitive:boolean}} context
 * @param {number} unknownThirdParties
 */
export function computeScore(trackers, categories, context, unknownThirdParties = 0) {
  const breakdown = { category: 0, cookies: 0, anomaly: 0, unknown: 0 };
  const anomalies = [];                 // tracker domains that cause the contextual warning
  const anomalyCategories = new Set();
  const counts = categoryCounts(trackers);
  for (const [c, n] of Object.entries(counts)) breakdown.category += categoryPenalty(categories[c]?.weight ?? 0, n);
  const cookieSetters = trackers.filter(t => t.setsCookies).length;
  breakdown.cookies = Math.min(COOKIE_PENALTY * cookieSetters, COOKIE_CAP);
  if (context?.sensitive) {
    for (const t of trackers) if (SENSITIVE_DATA_CATEGORIES.has(t.category)) { anomalies.push(t.domain); anomalyCategories.add(t.category); }
    breakdown.anomaly = ANOMALY_PENALTY * anomalyCategories.size;
  }
  breakdown.unknown = UNKNOWN_PENALTY * Math.min(unknownThirdParties, UNKNOWN_CAP);
  for (const k of Object.keys(breakdown)) breakdown[k] = Math.round(breakdown[k] * 10) / 10;
  const total = breakdown.category + breakdown.cookies + breakdown.anomaly + breakdown.unknown;
  const score = Math.max(0, Math.round(100 - total));
  return { version: SCORE_VERSION, score, grade: grade(score), breakdown, anomalies, anomalyCategories: [...anomalyCategories] };
}

export function categoryCounts(trackers) {
  const counts = {};
  for (const t of trackers) counts[t.category] = (counts[t.category] || 0) + 1;
  return counts;
}
