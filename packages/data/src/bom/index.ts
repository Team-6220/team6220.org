// bom: the functions /apps/bom uses. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-BOM.
//
//   import { bom } from "@team6220/data";
//   const boms = await bom.listBoms();
//   const detail = await bom.getOrder(orderId);        // the order, its vendor sections and their lines
//   await bom.signLines([lineId1, lineId2]);            // Mentors and Boosters; checked on the server
//
// Reading goes straight to Wix. Every change goes through the ops API (backend/apps-script/ops-api/Bom.gs),
// because members can read the bom_* collections but not write them.
import "./mock"; // registers the demo data and demo rules (only used in demo mode)
import * as stock from "../inventory/stock";
import { callOps, store } from "../ops";
import type { Me } from "../ops/types";
import { bySortOrder, byLineOrder, cantSign, itemSuggestions, totalCost, vendorHistory, type ItemSuggestion } from "./rules";
import type { ImportedOrder } from "./import";
import type { Bom, Line, LineInput, Order, OrderDetail, Placeholder, Preference, Section, SignResult, Vendor } from "./types";

/** Every BOM, newest season first. */
export async function listBoms(): Promise<Bom[]> {
  return (await store().list<Bom>("bom_boms")).sort((a, b) => b.season.localeCompare(a.season) || a.name.localeCompare(b.name));
}

