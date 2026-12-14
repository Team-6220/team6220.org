// The Cut optimizer's 2D nesting, ported as it is from the design (Production > Cut optimizer > 2D Sheets).
//   - parts are nested by their real outlines when "Interlock parts" is on: two parts are tried against each other on a raster, and the pairs
//     that save material are packed as one piece;
//   - everything is then placed on sheets by guillotine cuts (each cut runs edge to edge), with the blade width counted, and every cut is
//     recorded so the screen and the PDF can number them in order.
// Sizes are in whatever unit the person chose; nothing here knows about inches.
import type { Poly } from "./dxf";

export interface OptPart {
  name: string;
  /** How many of it. */
  q: number;
  w: number;
  h: number;
  polys: Poly[];
  /** Set on a pair of parts packed together. */
  groups?: { polys: Poly[]; pi: number }[];
}
export interface OptStock { w: number; h: number; q: number }
export interface Item { w: number; h: number; pi: number; p: OptPart }
export interface Cut { o: "h" | "v"; pos: number; x0: number; y0: number; len: number; strip: number; rw: number; rh: number }
export interface Placed { it: Item; x: number; y: number; r: number; w: number; h: number }
export interface Sheet { w: number; h: number; free: { x: number; y: number; w: number; h: number }[]; placed: Placed[]; cuts: Cut[] }
export interface Packed { sheets: Sheet[]; left: Item[]; area: number }
export interface NestResult { r: Packed & { key: number }; k: number; pairs: number }
interface Raster { m: Uint8Array; W: number; H: number }

function rast2(polys: Poly[], w: number, h: number, c: number): Raster {
  const W = Math.ceil(w / c) + 1, H = Math.ceil(h / c) + 1, m = new Uint8Array(W * H);
  const cl = polys.filter((p) => p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6 * Math.max(w, h, 1) + 1e-9);
  if (!cl.length) { m.fill(1); return { m, W, H }; }
  for (const p of cl) {
    for (let j = 0; j < H; j++) {
      const y = (j + 0.5) * c, xs: number[] = [];
      for (let i = 0; i < p.length - 1; i++) {
        const a = p[i], b = p[i + 1];
        if ((a[1] <= y) !== (b[1] <= y)) xs.push(a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0]));
      }
      xs.sort((a, b) => a - b);
      for (let t = 0; t + 1 < xs.length; t += 2) for (let i = Math.max(0, Math.ceil(xs[t] / c - 0.5)); i <= Math.min(W - 1, Math.floor(xs[t + 1] / c - 0.5)); i++) m[j * W + i] = 1;
    }
  }
  for (const p of polys) {
    for (let i = 0; i < p.length - 1; i++) {
      const a = p[i], b = p[i + 1], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (c / 2)) + 1;
      for (let s = 0; s <= n; s++) {
        const x = Math.floor((a[0] + ((b[0] - a[0]) * s) / n) / c), y = Math.floor((a[1] + ((b[1] - a[1]) * s) / n) / c);
        if (x >= 0 && y >= 0 && x < W && y < H) m[y * W + x] = 1;
      }
    }
  }
  return { m, W, H };
}

/** Distance between two segments (0 when they cross). */
function sd(a: [number, number], b: [number, number], p: [number, number], q: [number, number]): number {
  const cr = (u: number[], v: number[], w: number[]) => (v[0] - u[0]) * (w[1] - u[1]) - (v[1] - u[1]) * (w[0] - u[0]);
  if (cr(a, b, p) * cr(a, b, q) < 0 && cr(p, q, a) * cr(p, q, b) < 0) return 0;
  const pd = (r: number[], s: number[], t: number[]) => {
    const dx = t[0] - s[0], dy = t[1] - s[1], l = dx * dx + dy * dy;
    let u = l ? ((r[0] - s[0]) * dx + (r[1] - s[1]) * dy) / l : 0;
    u = Math.max(0, Math.min(1, u));
    return Math.hypot(r[0] - s[0] - u * dx, r[1] - s[1] - u * dy);
  };
  return Math.min(pd(a, p, q), pd(b, p, q), pd(p, a, b), pd(q, a, b));
}

