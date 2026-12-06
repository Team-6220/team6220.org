// Manufacturing > Cut optimizer: the planner's engine on its own. Type stock and parts, get a layout and a cut list.
// Nothing is saved and Inventory isn't touched, so it is for quick questions ("will these fit on one sheet?").
import { useEffect, useState, type ClipboardEvent } from "react";
import { cutting, type Part } from "@team6220/data";
import { dxfSize, formatInches, planLinear, planSheets, rect, stockExtra, roundUpToEighth, type LinearPlan, type SheetPlan, type SheetPart, type Stock } from "@team6220/cut-engine";
import { Btn, Field, Fields, Note, Tabs, Toggle } from "@team6220/ui";
import { PieceDrawing } from "./PieceDrawing";

type Mode = "sheets" | "tubes";
type Row = Record<string, string>;

const EXTRAS: { label: string; value: number }[] = [
  { label: "No extra (exact sizes)", value: 0 },
  { label: 'Hand cut: +1/4"', value: stockExtra("handmade", 0) },
  { label: 'Shapeoko, thin stock: +1"', value: stockExtra("shapeoko", 0.125) },
  { label: 'Shapeoko, 1/4" and thicker: +3/4"', value: stockExtra("shapeoko", 0.25) },
];

/** "Choose from Inventory" / "Import from Production": a checklist whose ticked items become table rows. */
function Picker({ title, hint, items, onAdd }: { title: string; hint: string; items: { id: string; label: string; row: Row }[]; onAdd: (rows: Row[]) => void }) {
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
      <button type="button" className="k-btn k-btn--quiet k-btn--small" disabled={!ticked.length} onClick={() => { onAdd(items.filter((i) => ticked.includes(i.id)).map((i) => i.row)); setTicked([]); }}>Add selected</button>
    </details>
  );
}

/** An editable table of rows. Pasting rows copied from a spreadsheet (Ctrl+V on the table) fills it in. */
function Rows({ columns, rows, onChange, blank }: { columns: [string, string][]; rows: Row[]; onChange: (rows: Row[]) => void; blank: Row }) {
  function paste(event: ClipboardEvent) {
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text.includes("\t") && !text.includes("\n")) return; // one cell: let the field take it
    event.preventDefault();
    const pasted = text.split(/\r?\n/).filter((l) => l.trim()).map((line) => {
      const cells = line.split("\t");
      return Object.fromEntries(columns.map(([key], i) => [key, (cells[i] ?? "").trim()]));
    });
    onChange([...rows.filter((r) => Object.values(r).some((v) => v && v !== blank.quantity)), ...pasted]);
  }
  return (
    <>
      <table className="t-table prod__rows" onPaste={paste}>
        <thead>
          <tr>{columns.map(([key, label]) => <th key={key}>{label}</th>)}<th aria-label="Remove" /></tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i}>
              {columns.map(([key, label]) => (
                <td key={key}>
                  <input className="k-input" aria-label={`${label} ${i + 1}`} value={row[key] ?? ""} inputMode={key === "name" ? undefined : "decimal"}
                    onChange={(e) => onChange(rows.map((r, j) => (j === i ? { ...r, [key]: e.target.value } : r)))} />
                </td>
              ))}
              <td>
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label="Remove row" onClick={() => onChange(rows.length > 1 ? rows.filter((_, j) => j !== i) : [{ ...blank }])}>×</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Btn small onClick={() => onChange([...rows, { ...blank }])}>Add a row</Btn>
      <p className="t-hint">Tip: copy rows from a spreadsheet and press Ctrl+V on this table.</p>
    </>
  );
}

