// Vendor preferences: the list of vendors (each can have a small picture), the vendor each kind of item usually goes to,
// and the vendor for specific items. Placeholders use these, so if everything is right it takes one click to send them on.
import { useEffect, useState } from "react";
import { bom, type BomPreference, type BomVendor } from "@team6220/data";
import { Icon, Note, PageHeader, Screen, Section } from "@team6220/ui";
import type { BomData } from "./Bom";

/** A picture file, drawn small (96 px, kept in proportion) and returned as a PNG data address. */
async function smallPicture(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("That picture couldn't be read."));
      el.src = url;
    });
    const size = 96;
    const scale = Math.min(size / (img.naturalWidth || size), size / (img.naturalHeight || size));
    const w = Math.max(1, Math.round((img.naturalWidth || size) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || size) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")?.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

function VendorRow({ vendor, data, editable }: { vendor: BomVendor; data: BomData; editable: boolean }) {
  const [name, setName] = useState(vendor.name);
  useEffect(() => setName(vendor.name), [vendor.name]);
  const save = (change: { name?: string; icon?: string }) => data.actAll(async () => void (await bom.saveVendor({ _id: vendor._id, name: change.name ?? vendor.name, icon: change.icon ?? vendor.icon })));
  return (
    <div className="bo-vrow">
      <span className="bo-vicon">{vendor.icon ? <img src={vendor.icon} alt="" /> : <Icon name="box" />}</span>
      {editable ? (
        <input className="bo-in" value={name} aria-label="Vendor name" onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() && name !== vendor.name ? void save({ name: name.trim() }) : setName(vendor.name)} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      ) : <span>{vendor.name}</span>}
      {editable && (
        <span className="bo-vbtns">
          <label className="k-btn k-btn--small">
            {vendor.icon ? "Change picture" : "Add picture"}
            <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/gif" hidden onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void smallPicture(file).then((icon) => save({ icon }), (err) => data.say(err instanceof Error ? err.message : "That didn't work.", "bad"));
            }} />
          </label>
          {vendor.icon && <button type="button" className="k-btn k-btn--small" onClick={() => void save({ icon: "" })}>Remove picture</button>}
          <button type="button" className="k-btn k-btn--small k-btn--icon k-btn--danger" aria-label={`Remove ${vendor.name}`} title="Remove" onClick={() => window.confirm(`Take ${vendor.name} off the vendor list? Orders keep their boxes.`) && void data.actAll(async () => void (await bom.removeVendor(vendor._id)))}><Icon name="x" /></button>
        </span>
      )}
    </div>
  );
}

function PreferenceTable({ title, rows, data, editable, kind }: { title: string; rows: BomPreference[]; data: BomData; editable: boolean; kind: "type" | "item" }) {
  if (!rows.length && !editable) return null;
  return (
    <Section title={title}>
      <div className="bo-table">
        <div className="bo-trow bo-trow--pref bo-trow--head"><span>{kind === "type" ? "Item type" : "Item"}</span><span>Preferred vendor</span><span /></div>
        {rows.map((p) => (
          <div key={p._id} className="bo-trow bo-trow--pref">
            <span>{p.key}</span>
            {editable ? (
              <select className="k-input" value={p.vendor} aria-label={`Preferred vendor for ${p.key}`} onChange={(e) => void data.actAll(async () => void (await bom.savePreference({ _id: p._id, kind: p.kind, key: p.key, vendor: e.target.value })))}>
                {data.vendors.map((v) => <option key={v._id} value={v.name}>{v.name}</option>)}
              </select>
            ) : <span>{p.vendor}</span>}
            <span>{editable && <button type="button" className="k-btn k-btn--small k-btn--icon k-btn--danger" aria-label={`Remove ${p.key}`} title="Remove" onClick={() => void data.actAll(() => bom.removePreference(p._id))}><Icon name="x" /></button>}</span>
          </div>
        ))}
        {!rows.length && <div className="bo-trow"><span className="bo-muted">None yet.</span></div>}
      </div>
    </Section>
  );
}

