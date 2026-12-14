// The change log on a part's page. Quantity clicks are merged: five + clicks in a row are one line, "Quantity 4 → 9",
// written when the clicking stops (or when the page is left). Other changes are written as they happen.
import { ops } from "@team6220/data";

/** A run of clicks ends after this long without one. */
const QUIET_MS = 10_000;
const pending = new Map<string, { from: number; to: number; timer: number }>();

const write = (id: string, change: string, summary: string) => ops.logHistory({ kind: "inventoryItem", id }, change, summary).catch(() => undefined);

/** Writes the run of quantity clicks for one part now. */
function flush(id: string) {
  const run = pending.get(id);
  if (!run) return;
  window.clearTimeout(run.timer);
  pending.delete(id);
  if (run.from !== run.to) void write(id, "quantity", `Quantity ${run.from} → ${run.to}`);
}

/** A part's quantity went from one number to another by a click. */
export function logQuantity(id: string, from: number, to: number) {
  const run = pending.get(id);
  window.clearTimeout(run?.timer);
  pending.set(id, { from: run?.from ?? from, to, timer: window.setTimeout(() => flush(id), QUIET_MS) });
}

/** Some other change (the part was edited, archived, restored). */
export const logPartChange = (id: string, change: string, summary: string) => { flush(id); return write(id, change, summary); };

if (typeof window !== "undefined") {
  const all = () => [...pending.keys()].forEach(flush);
  window.addEventListener("pagehide", all);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") all(); });
}

/** After an audit is finalized: one line on each counted part ("Audit: confirmed 4", "Audit: counted 3, was 5", "Audit: missing"). */
export async function logAudit(items: { itemTable: string; itemId: string; status: string; baselineQty: unknown; countedQty: unknown }[]) {
  for (const i of items) {
    if (i.itemTable !== "parts" || i.status === "unchecked") continue;
    const line = i.status === "confirmed" ? `Audit: confirmed ${Number(i.baselineQty)}`
      : i.status === "different" ? `Audit: counted ${Number(i.countedQty)}, was ${Number(i.baselineQty)}`
      : "Audit: missing, marked needs check";
    await write(i.itemId, "audit", line);
  }
}
