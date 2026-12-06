// BOM: the list of things to buy. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-BOM. SERVER ONLY.
// Ported from backend/apps-script/ops-api/Bom.gs; the answers are the same.
//
// Members can read the bom_* collections but not write them, so every change goes through here and the rules
// below are real:
//   - a line needs two signatures from two DIFFERENT people, each a Mentor or a Booster;
//   - changing what is being bought (item, link, cost, quantity) removes the signatures;
//   - only fully signed lines in a vendor section with "Approval to Order" can be marked ordered;
//   - Supervisors can look and nothing else (they never reach these functions: see the action table in handler.ts).
// The demo backend follows the same rules: packages/data/src/bom/mock.ts. Change both together.
//
// There is no lock on Wix hosting, so a read-and-change can interleave with another request. The worst case is two
// people signing the same line at the very same moment and only one signature being kept: the line then shows "1 of 2"
// and the other person signs again.
import { getRecord, money, text, wholeNumber, type Actor, type Ctx } from "./context";
import { apiError, withId, type Doc } from "./env";
import * as notify from "./notify";
import { byLineOrder, isFinalized, nameKey } from "../../bom/rules";
import { rolesFor } from "../roles";
import { BADGES } from "../../config";

export const COLLECTION_BOMS = "bom_boms";
export const COLLECTION_ORDERS = "bom_orders";
export const COLLECTION_SECTIONS = "bom_sections";
export const COLLECTION_LINES = "bom_lines";
export const COLLECTION_VENDORS = "bom_vendors";
export const COLLECTION_PREFERENCES = "bom_preferences";
export const COLLECTION_PLACEHOLDERS = "bom_placeholders";
export const BOM_COLLECTIONS = [COLLECTION_BOMS, COLLECTION_ORDERS, COLLECTION_SECTIONS, COLLECTION_LINES, COLLECTION_VENDORS, COLLECTION_PREFERENCES, COLLECTION_PLACEHOLDERS];
const COLLECTION_INVENTORY_PARTS = "inventory_parts";

export const SIGNATURES_NEEDED = 2;
const MAX_LINES_PER_REQUEST = 200;

function person(ctx: Ctx) {
  return { memberId: ctx.actor.id, name: ctx.actor.name, at: ctx.env.now().toISOString() };
}

const quantityOf = (value: unknown, message = "Quantity must be 1 or more.") => {
  const quantity = wholeNumber(value, 1, 100000);
  if (quantity === null) throw apiError("bad-request", message);
  return quantity;
};

// ---------------------------------------------------------------------------------------------------------
// BOMs, orders and vendor sections (Leads set these up; any team member can add a vendor section)
// ---------------------------------------------------------------------------------------------------------

/** { bom: { _id?, name, season, status } } -> { bom } */
export async function saveBom(ctx: Ctx, body: Doc) {
  const input = body.bom ?? {};
  const existing = input._id ? await getRecord(ctx, COLLECTION_BOMS, input._id, "BOM") : undefined;
  const bom = await ctx.data.save(COLLECTION_BOMS, {
    ...existing,
    name: text(input.name, "BOM name", 100),
    season: text(input.season, "season", 40, true),
    status: input.status === "closed" ? "closed" : "open",
  });
  ctx.log({ kind: "bom", id: String(bom._id) }, existing ? "updated" : "created", bom.name);
  return { bom };
}

/**
 * { order: { bomId, projectId?, customName? } } -> { order, sections }
 * A new order is numbered in sequence: "Order 3", or "<project name> 2" when it belongs to a project.
 * It starts with no vendor boxes: they are added as items are sent to them.
 */
export async function createOrder(ctx: Ctx, body: Doc) {
  const input = body.order ?? {};
  const bom = await getRecord(ctx, COLLECTION_BOMS, input.bomId, "BOM");
  const projectId = text(input.projectId, "project", 100, true);
  const siblings = (await ctx.data.query(COLLECTION_ORDERS, { bomId: bom._id })).filter((o) => (o.projectId || "") === projectId);
  const order = await ctx.data.insert(
    COLLECTION_ORDERS,
    withId({
      bomId: bom._id,
      projectId,
      sequence: siblings.length + 1,
      customName: text(input.customName, "order name", 80, true),
      createdAt: ctx.env.now().toISOString(),
      finalizedAt: "",
      finalizedBy: null,
    }),
  );
  ctx.log({ kind: "order", id: String(order._id) }, "created", order.customName || "");
  return { order, sections: [] };
}

function newSection(orderId: string, vendor: string, sortOrder: number): Doc {
  return { orderId, vendor, sortOrder, approval: null, orderedBy: null, orderDate: "", finalTotal: null, expectedArrival: "" };
}

/** { orderId, vendor } -> { section } */
export async function addSection(ctx: Ctx, body: Doc) {
  const order = await getRecord(ctx, COLLECTION_ORDERS, body.orderId, "order");
  const existing = await ctx.data.query(COLLECTION_SECTIONS, { orderId: order._id });
  // No name = "other": a new box called Untitled vendor (then 2, 3...) that is renamed on the page.
  const vendor = body.vendor ? text(body.vendor, "vendor name", 80) : untitledName(existing);
  if (existing.some((s) => String(s.vendor).toLowerCase() === vendor.toLowerCase())) {
    throw apiError("bad-request", `This order already has a box for ${vendor}.`);
  }
  return { section: await ctx.data.insert(COLLECTION_SECTIONS, newSection(String(order._id), vendor, existing.length)) };
}

