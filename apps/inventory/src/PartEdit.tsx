// Design > Edit part (and "Add part"): name, quantity, warning level, category, supplier, tags, location, search aliases, description, photo.
import { useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Screen } from "@team6220/ui";
import { Card, FieldL, FormGrid, FormHeader, Link } from "./FormShell";
import { saveError } from "./forms";
import { logPartChange } from "./history";
import { PhotoEditor } from "./PhotoEditor";
import { partHref, type InventoryData } from "./shared";

/** "Edited name, supplier": the fields whose value is different now. */
function changedFields(before: Row, input: Record<string, unknown>): string {
  const labels: Record<string, string> = { name: "name", quantity: "quantity", lowStockThreshold: "warning level", categoryId: "category", supplierId: "supplier", tagIds: "tags", locationId: "location", aliases: "search aliases", description: "description" };
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? "") === JSON.stringify(b ?? "");
  const names = Object.keys(labels).filter((k) => !same(before[k], input[k])).map((k) => labels[k]);
  return names.length ? `Edited ${names.join(", ")}` : "Saved with no changes";
}

export function PartEdit({ data, part }: { data: InventoryData; part?: Row }) {
  const [name, setName] = useState(String(part?.name ?? new URLSearchParams(location.search).get("name") ?? ""));
  const [quantity, setQuantity] = useState(String(part?.quantity ?? 0));
  const [threshold, setThreshold] = useState(part?.lowStockThreshold === "" || part?.lowStockThreshold == null ? "" : String(part.lowStockThreshold));
  const [categoryId, setCategoryId] = useState(String(part?.categoryId ?? ""));
  const [supplierId, setSupplierId] = useState(String(part?.supplierId ?? ""));
  const [tagIds, setTagIds] = useState<string[]>((part?.tagIds as string[]) ?? []);
  const [locationId, setLocationId] = useState(String(part?.locationId ?? ""));
  const [aliases, setAliases] = useState(String(part?.aliases ?? ""));
  const [description, setDescription] = useState(String(part?.description ?? ""));
  const [imageId, setImageId] = useState(String(part?.imageId ?? ""));
  const [tagText, setTagText] = useState("");
  const [newSupplier, setNewSupplier] = useState("");
  const [newLocation, setNewLocation] = useState<{ name: string; parentId: string } | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const categories = data.tables.categories.slice().sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder));
  const suppliers = data.tables.suppliers.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const places = data.tables.locations.filter((l) => !l.parentId).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)).flatMap((a) => [a, ...data.tables.locations.filter((l) => l.parentId === a.id).sort((x, y) => Number(x.sortOrder) - Number(y.sortOrder))]);
  const areas = data.tables.locations.filter((l) => !l.parentId);
  const known = data.tables.tags.slice().sort((a, b) => String(a.name).localeCompare(String(b.name)));
  const typed = tagText.trim();
  const matching = typed ? known.filter((t) => !tagIds.includes(t.id) && String(t.name).toLowerCase().includes(typed.toLowerCase())).slice(0, 6) : [];
  const exact = known.find((t) => String(t.name).toLowerCase() === typed.toLowerCase());

  async function createTag() {
    if (!typed || exact) return;
    try {
      const made = await data.write(() => data.svc.create("tags", { name: typed, categoryId }));
      if (made) setTagIds((ids) => [...ids, made.id]);
      setTagText("");
    } catch (err) { setError(saveError(err)); }
  }
  async function createSupplier() {
    if (!newSupplier.trim()) return;
    const made = await data.write(() => data.svc.create("suppliers", { name: newSupplier.trim() }));
    if (made) setSupplierId(made.id);
    setNewSupplier("");
  }
  async function createLocation() {
    if (!newLocation?.name.trim()) return;
    const made = await data.write(() => data.svc.create("locations", { name: newLocation.name.trim(), parentId: newLocation.parentId }));
    if (made) setLocationId(made.id);
    setNewLocation(null);
  }

  async function save() {
    setBusy(true);
    setError("");
    const input = { name, quantity: Number(quantity) || 0, lowStockThreshold: threshold === "" ? null : Number(threshold), categoryId, supplierId, tagIds, locationId, aliases, description };
    try {
      const saved = await (part ? data.write(() => data.svc.update("parts", part.id, input, Number(part.version))) : data.write(() => data.svc.create("parts", input)));
      if (saved) {
        if (imageId !== String(part?.imageId ?? "")) await data.write(() => data.svc.setImage("parts", (saved as Row).id, imageId));
        if (part) await logPartChange(part.id, "edit", changedFields(part, input));
        location.assign(partHref((saved as Row).id));
      }
      else setBusy(false);
    } catch (err) {
      setError(saveError(err));
      setBusy(false);
    }
  }

  return (
    <Screen>
      <FormHeader crumb="Parts" href="/apps/inventory" title={part ? "Edit part" : "Add part"} sub={part ? String(part.name) : undefined} cancelHref={part ? partHref(part.id) : "/apps/inventory"} save={{ label: "Save part", disabled: busy || !name.trim(), onClick: () => void save() }} />
      <FormGrid
        error={error}
        main={
          <>
            <Card>
              <FieldL label="Name"><input aria-label="Name" value={name} onChange={(e) => setName(e.target.value)} maxLength={150} /></FieldL>
              <FieldL label="Quantity"><input aria-label="Quantity" type="number" min={0} step={1} value={quantity} onChange={(e) => setQuantity(e.target.value)} /></FieldL>
              <FieldL label="Low-stock warning at" hint="Flag when quantity is at or below this."><input aria-label="Low-stock warning at" type="number" min={0} step={1} value={threshold} onChange={(e) => setThreshold(e.target.value)} /></FieldL>
              <FieldL label="Category">
                <select aria-label="Category" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  <option value="">None</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{String(c.name)}</option>)}
                </select>
              </FieldL>
              <FieldL label="Supplier">
                <select aria-label="Supplier" value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
                  <option value="">None</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{String(s.name)}</option>)}
                </select>
              </FieldL>
            </Card>

            <div className="inv-field">
              Tags
              <div className="inv-taginput">
                {tagIds.map((t) => <span key={t} className="inv-chip">{data.name("tags", t)}<button type="button" title="Remove" aria-label={`Remove ${data.name("tags", t)}`} onClick={() => setTagIds(tagIds.filter((x) => x !== t))}>×</button></span>)}
                <input aria-label="Add a tag" placeholder="Type to search or create a tag…" value={tagText} onChange={(e) => setTagText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (matching[0]) { setTagIds([...tagIds, matching[0].id]); setTagText(""); } else void createTag(); } }} />
              </div>
              {typed && (
                <div className="inv-suggest" role="listbox" aria-label="Tags">
                  {matching.map((t) => <button key={t.id} type="button" role="option" aria-selected="false" onClick={() => { setTagIds([...tagIds, t.id]); setTagText(""); }}>{String(t.name)}</button>)}
                  {!exact && <button type="button" role="option" aria-selected="false" onClick={() => void createTag()}>+ Create “{typed}”</button>}
                </div>
              )}
              <span className="inv-fieldhint">Type to search, or create a new tag{typed && !exact ? <>: <Link onClick={() => void createTag()}>+ Create “{typed}”</Link></> : "."}</span>
            </div>

            <div className="inv-formcol" style={{ gap: 6 }}>
              <FieldL label="Storage location">
                <select aria-label="Storage location" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
                  <option value="">None</option>
                  {places.map((l) => <option key={l.id} value={l.id}>{data.where(l.id)}</option>)}
                </select>
              </FieldL>
              {newLocation ? (
                <div className="inv-inline">
                  <input aria-label="New location name" placeholder="New location" value={newLocation.name} onChange={(e) => setNewLocation({ ...newLocation, name: e.target.value })} />
                  <select aria-label="Area" value={newLocation.parentId} onChange={(e) => setNewLocation({ ...newLocation, parentId: e.target.value })}>
                    <option value="">A new area</option>
                    {areas.map((a) => <option key={a.id} value={a.id}>In {String(a.name)}</option>)}
                  </select>
                  <button type="button" className="inv-btn is-small is-primary" onClick={() => void createLocation()}>Add</button>
                  <button type="button" className="inv-btn is-small" onClick={() => setNewLocation(null)}>Cancel</button>
                </div>
              ) : <Link onClick={() => setNewLocation({ name: "", parentId: "" })}>+ New location</Link>}
            </div>

            <div className="inv-formcol" style={{ gap: 6 }}>
              <FieldL label="New supplier" hint="Only if the supplier isn't in the list above"><input aria-label="New supplier" value={newSupplier} onChange={(e) => setNewSupplier(e.target.value)} /></FieldL>
              <Link onClick={() => void createSupplier()}>+ New supplier</Link>
            </div>

            <Card cols={1}>
              <FieldL label="Search aliases" hint="Other names people might search for, separated by commas."><input aria-label="Search aliases" value={aliases} onChange={(e) => setAliases(e.target.value)} maxLength={500} /></FieldL>
              <FieldL label="Description"><textarea aria-label="Description" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} /></FieldL>
            </Card>
          </>
        }
        side={<PhotoEditor data={data} table="parts" id={part?.id} imageId={imageId} onChange={setImageId} />}
      />
    </Screen>
  );
}
