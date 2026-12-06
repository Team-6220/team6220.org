// Manufacturing > Cut optimizer: quick layouts for anything. Nothing is saved and Inventory isn't touched.
// This is the design's optimizer, ported as it is: its markup and stylesheet (the .cutopt rules in production.css), and its engine
// (packages/cut-engine: nest.ts, bars.ts, dxf.ts; optimizerPdf.ts for the PDF). 2D sheets nest real DXF outlines (with an interlock option)
// and number every cut; 1D bars cut tube and shaft. "Choose from Inventory" and "Import from Production" read the real data.
import { useEffect, useRef, useState, type ReactNode } from "react";
import { cutting, type Part } from "@team6220/data";
import { formatInches, nestSheets, optimizeBars, parseDXF, partFromPolys, rectPart, type BarResult, type BarSeg, type NestResult, type OptPart, type OptStock } from "@team6220/cut-engine";
import { COL, exportBarsPdf, exportNestPdf } from "./optimizerPdf";

const f3 = (v: number) => +(+v).toFixed(3);
const NOFONT = { fontFamily: "Jura, 'Segoe UI', system-ui, sans-serif" };

/** A number box with the design's little ▲▼ steppers. */
function Num({ value, onChange, label, step = "any", style, min = 0 }: { value: number; onChange: (n: number) => void; label: string; step?: string; style?: React.CSSProperties; min?: number }) {
  const input = useRef<HTMLInputElement>(null);
  const bump = (d: number) => { if (!input.current) return; d > 0 ? input.current.stepUp() : input.current.stepDown(); onChange(+input.current.value); };
  return (
    <>
      <input ref={input} type="number" min={min} step={step} aria-label={label} style={style} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(+e.target.value)} />
      <span className="stp">
        <button type="button" tabIndex={-1} aria-label={`${label} up`} onClick={() => bump(1)}>▲</button>
        <button type="button" tabIndex={-1} aria-label={`${label} down`} onClick={() => bump(-1)}>▼</button>
      </span>
    </>
  );
}