function untitledName(existing: Doc[]): string {
  const taken = new Set(existing.map((s) => String(s.vendor).toLowerCase()));
  for (let n = 1; ; n++) {
    const name = n === 1 ? "Untitled vendor" : `Untitled vendor ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

/** { sectionId, vendor } -> { section }. Names a vendor box (the "other" boxes start as Untitled vendor). Not once something in it is ordered. */
export async function renameSection(ctx: Ctx, body: Doc) {
  const section = await getRecord(ctx, COLLECTION_SECTIONS, body.sectionId, "vendor box");
  const vendor = text(body.vendor, "vendor name", 80);
  const siblings = (await ctx.data.query(COLLECTION_SECTIONS, { orderId: section.orderId })).filter((s) => s._id !== section._id);
  if (siblings.some((s) => String(s.vendor).toLowerCase() === vendor.toLowerCase())) throw apiError("bad-request", `This order already has a box for ${vendor}.`);
  if ((await ctx.data.query(COLLECTION_LINES, { sectionId: section._id })).some((l) => l.orderedAt)) throw apiError("conflict", "Something in this box was already ordered, so it keeps its vendor.");
  return { section: await ctx.data.save(COLLECTION_SECTIONS, { ...section, vendor, approval: null }) };
}

/** { sectionId } -> {}. Takes away an empty vendor box. */
export async function removeSection(ctx: Ctx, body: Doc) {
  const section = await getRecord(ctx, COLLECTION_SECTIONS, body.sectionId, "vendor box");
  if ((await ctx.data.query(COLLECTION_LINES, { sectionId: section._id })).length) throw apiError("conflict", "Take the items out of this box first.");
  await ctx.data.remove(COLLECTION_SECTIONS, String(section._id));
  ctx.log({ kind: "bomSection", id: String(section._id) }, "removed", String(section.vendor));
  return {};
}

/** { orderId } -> { order }. The people who built the order say it is ready; Mentors and Boosters are told to sign. */
export async function finalizeOrder(ctx: Ctx, body: Doc) {
  const order = await getRecord(ctx, COLLECTION_ORDERS, body.orderId, "order");
  if (isFinalized(order as { finalizedAt?: string })) throw apiError("conflict", "This order is already finalized.");
  const saved = await ctx.data.save(COLLECTION_ORDERS, { ...order, finalizedAt: ctx.env.now().toISOString(), finalizedBy: person(ctx) });
  ctx.log({ kind: "order", id: String(order._id) }, "finalized", String(order.customName || ""));
  const signers = (await notify.membersWithBadge(ctx, [BADGES.mentor, BADGES.booster])).filter((id) => id !== ctx.actor.id);
  await notify.sendAll(ctx, [{ kind: "bom.toSign", to: signers, title: `${order.customName || `Order ${order.sequence}`} is ready for your signature`, url: "/apps/bom/sign", dedupeKey: `bom.finalized:${order._id}:${saved.finalizedAt}` }]);
  return { order: saved };
}

/** { orderId } -> { order }. Back to editing. Only the person who finalized it or a lead, and not once something is ordered. */
export async function reopenOrder(ctx: Ctx, body: Doc) {
  const order = await getRecord(ctx, COLLECTION_ORDERS, body.orderId, "order");
  const by = (order.finalizedBy as { memberId?: string } | null)?.memberId;
  if (by !== ctx.actor.id && !rolesFor(ctx.actor.badges).lead) throw apiError("forbidden", "Only the person who finalized it, or a lead, can reopen this order.");
  const sections = await ctx.data.query(COLLECTION_SECTIONS, { orderId: order._id });
  const lines = (await Promise.all(sections.map((s) => ctx.data.query(COLLECTION_LINES, { sectionId: s._id })))).flat();
  if (lines.some((l) => l.orderedAt)) throw apiError("conflict", "Something in this order was already ordered.");
  const saved = await ctx.data.save(COLLECTION_ORDERS, { ...order, finalizedAt: "", finalizedBy: null });
  ctx.log({ kind: "order", id: String(order._id) }, "reopened", String(order.customName || ""));
  return { order: saved };
}

// ---------------------------------------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------------------------------------

/** What a person types for one line, checked. `row` says which pasted row it is, for the messages. */
function cleanLine(input: Doc, sectionId: string, row?: number): Doc {
  const where = row === undefined ? "" : `Row ${row}: `;
  return {
    sectionId,
    name: text(input.name, row === undefined ? "item name" : `item name in row ${row}`, 300),
    link: text(input.link, "link", 2000, true),
    vendorPartNumber: text(input.vendorPartNumber, "part number", 80, true),
    unitCost: money(input.unitCost, row === undefined ? "Item cost" : `${where}item cost`),
    quantity: quantityOf(input.quantity, row === undefined ? undefined : `${where}quantity must be 1 or more.`),
    comments: text(input.comments, "comments", 500, true),
  };
}

/** { line: { _id?, sectionId, name, link, vendorPartNumber, unitCost, quantity, comments } } -> { line, signaturesCleared } */
export async function saveLine(ctx: Ctx, body: Doc) {
  const input = body.line ?? {};
  const existing = input._id ? await getRecord(ctx, COLLECTION_LINES, input._id, "line") : undefined;
  if (existing?.orderedAt) throw apiError("conflict", "This line was already ordered and can't be changed.");
  const section = await getRecord(ctx, COLLECTION_SECTIONS, existing ? existing.sectionId : input.sectionId, "vendor section");
  const line: Doc = { ...existing, ...cleanLine(input, String(section._id)) };
  // Changing what is being bought means the earlier signatures no longer apply.
  const changed = existing && ["name", "link", "unitCost", "quantity"].some((f) => existing[f] !== line[f]);
  const signaturesCleared = !!(changed && existing?.signatures?.length);
  if (!existing) {
    Object.assign(line, { requestedBy: person(ctx), signatures: [], orderedAt: "", receivedQty: 0, receivedAt: "", receivedBy: null, inventoryItemId: "" });
  } else if (signaturesCleared) {
    line.signatures = [];
  }
  const saved = await ctx.data.save(COLLECTION_LINES, line);
  if (!existing) await placeLines(ctx, String(section._id), [String(saved._id)], typeof input.afterLineId === "string" ? input.afterLineId : "");
  const what = existing ? (signaturesCleared ? "edited (signatures removed)" : "edited") : "added";
  ctx.log({ kind: "bomLine", id: String(saved._id) }, what, `${saved.quantity} x ${saved.name}`);
  return { line: saved, signaturesCleared };
}

/**
 * { sectionId, lines: [{ name, link, vendorPartNumber, unitCost, quantity, comments }] } -> { lines }
 * Adds many new lines to one vendor section in one request (pasting rows from a spreadsheet).
 * Every row is checked before any is saved, so a bad row never leaves half a paste behind.
 */
export async function addLines(ctx: Ctx, body: Doc) {
  const inputs: Doc[] = Array.isArray(body.lines) ? body.lines : [];
  if (!inputs.length || inputs.length > 100) throw apiError("bad-request", "Paste between 1 and 100 rows at a time.");
  const section = await getRecord(ctx, COLLECTION_SECTIONS, body.sectionId, "vendor section");
  const requestedBy = person(ctx);
  const cleaned = inputs.map((input, i) => ({
    ...cleanLine(input, String(section._id), i + 1),
    requestedBy,
    signatures: [],
    orderedAt: "",
    receivedQty: 0,
    receivedAt: "",
    receivedBy: null,
    inventoryItemId: "",
  }));
  const inserted = await ctx.data.insertMany(COLLECTION_LINES, cleaned);
  const lines = await placeLines(ctx, String(section._id), inserted.map((l) => String(l._id)), typeof body.afterLineId === "string" ? body.afterLineId : "");
  ctx.log({ kind: "bomSection", id: String(section._id) }, "pasted lines", `${lines.length} into ${section.vendor}`);
  return { lines };
}

/**
 * Puts these (already saved) lines into their vendor box: after `afterLineId`, or at the end. Every line of the box is
 * numbered 1, 2, 3... again, so lines from before positions existed fall into place too. Returns the lines as saved.
 */
async function placeLines(ctx: Ctx, sectionId: string, ids: string[], afterLineId: string): Promise<Doc[]> {
  const all = await ctx.data.query(COLLECTION_LINES, { sectionId });
  const moving = new Set(ids);
  const others = byLineOrder(all.filter((l) => !moving.has(String(l._id))));
  const added = ids.map((id) => all.find((l) => l._id === id)).filter((l): l is Doc => !!l);
  // "^" puts them first, a line's id puts them after it, and anything else ("") puts them last.
  const at = afterLineId && afterLineId !== "^" ? others.findIndex((l) => l._id === afterLineId) : -1;
  const ordered = afterLineId === "^" ? [...added, ...others] : at === -1 ? [...others, ...added] : [...others.slice(0, at + 1), ...added, ...others.slice(at + 1)];
  const numbered = ordered.map((l, i) => ({ ...l, sortOrder: i + 1 }));
  const saved = await ctx.data.saveMany(COLLECTION_LINES, numbered.filter((l, i) => ordered[i].sortOrder !== i + 1));
  return ids.map((id) => saved.find((l) => l._id === id) ?? all.find((l) => l._id === id)).filter((l): l is Doc => !!l);
}

/** { lineId, afterLineId } -> { line }. Drags a line to a new place in its vendor box: after another line, "^" for the top, "" for the bottom. */
export async function reorderLine(ctx: Ctx, body: Doc) {
  const line = await getRecord(ctx, COLLECTION_LINES, body.lineId, "line");
  const after = typeof body.afterLineId === "string" ? body.afterLineId : "";
  if (after === line._id) return { line };
  if (after && after !== "^") {
    const target = await getRecord(ctx, COLLECTION_LINES, after, "line");
    if (target.sectionId !== line.sectionId) throw apiError("bad-request", "A row can only be moved inside its own vendor box. Use Move to… for another order.");
  }
  const [placed] = await placeLines(ctx, String(line.sectionId), [String(line._id)], after);
  return { line: placed ?? line };
}

/** { lineIds, orderId } -> { lines }. Moves unordered lines to another order, into its box for the same vendor (made if missing). Signatures stay. */
export async function moveLines(ctx: Ctx, body: Doc) {
  const ids = idList(body.lineIds);
  const target = await getRecord(ctx, COLLECTION_ORDERS, body.orderId, "order");
  const lines = await ctx.data.queryIds(COLLECTION_LINES, ids);
  if (lines.length !== new Set(ids).size) throw apiError("bad-request", "One of those lines doesn't exist any more. Reload the page.");
  if (lines.some((l) => l.orderedAt)) throw apiError("conflict", "A line that was ordered can't be moved.");
  const sections = await ctx.data.queryIds(COLLECTION_SECTIONS, [...new Set(lines.map((l) => String(l.sectionId)))]);
  const into = await ctx.data.query(COLLECTION_SECTIONS, { orderId: target._id });
  const boxes = new Map(into.map((s) => [String(s.vendor).toLowerCase(), s]));
  let next = into.length;
  const moved: string[] = [];
  for (const section of sections) {
    const key = String(section.vendor).toLowerCase();
    if (section.orderId === target._id) continue;
    let box = boxes.get(key);
    if (!box) {
      box = await ctx.data.insert(COLLECTION_SECTIONS, newSection(String(target._id), String(section.vendor), next++));
      boxes.set(key, box);
    }
    const here = lines.filter((l) => l.sectionId === section._id);
    await ctx.data.saveMany(COLLECTION_LINES, here.map((l) => ({ ...l, sectionId: box!._id })));
    await placeLines(ctx, String(box._id), here.map((l) => String(l._id)), "");
    moved.push(...here.map((l) => String(l._id)));
  }
  ctx.log({ kind: "order", id: String(target._id) }, "moved lines in", `${moved.length} lines`);
  return { lines: await ctx.data.queryIds(COLLECTION_LINES, moved) };
}

/** { lineId } -> {}. Only a line nobody has signed can be removed. */
export async function removeLine(ctx: Ctx, body: Doc) {
  const line = await getRecord(ctx, COLLECTION_LINES, body.lineId, "line");
  if (line.orderedAt || (line.signatures ?? []).length) {
    throw apiError("conflict", "A signed or ordered line can't be removed. A lead can reopen it first.");
  }
  await ctx.data.remove(COLLECTION_LINES, String(line._id));
  ctx.log({ kind: "bomLine", id: String(line._id) }, "removed", line.name);
  return {};
}

/** { lineId } -> { line }. A Lead takes a line back to "not signed, not ordered", for example after a mistake. */
export async function reopenLine(ctx: Ctx, body: Doc) {
  const line = await getRecord(ctx, COLLECTION_LINES, body.lineId, "line");
  if (line.receivedQty > 0) throw apiError("conflict", "This line was already received.");
  const saved = await ctx.data.save(COLLECTION_LINES, { ...line, signatures: [], orderedAt: "" });
  ctx.log({ kind: "bomLine", id: String(line._id) }, "reopened", line.name);
  return { line: saved };
}

/** The ids of a request's list, as text, checked for length. */
function idList(value: unknown): string[] {
  const ids: string[] = Array.isArray(value) ? value.map(String) : [];
  if (!ids.length || ids.length > MAX_LINES_PER_REQUEST) throw apiError("bad-request", `Choose between 1 and ${MAX_LINES_PER_REQUEST} lines.`);
  return ids;
}

/**
 * { lineIds: [...] } -> { signed: [lines], skipped: [{ lineId, reason }], total }
 * A Mentor or Booster signs many lines in one request. Lines that can't be signed are skipped with the reason,
 * so one bad line never blocks the rest. `total` is the cost of the lines that were signed, worked out here.
 */
export async function signLines(ctx: Ctx, body: Doc) {
  const ids = idList(body.lineIds);
  const found = new Map((await ctx.data.queryIds(COLLECTION_LINES, ids)).map((l) => [String(l._id), l]));
  const editing = await editingLines(ctx, [...found.values()]);
  const signed: Doc[] = [];
  const skipped: { lineId: string; reason: string }[] = [];
  let cents = 0;
  for (const id of ids) {
    const line = found.get(id);
    const reason = editing.has(id) ? "The order isn't finalized yet. Whoever is building it presses Finalize order first." : cantSign(line, ctx.actor);
    if (reason || !line) {
      skipped.push({ lineId: id, reason });
      continue;
    }
    const next: Doc = { ...line, signatures: [...(line.signatures ?? []), person(ctx)] };
    found.set(id, next); // a line listed twice is seen as already signed the second time
    const at = signed.findIndex((s) => s._id === id);
    if (at === -1) signed.push(next);
    else signed[at] = next;
    ctx.log({ kind: "bomLine", id }, "signed", `${next.signatures.length} of ${SIGNATURES_NEEDED}`);
    cents += Math.round(next.unitCost * 100) * next.quantity;
  }
  await ctx.data.saveMany(COLLECTION_LINES, signed);
  await notify.sendAll(ctx, notify.rules.bomLines(signed.filter((l) => l.signatures.length >= SIGNATURES_NEEDED), "signed"));
  return { signed, skipped, total: cents / 100 };
}

/** The ids of the lines that belong to an order that is still being edited. */
async function editingLines(ctx: Ctx, lines: Doc[]): Promise<Set<string>> {
  if (!lines.length) return new Set();
  const sections = await ctx.data.queryIds(COLLECTION_SECTIONS, [...new Set(lines.map((l) => String(l.sectionId)))]);
  const orders = await ctx.data.queryIds(COLLECTION_ORDERS, [...new Set(sections.map((s) => String(s.orderId)))]);
  const editing = new Set(orders.filter((o) => !isFinalized(o as { finalizedAt?: string })).map((o) => String(o._id)));
  const editingSections = new Set(sections.filter((s) => editing.has(String(s.orderId))).map((s) => String(s._id)));
  return new Set(lines.filter((l) => editingSections.has(String(l.sectionId))).map((l) => String(l._id)));
}

/** Why this person can't sign this line, or "" when they can. */
function cantSign(line: Doc | undefined, actor: Actor): string {
  if (!line) return "The line no longer exists.";
  if (line.orderedAt) return "Already ordered.";
  const signatures: Doc[] = line.signatures ?? [];
  if (signatures.length >= SIGNATURES_NEEDED) return "Already has two signatures.";
  if (signatures.some((s) => s.memberId === actor.id)) return "You already signed this line.";
  if (!line.name || !(line.quantity >= 1)) return "The line isn't filled in yet.";
  return "";
}

// ---------------------------------------------------------------------------------------------------------
// Ordering and receiving
// ---------------------------------------------------------------------------------------------------------

/** { sectionId } -> { section }. A Mentor or Booster gives "Approval to Order" for one vendor section. */
export async function approveSection(ctx: Ctx, body: Doc) {
  const section = await getRecord(ctx, COLLECTION_SECTIONS, body.sectionId, "vendor section");
  const saved = await ctx.data.save(COLLECTION_SECTIONS, { ...section, approval: person(ctx) });
  ctx.log({ kind: "bomSection", id: String(section._id) }, "approved to order", section.vendor);
  return { section: saved };
}

/**
 * { sectionId, finalTotal, orderDate?, expectedArrival? } -> { section }
 * Whoever places the order enters what the store charges in all (with tax and shipping). The lines can only be ticked
 * Ordered after that. Can be sent again to correct it.
 */
export async function setTotal(ctx: Ctx, body: Doc) {
  const section = await getRecord(ctx, COLLECTION_SECTIONS, body.sectionId, "vendor box");
  const finalTotal = money(body.finalTotal, "The order total");
  const saved = await ctx.data.save(COLLECTION_SECTIONS, {
    ...section,
    finalTotal,
    orderDate: text(body.orderDate, "order date", 10, true) || section.orderDate || ctx.today(),
    expectedArrival: body.expectedArrival === undefined ? section.expectedArrival : text(body.expectedArrival, "expected arrival", 10, true),
  });
  ctx.log({ kind: "bomSection", id: String(section._id) }, "total entered", `${section.vendor} $${finalTotal}`);
  return { section: saved };
}

/**
 * { lineIds, ordered } -> { lines }
 * Ticks lines as ordered (or unticks them). To tick: the vendor box has Approval to Order and an order total, and each
 * line has its two signatures. To untick: nothing of it has arrived. Mentors and Boosters only.
 */
export async function setOrdered(ctx: Ctx, body: Doc) {
  const ids = idList(body.lineIds);
  const ordered = body.ordered !== false;
  const lines = await ctx.data.queryIds(COLLECTION_LINES, ids);
  if (lines.length !== new Set(ids).size) throw apiError("bad-request", "One of those lines doesn't exist any more. Reload the page.");
  const sections = new Map((await ctx.data.queryIds(COLLECTION_SECTIONS, [...new Set(lines.map((l) => String(l.sectionId)))])).map((s) => [String(s._id), s]));
  const now = ctx.env.now().toISOString();
  for (const line of lines) {
    const section = sections.get(String(line.sectionId))!;
    if (ordered) {
      if (!section.approval) throw apiError("conflict", `${section.vendor} needs Approval to Order first.`);
      if (section.finalTotal === null || section.finalTotal === undefined) throw apiError("conflict", `Enter the order total for ${section.vendor} first.`);
      if ((line.signatures ?? []).length < SIGNATURES_NEEDED) throw apiError("conflict", `'${line.name}' needs two signatures first.`);
    } else if ((line.receivedQty || 0) > 0) throw apiError("conflict", `'${line.name}' already arrived.`);
  }
  const saved = await ctx.data.saveMany(COLLECTION_LINES, lines.map((l) => ({ ...l, orderedAt: ordered ? l.orderedAt || now : "" })));
  for (const line of lines) ctx.log({ kind: "bomLine", id: String(line._id) }, ordered ? "ordered" : "unmarked as ordered", String(line.name));
  if (ordered) {
    const fresh = [...sections.values()].filter((s) => !s.orderedBy);
    await ctx.data.saveMany(COLLECTION_SECTIONS, fresh.map((s) => ({ ...s, orderedBy: person(ctx) })));
    await notify.sendAll(ctx, notify.rules.bomLines(saved.filter((l, i) => !lines[i].orderedAt), "ordered"));
  }
  return { lines: saved };
}

/**
 * { items: [{ lineId, quantity, inventoryItemId?, addToInventory? }] } -> { lines }
 * Records that ordered items arrived. Part of a line can be received ("6 of 10").
 * inventoryItemId remembers which Inventory part the line refills ("" = not tracked in Inventory).
 * The website changes the stock count itself, in the browser (packages/data/src/inventory/stock.ts). Apollo has no
 * browser, so it sends addToInventory: true and this server adds the quantity to the linked Inventory part.
 */
export async function receiveLines(ctx: Ctx, body: Doc) {
  const items: Doc[] = Array.isArray(body.items) ? body.items : [];
  if (!items.length || items.length > MAX_LINES_PER_REQUEST) throw apiError("bad-request", `Choose between 1 and ${MAX_LINES_PER_REQUEST} lines.`);
  const lineIds = items.map((item) => String(item.lineId));
  const found = new Map((await ctx.data.queryIds(COLLECTION_LINES, lineIds)).map((l) => [String(l._id), l]));
  const wanted = items.map((item) => {
    const line = found.get(String(item.lineId));
    if (!line) throw apiError("bad-request", "That line doesn't exist any more. Reload the page.");
    return { item, line };
  });
  // Parts to refill (Apollo only), read once.
  const partIds = [...new Set(wanted.filter((w) => w.item.addToInventory === true).map((w) => linkedPartId(w.item, w.line)))];
  const parts = new Map((await ctx.data.queryIds(COLLECTION_INVENTORY_PARTS, partIds)).map((p) => [String(p._id), p]));

  // Check every item first, so a bad one never leaves the others half-received. A line listed twice counts both times.
  const receivedSoFar = new Map<string, number>();
  const checked = wanted.map(({ item, line }) => {
    const id = String(line._id);
    if (!line.orderedAt) throw apiError("conflict", `'${line.name}' hasn't been ordered yet.`);
    const left = line.quantity - (line.receivedQty || 0) - (receivedSoFar.get(id) ?? 0);
    const quantity = wholeNumber(item.quantity, 1, Number.MAX_SAFE_INTEGER);
    if (quantity === null || quantity > left) throw apiError("bad-request", `'${line.name}' has ${left} left to receive.`);
    receivedSoFar.set(id, (receivedSoFar.get(id) ?? 0) + quantity);
    const inventoryItemId = linkedPartId(item, line);
    if (item.addToInventory === true) {
      const part = parts.get(inventoryItemId);
      if (!inventoryItemId) throw apiError("bad-request", `'${line.name}' isn't linked to an Inventory part. Ask a person which part it is, or receive it without adding to Inventory.`);
      if (!part || part.archivedAt) throw apiError("bad-request", `The Inventory part for '${line.name}' no longer exists.`);
    }
    return { line, quantity, inventoryItemId, addToInventory: item.addToInventory === true };
  });

  const now = ctx.env.now().toISOString();
  const latest = new Map<string, Doc>();
  const stock = new Map<string, Doc>();
  for (const c of checked) {
    const id = String(c.line._id);
    const base = latest.get(id) ?? c.line;
    const next: Doc = { ...base, receivedQty: (base.receivedQty || 0) + c.quantity, receivedAt: now, receivedBy: person(ctx), inventoryItemId: c.inventoryItemId };
    latest.set(id, next);
    ctx.log({ kind: "bomLine", id }, "received", `${next.receivedQty} of ${next.quantity}`);
    if (c.addToInventory) {
      const part = stock.get(c.inventoryItemId) ?? parts.get(c.inventoryItemId)!;
      stock.set(c.inventoryItemId, { ...part, quantity: (Number(part.quantity) || 0) + c.quantity, version: (Number(part.version) || 0) + 1, updatedAt: ctx.env.now() });
      ctx.log({ kind: "inventoryItem", id: c.inventoryItemId }, "added stock", `${c.quantity} from BOM line ${c.line.name}`);
    }
  }
  const lines = await ctx.data.saveMany(COLLECTION_LINES, [...latest.values()]);
  await ctx.data.saveMany(COLLECTION_INVENTORY_PARTS, [...stock.values()]);
  // Only lines that are now complete: part of an order arriving isn't news yet.
  await notify.sendAll(ctx, notify.rules.bomLines(lines.filter((l) => l.receivedQty >= l.quantity), "arrived"));
  return { lines };
}

