// Design > Wire Inventory (and the wire edit form): spools by gauge, type (CAN bus, power…), colour and place, with their length in feet.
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

/** The kinds of wire people pick from; anything else is typed under "Other". */
export const WIRE_TYPES = ["CAN bus", "Power"];
/** The colours wire comes in. CAN bus has two (yellow and green). */
export const WIRE_COLORS = ["Black", "Red", "White", "Yellow", "Green", "Blue", "Orange", "Purple", "Brown", "Gray"];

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
  const [f, setF] = useState<{ gauge: string[]; color: string[]; kind: string[]; place: string[] }>({ gauge: [], color: [], kind: [], place: [] });
  const index = useMemo(() => buildIndex(spools, (w) => [[wireName(data, w), 5], [data.name("lists", w.gaugeId), 3], [w.typeColor, 3], [w.wireType, 3], [data.where(w.locationId), 2], [w.description, 1]]), [data.tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const inside = (id: string) => { const set = new Set(f.place); for (const l of data.tables.locations) if (f.place.includes(l.parentId)) set.add(l.id); return set.has(id); };
  const rows = index.query(q).map((x) => x.rec).filter((w) => (!f.gauge.length || f.gauge.includes(w.gaugeId)) && (!f.color.length || f.color.includes(String(w.typeColor))) && (!f.kind.length || f.kind.includes(String(w.wireType))) && (!f.place.length || inside(w.locationId)));
  const distinct = (field: "typeColor" | "wireType") => [...new Set(spools.map((w) => String(w[field] || "")).filter(Boolean))].sort().map((v) => ({ id: v, label: v }));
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
    { key: "kind", label: "Type", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (w) => String(w.wireType || ""), render: (w) => String(w.wireType || "") },
    { key: "color", label: "Color", width: "minmax(0, 1.1fr)", menu: ["text", "group"], value: (w) => String(w.typeColor || ""), render: (w) => String(w.typeColor || "") },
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
        <FilterMenu label="Type" options={distinct("wireType")} selected={f.kind} onChange={(kind) => setF({ ...f, kind })} />
        <FilterMenu label="Color" options={distinct("typeColor")} selected={f.color} onChange={(color) => setF({ ...f, color })} />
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
  const startType = String(spool?.wireType ?? "");
  const startColors = String(spool?.typeColor ?? "").split("/").map((c) => c.trim()).filter(Boolean);
  const [name, setName] = useState(String(spool?.name ?? ""));
  const [gaugeId, setGaugeId] = useState(String(spool?.gaugeId ?? ""));
  const [kind, setKind] = useState(!startType ? "" : WIRE_TYPES.includes(startType) ? startType : "Other");
  const [otherKind, setOtherKind] = useState(WIRE_TYPES.includes(startType) ? "" : startType);
  const [color, setColor] = useState(startColors[0] ?? "");
  const [color2, setColor2] = useState(startColors[1] ?? "");
  const [length, setLength] = useState(String(spool?.approxLength ?? ""));
  const [locationId, setLocationId] = useState(String(spool?.locationId ?? ""));
  const [description, setDescription] = useState(String(spool?.description ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const back = "/apps/inventory/wire";
  const feet = listEntries(data, "unit").find((u) => String(u.value).toLowerCase() === "ft");
  const can = kind === "CAN bus";
  /** A colour the old app typed in ("Yellow/green twisted") still shows as a choice, so editing doesn't lose it. */
  const colorChoices = (current: string) => (current && !WIRE_COLORS.includes(current) ? [current, ...WIRE_COLORS] : WIRE_COLORS);

  async function save() {
    setBusy(true);
    setError("");
    const wireType = kind === "Other" ? otherKind.trim() : kind;
    const typeColor = [color, can ? color2 : ""].filter(Boolean).join("/");
    const input = { name, gaugeId, wireType, typeColor, approxLength: Number(length) || 0, lengthUnitId: feet?.id ?? String(spool?.lengthUnitId ?? ""), locationId, description };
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
      <FormHeader crumb="Wire" href={back} title={spool ? "Edit wire" : "Add wire"} sub={spool ? wireName(data, spool) : undefined} cancelHref={back} save={{ label: "Save wire", disabled: busy || !gaugeId || !kind || (kind === "Other" && !otherKind.trim()), onClick: () => void save() }} />
      <FormGrid
        error={error}
        main={
          <>
            <Card>
              <FieldL label="Type">
                <select aria-label="Type" value={kind} onChange={(e) => setKind(e.target.value)}>
                  <option value="">Choose…</option>
                  {WIRE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                  <option value="Other">Other</option>
                </select>
              </FieldL>
              {kind === "Other" ? <FieldL label="What kind"><input aria-label="What kind of wire" value={otherKind} onChange={(e) => setOtherKind(e.target.value)} maxLength={40} placeholder="e.g. Signal, PWM" /></FieldL> : <span />}
              <ListField data={data} label="Gauge" listKey="wireGauge" value={gaugeId} onChange={setGaugeId} required />
              <FieldL label="Length (ft)" hint="About how much is on the spool."><input aria-label="Length in feet" type="number" min={0} step="any" value={length} onChange={(e) => setLength(e.target.value)} /></FieldL>
              <FieldL label={can ? "First color" : "Color"}>
                <select aria-label={can ? "First color" : "Color"} value={color} onChange={(e) => setColor(e.target.value)}>
                  <option value="">Choose…</option>
                  {colorChoices(color).map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </FieldL>
              {can ? (
                <FieldL label="Second color" hint="CAN bus is a twisted pair, usually yellow and green.">
                  <select aria-label="Second color" value={color2} onChange={(e) => setColor2(e.target.value)}>
                    <option value="">None</option>
                    {colorChoices(color2).map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </FieldL>
              ) : <span />}
              <FieldL label="Name" hint="Optional. Without one it shows as its gauge and colour."><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></FieldL>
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
