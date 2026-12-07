// Design > Tools & Equipment (and Edit tool): the team's tools with a subteam and a place, and the − quantity + buttons.
// The list is /apps/inventory/tools; a tool's edit form is /apps/inventory/tools?id=<tool>&edit=1 (or ?new=1).
import { useMemo, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, DataTable, Field, Fields, FilterMenu, Note, PageHeader, Screen, SearchBox, type Column } from "@team6220/ui";
import { Qty } from "./controls";
import { LocationField, saveError } from "./forms";
import { PhotoEditor } from "./PhotoEditor";
import { Thumb } from "./photos";
import { buildIndex } from "./search";
import { Message, plural, type InventoryData } from "./shared";

export const toolHref = (id: string, edit = false) => `/apps/inventory/tools?id=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

export function Tools({ data }: { data: InventoryData }) {
  const query = new URLSearchParams(location.search);
  if (query.get("new") === "1" && !data.readOnly) return <ToolEdit data={data} />;
  const tool = data.get("tools", query.get("id") ?? undefined);
  if (query.get("edit") === "1" && tool && !data.readOnly) return <ToolEdit data={data} tool={tool} />;
  return <ToolList data={data} />;
}

function ToolList({ data }: { data: InventoryData }) {
  const tools = data.active("tools");
  const [q, setQ] = useState("");
  const [subteams, setSubteams] = useState<string[]>([]);
  const [places, setPlaces] = useState<string[]>([]);
  const index = useMemo(() => buildIndex(tools, (t) => [[t.name, 5], [t.subteam, 2], [data.where(t.locationId), 2], [t.description, 1]]), [data.tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const inside = (id: string) => { const set = new Set(places); for (const l of data.tables.locations) if (places.includes(l.parentId)) set.add(l.id); return set.has(id); };
  const rows = index.query(q).map((x) => x.rec).filter((t) => (!subteams.length || subteams.includes(t.subteam)) && (!places.length || inside(t.locationId)));
  const areas = data.tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const placeOptions = areas.flatMap((a) => {
    const kids = data.tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder));
    return [{ id: a.id, label: `${a.name}${kids.length ? " (all)" : ""}` }, ...kids.map((l) => ({ id: l.id, label: `  ${l.name}` }))];
  });

  const columns: Column<Row>[] = [
    { key: "name", label: "Tool", width: "minmax(0, 2fr)", menu: ["text"], render: (t) => <span className="inv-part"><a href={toolHref(t.id)} onClick={(e) => { if (data.readOnly) e.preventDefault(); else { e.preventDefault(); location.assign(toolHref(t.id, true)); } }} aria-label={`Open ${t.name}`}><Thumb imageId={String(t.imageId || "")} name={String(t.name)} />{String(t.name)}</a>{t.needsCheck && <span className="inv-part-flags"><span className="inv-flag is-check">Needs check</span></span>}</span> },
    { key: "subteam", label: "Subteam", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (t) => String(t.subteam || ""), render: (t) => String(t.subteam || "") },
    { key: "location", label: "Location", width: "minmax(0, 1.3fr)", menu: ["text", "group"], value: (t) => data.where(t.locationId), render: (t) => data.where(t.locationId) },
    { key: "quantity", label: "Quantity", width: "130px", menu: ["num"], value: (t) => Number(t.quantity), render: (t) => <Qty data={data} table="tools" row={t} /> },
  ];

  return (
    <Screen>
      <PageHeader title="Tools & Equipment" sub={plural(tools.length, "tool")} actions={!data.readOnly && <Btn kind="primary" href="/apps/inventory/tools?new=1">+ Add tool</Btn>} />
      <Message message={data.message} />
      <SearchBox value={q} onChange={setQ} placeholder="Search tools" />
      <div className="k-row inv-filters">
        <FilterMenu label="Subteam" options={data.subteams.map((s) => ({ id: s, label: s }))} selected={subteams} onChange={setSubteams} />
        <FilterMenu label="Location" options={placeOptions} selected={places} onChange={setPlaces} />
      </div>
      <DataTable
        key={q.trim() ? "match" : "all"}
        columns={columns}
        rows={rows}
        rowKey={(t) => t.id}
        sort={q.trim() ? undefined : { key: "name", dir: "asc" }}
        statusKey="quantity"
        empty={tools.length === 0 ? "No tools yet. Add the first one." : "No tool matches."}
        actionsWidth={data.readOnly ? undefined : "auto"}
        actions={data.readOnly ? undefined : (t) => <Btn small icon="edit" href={toolHref(t.id, true)} />}
      />
    </Screen>
  );
}

function ToolEdit({ data, tool }: { data: InventoryData; tool?: Row }) {
  const [name, setName] = useState(String(tool?.name ?? ""));
  const [quantity, setQuantity] = useState(String(tool?.quantity ?? 1));
  const [subteam, setSubteam] = useState(String(tool?.subteam ?? ""));
  const [locationId, setLocationId] = useState(String(tool?.locationId ?? ""));
  const [description, setDescription] = useState(String(tool?.description ?? ""));
  const [imageId, setImageId] = useState(String(tool?.imageId ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const back = "/apps/inventory/tools";

  async function save() {
    setBusy(true);
    setError("");
    const input = { name, quantity: Number(quantity) || 0, subteam, locationId, description };
    try {
      const saved = await (tool ? data.write(() => data.svc.update("tools", tool.id, input, Number(tool.version))) : data.write(() => data.svc.create("tools", input)));
      if (saved) {
        if (imageId !== String(tool?.imageId ?? "")) await data.write(() => data.svc.setImage("tools", (saved as Row).id, imageId));
        location.assign(back);
      } else setBusy(false);
    } catch (err) { setError(saveError(err)); setBusy(false); }
  }
  async function archive() {
    if (!tool || !window.confirm(`Archive ${tool.name}? It leaves the list but can be restored in Settings.`)) return;
    if (await data.write(() => data.svc.archive("tools", tool.id))) location.assign(back);
  }

  return (
    <Screen>
      <PageHeader
        title={tool ? "Edit tool" : "Add tool"}
        sub={tool ? String(tool.name) : undefined}
        back={{ label: "Tools", href: back }}
        actions={<>{tool && <Btn onClick={() => void archive()}>Archive</Btn>}<Btn href={back}>Cancel</Btn><Btn kind="primary" disabled={busy || !name.trim()} onClick={() => void save()}>Save tool</Btn></>}
      />
      {error && <Note tone="bad">{error}</Note>}
      <div className="inv-form">
        <Fields>
          <Field label="Name" wide><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} /></Field>
          <Field label="Quantity"><input aria-label="Quantity" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></Field>
          <Field label="Subteam">
            <select aria-label="Subteam" value={subteam} onChange={(e) => setSubteam(e.target.value)}>
              <option value="">None</option>
              {data.subteams.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </Field>
          <LocationField data={data} value={locationId} onChange={setLocationId} />
          <Field label="Description" wide><textarea aria-label="Description" rows={4} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></Field>
          <Field label="Photo" wide><PhotoEditor data={data} table="tools" id={tool?.id} imageId={imageId} onChange={setImageId} /></Field>
        </Fields>
      </div>
    </Screen>
  );
}