/** The Inventory part a received line refills: what the request says, or what the line already remembers. */
function linkedPartId(item: Doc, line: Doc): string {
  return item.inventoryItemId === undefined ? line.inventoryItemId || "" : text(item.inventoryItemId, "inventory item", 100, true);
}

/** { lineId, inventoryItemId } -> { line }. Remembers which Inventory part a line refills. Changes nothing else. */
export async function linkLineToInventory(ctx: Ctx, body: Doc) {
  const line = await getRecord(ctx, COLLECTION_LINES, body.lineId, "line");
  const saved = await ctx.data.save(COLLECTION_LINES, { ...line, inventoryItemId: text(body.inventoryItemId, "inventory item", 100, true) });
  ctx.log({ kind: "bomLine", id: String(line._id) }, "linked to inventory", line.name);
  return { line: saved };
}

// ---------------------------------------------------------------------------------------------------------
// Placeholders: things asked for that a person still checks and sends to a vendor ("Add to BOM", Apollo, typed in)
// ---------------------------------------------------------------------------------------------------------

const PLACEHOLDER_SOURCES = ["parts", "apollo", "manual"] as const;

/** The BOM a placeholder belongs to when nobody says: the newest open one. */
async function currentBom(ctx: Ctx, bomId: unknown): Promise<Doc> {
  if (bomId) return getRecord(ctx, COLLECTION_BOMS, bomId, "BOM");
  const open = (await ctx.data.query(COLLECTION_BOMS, { status: "open" })).sort((a, b) => String(b.season).localeCompare(String(a.season)));
  if (!open[0]) throw apiError("bad-request", "There is no open BOM yet. A lead can start one.");
  return open[0];
}

