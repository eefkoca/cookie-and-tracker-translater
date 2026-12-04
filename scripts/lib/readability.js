// Flesch Reading Ease (Flesch, 1948): 206.835 − 1.015·(words/sentences) − 84.6·(syllables/words).
// Syllables are estimated with a standard vowel-group heuristic (adequate for averages over many texts).
export function syllables(word) {
  word = word.toLowerCase().replace(/[^a-z]/g, '');
  if (!word) return 0;
  if (word.length <= 3) return 1;
  word = word.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const m = word.match(/[aeiouy]{1,2}/g);
  return Math.max(1, m ? m.length : 1);
}
export function fleschReadingEase(text) {
  const sentences = Math.max(1, (text.match(/[.!?]+(\s|$)/g) || []).length);
  const words = text.split(/\s+/).filter(w => /[a-z]/i.test(w));
  if (!words.length) return null;
  const syl = words.reduce((a, w) => a + syllables(w), 0);
  return 206.835 - 1.015 * (words.length / sentences) - 84.6 * (syl / words.length);
}
