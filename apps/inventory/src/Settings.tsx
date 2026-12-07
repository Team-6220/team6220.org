// Design > Settings: what the whole team shares. Seven tabs: Categories, Tags, Locations, Suppliers, Dropdown lists, Collections, Archive.
// A name is renamed by clicking it. Removing something that is still used asks first, and clears it from what used it.
import { useState, type ReactNode } from "react";
import { LIST_KEYS, TABLES, type ListKey, type Row, type TableKey } from "@team6220/data/inventory";
import { Btn, PageHeader, Screen, Tabs } from "@team6220/ui";
import { fromSnapshot } from "./PartsFilters";
import { Message, type InventoryData } from "./shared";

type Tab = "categories" | "tags" | "locations" | "suppliers" | "lists" | "collections" | "archive";
const TABS: { id: Tab; label: string }[] = [
  { id: "categories", label: "Categories" },
  { id: "tags", label: "Tags" },
  { id: "locations", label: "Locations" },
  { id: "suppliers", label: "Suppliers" },
  { id: "lists", label: "Dropdown lists" },
  { id: "collections", label: "Collections" },
  { id: "archive", label: "Archive" },
];

const HELP: Record<Tab, string> = {
  categories: "Every part can have one main category. Renaming a category updates every part that uses it.",
  tags: "Parts can have many tags. Groups are just for tidiness in menus; any tag can go on any part. Mechanism names (Swerve, Dead Axle, Intake…) work well as tags.",
  locations: "Two levels: an area (Tool Chest, Main Storage) and labelled containers inside it (A1, B2). Items can point at a whole area or a specific container.",
  suppliers: "Manufacturers and vendors you buy from. A website is optional.",
  lists: "Choices used by Raw Materials, Fastener Reference and Wire Inventory. Add a value here and it appears in those forms.",
  collections: "Saved searches and filters for the Parts page. Create one from the Collections menu on the Parts page; rename, reorder or delete them here.",
  archive: "Archived items are hidden from the inventory. Restore them here. They are permanently deleted automatically after 30 days.",
};

/** Which fields use an entry of each dropdown list, so removing one can say how many things it is in. */
const LIST_USES: Record<ListKey, [TableKey, string][]> = {
  materialType: [["rawMaterials", "materialTypeId"]],
  unit: [["rawMaterials", "thicknessUnitId"], ["rawMaterials", "dimUnitId"], ["fasteners", "lengthUnitId"], ["wire", "lengthUnitId"]],
  fastenerType: [["fasteners", "typeId"]],
  threadSize: [["fasteners", "threadSizeId"]],
  threadPitch: [["fasteners", "pitchId"]],
  fastenerMaterial: [["fasteners", "materialId"]],
  wireGauge: [["wire", "gaugeId"]],
};

const ARCHIVABLE: TableKey[] = ["parts", "rawMaterials", "tools", "fasteners", "wire"];

/** How many things (not archived) use this entry. */
function usesOf(data: InventoryData, key: TableKey, rec: Row): number {
  const rows = (k: TableKey) => data.active(k);
  switch (key) {
    case "categories": return rows("parts").filter((p) => p.categoryId === rec.id).length;
    case "tags": return rows("parts").filter((p) => (p.tagIds as string[]).includes(rec.id)).length;
    case "suppliers": return rows("parts").filter((p) => p.supplierId === rec.id).length;
    case "locations": {
      const ids = new Set([rec.id, ...data.tables.locations.filter((l) => l.parentId === rec.id).map((l) => l.id)]);
      return (["parts", "rawMaterials", "tools", "wire"] as TableKey[]).reduce((n, k) => n + rows(k).filter((x) => ids.has(x.locationId)).length, 0);
    }
    case "lists": return (LIST_USES[rec.listKey as ListKey] ?? []).reduce((n, [k, f]) => n + rows(k).filter((x) => x[f] === rec.id).length, 0);
    default: return 0;
  }
}

export function Settings({ data }: { data: InventoryData }) {
  const [tab, setTab] = useState<Tab>("categories");
  const [listKey, setListKey] = useState<ListKey>("materialType");
  const sorted = (key: TableKey) => data.tables[key].slice().sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));

  return (
    <Screen>
      <PageHeader title="Settings" sub="Shared by the whole team. Changes apply to everyone immediately." />
      <Message message={data.message} />
      <Tabs items={TABS} value={tab} onChange={setTab} />
      <p className="k-hint">{HELP[tab]}</p>
      {tab === "categories" && <NameList data={data} table="categories" rows={sorted("categories")} heading="Main category" counts="Parts" add="Add category" placeholder="New category name" makeInput={(name) => ({ name })} />}
      {tab === "suppliers" && <NameList data={data} table="suppliers" rows={sorted("suppliers")} heading="Supplier" counts="Parts" add="Add supplier" placeholder="New supplier name" makeInput={(name) => ({ name })} website />}
      {tab === "tags" && <Tags data={data} />}
      {tab === "locations" && <Locations data={data} />}
      {tab === "lists" && (
        <>
          <div className="k-row">
            {(Object.keys(LIST_KEYS) as ListKey[]).map((k) => <button key={k} type="button" className="k-chip" aria-pressed={listKey === k} onClick={() => setListKey(k)}>{LIST_KEYS[k]}</button>)}
          </div>
          <NameList data={data} table="lists" field="value" rows={sorted("lists").filter((l) => l.listKey === listKey)} heading={LIST_KEYS[listKey]} counts="Used by" add="Add value" placeholder="New value" makeInput={(value) => ({ listKey, value })} />
        </>
      )}
      {tab === "collections" && <NameList data={data} table="collections" rows={sorted("collections")} heading="Parts collection" counts="" add="" placeholder="" makeInput={() => ({})} summary={(c) => describe(data, c.filter)} noAdd />}
      {tab === "archive" && <Archive data={data} />}
    </Screen>
  );
}

