// The Parts list's filters: what they look like as data, the tag picker, and the saved Collections menu.
import { useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn } from "@team6220/ui";
import type { InventoryData } from "./shared";

export interface PartsFilter {
  q: string;
  categoryIds: string[];
  tagIds: string[];
  tagMode: "any" | "all";
  locationIds: string[];
  supplierIds: string[];
  lowStock: boolean;
  needsCheck: boolean;
}

export const emptyFilter = (): PartsFilter => ({ q: "", categoryIds: [], tagIds: [], tagMode: "any", locationIds: [], supplierIds: [], lowStock: false, needsCheck: false });

/** How many filters (not counting the search words) are on. */
export const activeCount = (f: PartsFilter) => f.categoryIds.length + f.tagIds.length + f.locationIds.length + f.supplierIds.length + (f.lowStock ? 1 : 0) + (f.needsCheck ? 1 : 0);

/** The filters in the shape saved to a collection (empty values left out). */
export function snapshot(f: PartsFilter): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (f.q.trim()) out.q = f.q.trim();
  for (const k of ["categoryIds", "tagIds", "locationIds", "supplierIds"] as const) if (f[k].length) out[k] = [...f[k]].sort();
  if (f.tagIds.length) out.tagMode = f.tagMode;
  if (f.lowStock) out.lowStock = true;
  if (f.needsCheck) out.needsCheck = true;
  return out;
}

/** A saved collection's filter as the page's filters. */
export function fromSnapshot(saved: Record<string, unknown> | undefined): PartsFilter {
  const f = emptyFilter();
  const list = (v: unknown) => (Array.isArray(v) ? v.map(String) : []);
  const s = saved ?? {};
  f.q = typeof s.q === "string" ? s.q : "";
  f.categoryIds = list(s.categoryIds);
  f.tagIds = list(s.tagIds);
  f.locationIds = list(s.locationIds);
  f.supplierIds = list(s.supplierIds);
  f.tagMode = s.tagMode === "all" ? "all" : "any";
  f.lowStock = s.lowStock === true;
  f.needsCheck = s.needsCheck === true;
  return f;
}

export const sameFilter = (a: Record<string, unknown> | undefined, b: Record<string, unknown>) => JSON.stringify(snapshot(fromSnapshot(a))) === JSON.stringify(b);

const closeOnBlur = (e: React.FocusEvent<HTMLDetailsElement>) => {
  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false;
};

/** "Tags ▾": every tag, grouped by its category, with a box to find one and a choice of any or all of them. */
export function TagFilter({ data, selected, mode, onChange }: { data: InventoryData; selected: string[]; mode: "any" | "all"; onChange: (ids: string[], mode: "any" | "all") => void }) {
  const [find, setFind] = useState("");
  const tags = data.active("tags").length ? data.tables.tags : [];
  const categories = data.tables.categories.slice().sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const groups = [...categories.map((c) => ({ id: c.id, name: String(c.name) })), { id: "", name: "Other tags" }]
    .map((g) => ({ ...g, tags: tags.filter((t) => (t.categoryId || "") === g.id && String(t.name).toLowerCase().includes(find.trim().toLowerCase())).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)) }))
    .filter((g) => g.tags.length);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id], mode);
  return (
    <details className="k-filter" onBlur={closeOnBlur}>
      <summary className="k-chip" aria-pressed={selected.length > 0}>Tags{selected.length ? ` · ${selected.length}` : ""} ▾</summary>
      <div className="k-filter-list inv-tags">
        <input type="search" aria-label="Find a tag" placeholder="Find a tag" value={find} onChange={(e) => setFind(e.target.value)} />
        <div className="inv-mode" role="group" aria-label="Match">
          <span>Match</span>
          {(["any", "all"] as const).map((m) => <button key={m} type="button" className="k-chip" aria-pressed={mode === m} onClick={() => onChange(selected, m)}>{m === "any" ? "Any" : "All"}</button>)}
          <span>of the chosen tags</span>
        </div>
        {groups.length === 0 && <span className="k-hint">{find ? "No tag matches." : "There are no tags yet. Add some in Settings."}</span>}
        {groups.map((g) => (
          <div key={g.id || "other"} className="inv-tag-group">
            <p className="k-label">{g.name}</p>
            {g.tags.map((t) => (
              <label key={t.id} className="k-filter-item"><input type="checkbox" checked={selected.includes(t.id)} onChange={() => toggle(t.id)} />{String(t.name)}</label>
            ))}
          </div>
        ))}
        {selected.length > 0 && <button type="button" className="k-link" onClick={() => onChange([], mode)}>Clear</button>}
      </div>
    </details>
  );
}

