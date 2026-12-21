// Real-website study analysis (Report #3, task N5).
// Inputs (evidence/realworld/):
//   sites.json        the 30 sites fixed before data collection (with the true site type)
//   reports.jsonl     extension reports collected in validation mode (one or more lines per visit)
//   groundtruth.json  {"S01": {"A": [hosts], "B": [hosts]}, ...} hosts from the page's Resource Timing API
//   labels.csv        manual label for every third-party registrable domain observed:
//                     domain,label,category,company,basis   (label = tracker | non-tracker | uncertain)
// Output: realworld-results.json and realworld-summary.md
// Usage: npm run analyze:realworld [dir] [--replay] [--out=name]
//   --replay  re-detect trackers from the hosts each visit contacted with the CURRENT dataset and score formula
//             (used to compare dataset/score versions on the same recorded visits; cookie flags are kept from the
//             original report, newly matched trackers are assumed not to set cookies)
//   --score=1.0  use the frozen Privacy Score v1.0 instead of the current formula (with --replay)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { setPublicSuffixRules, registrableDomain } from '../extension/lib/domain.js';
import { computeScore as computeScoreCurrent } from '../extension/lib/score.js';
import { computeScore as computeScoreV10 } from './lib/score-v1.0.js';
import { CONTEXTS } from '../extension/lib/context.js';
import { TrackerDb } from '../extension/lib/trackerDb.js';

const ARGS = process.argv.slice(2);
const DIR = ARGS.find(a => !a.startsWith('--')) || 'evidence/realworld';
const REPLAY = ARGS.includes('--replay');
const OUT = (ARGS.find(a => a.startsWith('--out=')) || '--out=realworld').slice(6);
// --score=1.0 replays with the frozen v1.0 formula (default: current formula)
const computeScore = ARGS.includes('--score=1.0') ? computeScoreV10 : computeScoreCurrent;
const read = (f) => readFileSync(path.join(DIR, f), 'utf8');
setPublicSuffixRules(JSON.parse(readFileSync(new URL('../extension/data/psl.json', import.meta.url))).rules);
const dataset = JSON.parse(readFileSync(new URL('../extension/data/trackers.json', import.meta.url)));
const categories = dataset.categories;

// ---------- load inputs ----------
const sites = JSON.parse(read('sites.json')).sites;
const groundtruth = existsSync(path.join(DIR, 'groundtruth.json')) ? JSON.parse(read('groundtruth.json')) : {};
const labels = new Map();
for (const line of read('labels.csv').split(/\r?\n/).slice(1).filter(Boolean)) {
  const [domain, label, category, company, ...basis] = line.split(',');
  labels.set(domain.trim(), { label: label.trim(), category: (category || '').trim(), company: (company || '').trim(), basis: basis.join(',').trim() });
}
// last line per visit (pageHost|startedAt) = final state of that visit
const visitsByKey = new Map();
for (const r of read('reports.jsonl').split('\n').filter(Boolean).map(l => JSON.parse(l))) {
  const k = `${r.pageHost}|${r.startedAt}`;
  const prev = visitsByKey.get(k);
  // the final report (sent when the tab left the page) wins; otherwise the latest one
  if (!prev || (!prev.final && (r.final || r.reportedAt >= prev.reportedAt))) visitsByKey.set(k, r);
}
// --replay: rebuild trackers/unknown/score of each visit from its recorded third-party hosts
if (REPLAY) {
  const db = new TrackerDb(dataset);
  for (const v of visitsByKey.values()) {
    const cookieHosts = new Set((v.trackers || []).filter(t => t.setsCookies).flatMap(t => t.hosts));
    const trackers = {}, unknown = {};
    for (const h of Object.keys(v.thirdPartyHosts || {})) {
      const hit = db.match(h);
      if (hit) { const t = trackers[hit.domain] ||= { domain: hit.domain, company: hit.company, category: hit.category, hosts: [], setsCookies: false };
        t.hosts.push(h); if (cookieHosts.has(h)) t.setsCookies = true; }
      else unknown[registrableDomain(h)] = 1;
    }
    v.trackers = Object.values(trackers); v.unknown = unknown;
    v.score = computeScore(v.trackers, categories, CONTEXTS[v.context] || CONTEXTS.general, Object.keys(unknown).length);
  }
}
const META = groundtruth._meta || {};
const visits = [...visitsByKey.values()].filter(v => v.totalRequests > 0 && v.startedAt >= (META.studyStart || 0)).sort((a, b) => a.startedAt - b.startedAt);

