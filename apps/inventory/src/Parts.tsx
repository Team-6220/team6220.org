// Design > Parts Inventory: every part, with search, filters (category, tags, location, supplier, low stock, needs check), saved
// collections, a low-stock list with "Add to BOM", and the quantity buttons. A part's page is /apps/inventory/part?id=.
import { useMemo, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, DataTable, FilterMenu, PageHeader, Screen, SearchBox, type Column } from "@team6220/ui";
import { AddToBom, Qty } from "./controls";
import { Frame, NoPhoto, Pencil } from "./icons";
import { Photo } from "./photos";
import { activeCount, Collections, emptyFilter, fromSnapshot, TagFilter, type PartsFilter } from "./PartsFilters";
import { PartPreview } from "./PartPreview";
import { buildIndex } from "./search";
import { isLow, Message, partHref, plural, wantedFor, type InventoryData } from "./shared";

const PAGE = 50;

export function Parts({ data }: { data: InventoryData }) {
  const { tables } = data;
  const parts = data.active("parts");
  const [f, setF] = useState<PartsFilter>(emptyFilter);
  const [collectionId, setCollectionId] = useState("");
  const [shown, setShown] = useState(PAGE);
  const [previewId, setPreviewId] = useState("");
  /** A plain click opens the preview; Ctrl/Cmd-click still opens the part's page in a new tab. */
  const preview = (e: React.MouseEvent, id: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    setPreviewId(id);
  };
  const set = (changes: Partial<PartsFilter>) => { setF((old) => ({ ...old, ...changes })); setShown(PAGE); };

  const index = useMemo(
    () => buildIndex(parts, (p) => [
      [p.name, 5], [p.aliases, 5],
      [(p.tagIds as string[]).map((t) => data.name("tags", t)).join(" "), 3],
      [data.name("categories", p.categoryId), 2],
      [data.name("suppliers", p.supplierId), 2],
      [data.where(p.locationId), 2],
      [p.description, 1],
    ]),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [tables],
  );

  /** A location filter picks an area and everything inside it. */
  const locationSet = (ids: string[]) => {
    const all = new Set(ids);
    for (const l of tables.locations) if (ids.includes(l.parentId)) all.add(l.id);
    return all;
  };
  const matches = (filter: PartsFilter, p: Row): boolean => {
    if (filter.categoryIds.length && !filter.categoryIds.includes(p.categoryId)) return false;
    if (filter.supplierIds.length && !filter.supplierIds.includes(p.supplierId)) return false;
    if (filter.locationIds.length && !locationSet(filter.locationIds).has(p.locationId)) return false;
    if (filter.tagIds.length) {
      const has = (t: string) => (p.tagIds as string[]).includes(t);
      if (filter.tagMode === "all" ? !filter.tagIds.every(has) : !filter.tagIds.some(has)) return false;
    }
    if (filter.lowStock && !isLow(p)) return false;
    if (filter.needsCheck && !p.needsCheck) return false;
    return true;
  };

  const results = useMemo(() => index.query(f.q).map((x) => x.rec).filter((p) => matches(f, p)), [index, f, tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const low = parts.filter(isLow).sort((a, b) => Number(a.quantity) / Math.max(1, Number(a.lowStockThreshold)) - Number(b.quantity) / Math.max(1, Number(b.lowStockThreshold)) || String(a.name).localeCompare(String(b.name)));
  const needsCheck = parts.filter((p) => p.needsCheck);
  const collectionCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const c of tables.collections.filter((x) => x.section === "parts")) {
      const saved = fromSnapshot(c.filter);
      counts.set(c.id, index.query(saved.q).filter((x) => matches(saved, x.rec)).length);
    }
    return counts;
  }, [index, tables]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = f.q.trim() !== "" || activeCount(f) > 0;
  const clear = () => { setF(emptyFilter()); setCollectionId(""); setShown(PAGE); };

  // ----- the table -----
  const columns: Column<Row>[] = [
    {
      key: "name", label: "Part", width: "minmax(0, 2.2fr)", menu: ["text"],
      sorts: [
        { id: "match", label: "Best match", clear: true },
        { id: "recent", label: "Recently updated", by: (p) => String(p.updatedAt), dir: "desc" },
        { id: "stale", label: "Least recently updated", by: (p) => String(p.updatedAt), dir: "asc" },
      ],
      render: (p) => (
        <span className="inv-partcell">
          <a href={partHref(p.id)} aria-label={`Open ${p.name}`} className="inv-partpic" onClick={(e) => preview(e, p.id)}><Frame>{p.imageId ? <Photo imageId={String(p.imageId)} width={96} alt="" className="inv-framepic" /> : <NoPhoto />}</Frame></a>
          <span className="inv-part">
            <a href={partHref(p.id)} onClick={(e) => preview(e, p.id)}>{String(p.name)}</a>
            <span className="inv-part-flags">
              {isLow(p) && <span className="inv-flag is-low">Low</span>}
              {p.needsCheck && <span className="inv-flag is-check">Needs check</span>}
              {(p.tagIds as string[]).map((t) => <span key={t} className="inv-tag">{data.name("tags", t)}</span>)}
            </span>
          </span>
        </span>
      ),
    },
    { key: "category", label: "Category", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (p) => data.name("categories", p.categoryId), render: (p) => data.name("categories", p.categoryId) },
    { key: "location", label: "Location", width: "minmax(0, 1.3fr)", menu: ["text", "group"], value: (p) => data.where(p.locationId), render: (p) => data.where(p.locationId) },
    { key: "supplier", label: "Supplier", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (p) => data.name("suppliers", p.supplierId), render: (p) => data.name("suppliers", p.supplierId) },
    { key: "quantity", label: "Quantity", width: "130px", menu: ["num"], value: (p) => Number(p.quantity), render: (p) => <Qty data={data} table="parts" row={p} /> },
  ];

  const categories = tables.categories.slice().sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)).map((c) => ({ id: c.id, label: String(c.name) }));
  const suppliers = tables.suppliers.slice().sort((a, b) => String(a.name).localeCompare(String(b.name))).map((s) => ({ id: s.id, label: String(s.name) }));
  const areas = tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const locationOptions = areas.flatMap((a) => {
    const inside = tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder));
    return [{ id: a.id, label: `${a.name}${inside.length ? " (all)" : ""}` }, ...inside.map((l) => ({ id: l.id, label: `  ${l.name}` }))];
  });

  const sub = `${plural(parts.length, "part")}, ${low.length} low stock, ${needsCheck.length} needs checking`;
  const none = parts.length === 0;
  const empty = none ? (
    <div className="inv-empty">
      <strong>No parts yet</strong>
      <p>Add the first part to start tracking stock. Tip: set up storage locations in Settings first so you can say where things live.</p>
      {!data.readOnly && <Btn kind="primary" href={partHref("new", true)}>+ Add a part</Btn>}
    </div>
  ) : (
    <div className="inv-empty">
      <strong>No matching parts</strong>
      <p>{f.q.trim() ? <>Nothing matches “{f.q.trim()}”. Check the spelling, or add it if the team has it.</> : "No part matches these filters."}</p>
      <div className="k-row">
        <Btn onClick={clear}>Clear search &amp; filters</Btn>
        {!data.readOnly && f.q.trim() && <Btn kind="primary" href={`${partHref("new", true)}&name=${encodeURIComponent(f.q.trim())}`}>+ Add “{f.q.trim()}”</Btn>}
      </div>
    </div>
  );

  return (
    <Screen>
      <PageHeader title="Parts Inventory" sub={sub} actions={!data.readOnly && <Btn kind="primary" href={partHref("new", true)}>+ Add part</Btn>} />
      <Message message={data.message} />

      <SearchBox value={f.q} onChange={(q) => set({ q })} placeholder="Search parts, tags, locations…" />
      <div className="k-row inv-filters">
        <Collections data={data} filter={f} activeId={collectionId} setActiveId={setCollectionId} apply={(next) => { setF(next); setShown(PAGE); }} counts={collectionCounts} />
        <FilterMenu label="Category" options={categories} selected={f.categoryIds} onChange={(categoryIds) => set({ categoryIds })} />
        <TagFilter data={data} selected={f.tagIds} mode={f.tagMode} onChange={(tagIds, tagMode) => set({ tagIds, tagMode })} />
        <FilterMenu label="Location" options={locationOptions} selected={f.locationIds} onChange={(locationIds) => set({ locationIds })} />
        <FilterMenu label="Supplier" options={suppliers} selected={f.supplierIds} onChange={(supplierIds) => set({ supplierIds })} />
        <button type="button" className="k-chip" aria-pressed={f.lowStock} onClick={() => set({ lowStock: !f.lowStock })}>Low stock <b>{low.length}</b></button>
        <button type="button" className="k-chip" aria-pressed={f.needsCheck} onClick={() => set({ needsCheck: !f.needsCheck })}>Needs check <b>{needsCheck.length}</b></button>
      </div>
      {filtered && (
        <p className="inv-matches" role="status">
          {plural(results.length, "match", "matches")}
          <button type="button" className="k-link" onClick={clear}>Clear search &amp; filters</button>
        </p>
      )}

      {low.length > 0 && !f.lowStock && (
        <section className="inv-low" aria-label="Low stock">
          <header>
            <span className="inv-low-title">LOW STOCK · {low.length}</span>
            {!data.readOnly && <AddToBom data={data} items={low.map((p) => ({ name: String(p.name), quantity: wantedFor(p) }))} label={`Add all ${low.length} parts to BOM`} count={low.length} note="low stock" />}
          </header>
          <div className="inv-low-list">
            {low.slice(0, 6).map((p) => (
              <div key={p.id} className="inv-low-item">
                <a href={partHref(p.id)}><Frame>{p.imageId ? <Photo imageId={String(p.imageId)} width={96} alt="" className="inv-framepic" /> : <NoPhoto />}</Frame></a>
                <span className="inv-low-name"><a href={partHref(p.id)}><strong>{String(p.name)}</strong></a><span>{data.where(p.locationId) || "No location"}</span></span>
                <span className="inv-low-side">
                  <span className="inv-low-qty">{Number(p.quantity)} / {Number(p.lowStockThreshold)}</span>
                  {!data.readOnly && <AddToBom data={data} items={[{ name: String(p.name), quantity: wantedFor(p) }]} note="low stock" />}
                </span>
              </div>
            ))}
          </div>
        </section>
      )}

      <DataTable
        key={f.q.trim() ? "match" : "all"}
        columns={columns}
        rows={results.slice(0, shown)}
        rowKey={(p) => p.id}
        sort={f.q.trim() ? undefined : { key: "name", dir: "asc" }}
        statusKey="quantity"
        empty={empty}
        actionsWidth={data.readOnly ? undefined : "auto"}
        actions={data.readOnly ? undefined : (p) => (
          <>
            <AddToBom data={data} items={[{ name: String(p.name), quantity: Math.max(1, wantedFor(p)) }]} note={isLow(p) ? "low stock" : "Parts"} />
            <a className="inv-iconbtn" href={partHref(p.id, true)} title="Edit" aria-label="Edit"><Pencil /></a>
          </>
        )}
      />
      {results.length > shown && <div><Btn onClick={() => setShown((n) => n + 100)}>Show more ({Math.min(100, results.length - shown)} more)</Btn></div>}
      {previewId && <PartPreview data={data} list={results} id={previewId} onShow={setPreviewId} onClose={() => setPreviewId("")} />}
    </Screen>
  );
}
