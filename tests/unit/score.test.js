import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computeScore, grade, categoryPenalty } from '../../extension/lib/score.js';
import { CONTEXTS, classifySite } from '../../extension/lib/context.js';

const { categories } = JSON.parse(readFileSync(new URL('../../extension/data/trackers.json', import.meta.url)));
const T = (domain, category, setsCookies = false) => ({ domain, category, setsCookies });

test('U09 no trackers gives 100 / A', () => {
  const r = computeScore([], categories, CONTEXTS.general, 0);
  assert.deepEqual([r.score, r.grade], [100, 'A']);
});
test('U10 worked example from report: analytics + advertising(cookie) on general site', () => {
  // 100 - 5 - 12 - 3 = 80 -> B
  const r = computeScore([T('google-analytics.com', 'analytics'), T('doubleclick.net', 'advertising', true)], categories, CONTEXTS.general, 0);
  assert.deepEqual([r.score, r.grade], [80, 'B']);
});
test('U11 same trackers on a health site trigger contextual anomaly penalty', () => {
  // 100 - 5 - 12 - 3 - 10 = 70 -> C ; analytics alone is not an anomaly
  const r = computeScore([T('google-analytics.com', 'analytics'), T('doubleclick.net', 'advertising', true)], categories, CONTEXTS.health, 0);
  assert.deepEqual([r.score, r.grade, r.anomalies], [70, 'C', ['doubleclick.net']]);
});
test('U12 unknown third parties capped at 10; category and cookie penalties bounded (v1.1)', () => {
  assert.equal(computeScore([], categories, CONTEXTS.general, 50).score, 90);
  // 10 fingerprinting trackers with cookies: 25·(1−0.5^10)/0.5 = 49.95 → 50, cookies min(30, 15) = 15 → 35 F
  const many = Array.from({ length: 10 }, (_, i) => T(`fp${i}.example`, 'fingerprinting', true));
  assert.deepEqual([computeScore(many, categories, CONTEXTS.general, 0).score, computeScore(many, categories, CONTEXTS.general, 0).grade], [35, 'F']);
  // floor at 0 still applies (sensitive site with every data-sharing category)
  const worst = ['fingerprinting', 'session_replay', 'advertising', 'social'].flatMap(c => Array.from({ length: 8 }, (_, i) => T(`${c}${i}.example`, c, true)));
  assert.equal(computeScore(worst, categories, CONTEXTS.health, 10).score, 0);
});
test('U13 grade boundaries', () => {
  assert.deepEqual([90, 89, 75, 74, 60, 59, 40, 39].map(grade), ['A', 'B', 'B', 'C', 'C', 'D', 'D', 'F']);
});
test('U14 score is deterministic (same input, same output)', () => {
  const input = [T('hotjar.com', 'session_replay', true), T('facebook.net', 'advertising')];
  assert.deepEqual(computeScore(input, categories, CONTEXTS.finance, 3), computeScore(input, categories, CONTEXTS.finance, 3));
});
test('U15 local site-context classifier', () => {
  assert.equal(classifySite('saglik-forum.test'), 'health');
  assert.equal(classifySite('www.mybank.com'), 'finance');
  assert.equal(classifySite('example.org'), 'general');
});

test('U21 diminishing penalty: first tracker costs w, each further one half of the previous one', () => {
  assert.deepEqual([1, 2, 3].map(n => categoryPenalty(12, n)), [12, 18, 21]);
  assert.ok(categoryPenalty(12, 100) <= 24);
});
test('U22 v1.1 separates moderately and heavily tracked pages (both were 0/100 in v1.0)', () => {
  const ads = (n) => Array.from({ length: n }, (_, i) => T(`ad${i}.example`, 'advertising'));
  const a = computeScore([...ads(5), T('ga.example', 'analytics')], categories, CONTEXTS.general, 3).score;
  const b = computeScore([...ads(40), T('ga.example', 'analytics'), T('fp.example', 'fingerprinting', true), T('hj.example', 'session_replay', true)], categories, CONTEXTS.general, 10).score;
  assert.ok(a > b && a >= 60 && b < 40, `moderate ${a} vs heavy ${b}`);
});
test('U23 contextual anomaly counted once per data-sharing category; analytics never an anomaly', () => {
  const r = computeScore([T('a1.example', 'advertising'), T('a2.example', 'advertising'), T('s.example', 'social'), T('ga.example', 'analytics')], categories, CONTEXTS.health, 0);
  assert.deepEqual([r.breakdown.anomaly, r.anomalies.length, r.anomalyCategories.sort()], [20, 3, ['advertising', 'social']]);
});
