// The size of a drawing in a DXF file, for the Cut optimizer: the box around everything drawn. Reads the plain-text
// DXF that CAD and CAM programs export (lines, polylines, circles, arcs, splines and their points). Nothing else in
// the file matters to a layout, so it does not try to understand the rest.

export interface DxfSize {
  /** Width and height of the box around the drawing, in the drawing's own units. */
  w: number;
  h: number;
  /** How many drawn things were found. */
  count: number;
}

/** "LINE", "LWPOLYLINE", "CIRCLE"... whose points count toward the box. */
const DRAWN = new Set(["LINE", "LWPOLYLINE", "POLYLINE", "VERTEX", "CIRCLE", "ARC", "ELLIPSE", "SPLINE", "POINT", "SOLID", "3DFACE"]);

export function dxfSize(text: string): DxfSize | null {
  const lines = text.split(/\r?\n/);
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity, count = 0;
  let current = "";
  let inEntities = false;
  let cx = 0, cy = 0, radius = 0;
  const grow = (x: number, y: number) => {
    minX = Math.min(minX, x); maxX = Math.max(maxX, x);
    minY = Math.min(minY, y); maxY = Math.max(maxY, y);
  };
  const finishRound = () => {
    if (radius > 0 && (current === "CIRCLE" || current === "ARC")) {
      // A full circle's box; an arc's box can only be smaller, and the drawing around it is nearly always bigger.
      grow(cx - radius, cy - radius);
      grow(cx + radius, cy + radius);
    }
    radius = 0;
  };
  let x: number | null = null;
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim());
    const value = lines[i + 1].trim();
    if (code === 0) {
      finishRound();
      x = null;
      if (value === "SECTION") continue;
      if (value === "ENDSEC") { inEntities = false; continue; }
      current = value;
      if (DRAWN.has(value)) count++;
      continue;
    }
    if (code === 2 && lines[i - 1]?.trim() === "SECTION") { inEntities = value === "ENTITIES"; continue; }
    if (!inEntities || !DRAWN.has(current)) continue;
    const n = Number(value);
    if (!Number.isFinite(n)) continue;
    if (current === "CIRCLE" || current === "ARC") {
      if (code === 10) cx = n; else if (code === 20) cy = n; else if (code === 40) radius = n;
      continue;
    }
    // Points come as pairs: 10/20 (and 11/21, 12/22, 13/23 for lines and faces).
    if (code >= 10 && code <= 13) x = n;
    else if (code >= 20 && code <= 23 && x !== null) { grow(x, n); x = null; }
  }
  finishRound();
  if (!Number.isFinite(minX) || maxX - minX <= 0 || maxY - minY <= 0) return null;
  return { w: maxX - minX, h: maxY - minY, count };
}
