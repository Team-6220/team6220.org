// "Received": how many arrived (all of it, or only part), and what to do in Inventory: add to the part this line refills,
// make a new part, or don't track it. A partly received item stays on the waiting list until the rest arrives.
import { useEffect, useState } from "react";
import { bom, stock, type BomLine, type StockItem } from "@team6220/data";

export function ReceiveDialog({ line, onClose, onDone }: { line: BomLine; onClose: () => void; onDone: (message: string) => void }) {
  const left = line.quantity - line.receivedQty;
  const [quantity, setQuantity] = useState(String(left));
  const [parts, setParts] = useState<StockItem[] | null>(null);
  const [choice, setChoice] = useState(line.inventoryItemId); // a part's id, "new", "none", or "" (not chosen yet)
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const count = Number(quantity);

  useEffect(() => {
    stock.list().then(
      (list) => {
        setParts(list);
        // Suggest the part with the same name when this line has no part yet.
        const sameName = list.find((p) => p.name.toLowerCase() === line.name.toLowerCase());
        setChoice((current) => current || sameName?.id || "");
      },
      () => setParts([]), // Inventory can't be reached: a new part or "don't track" still work
    );
  }, [line._id]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [onClose]);

  const chosenPart = parts?.find((p) => p.id === choice);
  const into: bom.ReceiveInto | null = chosenPart ? { kind: "existing", itemId: chosenPart.id } : choice === "new" ? { kind: "new" } : choice === "none" ? { kind: "none" } : null;
  const ready = !!into && Number.isInteger(count) && count >= 1 && count <= left;

  return (
    <div className="bo-modal" role="dialog" aria-modal="true" aria-label={`Received: ${line.name}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="bo-dialog">
        <h2>Received</h2>
        <p>{line.name} · {line.receivedQty} of {line.quantity} here so far</p>
        <label className="k-field">How many arrived
          <input className="k-input" type="number" min={1} max={left} value={quantity} onChange={(e) => setQuantity(e.target.value)} />
          <small>{left} left to arrive. Type fewer if only part of it came.</small>
        </label>
        <label className="k-field">Where does it go in Inventory?
          <select className="k-input" value={choice} onChange={(e) => setChoice(e.target.value)} disabled={!parts}>
            <option value="">{parts ? "Choose…" : "Loading Inventory…"}</option>
            <option value="new">Create a new Inventory part</option>
            <option value="none">Don't track (used up or one-off)</option>
            {parts?.map((p) => <option key={p.id} value={p.id}>Add to: {p.name} (have {p.quantity})</option>)}
          </select>
        </label>
        {error && <p className="k-note k-note--bad" role="alert">{error}</p>}
        <div className="bo-dialog-btns">
          <button type="button" className="k-btn k-btn--primary" disabled={!ready || busy} onClick={() => {
            if (!into) return;
            setBusy(true);
            bom.receiveIntoInventory(line, count, into).then(onDone, (err) => { setError(err instanceof Error ? err.message : "That didn't work."); setBusy(false); });
          }}>
            {busy ? "Saving…" : chosenPart && ready ? `Received (${chosenPart.quantity} → ${chosenPart.quantity + count} in Inventory)` : "Received"}
          </button>
          <button type="button" className="k-btn" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
