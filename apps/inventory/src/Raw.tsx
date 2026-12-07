// Design > Raw Materials: stock pieces drawn to scale, in three tabs (Sheets, Tubing, Shafts). Cutting is planned in Production
// ("Plan cuts"). A piece's edit form is StockEdit: /apps/inventory/raw?id=<piece>&edit=1 (or ?new=1&kind=sheet|tube|shaft).
import { useMemo, useState } from "react";
import type { RawKind, Row } from "@team6220/data/inventory";
import { Btn, FilterMenu, PageHeader, Screen, SearchBox, Tabs, Toggle } from "@team6220/ui";
import { BarDrawing, ShapeDrawing } from "./ShapeDrawing";
import { isLeftover, kindOf, rawSub, rawTitle, thicknessOf, unitOf } from "./rawInfo";
import { StockEdit } from "./StockEdit";
import { buildIndex } from "./search";
import { Message, plural, type InventoryData } from "./shared";
import type { Point } from "./geometry";

export const rawHref = (id: string) => `/apps/inventory/raw?id=${encodeURIComponent(id)}&edit=1`;
const KINDS: { id: RawKind; label: string }[] = [{ id: "sheet", label: "Sheets" }, { id: "tube", label: "Tubing" }, { id: "shaft", label: "Shafts" }];

export function Raw({ data }: { data: InventoryData }) {
  const query = new URLSearchParams(location.search);
  if (!data.readOnly && query.get("new") === "1") return <StockEdit data={data} kind={(query.get("kind") as RawKind) || "sheet"} />;
  const piece = data.get("rawMaterials", query.get("id") ?? undefined);
  if (!data.readOnly && query.get("edit") === "1" && piece) return <StockEdit data={data} piece={piece} kind={kindOf(piece)} />;
  return <RawList data={data} />;
}