/**
 * { name, quantity?, link?, unitCost?, note?, itemType?, source?, sourceNote?, bomId? } -> { placeholder, merged }
 * Asks for something to be bought. It waits at the top of the order screen until a person picks its vendor and approves it.
 * Asking again for something already waiting adds to its quantity instead of listing it twice. Apollo uses this too.
 */
export async function addPlaceholder(ctx: Ctx, body: Doc) {
  const bom = await currentBom(ctx, body.bomId);
  const name = text(body.name, "item name", 300);
  const quantity = quantityOf(body.quantity ?? 1);
  const waiting = await ctx.data.query(COLLECTION_PLACEHOLDERS, { bomId: bom._id });
  const same = waiting.find((p) => nameKey(String(p.name)) === nameKey(name));
  if (same) {
    const merged = await ctx.data.save(COLLECTION_PLACEHOLDERS, { ...same, quantity: Number(same.quantity) + quantity });
    ctx.log({ kind: "bomPlaceholder", id: String(same._id) }, "asked for again", `${name}, now ${merged.quantity}`);
    return { placeholder: merged, merged: true };
  }
  const source = PLACEHOLDER_SOURCES.find((x) => x === body.source) ?? (ctx.actor.agent ? "apollo" : "manual");
  const placeholder = await ctx.data.insert(
    COLLECTION_PLACEHOLDERS,
    withId({
      bomId: bom._id,
      name,
      link: text(body.link, "link", 2000, true),
      quantity,
      unitCost: body.unitCost === undefined ? 0 : money(body.unitCost, "Item cost"),
      note: text(body.note, "note", 500, true),
      itemType: text(body.itemType, "item type", 120, true),
      source,
      sourceNote: text(body.sourceNote, "where it came from", 200, true),
      requestedBy: person(ctx),
    }),
  );
  ctx.log({ kind: "bomPlaceholder", id: String(placeholder._id) }, "asked for", `${quantity} x ${name}`);
  return { placeholder, merged: false };
}

