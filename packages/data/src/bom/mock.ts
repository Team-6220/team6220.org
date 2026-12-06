// Demo backend for the BOM app: made-up data and the same rules as backend/apps-script/ops-api/Bom.gs,
// in memory. If you change a rule here, change it there too (packages/data/test/bom-rules.test.ts runs the
// same checks against both).
import { mockActions, seedMock, type MockActor, type MockDb } from "../ops/mock";
import { OpsError, type ApiRequest, type Draft } from "../ops/types";
import { byLineOrder, cantSign, isFinalized, nameKey, SIGNATURES_NEEDED, STARTING_TYPES, STARTING_VENDORS } from "./rules";
import { rolesFor } from "../ops/roles";
import type { ImportedSection } from "./import";
import type { Bom, Line, Order, Placeholder, Preference, Section, Stamp, Vendor } from "./types";

const stamp = (actor: MockActor): Stamp => ({ memberId: actor.id, name: actor.name, at: new Date().toISOString() });

function get<T extends { _id: string }>(db: MockDb, collection: string, id: unknown, what: string): T {
  const row = db.rows(collection).find((r) => r._id === id);
  if (!row) throw new OpsError("bad-request", `That ${what} doesn't exist any more. Reload the page.`);
  return row as unknown as T;
}

function text(value: unknown, name: string, optional = false): string {
  const s = typeof value === "string" ? value.trim() : "";
  if (!s && !optional) throw new OpsError("bad-request", `Missing ${name}.`);
  return s;
}

function money(value: unknown, name: string): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 1_000_000) throw new OpsError("bad-request", `${name} must be an amount of money.`);
  return Math.round(n * 100) / 100;
}

function newSection(orderId: string, vendor: string, sortOrder: number): Draft<Section> {
  return { orderId, vendor, sortOrder, approval: null, orderedBy: null, orderDate: "", finalTotal: null, expectedArrival: "" };
}