// ---------- per visit evaluation ----------
// Evaluation unit: organisation-level domain. Both the extension's hosts and the page's Resource-Timing hosts are
// reduced with the SAME rule (eTLD+1 using ICANN-style second-level suffixes such as com.tr / co.uk), so that hosting
// platforms listed in the private PSL section (e.g. *.cloudfront.net, *.s3.amazonaws.com) are compared consistently.
const SLD = new Set(['com','gov','org','net','edu','co','gen','bel','k12','ac','biz','info','web','av','tv','dr','tel','name']);
const reg = (h) => { const p = String(h).toLowerCase().split('.'); if (/^\d+$/.test(p[p.length - 1])) return h;
  return (p.length > 2 && p[p.length - 1].length === 2 && SLD.has(p[p.length - 2])) ? p.slice(-3).join('.') : p.slice(-2).join('.'); };
function evaluateVisit(site, v, gtHosts) {
  const first = reg(new URL(site.url).hostname);
  const extHosts = Object.keys(v.thirdPartyHosts || {});
  const gt = (gtHosts || []).filter(h => reg(h) !== first);
  const observed = new Set([...extHosts, ...gt].map(reg).filter(d => d && d !== first));
  const truth = new Set([...observed].filter(d => labels.get(d)?.label === 'tracker'));
  const uncertain = new Set([...observed].filter(d => labels.get(d)?.label === 'uncertain'));
  const unlabeled = [...observed].filter(d => !labels.has(d));
  const predicted = new Map();   // registrable domain -> extension category
  // "essential" entries (consent managers, payment, security challenges) are shown to the user but are not counted as trackers
  for (const t of v.trackers) if (t.category !== 'essential') for (const h of t.hosts) predicted.set(reg(h), t.category);
  const tp = [...predicted.keys()].filter(d => truth.has(d));
  const fp = [...predicted.keys()].filter(d => !truth.has(d) && !uncertain.has(d));
  const fn = [...truth].filter(d => !predicted.has(d));
  const catAgree = tp.filter(d => labels.get(d).category === predicted.get(d)).length;
  // observer completeness: Resource-Timing third-party domains also seen by the extension
  const gtSet = new Set(gt.map(reg)), extSet = new Set(extHosts.map(reg));   // compared at registrable-domain level
  const gtSeen = [...gtSet].filter(h => extSet.has(h)).length;
  // reference score: same formula, but with the manually labelled trackers instead of the detected ones
  const ctx = CONTEXTS[v.context] || CONTEXTS.general;
  const cookieByDomain = new Map(); for (const t of v.trackers) for (const h of t.hosts) if (t.setsCookies) cookieByDomain.set(reg(h), true);
  const refTrackers = [...truth].map(d => ({ domain: d, category: labels.get(d).category, setsCookies: !!cookieByDomain.get(d) }));
  const refUnknown = [...observed].filter(d => !truth.has(d)).length;
  const ref = computeScore(refTrackers, categories, ctx, refUnknown);
  return { pageHost: v.pageHost, startedAt: v.startedAt, context: v.context, expectedContext: site.expectedContext,
    datasetVersion: v.datasetVersion, scoreVersion: v.score.version, score: v.score.score, grade: v.score.grade, refScore: ref.score, refGrade: ref.grade,
    observed: observed.size, truth: truth.size, predicted: predicted.size, tp: tp.length, fp, fn, uncertain: [...uncertain], unlabeled,
    categoryAgreement: tp.length ? catAgree / tp.length : null, gtHosts: gtSet.size, gtSeenByExtension: gtSeen, extHosts: extSet.size };
}