/** { placeholder: { _id, name, link, quantity, unitCost, note, itemType } } -> { placeholder }. Fixes the details before approving. */
export async function savePlaceholder(ctx: Ctx, body: Doc) {
  const input = body.placeholder ?? {};
  const existing = await getRecord(ctx, COLLECTION_PLACEHOLDERS, input._id, "placeholder");
  const saved = await ctx.data.save(COLLECTION_PLACEHOLDERS, {
    ...existing,
    name: text(input.name, "item name", 300),
    link: text(input.link, "link", 2000, true),
    quantity: quantityOf(input.quantity),
    unitCost: money(input.unitCost ?? 0, "Item cost"),
    note: text(input.note, "note", 500, true),
    itemType: text(input.itemType, "item type", 120, true),
  });
  return { placeholder: saved };
}

/** { placeholderId } -> {}. */
export async function removePlaceholder(ctx: Ctx, body: Doc) {
  const placeholder = await getRecord(ctx, COLLECTION_PLACEHOLDERS, body.placeholderId, "placeholder");
  await ctx.data.remove(COLLECTION_PLACEHOLDERS, String(placeholder._id));
  ctx.log({ kind: "bomPlaceholder", id: String(placeholder._id) }, "removed", String(placeholder.name));
  return {};
}

/**
 * { placeholderId, orderId, vendor } -> { line, section }
 * Sends a placeholder to its vendor's box in an order (the box is made if the order has none for that vendor) as a new
 * line, and takes it off the waiting list. The line still needs its two signatures like any other.
 */
