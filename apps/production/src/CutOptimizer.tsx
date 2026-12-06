// Manufacturing > Cut optimizer: quick layouts for anything. Nothing is saved and Inventory isn't touched.
// This is the design's optimizer as it is (packages/cut-engine: nest.ts, bars.ts, dxf.ts; optimizerPdf.ts for the PDF): 2D sheets nest real
// DXF outlines (with an interlock option) and number every cut; 1D bars cut tube and shaft. Stock can be picked from Inventory and parts
// imported from Production, as in the design.
import { useEffect, useRef, useState } from "react";
import { cutting, type Part } from "@team6220/data";
import { formatInches, nestSheets, optimizeBars, parseDXF, partFromPolys, rectPart, type BarResult, type BarSeg, type NestResult, type OptPart, type OptStock } from "@team6220/cut-engine";
import { Btn, Field, Tabs, Toggle } from "@team6220/ui";
import { COL, exportBarsPdf, exportNestPdf } from "./optimizerPdf";

type Mode = "2d" | "1d";
interface BarPartRow { n: string; l: number; q: number }

const f3 = (v: number) => +(+v).toFixed(3);

/** A number box with the ▲▼ steppers the design has. */
function Num({ value, onChange, label, min = 0, width }: { value: number; onChange: (n: number) => void; label: string; min?: number; width?: string }) {
  return <input className="k-input prod__num" type="number" min={min} step="any" aria-label={label} style={width ? { width } : undefined} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(+e.target.value)} />;
}

