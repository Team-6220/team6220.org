// Design > Edit shape (and "Add stock"): what a piece is made of, how big it is, where it is, and the shape of a sheet. When identical
// pieces share one row (×2) an edit says whether it is for one of them or for all. A piece that was cut can be split into several.
import { useState, type ReactNode } from "react";
import type { RawKind, Row } from "@team6220/data/inventory";
import { Screen } from "@team6220/ui";
import { Card, FieldL, FormGrid, FormHeader } from "./FormShell";
import { Pencil } from "./icons";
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
  const [scope_, setScope] = useState<"one" | "all">("all");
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
      } else if (scope_ === "all" || !sharing) {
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

  const crumbSub = piece ? `${rawTitle(data, piece)} · ${rawSub(data, piece)}` : `New ${KIND_NAME[kind]}`;

  const scope = sharing && (
    <div className="inv-formcol" style={{ gap: 6 }}>
      <h4 className="inv-sectionlabel">This edit applies to</h4>
      <fieldset className="inv-card inv-scope">
        <label><input type="radio" name="scope" checked={scope_ === "one"} onChange={() => setScope("one")} /> <span><b>Just one piece</b>, as if it just got cut<small>One of the {count} pieces of this shape changes. The other{count > 2 ? "s stay" : " stays"} as {count > 2 ? "they were" : "it was"}.</small></span></label>
        <label><input type="radio" name="scope" checked={scope_ === "all"} onChange={() => setScope("all")} /> <span><b>All stock of this shape</b> ({count} pieces)<small>Use this when the shape was entered wrong.</small></span></label>
      </fieldset>
    </div>
  );

  const details = (chips?: ReactNode) => (
    <div className="inv-card">
      {!sheet && <FieldL label={kind === "tube" ? "Profile" : "Shaft"} hint={kind === "tube" ? "Like 1 × 2 Aluminum tube." : "Like 1/2 in hex shaft."}><input aria-label="Profile" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></FieldL>}
      <ListField data={data} label="Material" listKey="materialType" value={materialTypeId} onChange={setMaterialTypeId} required />
      {kind !== "shaft" && (
        <div className="inv-inline-pair">
          <FieldL label={kind === "tube" ? "Wall thickness" : "Thickness"}><input aria-label="Thickness" value={thickness} onChange={(e) => setThickness(e.target.value)} placeholder="1/8" maxLength={30} /></FieldL>
          <ListField data={data} label="Unit" listKey="unit" value={sheet ? dimUnitId : thicknessUnitId} onChange={(id) => { if (sheet) { setDimUnitId(id); setThicknessUnitId(id); } else setThicknessUnitId(id); }} />
        </div>
      )}
      {!sheet && <ListField data={data} label="Length unit" listKey="unit" value={dimUnitId} onChange={setDimUnitId} />}
      {!sheet && <FieldL label="Length"><input aria-label="Length" value={length} onChange={(e) => setLength(e.target.value)} placeholder="36" maxLength={30} /></FieldL>}
      <FieldL label="Quantity" hint="How many identical pieces."><input aria-label="Quantity" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} disabled={sharing && scope_ === "one"} /></FieldL>
      <LocationField data={data} value={locationId} onChange={setLocationId} />
      <FieldL label="Description"><textarea aria-label="Description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} placeholder="e.g. leftover from the gearbox plate" /></FieldL>
      {chips && <div className="inv-field">Shape{chips}</div>}
      {piece && <label className="inv-check"><input type="checkbox" checked={measured} onChange={(e) => setMeasured(e.target.checked)} /> <span>Measured just now <small>Otherwise it's flagged for the next audit.</small></span></label>}
    </div>
  );

  const split = sheet && piece && (
    <div className="inv-formcol" style={{ gap: 6 }}>
      <h4 className="inv-sectionlabel">Split into multiple pieces</h4>
      <p className="inv-note">If cutting left more than one piece, split this one. Each piece gets its own shape, measured the same way.</p>
      {pieces.length > 0 && (
        <div className="inv-card" style={{ padding: 0, gap: 0 }}>
          <div className="inv-pieces-row is-head"><span>Piece</span><span>Shape</span><span /></div>
          {pieces.map((p, i) => (
            <div key={i}>
              <div className="inv-pieces-row">
                <span>Piece {i + 1}</span>
                <span>{p ? (p.kind === "rect" ? `${p.edges[0]} × ${p.edges[1]} ${unit} rectangle` : `${p.points.length}-corner shape`) : "Not set"}</span>
                <span className="inv-set-actions">
                  <button type="button" className="inv-iconbtn" title="Edit" aria-label={`Edit piece ${i + 1}`} onClick={() => setEditing(editing === i ? -1 : i)}><Pencil /></button>
                  <button type="button" className="inv-iconbtn" aria-label={`Remove piece ${i + 1}`} onClick={() => { setPieces(pieces.filter((_, k) => k !== i)); setEditing(-1); }}>×</button>
                </span>
              </div>
              {editing === i && <div className="inv-pieces-edit"><ShapeEditor value={p} unit={unit} onChange={(sh) => setPieces(pieces.map((x, k) => (k === i ? sh : x)))}>{({ chips, stage }) => <>{chips}{stage}</>}</ShapeEditor></div>}
            </div>
          ))}
        </div>
      )}
      <div><button type="button" className="inv-btn is-small" onClick={() => { setPieces([...pieces, pieces.length ? null : shape ? rectangle(shape.edges[0] ?? 1, shape.edges[1] ?? 1) : null]); setEditing(pieces.length); }}>+ Add a piece</button></div>
    </div>
  );

  return (
    <Screen>
      <FormHeader crumb="Raw Materials" href={BACK} title={piece ? (sheet ? "Edit shape" : "Edit stock") : "Add stock"} sub={crumbSub} cancelHref={BACK} save={{ label: sheet ? "Save shape" : "Save stock", disabled: busy || !valid, onClick: () => void save() }} />
      {sheet ? (
        <ShapeEditor value={shape} onChange={setShape} unit={unit}>
          {({ chips, stage }) => (
            <FormGrid error={error} main={<>{stage}</>} side={<>{scope}{details(chips)}{split}{piece && <div><button type="button" className="inv-btn is-small is-danger" onClick={() => void archive()}>Archive this stock</button></div>}</>} />
          )}
        </ShapeEditor>
      ) : (
        <FormGrid error={error} main={<>{scope}{details()}{piece && <div><button type="button" className="inv-btn is-small is-danger" onClick={() => void archive()}>Archive this stock</button></div>}</>} />
      )}
    </Screen>
  );
}