function inPoly(pt: number[], p: Poly): boolean {
  let o = false;
  for (let i = 0; i < p.length - 1; i++) {
    const a = p[i], b = p[i + 1];
    if (a[1] > pt[1] !== b[1] > pt[1] && pt[0] < a[0] + ((pt[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0])) o = !o;
  }
  return o;
}

/** Whether two sets of outlines keep at least `k` apart (the blade width) and neither sits inside the other. */
function okPair(Ap: Poly[], Bp: Poly[], k: number): boolean {
  const box = (p: Poly) => { let a = 1e18, b = 1e18, c = -1e18, d = -1e18; p.forEach(([x, y]) => { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); }); return [a, b, c, d]; };
  const cl = (P: Poly[]) => P.filter((p) => p.length > 3 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6);
  const Ab = Ap.map(box), Bb = Bp.map(box);
  for (let u = 0; u < Ap.length; u++) {
    for (let v = 0; v < Bp.length; v++) {
      const a = Ab[u], b = Bb[v];
      if (a[0] - b[2] > k || b[0] - a[2] > k || a[1] - b[3] > k || b[1] - a[3] > k) continue;
      const p = Ap[u], q = Bp[v];
      for (let i = 0; i < p.length - 1; i++) for (let j = 0; j < q.length - 1; j++) if (sd(p[i], p[i + 1], q[j], q[j + 1]) < k - 1e-6) return false;
    }
  }
  for (const a of cl(Ap)) for (const q of Bp) if (inPoly(q[0], a)) return false;
  for (const b of cl(Bp)) for (const p of Ap) if (inPoly(p[0], b)) return false;
  return true;
}

function dil(R: Raster, d: number): Raster {
  const W = R.W + 2 * d, H = R.H + 2 * d, m = new Uint8Array(W * H);
  for (let y = 0; y < R.H; y++) for (let x = 0; x < R.W; x++) if (R.m[y * R.W + x]) for (let j = 0; j <= 2 * d; j++) for (let i = 0; i <= 2 * d; i++) m[(y + j) * W + x + i] = 1;
  return { m, W, H };
}

function ov(a: Raster, D: Raster, ox: number, oy: number): boolean {
  for (let y = Math.max(0, -oy); y < D.H && y + oy < a.H; y++) for (let x = Math.max(0, -ox); x < D.W && x + ox < a.W; x++) if (D.m[y * D.W + x] && a.m[(y + oy) * a.W + x + ox]) return true;
  return false;
}

interface Best { area: number; bx: number; by: number; c: number; polys: Poly[]; w: number; h: number }

function pairBest(A: { w: number; h: number; polys: Poly[] }, B: { w: number; h: number; polys: Poly[] }, k: number, canRot: boolean, ex = 0): Best | null {
  const c = Math.max(A.w, A.h, B.w, B.h) / 64, d = Math.ceil(k / c) + 1 + ex, ra = rast2(A.polys, A.w, A.h, c);
  let best: Best | null = null, polys = B.polys, w = B.w, h = B.h;
  for (let r = 0; r < 4; r++) {
    if (r > 0) { const hh = h; polys = polys.map((p) => p.map(([x, y]) => [hh - y, x] as [number, number])); [w, h] = [h, w]; }
    if (!canRot && r % 2) continue;
    const rb = rast2(polys, w, h, c), D = dil(rb, d);
    for (let oy = -D.H + 1; oy < ra.H; oy++) {
      for (let ox = -D.W + 1; ox < ra.W; ox++) {
        const bx = ox + d, by = oy + d;
        const area = (Math.max(ra.W, bx + rb.W) - Math.min(0, bx)) * (Math.max(ra.H, by + rb.H) - Math.min(0, by));
        if (best && area >= best.area) continue;
        if (ov(ra, D, ox, oy)) continue;
        best = { area, bx, by, c, polys, w, h };
      }
    }
  }
  return best;
}