export async function approvePlaceholder(ctx: Ctx, body: Doc) {
  const placeholder = await getRecord(ctx, COLLECTION_PLACEHOLDERS, body.placeholderId, "placeholder");
  const order = await getRecord(ctx, COLLECTION_ORDERS, body.orderId, "order");
  const vendor = text(body.vendor, "vendor", 80);
  const sections = await ctx.data.query(COLLECTION_SECTIONS, { orderId: order._id });
  const section = sections.find((s) => String(s.vendor).toLowerCase() === vendor.toLowerCase())
    ?? (await ctx.data.insert(COLLECTION_SECTIONS, newSection(String(order._id), vendor, sections.length)));
  const line = await ctx.data.insert(COLLECTION_LINES, withId({
    sectionId: section._id,
    name: placeholder.name,
    link: placeholder.link,
    vendorPartNumber: "",
    unitCost: placeholder.unitCost,
    quantity: placeholder.quantity,
    comments: placeholder.note,
    requestedBy: placeholder.requestedBy,
    signatures: [],
    orderedAt: "",
    receivedQty: 0,
    receivedAt: "",
    receivedBy: null,
    inventoryItemId: "",
  }));
  const [placed] = await placeLines(ctx, String(section._id), [String(line._id)], "");
  await ctx.data.remove(COLLECTION_PLACEHOLDERS, String(placeholder._id));
  ctx.log({ kind: "bomLine", id: String(line._id) }, "sent to a vendor", `${placeholder.name} to ${section.vendor}`);
  return { line: placed ?? line, section };
}

