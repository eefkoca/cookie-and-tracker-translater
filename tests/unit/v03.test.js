import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { registrableDomain, setPublicSuffixRules, isThirdParty } from '../../extension/lib/domain.js';
import { TrackerDb } from '../../extension/lib/trackerDb.js';
import { buildExplainPayload } from '../../extension/lib/payload.js';
import { templateExplain } from '../../extension/lib/explain.js';
import { fleschReadingEase } from '../../scripts/lib/readability.js';

const psl = JSON.parse(readFileSync(new URL('../../extension/data/psl.json', import.meta.url)));
const data = JSON.parse(readFileSync(new URL('../../extension/data/trackers.json', import.meta.url)));

test('U16 Public Suffix List: normal, private, wildcard and exception rules', () => {
  setPublicSuffixRules(psl.rules);
  assert.ok(psl.count > 9000);
  assert.equal(registrableDomain('a.b.example.co.uk'), 'example.co.uk');
  assert.equal(registrableDomain('www.hepsiburada.com.tr'), 'hepsiburada.com.tr');
  assert.equal(registrableDomain('img.saglik.gov.tr'), 'saglik.gov.tr');
  assert.equal(registrableDomain('efe.github.io'), 'efe.github.io');          // private-section rule
  assert.equal(registrableDomain('foo.blogspot.com'), 'foo.blogspot.com');
  assert.equal(registrableDomain('a.b.c.ck'), 'b.c.ck');                       // wildcard *.ck
  assert.equal(registrableDomain('www.ck'), 'www.ck');                         // exception !www.ck
  assert.equal(registrableDomain('stats.g.doubleclick.net'), 'doubleclick.net');
  assert.equal(isThirdParty('alice.github.io', 'bob.github.io'), true);        // was wrongly first-party with the heuristic
});
test('U17 dataset v2026.12: ≥ 250 unique valid entries, notes only on fingerprinting', () => {
  const db = new TrackerDb(data);
  assert.ok(db.size >= 250, `size ${db.size}`);
  assert.equal(db.size, data.trackers.length, 'duplicate domains');
  const re = /^(?=.{1,253}$)([a-z0-9-]{1,63}\.)+[a-z]{2,63}$/;
  for (const t of data.trackers) {
    assert.match(t.domain, re); assert.ok(t.company.length > 0);
    if (t.note) assert.equal(t.category, 'fingerprinting');
  }
  assert.equal(db.match('sdk.privacy-center.org').category, 'essential');
  assert.equal(db.match('static.ads-twitter.com').category, 'advertising');
});
test('U18 payload: site type withheld unless the user opted in; no URL or host fields', () => {
  const report = { context: 'health', score: { score: 40, grade: 'D' },
    trackers: [{ domain: 'forter.com', company: 'Forter', category: 'fingerprinting', setsCookies: false, note: 'fraud / bot detection', hosts: ['cdn0.forter.com'], requests: 3 }] };
  const p0 = buildExplainPayload(report); const p1 = buildExplainPayload(report, { shareSiteType: true });
  assert.equal(p0.siteContext, 'general'); assert.equal(p1.siteContext, 'health');
  assert.deepEqual(Object.keys(p0.trackers[0]).sort(), ['category', 'company', 'domain', 'note', 'setsCookies']);
  assert.ok(!JSON.stringify(p0).includes('cdn0.forter.com'));
});
test('U19 fraud-detection fingerprinting is explained as a security measure', () => {
  const e = templateExplain({ siteContext: 'finance', trackers: [{ domain: 'forter.com', company: 'Forter', category: 'fingerprinting', note: 'fraud / bot detection' }] });
  assert.match(e.items[0].text, /fraud or bots/);
  assert.ok(!e.warnings.some(w => w.startsWith('Device fingerprinting detected')));
});
test('U20 Flesch Reading Ease sanity', () => {
  assert.ok(fleschReadingEase('The cat sat on the mat. It was happy.') > 90);
  assert.ok(fleschReadingEase('Comprehensive organisational interoperability necessitates multidimensional considerations.') < 10);
});
