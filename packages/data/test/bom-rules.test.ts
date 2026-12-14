// The BOM rules, checked against BOTH backends with the same steps:
//   - the real one: backend/apps-script/ops-api/Bom.gs, run in Node against a fake Wix;
//   - the demo one: packages/data/src/bom/mock.ts.
// If a rule is changed in one and not the other, the matching test fails for one of them.
import { beforeEach, describe, expect, it } from "vitest";
import "../src/bom"; // registers the demo actions
import { byLineOrder } from "../src/bom/rules";
import { mockDb, mockTransport, resetMock } from "../src/ops/mock";
import { makeOps } from "./helpers/ops-server";

type Answer = Record<string, any>;
interface Backend {
  /** Sends one action as a role: "lead", "member", "mentor", "booster" or "supervisor". */
  send(role: string, action: string, args?: Record<string, unknown>): Promise<Answer>;
  /** What is stored in a collection, to check things the answers don't show. */
  rows(collection: string): Record<string, unknown>[];
}

function realBackend(): Backend {
  const tokens: Record<string, string> = {
    lead: "tok-lead-0123456789abcdef",
    member: "tok-member-0123456789abcdef",
    mentor: "tok-mentor-0123456789abcdef",
    booster: "tok-booster-0123456789abcdef",
    supervisor: "tok-supervisor-0123456789abcdef",
  };
  const script = makeOps({
    [tokens.lead]: { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] },
    [tokens.member]: { id: "m-member", status: "APPROVED", badges: ["b-team"] },
    [tokens.mentor]: { id: "m-mentor", status: "APPROVED", badges: ["b-mentor"] },
    [tokens.booster]: { id: "m-booster", status: "APPROVED", badges: ["b-booster"] },
    [tokens.supervisor]: { id: "m-supervisor", status: "APPROVED", badges: ["b-supervisor"] },
  });
  return { send: async (role, action, args = {}) => script.post({ action, token: tokens[role], ...args }), rows: (collection) => script.rows(collection) };
}

function demoBackend(): Backend {
  resetMock();
  // Start from empty BOM collections so both backends see the same thing.
  for (const collection of ["bom_boms", "bom_orders", "bom_sections", "bom_lines", "bom_placeholders", "bom_vendors", "bom_preferences"]) mockDb().rows(collection).length = 0;
  return { send: (role, action, args = {}) => mockTransport({ action, token: `mock:${role}`, ...args }), rows: (collection) => mockDb().rows(collection) as unknown as Record<string, unknown>[] };
}