function untitledName(existing: Section[]): string {
  const taken = new Set(existing.map((x) => x.vendor.toLowerCase()));
  for (let n = 1; ; n++) {
    const name = n === 1 ? "Untitled vendor" : `Untitled vendor ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

function createOrder(db: MockDb, actor: MockActor, input: Record<string, unknown>) {
  const bom = get<Bom>(db, "bom_boms", input.bomId, "BOM");
  const projectId = text(input.projectId, "project", true);
  const siblings = db.rows<Order>("bom_orders").filter((o) => o.bomId === bom._id && o.projectId === projectId);
  const order = db.save<Order>("bom_orders", {
    bomId: bom._id,
    projectId,
    sequence: siblings.length + 1,
    customName: text(input.customName, "order name", true),
    createdAt: new Date().toISOString(),
    finalizedAt: "",
    finalizedBy: null,
  });
  db.writeHistory(actor, { kind: "order", id: order._id }, "created", order.customName);
  return { order, sections: [] as Section[] };
}

function saveLine(db: MockDb, actor: MockActor, input: Record<string, unknown>) {
  const existing = input._id ? get<Line>(db, "bom_lines", input._id, "line") : null;
  if (existing?.orderedAt) throw new OpsError("conflict", "This line was already ordered and can't be changed.");
  const section = get<Section>(db, "bom_sections", existing ? existing.sectionId : input.sectionId, "vendor section");
  const quantity = Math.floor(Number(input.quantity));
  if (!(quantity >= 1 && quantity <= 100_000)) throw new OpsError("bad-request", "Quantity must be 1 or more.");
  const fields = {
    sectionId: section._id,
    name: text(input.name, "item name"),
    link: text(input.link, "link", true),
    vendorPartNumber: text(input.vendorPartNumber, "part number", true),
    unitCost: money(input.unitCost, "Item cost"),
    quantity,
    comments: text(input.comments, "comments", true),
  };
  // Changing what is being bought means the earlier signatures no longer apply.
  const changed = !!existing && (["name", "link", "unitCost", "quantity"] as const).some((f) => existing[f] !== fields[f]);
  const signaturesCleared = changed && existing!.signatures.length > 0;
  const line = db.save<Line>("bom_lines", existing
    ? { ...existing, ...fields, signatures: signaturesCleared ? [] : existing.signatures }
    : { ...fields, requestedBy: stamp(actor), signatures: [], orderedAt: "", receivedQty: 0, receivedAt: "", receivedBy: null, inventoryItemId: "" });
  if (!existing) placeLines(db, section._id, [line._id], typeof input.afterLineId === "string" ? input.afterLineId : "");
  const what = existing ? (signaturesCleared ? "edited (signatures removed)" : "edited") : "added";
  db.writeHistory(actor, { kind: "bomLine", id: line._id }, what, `${line.quantity} x ${line.name}`);
  return { line: db.rows<Line>("bom_lines").find((l) => l._id === line._id)!, signaturesCleared };
}

/** Puts lines into their vendor box after another line (or at the end) and numbers the whole box 1, 2, 3... again. Same as placeLines in ops/server/bom.ts. */
function placeLines(db: MockDb, sectionId: string, ids: string[], afterLineId: string) {
  const all = db.rows<Line>("bom_lines").filter((l) => l.sectionId === sectionId);
  const others = byLineOrder(all.filter((l) => !ids.includes(l._id)));
  const added = ids.map((id) => all.find((l) => l._id === id)).filter((l): l is Line => !!l);
  const at = afterLineId && afterLineId !== "^" ? others.findIndex((l) => l._id === afterLineId) : -1;
  const ordered = afterLineId === "^" ? [...added, ...others] : at === -1 ? [...others, ...added] : [...others.slice(0, at + 1), ...added, ...others.slice(at + 1)];
  ordered.forEach((l, i) => {
    if (l.sortOrder !== i + 1) db.save<Line>("bom_lines", { ...l, sortOrder: i + 1 });
  });
  return ids.map((id) => db.rows<Line>("bom_lines").find((l) => l._id === id)!).filter(Boolean);
}

function orderOfLine(db: MockDb, line: Line): Order | undefined {
  const section = db.rows<Section>("bom_sections").find((x) => x._id === line.sectionId);
  return db.rows<Order>("bom_orders").find((o) => o._id === section?.orderId);
}

function signLines(db: MockDb, actor: MockActor, request: ApiRequest) {
  const ids = Array.isArray(request.lineIds) ? request.lineIds.map(String) : [];
  if (!ids.length || ids.length > 200) throw new OpsError("bad-request", "Choose between 1 and 200 lines.");
  const signed: Line[] = [];
  const skipped: { lineId: string; reason: string }[] = [];
  let cents = 0;
  for (const id of ids) {
    const line = db.rows<Line>("bom_lines").find((l) => l._id === id);
    const order = line ? orderOfLine(db, line) : undefined;
    const reason = line && order && !isFinalized(order)
      ? "The order isn't finalized yet. Whoever is building it presses Finalize order first."
      : line ? cantSign(line, actor.id) : "The line no longer exists.";
    if (!line || reason) {
      skipped.push({ lineId: id, reason });
      continue;
    }
    const saved = db.save<Line>("bom_lines", { ...line, signatures: [...line.signatures, stamp(actor)] });
    db.writeHistory(actor, { kind: "bomLine", id }, "signed", `${saved.signatures.length} of ${SIGNATURES_NEEDED}`);
    signed.push(saved);
    cents += Math.round(saved.unitCost * 100) * saved.quantity;
  }
  return { signed, skipped, total: cents / 100 };
}

function setTotal(db: MockDb, actor: MockActor, request: ApiRequest) {
  const section = get<Section>(db, "bom_sections", request.sectionId, "vendor box");
  const finalTotal = money(request.finalTotal, "The order total");
  const saved = db.save<Section>("bom_sections", {
    ...section,
    finalTotal,
    orderDate: text(request.orderDate, "order date", true) || section.orderDate || new Date().toISOString().slice(0, 10),
    expectedArrival: request.expectedArrival === undefined ? section.expectedArrival : text(request.expectedArrival, "expected arrival", true),
  });
  db.writeHistory(actor, { kind: "bomSection", id: section._id }, "total entered", `${section.vendor} $${finalTotal}`);
  return { section: saved };
}

function setOrdered(db: MockDb, actor: MockActor, request: ApiRequest) {
  const ids = (Array.isArray(request.lineIds) ? request.lineIds.map(String) : []) as string[];
  if (!ids.length || ids.length > 200) throw new OpsError("bad-request", "Choose between 1 and 200 lines.");
  const ordered = request.ordered !== false;
  const lines = ids.map((id) => get<Line>(db, "bom_lines", id, "line"));
  for (const line of lines) {
    const section = get<Section>(db, "bom_sections", line.sectionId, "vendor box");
    if (ordered) {
      if (!section.approval) throw new OpsError("conflict", `${section.vendor} needs Approval to Order first.`);
      if (section.finalTotal === null || section.finalTotal === undefined) throw new OpsError("conflict", `Enter the order total for ${section.vendor} first.`);
      if (line.signatures.length < SIGNATURES_NEEDED) throw new OpsError("conflict", `'${line.name}' needs two signatures first.`);
    } else if (line.receivedQty > 0) throw new OpsError("conflict", `'${line.name}' already arrived.`);
  }
  const now = new Date().toISOString();
  const saved = lines.map((line) => {
    db.writeHistory(actor, { kind: "bomLine", id: line._id }, ordered ? "ordered" : "unmarked as ordered", line.name);
    return db.save<Line>("bom_lines", { ...line, orderedAt: ordered ? line.orderedAt || now : "" });
  });
  if (ordered) {
    for (const id of new Set(lines.map((l) => l.sectionId))) {
      const section = get<Section>(db, "bom_sections", id, "vendor box");
      if (!section.orderedBy) db.save<Section>("bom_sections", { ...section, orderedBy: stamp(actor) });
    }
  }
  return { lines: saved };
}

function receiveLines(db: MockDb, actor: MockActor, request: ApiRequest) {
  const items = (Array.isArray(request.items) ? request.items : []) as { lineId?: unknown; quantity?: unknown; inventoryItemId?: unknown }[];
  if (!items.length || items.length > 200) throw new OpsError("bad-request", "Choose between 1 and 200 lines.");
  // Check every item first, so a bad one never leaves the others half-received (as Bom.gs does).
  const checked = items.map((item) => {
    const line = get<Line>(db, "bom_lines", String(item.lineId), "line");
    if (!line.orderedAt) throw new OpsError("conflict", `'${line.name}' hasn't been ordered yet.`);
    const quantity = Math.floor(Number(item.quantity));
    const left = line.quantity - line.receivedQty;
    if (!(quantity >= 1 && quantity <= left)) throw new OpsError("bad-request", `'${line.name}' has ${left} left to receive.`);
    return { item, line, quantity };
  });
  const lines = checked.map(({ item, line, quantity }) => {
    const saved = db.save<Line>("bom_lines", {
      ...line,
      receivedQty: line.receivedQty + quantity,
      receivedAt: new Date().toISOString(),
      receivedBy: stamp(actor),
      inventoryItemId: item.inventoryItemId === undefined ? line.inventoryItemId : text(item.inventoryItemId, "inventory item", true),
    });
    db.writeHistory(actor, { kind: "bomLine", id: line._id }, "received", `${saved.receivedQty} of ${saved.quantity}`);
    return saved;
  });
  return { lines };
}

