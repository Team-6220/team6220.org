// Manufacturing > Cut planner: works out which Inventory stock each part is cut from, and reserves those spots.
// The geometry is @team6220/cut-engine; the stock and the reservations are Inventory's (cutting in @team6220/data).
import { Fragment, useEffect, useMemo, useState } from "react";
import { cutting, production, type CutPlan, type Part } from "@team6220/data";
import { formatInches, type CutMethod } from "@team6220/cut-engine";
import { PieceDrawing } from "./PieceDrawing";
import { Btn, DataTable } from "@team6220/ui";
import { Message, type ProductionData } from "./shared";

type Loaded = Awaited<ReturnType<typeof cutting.load>>;

/** A part typed straight into the planner. It becomes a Production request when the spots are reserved. */
interface TypedPart {
  name: string;
  length: string;
  width: string;
  quantity: string;
}

/** Offered even when Inventory has none, so a plan can say what to buy. */
const STANDARD_MATERIALS = ["6061 Aluminum", "Polycarbonate"];
const STANDARD_THICKNESSES = [0.0625, 0.125, 0.25];

const EMPTY_ROW: TypedPart = { name: "", length: "", width: "", quantity: "1" };

/** "1/4\"", "0.25", "6mm" -> inches, or null when the text isn't a size. */
function thicknessInches(text: string): number | null {
  const s = text.trim().toLowerCase().replace(/["″]|in(ch(es)?)?$/g, "").trim();
  const mm = s.match(/^(\d+(?:\.\d+)?)\s*mm$/);
  if (mm) return Number(mm[1]) / 25.4;
  const mixed = s.match(/^(?:(\d+)[\s-]+)?(\d+)\s*\/\s*(\d+)$/);
  if (mixed) return Number(mixed[1] ?? 0) + Number(mixed[2]) / Number(mixed[3]);
  return /^\d*\.?\d+$/.test(s) ? Number(s) : null;
}

/** Parts that can be planned here: not finished, not planned yet, cut from sheet with a length and width. */
function plannable(part: Part): boolean {
  return (
    (part.status === "pending-setup" || part.status === "open" || part.status === "paused") &&
    (part.method === "handmade" || part.method === "shapeoko") &&
    part.length > 0 &&
    part.width > 0 &&
    !production.isPlanned(part)
  );
}

export function CutPlanner({ data: app }: { data: ProductionData }) {
  const { parts, run } = app;
  const [data, setData] = useState<Loaded | null>(null); // Inventory's stock
  const [loadError, setLoadError] = useState("");
  // Material and thickness: what Inventory has, plus the usual ones (polycarbonate; 1/16, 1/8, 1/4 in), plus Other with a box.
  const [materialSel, setMaterialSel] = useState("");
  const [otherMaterial, setOtherMaterial] = useState("");
  const [thickSel, setThickSel] = useState("");
  const [otherThicknessText, setOtherThicknessText] = useState("");
  const [method, setMethod] = useState<CutMethod>("shapeoko");
  const [chosen, setChosen] = useState<string[]>([]);
  const [typed, setTyped] = useState<TypedPart[]>([{ ...EMPTY_ROW }]);
  const [plan, setPlan] = useState<CutPlan | null>(null);

  const reload = () =>
    cutting.load().then(
      (loaded) => {
        setData(loaded);
      },
      (err) => setLoadError(err instanceof Error ? err.message : "Inventory's stock couldn't be loaded."),
    );
  useEffect(() => void reload(), []);

  const material = data?.materials.find((m) => m.id === materialSel);
  const materialId = material?.id ?? "";
  const materialName = material?.name ?? (materialSel === "other" ? otherMaterial.trim() : materialSel.replace(/^std:/, ""));
  const thickness = thickSel === "other" ? (thicknessInches(otherThicknessText) ?? 0) : Number(thickSel) || 0;
  // The usual sheet materials and thicknesses are offered even when Inventory has none, so the planner can say what to buy.
  const usualMaterials = STANDARD_MATERIALS.filter((n) => !(data?.materials ?? []).some((m) => m.name.toLowerCase().includes(n.toLowerCase().split(" ").pop()!)));
  const thicknessOptions = [...new Set([...(material?.thicknesses ?? []), ...STANDARD_THICKNESSES])].sort((a, b) => a - b);
  useEffect(() => { if (data && !materialSel) setMaterialSel(data.materials[0]?.id ?? `std:${STANDARD_MATERIALS[0]}`); }, [data, materialSel]);
  useEffect(() => { setThickSel(String((material?.thicknesses[0] ?? STANDARD_THICKNESSES[1]) || "")); }, [materialSel, data === null]);
  useEffect(() => setPlan(null), [materialSel, otherMaterial, thickSel, otherThicknessText, method, chosen.join(), JSON.stringify(typed)]);

  // Offer only parts of the chosen thickness. Parts with a different thickness are listed too, but can't be ticked.
  const thicknessOf = (p: Part) => thicknessInches(p.thickness);
  const sameThickness = (p: Part) => thicknessOf(p) === null || Math.abs((thicknessOf(p) ?? 0) - thickness) < 0.01;
  const candidates = parts.filter(plannable).filter(sameThickness);
  const otherThickness = parts.filter(plannable).filter((p) => !sameThickness(p));
  /** Everything to plan, one entry per physical copy. */
  const toPlan = useMemo(() => {
    const fromTracker = candidates
      .filter((p) => chosen.includes(p._id))
      .flatMap((p) => Array.from({ length: p.quantity }, (_, i) => ({ key: `${p._id}#${i}`, name: `${production.partLabel(p)} ${p.partName}${p.quantity > 1 ? ` (${i + 1}/${p.quantity})` : ""}`, length: p.length, width: p.width })));
    const fromTyped = typed.flatMap((row, r) => {
      const length = Number(row.length), width = Number(row.width), qty = Math.floor(Number(row.quantity));
      if (!row.name.trim() || !(length > 0) || !(width > 0) || !(qty >= 1)) return [];
      return Array.from({ length: Math.min(qty, 50) }, (_, i) => ({ key: `typed${r}#${i}`, name: `${row.name.trim()}${qty > 1 ? ` (${i + 1}/${qty})` : ""}`, length, width }));
    });
    return [...fromTracker, ...fromTyped];
  }, [chosen.join(), JSON.stringify(typed), parts]);

  if (loadError) return <p className="t-status t-status--error">{loadError}</p>;
  if (!data) return <p className="t-muted">Loading Inventory's stock…</p>;

  const choice = { materialTypeId: materialId, thicknessIn: thickness, method };
  const stockLabel = `${materialName}, ${formatInches(thickness)}`;

  /** Saves the plan: typed parts become Production requests, every placed part gets its reserved spots. */
  const reserve = (current: CutPlan) =>
    run(async () => {
      // Only Design and Leads can make requests, so for anyone else the typed parts stay a printed plan and are not reserved.
      if (!app.canDesign) current = { ...current, placed: current.placed.filter((p) => !p.part.key.startsWith("typed")) };
      const typedNames = typed.filter((row) => current.placed.some((p) => p.part.key.startsWith(`typed${typed.indexOf(row)}#`)));
      const created = !typedNames.length ? [] : await production.requestParts(
        typedNames.map((row) => ({
          partName: row.name.trim(), projectId: "", taskId: "", subassembly: "", cadLink: "", files: [], material: materialName, thickness: formatInches(thickness),
          length: Number(row.length), width: Number(row.width), quantity: Math.floor(Number(row.quantity)), method, accuracy: "", priority: "normal" as const, dueDate: "", details: "Added in the cut planner.",
        })),
      );
      const jobs = await cutting.reserve(current, choice);
      // Which Production part each placed copy belongs to.
      const partIdOf = (key: string) => {
        if (!key.startsWith("typed")) return key.split("#")[0];
        const row = Number(key.slice(5).split("#")[0]);
        return created[typedNames.indexOf(typed[row])]?._id;
      };
      const byPart = new Map<string, string[]>();
      for (const [key, jobId] of jobs) {
        const id = partIdOf(key);
        if (id) byPart.set(id, [...(byPart.get(id) ?? []), jobId]);
      }
      await production.rememberCutJobs([...byPart].map(([partId, jobIds]) => ({ partId, jobIds, stock: stockLabel })));
      setChosen([]);
      setTyped([{ ...EMPTY_ROW }]);
      setPlan(null);
      await reload();
      return `Reserved ${jobs.size} spot${jobs.size === 1 ? "" : "s"} on ${stockLabel}. The parts show their stock in the tracker; finishing a part updates Inventory (Confirm cut).`;
    });

  // The pieces this plan uses, with what is already reserved on them and what this plan adds.
  const used = plan
    ? [...new Map(plan.placed.map((p) => [`${p.stock.id}#${p.stock.copy}`, p.stock])).values()].map((stock) => ({
        stock,
        parts: [
          ...data.reserved.filter((r) => r.pieceId === stock.id && r.copy === stock.copy).map((r) => ({ placement: r.placement, label: r.partName, kind: "reserved" as const })),
          ...plan.placed.filter((p) => p.stock === stock).map((p) => ({ placement: p.placement, label: p.part.name, kind: "new" as const })),
        ],
      }))
    : [];

  return (
    <div className="prod__planner">
      <Message message={app.message} />
      <section className="t-panel prod__no-print">
        <p className="t-muted">
          Picks the Inventory stock that wastes the least: offcuts before full sheets, and pieces already being cut before new ones.
          Adds {method === "handmade" ? '1/4"' : thickness >= 0.25 ? '3/4"' : '1"'} of extra stock around each part ({method === "handmade" ? "handmade" : "Shapeoko"} rule).
        </p>
        <div className="prod__fields">
          <label className="k-field">
            Material
            <select className="k-input" value={materialSel} onChange={(e) => setMaterialSel(e.target.value)}>
              {data.materials.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              {usualMaterials.map((n) => <option key={n} value={`std:${n}`}>{n} (none in Inventory)</option>)}
              <option value="other">Other</option>
            </select>
            {materialSel === "other" && <input className="k-input" aria-label="Which material?" placeholder="Which material?" value={otherMaterial} onChange={(e) => setOtherMaterial(e.target.value)} />}
          </label>
          <label className="k-field">
            Thickness
            <select className="k-input" value={thickSel} onChange={(e) => setThickSel(e.target.value)}>
              {thicknessOptions.map((t) => <option key={t} value={t}>{formatInches(t)}</option>)}
              <option value="other">Other</option>
            </select>
            {thickSel === "other" && <input className="k-input" aria-label="Which thickness?" placeholder='For example 3/16 in or 5 mm' value={otherThicknessText} onChange={(e) => setOtherThicknessText(e.target.value)} />}
          </label>
          <label className="k-field">
            Cut by
            <select className="k-input" value={method} onChange={(e) => setMethod(e.target.value as CutMethod)}>
              <option value="shapeoko">Shapeoko (CNC)</option>
              <option value="handmade">Hand (bandsaw, chop saw)</option>
            </select>
          </label>
        </div>

        <h3>Parts from the tracker</h3>
        {candidates.length === 0 ? (
          <p className="t-muted">No requested parts need sheet stock right now. Add parts by hand below.</p>
        ) : (
          <ul className="prod__choose">
            {candidates.map((p) => (
              <li key={p._id}>
                <label>
                  <input type="checkbox" checked={chosen.includes(p._id)} onChange={() => setChosen(chosen.includes(p._id) ? chosen.filter((id) => id !== p._id) : [...chosen, p._id])} />{" "}
                  <strong>{production.partLabel(p)}</strong> {p.partName} · {p.quantity} × {formatInches(p.length)} × {formatInches(p.width)} · {p.material} {p.thickness}
                </label>
              </li>
            ))}
          </ul>
        )}

        {otherThickness.length > 0 && (
          <p className="t-hint">
            Not shown because they need a different thickness: {otherThickness.map((p) => `${production.partLabel(p)} ${p.partName} (${p.thickness})`).join(", ")}.
          </p>
        )}

        <h3>Parts typed here</h3>
        <p className="t-hint">{app.canDesign ? "These become Production requests when you reserve the spots." : "Plan and print a cut list for parts that aren't requested yet. Only Design and Leads can turn them into requests, so reserving takes just the tracker's parts."}</p>
        {(
          <div className="prod__typed" role="group" aria-label="Parts typed here">
            <span>Name</span><span>Length (in)</span><span>Width (in)</span><span>Qty</span><span />
            {typed.map((row, i) => (
              <Fragment key={i}>
                {(["name", "length", "width", "quantity"] as const).map((field) => (
                  <input key={field} className="k-input" aria-label={`${field} ${i + 1}`} value={row[field]} inputMode={field === "name" ? undefined : "decimal"}
                    onChange={(e) => setTyped(typed.map((r, j) => (j === i ? { ...r, [field]: e.target.value } : r)))} />
                ))}
                <button type="button" className="k-btn k-btn--quiet k-btn--small" aria-label="Remove row" onClick={() => setTyped(typed.length > 1 ? typed.filter((_, j) => j !== i) : [{ ...EMPTY_ROW }])}>×</button>
              </Fragment>
            ))}
          </div>
        )}
        <div className="prod__buttons">
          <Btn onClick={() => setTyped([...typed, { ...EMPTY_ROW }])}>Add a row</Btn>
          <Btn kind="primary" disabled={!toPlan.length || !thickness} onClick={() => setPlan(cutting.plan(data, { ...choice, parts: toPlan }))}>
            Plan {toPlan.length || ""} part{toPlan.length === 1 ? "" : "s"}
          
          </Btn>
        </div>
      </section>

      {plan && (
        <section className="t-panel prod__results">
          <h2>
            Plan: {plan.placed.length} of {plan.placed.length + plan.unplaced.length} parts on {used.length} piece{used.length === 1 ? "" : "s"} of {stockLabel}
          </h2>
          {plan.unplaced.length > 0 && (
            <p className="t-status t-status--warn">
              No stock big enough for: {plan.unplaced.map((p) => p.name).join(", ")}.{" "}
              <a href={`/apps/bom?add=${encodeURIComponent(`${materialName || "Stock"} ${formatInches(thickness)} sheet`)}&qty=1`}>Add stock to the BOM</a>
            </p>
          )}
          <div className="prod__pieces">
            {used.map(({ stock, parts: drawn }) => (
              <PieceDrawing key={`${stock.id}#${stock.copy}`} points={stock.points} parts={drawn}
                title={`${stock.piece.description || "Stock piece"}${stock.piece.quantity > 1 ? ` (sheet ${stock.copy + 1} of ${stock.piece.quantity})` : ""}`} />
            ))}
          </div>
          <DataTable
            rowKey={(p) => p.part.key}
            rows={plan.placed}
            columns={[
              { key: "part", label: "Part", width: "minmax(0, 2fr)", render: (p) => p.part.name },
              { key: "size", label: "Finished size", width: "minmax(0, 1.4fr)", render: (p) => `${formatInches(p.part.length)} × ${formatInches(p.part.width)}` },
              { key: "cut", label: "Cut stock to", width: "minmax(0, 1.4fr)", render: (p) => `${formatInches(p.part.w)} × ${formatInches(p.part.h)}` },
              { key: "from", label: "From", width: "minmax(0, 2fr)", render: (p) => `${p.stock.piece.description || "Stock piece"}${p.stock.piece.quantity > 1 ? `, sheet ${p.stock.copy + 1}` : ""}` },
            ]}
          />
          <p className="t-hint">When you finish a part cut from this stock in the Tracker, Production updates Inventory to what is left (Confirm cut) and flags the leftovers to measure at the next audit.</p>
          <div className="prod__buttons prod__no-print">
            <Btn kind="primary" disabled={!app.canMake || !plan.placed.some((p) => app.canDesign || !p.part.key.startsWith("typed"))} onClick={() => void reserve(plan)}>Reserve these spots</Btn>
            <Btn onClick={() => window.print()}>Print the cut list</Btn>
          </div>
        </section>
      )}
    </div>
  );
}