/** "Collections ▾": saved sets of filters. Click one to use it; rename or remove it; or save the filters now on as a new one. */
export function Collections({ data, filter, activeId, setActiveId, apply, counts }: {
  data: InventoryData;
  filter: PartsFilter;
  activeId: string;
  setActiveId: (id: string) => void;
  apply: (f: PartsFilter) => void;
  counts: Map<string, number>;
}) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const saved: Row[] = data.tables.collections.filter((c) => c.section === "parts").sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const current = saved.find((c) => c.id === activeId);
  const changed = !!current && !sameFilter(current.filter, snapshot(filter));
  const here = snapshot(filter);

  async function save() {
    const label = name.trim();
    if (!label) return;
    const made = await data.write(() => data.svc.create("collections", { name: label, section: "parts", filter: here }));
    if (made) setActiveId(made.id);
    setName("");
    setNaming(false);
  }
  async function rename(c: Row, value: string) {
    setRenaming(null);
    if (value.trim() && value.trim() !== c.name) await data.write(() => data.svc.update("collections", c.id, { name: value.trim() }));
  }
  async function remove(c: Row) {
    if (!window.confirm(`Remove the collection "${c.name}"? The parts stay.`)) return;
    await data.write(() => data.svc.removeSetting("collections", c.id));
    if (activeId === c.id) setActiveId("");
  }

  return (
    <details className="k-filter" onBlur={closeOnBlur}>
      <summary className="k-chip" aria-pressed={!!current} title={current ? `Collection: ${current.name}${changed ? " (filters changed)" : ""}` : "Saved collections"}>
        {current ? `${current.name}${changed ? " •" : ""}` : "Collections"} ▾
      </summary>
      <div className="k-filter-list inv-collections">
        <p className="k-label">Saved collections</p>
        {saved.length === 0 && <span className="k-hint">Nothing saved yet.</span>}
        {saved.map((c) => (
          <div key={c.id} className="inv-collection">
            {renaming === c.id ? (
              <input autoFocus defaultValue={String(c.name)} aria-label={`Rename ${c.name}`} onBlur={(e) => void rename(c, e.currentTarget.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setRenaming(null); }} />
            ) : (
              <button type="button" className="inv-collection-name" aria-pressed={activeId === c.id} onClick={() => { setActiveId(c.id); apply(fromSnapshot(c.filter)); }}>{String(c.name)}</button>
            )}
            <span className="inv-collection-count">{counts.get(c.id) ?? 0}</span>
            {!data.readOnly && (
              <>
                <button type="button" className="k-iconbtn" title="Rename" aria-label={`Rename ${c.name}`} onClick={() => setRenaming(c.id)}>✎</button>
                <button type="button" className="k-iconbtn" title="Remove" aria-label={`Remove ${c.name}`} onClick={() => void remove(c)}>×</button>
              </>
            )}
          </div>
        ))}
        {!data.readOnly && (naming ? (
          <div className="inv-collection-new">
            <input autoFocus aria-label="Collection name" placeholder="Name this collection" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); if (e.key === "Escape") setNaming(false); }} />
            <Btn small kind="primary" disabled={!name.trim()} onClick={() => void save()}>Save</Btn>
          </div>
        ) : (
          <button type="button" className="k-link" disabled={Object.keys(here).length === 0} title={Object.keys(here).length === 0 ? "Search or filter first" : undefined} onClick={() => setNaming(true)}>+ Save these filters as a collection…</button>
        ))}
        {current && <button type="button" className="k-link" onClick={() => { setActiveId(""); apply(emptyFilter()); }}>Stop using “{String(current.name)}”</button>}
      </div>
    </details>
  );
}