function mkComp(A: OptPart, b: Best, i: number, j: number) {
  const dx = b.bx * b.c, dy = b.by * b.c;
  const bp = b.polys.map((p) => p.map(([x, y]) => [x + dx, y + dy] as [number, number]));
  let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  [...A.polys, ...bp].forEach((p) => p.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
  const sh = (p: Poly) => p.map(([x, y]) => [x - x0, y - y0] as [number, number]);
  return { w: x1 - x0, h: y1 - y0, groups: [{ polys: A.polys.map(sh), pi: i }, { polys: bp.map(sh), pi: j }] };
}

/** Pairs of parts that fit together (one into the other's gaps) and save at least 5% of their boxes. */
function makePairs(parts: OptPart[], k: number, canRot: boolean): { comps: Item[]; rem: number[] } {
  const cand: { i: number; j: number; save: number; m: ReturnType<typeof mkComp> }[] = [];
  parts.forEach((A, i) => parts.forEach((B, j) => {
    if (j < i || (i === j && A.q < 2) || A.q < 1 || B.q < 1) return;
    let b: Best | null = null, m: ReturnType<typeof mkComp> | null = null;
    for (let ex = 0; ex < 5; ex++) {
      b = pairBest(A, B, k, canRot, ex);
      if (!b) return;
      const bp = b.polys.map((p) => p.map(([x, y]) => [x + b!.bx * b!.c, y + b!.by * b!.c] as [number, number]));
      if (okPair(A.polys, bp, k)) { m = mkComp(A, b, i, j); break; }
    }
    if (!m) return;
    const sum = A.w * A.h + B.w * B.h;
    if (sum - m.w * m.h > 0.05 * sum) cand.push({ i, j, save: sum - m.w * m.h, m });
  }));
  cand.sort((a, b) => b.save - a.save);
  const rem = parts.map((p) => p.q), comps: Item[] = [];
  for (const c of cand) {
    while (c.i === c.j ? rem[c.i] >= 2 : rem[c.i] > 0 && rem[c.j] > 0) {
      rem[c.i]--; rem[c.j]--;
      comps.push({ w: c.m.w, h: c.m.h, pi: c.i, p: { name: "paired parts", q: 1, w: c.m.w, h: c.m.h, polys: [], groups: c.m.groups } });
    }
  }
  return { comps, rem };
}

/** Guillotine packing: every cut runs edge to edge across the piece it cuts, `k` wide. Records each cut. */
function pack(items: Item[], stockList: OptStock[], k: number, order: (a: Item, b: Item) => number, flip: number, canRot: boolean): Packed {
  const sheets: Sheet[] = [], left: Item[] = [], avail = stockList.map((s) => ({ ...s }));
  const arr = items.slice().sort(order);
  for (const it of arr) {
    let done = false;
    const tryPlace = (sh: Sheet) => {
      let best: { sc: number; fi: number; r: number; W: number; H: number } | null = null;
      for (let fi = 0; fi < sh.free.length; fi++) {
        const f = sh.free[fi];
        for (const r of canRot ? [0, 1] : [0]) {
          const W = (r ? it.h : it.w) + k, H = (r ? it.w : it.h) + k;
          if (W <= f.w + 1e-9 && H <= f.h + 1e-9) {
            const sc = Math.min(f.w - W, f.h - H) * 1e6 + Math.max(f.w - W, f.h - H);
            if (!best || sc < best.sc) best = { sc, fi, r, W, H };
          }
        }
      }
      if (!best) return false;
      const f = sh.free.splice(best.fi, 1)[0], { W, H, r } = best, lw = f.w - W, lh = f.h - H;
      const horiz = flip ? lw >= lh : lw < lh;
      {
        const cu = (o: "h" | "v", pos: number, x0: number, y0: number, len: number, strip: number, rw: number, rh: number) => sh.cuts.push({ o, pos, x0, y0, len, strip, rw, rh });
        const rw = f.w - k, rh = f.h - k;
        if (horiz) {
          if (lh > 1e-9) cu("h", f.y + H, f.x, f.y, rw, H - k, rw, rh);
          if (lw > 1e-9) cu("v", f.x + W, f.x, f.y, H - k, W - k, rw, H - k);
        } else {
          if (lw > 1e-9) cu("v", f.x + W, f.x, f.y, rh, W - k, rw, rh);
          if (lh > 1e-9) cu("h", f.y + H, f.x, f.y, W - k, H - k, W - k, rh);
        }
      }
      if (horiz) {
        if (lw > 1e-9) sh.free.push({ x: f.x + W, y: f.y, w: lw, h: H });
        if (lh > 1e-9) sh.free.push({ x: f.x, y: f.y + H, w: f.w, h: lh });
      } else {
        if (lw > 1e-9) sh.free.push({ x: f.x + W, y: f.y, w: lw, h: f.h });
        if (lh > 1e-9) sh.free.push({ x: f.x, y: f.y + H, w: W, h: lh });
      }
      sh.placed.push({ it, x: f.x, y: f.y, r, w: W - k, h: H - k });
      return true;
    };
    for (const sh of sheets) if (tryPlace(sh)) { done = true; break; }
    if (!done) {
      const c = avail.filter((s) => s.q > 0 && ((it.w + k <= s.w + k && it.h + k <= s.h + k) || (canRot && it.h <= s.w && it.w <= s.h))).sort((a, b) => a.w * a.h - b.w * b.h);
      for (const s of c) {
        const sh: Sheet = { w: s.w, h: s.h, free: [{ x: 0, y: 0, w: s.w + k, h: s.h + k }], placed: [], cuts: [] };
        if (tryPlace(sh)) { s.q--; sheets.push(sh); done = true; break; }
      }
    }
    if (!done) left.push(it);
  }
  return { sheets, left, area: sheets.reduce((a, s) => a + s.w * s.h, 0) };
}

/** Nests the parts on the stock: tries four orders, two cut directions each, and keeps the one that leaves nothing out and uses the least sheet. */
export function nestSheets(parts: OptPart[], stocks: OptStock[], opts: { kerf: number; rotate: boolean; interlock: boolean }): NestResult | null {
  const { kerf: k, rotate: canRot, interlock } = opts;
  const items: Item[] = [];
  let rem = parts.map((p) => p.q), comps: Item[] = [];
  if (interlock && parts.length) { const pr = makePairs(parts, k, canRot); comps = pr.comps; rem = pr.rem; }
  parts.forEach((p, i) => { for (let n = 0; n < rem[i]; n++) items.push({ w: p.w, h: p.h, pi: i, p }); });
  items.push(...comps);
  if (!items.length || !stocks.length) return null;
  const orders: ((a: Item, b: Item) => number)[] = [
    (a, b) => b.w * b.h - a.w * a.h,
    (a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h),
    (a, b) => b.h - a.h || b.w - a.w,
    (a, b) => b.w - a.w || b.h - a.h,
  ];
  let best: (Packed & { key: number }) | null = null;
  for (const o of orders) {
    for (const f of [0, 1]) {
      const r = pack(items, stocks, k, o, f, canRot);
      const key = r.left.length * 1e12 + r.area;
      if (!best || key < best.key) best = { ...r, key };
    }
  }
  return best ? { r: best, k, pairs: comps.length } : null;
}

/** A part from a drawing's outlines, moved to the corner and scaled (the DXF scale). Null when the drawing is empty. */
export function partFromPolys(name: string, polys: Poly[], scale: number): OptPart | null {
  let x0 = 1e18, y0 = 1e18, x1 = -1e18, y1 = -1e18;
  const scaled = polys.map((p) => p.map(([x, y]) => [x * scale, y * scale] as [number, number]));
  scaled.forEach((p) => p.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
  if (x1 <= x0 && y1 <= y0) return null;
  return { name, q: 1, w: x1 - x0, h: y1 - y0, polys: scaled.map((p) => p.map(([x, y]) => [x - x0, y - y0] as [number, number])) };
}

/** A rectangle part (the "Add rectangle" row). */
export function rectPart(w: number, h: number, q: number): OptPart {
  const part = partFromPolys(`${+w.toFixed(3)} x ${+h.toFixed(3)} rectangle`, [[[0, 0], [w, 0], [w, h], [0, h], [0, 0]]], 1)!;
  part.q = q;
  return part;
}