/** Everything in one BOM at once (its orders, their vendor boxes and lines), for the lists that run across orders. */
export async function loadBom(bomId: string): Promise<{ orders: Order[]; sections: Section[]; lines: Line[] }> {
  const [allOrders, allSections, allLines] = await Promise.all([store().list<Order>("bom_orders"), store().list<Section>("bom_sections"), store().list<Line>("bom_lines")]);
  const orders = allOrders.filter((o) => o.bomId === bomId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const sections = allSections.filter((s) => orders.some((o) => o._id === s.orderId)).sort(bySortOrder);
  return { orders, sections, lines: byLineOrder(allLines.filter((l) => sections.some((s) => s._id === l.sectionId))) };
}

/** The orders of one BOM, oldest first. */
export async function listOrders(bomId: string): Promise<Order[]> {
  const orders = await store().list<Order>("bom_orders");
  return orders.filter((o) => o.bomId === bomId).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** One order with its vendor sections and lines, or null if it no longer exists. */
export async function getOrder(orderId: string): Promise<OrderDetail | null> {
  const [orders, sections, lines] = await Promise.all([
    store().list<Order>("bom_orders"),
    store().list<Section>("bom_sections"),
    store().list<Line>("bom_lines"),
  ]);
  const order = orders.find((o) => o._id === orderId);
  if (!order) return null;
  return {
    order,
    sections: sections
      .filter((s) => s.orderId === orderId)
      .sort(bySortOrder)
      .map((section) => ({ section, lines: byLineOrder(lines.filter((l) => l.sectionId === section._id)) })),
  };
}

// ----- changes (each is checked by the server; the comment says who may make it) -----

/** Leads. */
export async function saveBom(bom: { _id?: string; name: string; season?: string; status?: Bom["status"] }): Promise<Bom> {
  return (await callOps<{ bom: Bom }>("saveBom", { bom })).bom;
}

/** Leads. The order is numbered automatically and starts with the default vendor sections. */
export async function createOrder(order: { bomId: string; projectId?: string; customName?: string }): Promise<Order> {
  return (await callOps<{ order: Order }>("createOrder", { order })).order;
}

/** Team members. Leave the vendor out for "other": an Untitled vendor box to rename on the page. */
export async function addSection(orderId: string, vendor?: string): Promise<Section> {
  return (await callOps<{ section: Section }>("addSection", { orderId, vendor })).section;
}

/** Team members. Names a vendor box; not once something in it is ordered. */
export async function renameSection(sectionId: string, vendor: string): Promise<Section> {
  return (await callOps<{ section: Section }>("renameSection", { sectionId, vendor })).section;
}

/** Team members. Takes away an empty vendor box. */
export async function removeSection(sectionId: string): Promise<void> {
  await callOps("removeSection", { sectionId });
}

/** Team members. The people who built the order say it is ready for Mentors and Boosters to sign. */
export async function finalizeOrder(orderId: string): Promise<Order> {
  return (await callOps<{ order: Order }>("finalizeOrder", { orderId })).order;
}

/** The person who finalized it, or a lead. Back to editing, as long as nothing is ordered. */
export async function reopenOrder(orderId: string): Promise<Order> {
  return (await callOps<{ order: Order }>("reopenOrder", { orderId })).order;
}

/** Team members. Drags a row to a new place in its vendor box: after another row, "^" for the top, "" for the bottom. */
export async function reorderLine(lineId: string, afterLineId: string): Promise<Line> {
  return (await callOps<{ line: Line }>("reorderLine", { lineId, afterLineId })).line;
}

/** Team members. Moves lines that aren't ordered to another order (into its box for the same vendor). */
export async function moveLines(lineIds: string[], orderId: string): Promise<Line[]> {
  return (await callOps<{ lines: Line[] }>("moveLines", { lineIds, orderId })).lines;
}

/**
 * Team members. Adds a line, or changes one that isn't ordered yet. Changing the item, link, cost or quantity
 * of a signed line removes its signatures; `signaturesCleared` says when that happened.
 */
export async function saveLine(line: LineInput & { afterLineId?: string }): Promise<{ line: Line; signaturesCleared: boolean }> {
  return callOps("saveLine", { line });
}

/** Team members. Adds many new lines to one vendor section at once (pasted rows). All or nothing. */
export async function addLines(sectionId: string, lines: Omit<LineInput, "sectionId" | "_id">[], afterLineId = ""): Promise<Line[]> {
  return (await callOps<{ lines: Line[] }>("addLines", { sectionId, lines, afterLineId })).lines;
}

// ----- placeholders, vendors and preferences -----

/** What was asked for and isn't sent to a vendor yet, oldest first. */
export async function listPlaceholders(bomId: string): Promise<Placeholder[]> {
  return (await store().list<Placeholder>("bom_placeholders")).filter((p) => p.bomId === bomId).sort((a, b) => String(a._createdDate ?? "").localeCompare(String(b._createdDate ?? "")));
}

export type PlaceholderInput = { name: string; quantity?: number; link?: string; unitCost?: number; note?: string; itemType?: string; source?: Placeholder["source"]; sourceNote?: string; bomId?: string };

/** Team members, and Apollo. Asking for something already waiting adds to its quantity (`merged`). */
export async function addPlaceholder(input: PlaceholderInput): Promise<{ placeholder: Placeholder; merged: boolean }> {
  return callOps("addPlaceholder", input);
}

/** Team members. Fixes the details before approving. */
export async function savePlaceholder(placeholder: Pick<Placeholder, "_id" | "name" | "link" | "quantity" | "unitCost" | "note" | "itemType">): Promise<Placeholder> {
  return (await callOps<{ placeholder: Placeholder }>("savePlaceholder", { placeholder })).placeholder;
}

export async function removePlaceholder(placeholderId: string): Promise<void> {
  await callOps("removePlaceholder", { placeholderId });
}

/** Team members. Sends it to a vendor's box in an order as a new line. */
export async function approvePlaceholder(placeholderId: string, orderId: string, vendor: string): Promise<{ line: Line; section: Section }> {
  return callOps("approvePlaceholder", { placeholderId, orderId, vendor });
}

/** The suppliers, in the order they were added. */
export async function listVendors(): Promise<Vendor[]> {
  return (await store().list<Vendor>("bom_vendors")).sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
}

/** Leads. */
export async function saveVendor(vendor: { _id?: string; name: string; icon?: string }): Promise<Vendor> {
  return (await callOps<{ vendor: Vendor }>("saveVendor", { vendor })).vendor;
}

export async function removeVendor(vendorId: string): Promise<void> {
  await callOps("removeVendor", { vendorId });
}

/** Where things usually go: item types first, then specific items. */
export async function listPreferences(): Promise<Preference[]> {
  return (await store().list<Preference>("bom_preferences")).sort((a, b) => a.key.localeCompare(b.key));
}

/** Leads. */
export async function savePreference(preference: { _id?: string; kind: Preference["kind"]; key: string; vendor: string }): Promise<Preference> {
  return (await callOps<{ preference: Preference }>("savePreference", { preference })).preference;
}

export async function removePreference(preferenceId: string): Promise<void> {
  await callOps("removePreference", { preferenceId });
}

/** Everything ever bought, for suggestions while typing an item name and for "Suggested from old orders". */
export async function itemHistory(): Promise<{ suggestions: ItemSuggestion[]; vendors: { name: string; vendor: string; times: number }[] }> {
  const [lines, sections] = await Promise.all([store().list<Line>("bom_lines"), store().list<Section>("bom_sections")]);
  const vendorOf = (sectionId: string) => sections.find((s) => s._id === sectionId)?.vendor ?? "";
  return { suggestions: itemSuggestions(lines, vendorOf), vendors: vendorHistory(lines, vendorOf) };
}

/** Team members, and only for a line nobody has signed. */
export async function removeLine(lineId: string): Promise<void> {
  await callOps("removeLine", { lineId });
}

/** Leads. Takes a line back to "not signed, not ordered". */
export async function reopenLine(lineId: string): Promise<Line> {
  return (await callOps<{ line: Line }>("reopenLine", { lineId })).line;
}

/** Mentors and Boosters. Signs many lines at once; lines that can't be signed are skipped with the reason. */
export async function signLines(lineIds: string[]): Promise<SignResult> {
  return callOps<SignResult>("signLines", { lineIds });
}

/** Mentors and Boosters. Gives "Approval to Order" for one vendor section. */
export async function approveSection(sectionId: string): Promise<Section> {
  return (await callOps<{ section: Section }>("approveSection", { sectionId })).section;
}

/** Mentors and Boosters. The store's order total for a vendor box, with tax and shipping. Lines can be ticked Ordered after this. */
export async function setTotal(args: { sectionId: string; finalTotal: number; orderDate?: string; expectedArrival?: string }): Promise<Section> {
  return (await callOps<{ section: Section }>("setTotal", args)).section;
}

/** Mentors and Boosters. Ticks lines as ordered, or unticks them if nothing arrived yet. */
export async function setOrdered(lineIds: string[], ordered: boolean): Promise<Line[]> {
  return (await callOps<{ lines: Line[] }>("setOrdered", { lineIds, ordered })).lines;
}

/** Team members. Records that ordered items arrived; part of a line can be received. */
export async function receiveLines(items: { lineId: string; quantity: number; inventoryItemId?: string }[]): Promise<Line[]> {
  return (await callOps<{ lines: Line[] }>("receiveLines", { items })).lines;
}

/** For the "Needs you" list on the dashboard: lines this person could sign, and ordered lines not received yet. */
export async function needsMe(me: Me): Promise<{ toSign: number; toReceive: number }> {
  const lines = await store().list<Line>("bom_lines");
  return {
    toSign: me.roles.approver ? lines.filter((l) => cantSign(l, me.id) === "").length : 0,
    toReceive: lines.filter((l) => l.orderedAt && l.receivedQty < l.quantity).length,
  };
}

/** Per project: what its orders asked for and what was really paid. For project pages. */
export async function spendingByProject(): Promise<Map<string, { requested: number; paid: number }>> {
  const [orders, sections, lines] = await Promise.all([
    store().list<Order>("bom_orders"),
    store().list<Section>("bom_sections"),
    store().list<Line>("bom_lines"),
  ]);
  const totals = new Map<string, { requested: number; paid: number }>();
  for (const order of orders) {
    if (!order.projectId) continue;
    const mine = sections.filter((s) => s.orderId === order._id);
    const sum = totals.get(order.projectId) ?? { requested: 0, paid: 0 };
    sum.requested += totalCost(lines.filter((l) => mine.some((s) => s._id === l.sectionId)));
    sum.paid += mine.reduce((n, s) => n + (s.finalTotal ?? 0), 0);
    totals.set(order.projectId, sum);
  }
  return totals;
}

/** What to do in Inventory when a line arrives. */
export type ReceiveInto =
  | { kind: "existing"; itemId: string }
  | { kind: "new" }
  | { kind: "none" };

/**
 * Receives part or all of one line AND puts it into Inventory, as the person chose:
 * add to an existing part, create a new part, or don't track it. Returns a sentence saying what happened.
 *
 * The BOM is marked first, then Inventory is changed. If the second step fails, the message says so plainly,
 * so the stock can be added by hand instead of being silently wrong.
 */
export async function receiveIntoInventory(line: Line, quantity: number, into: ReceiveInto): Promise<string> {
  if (into.kind === "none") {
    await receiveLines([{ lineId: line._id, quantity, inventoryItemId: "" }]);
    return `Received ${quantity} × ${line.name}. Not tracked in Inventory.`;
  }
  if (into.kind === "existing") {
    await receiveLines([{ lineId: line._id, quantity, inventoryItemId: into.itemId }]);
    try {
      const item = await stock.add(into.itemId, quantity);
      return `Received ${quantity} × ${line.name}. Inventory: ${item.name} is now ${item.quantity}.`;
    } catch {
      throw new Error(`Marked as received, but Inventory could not be updated. Add ${quantity} to the part by hand in Inventory.`);
    }
  }
  await receiveLines([{ lineId: line._id, quantity }]);
  try {
    const item = await stock.create({ name: line.name, quantity, description: line.link });
    await receiveLinesLink(line._id, item.id);
    return `Received ${quantity} × ${line.name}. Added "${item.name}" to Inventory; set its category and location there.`;
  } catch {
    throw new Error(`Marked as received, but the Inventory part could not be created. Add "${line.name}" by hand in Inventory.`);
  }
}

/** Remembers which Inventory part a received line refills, without receiving any more of it. */
async function receiveLinesLink(lineId: string, inventoryItemId: string): Promise<void> {
  await callOps("linkLineToInventory", { lineId, inventoryItemId });
}

/** Leads. Saves one tab of an old BOM sheet (already read with parseSheetRows) as a new order. */
export async function importOrder(bomId: string, customName: string, imported: ImportedOrder): Promise<Order> {
  return (await callOps<{ order: Order }>("importOrder", { bomId, customName, sections: imported.sections })).order;
}

export * from "./rules";
export { orderToSheetRows, toCsv } from "./export";
export { parseSheetRows, parseCsv, type ImportedOrder } from "./import";
export { linesToTsv, parsePastedRows, type PastedRows } from "./paste";
export type * from "./types";
