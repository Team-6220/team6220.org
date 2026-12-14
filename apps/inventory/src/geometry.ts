// Shapes of raw-material pieces: turning a rough tracing and the measured edge lengths into a true-to-size outline.
// A shape is a list of corners [x, y] in the piece's own unit (usually inches), going round the piece.
import { fmtFraction } from "@team6220/data/inventory";

export type Point = [number, number];

export interface StockShape {
  kind: "rect" | "traced";
  points: Point[];
  /** The length of each edge as entered (edge i runs from corner i to corner i+1). */
  edges: number[];
}

export const rectangle = (length: number, width: number): StockShape => ({
  kind: "rect",
  points: [[0, 0], [length, 0], [length, width], [0, width]],
  edges: [length, width, length, width],
});

export function bbox(p: Point[]) {
  const xs = p.map((q) => q[0]), ys = p.map((q) => q[1]);
  const x0 = Math.min(...xs), y0 = Math.min(...ys), x1 = Math.max(...xs), y1 = Math.max(...ys);
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
}

export const edgeLengths = (p: Point[]) => p.map((a, i) => { const b = p[(i + 1) % p.length]; return Math.hypot(b[0] - a[0], b[1] - a[1]); });

const rotate = (p: Point[], deg: number): Point[] => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  return p.map((q) => [q[0] * c - q[1] * s, q[0] * s + q[1] * c]);
};

/** Does the outline cross itself? */
export function selfIntersects(p: Point[]): boolean {
  const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < p.length; i++) {
    for (let j = i + 1; j < p.length; j++) {
      if (j === i + 1 || (i === 0 && j === p.length - 1)) continue;
      const a = p[i], b = p[(i + 1) % p.length], c = p[j], d = p[(j + 1) % p.length];
      if (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) return true;
    }
  }
  return false;
}

