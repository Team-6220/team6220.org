import { describe, expect, it } from "vitest";
import { changePackingList, packingRowsOf } from "../src/inventory/packing-list";

const row = (id: string, packed = false) => ({ id, name: id, packed }) as any;

describe("the packing list as one stored item", () => {
  it("reads rows out of the stored value, and an empty list when nothing is stored", () => {
    expect(packingRowsOf(null)).toEqual([]);
    expect(packingRowsOf({ rows: [row("a")] })).toHaveLength(1);
  });

  it("applies a change and saves it", async () => {
    let stored: unknown = { rows: [row("a"), row("b")] };
    await changePackingList(async () => stored, async (v) => { stored = v; }, (rows) => rows.map((r) => (r.id === "a" ? { ...r, packed: true } : r)));
    expect(packingRowsOf(stored).map((r) => r.packed)).toEqual([true, false]);
  });

  it("applies the change again on top of someone else's when they saved at the same moment", async () => {
    let stored: unknown = { rows: [row("a"), row("b")] };
    let rival = true;
    await changePackingList(
      async () => stored,
      async (v) => {
        stored = v;
        if (rival) { rival = false; stored = { rows: packingRowsOf(v).map((r) => (r.id === "b" ? { ...r, packed: true } : { ...r, packed: false })) }; } // the other person's save lands over ours
      },
      (rows) => rows.map((r) => (r.id === "a" ? { ...r, packed: true } : r)),
    );
    expect(packingRowsOf(stored).map((r) => r.packed)).toEqual([true, true]);
  });
});
