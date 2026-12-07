// Pieces the inventory's edit forms share: a storage-location picker that can add a location, a dropdown-list picker, and the
// buttons along the top of a form.
import { useState } from "react";
import type { ListKey } from "@team6220/data/inventory";
import { FieldL, Link } from "./FormShell";
import type { InventoryData } from "./shared";

/** What a failed save says: the service names each field that was wrong. */
export function saveError(err: unknown): string {
  const e = err as { message?: string; fields?: Record<string, string> };
  const fields = e?.fields ? Object.values(e.fields).join(" ") : "";
  return fields || e?.message || "That couldn't be saved.";
}

/** "Storage location": every place with its area ("Shop → Drawer A"), and "+ New location". */
export function LocationField({ data, value, onChange }: { data: InventoryData; value: string; onChange: (id: string) => void }) {
  const [fresh, setFresh] = useState<{ name: string; parentId: string } | null>(null);
  const areas = data.tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const places = areas.flatMap((a) => [a, ...data.tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder))]);
  async function add() {
    if (!fresh?.name.trim()) return;
    const made = await data.write(() => data.svc.create("locations", { name: fresh.name.trim(), parentId: fresh.parentId }));
    if (made) onChange(made.id);
    setFresh(null);
  }
  return (
    <div className="inv-formcol" style={{ gap: 6 }}>
      <FieldL label="Storage location">
        <select aria-label="Storage location" value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">None</option>
          {places.map((l) => <option key={l.id} value={l.id}>{data.where(l.id)}</option>)}
        </select>
      </FieldL>
      {fresh ? (
        <div className="inv-inline">
          <input aria-label="New location name" placeholder="New location" value={fresh.name} onChange={(e) => setFresh({ ...fresh, name: e.target.value })} />
          <select aria-label="Area" value={fresh.parentId} onChange={(e) => setFresh({ ...fresh, parentId: e.target.value })}>
            <option value="">A new area</option>
            {areas.map((a) => <option key={a.id} value={a.id}>In {String(a.name)}</option>)}
          </select>
          <button type="button" className="inv-btn is-small is-primary" onClick={() => void add()}>Add</button>
          <button type="button" className="inv-btn is-small" onClick={() => setFresh(null)}>Cancel</button>
        </div>
      ) : <Link onClick={() => setFresh({ name: "", parentId: "" })}>+ New location</Link>}
    </div>
  );
}

/** The entries of one dropdown list (units, wire gauges, fastener types…), sorted as in Settings. */
export const listEntries = (data: InventoryData, key: ListKey) => data.tables.lists.filter((l) => l.listKey === key).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));

/** A dropdown over one of the Settings lists, with "+ New…" to add an entry on the spot. */
export function ListField({ data, label, listKey, value, onChange, hint, required }: { data: InventoryData; label: string; listKey: ListKey; value: string; onChange: (id: string) => void; hint?: string; required?: boolean }) {
  const [text, setText] = useState<string | null>(null);
  async function add() {
    if (!text?.trim()) return;
    const made = await data.write(() => data.svc.create("lists", { listKey, value: text.trim() }));
    if (made) onChange(made.id);
    setText(null);
  }
  return (
    <div className="inv-formcol" style={{ gap: 6 }}>
      <FieldL label={label} hint={hint}>
        <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)} required={required}>
          <option value="">{required ? "Choose…" : "None"}</option>
          {listEntries(data, listKey).map((l) => <option key={l.id} value={l.id}>{String(l.value)}</option>)}
        </select>
      </FieldL>
      {text !== null ? (
        <div className="inv-inline">
          <input aria-label={`New ${label.toLowerCase()}`} autoFocus value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void add(); } }} />
          <button type="button" className="inv-btn is-small is-primary" onClick={() => void add()}>Add</button>
          <button type="button" className="inv-btn is-small" onClick={() => setText(null)}>Cancel</button>
        </div>
      ) : <Link onClick={() => setText("")}>+ New</Link>}
    </div>
  );
}