/** One editable name per row with its usage, ▲ ▼ and remove. The rows are one table (a category, a supplier, a list's values…). */
function NameList({ data, table, rows, heading, counts, add, placeholder, makeInput, field = "name", summary, noAdd, website }: {
  data: InventoryData; table: TableKey; rows: Row[]; heading: string; counts: string; add: string; placeholder: string;
  makeInput: (name: string) => Record<string, unknown>; field?: string; summary?: (r: Row) => string; noAdd?: boolean; website?: boolean;
}) {
  const [fresh, setFresh] = useState("");
  const [adding, setAdding] = useState(false);
  const ids = rows.map((r) => r.id);
  const label = (r: Row) => String(r[field] ?? "");

  async function rename(r: Row, value: string) {
    const v = value.trim();
    if (!v || v === label(r)) return;
    await data.write(() => data.svc.update(table, r.id, { [field]: v }));
  }
  async function remove(r: Row) {
    const n = usesOf(data, table, r);
    const kids = table === "locations" ? data.tables.locations.filter((l) => l.parentId === r.id).length : 0;
    const used = n ? ` by ${n} ${n === 1 ? "item" : "items"}` : "";
    const holds = kids ? `${n ? " and" : ""} holds ${kids} container${kids === 1 ? "" : "s"}` : "";
    const message = n || kids ? `“${label(r)}” is still used${used}${holds}. Delete it and clear it from them?` : `Delete “${label(r)}”? This can't be undone.`;
    if (!window.confirm(message)) return;
    await data.write(() => data.svc.removeSetting(table, r.id, true));
  }
  async function move(i: number, dir: -1 | 1) {
    const next = ids.slice();
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    await data.write(() => data.svc.reorder(table, next));
  }
  async function create() {
    const v = fresh.trim();
    if (!v) return;
    setFresh("");
    setAdding(false);
    await data.write(() => data.svc.create(table, makeInput(v)));
  }

  return (
    <div className="k-stack">
      <div className="k-box inv-set">
        <div className="inv-set-row inv-set-head"><span>{heading}</span><span>{counts}</span><span>{website ? "Website" : summary ? "Filters" : ""}</span><span /></div>
        {rows.length === 0 && <p className="inv-set-empty">Nothing here yet.</p>}
        {rows.map((r, i) => (
          <div key={r.id} className="inv-set-row" data-tr="1">
            <span><input value={undefined} defaultValue={label(r)} key={`${r.id}-${label(r)}`} title="Click to rename" aria-label={`Rename ${label(r)}`} disabled={data.readOnly} onBlur={(e) => void rename(r, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") { e.currentTarget.value = label(r); e.currentTarget.blur(); } }} /></span>
            <span>{counts && table !== "collections" ? usesOf(data, table, r) : ""}</span>
            <span>{website ? <input aria-label={`Website of ${label(r)}`} placeholder="Website" defaultValue={String(r.url ?? "")} key={`${r.id}-u-${r.url}`} disabled={data.readOnly} onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== String(r.url ?? "")) void data.write(() => data.svc.update("suppliers", r.id, { url: v })); }} /> : summary ? <small className="k-muted">{summary(r)}</small> : null}</span>
            <span className="inv-set-actions">
              {!data.readOnly && (
                <>
                  <button type="button" className="k-iconbtn" aria-label="Move up" title="Move up" disabled={i === 0} onClick={() => void move(i, -1)}>▲</button>
                  <button type="button" className="k-iconbtn" aria-label="Move down" title="Move down" disabled={i === rows.length - 1} onClick={() => void move(i, 1)}>▼</button>
                  <Btn small icon="remove" title="Remove" onClick={() => void remove(r)} />
                </>
              )}
            </span>
          </div>
        ))}
      </div>
      {!noAdd && !data.readOnly && (adding ? (
        <div className="k-row">
          <input className="inv-add-input" aria-label={placeholder} placeholder={placeholder} autoFocus value={fresh} onChange={(e) => setFresh(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void create(); if (e.key === "Escape") setAdding(false); }} />
          <button type="button" className="inv-btn is-primary" disabled={!fresh.trim()} onClick={() => void create()}>Add</button>
          <button type="button" className="inv-btn" onClick={() => { setAdding(false); setFresh(""); }}>Cancel</button>
        </div>
      ) : <div><button type="button" className="inv-btn" onClick={() => setAdding(true)}>+ {add}</button></div>)}
      {noAdd && <div className="k-row"><Btn href="/apps/inventory">Go to Parts</Btn></div>}
    </div>
  );
}

