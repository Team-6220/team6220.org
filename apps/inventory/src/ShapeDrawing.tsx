// A stock piece drawn to scale with its edge lengths. Sheets are outlines; tubes and shafts are a bar with a length.
import { bbox, edgeLengths, edgeLetter, fmtLength, type Point } from "./geometry";

export function ShapeDrawing({ points, edges, unit = "in", letters = false, label }: { points: Point[]; edges?: number[]; unit?: string; letters?: boolean; label: string }) {
  const box = bbox(points);
  const pad = Math.max(box.w, box.h) * 0.16 || 1;
  const size = Math.max(0.3, Math.max(box.w, box.h) / 22);
  const lens = edgeLengths(points);
  const cx = points.reduce((s, p) => s + p[0], 0) / points.length;
  const cy = points.reduce((s, p) => s + p[1], 0) / points.length;
  const path = points.map(([x, y], i) => `${i ? "L" : "M"}${x} ${y}`).join(" ") + " Z";
  return (
    <svg className="inv-shape" viewBox={`${box.x0 - pad} ${box.y0 - pad} ${box.w + pad * 2} ${box.h + pad * 2}`} role="img" aria-label={label}>
      <path d={path} className="inv-shape-fill" />
      {points.map(([x, y], i) => {
        const [x2, y2] = points[(i + 1) % points.length];
        const len = edges?.[i] ?? lens[i];
        if (len < size * 2.2) return null;
        // Put the label just outside the edge, away from the middle of the piece.
        const mx = (x + x2) / 2, my = (y + y2) / 2;
        const dx = mx - cx, dy = my - cy, d = Math.hypot(dx, dy) || 1;
        const text = `${letters ? `${edgeLetter(i)} ` : ""}${fmtLength(len)}`;
        return <text key={i} x={mx + (dx / d) * size * 1.1} y={my + (dy / d) * size * 1.1} fontSize={size} textAnchor="middle" dominantBaseline="middle" className="inv-shape-text">{text}{letters ? "" : ` ${unit}`}</text>;
      })}
    </svg>
  );
}

/** A length of tube or shaft: a bar with its length above it. */
export function BarDrawing({ length, unit = "in", label }: { length: number; unit?: string; label: string }) {
  return (
    <svg className="inv-shape" viewBox="0 0 100 30" role="img" aria-label={label} preserveAspectRatio="xMidYMid meet">
      <rect x="6" y="14" width="88" height="8" rx="1.5" className="inv-shape-fill" />
      <text x="50" y="9" fontSize="6" textAnchor="middle" className="inv-shape-text">{fmtLength(length)} {unit}</text>
    </svg>
  );
}
