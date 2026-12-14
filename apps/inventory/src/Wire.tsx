// Design > Wire Inventory (and the wire edit form): spools by gauge, colour, insulation and place, with their approximate length.
// The list is /apps/inventory/wire; the edit form is /apps/inventory/wire?id=<spool>&edit=1 (or ?new=1).
import { useMemo, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, DataTable, FilterMenu, Screen, SearchBox, type Column, PageHeader } from "@team6220/ui";
import { Card, FieldL, FormGrid, FormHeader } from "./FormShell";
import { Frame, Pencil, Spool } from "./icons";
import { AddToBom } from "./controls";
import { LocationField, ListField, listEntries, saveError } from "./forms";
import { buildIndex } from "./search";
import { Message, plural, type InventoryData } from "./shared";

export const wireHref = (id: string, edit = false) => `/apps/inventory/wire?id=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

/** "12 AWG black": the name it was given, or its gauge and colour. */
export const wireName = (data: InventoryData, w: Row) => String(w.name || "").trim() || [data.name("lists", w.gaugeId), String(w.typeColor || "").toLowerCase()].filter(Boolean).join(" ") || "Wire";
const lengthOf = (data: InventoryData, w: Row) => `${Number(w.approxLength)} ${data.name("lists", w.lengthUnitId) || "ft"}`;

export function Wire({ data }: { data: InventoryData }) {
  const query = new URLSearchParams(location.search);
  if (query.get("new") === "1" && !data.readOnly) return <WireEdit data={data} />;
  const spool = data.get("wire", query.get("id") ?? undefined);
  if (query.get("edit") === "1" && spool && !data.readOnly) return <WireEdit data={data} spool={spool} />;
  return <WireList data={data} />;
}

function WireList({ data }: { data: InventoryData }) {
  const spools = data.active("wire");
  const [q, setQ] = useState("");
  const [f, setF] = useState<{ gauge: string[]; color: string[]; insulation: string[]; place: string[] }>({ gauge: [], color: [], insulation: [], place: [] });
  const index = useMemo(() => buildIndex(spools, (w) => [[wireName(data, w), 5], [data.name("lists", w.gaugeId), 3], [w.typeColor, 3], [w.insulation, 3], [data.where(w.locationId), 2], [w.description, 1]]), [data.tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const inside = (id: string) => { const set = new Set(f.place); for (const l of data.tables.locations) if (f.place.includes(l.parentId)) set.add(l.id); return set.has(id); };
  const rows = index.query(q).map((x) => x.rec).filter((w) => (!f.gauge.length || f.gauge.includes(w.gaugeId)) && (!f.color.length || f.color.includes(String(w.typeColor))) && (!f.insulation.length || f.insulation.includes(String(w.insulation))) && (!f.place.length || inside(w.locationId)));
  const distinct = (field: "typeColor" | "insulation") => [...new Set(spools.map((w) => String(w[field] || "")).filter(Boolean))].sort().map((v) => ({ id: v, label: v }));
  const areas = data.tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const placeOptions = areas.flatMap((a) => {
    const kids = data.tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder));
    return [{ id: a.id, label: `${a.name}${kids.length ? " (all)" : ""}` }, ...kids.map((l) => ({ id: l.id, label: `  ${l.name}` }))];
  });
  const gaugeNumber = (w: Row) => parseFloat(data.name("lists", w.gaugeId)) || 0;

  const columns: Column<Row>[] = [
    { key: "name", label: "Wire", width: "minmax(0, 1.6fr)", menu: ["text"], value: (w) => wireName(data, w), render: (w) => (
      <span className="inv-partcell">
        <a href={data.readOnly ? wireHref(w.id) : wireHref(w.id, true)} className="inv-partpic" aria-label={`Open ${wireName(data, w)}`} onClick={(e) => { if (data.readOnly) e.preventDefault(); }}><Frame><Spool color={String(w.typeColor || "")} /></Frame></a>
        <span>{wireName(data, w)}</span>
      </span>
    ) },
    { key: "gauge", label: "Gauge", width: "minmax(0, 0.9fr)", menu: ["num", "group"], value: gaugeNumber, text: (w) => data.name("lists", w.gaugeId), render: (w) => data.name("lists", w.gaugeId) },
    { key: "color", label: "Color", width: "minmax(0, 1.1fr)", menu: ["text", "group"], value: (w) => String(w.typeColor || ""), render: (w) => String(w.typeColor || "") },
    { key: "insulation", label: "Insulation", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (w) => String(w.insulation || ""), render: (w) => String(w.insulation || "") },
    { key: "location", label: "Location", width: "minmax(0, 1.3fr)", menu: ["text", "group"], value: (w) => data.where(w.locationId), render: (w) => data.where(w.locationId) },
    { key: "length", label: "Length", width: "90px", menu: ["num"], value: (w) => Number(w.approxLength), text: (w) => lengthOf(data, w), render: (w) => lengthOf(data, w) },
  ];

  return (
    <Screen>
      <PageHeader title="Wire Inventory" sub={plural(spools.length, "spool")} actions={!data.readOnly && <Btn kind="primary" href="/apps/inventory/wire?new=1">+ Add wire</Btn>} />
      <Message message={data.message} />
      <SearchBox value={q} onChange={setQ} placeholder="Search wire" />
      <div className="k-row inv-filters">
        <FilterMenu label="Gauge" options={listEntries(data, "wireGauge").map((l) => ({ id: l.id, label: String(l.value) }))} selected={f.gauge} onChange={(gauge) => setF({ ...f, gauge })} />
        <FilterMenu label="Color" options={distinct("typeColor")} selected={f.color} onChange={(color) => setF({ ...f, color })} />
        <FilterMenu label="Insulation" options={distinct("insulation")} selected={f.insulation} onChange={(insulation) => setF({ ...f, insulation })} />
        <FilterMenu label="Location" options={placeOptions} selected={f.place} onChange={(place) => setF({ ...f, place })} />
      </div>
      <DataTable
        key={q.trim() ? "match" : "all"}
        columns={columns}
        rows={rows}
        rowKey={(w) => w.id}
        sort={q.trim() ? undefined : { key: "name", dir: "asc" }}
        empty={spools.length === 0 ? "No wire yet. Add the first spool." : "No wire matches."}
        actionsWidth={data.readOnly ? undefined : "auto"}
        actions={data.readOnly ? undefined : (w) => <><AddToBom data={data} items={[{ name: wireName(data, w), quantity: 1 }]} note="Wire" /><a className="inv-iconbtn" href={wireHref(w.id, true)} title="Edit" aria-label="Edit"><Pencil /></a></>}
      />
    </Screen>
  );
}

function WireEdit({ data, spool }: { data: InventoryData; spool?: Row }) {
  const [name, setName] = useState(String(spool?.name ?? ""));
  const [gaugeId, setGaugeId] = useState(String(spool?.gaugeId ?? ""));
  const [length, setLength] = useState(String(spool?.approxLength ?? 0));
  const [unitId, setUnitId] = useState(String(spool?.lengthUnitId ?? ""));
  const [color, setColor] = useState(String(spool?.typeColor ?? ""));
  const [insulation, setInsulation] = useState(String(spool?.insulation ?? ""));
  const [locationId, setLocationId] = useState(String(spool?.locationId ?? ""));
  const [description, setDescription] = useState(String(spool?.description ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const back = "/apps/inventory/wire";
  const known = (field: "typeColor" | "insulation") => [...new Set(data.tables.wire.map((w) => String(w[field] || "")).filter(Boolean))].sort();

  async function save() {
    setBusy(true);
    setError("");
    const input = { name, gaugeId, approxLength: Number(length) || 0, lengthUnitId: unitId, typeColor: color, insulation, locationId, description };
    try {
      const saved = await (spool ? data.write(() => data.svc.update("wire", spool.id, input, Number(spool.version))) : data.write(() => data.svc.create("wire", input)));
      if (saved) location.assign(back);
      else setBusy(false);
    } catch (err) { setError(saveError(err)); setBusy(false); }
  }
  async function archive() {
    if (!spool || !window.confirm(`Archive this wire? It leaves the list but can be restored in Settings.`)) return;
    if (await data.write(() => data.svc.archive("wire", spool.id))) location.assign(back);
  }

  return (
    <Screen>
      <FormHeader crumb="Wire" href={back} title={spool ? "Edit wire" : "Add wire"} sub={spool ? wireName(data, spool) : undefined} cancelHref={back} save={{ label: "Save wire", disabled: busy || !gaugeId, onClick: () => void save() }} />
      <datalist id="inv-colors">{known("typeColor").map((c) => <option key={c} value={c} />)}</datalist>
      <datalist id="inv-insulations">{known("insulation").map((c) => <option key={c} value={c} />)}</datalist>
      <FormGrid
        error={error}
        main={
          <>
            <Card>
              <FieldL label="Name" hint="Optional. Without one it shows as its gauge and colour."><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></FieldL>
              <ListField data={data} label="Gauge" listKey="wireGauge" value={gaugeId} onChange={setGaugeId} required />
              <FieldL label="Approximate length"><input aria-label="Approximate length" type="number" min={0} step="any" value={length} onChange={(e) => setLength(e.target.value)} /></FieldL>
              <ListField data={data} label="Length unit" listKey="unit" value={unitId} onChange={setUnitId} />
              <FieldL label="Color"><input aria-label="Color" list="inv-colors" value={color} onChange={(e) => setColor(e.target.value)} maxLength={80} /></FieldL>
              <FieldL label="Insulation"><input aria-label="Insulation" list="inv-insulations" value={insulation} onChange={(e) => setInsulation(e.target.value)} maxLength={40} placeholder="Silicone, PVC…" /></FieldL>
              <LocationField data={data} value={locationId} onChange={setLocationId} />
            </Card>
            <Card cols={1}>
              <FieldL label="Description"><textarea aria-label="Description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></FieldL>
            </Card>
            {spool && <div><button type="button" className="inv-btn is-small is-danger" onClick={() => void archive()}>Archive this wire</button></div>}
          </>
        }
      />
    </Screen>
  );
}
