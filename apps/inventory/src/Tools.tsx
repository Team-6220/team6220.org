// Design > Tools & Equipment (and Edit tool): the team's tools with a subteam and a place, and the − quantity + buttons.
// The list is /apps/inventory/tools; a tool's edit form is /apps/inventory/tools?id=<tool>&edit=1 (or ?new=1).
import { useMemo, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, DataTable, FilterMenu, PageHeader, Screen, SearchBox, type Column } from "@team6220/ui";
import { Qty } from "./controls";
import { LocationField, saveError } from "./forms";
import { PhotoEditor } from "./PhotoEditor";
import { Frame, NoPhoto, Pencil } from "./icons";
import { Photo } from "./photos";
import { buildIndex } from "./search";
import { Message, plural, type InventoryData } from "./shared";

export const toolHref = (id: string, edit = false) => `/apps/inventory/tools?id=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

import { Card, FieldL, FormGrid, FormHeader } from "./FormShell";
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
    { key: "name", label: "Tool", width: "minmax(0, 2fr)", menu: ["text"], value: (t) => String(t.name), render: (t) => (
      <span className="inv-partcell">
        <a href={toolHref(t.id)} className="inv-partpic" aria-label={`Open ${t.name}`} onClick={(e) => { e.preventDefault(); if (!data.readOnly) location.assign(toolHref(t.id, true)); }}><Frame>{t.imageId ? <Photo imageId={String(t.imageId)} width={96} alt="" className="inv-framepic" /> : <NoPhoto />}</Frame></a>
        <span className="inv-part">
          <a href={toolHref(t.id)} onClick={(e) => { e.preventDefault(); if (!data.readOnly) location.assign(toolHref(t.id, true)); }}>{String(t.name)}</a>
          {t.needsCheck ? <span className="inv-part-flags"><span className="inv-flag is-check">Needs check</span></span> : null}
        </span>
      </span>
    ) },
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
        actions={data.readOnly ? undefined : (t) => <a className="inv-iconbtn" href={toolHref(t.id, true)} title="Edit" aria-label="Edit"><Pencil /></a>}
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
      <FormHeader crumb="Tools" href={back} title={tool ? "Edit tool" : "Add tool"} sub={tool ? String(tool.name) : undefined} cancelHref={back} save={{ label: "Save tool", disabled: busy || !name.trim(), onClick: () => void save() }} />
      <FormGrid
        error={error}
        main={
          <>
            <Card>
              <FieldL label="Name"><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} /></FieldL>
              <FieldL label="Quantity"><input aria-label="Quantity" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></FieldL>
              <FieldL label="Subteam">
                <select aria-label="Subteam" value={subteam} onChange={(e) => setSubteam(e.target.value)}>
                  <option value="">None</option>
                  {data.subteams.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
              </FieldL>
              <LocationField data={data} value={locationId} onChange={setLocationId} />
            </Card>
            <Card cols={1}>
              <FieldL label="Description"><textarea aria-label="Description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></FieldL>
            </Card>
            {tool && <div><button type="button" className="inv-btn is-small is-danger" onClick={() => void archive()}>Archive this tool</button></div>}
          </>
        }
        side={<PhotoEditor data={data} table="tools" id={tool?.id} imageId={imageId} onChange={setImageId} />}
      />
    </Screen>
  );
}
