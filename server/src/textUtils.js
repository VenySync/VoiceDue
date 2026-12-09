// Helpers that work for English AND Tamil script (Unicode-aware).

export function normalize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function words(text) {
  const n = normalize(text);
  return n ? n.split(' ') : [];
}

/** Jaccard similarity of word sets, 0..1 */
export function similarity(a, b) {
  const A = new Set(words(a));
  const B = new Set(words(b));
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / (A.size + B.size - inter);
}

/** How much of `small` is contained inside `big` (0..1) - catches partial echoes */
export function containment(small, big) {
  const S = words(small);
  const B = new Set(words(big));
  if (!S.length || !B.size) return 0;
  return S.filter((w) => B.has(w)).length / S.length;
}

/** Clean an AI reply so it is safe & pleasant for text-to-speech. */
export function cleanReply(text, names = []) {
  let t = String(text || '');
  t = t.replace(/<think>[\s\S]*?<\/think>/gi, ''); // reasoning models
  t = t.replace(/\([^)]*instruction[^)]*\)/gi, '');
  t = t.replace(/[*_#`>~|]/g, ' ');
  t = t.replace(/\[[^\]]*\]/g, ' '); // [laughs], [Audience...]
  t = t.replace(/\p{Extended_Pictographic}/gu, '');
  // Remove a leading speaker label like "Nila:" or "Speaker A:"
  for (const n of [...names, 'Speaker A', 'Speaker B', 'AI']) {
    const re = new RegExp(`^\\s*${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[:\\-–]\\s*`, 'i');
    t = t.replace(re, '');
  }
  t = t.replace(/\s+/g, ' ').trim();
  t = t.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  if (t.length > 420) {
    const cut = t.slice(0, 420);
    const end = Math.max(cut.lastIndexOf('.'), cut.lastIndexOf('?'), cut.lastIndexOf('!'));
    t = end > 120 ? cut.slice(0, end + 1) : cut + '…';
  }
  return t;
}

// Small English stop-word list so "the / is / can" don't make human speech look like AI echo.
const STOP = new Set('the a an and or but is are was were be to of in on at for with it this that you i we they he she me my your our can do does did what how why when who will would could should so not no yes ok okay just like about from as by have has had there here then than very really'.split(' '));

/** Meaningful words only (keeps all Tamil words, drops short/common English words) */
export function contentWords(text) {
  return words(text).filter((w) => !STOP.has(w) && (w.length >= 3 || /[^a-z0-9]/.test(w)));
}

/** Share of the meaningful words of `small` that also appear in `big` (0..1) */
export function contentContainment(small, big) {
  const S = contentWords(small);
  const B = new Set(contentWords(big));
  if (!S.length || !B.size) return 0;
  return S.filter((w) => B.has(w)).length / S.length;
}