/** Tags, one box per group (a category), with the group a tag is in changeable. */
function Tags({ data }: { data: InventoryData }) {
  const cats = data.tables.categories.slice().sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const groups = [...cats.map((c) => ({ id: c.id, name: String(c.name) })), { id: "", name: "No group" }];
  return (
    <div className="k-stack">
      {groups.map((g) => {
        const rows = data.tables.tags.filter((t) => (t.categoryId || "") === g.id).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
        return (
          <section key={g.id || "none"} className="k-stack">
            <p className="k-label">{g.name} · {rows.length}</p>
            <NameList data={data} table="tags" rows={rows} heading="Tag" counts="Parts" add={`Add tag to ${g.name}`} placeholder={`New tag in ${g.name}`} makeInput={(name) => ({ name, categoryId: g.id })} />
          </section>
        );
      })}
    </div>
  );
}

/** Locations: an area, with the containers inside it. */
function Locations({ data }: { data: InventoryData }) {
  const areas = data.tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  return (
    <div className="k-stack">
      {areas.map((a) => (
        <section key={a.id} className="k-stack">
          <NameList data={data} table="locations" rows={[a]} heading="Area" counts="Items" add="" placeholder="" makeInput={() => ({})} noAdd />
          <NameList data={data} table="locations" rows={data.tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder))} heading={`Containers in ${a.name}`} counts="Items" add="Add container" placeholder={`New container in ${a.name} (e.g. A1)`} makeInput={(name) => ({ name, parentId: a.id })} />
        </section>
      ))}
      <NameList data={data} table="locations" rows={[]} heading="New area" counts="" add="Add area" placeholder="New area (e.g. Tool Chest)" makeInput={(name) => ({ name })} />
    </div>
  );
}

/** A collection's filter in words: "Category: Motors · Low stock". */
function describe(data: InventoryData, saved: unknown): string {
  const f = fromSnapshot(saved as Record<string, unknown>);
  const names = (key: TableKey, ids: string[]) => ids.map((i) => (key === "locations" ? data.where(i) : data.name(key, i))).join(", ");
  return [
    f.q.trim() && `“${f.q.trim()}”`,
    f.categoryIds.length && `Category: ${names("categories", f.categoryIds)}`,
    f.tagIds.length && `Tags (${f.tagMode}): ${names("tags", f.tagIds)}`,
    f.locationIds.length && `Location: ${names("locations", f.locationIds)}`,
    f.supplierIds.length && `Supplier: ${names("suppliers", f.supplierIds)}`,
    f.lowStock && "Low stock",
    f.needsCheck && "Needs check",
  ].filter(Boolean).join(" · ") || "Everything";
}

/** What an archived row is called in the list. */
function archiveName(data: InventoryData, key: TableKey, r: Row): ReactNode {
  if (r.name) return String(r.name);
  const v = (id: unknown) => data.name("lists", id as string);
  if (key === "rawMaterials") return [v(r.materialTypeId), r.thickness, [r.length, r.width].filter(Boolean).join(" × ")].filter(Boolean).join(" · ");
  if (key === "fasteners") return [v(r.threadSizeId), v(r.typeId), r.length].filter(Boolean).join(" ");
  if (key === "wire") return [v(r.gaugeId), r.typeColor].filter(Boolean).join(" ");
  return String(r.id);
}

function Archive({ data }: { data: InventoryData }) {
  const items = ARCHIVABLE.flatMap((key) => data.tables[key].filter((r) => r.archivedAt).map((r) => ({ key, r })));
  items.sort((a, b) => String(b.r.archivedAt).localeCompare(String(a.r.archivedAt)));
  return (
    <div className="k-box inv-set">
      {items.length === 0 && <p className="inv-set-empty">The archive is empty.</p>}
      {items.map(({ key, r }) => {
        const days = Math.max(0, 30 - Math.floor((Date.now() - Date.parse(String(r.archivedAt))) / 864e5));
        return (
          <div key={`${key}-${r.id}`} className="inv-set-row inv-archive-row" data-tr="1">
            <span><strong>{archiveName(data, key, r)}</strong><br /><small className="k-muted">{TABLES[key].label} · archived {new Date(String(r.archivedAt)).toLocaleDateString()} · deleted automatically in {days} day{days === 1 ? "" : "s"}</small></span>
            <span className="inv-set-actions">
              {!data.readOnly && (
                <>
                  <Btn small onClick={() => void data.write(() => data.svc.restore(key, r.id)).then(() => data.say("Restored."))}>Restore</Btn>
                  <Btn small icon="remove" title="Delete forever" onClick={() => { if (window.confirm(`“${archiveName(data, key, r)}” will be permanently deleted. This can't be undone.`)) void data.write(() => data.svc.deletePermanently(key, r.id).then((v) => ({ value: v.value, changes: v.changes }))); }} />
                </>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}