/** Saves one tab of an old sheet as an order. Typed names become "imported" stamps with no member behind them. */
function importOrder(db: MockDb, actor: MockActor, request: ApiRequest) {
  const bom = get<Bom>(db, "bom_boms", request.bomId, "BOM");
  const sections = (Array.isArray(request.sections) ? request.sections : []) as ImportedSection[];
  const lineCount = sections.reduce((n, s) => n + (s.lines?.length ?? 0), 0);
  if (!lineCount || lineCount > 500) throw new OpsError("bad-request", "An import needs between 1 and 500 lines.");
  const imported = (name: string): Stamp => ({ memberId: "", name, at: "", imported: true });
  const plain = db.rows<Order>("bom_orders").filter((o) => o.bomId === bom._id && !o.projectId);
  const order = db.save<Order>("bom_orders", {
    bomId: bom._id,
    projectId: "",
    sequence: plain.length + 1,
    customName: text(request.customName, "order name", true),
    createdAt: new Date().toISOString(),
  });
  sections.forEach((input, i) => {
    const section = db.save<Section>("bom_sections", {
      ...newSection(order._id, text(input.vendor, "vendor"), i),
      approval: input.approvalName ? imported(input.approvalName) : null,
      orderDate: input.orderDate ?? "",
      finalTotal: input.finalTotal == null ? null : money(input.finalTotal, "Store total"),
    });
    for (const l of input.lines ?? []) {
      const quantity = Math.floor(Number(l.quantity));
      if (!(quantity >= 1)) throw new OpsError("bad-request", "Quantity must be 1 or more.");
      db.save<Line>("bom_lines", {
        sectionId: section._id,
        name: text(l.name, "item name"),
        link: text(l.link, "link", true),
        vendorPartNumber: text(l.vendorPartNumber, "part number", true),
        unitCost: money(l.unitCost, "Item cost"),
        quantity,
        comments: text(l.comments, "comments", true),
        requestedBy: imported("Imported from a sheet"),
        signatures: (l.signatureNames ?? []).slice(0, SIGNATURES_NEEDED).map(imported),
        orderedAt: l.ordered || l.received ? "imported" : "",
        receivedQty: l.received ? quantity : 0,
        receivedAt: "",
        receivedBy: null,
        inventoryItemId: "",
      });
    }
  });
  db.writeHistory(actor, { kind: "order", id: order._id }, "imported", `${lineCount} lines`);
  return { order };
}

