// The packing list is stored as ONE Wix item (meta key "packingList": { rows: [...] }) instead of one item for each entry, so its
// ~150 lines don't count against the site's 4,000-item limit (wiki "Data limits"). Reads take the rows out of that item. A change reads
// the item, changes the rows, writes it back, then checks it is still what was written: Wix has no locks, so if someone else wrote
// at the same moment the change is applied again on top of theirs (a few tries).
import type { Row } from "./types.ts";

export const PACKING_LIST_KEY = "packingList";

/** The rows inside the stored value. */
export const packingRowsOf = (value: unknown): Row[] => {
  const rows = (value as { rows?: unknown } | null)?.rows;
  return Array.isArray(rows) ? (rows as Row[]) : [];
};

/** Reads the list, applies `change` to its rows and saves them, making sure the save was not overwritten by someone else's. */
export async function changePackingList(read: () => Promise<unknown>, write: (value: { rows: Row[] }) => Promise<void>, change: (rows: Row[]) => Row[]): Promise<void> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const next = change(packingRowsOf(await read()).map((r) => ({ ...r })));
    await write({ rows: next });
    if (JSON.stringify(packingRowsOf(await read())) === JSON.stringify(next)) return;
  }
  throw new Error("The packing list was changed by several people at once. Try again.");
}