const rows = [];
for (const site of sites) {
  const host = reg(new URL(site.url).hostname);
  const vs = visits.filter(v => reg(v.pageHost) === host);
  if (!vs.length) { rows.push({ id: site.id, url: site.url, group: site.group, missing: true }); continue; }
  // round A = before META.roundBStart, round B = after; within a round the visit with most requests is the real page
  // (a redirect such as / -> /europe creates a short first visit that is discarded)
  const best = (arr) => arr.length ? arr.reduce((a, b) => (b.totalRequests > a.totalRequests ? b : a)) : null;
  const split = META.roundBStart || Infinity;
  const A = best(vs.filter(v => v.startedAt < split)), B = best(vs.filter(v => v.startedAt >= split));
  if (!A) { rows.push({ id: site.id, url: site.url, group: site.group, missing: true }); continue; }
  const eA = evaluateVisit(site, A, groundtruth[site.id]?.A);
  const eB = B ? evaluateVisit(site, B, groundtruth[site.id]?.B) : null;
  rows.push({ id: site.id, url: site.url, group: site.group, A: eA, B: eB });
}

// ---------- aggregate ----------
const ok = rows.filter(r => !r.missing);
const sum = (f) => ok.reduce((a, r) => a + f(r.A), 0);
const TP = sum(e => e.tp), FP = sum(e => e.fp.length), FN = sum(e => e.fn.length);
const precision = TP / (TP + FP || 1), recall = TP / (TP + FN || 1), f1 = 2 * precision * recall / (precision + recall || 1);
const fpDomains = {}, fnDomains = {};
for (const r of ok) { for (const d of r.A.fp) fpDomains[d] = (fpDomains[d] || 0) + 1; for (const d of r.A.fn) fnDomains[d] = (fnDomains[d] || 0) + 1; }
const nonTrackerDomains = sum(e => e.observed - e.truth - e.uncertain.length);
const pairs = ok.filter(r => r.B);
const absDiff = pairs.map(r => Math.abs(r.A.score - r.B.score));
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s.length ? (s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2) : null; };
const gtTotal = sum(e => e.gtHosts), gtSeen = sum(e => e.gtSeenByExtension);
const summary = {
  date: new Date().toISOString(), mode: REPLAY ? 'replay' : 'live', datasetVersion: REPLAY ? dataset.version : [...new Set(ok.map(r => r.A.datasetVersion))].join(','),
  scoreVersion: REPLAY ? ok[0]?.A.scoreVersion : [...new Set(ok.map(r => r.A.scoreVersion))].join(','), sitesPlanned: sites.length, sitesMeasured: ok.length, missing: rows.filter(r => r.missing).map(r => r.id),
  detection: { TP, FP, FN, precision, recall, f1,
    falsePositiveRate: FP / (FP + nonTrackerDomains || 1),   // share of non-tracker domains wrongly flagged
    falseNegativeRate: FN / (TP + FN || 1),                  // share of real trackers missed
    categoryAgreement: ok.reduce((a, r) => a + (r.A.categoryAgreement ?? 0) * r.A.tp, 0) / (TP || 1),
    topFalseNegatives: Object.entries(fnDomains).sort((a, b) => b[1] - a[1]).slice(0, 15),
    falsePositives: Object.entries(fpDomains).sort((a, b) => b[1] - a[1]) },
  observerCompleteness: { resourceTimingHosts: gtTotal, alsoSeenByExtension: gtSeen, ratio: gtSeen / (gtTotal || 1) },
  context: { correct: ok.filter(r => r.A.context === r.A.expectedContext).length, total: ok.length,
    confusions: ok.filter(r => r.A.context !== r.A.expectedContext).map(r => `${r.id} ${r.A.pageHost}: ${r.A.expectedContext} -> ${r.A.context}`) },
  scoreReliability: { pairs: pairs.length,
    gradeAgreementAB: pairs.filter(r => r.A.grade === r.B.grade).length / (pairs.length || 1),
    medianAbsDiffAB: median(absDiff), maxAbsDiffAB: absDiff.length ? Math.max(...absDiff) : null,
    within5PointsAB: pairs.filter(r => Math.abs(r.A.score - r.B.score) <= 5).length / (pairs.length || 1),
    maeVsReference: ok.reduce((a, r) => a + Math.abs(r.A.score - r.A.refScore), 0) / (ok.length || 1),
    gradeAgreementVsReference: ok.filter(r => r.A.grade === r.A.refGrade).length / (ok.length || 1) },
  gradeDistribution: ok.reduce((a, r) => { a[r.A.grade] = (a[r.A.grade] || 0) + 1; return a; }, {}),
  labelling: { domainsLabelled: labels.size, unlabeledObserved: [...new Set(ok.flatMap(r => r.A.unlabeled))] }
};
writeFileSync(path.join(DIR, `${OUT}-results.json`), JSON.stringify({ summary, rows }, null, 2));
const pctf = (x) => `${(x * 100).toFixed(1)} %`;
const md = [`# Real-website study results (${summary.date.slice(0, 10)}, ${summary.mode}: dataset ${summary.datasetVersion}, score ${summary.scoreVersion})`, '',
  `Sites measured: ${ok.length}/${sites.length}${summary.missing.length ? ` (missing: ${summary.missing.join(', ')})` : ''}`, '',
  `Detection (visit A, registrable-domain level): TP ${TP}, FP ${FP}, FN ${FN} — precision ${pctf(precision)}, recall ${pctf(recall)}, F1 ${pctf(f1)}`,
  `False-positive rate ${pctf(summary.detection.falsePositiveRate)}, false-negative rate ${pctf(summary.detection.falseNegativeRate)}, category agreement ${pctf(summary.detection.categoryAgreement)}`,
  `Observer completeness: ${gtSeen}/${gtTotal} Resource-Timing third-party domains also seen by the extension (${pctf(summary.observerCompleteness.ratio)})`,
  `Site-type classifier: ${summary.context.correct}/${ok.length} correct`,
  `Score reliability (A vs B, n=${pairs.length}): same grade ${pctf(summary.scoreReliability.gradeAgreementAB)}, median |Δ| ${summary.scoreReliability.medianAbsDiffAB}, within 5 points ${pctf(summary.scoreReliability.within5PointsAB)}`,
  `Score vs reference (manual labels): MAE ${summary.scoreReliability.maeVsReference.toFixed(1)}, same grade ${pctf(summary.scoreReliability.gradeAgreementVsReference)}`, '',
  '| ID | Site | Type (exp → got) | Grade A/B | Ref | 3rd-party domains | Trackers (truth) | TP | FP | FN |', '|---|---|---|---|---|---|---|---|---|---|',
  ...rows.map(r => r.missing ? `| ${r.id} | ${r.url} | – | not measured | | | | | | |` :
    `| ${r.id} | ${r.A.pageHost} | ${r.A.expectedContext} → ${r.A.context} | ${r.A.grade} ${r.A.score} / ${r.B ? `${r.B.grade} ${r.B.score}` : '–'} | ${r.A.refGrade} ${r.A.refScore} | ${r.A.observed} | ${r.A.truth} | ${r.A.tp} | ${r.A.fp.length} | ${r.A.fn.length} |`)];
writeFileSync(path.join(DIR, `${OUT}-summary.md`), md.join('\n'));
console.log(md.slice(0, 10).join('\n'));
