// Reading a DXF drawing for the Cut optimizer: every line, circle, arc, polyline and spline becomes a list of points, so the
// optimizer can nest the real outline (not just its box). Ported as it is from the design's optimizer (Production > Cut optimizer).

export type Pt = [number, number];
export type Poly = Pt[];

export function arc(cx: number, cy: number, r: number, a1: number, a2: number, n = 32): Poly {
  if (a2 <= a1) a2 += 360;
  const o: Poly = [];
  for (let i = 0; i <= n; i++) {
    const a = ((a1 + ((a2 - a1) * i) / n) * Math.PI) / 180;
    o.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return o;
}

/** The points of an arc between two polyline corners, from its DXF "bulge". */
function bulge(p: Pt, q: Pt, b: number): Poly {
  const th = 4 * Math.atan(b), dx = q[0] - p[0], dy = q[1] - p[1], d = Math.hypot(dx, dy);
  if (!d) return [];
  const off = d / 2 / Math.tan(th / 2), cx = (p[0] + q[0]) / 2 - (dy / d) * off, cy = (p[1] + q[1]) / 2 + (dx / d) * off, o: Poly = [], n = Math.max(4, Math.ceil(Math.abs(th) * 8));
  for (let i = 1; i < n; i++) {
    const a = (th * i) / n, c = Math.cos(a), s = Math.sin(a), x = p[0] - cx, y = p[1] - cy;
    o.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return o;
}

interface Vertex { x: number; y: number; b: number }

function verts2poly(v: Vertex[], closed: boolean | number): Poly {
  const o: Poly = [];
  const n = v.length;
  for (let i = 0; i < n; i++) {
    o.push([v[i].x, v[i].y]);
    if (v[i].b && (closed || i < n - 1)) o.push(...bulge([v[i].x, v[i].y], [v[(i + 1) % n].x, v[(i + 1) % n].y], v[i].b));
  }
  if (closed && n) o.push(o[0]);
  return o;
}

/** Every drawn shape in the file's ENTITIES section, as lists of points (curves are cut into short straight pieces). */
export function parseDXF(txt: string): Poly[] {
  const L = txt.split(/\r?\n/), E: { t: string; p: [number, number][] }[] = [];
  let cur: { t: string; p: [number, number][] } | null = null, inE = false;
  for (let i = 0; i + 1 < L.length; i += 2) {
    const c = +L[i].trim(), v = L[i + 1].trim();
    if (c === 0) {
      if (v === "ENDSEC" || v === "EOF") { inE = false; cur = null; continue; }
      cur = { t: v, p: [] };
      if (v === "SECTION") cur = null;
      else if (inE) E.push(cur);
      continue;
    }
    if (c === 2 && v === "ENTITIES" && !cur) { inE = true; continue; }
    if (cur) cur.p.push([c, +v]);
  }
  const polys: Poly[] = [];
  let pl: { v: Vertex[]; c: number } | null = null;
  const g = (e: { p: [number, number][] }, c: number) => { const a = e.p.find((x) => x[0] === c); return a ? a[1] : 0; };
  for (const e of E) {
    const t = e.t;
    if (t === "LINE") polys.push([[g(e, 10), g(e, 20)], [g(e, 11), g(e, 21)]]);
    else if (t === "CIRCLE") polys.push(arc(g(e, 10), g(e, 20), g(e, 40), 0, 360, 64));
    else if (t === "ARC") polys.push(arc(g(e, 10), g(e, 20), g(e, 40), g(e, 50), g(e, 51)));
    else if (t === "LWPOLYLINE") {
      const v: Vertex[] = [];
      for (const [c, x] of e.p) {
        if (c === 10) v.push({ x, y: 0, b: 0 });
        else if (c === 20 && v.length) v[v.length - 1].y = x;
        else if (c === 42 && v.length) v[v.length - 1].b = x;
      }
      polys.push(verts2poly(v, g(e, 70) & 1));
    } else if (t === "POLYLINE") pl = { v: [], c: g(e, 70) & 1 };
    else if (t === "VERTEX" && pl) pl.v.push({ x: g(e, 10), y: g(e, 20), b: g(e, 42) });
    else if (t === "SEQEND" && pl) { polys.push(verts2poly(pl.v, pl.c)); pl = null; }
    else if (t === "SPLINE") {
      const v: Poly = [];
      let x: number | null = null;
      for (const [c, q] of e.p) {
        if (c === 10) x = q;
        else if (c === 20 && x !== null) { v.push([x, q]); x = null; }
      }
      polys.push(v);
    }
  }
  return polys.filter((p) => p.length > 1);
}

export interface DxfSize { w: number; h: number; count: number }

/** The box around a drawing (its width and height) and how many shapes it has, or null when nothing could be read. */
export function dxfSize(text: string): DxfSize | null {
  const polys = parseDXF(text);
  if (!polys.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of polys) for (const [x, y] of p) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return x1 > x0 && y1 > y0 ? { w: x1 - x0, h: y1 - y0, count: polys.length } : null;
}