function RawList({ data }: { data: InventoryData }) {
  const all = data.active("rawMaterials");
  const [kind, setKind] = useState<RawKind>("sheet");
  const [q, setQ] = useState("");
  const [f, setF] = useState<{ material: string[]; thickness: string[]; location: string[] }>({ material: [], thickness: [], location: [] });
  const [wholeFirst, setWholeFirst] = useState(true);
  const [sort, setSort] = useState("match");

  const inTab = all.filter((r) => kindOf(r) === kind);
  const index = useMemo(
    () => buildIndex(inTab, (r) => [[rawTitle(data, r), 5], [data.name("lists", r.materialTypeId), 4], [String(r.thickness ?? ""), 3], [data.where(r.locationId), 2], [r.description, 1]]),
    [data.tables, kind], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const thicknessLabel = (r: Row) => thicknessOf(data, r);
  const rows = index.query(q).map((x) => x.rec).filter((r) =>
    (!f.material.length || f.material.includes(r.materialTypeId)) && (!f.thickness.length || f.thickness.includes(thicknessLabel(r))) && (!f.location.length || f.location.includes(r.locationId)));
  const area = (r: Row) => Number(r.area) || Number(r.lengthValue) || 0;
  const sorted = rows.slice().sort((a, b) => {
    if (wholeFirst && isLeftover(a) !== isLeftover(b)) return isLeftover(a) ? 1 : -1;
    switch (sort) {
      case "material": return rawTitle(data, a).localeCompare(rawTitle(data, b));
      case "largest": return area(b) - area(a);
      case "smallest": return area(a) - area(b);
      case "recent": return String(b.updatedAt).localeCompare(String(a.updatedAt));
      case "stale": return String(a.updatedAt).localeCompare(String(b.updatedAt));
      default: return 0;
    }
  });

  const options = (pick: (r: Row) => string, label: (r: Row) => string) => [...new Map(inTab.filter((r) => pick(r)).map((r) => [pick(r), label(r)])).entries()].map(([id, l]) => ({ id, label: l }));
  const whole = inTab.filter((r) => !isLeftover(r)).length;

  return (
    <Screen>
      <PageHeader title="Raw Materials" sub={`${plural(inTab.length, "piece")}${whole ? ", whole pieces first" : ""}`} actions={!data.readOnly && <Btn kind="primary" href={`/apps/inventory/raw?new=1&kind=${kind}`}>+ Add stock</Btn>} />
      <Message message={data.message} />
      <Tabs items={KINDS} value={kind} onChange={(k) => { setKind(k); setF({ material: [], thickness: [], location: [] }); }} />
      <SearchBox value={q} onChange={setQ} placeholder="Search material, thickness…" />
      <div className="k-row inv-filters">
        <FilterMenu label="Material" options={options((r) => String(r.materialTypeId), (r) => data.name("lists", r.materialTypeId))} selected={f.material} onChange={(material) => setF({ ...f, material })} />
        {kind !== "shaft" && <FilterMenu label="Thickness" options={options(thicknessLabel, thicknessLabel)} selected={f.thickness} onChange={(thickness) => setF({ ...f, thickness })} />}
        <FilterMenu label="Location" options={options((r) => String(r.locationId), (r) => data.where(r.locationId))} selected={f.location} onChange={(location) => setF({ ...f, location })} />
        <Toggle label="Whole pieces first" checked={wholeFirst} onChange={setWholeFirst} />
        <select aria-label="Sort" value={sort} onChange={(e) => setSort(e.target.value)}>
          <option value="match">Sort: Best match</option>
          <option value="material">Sort: Material</option>
          <option value="largest">Sort: Largest</option>
          <option value="smallest">Sort: Smallest</option>
          <option value="recent">Sort: Recently updated</option>
          <option value="stale">Sort: Least recently updated</option>
        </select>
      </div>

      {sorted.length === 0 ? (
        <div className="inv-empty">
          <strong>{inTab.length ? "No matching pieces" : `No ${KINDS.find((k) => k.id === kind)!.label.toLowerCase()} yet`}</strong>
          <p>{inTab.length ? "Try clearing the search or filters." : kind === "sheet" ? "Add each sheet or offcut. Full sheets are a quick rectangle; odd-shaped offcuts are traced from a photo." : "Add each length of stock with its profile and length."}</p>
        </div>
      ) : (
        <div className="inv-stock-grid">
          {sorted.map((r) => <StockCard key={r.id} data={data} r={r} />)}
        </div>
      )}
    </Screen>
  );
}

function StockCard({ data, r }: { data: InventoryData; r: Row }) {
  const k = kindOf(r);
  const shape = r.shape as { points?: Point[]; edges?: number[] } | undefined;
  const points = shape?.points && shape.points.length >= 3 ? shape.points : r.lengthValue && r.widthValue ? ([[0, 0], [Number(r.lengthValue), 0], [Number(r.lengthValue), Number(r.widthValue)], [0, Number(r.widthValue)]] as Point[]) : null;
  const title = rawTitle(data, r);
  return (
    <div className="inv-stock-card" role="listitem">
      <div className="inv-stock-pic">
        {k === "sheet" ? (points ? <ShapeDrawing points={points} edges={shape?.edges} unit={unitOf(data, r)} label={`${title} shape`} /> : <span className="k-muted">No shape yet</span>) : <BarDrawing length={Number(r.lengthValue) || 0} unit={unitOf(data, r)} label={`${title}, ${r.length} long`} />}
      </div>
      <div className="inv-stock-info">
        <div>
          <strong>{title}</strong>
          <div className="k-muted">{rawSub(data, r)}</div>
          {r.locationId ? <div className="k-muted">{data.where(r.locationId)}</div> : null}
        </div>
        <div className="inv-stock-badges">
          {Number(r.quantity) > 1 && <span className="inv-tag" title={`${r.quantity} identical pieces`}>×{String(r.quantity)}</span>}
          {Number(r.quantity) === 0 && <span className="inv-flag is-low">None left</span>}
          {r.needsCheck ? <span className="inv-flag is-check">Needs check</span> : null}
          <a className="k-link" href="/apps/production/planner">Plan cuts</a>
          {!data.readOnly && <Btn small icon="edit" href={rawHref(r.id)} />}
        </div>
      </div>
    </div>
  );
}
