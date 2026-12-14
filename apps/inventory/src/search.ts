// The inventory's search, ported from the original UI (JsSearch.html): instant, in the browser, and forgiving.
//   - ignores case and punctuation ("hex-shaft" finds "hex shaft"); keeps fractions together ("1/2")
//   - partial words ("spac" finds "Spacer"), simple plurals ("bearings" finds "Bearing"), small typos in longer words
//   - every word typed has to match something; a name or alias match ranks highest

export const normalize = (s: unknown): string =>
  String(s ?? "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/(\d)\s*\/\s*(\d)/g, "$1/$2")
    .replace(/[^a-z0-9/.#]+/g, " ")
    .trim();

/** Rough singular form so plurals match: bearings to bearing, pulleys to pulley, boxes to box. */
function stem(w: string): string {
  if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
  if (w.length > 4 && /(s|x|z|ch|sh)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
  return w;
}

/** True when a and b are within `max` edits of each other. */
function within(a: string, b: string, max: number): boolean {
  if (Math.abs(a.length - b.length) > max) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
      if (cur[j] < best) best = cur[j];
    }
    if (best > max) return false;
    prev = cur;
  }
  return prev[b.length] <= max;
}

interface Field { text: string; words: string[]; stems: string[]; weight: number }

function scoreTerm(term: string, fields: Field[]): number {
  const termStem = stem(term);
  // Short words must match exactly ("gear" must not find "bear").
  const maxEdits = term.length >= 9 ? 2 : term.length >= 5 ? 1 : 0;
  let best = 0;
  for (const f of fields) {
    if (!f.text) continue;
    let s = 0;
    for (let w = 0; w < f.words.length; w++) {
      if (f.words[w] === term || f.stems[w] === termStem) { s = Math.max(s, 10); break; }
      if (f.words[w].startsWith(term) || f.stems[w].startsWith(termStem)) s = Math.max(s, 7);
    }
    if (!s && f.text.includes(term)) s = 4; // inside a word
    if (!s && maxEdits) {
      for (let w = 0; w < f.words.length; w++) {
        if (within(termStem, f.stems[w], maxEdits) || (f.words[w].length > term.length && within(term, f.words[w].slice(0, term.length), maxEdits))) { s = 2; break; }
      }
    }
    if (s) best = Math.max(best, s * f.weight);
  }
  return best;
}

/** [text, weight] pairs a record is searched by. */
export type SearchFields = [text: unknown, weight: number][];

/** Builds an index over `records`. `query("")` returns everything with score 0; otherwise the matches, best first. */
export function buildIndex<T>(records: T[], fieldsOf: (rec: T) => SearchFields) {
  const docs = records.map((rec) => ({
    rec,
    fields: fieldsOf(rec).map(([text, weight]): Field => {
      const n = normalize(text);
      const words = n ? n.split(" ") : [];
      return { text: n, words, stems: words.map(stem), weight };
    }),
  }));
  return {
    query(q: string): { rec: T; score: number }[] {
      const terms = normalize(q).split(" ").filter(Boolean);
      if (!terms.length) return docs.map((d) => ({ rec: d.rec, score: 0 }));
      const out: { rec: T; score: number }[] = [];
      for (const d of docs) {
        let total = 0;
        let ok = true;
        for (const term of terms) {
          const s = scoreTerm(term, d.fields);
          if (!s) { ok = false; break; } // every word has to match
          total += s;
        }
        if (ok) out.push({ rec: d.rec, score: total });
      }
      return out.sort((a, b) => b.score - a.score);
    },
  };
}
