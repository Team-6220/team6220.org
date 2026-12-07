// How a raw-material piece is named and described, shared by the list and the edit form.
import type { RawKind, Row } from "@team6220/data/inventory";
import type { InventoryData } from "./shared";

export const kindOf = (r: Row): RawKind => (r.kind as RawKind) || "sheet";
export const unitOf = (data: InventoryData, r: Row) => data.name("lists", r.dimUnitId) || "in";
export const thicknessOf = (data: InventoryData, r: Row) => (r.thickness ? `${r.thickness} ${data.name("lists", r.thicknessUnitId) || "in"}` : "");

/** A piece that came from cutting something else, or is a plain odd shape, rather than a full stock size. */
export const isLeftover = (r: Row) => (r.shape as { kind?: string } | undefined)?.kind === "traced" || /leftover|offcut/i.test(String(r.description ?? ""));

/** What the piece is called: "6061 Aluminum", "1 × 1 Aluminum tube", "1/2 in hex shaft". */
export const rawTitle = (data: InventoryData, r: Row) => (kindOf(r) === "sheet" ? data.name("lists", r.materialTypeId) || "Unknown material" : String(r.name || data.name("lists", r.materialTypeId)));

/** The line under the name: "1/8 in · 24 × 12 in", "1/16 in wall · 36 in", "6061 Aluminum · 36 in". */
export function rawSub(data: InventoryData, r: Row): string {
  const unit = unitOf(data, r);
  const leftover = isLeftover(r) ? " leftover" : "";
  switch (kindOf(r)) {
    case "sheet": {
      const size = r.length && r.width ? `${r.length} × ${r.width} ${unit}` : "";
      return [thicknessOf(data, r), isLeftover(r) && (r.shape as { kind?: string } | undefined)?.kind === "traced" ? "leftover" : size].filter(Boolean).join(" · ");
    }
    case "tube": return [thicknessOf(data, r) && `${thicknessOf(data, r)} wall`, `${r.length} ${unit}${leftover}`].filter(Boolean).join(" · ");
    default: return [data.name("lists", r.materialTypeId), `${r.length} ${unit}${leftover}`].filter(Boolean).join(" · ");
  }
}