// ---------------------------------------------------------------------------------------------------------
// Vendors and where things usually go
// ---------------------------------------------------------------------------------------------------------

/** Small pictures are kept right in the record, as a data address. */
const ICON = /^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/;

/** { vendor: { _id?, name, icon? } } -> { vendor }. Leads. The picture is optional. */
export async function saveVendor(ctx: Ctx, body: Doc) {
  const input = body.vendor ?? {};
  const all = await ctx.data.query(COLLECTION_VENDORS, {});
  const existing = input._id ? all.find((v) => v._id === input._id) : undefined;
  if (input._id && !existing) throw apiError("bad-request", "That vendor doesn't exist any more. Reload the page.");
  const name = text(input.name, "vendor name", 80);
  if (all.some((v) => v._id !== existing?._id && String(v.name).toLowerCase() === name.toLowerCase())) throw apiError("bad-request", `${name} is already on the list.`);
  const icon = typeof input.icon === "string" ? input.icon : String(existing?.icon ?? "");
  if (icon && (icon.length > 80_000 || !ICON.test(icon))) throw apiError("bad-request", "Use a small picture (PNG, JPG, WebP or SVG).");
  const saved = await ctx.data.save(COLLECTION_VENDORS, { ...existing, name, icon, sortOrder: existing?.sortOrder ?? all.length });
  ctx.log({ kind: "bomVendor", id: String(saved._id) }, existing ? "updated" : "added", name);
  return { vendor: saved };
}

/** { vendorId } -> {}. Leads. Not while a preference still points at it. */
export async function removeVendor(ctx: Ctx, body: Doc) {
  const vendor = await getRecord(ctx, COLLECTION_VENDORS, body.vendorId, "vendor");
  const used = (await ctx.data.query(COLLECTION_PREFERENCES, {})).filter((p) => String(p.vendor).toLowerCase() === String(vendor.name).toLowerCase());
  if (used.length) throw apiError("conflict", `${vendor.name} is the preferred vendor for ${used.length === 1 ? "something" : used.length + " things"}. Change those first.`);
  await ctx.data.remove(COLLECTION_VENDORS, String(vendor._id));
  ctx.log({ kind: "bomVendor", id: String(vendor._id) }, "removed", String(vendor.name));
  return {};
}

/** { preference: { _id?, kind: "type" | "item", key, vendor } } -> { preference }. Leads. The vendor must be on the list. */
export async function savePreference(ctx: Ctx, body: Doc) {
  const input = body.preference ?? {};
  const kind = input.kind === "item" ? "item" : "type";
  const key = text(input.key, kind === "item" ? "item" : "item type", 300);
  const vendors = await ctx.data.query(COLLECTION_VENDORS, {});
  const vendor = vendors.find((v) => String(v.name).toLowerCase() === String(input.vendor ?? "").toLowerCase());
  if (!vendor) throw apiError("bad-request", "Choose a vendor from the list.");
  const all = await ctx.data.query(COLLECTION_PREFERENCES, {});
  const existing = input._id ? all.find((p) => p._id === input._id) : undefined;
  const clash = all.find((p) => p._id !== existing?._id && p.kind === kind && nameKey(String(p.key)) === nameKey(key));
  const saved = await ctx.data.save(COLLECTION_PREFERENCES, { ...(existing ?? clash), kind, key, vendor: vendor.name });
  ctx.log({ kind: "bomVendor", id: String(saved._id) }, "preference saved", `${key} -> ${vendor.name}`);
  return { preference: saved };
}

/** { preferenceId } -> {}. Leads. */
export async function removePreference(ctx: Ctx, body: Doc) {
  const preference = await getRecord(ctx, COLLECTION_PREFERENCES, body.preferenceId, "preference");
  await ctx.data.remove(COLLECTION_PREFERENCES, String(preference._id));
  return {};
}

