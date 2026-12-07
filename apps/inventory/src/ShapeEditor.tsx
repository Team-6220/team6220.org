// Design > Edit shape: how a sheet's outline is entered. Rectangle, Draw corners and Trace a photo. The screen is laid out as the design
// has it: the drawing and the edge lengths on the left, the shape choices on the right, so this hands each piece to the screen to place.
// Draw corners and Trace a photo work the same way: click each corner in order (over a photo of the piece, if there is one), then type
// the length of each edge and the app redraws the outline true to size. The photo is only used on this screen and is never saved.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { parseMeasure } from "@team6220/data/inventory";
import { Note } from "@team6220/ui";
import { DimensionedShape } from "./ShapeDrawing";
import { bbox, detectRight, edgeLetter, fmtLength, moveToOrigin, rectangle, selfIntersects, solveShape, type Point, type StockShape } from "./geometry";

type Mode = "rect" | "draw" | "photo";
const CANVAS = { w: 520, h: 340 };

export interface ShapeParts {
  /** Rectangle / Draw corners / Trace a photo. */
  chips: ReactNode;
  /** The drawing and the edge lengths. */
  stage: ReactNode;
}

/** Names an edge by where it is: top, right, bottom, left, or slanted. */
function edgeName(points: Point[], i: number): string {
  const [x, y] = points[i], [x2, y2] = points[(i + 1) % points.length];
  const box = bbox(points);
  const horizontal = Math.abs(y2 - y) < Math.abs(x2 - x) * 0.05, vertical = Math.abs(x2 - x) < Math.abs(y2 - y) * 0.05;
  if (horizontal) return (y + y2) / 2 < box.y0 + box.h / 2 ? "top" : "bottom";
  if (vertical) return (x + x2) / 2 < box.x0 + box.w / 2 ? "left" : "right";
  return "slanted";
}

export function ShapeEditor({ value, onChange, unit, children }: { value: StockShape | null; onChange: (shape: StockShape | null) => void; unit: string; children: (parts: ShapeParts) => ReactNode }) {
  const [mode, setMode] = useState<Mode>(value?.kind === "traced" ? "draw" : "rect");
  const chips = (
    <div className="k-row" role="radiogroup" aria-label="How to enter the shape">
      {([["rect", "Rectangle"], ["draw", "Draw corners"], ["photo", "Trace a photo"]] as [Mode, string][]).map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={mode === id} className="k-chip" aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
      ))}
    </div>
  );
  const stage = mode === "rect" ? <RectStage value={value} unit={unit} onChange={onChange} /> : <Corners key={mode} photo={mode === "photo"} unit={unit} initial={value?.kind === "traced" ? value : null} onChange={onChange} />;
  return <>{children({ chips, stage })}</>;
}

/** The text boxes under the drawing: each edge with where it is, "A (top)". */
function EdgeBoxes({ names, values, onChange, unit, suggested }: { names: string[]; values: string[]; onChange: (i: number, v: string) => void; unit: string; suggested?: boolean[] }) {
  return (
    <>
      <h4 className="inv-sectionlabel">Edge lengths</h4>
      <p className="inv-note">Each edge has a letter. Type its length here as well as on the drawing, which is easier on a phone.</p>
      <div className="inv-card"><div className="inv-fields cols-3">
        {names.map((n, i) => (
          <label key={i} className="inv-field">{edgeLetter(i)} ({n})
            <input aria-label={`Edge ${edgeLetter(i)} length`} value={values[i] ?? ""} placeholder={unit} onChange={(e) => onChange(i, e.target.value)} />
            {suggested?.[i] && <span className="inv-fieldhint">suggested</span>}
          </label>
        ))}
      </div></div>
    </>
  );
}

function RectStage({ value, unit, onChange }: { value: StockShape | null; unit: string; onChange: (shape: StockShape | null) => void }) {
  const [length, setLength] = useState(value?.kind === "rect" ? String(value.edges[0]) : "");
  const [width, setWidth] = useState(value?.kind === "rect" ? String(value.edges[1]) : "");
  function set(l: string, w: string) {
    setLength(l); setWidth(w);
    const L = parseMeasure(l), W = parseMeasure(w);
    onChange(L && W && L > 0 && W > 0 ? rectangle(L, W) : null);
  }
  return (
    <>
      <div className="inv-card inv-drawing">{value ? <DimensionedShape points={value.points} lengths={value.edges} label="Shape preview" /> : <p className="inv-note">Type the length and width and the piece is drawn here.</p>}</div>
      <EdgeBoxes names={["top", "right", "bottom", "left"]} values={[length, width, length, width]} unit={unit} onChange={(i, v) => (i % 2 === 0 ? set(v, width) : set(length, v))} />
      <p className="inv-note">Fractions like 23 1/2 are fine.</p>
    </>
  );
}