mockActions({
  saveBom: {
    who: "lead",
    run: (request, actor, db) => {
      const input = (request.bom ?? {}) as Record<string, unknown>;
      const existing = input._id ? get<Bom>(db, "bom_boms", input._id, "BOM") : null;
      const bom = db.save<Bom>("bom_boms", {
        ...existing,
        name: text(input.name, "BOM name"),
        season: text(input.season, "season", true),
        status: input.status === "closed" ? "closed" : "open",
      });
      db.writeHistory(actor, { kind: "bom", id: bom._id }, existing ? "updated" : "created", bom.name);
      return { bom };
    },
  },
  createOrder: { who: "lead", run: (request, actor, db) => createOrder(db, actor, (request.order ?? {}) as Record<string, unknown>) },
  addSection: {
    who: "team",
    run: (request, _actor, db) => {
      const order = get<Order>(db, "bom_orders", request.orderId, "order");
      const existing = db.rows<Section>("bom_sections").filter((s) => s.orderId === order._id);
      const vendor = request.vendor ? text(request.vendor, "vendor name") : untitledName(existing);
      if (existing.some((s) => s.vendor.toLowerCase() === vendor.toLowerCase())) {
        throw new OpsError("bad-request", `This order already has a box for ${vendor}.`);
      }
      return { section: db.save<Section>("bom_sections", newSection(order._id, vendor, existing.length)) };
    },
  },
  renameSection: {
    who: "team",
    run: (request, _actor, db) => {
      const section = get<Section>(db, "bom_sections", request.sectionId, "vendor box");
      const vendor = text(request.vendor, "vendor name");
      const siblings = db.rows<Section>("bom_sections").filter((x) => x.orderId === section.orderId && x._id !== section._id);
      if (siblings.some((x) => x.vendor.toLowerCase() === vendor.toLowerCase())) throw new OpsError("bad-request", `This order already has a box for ${vendor}.`);
      if (db.rows<Line>("bom_lines").some((l) => l.sectionId === section._id && l.orderedAt)) throw new OpsError("conflict", "Something in this box was already ordered, so it keeps its vendor.");
      return { section: db.save<Section>("bom_sections", { ...section, vendor, approval: null }) };
    },
  },
  removeSection: {
    who: "team",
    run: (request, actor, db) => {
      const section = get<Section>(db, "bom_sections", request.sectionId, "vendor box");
      if (db.rows<Line>("bom_lines").some((l) => l.sectionId === section._id)) throw new OpsError("conflict", "Take the items out of this box first.");
      db.remove("bom_sections", section._id);
      db.writeHistory(actor, { kind: "bomSection", id: section._id }, "removed", section.vendor);
      return {};
    },
  },
  finalizeOrder: {
    who: "team",
    run: (request, actor, db) => {
      const order = get<Order>(db, "bom_orders", request.orderId, "order");
      if (isFinalized(order)) throw new OpsError("conflict", "This order is already finalized.");
      const saved = db.save<Order>("bom_orders", { ...order, finalizedAt: new Date().toISOString(), finalizedBy: stamp(actor) });
      db.writeHistory(actor, { kind: "order", id: order._id }, "finalized", order.customName);
      return { order: saved };
    },
  },
  reopenOrder: {
    who: "team",
    run: (request, actor, db) => {
      const order = get<Order>(db, "bom_orders", request.orderId, "order");
      if (order.finalizedBy?.memberId !== actor.id && !rolesFor(actor.badges).lead) throw new OpsError("forbidden", "Only the person who finalized it, or a lead, can reopen this order.");
      const boxes = db.rows<Section>("bom_sections").filter((x) => x.orderId === order._id).map((x) => x._id);
      if (db.rows<Line>("bom_lines").some((l) => boxes.includes(l.sectionId) && l.orderedAt)) throw new OpsError("conflict", "Something in this order was already ordered.");
      const saved = db.save<Order>("bom_orders", { ...order, finalizedAt: "", finalizedBy: null });
      db.writeHistory(actor, { kind: "order", id: order._id }, "reopened", order.customName);
      return { order: saved };
    },
  },
  moveLines: {
    who: "team",
    run: (request, actor, db) => {
      const ids = (Array.isArray(request.lineIds) ? request.lineIds.map(String) : []) as string[];
      if (!ids.length || ids.length > 200) throw new OpsError("bad-request", "Choose between 1 and 200 lines.");
      const target = get<Order>(db, "bom_orders", request.orderId, "order");
      const lines = [...new Set(ids)].map((id) => get<Line>(db, "bom_lines", id, "line"));
      if (lines.some((l) => l.orderedAt)) throw new OpsError("conflict", "A line that was ordered can't be moved.");
      const moved: string[] = [];
      for (const sectionId of new Set(lines.map((l) => l.sectionId))) {
        const section = get<Section>(db, "bom_sections", sectionId, "vendor box");
        if (section.orderId === target._id) continue;
        const into = db.rows<Section>("bom_sections").filter((x) => x.orderId === target._id);
        const box = into.find((x) => x.vendor.toLowerCase() === section.vendor.toLowerCase()) ?? db.save<Section>("bom_sections", newSection(target._id, section.vendor, into.length));
        const here = lines.filter((l) => l.sectionId === sectionId);
        for (const l of here) db.save<Line>("bom_lines", { ...l, sectionId: box._id });
        placeLines(db, box._id, here.map((l) => l._id), "");
        moved.push(...here.map((l) => l._id));
      }
      db.writeHistory(actor, { kind: "order", id: target._id }, "moved lines in", `${moved.length} lines`);
      return { lines: db.rows<Line>("bom_lines").filter((l) => moved.includes(l._id)) };
    },
  },
  reorderLine: {
    who: "team",
    run: (request, _actor, db) => {
      const line = get<Line>(db, "bom_lines", request.lineId, "line");
      const after = typeof request.afterLineId === "string" ? request.afterLineId : "";
      if (after === line._id) return { line };
      if (after && after !== "^" && get<Line>(db, "bom_lines", after, "line").sectionId !== line.sectionId) throw new OpsError("bad-request", "A row can only be moved inside its own vendor box. Use Move to… for another order.");
      const [placed] = placeLines(db, line.sectionId, [line._id], after);
      return { line: placed ?? line };
    },
  },
  addPlaceholder: {
    who: "team",
    run: (request, actor, db) => {
      const open = db.rows<Bom>("bom_boms").filter((b) => b.status === "open").sort((a, b) => b.season.localeCompare(a.season));
      const bom = request.bomId ? get<Bom>(db, "bom_boms", request.bomId, "BOM") : open[0];
      if (!bom) throw new OpsError("bad-request", "There is no open BOM yet. A lead can start one.");
      const name = text(request.name, "item name");
      const quantity = Math.floor(Number(request.quantity ?? 1));
      if (!(quantity >= 1 && quantity <= 100_000)) throw new OpsError("bad-request", "Quantity must be 1 or more.");
      const same = db.rows<Placeholder>("bom_placeholders").find((p) => p.bomId === bom._id && nameKey(p.name) === nameKey(name));
      if (same) return { placeholder: db.save<Placeholder>("bom_placeholders", { ...same, quantity: same.quantity + quantity }), merged: true };
      const sources = ["parts", "apollo", "manual"] as const;
      const placeholder = db.save<Placeholder>("bom_placeholders", {
        bomId: bom._id,
        name,
        link: text(request.link, "link", true),
        quantity,
        unitCost: request.unitCost === undefined ? 0 : money(request.unitCost, "Item cost"),
        note: text(request.note, "note", true),
        itemType: text(request.itemType, "item type", true),
        source: sources.find((x) => x === request.source) ?? (actor.agent ? "apollo" : "manual"),
        sourceNote: text(request.sourceNote, "where it came from", true),
        requestedBy: stamp(actor),
      });
      db.writeHistory(actor, { kind: "bomPlaceholder", id: placeholder._id }, "asked for", `${quantity} x ${name}`);
      return { placeholder, merged: false };
    },
  },
  savePlaceholder: {
    who: "team",
    run: (request, _actor, db) => {
      const input = (request.placeholder ?? {}) as Record<string, unknown>;
      const existing = get<Placeholder>(db, "bom_placeholders", input._id, "placeholder");
      const quantity = Math.floor(Number(input.quantity));
      if (!(quantity >= 1 && quantity <= 100_000)) throw new OpsError("bad-request", "Quantity must be 1 or more.");
      return {
        placeholder: db.save<Placeholder>("bom_placeholders", {
          ...existing,
          name: text(input.name, "item name"),
          link: text(input.link, "link", true),
          quantity,
          unitCost: money(input.unitCost ?? 0, "Item cost"),
          note: text(input.note, "note", true),
          itemType: text(input.itemType, "item type", true),
        }),
      };
    },
  },
  removePlaceholder: {
    who: "team",
    run: (request, actor, db) => {
      const placeholder = get<Placeholder>(db, "bom_placeholders", request.placeholderId, "placeholder");
      db.remove("bom_placeholders", placeholder._id);
      db.writeHistory(actor, { kind: "bomPlaceholder", id: placeholder._id }, "removed", placeholder.name);
      return {};
    },
  },
  approvePlaceholder: {
    who: "team",
    run: (request, actor, db) => {
      const placeholder = get<Placeholder>(db, "bom_placeholders", request.placeholderId, "placeholder");
      const order = get<Order>(db, "bom_orders", request.orderId, "order");
      const vendor = text(request.vendor, "vendor");
      const sections = db.rows<Section>("bom_sections").filter((x) => x.orderId === order._id);
      const section = sections.find((x) => x.vendor.toLowerCase() === vendor.toLowerCase()) ?? db.save<Section>("bom_sections", newSection(order._id, vendor, sections.length));
      const line = db.save<Line>("bom_lines", {
        sectionId: section._id,
        name: placeholder.name,
        link: placeholder.link,
        vendorPartNumber: "",
        unitCost: placeholder.unitCost,
        quantity: placeholder.quantity,
        comments: placeholder.note,
        requestedBy: placeholder.requestedBy,
        signatures: [], orderedAt: "", receivedQty: 0, receivedAt: "", receivedBy: null, inventoryItemId: "",
      });
      const [placed] = placeLines(db, section._id, [line._id], "");
      db.remove("bom_placeholders", placeholder._id);
      db.writeHistory(actor, { kind: "bomLine", id: line._id }, "sent to a vendor", `${placeholder.name} to ${section.vendor}`);
      return { line: placed ?? line, section };
    },
  },
  saveVendor: {
    who: "lead",
    run: (request, actor, db) => {
      const input = (request.vendor ?? {}) as Record<string, unknown>;
      const all = db.rows<Vendor>("bom_vendors");
      const existing = input._id ? all.find((v) => v._id === input._id) : undefined;
      if (input._id && !existing) throw new OpsError("bad-request", "That vendor doesn't exist any more. Reload the page.");
      const name = text(input.name, "vendor name");
      if (all.some((v) => v._id !== existing?._id && v.name.toLowerCase() === name.toLowerCase())) throw new OpsError("bad-request", `${name} is already on the list.`);
      const icon = typeof input.icon === "string" ? input.icon : existing?.icon ?? "";
      if (icon && (icon.length > 80_000 || !/^data:image\/(png|jpeg|webp|gif|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(icon))) throw new OpsError("bad-request", "Use a small picture (PNG, JPG, WebP or SVG).");
      const saved = db.save<Vendor>("bom_vendors", { ...existing, name, icon, sortOrder: existing?.sortOrder ?? all.length });
      db.writeHistory(actor, { kind: "bomVendor", id: saved._id }, existing ? "updated" : "added", name);
      return { vendor: saved };
    },
  },
  removeVendor: {
    who: "lead",
    run: (request, actor, db) => {
      const vendor = get<Vendor>(db, "bom_vendors", request.vendorId, "vendor");
      const used = db.rows<Preference>("bom_preferences").filter((p) => p.vendor.toLowerCase() === vendor.name.toLowerCase());
      if (used.length) throw new OpsError("conflict", `${vendor.name} is the preferred vendor for ${used.length === 1 ? "something" : used.length + " things"}. Change those first.`);
      db.remove("bom_vendors", vendor._id);
      db.writeHistory(actor, { kind: "bomVendor", id: vendor._id }, "removed", vendor.name);
      return {};
    },
  },
  savePreference: {
    who: "lead",
    run: (request, actor, db) => {
      const input = (request.preference ?? {}) as Record<string, unknown>;
      const kind = input.kind === "item" ? "item" : "type";
      const key = text(input.key, kind === "item" ? "item" : "item type");
      const vendor = db.rows<Vendor>("bom_vendors").find((v) => v.name.toLowerCase() === String(input.vendor ?? "").toLowerCase());
      if (!vendor) throw new OpsError("bad-request", "Choose a vendor from the list.");
      const all = db.rows<Preference>("bom_preferences");
      const existing = input._id ? all.find((p) => p._id === input._id) : undefined;
      const clash = all.find((p) => p._id !== existing?._id && p.kind === kind && nameKey(p.key) === nameKey(key));
      const saved = db.save<Preference>("bom_preferences", { ...(existing ?? clash), kind, key, vendor: vendor.name });
      db.writeHistory(actor, { kind: "bomVendor", id: saved._id }, "preference saved", `${key} -> ${vendor.name}`);
      return { preference: saved };
    },
  },
  removePreference: {
    who: "lead",
    run: (request, _actor, db) => {
      db.remove("bom_preferences", get<Preference>(db, "bom_preferences", request.preferenceId, "preference")._id);
      return {};
    },
  },
  saveLine: { who: "team", run: (request, actor, db) => saveLine(db, actor, (request.line ?? {}) as Record<string, unknown>) },
  addLines: {
    who: "team",
    run: (request, actor, db) => {
      const inputs = (Array.isArray(request.lines) ? request.lines : []) as Record<string, unknown>[];
      if (!inputs.length || inputs.length > 100) throw new OpsError("bad-request", "Paste between 1 and 100 rows at a time.");
      const section = get<Section>(db, "bom_sections", request.sectionId, "vendor section");
      // Every row is checked before any is saved, so a bad row never leaves half a paste behind.
      const cleaned = inputs.map((input, i) => {
        const quantity = Math.floor(Number(input.quantity));
        if (!(quantity >= 1 && quantity <= 100_000)) throw new OpsError("bad-request", `Row ${i + 1}: quantity must be 1 or more.`);
        return {
          sectionId: section._id,
          name: text(input.name, `item name in row ${i + 1}`),
          link: text(input.link, "link", true),
          vendorPartNumber: text(input.vendorPartNumber, "part number", true),
          unitCost: money(input.unitCost, `Row ${i + 1}: item cost`),
          quantity,
          comments: text(input.comments, "comments", true),
          requestedBy: stamp(actor),
          signatures: [], orderedAt: "", receivedQty: 0, receivedAt: "", receivedBy: null, inventoryItemId: "",
        };
      });
      const saved = cleaned.map((line) => db.save<Line>("bom_lines", line));
      const lines = placeLines(db, section._id, saved.map((l) => l._id), typeof request.afterLineId === "string" ? request.afterLineId : "");
      db.writeHistory(actor, { kind: "bomSection", id: section._id }, "pasted lines", `${lines.length} into ${section.vendor}`);
      return { lines };
    },
  },
  removeLine: {
    who: "team",
    run: (request, actor, db) => {
      const line = get<Line>(db, "bom_lines", request.lineId, "line");
      if (line.orderedAt || line.signatures.length) {
        throw new OpsError("conflict", "A signed or ordered line can't be removed. A lead can reopen it first.");
      }
      db.remove("bom_lines", line._id);
      db.writeHistory(actor, { kind: "bomLine", id: line._id }, "removed", line.name);
      return {};
    },
  },
  reopenLine: {
    who: "lead",
    run: (request, actor, db) => {
      const line = get<Line>(db, "bom_lines", request.lineId, "line");
      if (line.receivedQty > 0) throw new OpsError("conflict", "This line was already received.");
      const saved = db.save<Line>("bom_lines", { ...line, signatures: [], orderedAt: "" });
      db.writeHistory(actor, { kind: "bomLine", id: line._id }, "reopened", line.name);
      return { line: saved };
    },
  },
  signLines: { who: "approver", run: (request, actor, db) => signLines(db, actor, request) },
  approveSection: {
    who: "approver",
    run: (request, actor, db) => {
      const section = get<Section>(db, "bom_sections", request.sectionId, "vendor section");
      const saved = db.save<Section>("bom_sections", { ...section, approval: stamp(actor) });
      db.writeHistory(actor, { kind: "bomSection", id: section._id }, "approved to order", section.vendor);
      return { section: saved };
    },
  },
  setTotal: { who: "approver", run: (request, actor, db) => setTotal(db, actor, request) },
  setOrdered: { who: "approver", run: (request, actor, db) => setOrdered(db, actor, request) },
  receiveLines: { who: "team", run: (request, actor, db) => receiveLines(db, actor, request) },
  linkLineToInventory: {
    who: "team",
    run: (request, actor, db) => {
      const line = get<Line>(db, "bom_lines", request.lineId, "line");
      const saved = db.save<Line>("bom_lines", { ...line, inventoryItemId: text(request.inventoryItemId, "inventory item", true) });
      db.writeHistory(actor, { kind: "bomLine", id: line._id }, "linked to inventory", line.name);
      return { line: saved };
    },
  },
  importOrder: { who: "lead", run: (request, actor, db) => importOrder(db, actor, request) },
  bomArriving: {
    who: "team",
    run: (_request, _actor, db) => {
      const sections = db.rows<Section>("bom_sections");
      const orders = db.rows<Order>("bom_orders");
      const items = db.rows<Line>("bom_lines").filter((l) => l.orderedAt && l.receivedQty < l.quantity).map((l) => {
        const section = sections.find((x) => x._id === l.sectionId)!;
        const order = orders.find((o) => o._id === section.orderId)!;
        return { lineId: l._id, name: l.name, quantity: l.quantity, receivedQty: l.receivedQty, vendor: section.vendor, order: order.customName || `Order ${order.sequence}`, orderDate: section.orderDate, expectedArrival: section.expectedArrival };
      });
      return { items };
    },
  },
  bomWaiting: {
    who: "approver",
    run: (_request, actor, db) => {
      const sections = db.rows<Section>("bom_sections");
      const orders = db.rows<Order>("bom_orders");
      const items = db.rows<Line>("bom_lines").filter((l) => {
        const order = orderOfLine(db, l);
        return !!order && isFinalized(order) && !cantSign(l, actor.id);
      }).map((l) => {
        const section = sections.find((x) => x._id === l.sectionId)!;
        const order = orders.find((o) => o._id === section.orderId)!;
        return { lineId: l._id, name: l.name, quantity: l.quantity, unitCost: l.unitCost, vendor: section.vendor, order: order.customName || `Order ${order.sequence}`, signatures: l.signatures.length };
      });
      return { items };
    },
  },
});

// ----- made-up starting data: one BOM with one order in every stage of the flow -----

seedMock((db) => {
  const lead: MockActor = { id: "demo-lead", name: "Demo Lead", badges: [], agent: false };
  const mentor: MockActor = { id: "demo-mentor", name: "Demo Mentor", badges: [], agent: false };
  const booster: MockActor = { id: "demo-booster", name: "Demo Booster", badges: [], agent: false };
  STARTING_VENDORS.forEach((name, i) => db.save<Vendor>("bom_vendors", { name, icon: "", sortOrder: i }));
  for (const [key, vendor] of STARTING_TYPES) db.save<Preference>("bom_preferences", { kind: "type", key, vendor });
  db.save<Preference>("bom_preferences", { kind: "item", key: "12 inch gold zip ties, 100 pack", vendor: "Amazon" });
  const bom = db.save<Bom>("bom_boms", { name: "2027 Competition BOM", season: "2027", status: "open" });
  const { order } = createOrder(db, lead, { bomId: bom._id });
  const box = (vendor: string) => db.rows<Section>("bom_sections").find((x) => x.orderId === order._id && x.vendor === vendor) ?? db.save<Section>("bom_sections", newSection(order._id, vendor, db.rows<Section>("bom_sections").length));
  const add = (vendor: string, name: string, unitCost: number, quantity: number, link: string) =>
    saveLine(db, lead, { sectionId: box(vendor)._id, name, unitCost, quantity, link }).line;

  // Amazon: ordered, one line received.
  const gloves = add("Amazon", "Safety work gloves, 12 pairs", 17.98, 1, "https://www.amazon.com/dp/EXAMPLE1");
  const ties = add("Amazon", "12 inch gold zip ties, 100 pack", 12.99, 3, "https://www.amazon.com/dp/EXAMPLE2");
  // REV Robotics: one line fully signed, one signed once, one new.
  const neo = add("REV Robotics", "NEO Vortex brushless motor", 90, 4, "https://www.revrobotics.com/rev-21-1652/");
  const flex = add("REV Robotics", "SPARK Flex motor controller", 100, 4, "https://www.revrobotics.com/rev-11-2159/");
  add("REV Robotics", "MAXSpline shaft, 12 in", 14, 2, "https://www.revrobotics.com/");
  // McMaster-Carr: nothing signed yet.
  add("McMaster-Carr", "10-32 x 1/2 in socket head screws, 100 pack", 11.42, 2, "https://www.mcmaster.com/91251A342/");
  add("McMaster-Carr", "1/2 in hex shaft collar", 3.87, 10, "https://www.mcmaster.com/");

  // Signing starts once the order is finalized.
  db.save<Order>("bom_orders", { ...order, finalizedAt: new Date().toISOString(), finalizedBy: stamp(lead) });
  for (const signer of [mentor, booster]) signLines(db, signer, { action: "signLines", lineIds: [gloves._id, ties._id] });
  db.save<Section>("bom_sections", { ...box("Amazon"), approval: stamp(mentor) });
  setTotal(db, booster, { action: "setTotal", sectionId: box("Amazon")._id, finalTotal: 61.37, orderDate: "2027-01-12" });
  setOrdered(db, booster, { action: "setOrdered", lineIds: [gloves._id, ties._id] });
  receiveLines(db, lead, { action: "receiveLines", items: [{ lineId: gloves._id, quantity: 1 }] });
  signLines(db, mentor, { action: "signLines", lineIds: [neo._id, flex._id] });
  signLines(db, booster, { action: "signLines", lineIds: [neo._id] });

  // Things asked for that nobody has sent to a vendor yet.
  const ask = (name: string, quantity: number, extra: Record<string, unknown>) =>
    db.save<Placeholder>("bom_placeholders", { bomId: bom._id, name, link: "", quantity, unitCost: 0, note: "", itemType: "", source: "manual", sourceNote: "", requestedBy: stamp(lead), ...extra });
  ask("Anderson connectors, 10 pack", 2, { link: "https://www.digikey.com/en/products/detail/anderson-sb50", itemType: STARTING_TYPES[2][0], source: "parts", sourceNote: "Added from Parts · low stock" });
  ask("HTD 5mm belt 70T 15mm", 3, { link: "https://wcproducts.com/htd-5mm-70t", source: "parts", sourceNote: "Added from Parts · low stock" });
  ask("Camera lens wipes", 1, { source: "apollo", sourceNote: "Asked Apollo: “add camera lens wipes to the BOM”" });
});