/** The design's "Choose from Inventory" / "Import from Production": a button that opens a checklist and adds what is ticked. */
function Pick<T extends { id: string; label: string }>({ title, hint, items, onAdd }: { title: string; hint: string; items: T[]; onAdd: (picked: T[]) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  const details = useRef<HTMLDetailsElement>(null);
  return (
    <details className="pick" ref={details}>
      <summary>{title}</summary>
      <div className="pick-panel">
        <div className="mut" style={{ marginBottom: 6 }}>{hint}</div>
        {items.length === 0 && <div className="mut">Nothing to choose from.</div>}
        {items.map((item) => (
          <label className="row" style={{ flexWrap: "nowrap", cursor: "pointer" }} key={item.id}>
            <input type="checkbox" style={{ ...NOFONT, width: "auto" }} checked={ticked.includes(item.id)} onChange={() => setTicked(ticked.includes(item.id) ? ticked.filter((t) => t !== item.id) : [...ticked, item.id])} />
            <span style={{ flex: 1 }}>{item.label}</span>
          </label>
        ))}
        <button type="button" style={{ ...NOFONT, width: "100%", marginTop: 6 }} onClick={() => { onAdd(items.filter((i) => ticked.includes(i.id))); setTicked([]); if (details.current) details.current.open = false; }}>Add selected</button>
      </div>
    </details>
  );
}

const Check = ({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) => (
  <label className="row"><input type="checkbox" id={id} checked={checked} style={{ ...NOFONT, width: "auto" }} onChange={(e) => onChange(e.target.checked)} /> {label}</label>
);

export function CutOptimizer({ parts: productionParts = [] }: { parts?: Part[] }) {
  const [tab, setTab] = useState<1 | 2>(2);
  const [unit, setUnit] = useState("in");
  // 2D
  const [kerf, setKerf] = useState(0.125);
  const [scale, setScale] = useState(1);
  const [rot, setRot] = useState(true);
  const [pair, setPair] = useState(true);
  const [tOrd, setTOrd] = useState(true);
  const [tLen, setTLen] = useState(true);
  const [tPart, setTPart] = useState(false);
  const [stocks, setStocks] = useState<OptStock[]>([{ w: 36, h: 36, q: 5 }]);
  const [parts, setParts] = useState<OptPart[]>([]);
  const [rect, setRect] = useState({ w: 24, h: 12, q: 1 });
  const [last, setLast] = useState<NestResult | null>(null);
  const [alertText, setAlertText] = useState("");
  const file = useRef<HTMLInputElement>(null);
  // 1D
  const [k1, setK1] = useState(0.125);
  const [rm, setRm] = useState(12);
  const [stock1, setStock1] = useState([{ l: 47, q: 0 }]);
  const [parts1, setParts1] = useState([{ n: "Part 1", l: 24, q: 4 }, { n: "Part 2", l: 36, q: 2 }]);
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
    for (const f of Array.from(files)) {
      try {
        const polys = parseDXF(await f.text());
        const part = polys.length ? partFromPolys(f.name, polys, scale || 1) : null;
        if (part) added.push(part); else window.alert(`${f.name}: no supported entities found`);
      } catch { window.alert(`${f.name}: could not parse`); }
    }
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
    if (!r) { setAlertText("Add stock and at least one part."); return; }
    setAlertText("");
    setLast(r);
  }
  function optimize() {
    const R = optimizeBars(parts1, stock1, k1 || 0, rm || 0);
    if (!R) { setAlertText("Add stock lengths and parts."); return; }
    setAlertText("");
    setLast1({ R, k: k1 || 0, u: unit });
  }
  const upd = <T,>(list: T[], i: number, change: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...change } : x));
  const show = { ord: tOrd, len: tLen, part: tPart };

  return (
    <div className="cutopt">
      <div className="tabs">
        <button type="button" role="tab" aria-selected={tab === 2} className={tab === 2 ? "on" : ""} onClick={() => setTab(2)}>2D Sheets</button>
        <button type="button" role="tab" aria-selected={tab === 1} className={tab === 1 ? "on" : ""} onClick={() => setTab(1)}>1D Bars</button>
      </div>
      {alertText && <div className="card" role="alert" style={{ color: "var(--ac)" }}>{alertText}</div>}

      {tab === 2 ? (
        <div className="wrap">
          <div>
            <div className="card"><h1>2D Sheet Optimizer</h1><div className="mut">Guillotine (rip-first) nesting with kerf. Part bounding boxes, 90° rotation.</div></div>
            <div className="card"><h2>Settings</h2>
              <div className="row">Units <select aria-label="Units" value={unit} onChange={(e) => setUnit(e.target.value)}><option>in</option><option>mm</option></select>
                Kerf <input type="number" aria-label="Kerf" step="0.0625" value={kerf} onChange={(e) => setKerf(+e.target.value)} />
                DXF scale <input type="number" aria-label="DXF scale" step="0.1" value={scale} onChange={(e) => setScale(+e.target.value)} /></div>
              <Check id="rot" label="Allow 90° rotation" checked={rot} onChange={setRot} />
              <Check id="pair" label="Interlock parts (collision test)" checked={pair} onChange={setPair} />
              <Check id="tOrd" label="Show cut order" checked={tOrd} onChange={setTOrd} />
              <Check id="tLen" label="Show cut lengths" checked={tLen} onChange={setTLen} />
              <Check id="tPart" label="Show part sizes" checked={tPart} onChange={setTPart} />
            </div>
            <div className="card"><h2>Stock sheets</h2>
              <div>
                {stocks.map((s, i) => (
                  <div className="row" key={i}>
                    <Num label={`Sheet ${i + 1} width`} value={s.w} onChange={(w) => setStocks(upd(stocks, i, { w }))} /> ×
                    <Num label={`Sheet ${i + 1} height`} value={s.h} onChange={(h) => setStocks(upd(stocks, i, { h }))} /> qty
                    <Num label={`Sheet ${i + 1} quantity`} value={s.q} style={{ width: 50 }} onChange={(q) => setStocks(upd(stocks, i, { q }))} />
                    <button type="button" className="g" aria-label={`Remove sheet ${i + 1}`} onClick={() => setStocks(stocks.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
              <Pick title="Choose from Inventory" hint="Raw materials in stock" items={sheetPieces.map((p) => ({ id: p.id, label: `${p.material} ${formatInches(p.thicknessIn)} · ${f3(p.points[2][0])} × ${f3(p.points[2][1])} ${unit} · ${p.quantity} in stock`, w: p.points[2][0], h: p.points[2][1], q: p.quantity }))} onAdd={(picked) => { setStocks([...stocks, ...picked.map((p) => ({ w: f3(p.w), h: f3(p.h), q: p.q }))]); setLast(null); }} />
              <button type="button" className="g" onClick={() => setStocks([...stocks, { w: 36, h: 36, q: 1 }])}>+ Add size</button>
            </div>
            <div className="card"><h2>Parts (DXF)</h2>
              <div className="row">W <input type="number" aria-label="Rectangle width" step="1" value={rect.w} onChange={(e) => setRect({ ...rect, w: +e.target.value })} />
                H <input type="number" aria-label="Rectangle height" step="1" value={rect.h} onChange={(e) => setRect({ ...rect, h: +e.target.value })} />
                Qty <input type="number" aria-label="Rectangle quantity" style={{ ...NOFONT, width: 50 }} value={rect.q} onChange={(e) => setRect({ ...rect, q: +e.target.value })} /></div>
              <Pick title="Import from Production" hint="Flat parts still to make" items={flat.map((p) => ({ id: p._id, label: `${p.partName} · ${f3(p.length)} × ${f3(p.width)} ${unit} · ${p.quantity} needed`, part: p }))} onAdd={(picked) => { setParts([...parts, ...picked.map((x) => ({ ...rectPart(x.part.length, x.part.width, x.part.quantity), name: x.part.partName }))]); setLast(null); }} />
              <button type="button" className="g" style={{ ...NOFONT, width: "100%", marginBottom: 10 }} onClick={() => { if (!(rect.w > 0 && rect.h > 0)) { window.alert("Enter a width and height greater than 0."); return; } setParts([...parts, rectPart(rect.w, rect.h, Math.max(1, Math.round(rect.q || 1)))]); setLast(null); }}>+ Add rectangle</button>
              <div className="drop" onClick={() => file.current?.click()} onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void load(e.dataTransfer.files); }}>
                Drop DXF files or click to import
                <input ref={file} type="file" accept=".dxf" multiple hidden aria-label="Import DXF files" onClick={(e) => e.stopPropagation()} onChange={(e) => { if (e.target.files) void load(e.target.files); e.target.value = ""; }} />
              </div>
              <div style={{ marginTop: 10 }}>
                {parts.length === 0 && <div className="mut">No parts yet.</div>}
                {parts.map((p, i) => (
                  <div className="row" key={i}>
                    <span className="sw" style={{ background: COL[i % 8] }} />
                    <span style={{ flex: 1, minWidth: 90 }}>{p.name}<br /><span className="mut">{p.w.toFixed(2)} × {p.h.toFixed(2)}</span></span>
                    qty <Num label={`${p.name} quantity`} value={p.q} style={{ width: 50 }} onChange={(q) => setParts(upd(parts, i, { q }))} />
                    <button type="button" className="g" aria-label={`Remove ${p.name}`} onClick={() => setParts(parts.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
              <button type="button" className="g" onClick={sample}>Load sample parts</button>
            </div>
            <button type="button" style={{ ...NOFONT, width: "100%", padding: 11 }} onClick={nest}>Nest parts</button>
            {last && <button type="button" className="g" style={{ ...NOFONT, width: "100%", padding: 11 }} onClick={() => void exportNestPdf(last, unit, show)}>Export PDF</button>}
          </div>
          <div>{last ? <NestOutput last={last} unit={unit} show={show} /> : <div className="card mut">Add stock, import DXF parts, then press “Nest parts”.</div>}</div>
        </div>
      ) : (
        <div className="wrap">
          <div>
            <div className="card"><h1>1D Bar Optimizer</h1><div className="mut">1D cutting stock with kerf. First-fit decreasing packing, reusable leftover tracking.</div></div>
            <div className="card"><h2>Settings</h2>
              <div className="row">Units <select aria-label="Units" value={unit} onChange={(e) => setUnit(e.target.value)}><option>in</option><option>mm</option></select> Kerf <input type="number" aria-label="Kerf" step="0.0625" value={k1} onChange={(e) => setK1(+e.target.value)} /></div>
              <div className="row">Reusable leftover ≥ <input type="number" aria-label="Reusable leftover" step="1" value={rm} onChange={(e) => setRm(+e.target.value)} /></div>
            </div>
            <div className="card"><h2>Stock bars</h2>
              <div>
                {stock1.map((s, i) => (
                  <div className="row" key={i}>
                    <Num label={`Bar ${i + 1} length`} value={s.l} onChange={(l) => setStock1(upd(stock1, i, { l }))} /> long, qty
                    <Num label={`Bar ${i + 1} quantity`} value={s.q} style={{ width: 50 }} onChange={(q) => setStock1(upd(stock1, i, { q }))} />
                    <button type="button" className="g" aria-label={`Remove bar ${i + 1}`} onClick={() => setStock1(stock1.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
              <Pick title="Choose from Inventory" hint="Tube and shaft in stock" items={barPieces.map((p) => ({ id: p.id, label: `${p.material}${p.description ? ` ${p.description}` : ""} · ${f3(p.length)} ${unit} · ${p.quantity} in stock`, l: p.length, q: p.quantity }))} onAdd={(picked) => { setStock1([...stock1, ...picked.map((p) => ({ l: f3(p.l), q: p.q }))]); setLast1(null); }} />
              <button type="button" className="g" onClick={() => setStock1([...stock1, { l: 96, q: 0 }])}>+ Add length</button>
              <div className="mut" style={{ marginTop: 6 }}>Qty 0 = unlimited</div>
            </div>
            <div className="card"><h2>Parts</h2>
              <div>
                {parts1.map((p, i) => (
                  <div className="part-row" key={i}>
                    <span className="sw" style={{ background: "#ffa300" }} />
                    <input type="text" aria-label={`Part ${i + 1} name`} value={p.n} onChange={(e) => setParts1(upd(parts1, i, { n: e.target.value }))} />
                    <Num label={`Part ${i + 1} length`} value={p.l} onChange={(l) => setParts1(upd(parts1, i, { l }))} />
                    <span className="qty-group">× <Num label={`Part ${i + 1} quantity`} value={p.q} onChange={(q) => setParts1(upd(parts1, i, { q }))} /></span>
                    <button type="button" className="g" aria-label={`Remove part ${i + 1}`} onClick={() => setParts1(parts1.filter((_, j) => j !== i))}>✕</button>
                  </div>
                ))}
              </div>
              <Pick title="Import from Production" hint="Tube and shaft parts still to make" items={linear.map((p) => ({ id: p._id, label: `${p.partName} · ${f3(p.length)} ${unit} · ${p.quantity} needed`, part: p }))} onAdd={(picked) => { setParts1([...parts1, ...picked.map((x) => ({ n: x.part.partName, l: x.part.length, q: x.part.quantity }))]); setLast1(null); }} />
              <button type="button" className="g" onClick={() => setParts1([...parts1, { n: `Part ${parts1.length + 1}`, l: 24, q: 1 }])}>+ Add part</button>
            </div>
            <button type="button" style={{ ...NOFONT, width: "100%", padding: 11 }} onClick={optimize}>Optimize cuts</button>
            {last1 && <button type="button" className="g" style={{ ...NOFONT, width: "100%", padding: 11, marginTop: 8 }} onClick={() => void exportBarsPdf(last1.R, last1.k, last1.u)}>Export PDF</button>}
          </div>
          <div>{last1 ? <BarOutput R={last1.R} k={last1.k} u={last1.u} rm={rm} /> : <div className="card mut">Add stock lengths and parts, then press “Optimize cuts”.</div>}</div>
        </div>
      )}
    </div>
  );
}

/** The 2D result, as the design draws it: the numbers, then each sheet with its cuts (red, numbered) and the cut order. */
function NestOutput({ last, unit, show }: { last: NestResult; unit: string; show: { ord: boolean; len: boolean; part: boolean } }): ReactNode {
  const { r, k, pairs } = last;
  let pa = 0;
  r.sheets.forEach((s) => s.placed.forEach((p) => (pa += p.w * p.h)));
  const sa = r.sheets.reduce((a, s) => a + s.w * s.h, 0);
  return (
    <>
      <div className="card">
        <div className="stat">
          <div><b>{r.sheets.length}</b>sheets used</div>
          <div><b>{sa ? ((pa / sa) * 100).toFixed(1) : 0}%</b>utilization (part boxes)</div>
          <div><b>{pairs}</b>interlocked pairs</div>
          <div><b>{r.left.length}</b>unplaced</div>
        </div>
        {r.left.length > 0 && <div style={{ color: "var(--ac)" }}>Some parts didn’t fit: {[...new Set(r.left.map((i) => i.p.name))].join(", ")}. Add stock or more sheets.</div>}
      </div>
      {r.sheets.map((s, si) => {
        const sw = Math.max(s.w, s.h) / 400, fs = Math.max(s.w, s.h) / 40, m = fs * 2.2;
        const halo = { stroke: "var(--card)", strokeWidth: fs * 0.15, paintOrder: "stroke" } as const;
        const path = (pl: (typeof s.placed)[number], polys: [number, number][][]) => polys.map((poly) => "M" + poly.map(([x, y]) => `${(pl.x + (pl.r ? pl.it.p.h - y : x)).toFixed(3)} ${(pl.y + (pl.r ? x : y)).toFixed(3)}`).join("L")).join("");
        return (
          <div className="card sheet" key={si}>
            <h2>Sheet {si + 1} — {s.w} × {s.h} {unit} · {s.placed.length} parts</h2>
            <svg viewBox={`${-m} ${-m} ${s.w + m * 1.3} ${s.h + m * 1.3}`} role="img" aria-label={`Sheet ${si + 1} layout`}>
              <g transform={`translate(0,${s.h}) scale(1,-1)`}>
                <rect width={s.w} height={s.h} fill="var(--sheet)" stroke="var(--mut)" strokeWidth={sw} />
                {s.placed.map((pl, i) => {
                  const P = pl.it.p, c = COL[pl.it.pi % 8];
                  return (
                    <g key={i}>
                      {P.groups?.map((G, gi) => <path key={gi} d={path(pl, G.polys)} fill="none" stroke={COL[G.pi % 8]} strokeWidth={sw * 1.6} strokeLinejoin="round" />)}
                      <rect x={pl.x} y={pl.y} width={pl.w} height={pl.h} fill={c} fillOpacity=".12" stroke={c} strokeOpacity=".4" strokeDasharray={sw * 4} strokeWidth={sw} />
                      <path d={path(pl, P.polys)} fill="none" stroke={c} strokeWidth={sw * 1.6} strokeLinejoin="round" />
                    </g>
                  );
                })}
              </g>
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
              {s.placed.map((pl, i) => {
                const t = `${+pl.w.toFixed(2)}×${+pl.h.toFixed(2)}`, f = Math.min(fs, pl.w / (t.length * 0.58), pl.h / 1.6);
                return show.part && f > fs * 0.3 ? <text key={i} x={pl.x + pl.w / 2} y={s.h - pl.y - pl.h / 2} fontSize={f} textAnchor="middle" dominantBaseline="middle" fill="var(--tx)">{t}</text> : null;
              })}
              <g stroke="var(--mut)" strokeWidth={sw} fill="var(--mut)" fontSize={fs}>
                <path fill="none" d={`M0 ${-m * 0.45}H${s.w}M0 ${-m * 0.65}V${-m * 0.25}M${s.w} ${-m * 0.65}V${-m * 0.25}M${-m * 0.45} 0V${s.h}M${-m * 0.65} 0H${-m * 0.25}M${-m * 0.65} ${s.h}H${-m * 0.25}`} />
                <text stroke="none" x={s.w / 2} y={-m * 0.6} textAnchor="middle">{s.w} {unit}</text>
                <text stroke="none" transform={`translate(${-m * 0.6} ${s.h / 2}) rotate(-90)`} textAnchor="middle">{s.h} {unit}</text>
              </g>
            </svg>
            <details open style={{ marginTop: 8 }}>
              <summary className="mut">Cut order — {s.cuts.length} cuts (red lines numbered)</summary>
              <ol className="mut" style={{ margin: "6px 0 0", paddingLeft: 20 }}>{s.cuts.map((c, i) => <li key={i}>{c.o === "h" ? "Horizontal" : "Vertical"} - {f3(c.len)} {unit}</li>)}</ol>
            </details>
          </div>
        );
      })}
    </>
  );
}

/** The 1D result, as the design draws it: the numbers, a legend, then each bar with its parts, kerf and leftover. */
function BarOutput({ R, k, u, rm }: { R: BarResult; k: number; u: string; rm: number }): ReactNode {
  const fill = (s: BarSeg) => (s.type === "p" ? s.c : s.type === "k" ? "var(--tx)" : s.type === "reusable" ? "#69db7c" : "url(#scrapHatch)");
  return (
    <>
      <div className="card">
        <div className="stat">
          <div><b>{R.placed}/{R.nparts}</b>parts placed</div>
          <div><b>{R.bars.length}</b>bars</div>
          <div><b>{R.waste}%</b>waste (scrap)</div>
          <div><b>{R.cuts}</b>cuts</div>
          <div><b>{f3(R.reus)}</b>reusable {u}</div>
        </div>
        <div className="mut">Kerf {k} {u}. Leftover of {rm} {u} or more counts as reusable.</div>
        {R.unplaced.length > 0 && <div style={{ color: "var(--ac)", marginTop: 6 }}>Didn’t fit any stock: {[...new Set(R.unplaced.map((i) => `${i.n} (${i.l})`))].join(", ")}</div>}
        <div className="row mut" style={{ margin: "8px 0 0" }}>
          <span className="sw" style={{ background: "#ffa300" }} />Part <span className="sw" style={{ background: "var(--tx)" }} />Kerf <span className="sw" style={{ background: "#69db7c" }} />Reusable{" "}
          <span className="sw" style={{ background: "repeating-linear-gradient(45deg,#dc2626 0 3px,#000 3px 6px)" }} />Scrap
        </div>
      </div>
      {R.bars.map((b, bi) => {
        const sx = 1000 / R.maxLen;
        return (
          <div className="card" key={bi}>
            <h2>Bar {bi + 1} · {f3(b.len)} {u}</h2>
            <svg viewBox="-1 -1 1002 42" style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label={`Bar ${bi + 1}`}>
              <defs><pattern id="scrapHatch" width="12" height="12" patternTransform="rotate(45)" patternUnits="userSpaceOnUse"><rect width="12" height="12" fill="#dc2626" /><rect width="6" height="12" fill="#000" /></pattern></defs>
              {b.segs.map((s, i) => {
                const x = s.x * sx, w = Math.max(s.type === "k" ? 1.5 : 1, s.w * sx);
                return (
                  <g key={i}>
                    <rect x={x} y={0} width={w} height={40} fill={fill(s)} fillOpacity={s.type === "p" ? 0.9 : s.type === "reusable" ? 0.55 : undefined} />
                    {s.type === "p" && w > 70 && (<><text x={x + w / 2} y={17} textAnchor="middle" fontSize={13} fill="#000">{s.t}</text><text x={x + w / 2} y={33} textAnchor="middle" fontSize={12} fill="#000">{f3(s.l!)}</text></>)}
                    {s.type === "p" && w <= 70 && w > 34 && <text x={x + w / 2} y={25} textAnchor="middle" fontSize={12} fill="#000">{f3(s.l!)}</text>}
                    {(s.type === "reusable" || s.type === "scrap") && w > 40 && <text x={x + w / 2} y={25} textAnchor="middle" fontSize={12} fill={s.type === "reusable" ? "var(--tx)" : "#fff"} stroke={s.type === "reusable" ? undefined : "#000"} strokeWidth={s.type === "reusable" ? undefined : 2.5} paintOrder="stroke">{f3(s.w)}</text>}
                  </g>
                );
              })}
              <rect x={0} y={0} width={b.len * sx} height={40} fill="none" stroke="var(--mut)" />
            </svg>
            <div className="mut" style={{ marginTop: 8 }}>
              {b.items.map((it, j) => <div key={j}>{it.cut ? `Cut ${j + 1}` : `Part ${j + 1}`}: <b style={{ color: "var(--tx)" }}>{it.n}</b> → {f3(it.l)} {u} {it.cut ? `(cut at ${f3(it.at)})` : "(end of bar)"}</div>)}
              <div>Leftover: {b.kind === "none" ? "none" : `${b.kind} ${f3(b.left)} ${u}`}</div>
            </div>
          </div>
        );
      })}
    </>
  );
}
