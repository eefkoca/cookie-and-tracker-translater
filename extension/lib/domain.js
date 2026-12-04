// Domain utilities: hostname extraction and registrable-domain (eTLD+1) calculation.
// Since v0.3 the full Mozilla Public Suffix List (data/psl.json, MPL-2.0) is used, including
// wildcard (*.ck) and exception (!www.ck) rules. Until the list is loaded (or if loading fails)
// a small built-in suffix set is used as a fallback, so the extension never stops working.
const FALLBACK_SUFFIXES = new Set([
  'com.tr', 'org.tr', 'net.tr', 'gov.tr', 'edu.tr', 'gen.tr', 'bel.tr', 'k12.tr',
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'co.jp', 'com.br', 'co.in'
]);

let rules = null;        // Set of normal rules
let wildcards = null;    // Set of parent domains for "*.parent" rules
let exceptions = null;   // Set of exception rules (without "!")

export function setPublicSuffixRules(list) {
  rules = new Set(); wildcards = new Set(); exceptions = new Set();
  for (const r of list) {
    if (r.startsWith('!')) exceptions.add(r.slice(1));
    else if (r.startsWith('*.')) wildcards.add(r.slice(2));
    else rules.add(r);
  }
}
export function pslLoaded() { return rules !== null; }

export function hostnameOf(url) {
  try { return new URL(url).hostname.toLowerCase().replace(/\.$/, ''); }
  catch { return null; }
}

export function isIp(host) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(':');
}

// Length (in labels) of the public suffix of `labels`, following the PSL algorithm.
function publicSuffixLength(labels) {
  let best = 1; // default rule "*": the last label is a public suffix
  for (let i = 0; i < labels.length; i++) {
    const candidate = labels.slice(i).join('.');
    const n = labels.length - i;
    if (exceptions.has(candidate)) return n - 1; // exception rules win
    if (rules.has(candidate) && n > best) best = n;
    const parent = labels.slice(i + 1).join('.');
    if (i + 1 < labels.length && wildcards.has(parent) && n > best) best = n;
  }
  return best;
}

export function registrableDomain(host) {
  if (!host) return null;
  host = host.toLowerCase().replace(/\.$/, '');
  if (isIp(host) || host === 'localhost') return host;
  const labels = host.split('.');
  if (labels.length < 2) return host;
  if (rules) {
    const n = publicSuffixLength(labels);
    if (n >= labels.length) return host; // the host itself is a public suffix
    return labels.slice(-(n + 1)).join('.');
  }
  // fallback heuristic
  if (labels.length <= 2) return host;
  const lastTwo = labels.slice(-2).join('.');
  if (FALLBACK_SUFFIXES.has(lastTwo)) return labels.slice(-3).join('.');
  return lastTwo;
}

export function isThirdParty(requestHost, pageHost) {
  if (!requestHost || !pageHost) return false;
  return registrableDomain(requestHost) !== registrableDomain(pageHost);
}
