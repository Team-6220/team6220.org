// Things asked for ("Add to BOM" in Inventory, Apollo, typed in) that wait here until a person checks the details, picks a
// vendor and presses Approve, which sends each one to that vendor's box in this order.
import { useState } from "react";
import { bom, type BomPlaceholder } from "@team6220/data";
import { LinkInput, NumberInput } from "./cells";
import type { BomData } from "./Bom";

const OTHER = "\u0000other";

function Placeholder({ p, data, orderId }: { p: BomPlaceholder; data: BomData; orderId: string }) {
  const [name, setName] = useState(p.name);
  const [link, setLink] = useState(p.link);
  const [note, setNote] = useState(p.note);
  const [unitCost, setUnitCost] = useState(p.unitCost);
  const [quantity, setQuantity] = useState(p.quantity);
  const [itemType, setItemType] = useState(p.itemType);
  const preferred = bom.preferredVendor(data.preferences, { name, itemType });
  const [picked, setPicked] = useState("");
  const choice = picked || preferred?.vendor || "";
  const types = data.preferences.filter((x) => x.kind === "type");

  const save = (over: Partial<{ name: string; link: string; note: string; unitCost: number; quantity: number; itemType: string }> = {}) => {
    const next = { name, link, note, unitCost, quantity, itemType, ...over };
    if (!next.name.trim()) return setName(p.name);
    if (next.name === p.name && bom.fullLink(next.link) === p.link && next.note === p.note && next.unitCost === p.unitCost && next.quantity === p.quantity && next.itemType === p.itemType) return;
    void data.act(
      async () => void (await bom.savePlaceholder({ _id: p._id, name: next.name.trim(), link: bom.fullLink(next.link), note: next.note, unitCost: next.unitCost, quantity: next.quantity, itemType: next.itemType })),
      () => data.setPlaceholders((all) => all.map((x) => (x._id === p._id ? { ...x, name: next.name.trim(), link: bom.fullLink(next.link), note: next.note, unitCost: next.unitCost, quantity: next.quantity, itemType: next.itemType } : x))),
    );
  };
  const approve = () => void data.act(async () => {
    // What is typed now, saved first so a change made just before pressing Approve isn't lost.
    await bom.savePlaceholder({ _id: p._id, name: name.trim() || p.name, link: bom.fullLink(link), note, unitCost, quantity, itemType });
    // "New vendor…" makes an Untitled vendor box in this order, with no picture, and does not touch the vendor list.
    const vendor = choice === OTHER ? (await bom.addSection(orderId)).vendor : choice;
    await bom.approvePlaceholder(p._id, orderId, vendor);
    return `Sent ${name} to ${vendor}.`;
  }, () => data.setPlaceholders((all) => all.filter((x) => x._id !== p._id)));

  return (
    <div className="bo-ph-row">
      <div className="bo-ph-name">
        <input className="bo-in" value={name} aria-label="Item name" onChange={(e) => setName(e.target.value)} onBlur={() => save()} />
        <LinkInput value={link} onChange={setLink} onCommit={() => save()} at={{ box: p._id, row: 0, col: "link" }} label={`Link for ${p.name}`} />
        <input className="bo-in bo-note" value={note} placeholder="Add a note" aria-label="Note" onChange={(e) => setNote(e.target.value)} onBlur={() => save()} />
        <span className="bo-muted">{p.sourceNote || (p.source === "apollo" ? "Asked Apollo" : p.source === "parts" ? "Added from Parts" : `Added by ${p.requestedBy.name}`)}</span>
      </div>
      <div className="bo-ph-num">
        <NumberInput money value={unitCost} onCommit={(n) => { setUnitCost(n); save({ unitCost: n }); }} at={{ box: p._id, row: 0, col: "each" }} label="Cost of one" />
        <NumberInput value={quantity} onCommit={(n) => { setQuantity(n); save({ quantity: n }); }} at={{ box: p._id, row: 0, col: "qty" }} label="Quantity" />
      </div>
      <div className="bo-ph-vendor">
        <select className="k-input" value={choice} aria-label={`Vendor for ${p.name}`} onChange={(e) => setPicked(e.target.value)}>
          <option value="">Choose vendor…</option>
          {data.vendors.map((v) => <option key={v._id} value={v.name}>{v.name}</option>)}
          <option value={OTHER}>New vendor…</option>
        </select>
        {types.length > 0 && !p.itemType && !preferred && (
          <select className="k-input bo-type" value={itemType} aria-label="Item type" onChange={(e) => { setItemType(e.target.value); save({ itemType: e.target.value }); }}>
            <option value="">What kind of item is it?</option>
            {types.map((t) => <option key={t._id} value={t.key}>{t.key}</option>)}
          </select>
        )}
        <small className={preferred && !picked ? "bo-pref" : "bo-muted"}>{picked ? "" : preferred ? `✓ ${preferred.why}` : "No preference yet"}</small>
      </div>
      <div className="bo-ph-go">
        <button type="button" className="k-btn k-btn--primary" disabled={!choice} onClick={approve}>Approve</button>
        <button type="button" className="k-btn k-btn--icon k-btn--danger" aria-label={`Remove ${p.name}`} title="Remove" onClick={() => void data.act(() => bom.removePlaceholder(p._id), () => data.setPlaceholders((all) => all.filter((x) => x._id !== p._id)))}>×</button>
      </div>
    </div>
  );
}

export function Placeholders({ data, orderId }: { data: BomData; orderId: string }) {
  if (!data.placeholders.length) return null;
  return (
    <section className="bo-phs" aria-label="Placeholders">
      <div className="bo-phs-head">
        <h2>Placeholders <span className="bo-count-pill">{data.placeholders.length}</span></h2>
        <span>Added with Add to BOM or Apollo. Check the details, pick a vendor, and press Approve to send each one to it.</span>
      </div>
      {data.placeholders.map((p) => <Placeholder key={p._id} p={p} data={data} orderId={orderId} />)}
    </section>
  );
}