export function Prefs({ data }: { data: BomData }) {
  const lead = data.me.roles.lead;
  const [newVendor, setNewVendor] = useState("");
  const [kind, setKind] = useState<"type" | "item">("item");
  const [key, setKey] = useState("");
  const [vendor, setVendor] = useState("");
  const [history, setHistory] = useState<{ name: string; vendor: string; times: number }[]>([]);
  useEffect(() => { void bom.itemHistory().then((h) => setHistory(h.vendors), () => undefined); }, []);
  const taken = new Set(data.preferences.filter((p) => p.kind === "item").map((p) => bom.nameKey(p.key)));
  const ideas = history.filter((h) => !taken.has(bom.nameKey(h.name)) && data.vendors.some((v) => v.name.toLowerCase() === h.vendor.toLowerCase())).slice(0, 8);

  return (
    <Screen>
      <PageHeader title="Vendor preferences" sub="The vendor an item goes to by default. New placeholders use these, so if everything is right it takes one click to send them on." />
      {!lead && <Note>Only leads change these. You can read them.</Note>}

      <Section title="Vendors">
        <div className="bo-vlist">
          {data.vendors.map((v) => <VendorRow key={v._id} vendor={v} data={data} editable={lead} />)}
          {!data.vendors.length && <p className="bo-muted">No vendors yet.</p>}
        </div>
        {lead && (
          <form className="bo-addrow" onSubmit={(e) => { e.preventDefault(); if (newVendor.trim()) void data.actAll(async () => { await bom.saveVendor({ name: newVendor.trim() }); setNewVendor(""); }); }}>
            <input className="k-input" value={newVendor} onChange={(e) => setNewVendor(e.target.value)} placeholder="Add a vendor (a picture is optional)" aria-label="New vendor name" />
            <button type="submit" className="k-btn k-btn--primary" disabled={!newVendor.trim()}>Add vendor</button>
          </form>
        )}
      </Section>

      <PreferenceTable title="Item types" kind="type" rows={data.preferences.filter((p) => p.kind === "type")} data={data} editable={lead} />
      <PreferenceTable title="Specific items" kind="item" rows={data.preferences.filter((p) => p.kind === "item")} data={data} editable={lead} />

      {lead && (
        <Section title="Add a preference">
          <form className="bo-addpref" onSubmit={(e) => { e.preventDefault(); if (key.trim() && vendor) void data.actAll(async () => { await bom.savePreference({ kind, key: key.trim(), vendor }); setKey(""); }); }}>
            <label className="k-field">Applies to
              <select className="k-input" value={kind} onChange={(e) => setKind(e.target.value as "type" | "item")}>
                <option value="item">One specific item</option>
                <option value="type">A kind of item</option>
              </select>
            </label>
            <label className="k-field">{kind === "item" ? "Item" : "Item type"}
              <input className="k-input" value={key} onChange={(e) => setKey(e.target.value)} list="bo-history" placeholder={kind === "item" ? "Start typing: suggestions come from old orders" : "For example: Bearings"} />
              <datalist id="bo-history">{history.map((h) => <option key={h.name} value={h.name} />)}</datalist>
            </label>
            <label className="k-field">Preferred vendor
              <select className="k-input" value={vendor} onChange={(e) => setVendor(e.target.value)}>
                <option value="">Choose vendor…</option>
                {data.vendors.map((v) => <option key={v._id} value={v.name}>{v.name}</option>)}
              </select>
            </label>
            <button type="submit" className="k-btn k-btn--primary" disabled={!key.trim() || !vendor}>Save preference</button>
          </form>
          {ideas.length > 0 && (
            <div className="bo-ideas">
              <small>Suggested from old orders. Click one to fill it in:</small>
              <div>{ideas.map((h) => (
                <button key={h.name} type="button" className="bo-idea" onClick={() => { setKind("item"); setKey(h.name); setVendor(data.vendors.find((v) => v.name.toLowerCase() === h.vendor.toLowerCase())?.name ?? ""); }}>
                  {h.name} → {h.vendor} <small>· ordered {h.times} {h.times === 1 ? "time" : "times"}</small>
                </button>
              ))}</div>
            </div>
          )}
        </Section>
      )}
    </Screen>
  );
}