// ---------------------------------------------------------------------------------------------------------
// What is waiting (for the apps' lists and for Apollo's /waiting and /arriving)
// ---------------------------------------------------------------------------------------------------------

/** The open BOM's lines that are ordered and not all here yet, by vendor. */
export async function arriving(ctx: Ctx) {
  const bom = await currentBom(ctx, undefined);
  const orders = await ctx.data.query(COLLECTION_ORDERS, { bomId: bom._id });
  const sections = (await Promise.all(orders.map((o) => ctx.data.query(COLLECTION_SECTIONS, { orderId: o._id })))).flat();
  const lines = (await Promise.all(sections.map((s) => ctx.data.query(COLLECTION_LINES, { sectionId: s._id })))).flat();
  const waiting = lines.filter((l) => l.orderedAt && (l.receivedQty || 0) < l.quantity);
  return {
    items: waiting.map((l) => {
      const section = sections.find((s) => s._id === l.sectionId)!;
      const order = orders.find((o) => o._id === section.orderId)!;
      return { lineId: l._id, name: l.name, quantity: l.quantity, receivedQty: l.receivedQty || 0, vendor: section.vendor, order: order.customName || `Order ${order.sequence}`, orderDate: section.orderDate, expectedArrival: section.expectedArrival };
    }),
  };
}

/** Lines in finalized orders that this person could still sign. */
export async function waiting(ctx: Ctx) {
  const bom = await currentBom(ctx, undefined);
  const orders = (await ctx.data.query(COLLECTION_ORDERS, { bomId: bom._id })).filter((o) => isFinalized(o as { finalizedAt?: string }));
  const sections = (await Promise.all(orders.map((o) => ctx.data.query(COLLECTION_SECTIONS, { orderId: o._id })))).flat();
  const lines = (await Promise.all(sections.map((s) => ctx.data.query(COLLECTION_LINES, { sectionId: s._id })))).flat();
  const mine = lines.filter((l) => !cantSign(l, ctx.actor));
  return {
    items: mine.map((l) => {
      const section = sections.find((s) => s._id === l.sectionId)!;
      const order = orders.find((o) => o._id === section.orderId)!;
      return { lineId: l._id, name: l.name, quantity: l.quantity, unitCost: l.unitCost, vendor: section.vendor, order: order.customName || `Order ${order.sequence}`, signatures: (l.signatures ?? []).length };
    }),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Import from an old Google Sheet
// ---------------------------------------------------------------------------------------------------------

/**
 * { bomId, customName, sections: [{ vendor, orderDate, approvalName, finalTotal, lines: [...] }] } -> { order }
 * A Lead saves one tab of an old BOM sheet as an order (the browser reads the file: packages/data/src/bom/import.ts).
 * Signatures and approvals from the sheet were typed names, so they are stored with no member and marked
 * "imported": nobody can mistake them for a signature made on the website.
 */
export async function importOrder(ctx: Ctx, body: Doc) {
  const bom = await getRecord(ctx, COLLECTION_BOMS, body.bomId, "BOM");
  const sections: Doc[] = Array.isArray(body.sections) ? body.sections : [];
  const lineCount = sections.reduce((n, s) => n + (Array.isArray(s.lines) ? s.lines.length : 0), 0);
  if (!lineCount || lineCount > 500) throw apiError("bad-request", "An import needs between 1 and 500 lines.");
  const imported = (name: string) => ({ memberId: "", name, at: "", imported: true });
  const customName = text(body.customName, "order name", 80, true);

  // Check everything before writing anything.
  const sectionDocs: Doc[] = [];
  const lineDocs: Doc[] = [];
  const orderId = crypto.randomUUID();
  sections.forEach((input, i) => {
    const approvalName = text(input.approvalName, "approval", 80, true);
    const section = withId({
      ...newSection(orderId, text(input.vendor, "vendor", 80), i),
      approval: approvalName ? imported(approvalName) : null,
      orderDate: text(input.orderDate, "order date", 40, true),
      finalTotal: input.finalTotal === null || input.finalTotal === undefined ? null : money(input.finalTotal, "Store total"),
    });
    sectionDocs.push(section);
    for (const l of (input.lines ?? []) as Doc[]) {
      const quantity = quantityOf(l.quantity);
      lineDocs.push({
        sectionId: section._id,
        name: text(l.name, "item name", 300),
        link: text(l.link, "link", 2000, true),
        vendorPartNumber: text(l.vendorPartNumber, "part number", 80, true),
        unitCost: money(l.unitCost, "Item cost"),
        quantity,
        comments: text(l.comments, "comments", 500, true),
        requestedBy: imported("Imported from a sheet"),
        signatures: (Array.isArray(l.signatureNames) ? l.signatureNames : []).slice(0, SIGNATURES_NEEDED).map((n: unknown) => imported(text(n, "signature", 80))),
        orderedAt: l.ordered || l.received ? "imported" : "",
        receivedQty: l.received ? quantity : 0,
        receivedAt: "",
        receivedBy: null,
        inventoryItemId: "",
      });
    }
  });

  const plain = (await ctx.data.query(COLLECTION_ORDERS, { bomId: bom._id })).filter((o) => !o.projectId);
  const order = await ctx.data.insert(COLLECTION_ORDERS, {
    _id: orderId,
    bomId: bom._id,
    projectId: "",
    sequence: plain.length + 1,
    customName,
    createdAt: ctx.env.now().toISOString(),
  });
  await ctx.data.insertMany(COLLECTION_SECTIONS, sectionDocs);
  await ctx.data.insertMany(COLLECTION_LINES, lineDocs);
  ctx.log({ kind: "order", id: String(order._id) }, "imported", `${lineCount} lines`);
  return { order };
}