/** Corners within `tolerance` degrees of square. Item i is the corner at point i. */
export function detectRight(p: Point[], tolerance = 10): boolean[] {
  return p.map((b, i) => {
    const a = p[(i - 1 + p.length) % p.length], c = p[(i + 1) % p.length];
    const v1 = [a[0] - b[0], a[1] - b[1]], v2 = [c[0] - b[0], c[1] - b[1]];
    const cos = (v1[0] * v2[0] + v1[1] * v2[1]) / (Math.hypot(v1[0], v1[1]) * Math.hypot(v2[0], v2[1]) || 1);
    return Math.abs((Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI - 90) <= tolerance;
  });
}

/** Rotates so the longest edge runs straight across (or straight up) and moves the shape to (0, 0). */
export function normalize(p: Point[]): Point[] {
  const lens = edgeLengths(p);
  const k = lens.indexOf(Math.max(...lens));
  const a = p[k], b = p[(k + 1) % p.length];
  const angle = Math.atan2(b[1] - a[1], b[0] - a[0]);
  const snap = Math.round(angle / (Math.PI / 2)) * (Math.PI / 2);
  const q = rotate(p, ((snap - angle) * 180) / Math.PI);
  const box = bbox(q);
  return q.map(([x, y]) => [Math.round((x - box.x0) * 1e4) / 1e4, Math.round((y - box.y0) * 1e4) / 1e4]);
}

/** Moves a tracing to (0, 0) without turning it, so the corners stay where they were tapped. */
export function moveToOrigin(p: Point[]): Point[] {
  const box = bbox(p);
  return p.map(([x, y]) => [x - box.x0, y - box.y0]);
}

export interface Solved {
  points: Point[];
  /** Edges whose length had to change for the outline to close. */
  adjusted: { edge: number; from: number; to: number }[];
}

/**
 * Turns a rough tracing and the measured edge lengths into a true-to-size outline. Edge lengths are kept exactly; corner angles
 * come from the tracing (square corners are held at exactly 90°) and are nudged only as much as needed for the outline to close.
 * If the lengths can't close any shape, the smallest possible length changes are made and reported.
 *   traced  corners of the rough tracing (any scale, e.g. photo pixels)
 *   lengths length of edge i, from corner i to corner i+1
 *   right   whether corner i is square
 */
export function solveShape(traced: Point[], lengths: number[], right: boolean[]): Solved {
  const n = traced.length;
  const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const theta0 = traced.map((a, i) => { const b = traced[(i + 1) % n]; return Math.atan2(b[1] - a[1], b[0] - a[0]); });
  const turn = traced.map((b, i) => (cross(traced[(i - 1 + n) % n], b, traced[(i + 1) % n]) >= 0 ? 1 : -1));

  // Edges joined by square corners turn together.
  let start = 0;
  for (let i = 0; i < n; i++) if (!right[i]) { start = i; break; }
  const group: number[] = new Array(n), offset: number[] = new Array(n);
  const groups: { edges: number[]; phi: number }[] = [];
  for (let k = 0; k < n; k++) {
    const i = (start + k) % n;
    if (k === 0 || !right[i]) { groups.push({ edges: [i], phi: 0 }); offset[i] = 0; }
    else { offset[i] = offset[(i - 1 + n) % n] + (turn[i] * Math.PI) / 2; groups[groups.length - 1].edges.push(i); }
    group[i] = groups.length - 1;
  }
  for (const g of groups) { // the group's best starting angle (a circular mean)
    let sx = 0, sy = 0;
    for (const i of g.edges) { sx += Math.cos(theta0[i] - offset[i]); sy += Math.sin(theta0[i] - offset[i]); }
    g.phi = Math.atan2(sy, sx);
  }
  const L = lengths.slice();
  const ang = (i: number) => groups[group[i]].phi + offset[i];
  const residual = (): Point => {
    let rx = 0, ry = 0;
    for (let i = 0; i < n; i++) { rx += L[i] * Math.cos(ang(i)); ry += L[i] * Math.sin(ang(i)); }
    return [rx, ry];
  };
  const perimeter = L.reduce((s, x) => s + x, 0) || 1;

  if (groups.length > 1) {
    for (let it = 0; it < 80; it++) {
      const r = residual();
      const before = Math.hypot(r[0], r[1]);
      if (before < 1e-9 * perimeter) break;
      const J = groups.map((g) => {
        let jx = 0, jy = 0;
        for (const i of g.edges) { jx += -L[i] * Math.sin(ang(i)); jy += L[i] * Math.cos(ang(i)); }
        return [jx, jy, 1 / g.edges.length];
      });
      let a = 1e-12, b = 0, d = 1e-12;
      for (const c of J) { a += c[2] * c[0] * c[0]; b += c[2] * c[0] * c[1]; d += c[2] * c[1] * c[1]; }
      const det = a * d - b * b;
      if (Math.abs(det) < 1e-14) break;
      const l0 = (d * r[0] - b * r[1]) / det, l1 = (-b * r[0] + a * r[1]) / det;
      const saved = groups.map((g) => g.phi);
      let step = 1;
      for (let tries = 0; tries < 8; tries++) {
        groups.forEach((g, k) => { g.phi = saved[k] - step * J[k][2] * (J[k][0] * l0 + J[k][1] * l1); });
        const r2 = residual();
        if (Math.hypot(r2[0], r2[1]) < before) break;
        step /= 2;
      }
    }
  }

  // Whatever doesn't close by turning: the smallest length changes that do.
  const adjusted: Solved["adjusted"] = [];
  const r = residual();
  if (Math.hypot(r[0], r[1]) > 1e-6 * perimeter) {
    let a = 0, b = 0, d = 0;
    for (let i = 0; i < n; i++) { const c = Math.cos(ang(i)), s = Math.sin(ang(i)); a += c * c; b += c * s; d += s * s; }
    const det = a * d - b * b;
    if (Math.abs(det) > 1e-12) {
      const l0 = (d * r[0] - b * r[1]) / det, l1 = (-b * r[0] + a * r[1]) / det;
      for (let i = 0; i < n; i++) {
        const dL = -(Math.cos(ang(i)) * l0 + Math.sin(ang(i)) * l1);
        if (Math.abs(dL) > 1 / 32) adjusted.push({ edge: i, from: L[i], to: L[i] + dL });
        L[i] = Math.max(0.01, L[i] + dL);
      }
    }
  }
  const pts: Point[] = [[0, 0]];
  for (let i = 0; i < n - 1; i++) { const p = pts[i]; pts.push([p[0] + L[i] * Math.cos(ang(i)), p[1] + L[i] * Math.sin(ang(i))]); }
  return { points: normalize(pts), adjusted };
}

/** 12.5 → 12 1/2 (to the nearest 1/16), the way people say it. */
export const fmtLength = (x: number) => fmtFraction(Math.round(x * 16) / 16);

/** The letter of an edge: A, B, C… */
export const edgeLetter = (i: number) => String.fromCharCode(65 + (i % 26));