/** "Choose from Inventory" / "Import from Production": a checklist whose ticked items are added to the lists. */
function Picker<T extends { id: string; label: string }>({ title, hint, items, onAdd }: { title: string; hint: string; items: T[]; onAdd: (picked: T[]) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  return (
    <details className="prod__picker">
      <summary>{title} <span className="t-hint">({items.length})</span></summary>
      <p className="t-hint">{hint}</p>
      {items.length === 0 ? <p className="t-muted">Nothing to choose from.</p> : (
        <ul className="prod__choose">
          {items.map((item) => (
            <li key={item.id}>
              <label><input type="checkbox" checked={ticked.includes(item.id)} onChange={() => setTicked(ticked.includes(item.id) ? ticked.filter((t) => t !== item.id) : [...ticked, item.id])} /> {item.label}</label>
            </li>
          ))}
        </ul>
      )}
      <Btn small disabled={!ticked.length} onClick={() => { onAdd(items.filter((i) => ticked.includes(i.id))); setTicked([]); }}>Add selected</Btn>
    </details>
  );
}

export function CutOptimizer({ parts: productionParts = [] }: { parts?: Part[] }) {
  const [mode, setMode] = useState<Mode>("2d");
  const [unit, setUnit] = useState("in");
  // 2D
  const [kerf, setKerf] = useState(0.125);
  const [scale, setScale] = useState(1);
  const [rot, setRot] = useState(true);
  const [pair, setPair] = useState(false);
  const [tOrd, setTOrd] = useState(true);
  const [tLen, setTLen] = useState(true);
  const [tPart, setTPart] = useState(true);
  const [stocks, setStocks] = useState<OptStock[]>([{ w: 36, h: 36, q: 5 }]);
  const [parts, setParts] = useState<OptPart[]>([]);
  const [rect, setRect] = useState({ w: 24, h: 12, q: 1 });
  const [last, setLast] = useState<NestResult | null>(null);
  const [message, setMessage] = useState("");
  const file = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  // 1D
  const [k1, setK1] = useState(0.125);
  const [rm, setRm] = useState(12);
  const [stock1, setStock1] = useState([{ l: 47, q: 0 }]);
  const [parts1, setParts1] = useState<BarPartRow[]>([{ n: "Part 1", l: 24, q: 4 }, { n: "Part 2", l: 36, q: 2 }]);
  const [last1, setLast1] = useState<{ R: BarResult; k: number; u: string } | null>(null);
  // What Inventory has (read once; the optimizer works by hand when it can't be read).
  const [sheetPieces, setSheetPieces] = useState<cutting.StockPiece[]>([]);
  const [barPieces, setBarPieces] = useState<cutting.LinearPiece[]>([]);
  useEffect(() => {
    cutting.load().then((l) => setSheetPieces(l.pieces), () => undefined);
    cutting.linearPieces().then(setBarPieces, () => undefined);
  }, []);
  const open = productionParts.filter((p) => ["pending-setup", "open", "paused"].includes(p.status) && p.method !== "print");
  const flat = open.filter((p) => p.length > 0 && p.width > 0);
  const linear = open.filter((p) => p.length > 0 && !(p.width > 0) && /tube|shaft|angle/i.test(p.material));

  async function load(files: FileList | File[]) {
    const added: OptPart[] = [];
    const problems: string[] = [];
    for (const f of Array.from(files)) {
      try {
        const polys = parseDXF(await f.text());
        const part = polys.length ? partFromPolys(f.name, polys, scale || 1) : null;
        if (part) added.push(part); else problems.push(`${f.name}: no supported entities found`);
      } catch { problems.push(`${f.name}: could not parse`); }
    }
    setMessage(problems.join(" "));
    if (added.length) { setParts((p) => [...p, ...added]); setLast(null); }
  }
  const sample = () => {
    const R = (w: number, h: number) => [[0, 0], [w, 0], [w, h], [0, h], [0, 0]] as [number, number][];
    const mk = (name: string, polys: [number, number][][], q: number) => ({ ...partFromPolys(name, polys, 1)!, q });
    setParts([mk("rect 24×11", [R(24, 11)], 3), mk("rect 18×14", [R(18, 14)], 4), mk("rect 12×9", [R(12, 9)], 6), mk("L bracket", [[[0, 0], [16, 0], [16, 6], [6, 6], [6, 14], [0, 14], [0, 0]]], 4)]);
    setLast(null);
  };
  function nest() {
    const r = nestSheets(parts, stocks, { kerf: kerf || 0, rotate: rot, interlock: pair });
    if (!r) { setMessage("Add stock and at least one part."); return; }
    setMessage("");
    setLast(r);
  }
  function optimize() {
    const R = optimizeBars(parts1, stock1, k1 || 0, rm || 0);
    if (!R) { setMessage("Add stock lengths and parts."); return; }
    setMessage("");
    setLast1({ R, k: k1 || 0, u: unit });
  }

  const unitBox = (
    <Field label="Units"><select className="k-input" value={unit} onChange={(e) => setUnit(e.target.value)}><option>in</option><option>mm</option></select></Field>
  );

  return (
    <div className="prod__optimizer">
      <Tabs items={[{ id: "2d", label: "2D Sheets" }, { id: "1d", label: "1D Bars" }]} value={mode} onChange={(m) => setMode(m as Mode)} />
      {message && <p className="t-status t-status--warn" role="alert">{message}</p>}

      {mode === "2d" ? (
        <div className="prod__opt-grid">
          <section className="k-box k-form prod__no-print">
            <h3>2D Sheet Optimizer</h3>
            <p className="t-muted">Guillotine (rip-first) nesting with kerf. Part outlines from DXF, 90° rotation.</p>
            <h4 className="k-label">Settings</h4>
            <div className="k-fields" style={{ ["--k-cols" as string]: 3 }}>
              {unitBox}
              <Field label="Kerf"><Num label="Kerf" value={kerf} onChange={setKerf} /></Field>
              <Field label="DXF scale"><Num label="DXF scale" value={scale} onChange={setScale} /></Field>
            </div>
            <div className="prod__filters">
              <Toggle label="Allow 90° rotation" checked={rot} onChange={setRot} />
              <Toggle label="Interlock parts (collision test)" checked={pair} onChange={setPair} />
              <Toggle label="Show cut order" checked={tOrd} onChange={setTOrd} />
              <Toggle label="Show cut lengths" checked={tLen} onChange={setTLen} />
              <Toggle label="Show part sizes" checked={tPart} onChange={setTPart} />
            </div>

            <h4 className="k-label">Stock sheets</h4>
            <Picker title="Choose from Inventory" hint="Raw materials in stock" items={sheetPieces.map((p) => ({ id: p.id, label: `${p.material} ${formatInches(p.thicknessIn)} · ${f3(p.points[2][0])} × ${f3(p.points[2][1])} ${unit} · ${p.quantity} in stock`, w: p.points[2][0], h: p.points[2][1], q: p.quantity }))} onAdd={(picked) => { setStocks([...stocks, ...picked.map((p) => ({ w: f3(p.w), h: f3(p.h), q: p.q }))]); setLast(null); }} />
            {stocks.map((s, i) => (
              <div className="prod__optrow" key={i}>
                <Num label={`Sheet ${i + 1} width`} value={s.w} onChange={(w) => setStocks(stocks.map((x, j) => (j === i ? { ...x, w } : x)))} /> ×
                <Num label={`Sheet ${i + 1} height`} value={s.h} onChange={(h) => setStocks(stocks.map((x, j) => (j === i ? { ...x, h } : x)))} />
                <span>qty</span><Num label={`Sheet ${i + 1} quantity`} value={s.q} width="5rem" onChange={(q) => setStocks(stocks.map((x, j) => (j === i ? { ...x, q } : x)))} />
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label={`Remove sheet ${i + 1}`} onClick={() => setStocks(stocks.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <div><Btn small onClick={() => setStocks([...stocks, { w: 48, h: 24, q: 1 }])}>+ Add size</Btn></div>

            <h4 className="k-label">Parts (DXF)</h4>
            {parts.length === 0 && <div className="t-muted">No parts yet.</div>}
            {parts.map((p, i) => (
              <div className="prod__optrow" key={i}>
                <span className="prod__sw" style={{ background: COL[i % 8] }} />
                <span className="prod__optname">{p.name}<br /><span className="t-muted">{p.w.toFixed(2)} × {p.h.toFixed(2)}</span></span>
                <span>qty</span><Num label={`${p.name} quantity`} value={p.q} width="5rem" onChange={(q) => setParts(parts.map((x, j) => (j === i ? { ...x, q } : x)))} />
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label={`Remove ${p.name}`} onClick={() => setParts(parts.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <Picker title="Import from Production" hint="Flat parts still to make" items={flat.map((p) => ({ id: p._id, label: `${p.partName} · ${f3(p.length)} × ${f3(p.width)} · ${p.quantity} needed`, part: p }))} onAdd={(picked) => { setParts([...parts, ...picked.map((x) => ({ ...rectPart(x.part.length, x.part.width, x.part.quantity), name: x.part.partName }))]); setLast(null); }} />
            <div className="prod__optrow">
              <span>W</span><Num label="Rectangle width" value={rect.w} onChange={(w) => setRect({ ...rect, w })} />
              <span>H</span><Num label="Rectangle height" value={rect.h} onChange={(h) => setRect({ ...rect, h })} />
              <span>Qty</span><Num label="Rectangle quantity" value={rect.q} width="5rem" onChange={(q) => setRect({ ...rect, q })} />
              <Btn small onClick={() => { if (!(rect.w > 0 && rect.h > 0)) { setMessage("Enter a width and height greater than 0."); return; } setParts([...parts, rectPart(rect.w, rect.h, Math.max(1, Math.round(rect.q || 1)))]); setLast(null); }}>+ Add rectangle</Btn>
            </div>
            <div
              className={`prod__drop${over ? " is-over" : ""}`}
              onDragOver={(e) => { e.preventDefault(); setOver(true); }}
              onDragLeave={() => setOver(false)}
              onDrop={(e) => { e.preventDefault(); setOver(false); void load(e.dataTransfer.files); }}
            >
              <button type="button" onClick={() => file.current?.click()}>Drop DXF files or click to import</button>
              <input ref={file} type="file" hidden multiple accept=".dxf" aria-label="Import DXF files" onChange={(e) => { if (e.target.files) void load(e.target.files); e.target.value = ""; }} />
            </div>
            <div className="prod__buttons">
              <Btn onClick={sample}>Load sample parts</Btn>
              <Btn kind="primary" onClick={nest}>Nest parts</Btn>
              {last && <Btn onClick={() => void exportNestPdf(last, unit, { ord: tOrd, len: tLen, part: tPart })}>Export PDF</Btn>}
            </div>
          </section>
          <div className="prod__opt-out">{last ? <NestOutput last={last} unit={unit} show={{ ord: tOrd, len: tLen, part: tPart }} /> : <div className="k-box k-form t-muted">Add stock, import DXF parts, then press “Nest parts”.</div>}</div>
        </div>
      ) : (
        <div className="prod__opt-grid">
          <section className="k-box k-form prod__no-print">
            <h3>1D Bar Optimizer</h3>
            <p className="t-muted">1D cutting stock with kerf. First-fit decreasing packing, reusable leftover tracking.</p>
            <h4 className="k-label">Settings</h4>
            <div className="k-fields" style={{ ["--k-cols" as string]: 3 }}>
              {unitBox}
              <Field label="Kerf"><Num label="Kerf" value={k1} onChange={setK1} /></Field>
              <Field label="Reusable leftover ≥"><Num label="Reusable leftover" value={rm} onChange={setRm} /></Field>
            </div>
            <h4 className="k-label">Stock bars</h4>
            <Picker title="Choose from Inventory" hint="Tube and shaft in stock" items={barPieces.map((p) => ({ id: p.id, label: `${p.material}${p.description ? ` ${p.description}` : ""} · ${f3(p.length)} ${unit} · ${p.quantity} in stock`, l: p.length, q: p.quantity }))} onAdd={(picked) => { setStock1([...stock1, ...picked.map((p) => ({ l: f3(p.l), q: p.q }))]); setLast1(null); }} />
            {stock1.map((s, i) => (
              <div className="prod__optrow" key={i}>
                <Num label={`Bar ${i + 1} length`} value={s.l} onChange={(l) => setStock1(stock1.map((x, j) => (j === i ? { ...x, l } : x)))} /> long, qty
                <Num label={`Bar ${i + 1} quantity`} value={s.q} width="5rem" onChange={(q) => setStock1(stock1.map((x, j) => (j === i ? { ...x, q } : x)))} />
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label={`Remove bar ${i + 1}`} onClick={() => setStock1(stock1.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <p className="t-hint">Qty 0 = unlimited</p>
            <div><Btn small onClick={() => setStock1([...stock1, { l: 47, q: 0 }])}>+ Add length</Btn></div>
            <h4 className="k-label">Parts</h4>
            <Picker title="Import from Production" hint="Tube and shaft parts still to make" items={linear.map((p) => ({ id: p._id, label: `${p.partName} · ${f3(p.length)} · ${p.quantity} needed`, part: p }))} onAdd={(picked) => { setParts1([...parts1, ...picked.map((x) => ({ n: x.part.partName, l: x.part.length, q: x.part.quantity }))]); setLast1(null); }} />
            {parts1.map((p, i) => (
              <div className="prod__optrow" key={i}>
                <span className="prod__sw" style={{ background: "#ffa300" }} />
                <input className="k-input" aria-label={`Part ${i + 1} name`} value={p.n} onChange={(e) => setParts1(parts1.map((x, j) => (j === i ? { ...x, n: e.target.value } : x)))} />
                <Num label={`Part ${i + 1} length`} value={p.l} onChange={(l) => setParts1(parts1.map((x, j) => (j === i ? { ...x, l } : x)))} /> ×
                <Num label={`Part ${i + 1} quantity`} value={p.q} width="5rem" onChange={(q) => setParts1(parts1.map((x, j) => (j === i ? { ...x, q } : x)))} />
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label={`Remove part ${i + 1}`} onClick={() => setParts1(parts1.filter((_, j) => j !== i))}>✕</button>
              </div>
            ))}
            <div><Btn small onClick={() => setParts1([...parts1, { n: `Part ${parts1.length + 1}`, l: 12, q: 1 }])}>+ Add part</Btn></div>
            <div className="prod__buttons">
              <Btn kind="primary" onClick={optimize}>Optimize cuts</Btn>
              {last1 && <Btn onClick={() => void exportBarsPdf(last1.R, last1.k, last1.u)}>Export PDF</Btn>}
            </div>
          </section>
          <div className="prod__opt-out">{last1 ? <BarOutput R={last1.R} k={last1.k} u={last1.u} rm={rm} /> : <div className="k-box k-form t-muted">Add stock lengths and parts, then press “Optimize cuts”.</div>}</div>
        </div>
      )}
    </div>
  );
}

/** The 2D result: the numbers, then each sheet drawn with its cuts (red, numbered) and the cut order. */
function NestOutput({ last, unit, show }: { last: NestResult; unit: string; show: { ord: boolean; len: boolean; part: boolean } }) {
  const { r, k, pairs } = last;
  let pa = 0;
  r.sheets.forEach((s) => s.placed.forEach((p) => (pa += p.w * p.h)));
  const sa = r.sheets.reduce((a, s) => a + s.w * s.h, 0);
  return (
    <>
      <div className="k-box k-form">
        <div className="prod__stat">
          <div><b>{r.sheets.length}</b>sheets used</div>
          <div><b>{sa ? ((pa / sa) * 100).toFixed(1) : 0}%</b>utilization (part boxes)</div>
          <div><b>{pairs}</b>interlocked pairs</div>
          <div><b>{r.left.length}</b>unplaced</div>
        </div>
        {r.left.length > 0 && <div className="prod__warn">Some parts didn’t fit: {[...new Set(r.left.map((i) => i.p.name))].join(", ")}. Add stock or more sheets.</div>}
      </div>
      {r.sheets.map((s, si) => {
        const sw = Math.max(s.w, s.h) / 400, fs = Math.max(s.w, s.h) / 40, m = fs * 2.2;
        const halo = { stroke: "var(--color-surface)", strokeWidth: fs * 0.15, paintOrder: "stroke" } as const;
        return (
          <div className="k-box k-form" key={si}>
            <h3>Sheet {si + 1} — {s.w} × {s.h} {unit} · {s.placed.length} parts</h3>
            <svg className="prod__sheet" viewBox={`${-m} ${-m} ${s.w + m * 1.3} ${s.h + m * 1.3}`} role="img" aria-label={`Sheet ${si + 1} layout`}>
              <g transform={`translate(0,${s.h}) scale(1,-1)`}>
                <rect width={s.w} height={s.h} fill="#22222a" stroke="#c5c6cd" strokeWidth={sw} />
                {s.placed.map((pl, i) => {
                  const P = pl.it.p, c = COL[pl.it.pi % 8];
                  const path = (polys: [number, number][][], color: string) => polys.map((poly) => "M" + poly.map(([x, y]) => `${(pl.x + (pl.r ? P.h - y : x)).toFixed(3)} ${(pl.y + (pl.r ? x : y)).toFixed(3)}`).join("L")).join("");
                  return (
                    <g key={i}>
                      {P.groups ? P.groups.map((G, gi) => <path key={gi} d={path(G.polys, COL[G.pi % 8])} fill="none" stroke={COL[G.pi % 8]} strokeWidth={sw * 1.6} strokeLinejoin="round" />) : null}
                      <rect x={pl.x} y={pl.y} width={pl.w} height={pl.h} fill={c} fillOpacity=".12" stroke={c} strokeOpacity=".4" strokeDasharray={sw * 4} strokeWidth={sw} />
                      {P.polys.length > 0 && <path d={path(P.polys, c)} fill="none" stroke={c} strokeWidth={sw * 1.6} strokeLinejoin="round" />}
                    </g>
                  );
                })}
              </g>
              {s.placed.map((pl, i) => {
                const t = `${+pl.w.toFixed(2)}×${+pl.h.toFixed(2)}`, f = Math.min(fs, pl.w / (t.length * 0.58), pl.h / 1.6);
                return show.part && f > fs * 0.3 ? <text key={i} x={pl.x + pl.w / 2} y={s.h - pl.y - pl.h / 2} fontSize={f} textAnchor="middle" dominantBaseline="middle" fill="#fff">{t}</text> : null;
              })}
              {s.cuts.map((c, ci) => {
                const h = c.o === "h", x1 = h ? c.x0 : c.pos - k / 2, x2 = h ? c.x0 + c.len : x1, Y1 = h ? s.h - (c.pos - k / 2) : s.h - c.y0, Y2 = h ? Y1 : s.h - (c.y0 + c.len);
                return (
                  <g key={ci}>
                    <line x1={x1} y1={Y1} x2={x2} y2={Y2} stroke="#dc2626" strokeWidth={Math.max(sw * 1.2, k)} strokeOpacity=".75" />
                    {show.ord && (
                      <>
                        <circle cx={h ? x1 + fs * 0.55 : x1} cy={h ? Y1 : Y1 - fs * 0.55} r={fs * 0.5} fill="#dc2626" />
                        <text x={h ? x1 + fs * 0.55 : x1} y={h ? Y1 : Y1 - fs * 0.55} textAnchor="middle" dominantBaseline="central" fontSize={fs * 0.6} fontWeight="700" fill="#fff">{ci + 1}</text>
                      </>
                    )}
                    {show.len && c.len > fs * 3 && (h
                      ? <text x={(x1 + x2) / 2} y={Y1 - fs * 0.35} textAnchor="middle" fontSize={fs * 0.9} fontWeight="600" fill="#eab308" {...halo}>{f3(c.len)}</text>
                      : <text x={x1 + fs * 0.4} y={(Y1 + Y2) / 2} dominantBaseline="middle" fontSize={fs * 0.9} fontWeight="600" fill="#eab308" {...halo}>{f3(c.len)}</text>)}
                  </g>
                );
              })}
              <g stroke="#c5c6cd" strokeWidth={sw} fill="#c5c6cd" fontSize={fs}>
                <path fill="none" d={`M0 ${-m * 0.45}H${s.w}M0 ${-m * 0.65}V${-m * 0.25}M${s.w} ${-m * 0.65}V${-m * 0.25}M${-m * 0.45} 0V${s.h}M${-m * 0.65} 0H${-m * 0.25}M${-m * 0.65} ${s.h}H${-m * 0.25}`} />
                <text stroke="none" x={s.w / 2} y={-m * 0.6} textAnchor="middle">{s.w} {unit}</text>
                <text stroke="none" transform={`translate(${-m * 0.6} ${s.h / 2}) rotate(-90)`} textAnchor="middle">{s.h} {unit}</text>
              </g>
            </svg>
            <details open>
              <summary className="t-muted">Cut order — {s.cuts.length} cuts (red lines numbered)</summary>
              <ol className="t-muted">{s.cuts.map((c, i) => <li key={i}>{c.o === "h" ? "Horizontal" : "Vertical"} - {f3(c.len)} {unit}</li>)}</ol>
            </details>
          </div>
        );
      })}
    </>
  );
}

const SEG_COLOR: Record<BarSeg["type"], string> = { p: "#ffa300", k: "#ffffff", reusable: "#69db7c", scrap: "url(#scrapHatch)" };

/** The 1D result: the numbers, then each bar drawn with its parts, kerf and leftover. */
function BarOutput({ R, k, u, rm }: { R: BarResult; k: number; u: string; rm: number }) {
  return (
    <>
      <div className="k-box k-form">
        <div className="prod__stat">
          <div><b>{R.placed}/{R.nparts}</b>parts placed</div>
          <div><b>{R.bars.length}</b>bars</div>
          <div><b>{R.waste}%</b>waste (scrap)</div>
          <div><b>{R.cuts}</b>cuts</div>
          <div><b>{f3(R.reus)}</b>reusable {u}</div>
        </div>
        <div className="t-muted">Kerf {k} {u}. Leftover of {rm} {u} or more counts as reusable.</div>
        {R.unplaced.length > 0 && <div className="prod__warn">Didn’t fit any stock: {[...new Set(R.unplaced.map((i) => `${i.n} (${i.l})`))].join(", ")}</div>}
        <div className="prod__legend"><i style={{ background: "#ffa300" }} />Part <i style={{ background: "#fff" }} />Kerf <i style={{ background: "#69db7c" }} />Reusable <i className="prod__hatch" />Scrap</div>
      </div>
      {R.bars.map((b, bi) => {
        const sx = 1000 / R.maxLen;
        return (
          <div className="k-box k-form" key={bi}>
            <h3>Bar {bi + 1} · {f3(b.len)} {u}</h3>
            <svg viewBox="-1 -1 1002 42" style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`Bar ${bi + 1}`}>
              <defs><pattern id="scrapHatch" width="12" height="12" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#dc2626" /><rect width="6" height="12" fill="#000" /></pattern></defs>
              {b.segs.map((s, i) => {
                const x = s.x * sx, w = Math.max(s.type === "k" ? 1.5 : 1, s.w * sx);
                return (
                  <g key={i}>
                    <rect x={x} y={0} width={w} height={40} fill={s.type === "p" ? s.c : SEG_COLOR[s.type]} fillOpacity={s.type === "p" ? 0.9 : s.type === "reusable" ? 0.55 : 1} />
                    {s.type === "p" && w > 70 && (<><text x={x + w / 2} y={17} textAnchor="middle" fontSize={13} fill="#000">{s.t}</text><text x={x + w / 2} y={33} textAnchor="middle" fontSize={12} fill="#000">{f3(s.l!)}</text></>)}
                    {s.type === "p" && w <= 70 && w > 34 && <text x={x + w / 2} y={25} textAnchor="middle" fontSize={12} fill="#000">{f3(s.l!)}</text>}
                    {(s.type === "reusable" || s.type === "scrap") && w > 40 && <text x={x + w / 2} y={25} textAnchor="middle" fontSize={12} fill={s.type === "reusable" ? "#fff" : "#fff"} stroke={s.type === "reusable" ? "" : "#000"} strokeWidth={2.5} paintOrder="stroke">{f3(s.w)}</text>}
                  </g>
                );
              })}
              <rect x={0} y={0} width={b.len * sx} height={40} fill="none" stroke="#c5c6cd" />
            </svg>
            <div className="t-muted">
              {b.items.map((it, j) => <div key={j}>{it.cut ? `Cut ${j + 1}` : `Part ${j + 1}`}: <b>{it.n}</b> → {f3(it.l)} {u} {it.cut ? `(cut at ${f3(it.at)})` : "(end of bar)"}</div>)}
              <div>Leftover: {b.kind === "none" ? "none" : `${b.kind} ${f3(b.left)} ${u}`}</div>
            </div>
          </div>
        );
      })}
    </>
  );
}
