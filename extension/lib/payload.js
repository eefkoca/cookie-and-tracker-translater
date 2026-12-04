// Builds the data-minimised explanation request (Report #2 D8, Report #3 consent design).
// The site type is included only when the user enabled "Share site type"; otherwise "general" is sent.
// Page URL, hostname, path, query string and cookie values are never part of the payload.
export function buildExplainPayload(report, { shareSiteType = false } = {}) {
  return {
    schemaVersion: 1,
    siteContext: shareSiteType ? report.context : 'general',
    score: { score: report.score.score, grade: report.score.grade },
    trackers: report.trackers.map(t => ({ domain: t.domain, company: t.company, category: t.category, setsCookies: !!t.setsCookies,
      ...(t.note ? { note: t.note } : {}) })),
    locale: 'en'
  };
}
