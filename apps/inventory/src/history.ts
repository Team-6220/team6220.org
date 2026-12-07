// The change log on a part's page. Quantity clicks are merged: five + clicks in a row are one line, "Quantity 4 → 9",
// written when the clicking stops (or when the page is left). Other changes are written as they happen.
import { ops } from "@team6220/data";

/** A run of clicks ends after this long without one. */
const QUIET_MS = 10_000;
const pending = new Map<string, { from: number; to: number; timer: number }>();

const write = (id: string, change: string, summary: string) => ops.logHistory({ kind: "part", id }, change, summary).catch(() => undefined);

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