const num = (v: string | undefined) => Number(String(v ?? "").replace(/[",\s]|in$/g, ""));
const count = (v: string | undefined) => Math.max(0, Math.min(200, Math.floor(num(v)) || 0));

type Units = "in" | "mm";

export function CutOptimizer({ parts = [] }: { parts?: Part[] }) {
  const [mode, setMode] = useState<Mode>("sheets");
  const [units, setUnits] = useState<Units>("in");
  const [kerf, setKerf] = useState("0.125");
  const [dxfScale, setDxfScale] = useState("1");
  const [rotation, setRotation] = useState(true);
  const [showOrder, setShowOrder] = useState(true);
  const [showLengths, setShowLengths] = useState(true);
  const [showSizes, setShowSizes] = useState(true);
  const [leftoverMin, setLeftoverMin] = useState("12");
  const [sheetStock, setSheetStock] = useState<Row[]>([{ length: "48", width: "24", quantity: "1" }]);
  const [sheetParts, setSheetParts] = useState<Row[]>([{ name: "", length: "", width: "", quantity: "1" }]);
  const [extra, setExtra] = useState(0);
  const [tubeStock, setTubeStock] = useState<Row[]>([{ length: "72", quantity: "2" }]);
  const [tubeParts, setTubeParts] = useState<Row[]>([{ name: "", length: "", quantity: "1" }]);
  const [sheetPlan, setSheetPlan] = useState<SheetPlan<Stock, SheetPart & { size: string; cutLength: number }> | null>(null);
  const [tubePlan, setTubePlan] = useState<LinearPlan | null>(null);
  const [dxfMessage, setDxfMessage] = useState("");
  // What Inventory has (read once; the optimizer still works by hand when it can't be read).
  const [sheetPieces, setSheetPieces] = useState<cutting.StockPiece[]>([]);
  const [barPieces, setBarPieces] = useState<cutting.LinearPiece[]>([]);
  useEffect(() => {
    cutting.load().then((l) => setSheetPieces(l.pieces), () => undefined);
    cutting.linearPieces().then(setBarPieces, () => undefined);
  }, []);
  const open = parts.filter((p) => ["pending-setup", "open", "paused"].includes(p.status) && p.method !== "print");
  const flatParts = open.filter((p) => p.length > 0 && p.width > 0);
  const linearParts = open.filter((p) => p.length > 0 && !(p.width > 0) && /tube|shaft|angle/i.test(p.material));

  // Everything typed is in the chosen units; the engine works in inches.
  const perUnit = units === "mm" ? 1 / 25.4 : 1;
  const inches = (v: string | undefined) => num(v) * perUnit;
  const show = (x: number) => (units === "mm" ? `${Math.round(x * 254) / 10} mm` : formatInches(x));
  const fromInches = (x: number) => String(Math.round((units === "mm" ? x * 25.4 : x) * 1000) / 1000);
  const changeUnits = (next: Units) => {
    // Convert what is typed so the same sizes stay the same sizes.
    const k = next === units ? 1 : next === "mm" ? 25.4 : 1 / 25.4;
    const conv = (rows: Row[], keys: string[]) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([key, v]) => [key, keys.includes(key) && v ? String(Math.round(num(v) * k * 1000) / 1000) : v])));
    setSheetStock(conv(sheetStock, ["length", "width"]));
    setSheetParts(conv(sheetParts, ["length", "width"]));
    setTubeStock(conv(tubeStock, ["length"]));
    setTubeParts(conv(tubeParts, ["length"]));
    setKerf(String(Math.round(num(kerf) * k * 1000) / 1000));
    setLeftoverMin(String(Math.round(num(leftoverMin) * k * 100) / 100));
    setUnits(next);
    setSheetPlan(null);
    setTubePlan(null);
  };
  const addTo = (set: (rows: Row[]) => void, current: Row[], blank: Row) => (rows: Row[]) => set([...current.filter((r) => Object.values(r).some((v) => v && v !== blank.quantity)), ...rows]);

  async function loadDxf(files: FileList | null) {
    if (!files?.length) return;
    const added: Row[] = [];
    const problems: string[] = [];
    for (const file of Array.from(files)) {
      const size = dxfSize(await file.text());
      if (!size) { problems.push(file.name); continue; }
      const scale = Number(dxfScale) || 1;
      added.push({ name: file.name.replace(/\.dxf$/i, ""), length: fromInchesRaw(size.w * scale), width: fromInchesRaw(size.h * scale), quantity: "1" });
    }
    setDxfMessage(problems.length ? `Couldn't read a drawing in: ${problems.join(", ")}.` : `Added ${added.length} drawing${added.length === 1 ? "" : "s"}. Check the sizes: they are read in ${units} times the DXF scale.`);
    if (added.length) addTo(setSheetParts, sheetParts, { quantity: "1" })(added);
  }
  /** A DXF has no units of its own: its numbers are taken as the units chosen here (times the scale). */
  const fromInchesRaw = (x: number) => String(Math.round(x * 1000) / 1000);

  function planTheSheets() {
    const k = inches(kerf) || 0;
    const stocks: Stock[] = sheetStock.flatMap((r, i) =>
      Array.from({ length: count(r.quantity) }, (_, copy) => ({ id: `${show(inches(r.length))} × ${show(inches(r.width))} #${i + 1}`, copy, points: rect(0, 0, inches(r.length), inches(r.width)) })),
    ).filter((st) => st.points[2][0] > 0 && st.points[2][1] > 0);
    const wanted = sheetParts.flatMap((r, i) =>
      Array.from({ length: count(r.quantity) }, (_, c) => {
        const a = inches(r.length), b = inches(r.width);
        const long = Math.max(a, b), short = Math.min(a, b);
        return {
          key: `${i}#${c}`,
          name: `${r.name || `Part ${i + 1}`}${count(r.quantity) > 1 ? ` ${c + 1}` : ""}`,
          // The saw blade takes a strip between parts, so each part is planned a blade width bigger.
          w: roundUpToEighth((rotation ? long : a) + extra + k),
          h: roundUpToEighth((rotation ? short : b) + extra + k),
          rotate: rotation,
          size: `${show(a)} × ${show(b)}`,
          cutLength: 2 * (a + b),
        };
      }).filter(() => inches(r.length) > 0 && inches(r.width) > 0),
    );
    setSheetPlan(planSheets(stocks, wanted));
  }

  function planTheTubes() {
    setTubePlan(
      planLinear(
        tubeStock.map((r, i) => ({ id: `${show(inches(r.length))} #${i + 1}`, length: inches(r.length), quantity: count(r.quantity) })).filter((st) => st.length > 0),
        tubeParts.flatMap((r, i) =>
          Array.from({ length: count(r.quantity) }, (_, c) => ({ key: `${i}#${c}`, name: `${r.name || `Cut ${i + 1}`}${count(r.quantity) > 1 ? ` ${c + 1}` : ""}`, length: inches(r.length) })).filter((p) => p.length > 0),
        ),
        { kerf: inches(kerf) || 0 },
      ),
    );
  }

  const usedSheets = sheetPlan ? [...new Set(sheetPlan.placed.map((p) => p.stock))] : [];
  const sheetUse = sheetPlan && usedSheets.length
    ? Math.round((sheetPlan.placed.reduce((acc, p) => acc + p.part.w * p.part.h, 0) / usedSheets.reduce((acc, st) => acc + st.points[2][0] * st.points[2][1], 0)) * 100)
    : 0;
  // Cut order: from the first corner of each sheet, in the order the engine placed them.
  const orderOf = new Map((sheetPlan?.placed ?? []).map((p, i) => [p.part.key, i + 1]));
  const label = (p: { part: SheetPart & { size: string } }) => [showOrder && `${orderOf.get(p.part.key)}.`, p.part.name, showSizes && p.part.size].filter(Boolean).join(" ");

  return (
    <div className="prod__planner">
      <Tabs items={[{ id: "sheets", label: "2D Sheets" }, { id: "tubes", label: "1D Bars" }]} value={mode} onChange={(m) => setMode(m as Mode)} />
      <section className="t-panel prod__no-print">
        <h3>{mode === "sheets" ? "2D Sheet Optimizer" : "1D Bar Optimizer"}</h3>
        <p className="t-muted">{mode === "sheets" ? "Nests parts by their bounding boxes on sheets, with blade width and 90° rotation." : "Fits cuts into stock lengths, longest first, and shows the leftovers worth keeping."}</p>
        <Fields cols={3}>
          <Field label="Units">
            <select className="k-input" value={units} onChange={(e) => changeUnits(e.target.value as Units)}><option value="in">in</option><option value="mm">mm</option></select>
          </Field>
          <Field label={`Kerf (${units})`}><input className="k-input" inputMode="decimal" value={kerf} onChange={(e) => setKerf(e.target.value)} /></Field>
          {mode === "sheets" ? (
            <Field label="DXF scale" hint="A drawing's numbers times this."><input className="k-input" inputMode="decimal" value={dxfScale} onChange={(e) => setDxfScale(e.target.value)} /></Field>
          ) : (
            <Field label={`Reusable leftover ≥ (${units})`}><input className="k-input" inputMode="decimal" value={leftoverMin} onChange={(e) => setLeftoverMin(e.target.value)} /></Field>
          )}
        </Fields>
        {mode === "sheets" && (
          <div className="prod__filters">
            <Toggle label="Allow 90° rotation" checked={rotation} onChange={setRotation} />
            <Toggle label="Show cut order" checked={showOrder} onChange={setShowOrder} />
            <Toggle label="Show cut lengths" checked={showLengths} onChange={setShowLengths} />
            <Toggle label="Show part sizes" checked={showSizes} onChange={setShowSizes} />
          </div>
        )}

        {mode === "sheets" ? (
          <>
            <h3>Stock sheets</h3>
            <Picker title="Choose from Inventory" hint="Raw materials in stock" items={sheetPieces.map((p) => { const [, , c] = p.points; return { id: p.id, label: `${p.material} ${formatInches(p.thicknessIn)} · ${show(c[0])} × ${show(c[1])} · ${p.quantity} in stock`, row: { length: fromInches(c[0]), width: fromInches(c[1]), quantity: String(p.quantity) } }; })} onAdd={addTo(setSheetStock, sheetStock, { quantity: "1" })} />
            <Rows columns={[["length", `Length (${units})`], ["width", `Width (${units})`], ["quantity", "How many"]]} rows={sheetStock} onChange={setSheetStock} blank={{ length: "", width: "", quantity: "1" }} />
            <h3>Parts</h3>
            <Picker title="Import from Production" hint="Flat parts still to make" items={flatParts.map((p) => ({ id: p._id, label: `${p.partName} · ${show(p.length)} × ${show(p.width)} · ${p.quantity} needed`, row: { name: p.partName, length: fromInches(p.length), width: fromInches(p.width), quantity: String(p.quantity) } }))} onAdd={addTo(setSheetParts, sheetParts, { quantity: "1" })} />
            <Rows columns={[["name", "Name"], ["length", `Length (${units})`], ["width", `Width (${units})`], ["quantity", "Qty"]]} rows={sheetParts} onChange={setSheetParts} blank={{ name: "", length: "", width: "", quantity: "1" }} />
            <Field label="Drop DXF files or click to import" hint="The box around each drawing becomes a part.">
              <input className="k-input" type="file" accept=".dxf" multiple onChange={(e) => { void loadDxf(e.target.files); e.target.value = ""; }} />
            </Field>
            {dxfMessage && <p className="t-hint" role="status">{dxfMessage}</p>}
            <Field label="Extra stock around each part">
              <select className="k-input" value={extra} onChange={(e) => setExtra(Number(e.target.value))}>
                {EXTRAS.map((x) => <option key={x.label} value={x.value}>{x.label}</option>)}
              </select>
            </Field>
            <div className="prod__buttons"><Btn kind="primary" onClick={planTheSheets}>Nest parts</Btn></div>
          </>
        ) : (
          <>
            <h3>Stock bars</h3>
            <Picker title="Choose from Inventory" hint="Tube and shaft in stock" items={barPieces.map((p) => ({ id: p.id, label: `${p.material}${p.description ? ` ${p.description}` : ""} · ${show(p.length)} · ${p.quantity} in stock`, row: { length: fromInches(p.length), quantity: String(p.quantity) } }))} onAdd={addTo(setTubeStock, tubeStock, { quantity: "1" })} />
            <Rows columns={[["length", `Length (${units})`], ["quantity", "Qty (0 = unlimited)"]]} rows={tubeStock} onChange={setTubeStock} blank={{ length: "", quantity: "1" }} />
            <h3>Parts</h3>
            <Picker title="Import from Production" hint="Tube and shaft parts still to make" items={linearParts.map((p) => ({ id: p._id, label: `${p.partName} · ${show(p.length)} · ${p.quantity} needed`, row: { name: p.partName, length: fromInches(p.length), quantity: String(p.quantity) } }))} onAdd={addTo(setTubeParts, tubeParts, { quantity: "1" })} />
            <Rows columns={[["name", "Name"], ["length", `Length (${units})`], ["quantity", "Qty"]]} rows={tubeParts} onChange={setTubeParts} blank={{ name: "", length: "", quantity: "1" }} />
            <div className="prod__buttons"><Btn kind="primary" onClick={planTheTubes}>Optimize cuts</Btn></div>
          </>
        )}
      </section>

      {mode === "sheets" && !sheetPlan && <Note tone="blue">Add stock, import DXF parts, then press "Nest parts".</Note>}
      {mode === "tubes" && !tubePlan && <Note tone="blue">Add stock lengths and parts, then press "Optimize cuts".</Note>}

      {mode === "sheets" && sheetPlan && (
        <section className="t-panel prod__results">
          <h3>{sheetPlan.placed.length} parts on {usedSheets.length} sheet{usedSheets.length === 1 ? "" : "s"} ({sheetUse}% of those sheets used)</h3>
          {sheetPlan.unplaced.length > 0 && <p className="t-status t-status--warn">Didn't fit: {sheetPlan.unplaced.map((p) => p.name).join(", ")}.</p>}
          <div className="prod__pieces">
            {usedSheets.map((stock) => (
              <PieceDrawing key={`${stock.id}-${stock.copy}`} points={stock.points} title={`${stock.id.replace(/ #\d+$/, "")} sheet ${stock.copy + 1}`}
                parts={sheetPlan.placed.filter((p) => p.stock === stock).map((p) => ({ placement: p.placement, label: label(p), kind: "new" as const }))} />
            ))}
          </div>
          <table className="t-table prod__cutlist">
            <thead><tr>{showOrder && <th>Cut</th>}<th>Part</th>{showSizes && <th>Size</th>}{showLengths && <th>Cut length</th>}<th>From</th></tr></thead>
            <tbody>
              {sheetPlan.placed.map((p) => (
                <tr key={p.part.key}>
                  {showOrder && <td>{orderOf.get(p.part.key)}</td>}
                  <td>{p.part.name}</td>
                  {showSizes && <td>{p.part.size}</td>}
                  {showLengths && <td>{show(p.part.cutLength)}</td>}
                  <td>{p.stock.id.replace(/ #\d+$/, "")} sheet {p.stock.copy + 1}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="prod__no-print"><Btn onClick={() => window.print()}>Export PDF</Btn></div>
        </section>
      )}

      {mode === "tubes" && tubePlan && (
        <section className="t-panel prod__results">
          <h3>{tubePlan.bars.length} bar{tubePlan.bars.length === 1 ? "" : "s"} used, {tubePlan.used ? Math.round((tubePlan.parts / tubePlan.used) * 100) : 0}% of it ends up in parts</h3>
          {tubePlan.unplaced.length > 0 && <p className="t-status t-status--warn">Longer than any stock, or not enough stock: {tubePlan.unplaced.map((p) => p.name).join(", ")}.</p>}
          {tubePlan.bars.map((bar, i) => (
            <figure key={i} className="prod__bar">
              <figcaption>
                {bar.stock.id.replace(/ #\d+$/, "")} bar {i + 1}: leftover {show(bar.leftover)}
                {bar.leftover >= inches(leftoverMin) && inches(leftoverMin) > 0 && <strong> (worth keeping)</strong>}
              </figcaption>
              <svg viewBox={`0 0 ${bar.stock.length} 3`} preserveAspectRatio="none" role="img" aria-label={`Bar ${i + 1}`}>
                <rect x={0} y={0.5} width={bar.stock.length} height={2} className="prod__piece-stock" />
                {bar.cuts.map((c, j) => <rect key={j} x={c.at} y={0.5} width={c.part.length} height={2} className="prod__bar-cut" />)}
              </svg>
              <ol className="prod__bar-list">
                {bar.cuts.map((c, j) => <li key={j}>{c.part.name}: {show(c.part.length)}, starting at {show(c.at)} from the end</li>)}
              </ol>
            </figure>
          ))}
          <div className="prod__no-print"><Btn onClick={() => window.print()}>Export PDF</Btn></div>
        </section>
      )}
    </div>
  );
}