/** Click the corners in order, then give each edge's length. */
function Corners({ photo, unit, initial, onChange }: { photo: boolean; unit: string; initial: StockShape | null; onChange: (shape: StockShape | null) => void }) {
  const [corners, setCorners] = useState<Point[]>(initial?.points ?? []);
  const [closed, setClosed] = useState(!!initial);
  const [lengths, setLengths] = useState<string[]>(initial?.edges.map(String) ?? []);
  const [square, setSquare] = useState<boolean[]>(initial ? detectRight(initial.points) : []);
  const [hasPhoto, setHasPhoto] = useState(false);
  const backdrop = useRef<HTMLCanvasElement>(null);

  /** Draws the chosen photo onto the canvas behind the corners (nothing is kept or sent anywhere). */
  async function showPhoto(file: File) {
    const bitmap = await createImageBitmap(file).catch(() => null);
    const ctx = backdrop.current?.getContext("2d");
    if (!bitmap || !ctx) return;
    const scale = Math.min(CANVAS.w / bitmap.width, CANVAS.h / bitmap.height);
    ctx.clearRect(0, 0, CANVAS.w, CANVAS.h);
    ctx.drawImage(bitmap, (CANVAS.w - bitmap.width * scale) / 2, (CANVAS.h - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
    setHasPhoto(true);
  }

  const clicked = corners.length >= 3;
  const nums = lengths.map((l) => parseMeasure(l) ?? 0);
  const solved = useMemo(() => {
    if (!closed || !clicked || nums.length !== corners.length || nums.some((n) => !(n > 0))) return null;
    return solveShape(corners, nums, square);
  }, [closed, corners, lengths, square]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!solved) { onChange(null); return; }
    const bad = selfIntersects(solved.points);
    onChange(bad ? null : { kind: "traced", points: solved.points, edges: solved.adjusted.length ? nums.map((n, i) => solved.adjusted.find((a) => a.edge === i)?.to ?? n) : nums });
  }, [solved]); // eslint-disable-line react-hooks/exhaustive-deps

  function click(e: React.MouseEvent<SVGSVGElement>) {
    if (closed) return;
    const box = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - box.left) / box.width) * CANVAS.w / 10) * 10;
    const y = Math.round(((e.clientY - box.top) / box.height) * CANVAS.h / 10) * 10;
    setCorners([...corners, [x, y]]);
  }
  function finish() {
    const tidy = moveToOrigin(corners);
    setCorners(tidy);
    setLengths(tidy.map(() => ""));
    setSquare(detectRight(tidy));
    setClosed(true);
  }
  const restart = () => { setCorners([]); setClosed(false); setLengths([]); onChange(null); };
  const outline = solved?.points ?? corners;

  return (
    <>
      {photo && !closed && (
        <label className="inv-field">Photo of the piece
          <input type="file" accept="image/*" capture="environment" aria-label="Photo of the piece" onChange={(e) => { const f = e.target.files?.[0]; if (f) void showPhoto(f); }} />
          <span className="inv-fieldhint">Lay it flat, shot straight from above. The photo is only used for tracing and is not saved.</span>
        </label>
      )}
      {!closed ? (
        <>
          <p className="inv-note">Click each corner in order, going round the piece. Then press Done corners.</p>
          <div className="inv-canvas-wrap">
            <canvas ref={backdrop} width={CANVAS.w} height={CANVAS.h} className="inv-canvas-photo" hidden={!hasPhoto} aria-hidden="true" />
            <svg className="inv-canvas" viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`} onClick={click} role="img" aria-label="Click to place corners">
              {corners.length > 1 && <polyline points={corners.map((p) => p.join(",")).join(" ")} className="inv-canvas-line" />}
              {corners.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="5" className="inv-canvas-dot" /><text x={x + 8} y={y - 8} fontSize="12" className="inv-shape-text">{i + 1}</text></g>)}
            </svg>
          </div>
          <div className="k-row">
            <button type="button" className="inv-btn is-small" disabled={!corners.length} onClick={() => setCorners(corners.slice(0, -1))}>Undo last corner</button>
            <button type="button" className="inv-btn is-small" disabled={!corners.length} onClick={restart}>Start over</button>
            <button type="button" className="inv-btn is-small is-primary" disabled={!clicked} onClick={finish}>Done corners ({corners.length})</button>
          </div>
        </>
      ) : (
        <>
          <div className="inv-card inv-drawing"><DimensionedShape points={outline} lengths={nums.map((n) => n || undefined)} label="Shape preview" /></div>
          <EdgeBoxes names={corners.map((_, i) => edgeName(outline.length === corners.length ? outline : corners, i))} values={lengths} unit={unit} onChange={(i, v) => setLengths(lengths.map((l, k) => (k === i ? v : l)))} />
          <p className="inv-note">Corners marked ∟ are kept square; tap one to change it.</p>
          <div className="k-row">{corners.map((_, i) => <button key={i} type="button" className="k-chip" aria-pressed={square[i]} aria-label={`Corner ${i + 1} ${square[i] ? "is" : "is not"} square`} onClick={() => setSquare(square.map((s, k) => (k === i ? !s : s)))}>{i + 1} {square[i] ? "∟" : "∠"}</button>)}</div>
          {solved?.adjusted.length ? <Note tone="bad">These measurements don't quite close into a shape, so {solved.adjusted.map((a) => `edge ${edgeLetter(a.edge)} (${fmtLength(a.from)} → ${fmtLength(a.to)})`).join(", ")} had to change. Re-measure those edges, or unmark square corners that aren't really square.</Note> : null}
          {solved && selfIntersects(solved.points) ? <Note tone="bad">That outline crosses itself. Check the corner order.</Note> : null}
          <div className="k-row"><button type="button" className="inv-btn is-small" onClick={restart}>Redraw the corners</button></div>
        </>
      )}
    </>
  );
}
