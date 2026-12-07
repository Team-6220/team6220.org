// Design > Edit shape (and "Add stock"): what a piece is made of, how big it is, where it is, and the shape of a sheet. When identical
// pieces share one row (×2) an edit says whether it is for one of them or for all. A piece that was cut can be split into several.
import { useState } from "react";
import type { RawKind, Row } from "@team6220/data/inventory";
import { Btn, Field, Fields, Note, PageHeader, Screen } from "@team6220/ui";
import { LocationField, ListField, saveError } from "./forms";
import { rectangle, type StockShape } from "./geometry";
import { rawSub, rawTitle } from "./rawInfo";
import { ShapeEditor } from "./ShapeEditor";
import type { InventoryData } from "./shared";

const BACK = "/apps/inventory/raw";
const KIND_NAME: Record<RawKind, string> = { sheet: "sheet", tube: "tube", shaft: "shaft" };

export function StockEdit({ data, piece, kind }: { data: InventoryData; piece?: Row; kind: RawKind }) {
  const savedShape = piece?.shape as StockShape | undefined;
  const [materialTypeId, setMaterialTypeId] = useState(String(piece?.materialTypeId ?? ""));
  const [name, setName] = useState(String(piece?.name ?? ""));
  const [thickness, setThickness] = useState(String(piece?.thickness ?? ""));
  const [thicknessUnitId, setThicknessUnitId] = useState(String(piece?.thicknessUnitId ?? ""));
  const [dimUnitId, setDimUnitId] = useState(String(piece?.dimUnitId ?? ""));
  const [length, setLength] = useState(String(piece?.length ?? ""));
  const [locationId, setLocationId] = useState(String(piece?.locationId ?? ""));
  const [description, setDescription] = useState(String(piece?.description ?? ""));
  const [quantity, setQuantity] = useState(String(piece?.quantity ?? 1));
  const [shape, setShape] = useState<StockShape | null>(savedShape?.points ? savedShape : null);
  const [scope, setScope] = useState<"one" | "all">("all");
  const [measured, setMeasured] = useState(false);
  const [pieces, setPieces] = useState<(StockShape | null)[]>([]);
  const [editing, setEditing] = useState(-1);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const count = Number(piece?.quantity ?? 1);
  const unit = data.name("lists", dimUnitId) || "in";
  const sheet = kind === "sheet";
  const sharing = !!piece && count > 1;

  function input(forShape: StockShape | null) {
    const base = { kind, name: sheet ? "" : name, materialTypeId, thickness, thicknessUnitId, dimUnitId, locationId, description };
    return sheet ? { ...base, shape: forShape ?? {} } : { ...base, length, width: "" };
  }
  const valid = !!materialTypeId && (sheet ? !!shape : !!parseFloat(length) || /\d/.test(length));

  async function save() {
    setBusy(true);
    setError("");
    try {
      const flag = async (id: string) => { if (!measured) await data.write(() => data.svc.setNeedsCheck("rawMaterials", id, true)); };
      const extra = pieces.filter((p): p is StockShape => !!p);
      if (!piece) {
        const made = await data.write(() => data.svc.create("rawMaterials", { ...input(shape), quantity: Number(quantity) || 1 }));
        if (made) await flag(made.id);
      } else if (scope === "all" || !sharing) {
        const first = extra.length ? extra[0] : shape;
        const saved = await data.write(() => data.svc.update("rawMaterials", piece.id, { ...input(first), quantity: Number(quantity) || 1 }, Number(piece.version)));
        if (saved) await flag(saved.id);
        for (const s of extra.slice(1)) {
          const made = await data.write(() => data.svc.create("rawMaterials", { ...input(s), quantity: 1 }));
          if (made) await flag(made.id);
        }
      } else {
        // One of several identical pieces changes: the row keeps the rest, and this piece becomes its own row.
        await data.write(() => data.svc.update("rawMaterials", piece.id, { quantity: count - 1 }, Number(piece.version)));
        for (const s of extra.length ? extra : [shape]) {
          const made = await data.write(() => data.svc.create("rawMaterials", { ...input(s), quantity: 1 }));
          if (made) await flag(made.id);
        }
      }
      location.assign(BACK);
    } catch (err) {
      setError(saveError(err));
      setBusy(false);
    }
  }
  async function archive() {
    if (!piece || !window.confirm("Archive this stock? It leaves the list but can be restored in Settings.")) return;
    if (await data.write(() => data.svc.archive("rawMaterials", piece.id))) location.assign(BACK);
  }

  return (
    <Screen>
      <PageHeader
        title={piece ? (sheet ? "Edit shape" : "Edit stock") : "Add stock"}
        sub={piece ? `${rawTitle(data, piece)} · ${rawSub(data, piece)}` : `New ${KIND_NAME[kind]}`}
        back={{ label: "Raw Materials", href: BACK }}
        actions={<>{piece && <Btn onClick={() => void archive()}>Archive</Btn>}<Btn href={BACK}>Cancel</Btn><Btn kind="primary" disabled={busy || !valid} onClick={() => void save()}>{sheet ? "Save shape" : "Save stock"}</Btn></>}
      />
      {error && <Note tone="bad">{error}</Note>}
      <div className="inv-form k-stack">
        {sharing && (
          <fieldset className="inv-scope">
            <legend>This edit applies to</legend>
            <label><input type="radio" name="scope" checked={scope === "one"} onChange={() => setScope("one")} /> Just one piece <span className="k-hint">, as if it just got cut. One of the {count} pieces of this shape changes. The other{count > 2 ? "s stay" : " stays"} as {count > 2 ? "they were" : "it was"}.</span></label>
            <label><input type="radio" name="scope" checked={scope === "all"} onChange={() => setScope("all")} /> All stock of this shape <span className="k-hint">({count} pieces). Use this when the shape was entered wrong.</span></label>
          </fieldset>
        )}
        <Fields>
          {!sheet && <Field label={kind === "tube" ? "Profile" : "Shaft"} hint={kind === "tube" ? "Like 1 × 2 Aluminum tube." : "Like 1/2 in hex shaft."} wide><input aria-label="Profile" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></Field>}
          <ListField data={data} label="Material" listKey="materialType" value={materialTypeId} onChange={setMaterialTypeId} required />
          {kind !== "shaft" && <Field label={kind === "tube" ? "Wall thickness" : "Thickness"}><input aria-label="Thickness" value={thickness} onChange={(e) => setThickness(e.target.value)} placeholder="1/8" maxLength={30} /></Field>}
          {kind !== "shaft" && <ListField data={data} label="Thickness unit" listKey="unit" value={thicknessUnitId} onChange={setThicknessUnitId} />}
          <ListField data={data} label={sheet ? "Size unit" : "Length unit"} listKey="unit" value={dimUnitId} onChange={setDimUnitId} />
          {!sheet && <Field label="Length"><input aria-label="Length" value={length} onChange={(e) => setLength(e.target.value)} placeholder="36" maxLength={30} /></Field>}
          <Field label="Quantity" hint="How many identical pieces."><input aria-label="Quantity" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} disabled={sharing && scope === "one"} /></Field>
          <LocationField data={data} value={locationId} onChange={setLocationId} />
          <Field label="Description" wide><textarea aria-label="Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="e.g. leftover from the gearbox plate" /></Field>
        </Fields>

        {sheet && (
          <section className="k-stack">
            <h3 className="k-label">Shape</h3>
            <ShapeEditor value={shape} onChange={setShape} unit={unit} />
          </section>
        )}

        {piece && (
          <label className="inv-check"><input type="checkbox" checked={measured} onChange={(e) => setMeasured(e.target.checked)} /> Measured just now <span className="k-hint">Otherwise it's flagged for the next audit.</span></label>
        )}

        {sheet && piece && (
          <section className="k-stack">
            <h3 className="k-label">Split into multiple pieces</h3>
            <p className="k-hint">If cutting left more than one piece, split this one. Each piece gets its own shape, measured the same way.</p>
            {pieces.length > 0 && (
              <div className="k-box inv-set">
                <div className="inv-set-row inv-set-head"><span>Piece</span><span>Shape</span><span /><span /></div>
                {pieces.map((p, i) => (
                  <div key={i} className="k-stack">
                    <div className="inv-set-row">
                      <span>Piece {i + 1}</span>
                      <span>{p ? (p.kind === "rect" ? `${p.edges[0]} × ${p.edges[1]} ${unit} rectangle` : `${p.points.length}-corner shape`) : "Not set"}</span>
                      <span><Btn small icon="edit" onClick={() => setEditing(editing === i ? -1 : i)} /></span>
                      <span><button type="button" className="k-iconbtn" aria-label={`Remove piece ${i + 1}`} onClick={() => { setPieces(pieces.filter((_, k) => k !== i)); setEditing(-1); }}>×</button></span>
                    </div>
                    {editing === i && <ShapeEditor value={p} unit={unit} onChange={(s) => setPieces(pieces.map((x, k) => (k === i ? s : x)))} />}
                  </div>
                ))}
              </div>
            )}
            <div className="k-row"><Btn small onClick={() => { setPieces([...pieces, pieces.length ? null : shape ? rectangle(shape.edges[0] ?? 1, shape.edges[1] ?? 1) : null]); setEditing(pieces.length); }}>+ Add a piece</Btn></div>
          </section>
        )}
      </div>
    </Screen>
  );
}
