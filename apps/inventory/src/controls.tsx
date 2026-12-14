// Small controls the inventory lists share: the − quantity + buttons, and "Add to BOM".
import { useRef, useState } from "react";
import { bom } from "@team6220/data";
import type { Row, TableKey } from "@team6220/data/inventory";
import { logQuantity } from "./history";
import { emptyChanges, type InventoryData } from "./shared";

/** − 5 +: changes the quantity by one. It shows at once and is saved in the background. Guests see just the number. */
export function Qty({ data, table, row, step = 1, unit }: { data: InventoryData; table: TableKey; row: Row; step?: number; unit?: string }) {
  const field = table === "wire" ? "approxLength" : "quantity";
  const q = Number(row[field]) || 0;
  const change = (delta: number) => {
    const next = Math.max(0, Math.round((q + delta) * 1000) / 1000);
    if (next === q) return;
    if (table === "parts") logQuantity(row.id, q, next);
    void data.write(() => data.svc.adjustQuantity(table, row.id, next - q), emptyChanges(table, { ...row, [field]: next, updatedAt: new Date().toISOString() }));
  };
  if (data.readOnly) return <span className="inv-qty"><b>{q}{unit ? ` ${unit}` : ""}</b></span>;
  return (
    <span className="inv-qty">
      <button type="button" className="inv-step" aria-label={`One fewer ${row.name ?? ""}`.trim()} disabled={q <= 0} onClick={() => change(-step)}>−</button>
      <b aria-live="polite">{q}{unit ? ` ${unit}` : ""}</b>
      <button type="button" className="inv-step" aria-label={`One more ${row.name ?? ""}`.trim()} onClick={() => change(step)}>+</button>
    </span>
  );
}

const BOMB = (
  <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="10.5" cy="14.5" r="7.5" fill="currentColor" />
    <path d="M15 8.6L17.2 6.4" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M17.2 6.4c1.8-1.8 3.6-.4 2.2 1S18.6 4 20.4 3c.8-.5 1.6-.4 2.2.2" fill="none" stroke="#c9c9d6" strokeWidth="1.2" strokeLinecap="round" />
    <path d="M22.6 .6l.6 1.5 1.5.6-1.5.6-.6 1.5-.6-1.5-1.5-.6 1.5-.6z" fill="#ffa300" />
  </svg>
);

/** A burst of sparks from a button (the design's "Add to BOM" fun). Skipped for people who asked for less motion. */
function burst(button: HTMLElement) {
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const spark = (css: string, from: Keyframe, to: Keyframe, ms: number) => {
    const p = document.createElement("span");
    p.style.cssText = `position:absolute;left:50%;top:50%;pointer-events:none;z-index:99999;${css}`;
    button.appendChild(p);
    p.animate([from, to], { duration: ms, easing: "ease-out", fill: "forwards" }).onfinish = () => p.remove();
  };
  spark("width:20px;height:20px;margin:-10px 0 0 -10px;border-radius:50%;border:3px solid #ffa300", { transform: "scale(0.4)", opacity: 1 }, { transform: "scale(4.5)", opacity: 0 }, 650);
  const colours = ["#ffa300", "#ff5a36", "#ffffff", "#ffd58a"];
  for (let i = 0; i < 22; i++) {
    const angle = (i / 22) * Math.PI * 2;
    const distance = 35 + (i % 5) * 12;
    spark(`width:9px;height:9px;margin:-4px 0 0 -4px;border-radius:50%;background:${colours[i % 4]};box-shadow:0 0 8px ${colours[i % 4]}`, { transform: "translate(0,0) scale(1)", opacity: 1 }, { transform: `translate(${Math.cos(angle) * distance}px,${Math.sin(angle) * distance}px) scale(0.3)`, opacity: 0 }, 700 + (i % 4) * 60);
  }
}

/**
 * "Add to BOM": asks for these on the BOM, where each waits as a placeholder until someone picks the vendor and approves it.
 * With a `label` it is a wide button ("Add all 2 parts to BOM"); without, the small bomb.
 */
export function AddToBom({ data, items, label, note, count, big }: { data: InventoryData; items: { name: string; quantity: number }[]; label?: string; note?: string; count?: number; big?: boolean }) {
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  async function add() {
    if (busy || !items.length) return;
    setBusy(true);
    if (button.current) burst(button.current);
    try {
      let merged = 0;
      for (const item of items) {
        const done = await bom.addPlaceholder({ name: item.name, quantity: Math.max(1, Math.floor(item.quantity)), source: "parts", sourceNote: note ? `Added from Inventory · ${note}` : "Added from Inventory" });
        if (done.merged) merged += 1;
      }
      data.say(`${items.length === 1 ? items[0].name : `${items.length} parts`} ${merged ? "added to what was already waiting" : "added"} on the BOM. Pick the vendor there and press Approve.`);
    } catch (err) {
      data.say(err instanceof Error ? err.message : "That couldn't be added to the BOM.", "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <button ref={button} type="button" className={`inv-bom${count || big ? " is-all" : ""}${big ? " is-big" : ""}`} title={label ?? "Add to BOM"} aria-label={label ?? "Add to BOM"} disabled={busy} onClick={() => void add()}>
      {BOMB}
      {count ? <span>×{count}</span> : null}
    </button>
  );
}
