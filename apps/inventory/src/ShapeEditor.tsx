// Design > Edit shape: how a sheet's outline is entered. A Rectangle is two numbers. "Draw corners" and "Trace a photo" both work the
// same way: click each corner in order (over a photo of the piece, if there is one), then type the length of each edge and the app
// redraws the outline true to size. The photo is only used on this screen and is never saved.
import { useEffect, useMemo, useRef, useState } from "react";
import { parseMeasure } from "@team6220/data/inventory";
import { Btn, Note } from "@team6220/ui";
import { detectRight, edgeLetter, fmtLength, moveToOrigin, rectangle, selfIntersects, solveShape, type Point, type StockShape } from "./geometry";
import { ShapeDrawing } from "./ShapeDrawing";

type Mode = "rect" | "draw" | "photo";
const CANVAS = { w: 520, h: 340 };

export function ShapeEditor({ value, onChange, unit }: { value: StockShape | null; onChange: (shape: StockShape | null) => void; unit: string }) {
  const [mode, setMode] = useState<Mode>(value?.kind === "traced" ? "draw" : "rect");
  const [length, setLength] = useState(value?.kind === "rect" ? String(value.edges[0]) : "");
  const [width, setWidth] = useState(value?.kind === "rect" ? String(value.edges[1]) : "");

  function rect(l: string, w: string) {
    const L = parseMeasure(l), W = parseMeasure(w);
    onChange(L && W && L > 0 && W > 0 ? rectangle(L, W) : null);
  }

  return (
    <div className="inv-shape-editor k-stack">
      <div className="k-row" role="radiogroup" aria-label="How to enter the shape">
        {([["rect", "Rectangle"], ["draw", "Draw corners"], ["photo", "Trace a photo"]] as [Mode, string][]).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={mode === id} className="k-chip" aria-pressed={mode === id} onClick={() => setMode(id)}>{label}</button>
        ))}
      </div>
      {mode === "rect" ? (
        <div className="inv-inline">
          <label>Length ({unit})<input aria-label="Length" value={length} placeholder="24" onChange={(e) => { setLength(e.target.value); rect(e.target.value, width); }} /></label>
          <span>×</span>
          <label>Width ({unit})<input aria-label="Width" value={width} placeholder="12" onChange={(e) => { setWidth(e.target.value); rect(length, e.target.value); }} /></label>
          <span className="k-hint">Fractions like 23 1/2 are fine.</span>
        </div>
      ) : (
        <Corners key={mode} photo={mode === "photo"} unit={unit} initial={value?.kind === "traced" ? value : null} onChange={onChange} />
      )}
      {value && <div className="inv-shape-preview"><ShapeDrawing points={value.points} edges={value.edges} unit={unit} label="Shape preview" /></div>}
    </div>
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

  return (
    <div className="k-stack">
      {photo && !closed && (
        <label className="k-field">Photo of the piece
          <input type="file" accept="image/*" capture="environment" aria-label="Photo of the piece" onChange={(e) => { const f = e.target.files?.[0]; if (f) void showPhoto(f); }} />
          <span className="k-hint">Lay it flat next to nothing else, shot straight from above. The photo is only used for tracing and is not saved.</span>
        </label>
      )}
      {!closed ? (
        <>
          <p className="k-hint">Click each corner in order, going round the piece. Then press Done corners.</p>
          <div className="inv-canvas-wrap">
            <canvas ref={backdrop} width={CANVAS.w} height={CANVAS.h} className="inv-canvas-photo" hidden={!hasPhoto} aria-hidden="true" />
          <svg className="inv-canvas" viewBox={`0 0 ${CANVAS.w} ${CANVAS.h}`} onClick={click} role="img" aria-label="Click to place corners">
            {corners.length > 1 && <polyline points={corners.map((p) => p.join(",")).join(" ")} className="inv-canvas-line" />}
            {corners.map(([x, y], i) => <g key={i}><circle cx={x} cy={y} r="5" className="inv-canvas-dot" /><text x={x + 8} y={y - 8} fontSize="12" className="inv-shape-text">{i + 1}</text></g>)}
          </svg>
          </div>
          <div className="k-row">
            <Btn small disabled={!corners.length} onClick={() => setCorners(corners.slice(0, -1))}>Undo last corner</Btn>
            <Btn small disabled={!corners.length} onClick={restart}>Start over</Btn>
            <Btn small kind="primary" disabled={!clicked} onClick={finish}>Done corners ({corners.length})</Btn>
          </div>
        </>
      ) : (
        <>
          <h4 className="k-label">Edge lengths</h4>
          <p className="k-hint">Each edge has a letter. Type its length ({unit}); the outline is redrawn true to size. Corners marked ∟ are kept square.</p>
          <div className="inv-edges">
            {corners.map((_, i) => (
              <div key={i} className="inv-edge">
                <label>{edgeLetter(i)}<input aria-label={`Edge ${edgeLetter(i)} length`} value={lengths[i] ?? ""} onChange={(e) => setLengths(lengths.map((l, k) => (k === i ? e.target.value : l)))} placeholder={unit} /></label>
                <button type="button" className="k-iconbtn" aria-pressed={square[i]} title={square[i] ? "Corner is square" : "Corner is not square"} aria-label={`Corner ${i + 1} ${square[i] ? "is" : "is not"} square`} onClick={() => setSquare(square.map((s, k) => (k === i ? !s : s)))}>{square[i] ? "∟" : "∠"}</button>
              </div>
            ))}
          </div>
          {solved?.adjusted.length ? <Note tone="bad">These measurements don't quite close into a shape, so {solved.adjusted.map((a) => `edge ${edgeLetter(a.edge)} (${fmtLength(a.from)} → ${fmtLength(a.to)})`).join(", ")} had to change. Re-measure those edges, or unmark square corners that aren't really square.</Note> : null}
          {solved && selfIntersects(solved.points) ? <Note tone="bad">That outline crosses itself. Check the corner order.</Note> : null}
          <div className="k-row"><Btn small onClick={restart}>Redraw the corners</Btn></div>
        </>
      )}
    </div>
  );
}