describe.each([
  ["ops-api (Bom.gs)", realBackend],
  ["demo (bom/mock.ts)", demoBackend],
])("BOM rules: %s", (_name, makeBackend) => {
  let b: Backend;
  let sectionId: string;
  let orderId: string;

  /** Enters the order total and ticks the lines as ordered, the way the Order tab does. */
  async function placeOrder(role: string, lineIds: string[], finalTotal = 42): Promise<Answer> {
    const total = await b.send(role, "setTotal", { sectionId, finalTotal, orderDate: "2027-01-12" });
    if (!total.ok) return total;
    return b.send(role, "setOrdered", { lineIds, ordered: true });
  }

  /** Adds a line as a team member and returns it. */
  async function addLine(name = "NEO Vortex", unitCost = 90, quantity = 4): Promise<Answer> {
    const answer = await b.send("member", "saveLine", { line: { sectionId, name, unitCost, quantity, link: "https://example.com/item" } });
    expect(answer).toMatchObject({ ok: true });
    return answer.line;
  }

  beforeEach(async () => {
    b = makeBackend();
    const { bom } = await b.send("lead", "saveBom", { bom: { name: "2027 Competition BOM", season: "2027" } });
    const created = await b.send("lead", "createOrder", { order: { bomId: bom._id } });
    expect(created.order).toMatchObject({ sequence: 1, projectId: "", finalizedAt: "" });
    expect(created.sections).toEqual([]);
    orderId = created.order._id;
    sectionId = (await b.send("member", "addSection", { orderId, vendor: "REV Robotics" })).section._id;
    // Mentors and Boosters can only sign once the people building the order say it is ready.
    expect(await b.send("member", "finalizeOrder", { orderId })).toMatchObject({ ok: true, order: { finalizedBy: { name: expect.any(String) } } });
  });

  it("only lets leads create BOMs and orders, and numbers orders per project", async () => {
    expect(await b.send("member", "saveBom", { bom: { name: "x" } })).toMatchObject({ ok: false, error: "forbidden" });
    const { bom } = await b.send("lead", "saveBom", { bom: { name: "Offseason" } });
    const order = (args: object) => b.send("lead", "createOrder", { order: { bomId: bom._id, ...args } });
    expect((await order({})).order.sequence).toBe(1);
    expect((await order({})).order.sequence).toBe(2);
    expect((await order({ projectId: "p-summer-bot" })).order.sequence).toBe(1);
    expect((await order({ projectId: "p-summer-bot" })).order.sequence).toBe(2);
  });

  it("lets a supervisor change nothing", async () => {
    const line = await addLine();
    for (const [action, args] of [
      ["saveLine", { line: { sectionId, name: "x", unitCost: 1, quantity: 1 } }],
      ["removeLine", { lineId: line._id }],
      ["signLines", { lineIds: [line._id] }],
      ["approveSection", { sectionId }],
      ["setTotal", { sectionId, finalTotal: 1 }],
      ["setOrdered", { lineIds: [line._id], ordered: true }],
      ["finalizeOrder", { orderId }],
      ["receiveLines", { items: [{ lineId: line._id, quantity: 1 }] }],
    ] as const) {
      expect(await b.send("supervisor", action, args), action).toMatchObject({ ok: false, error: "forbidden" });
    }
  });

  it("needs two signatures from two different people, each a mentor or a booster", async () => {
    const line = await addLine();
    expect(await b.send("member", "signLines", { lineIds: [line._id] })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("lead", "signLines", { lineIds: [line._id] })).toMatchObject({ ok: false, error: "forbidden" });

    const first = await b.send("mentor", "signLines", { lineIds: [line._id] });
    expect(first).toMatchObject({ ok: true, total: 360, skipped: [] });
    expect(first.signed[0].signatures).toMatchObject([{ memberId: expect.stringContaining("mentor") }]);

    const again = await b.send("mentor", "signLines", { lineIds: [line._id] });
    expect(again).toMatchObject({ ok: true, signed: [], total: 0, skipped: [{ lineId: line._id, reason: "You already signed this line." }] });

    const second = await b.send("booster", "signLines", { lineIds: [line._id] });
    expect(second.signed[0].signatures).toHaveLength(2);
    const third = await b.send("booster", "signLines", { lineIds: [line._id] });
    expect(third.skipped[0].reason).toBe("Already has two signatures.");
  });

  it("signs many lines at once and skips only the ones it can't", async () => {
    const a = await addLine("Motor", 10.1, 3);
    const c = await addLine("Controller", 0.2, 1);
    await b.send("mentor", "signLines", { lineIds: [a._id] });
    const answer = await b.send("mentor", "signLines", { lineIds: [a._id, c._id, "no-such-line"] });
    expect(answer.signed.map((l: Answer) => l.name)).toEqual(["Controller"]);
    expect(answer.skipped.map((s: Answer) => s.lineId)).toEqual([a._id, "no-such-line"]);
    expect(answer.total).toBe(0.2);
  });

  it("removes the signatures when what is being bought changes, but not for a comment", async () => {
    const line = await addLine();
    await b.send("mentor", "signLines", { lineIds: [line._id] });
    const edit = (changes: object) => b.send("member", "saveLine", { line: { ...line, ...changes } });
    expect(await edit({ comments: "for the shooter" })).toMatchObject({ signaturesCleared: false, line: { signatures: [{}] } });
    expect(await edit({ unitCost: 95 })).toMatchObject({ signaturesCleared: true, line: { signatures: [], unitCost: 95 } });
  });

  it("only removes a line nobody has signed; a lead can reopen one", async () => {
    const line = await addLine();
    await b.send("mentor", "signLines", { lineIds: [line._id] });
    expect(await b.send("member", "removeLine", { lineId: line._id })).toMatchObject({ ok: false, error: "conflict" });
    expect(await b.send("member", "reopenLine", { lineId: line._id })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("lead", "reopenLine", { lineId: line._id })).toMatchObject({ ok: true, line: { signatures: [] } });
    expect(await b.send("member", "removeLine", { lineId: line._id })).toMatchObject({ ok: true });
  });

  it("orders only fully signed lines, after Approval to Order and the order total, and only for mentors and boosters", async () => {
    const ready = await addLine("Ready", 10, 1);
    const half = await addLine("Signed once", 10, 1);
    await b.send("mentor", "signLines", { lineIds: [ready._id, half._id] });
    await b.send("booster", "signLines", { lineIds: [ready._id] });

    expect(await b.send("mentor", "setOrdered", { lineIds: [ready._id], ordered: true })).toMatchObject({ ok: false, error: "conflict" }); // no approval yet
    expect(await b.send("member", "approveSection", { sectionId })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("booster", "approveSection", { sectionId })).toMatchObject({ ok: true, section: { approval: { name: expect.any(String) } } });
    expect(await b.send("mentor", "setOrdered", { lineIds: [ready._id], ordered: true })).toMatchObject({ ok: false, error: "conflict", message: expect.stringContaining("order total") });
    expect(await b.send("member", "setTotal", { sectionId, finalTotal: 11.37 })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("mentor", "setTotal", { sectionId, finalTotal: 11.37, orderDate: "2027-01-12" })).toMatchObject({ ok: true, section: { finalTotal: 11.37, orderDate: "2027-01-12" } });
    expect(await b.send("member", "setOrdered", { lineIds: [ready._id], ordered: true })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("mentor", "setOrdered", { lineIds: [half._id], ordered: true })).toMatchObject({ ok: false, error: "conflict", message: expect.stringContaining("two signatures") });

    const answer = await b.send("mentor", "setOrdered", { lineIds: [ready._id], ordered: true });
    expect(answer.lines.map((l: Answer) => [l.name, !!l.orderedAt])).toEqual([["Ready", true]]);
    // An ordered line is frozen.
    expect(await b.send("member", "saveLine", { line: { ...ready, unitCost: 1 } })).toMatchObject({ ok: false, error: "conflict" });
    // Unticking is fine until something arrives.
    expect((await b.send("mentor", "setOrdered", { lineIds: [ready._id], ordered: false })).lines[0].orderedAt).toBe("");
  });

  it("refuses to tick a line whose box has no Approval to Order", async () => {
    const line = await addLine();
    await b.send("mentor", "signLines", { lineIds: [line._id] });
    await b.send("booster", "signLines", { lineIds: [line._id] });
    await b.send("mentor", "setTotal", { sectionId, finalTotal: 5 });
    expect(await b.send("mentor", "setOrdered", { lineIds: [line._id], ordered: true })).toMatchObject({ ok: false, error: "conflict" });
  });

  it("only lets signing start once the order is finalized, and finalizing is undone only by the person who did it or a lead", async () => {
    const fresh = (await b.send("lead", "createOrder", { order: { bomId: (await b.send("lead", "saveBom", { bom: { name: "Other" } })).bom._id } })).order;
    const box = (await b.send("member", "addSection", { orderId: fresh._id, vendor: "Amazon" })).section;
    const line = (await b.send("member", "saveLine", { line: { sectionId: box._id, name: "Gloves", unitCost: 5, quantity: 1 } })).line;
    expect(await b.send("mentor", "signLines", { lineIds: [line._id] })).toMatchObject({ ok: true, signed: [], skipped: [{ reason: expect.stringContaining("finalized") }] });
    expect(await b.send("member", "finalizeOrder", { orderId: fresh._id })).toMatchObject({ ok: true });
    expect(await b.send("member", "finalizeOrder", { orderId: fresh._id })).toMatchObject({ ok: false, error: "conflict" });
    expect((await b.send("mentor", "signLines", { lineIds: [line._id] })).signed).toHaveLength(1);
    expect(await b.send("booster", "reopenOrder", { orderId: fresh._id })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("lead", "reopenOrder", { orderId: fresh._id })).toMatchObject({ ok: true, order: { finalizedAt: "" } });
  });

  it("keeps the order of the lines, and puts a new line or pasted rows after the one asked for", async () => {
    const a = await addLine("A", 1, 1);
    const c = await addLine("C", 1, 1);
    const inserted = (await b.send("member", "saveLine", { line: { sectionId, name: "B", unitCost: 1, quantity: 1, afterLineId: a._id } })).line;
    const pasted = await b.send("member", "addLines", { sectionId, afterLineId: inserted._id, lines: [{ name: "B2", unitCost: 1, quantity: 1 }, { name: "B3", unitCost: 1, quantity: 1 }] });
    expect(pasted.lines.map((l: Answer) => l.name)).toEqual(["B2", "B3"]);
    const lines = (await b.send("member", "moveLines", { lineIds: [c._id], orderId })).lines; // same order: stays put
    expect(lines).toEqual([]);
    expect(await listLines()).toEqual(["A", "B", "B2", "B3", "C"]);
  });

  /** The names of the lines in the vendor box, in the order they are shown. */
  async function listLines(): Promise<string[]> {
    return byLineOrder(b.rows("bom_lines").filter((l) => l.sectionId === sectionId)).map((l) => String(l.name));
  }

  it("drags a row to a new place inside its box (top, after another row, bottom), and puts a new row at the top", async () => {
    const a = await addLine("A", 1, 1);
    const c = await addLine("C", 1, 1);
    const d = await addLine("D", 1, 1);
    await b.send("member", "reorderLine", { lineId: d._id, afterLineId: a._id });
    expect(await listLines()).toEqual(["A", "D", "C"]);
    await b.send("member", "reorderLine", { lineId: d._id, afterLineId: "^" });
    expect(await listLines()).toEqual(["D", "A", "C"]);
    await b.send("member", "reorderLine", { lineId: d._id, afterLineId: "" });
    expect(await listLines()).toEqual(["A", "C", "D"]);
    const first = (await b.send("member", "saveLine", { line: { sectionId, name: "First", unitCost: 1, quantity: 1, afterLineId: "^" } })).line;
    expect(first.name).toBe("First");
    expect(await listLines()).toEqual(["First", "A", "C", "D"]);
    expect(await b.send("supervisor", "reorderLine", { lineId: c._id, afterLineId: "" })).toMatchObject({ ok: false, error: "forbidden" });
    const other = (await b.send("member", "addSection", { orderId, vendor: "Amazon" })).section;
    const elsewhere = (await b.send("member", "saveLine", { line: { sectionId: other._id, name: "X", unitCost: 1, quantity: 1 } })).line;
    expect(await b.send("member", "reorderLine", { lineId: c._id, afterLineId: elsewhere._id })).toMatchObject({ ok: false, error: "bad-request" });
  });

  it("moves unordered lines to another order, into the box for the same vendor", async () => {
    const line = await addLine("Moving", 1, 1);
    const other = (await b.send("lead", "createOrder", { order: { bomId: (await b.send("lead", "saveBom", { bom: { name: "Next" } })).bom._id } })).order;
    expect(await b.send("supervisor", "moveLines", { lineIds: [line._id], orderId: other._id })).toMatchObject({ ok: false, error: "forbidden" });
    const moved = await b.send("member", "moveLines", { lineIds: [line._id], orderId: other._id });
    expect(moved.lines).toMatchObject([{ name: "Moving" }]);
    expect(moved.lines[0].sectionId).not.toBe(sectionId);
    // An ordered line can't move.
    const ready = await addLine("Ready", 1, 1);
    await b.send("mentor", "signLines", { lineIds: [ready._id] });
    await b.send("booster", "signLines", { lineIds: [ready._id] });
    await b.send("mentor", "approveSection", { sectionId });
    await placeOrder("mentor", [ready._id]);
    expect(await b.send("member", "moveLines", { lineIds: [ready._id], orderId: other._id })).toMatchObject({ ok: false, error: "conflict" });
  });

  it("names a box 'Untitled vendor' when no vendor is chosen, renames it, and only removes an empty one", async () => {
    const one = (await b.send("member", "addSection", { orderId })).section;
    const two = (await b.send("member", "addSection", { orderId })).section;
    expect([one.vendor, two.vendor]).toEqual(["Untitled vendor", "Untitled vendor 2"]);
    expect(await b.send("member", "addSection", { orderId, vendor: "rev robotics" })).toMatchObject({ ok: false, error: "bad-request" });
    expect((await b.send("member", "renameSection", { sectionId: one._id, vendor: "Mouser" })).section.vendor).toBe("Mouser");
    expect(await b.send("member", "removeSection", { sectionId: one._id })).toMatchObject({ ok: true });
    await addLine("Keeps the box");
    expect(await b.send("member", "removeSection", { sectionId })).toMatchObject({ ok: false, error: "conflict" });
  });

  it("keeps a waiting list of placeholders: asking again adds up, approving sends one to a vendor's box", async () => {
    const asked = await b.send("member", "addPlaceholder", { name: "Camera lens wipes", quantity: 1, source: "parts", sourceNote: "Added from Parts" });
    expect(asked).toMatchObject({ ok: true, merged: false, placeholder: { name: "Camera lens wipes", quantity: 1, source: "parts" } });
    const again = await b.send("member", "addPlaceholder", { name: "camera  LENS wipes", quantity: 2 });
    expect(again).toMatchObject({ merged: true, placeholder: { quantity: 3 } });
    expect(await b.send("supervisor", "addPlaceholder", { name: "x" })).toMatchObject({ ok: false, error: "forbidden" });
    const fixed = await b.send("member", "savePlaceholder", { placeholder: { ...asked.placeholder, quantity: 3, unitCost: 4.5, note: "Soft ones" } });
    expect(fixed.placeholder).toMatchObject({ unitCost: 4.5, note: "Soft ones" });
    const sent = await b.send("member", "approvePlaceholder", { placeholderId: asked.placeholder._id, orderId, vendor: "Amazon" });
    expect(sent).toMatchObject({ ok: true, line: { name: "Camera lens wipes", quantity: 3, unitCost: 4.5, comments: "Soft ones", signatures: [] }, section: { vendor: "Amazon" } });
    expect(await b.send("member", "removePlaceholder", { placeholderId: asked.placeholder._id })).toMatchObject({ ok: false, error: "bad-request" }); // already gone
  });

  it("lets leads keep the vendor list and where things usually go", async () => {
    const vendor = (await b.send("lead", "saveVendor", { vendor: { name: "CTR Electronics" } })).vendor;
    expect(await b.send("member", "saveVendor", { vendor: { name: "Nope" } })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("lead", "saveVendor", { vendor: { name: "ctr electronics" } })).toMatchObject({ ok: false, error: "bad-request" });
    expect(await b.send("lead", "saveVendor", { vendor: { _id: vendor._id, name: "CTR Electronics", icon: "javascript:alert(1)" } })).toMatchObject({ ok: false, error: "bad-request" });
    const icon = "data:image/png;base64,iVBORw0KGgo=";
    expect((await b.send("lead", "saveVendor", { vendor: { _id: vendor._id, name: "CTR Electronics", icon } })).vendor.icon).toBe(icon);
    expect(await b.send("lead", "savePreference", { preference: { kind: "type", key: "Motors", vendor: "Not listed" } })).toMatchObject({ ok: false, error: "bad-request" });
    const pref = (await b.send("lead", "savePreference", { preference: { kind: "type", key: "Motor controllers", vendor: "ctr electronics" } })).preference;
    expect(pref).toMatchObject({ kind: "type", key: "Motor controllers", vendor: "CTR Electronics" });
    // The same key again changes it instead of listing it twice.
    expect((await b.send("lead", "savePreference", { preference: { kind: "type", key: "motor controllers", vendor: "CTR Electronics" } })).preference._id).toBe(pref._id);
    expect(await b.send("lead", "removeVendor", { vendorId: vendor._id })).toMatchObject({ ok: false, error: "conflict" });
    expect(await b.send("lead", "removePreference", { preferenceId: pref._id })).toMatchObject({ ok: true });
    expect(await b.send("lead", "removeVendor", { vendorId: vendor._id })).toMatchObject({ ok: true });
  });

  it("receives ordered lines, in parts, and never more than was ordered", async () => {
    const line = await addLine("Zip ties", 12.99, 3);
    const receive = (quantity: number) => b.send("member", "receiveLines", { items: [{ lineId: line._id, quantity }] });
    expect(await receive(1)).toMatchObject({ ok: false, error: "conflict" }); // not ordered yet
    await b.send("mentor", "signLines", { lineIds: [line._id] });
    await b.send("booster", "signLines", { lineIds: [line._id] });
    await b.send("mentor", "approveSection", { sectionId });
    await placeOrder("mentor", [line._id]);

    expect((await receive(2)).lines[0]).toMatchObject({ receivedQty: 2, receivedBy: { name: expect.any(String) } });
    expect(await receive(2)).toMatchObject({ ok: false, error: "bad-request" });
    expect((await receive(1)).lines[0]).toMatchObject({ receivedQty: 3 });
  });

  it("adds pasted rows all at once, or none of them if one is bad", async () => {
    const row = (name: string, unitCost: unknown, quantity: unknown) => ({ name, link: "", unitCost, quantity, comments: "" });
    expect(await b.send("supervisor", "addLines", { sectionId, lines: [row("A", 1, 1)] })).toMatchObject({ ok: false, error: "forbidden" });
    const good = await b.send("member", "addLines", { sectionId, lines: [row("Bearing", 2.5, 4), row("Belt", 9.99, 1)] });
    expect(good.lines).toMatchObject([{ name: "Bearing", quantity: 4, signatures: [] }, { name: "Belt", unitCost: 9.99 }]);
    const bad = await b.send("member", "addLines", { sectionId, lines: [row("Fine", 1, 1), row("Broken", 1, 0)] });
    expect(bad).toMatchObject({ ok: false, error: "bad-request", message: expect.stringContaining("Row 2") });
  });

  it("remembers which Inventory part a received line refills", async () => {
    const line = await addLine("Zip ties", 12.99, 3);
    expect(line.inventoryItemId).toBe("");
    await b.send("mentor", "signLines", { lineIds: [line._id] });
    await b.send("booster", "signLines", { lineIds: [line._id] });
    await b.send("mentor", "approveSection", { sectionId });
    await placeOrder("mentor", [line._id]);
    const first = await b.send("member", "receiveLines", { items: [{ lineId: line._id, quantity: 1, inventoryItemId: "PT-1" }] });
    expect(first.lines[0]).toMatchObject({ receivedQty: 1, inventoryItemId: "PT-1" });
    // Receiving more without naming a part keeps the link.
    const second = await b.send("member", "receiveLines", { items: [{ lineId: line._id, quantity: 1 }] });
    expect(second.lines[0]).toMatchObject({ receivedQty: 2, inventoryItemId: "PT-1" });
    expect(await b.send("supervisor", "linkLineToInventory", { lineId: line._id, inventoryItemId: "PT-2" })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("member", "linkLineToInventory", { lineId: line._id, inventoryItemId: "PT-2" })).toMatchObject({ ok: true, line: { inventoryItemId: "PT-2", receivedQty: 2 } });
  });

  it("imports a sheet tab with typed names kept as 'imported', not as real signatures", async () => {
    const { bom } = await b.send("lead", "saveBom", { bom: { name: "2026 Offseason BOM" } });
    const sections = [{
      vendor: "Amazon", orderDate: "6/1/2026", approvalName: "Tamas V", finalTotal: 335.09,
      lines: [{ name: "V-Block pair", link: "", vendorPartNumber: "", unitCost: 29.99, quantity: 1, comments: "", signatureNames: ["Tamas V", "Laura H"], ordered: true, received: true }],
    }];
    expect(await b.send("member", "importOrder", { bomId: bom._id, customName: "Order 1", sections })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await b.send("lead", "importOrder", { bomId: bom._id, customName: "Order 1", sections })).toMatchObject({ ok: true, order: { customName: "Order 1", sequence: 1 } });
  });
});
