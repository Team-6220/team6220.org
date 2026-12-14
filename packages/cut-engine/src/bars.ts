// The Cut optimizer's 1D bar cutting, ported as it is from the design (Production > Cut optimizer > 1D Bars): longest part first,
// 400 tries with a little shuffling, keeping the plan that leaves nothing out, uses the least stock, and leaves the longest offcuts.

export interface BarStock { l: number; q: number }
export interface BarPart { n: string; l: number; q: number }
interface BarItem { i: number; n: string; l: number }
export interface Seg { x: number; w: number; type: "p" | "k" | "reusable" | "scrap"; c?: string; t?: string; l?: number }
export interface BarCut { n: string; l: number; cut: boolean; at: number }
export interface BarResult {
  bars: { len: number; items: BarCut[]; segs: Seg[]; left: number; kind: "none" | "reusable" | "scrap" }[];
  placed: number;
  nparts: number;
  cuts: number;
  reus: number;
  waste: number;
  maxLen: number;
  unplaced: BarItem[];
}

function pack1(arr: BarItem[], stocks: BarStock[], k: number, mode: number, rnd: () => number) {
  const av = stocks.map((s) => ({ ...s, q: s.q > 0 ? s.q : 1e9 })), bars: { len: number; used: number; items: BarItem[] }[] = [], left: BarItem[] = [];
  for (const it of arr) {
    let b: (typeof bars)[number] | null = null, bs = 1e18;
    for (const x of bars) {
      const rem = x.len + k - x.used, need = it.l + k;
      if (need <= rem + 1e-9 && rem - need < bs) { bs = rem - need; b = x; }
    }
    if (!b) {
      const c = av.filter((s) => s.q > 0 && it.l <= s.l + 1e-9).sort((a, b) => a.l - b.l);
      if (!c.length) { left.push(it); continue; }
      const s = mode === 1 ? c[c.length - 1] : mode === 2 && c.length > 1 && rnd() < 0.3 ? c[1] : c[0];
      s.q--;
      b = { len: s.l, used: 0, items: [] };
      bars.push(b);
    }
    b.items.push(it);
    b.used += it.l + k;
  }
  return { bars, left, total: bars.reduce((a, b) => a + b.len, 0), sq: bars.reduce((a, b) => a + Math.max(0, b.len - b.used) ** 2, 0) };
}

/** Cuts the parts from the stock bars. `reusableMin`: a leftover this long or longer counts as reusable, shorter is scrap. Null when there is nothing to cut. */
export function optimizeBars(parts: BarPart[], stock: BarStock[], k: number, reusableMin: number): BarResult | null {
  const items: BarItem[] = [];
  parts.forEach((p, i) => { if (p.l > 0) for (let n = 0; n < p.q; n++) items.push({ i, n: p.n, l: p.l }); });
  const stocks = stock.filter((s) => s.l > 0);
  if (!items.length || !stocks.length) return null;
  let best: (ReturnType<typeof pack1> & { key: number[] }) | null = null, seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let it = 0; it < 400; it++) {
    let arr = items.slice().sort((a, b) => b.l - a.l);
    if (it > 0) arr = arr.map((x) => ({ x, s: x.l * (1 + (rnd() - 0.5) * (it < 200 ? 0.3 : 0.8)) })).sort((a, b) => b.s - a.s).map((o) => o.x);
    const r = pack1(arr, stocks, k, it % 3, rnd), key = [r.left.length, r.total, -r.sq];
    const ok = !best || key[0] < best.key[0] || (key[0] === best.key[0] && (key[1] < best.key[1] - 1e-9 || (Math.abs(key[1] - best.key[1]) < 1e-9 && key[2] < best.key[2] - 1e-9)));
    if (ok) best = { ...r, key };
  }
  if (!best) return null;
  let scrap = 0, reus = 0, total = 0, cuts = 0, placed = 0;
  const bars = best.bars.map((b) => {
    let x = 0;
    const its: BarCut[] = [], segs: Seg[] = [];
    b.items.forEach((it) => {
      const e = x + it.l, cut = e < b.len - 1e-9;
      its.push({ n: it.n, l: it.l, cut, at: e });
      segs.push({ x, w: it.l, type: "p", c: "#ffa300", t: it.n, l: it.l });
      if (cut) {
        const kw = Math.min(k, b.len - e);
        if (kw > 0) segs.push({ x: e, w: kw, type: "k" });
        cuts++;
        x = e + k;
      } else x = e;
      placed++;
    });
    const left = Math.max(0, b.len - x), kind = left <= 1e-6 ? "none" : left >= reusableMin ? "reusable" : "scrap";
    if (left > 1e-6) segs.push({ x, w: left, type: kind as "reusable" | "scrap" });
    total += b.len;
    if (kind === "scrap") scrap += left;
    if (kind === "reusable") reus += left;
    return { len: b.len, items: its, segs, left, kind } as BarResult["bars"][number];
  });
  return { bars, placed, nparts: items.length, cuts, reus, waste: total ? +((scrap / total) * 100).toFixed(2) : 0, maxLen: Math.max(...bars.map((b) => b.len), 1), unplaced: best.left };
}
