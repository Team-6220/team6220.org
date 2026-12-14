// Design > Fastener Reference (and the fastener edit form): what sizes of screws, nuts and washers the team has. No quantities, so
// audits skip it. The list is /apps/inventory/fasteners; the edit form is /apps/inventory/fasteners?id=<fastener>&edit=1 (or ?new=1).
import { useMemo, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, DataTable, FilterMenu, PageHeader, Screen, SearchBox, type Column } from "@team6220/ui";
import { AddToBom } from "./controls";
import { Card, FieldL, FormGrid, FormHeader } from "./FormShell";
import { FastenerIcon, Frame, Pencil } from "./icons";
import { ListField, listEntries, saveError } from "./forms";
import { buildIndex } from "./search";
import { Message, plural, type InventoryData } from "./shared";

/** "Nylock Nut" → "Nylock nut", as the design writes it after a size. */
const sentenceCase = (s: string) => (s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : s);

export const fastenerHref = (id: string, edit = false) => `/apps/inventory/fasteners?id=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

/** "#10-32 × 1/2 in" for a screw; "#10-32 Nylock nut" for something with no length. */
export function fastenerName(data: InventoryData, f: Row): string {
  const size = data.name("lists", f.threadSizeId);
  const pitch = String(data.name("lists", f.pitchId)).replace(/\s*TPI$/i, "");
  const thread = [size, pitch].filter(Boolean).join("-");
  const length = String(f.length || "").trim();
  return length ? `${thread} × ${length} ${data.name("lists", f.lengthUnitId) || "in"}`.trim() : `${thread} ${sentenceCase(data.name("lists", f.typeId))}`.trim();
}

export function Fasteners({ data }: { data: InventoryData }) {
  const query = new URLSearchParams(location.search);
  if (query.get("new") === "1" && !data.readOnly) return <FastenerEdit data={data} />;
  const fastener = data.get("fasteners", query.get("id") ?? undefined);
  if (query.get("edit") === "1" && fastener && !data.readOnly) return <FastenerEdit data={data} fastener={fastener} />;
  return <FastenerList data={data} />;
}

function FastenerList({ data }: { data: InventoryData }) {
  const rows0 = data.active("fasteners");
  const [q, setQ] = useState("");
  const [f, setF] = useState<{ type: string[]; size: string[]; length: string[]; pitch: string[]; material: string[] }>({ type: [], size: [], length: [], pitch: [], material: [] });
  const lengthLabel = (r: Row) => (String(r.length || "").trim() ? `${String(r.length).trim()} ${data.name("lists", r.lengthUnitId) || "in"}` : "—");
  const pitchLabel = (r: Row) => (r.pitchId ? (/TPI$/i.test(data.name("lists", r.pitchId)) ? data.name("lists", r.pitchId) : `${data.name("lists", r.pitchId)} TPI`) : "—");
  const index = useMemo(() => buildIndex(rows0, (r) => [[fastenerName(data, r), 5], [data.name("lists", r.typeId), 4], [data.name("lists", r.threadSizeId), 3], [data.name("lists", r.materialId), 2], [r.description, 1]]), [data.tables]); // eslint-disable-line react-hooks/exhaustive-deps
  const rows = index.query(q).map((x) => x.rec).filter((r) => (!f.type.length || f.type.includes(r.typeId)) && (!f.size.length || f.size.includes(r.threadSizeId)) && (!f.length.length || f.length.includes(lengthLabel(r))) && (!f.pitch.length || f.pitch.includes(r.pitchId)) && (!f.material.length || f.material.includes(r.materialId)));
  const opts = (key: "fastenerType" | "threadSize" | "threadPitch" | "fastenerMaterial") => listEntries(data, key).map((l) => ({ id: l.id, label: String(l.value) }));
  const lengths = [...new Set(rows0.map(lengthLabel).filter((l) => l !== "—"))].sort((a, b) => parseFloat(a) - parseFloat(b)).map((l) => ({ id: l, label: l }));

  const columns: Column<Row>[] = [
    { key: "name", label: "Fastener", width: "minmax(0, 2fr)", menu: ["text"], value: (r) => fastenerName(data, r), render: (r) => (
      <span className="inv-partcell">
        <Frame><FastenerIcon type={data.name("lists", r.typeId)} /></Frame>
        <a className="inv-plain" href={data.readOnly ? fastenerHref(r.id) : fastenerHref(r.id, true)} onClick={(e) => { if (data.readOnly) e.preventDefault(); }}>{fastenerName(data, r)}</a>
      </span>
    ) },
    { key: "type", label: "Type", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (r) => data.name("lists", r.typeId), render: (r) => data.name("lists", r.typeId) },
    { key: "diameter", label: "Diameter", width: "minmax(0, 1fr)", menu: ["num", "group"], text: (r) => data.name("lists", r.threadSizeId), value: (r) => parseFloat(String(data.name("lists", r.threadSizeId)).replace("#", "")) || 0, render: (r) => data.name("lists", r.threadSizeId) },
    { key: "length", label: "Length", width: "minmax(0, 1fr)", menu: ["num", "group"], text: (r) => (lengthLabel(r) === "—" ? "" : lengthLabel(r)), value: (r) => Number(r.lengthValue) || 0, render: lengthLabel },
    { key: "pitch", label: "Pitch", width: "minmax(0, 1fr)", menu: ["num", "group"], text: (r) => (r.pitchId ? pitchLabel(r) : ""), value: (r) => parseFloat(data.name("lists", r.pitchId)) || 0, render: pitchLabel },
    { key: "material", label: "Material", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (r) => data.name("lists", r.materialId), render: (r) => data.name("lists", r.materialId) },
  ];

  return (
    <Screen>
      <PageHeader title="Fastener Reference" sub={`${plural(rows0.length, "fastener")} on hand · no quantities, so audits skip it`} actions={!data.readOnly && <Btn kind="primary" href="/apps/inventory/fasteners?new=1">+ Add fastener</Btn>} />
      <Message message={data.message} />
      <SearchBox value={q} onChange={setQ} placeholder="Search fasteners" />
      <div className="k-row inv-filters">
        <FilterMenu label="Type" options={opts("fastenerType")} selected={f.type} onChange={(type) => setF({ ...f, type })} />
        <FilterMenu label="Diameter" options={opts("threadSize")} selected={f.size} onChange={(size) => setF({ ...f, size })} />
        <FilterMenu label="Length" options={lengths} selected={f.length} onChange={(length) => setF({ ...f, length })} />
        <FilterMenu label="Pitch" options={opts("threadPitch")} selected={f.pitch} onChange={(pitch) => setF({ ...f, pitch })} />
        <FilterMenu label="Material" options={opts("fastenerMaterial")} selected={f.material} onChange={(material) => setF({ ...f, material })} />
      </div>
      <DataTable
        key={q.trim() ? "match" : "all"}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={q.trim() ? undefined : { key: "name", dir: "asc" }}
        empty={rows0.length === 0 ? "No fasteners yet. Add the first one." : "No fastener matches."}
        actionsWidth={data.readOnly ? undefined : "auto"}
        actions={data.readOnly ? undefined : (r) => <><AddToBom data={data} items={[{ name: fastenerName(data, r), quantity: 1 }]} note="Fasteners" /><a className="inv-iconbtn" href={fastenerHref(r.id, true)} title="Edit" aria-label="Edit"><Pencil /></a></>}
      />
    </Screen>
  );
}

function FastenerEdit({ data, fastener }: { data: InventoryData; fastener?: Row }) {
  const [typeId, setTypeId] = useState(String(fastener?.typeId ?? ""));
  const [threadSizeId, setThreadSizeId] = useState(String(fastener?.threadSizeId ?? ""));
  const [pitchId, setPitchId] = useState(String(fastener?.pitchId ?? ""));
  const [length, setLength] = useState(String(fastener?.length ?? ""));
  const [lengthUnitId, setLengthUnitId] = useState(String(fastener?.lengthUnitId ?? ""));
  const [materialId, setMaterialId] = useState(String(fastener?.materialId ?? ""));
  const [description, setDescription] = useState(String(fastener?.description ?? ""));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const back = "/apps/inventory/fasteners";

  async function save() {
    setBusy(true);
    setError("");
    const input = { typeId, threadSizeId, pitchId, length, lengthUnitId, materialId, description };
    try {
      const saved = await (fastener ? data.write(() => data.svc.update("fasteners", fastener.id, input, Number(fastener.version))) : data.write(() => data.svc.create("fasteners", input)));
      if (saved) location.assign(back);
      else setBusy(false);
    } catch (err) { setError(saveError(err)); setBusy(false); }
  }
  async function archive() {
    if (!fastener || !window.confirm("Archive this fastener? It leaves the list but can be restored in Settings.")) return;
    if (await data.write(() => data.svc.archive("fasteners", fastener.id))) location.assign(back);
  }

  return (
    <Screen>
      <FormHeader crumb="Fasteners" href={back} title={fastener ? "Edit fastener" : "Add fastener"} sub={fastener ? fastenerName(data, fastener) : undefined} cancelHref={back} save={{ label: "Save fastener", disabled: busy || !typeId || !threadSizeId, onClick: () => void save() }} />
      <FormGrid
        error={error}
        main={
          <>
            <Card>
              <ListField data={data} label="Type" listKey="fastenerType" value={typeId} onChange={setTypeId} required />
              <ListField data={data} label="Diameter" listKey="threadSize" value={threadSizeId} onChange={setThreadSizeId} required hint="The thread size, like #10 or 1/4 in." />
              <FieldL label="Length" hint="Leave blank for a nut or washer."><input aria-label="Length" value={length} onChange={(e) => setLength(e.target.value)} placeholder="1 1/2" maxLength={30} /></FieldL>
              <ListField data={data} label="Length unit" listKey="unit" value={lengthUnitId} onChange={setLengthUnitId} />
              <ListField data={data} label="Pitch" listKey="threadPitch" value={pitchId} onChange={setPitchId} />
              <ListField data={data} label="Material" listKey="fastenerMaterial" value={materialId} onChange={setMaterialId} />
            </Card>
            <Card cols={1}>
              <FieldL label="Description"><textarea aria-label="Description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></FieldL>
            </Card>
            {fastener && <div><button type="button" className="inv-btn is-small is-danger" onClick={() => void archive()}>Archive this fastener</button></div>}
          </>
        }
      />
    </Screen>
  );
}
