// Demo backend for Production: made-up parts in every stage, and the same badge rules as ops/server/production.ts,
// in memory. If you change a rule here, change it there too (packages/data/test/production.test.ts runs checks
// against the shared rules, and ops-api.test.ts against the server).
import { mockActions, seedMock, type MockActor, type MockDb } from "../ops/mock";
import { rolesFor } from "../ops/roles";
import { OpsError, type ApiRequest } from "../ops/types";
import * as rules from "./rules";
import type { Part, PartEvent, PartRequest } from "./types";

const PARTS = "production_parts";
const EVENTS = "production_events";
const who = (actor: MockActor): rules.Who => ({ id: actor.id, name: actor.name });

function need(allowed: boolean, message: string): void {
  if (!allowed) throw new OpsError("forbidden", message);
}

function addEvent(db: MockDb, actor: MockActor, part: Part, event: { kind: PartEvent["kind"]; text: string; minutes?: number }): void {
  db.save<PartEvent>(EVENTS, { partId: part._id, partName: part.partName, kind: event.kind, memberId: actor.id, name: actor.name, at: new Date().toISOString(), text: event.text, minutes: event.minutes ?? 0 });
  db.writeHistory(actor, { kind: "part", id: part._id }, event.kind, `${rules.partLabel(part)} ${part.partName}`);
}

function getPart(db: MockDb, id: unknown): Part {
  const part = db.rows<Part>(PARTS).find((p) => p._id === id);
  if (!part) throw new OpsError("bad-request", "That part doesn't exist any more. Reload the page.");
  return part;
}

/** The rules throw plain Errors with sentences a person can read; the API answers those as a normal refusal. */
function plain<T>(run: () => T): T {
  try {
    return run();
  } catch (err) {
    if (err instanceof OpsError) throw err;
    throw new OpsError("bad-request", err instanceof Error ? err.message : "That didn't work.");
  }
}

function requestParts(request: ApiRequest, actor: MockActor, db: MockDb) {
  need(rolesFor(actor.badges).design, "Only Design and Leads can request parts.");
  const list = Array.isArray(request.parts) ? (request.parts as PartRequest[]) : [];
  if (!list.length || list.length > 50) throw new OpsError("bad-request", "Send 1 to 50 parts.");
  const saved: Part[] = [];
  for (const raw of list) {
    const task = raw.taskId ? db.rows("icarus_tasks").find((t) => t._id === raw.taskId) : undefined;
    const input = { ...raw, projectId: task ? String(task.projectId ?? "") : raw.projectId, dueDate: task ? String(task.dueDate ?? "") || raw.dueDate : raw.dueDate };
    const draft = plain(() => rules.newPart(input, db.takeNumber("part"), who(actor)));
    if (draft.print) draft.print = { ...draft.print, order: rules.nextPrintOrder([...db.rows<Part>(PARTS), ...saved]) };
    const part = db.save<Part>(PARTS, draft);
    saved.push(part);
    addEvent(db, actor, part, { kind: "requested", text: `x${part.quantity}` });
  }
  return { parts: saved };
}

function partStep(request: ApiRequest, actor: MockActor, db: MockDb) {
  const step = String(request.step);
  const r = rolesFor(actor.badges);
  need(step === "requestCancel" ? r.design : r.manufacturing, step === "requestCancel" ? "Only Design and Leads can cancel a part." : "Only Manufacturing and Leads can do that.");
  const part = getPart(db, request.partId);
  const me = who(actor);
  const location = typeof request.location === "string" ? request.location : "";
  const change = plain(() => {
    if (step === "claim") return rules.claim(part, me);
    if (step === "pause") return rules.pause(part, me, location);
    if (step === "finish") return rules.finish(part, me, location);
    if (step === "release") return rules.release(part, me, String(request.notes ?? ""), (request.file as { name: string; url: string } | undefined)?.url ? (request.file as { name: string; url: string }) : undefined);
    if (step === "requestCancel") return rules.requestCancel(part, me);
    if (step === "verifyCancel") return rules.verifyCancel(part, me);
    if (step === "printStage") return rules.setPrintStage(part, String(request.stage) as never, me, String(request.reason ?? ""));
    throw new OpsError("bad-request", "Unknown step.");
  });
  const saved = db.save<Part>(PARTS, change.part);
  addEvent(db, actor, saved, change.event);
  syncTask(db, actor, part, saved);
  return { part: saved };
}

/** Claiming a part claims its Icarus task; finishing the part marks the task done when its other parts are done too. */
function syncTask(db: MockDb, actor: MockActor, before: Part, after: Part): void {
  const task = after.taskId ? db.rows("icarus_tasks").find((t) => t._id === after.taskId) : undefined;
  if (!task) return;
  const owners = (task.ownerIds as string[]) ?? [];
  if (after.status === "in-progress" && before.status !== "in-progress" && !owners.includes(actor.id)) {
    db.save("icarus_tasks", { ...task, ownerIds: [...owners, actor.id], status: task.status === "not-started" ? "in-progress" : task.status });
  } else if (after.status === "done" && before.status !== "done") {
    const others = db.rows<Part>(PARTS).filter((p) => p.taskId === after.taskId && p._id !== after._id && p.status !== "cancelled");
    if (others.every((p) => p.status === "done")) db.save("icarus_tasks", { ...task, status: "done" });
  }
}

const EDITABLE = ["partName", "subassembly", "cadLink", "material", "thickness", "length", "width", "quantity", "accuracy", "priority", "dueDate", "taskId"] as const;

function savePart(request: ApiRequest, actor: MockActor, db: MockDb) {
  const r = rolesFor(actor.badges);
  need(r.design, "Only Design and Leads can edit a request.");
  const part = getPart(db, request.partId);
  need(r.lead || part.designerId === actor.id, "You can edit your own requests. Leads can edit anyone's.");
  const changes = (request.changes ?? {}) as Record<string, unknown>;
  const edited = EDITABLE.filter((f) => f in changes && changes[f] !== part[f]);
  if (!edited.length) return { part };
  if (edited.includes("quantity") && !(Number.isInteger(changes.quantity) && (changes.quantity as number) >= 1)) throw new OpsError("bad-request", "Quantity must be 1 or more.");
  const next = { ...part, ...Object.fromEntries(edited.map((f) => [f, changes[f]])) } as Part;
  const saved = db.save<Part>(PARTS, next);
  addEvent(db, actor, saved, { kind: "edited", text: edited.join(", ") });
  return { part: saved };
}

mockActions({
  requestParts: { who: "team", run: requestParts },
  partStep: { who: "team", run: partStep },
  savePart: { who: "team", run: savePart },
  uploadPartFile: {
    who: "team",
    run: (request, actor) => {
      const r = rolesFor(actor.badges);
      need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can upload part files.");
      const name = String(request.name ?? "file");
      if (!/\.(stl|step|stp|dxf|pdf|c2d|nc|gcode|3mf|svg|png|jpg)$/i.test(name)) throw new OpsError("bad-request", "Pick an STL, STEP, DXF, PDF, toolpath or picture file.");
      return { file: { name, url: `drive:demo-${name}` } };
    },
  },
  getPartFile: {
    who: "team",
    run: (request, _actor, db) => {
      const part = getPart(db, request.partId);
      const file = part.files.find((f) => f.url === request.url);
      if (!file) throw new OpsError("bad-request", "That file isn't on this part.");
      return { name: file.name, mime: "text/plain", data: btoa(`Demo file: ${file.name}`) };
    },
  },
  listParts: {
    who: "team",
    run: (request, _actor, db) => {
      const all = db.rows<Part>(PARTS);
      const statuses = Array.isArray(request.status) ? (request.status as unknown[]).map(String) : typeof request.status === "string" && request.status ? [request.status] : [];
      const days = Number(request.dueWithinDays);
      const limit = Number.isFinite(days) && days >= 0 ? new Date(Date.now() + days * 864e5).toISOString().slice(0, 10) : "";
      const shown = all
        .filter((p) => !statuses.length || statuses.includes(p.status))
        .filter((p) => !request.method || p.method === request.method)
        .filter((p) => !request.unclaimed || ((p.status === "open" || p.status === "paused") && p.method !== "print" && !rules.currentWorkers(p).length))
        .filter((p) => !limit || (p.dueDate && p.dueDate <= limit && p.status !== "done" && p.status !== "cancelled"))
        .sort(rules.byUrgency)
        .slice(0, 100);
      const counts: Record<string, number> = {};
      for (const p of all) counts[p.status] = (counts[p.status] ?? 0) + 1;
      return {
        parts: shown.map((p) => ({ id: p._id, number: rules.partLabel(p), name: p.partName, quantity: p.quantity, method: p.method, material: p.material, status: p.status, subassembly: p.subassembly, priority: p.priority, dueDate: p.dueDate, requestedBy: p.designerName, workingOnIt: rules.currentWorkers(p).map((w) => w.name), location: p.location })),
        counts,
      };
    },
  },
  savePrint: {
    who: "team",
    run: (request, actor, db) => {
      const r = rolesFor(actor.badges);
      need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can change a print.");
      const part = getPart(db, request.partId);
      if (part.method !== "print" || !part.print) throw new OpsError("bad-request", "That part isn't a 3D print.");
      const input = (request.print ?? {}) as Record<string, unknown>;
      const num = (v: unknown, old: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : old);
      const print = { ...part.print, printer: typeof input.printer === "string" ? input.printer.trim() : part.print.printer, filament: typeof input.filament === "string" ? input.filament.trim() : part.print.filament, estMinutes: num(input.estMinutes, part.print.estMinutes), estGrams: num(input.estGrams, part.print.estGrams) };
      const saved = db.save<Part>(PARTS, { ...part, print });
      addEvent(db, actor, saved, { kind: "edited", text: "print details" });
      return { part: saved };
    },
  },
  addPartComment: {
    who: "team",
    run: (request, actor, db) => {
      const text = typeof request.text === "string" ? request.text.trim() : "";
      if (!text) throw new OpsError("bad-request", "Missing comment.");
      addEvent(db, actor, getPart(db, request.partId), { kind: "comment", text });
      return {};
    },
  },
  reorderPrints: {
    who: "team",
    run: (request, actor, db) => {
      const r = rolesFor(actor.badges);
      need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can change the print queue.");
      const changed = rules.reorderPrints(db.rows<Part>(PARTS).filter((p) => p.method === "print"), (request.ids as string[]) ?? []);
      for (const part of changed) db.save<Part>(PARTS, part);
      return { changed: changed.length };
    },
  },
  rememberCutPlan: {
    who: "team",
    run: (request, actor, db) => {
      need(rolesFor(actor.badges).manufacturing, "Only Manufacturing and Leads can plan cuts.");
      for (const spot of (request.spots as { partId: string; jobIds: string[]; stock: string }[]) ?? []) {
        const saved = db.save<Part>(PARTS, { ...getPart(db, spot.partId), cutJobIds: spot.jobIds, cutStock: spot.stock });
        addEvent(db, actor, saved, { kind: "planned", text: spot.stock });
      }
      return {};
    },
  },
  clearCutPlan: {
    who: "team",
    run: (request, actor, db) => {
      const r = rolesFor(actor.badges);
      need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can do that.");
      db.save<Part>(PARTS, { ...getPart(db, request.partId), cutJobIds: [], cutStock: "" });
      return {};
    },
  },
});

seedMock((db) => {
  const hedy: rules.Who = { id: "p-hedy", name: "Hedy Lamarr" };
  const lead: rules.Who = { id: "demo-lead", name: "Demo Lead" };
  const member: rules.Who = { id: "demo-member", name: "Demo Member" };
  const soon = (days: number) => new Date(Date.now() + days * 864e5).toLocaleDateString("en-CA");
  const project = db.rows("ops_projects")[0]?._id ?? "";
  const request = (over: Partial<PartRequest>): PartRequest => ({
    partName: "Part", projectId: project, taskId: "", subassembly: "Elevator", cadLink: "https://cad.onshape.com/documents/EXAMPLE", files: [],
    material: "Aluminum tube", thickness: "1/16 in", length: 12, width: 1, quantity: 1, method: "handmade", accuracy: "±1/32 in",
    priority: "normal", dueDate: soon(7), details: "", ...over,
  });
  let saved: Part[] = [];
  const add = (over: Partial<PartRequest>, designer = hedy): Part => {
    const number = db.takeNumber("part");
    const draft = rules.newPart(request(over), number, designer);
    if (draft.print) draft.print = { ...draft.print, order: rules.nextPrintOrder(saved) };
    const part: Part = { ...draft, _id: `demo-part-${number}` };
    saved = [...saved, part];
    return part;
  };
  const keep = (input: rules.Change | Part, actor: rules.Who = lead): Part => {
    const change = (input as rules.Change).event ? (input as rules.Change) : null;
    const part = change ? change.part : (input as Part);
    db.save<Part>(PARTS, part);
    saved = saved.map((p) => (p._id === part._id ? part : p));
    if (change) db.save<PartEvent>(EVENTS, { partId: part._id, partName: part.partName, kind: change.event.kind, memberId: actor.id, name: actor.name, at: new Date().toISOString(), text: change.event.text, minutes: change.event.minutes ?? 0 });
    return part;
  };

  keep(add({ partName: "Elevator upright", quantity: 2, priority: "urgent", dueDate: soon(2), details: "Deburr the ends." }));
  const hex = keep(rules.claim(add({ partName: '1.484" hex shaft', material: "Hex shaft", thickness: "1/2 in hex", length: 1.484, width: 0, accuracy: "±1/32 in" }), member), member);
  keep(rules.finish(hex, member, "Shop → Red cart"), member);
  keep(rules.claim(add({ partName: "Cross tube", length: 21, priority: "low" }), member), member);
  keep(add({ partName: "Spacer", material: "PETG", thickness: "", length: 1, width: 1, quantity: 6, method: "print", subassembly: "Elevator", print: { printer: "Prusa MK4", filament: "PETG black", estMinutes: 60, estGrams: 22 } }));
  const bracket = rules.claim(add({ partName: "Bumper bracket", subassembly: "Intake", material: "Aluminum sheet", thickness: "1/8 in", length: 4, width: 2, quantity: 4 }), hedy);
  keep(rules.pause(keep(bracket, hedy), hedy, "Shop → Red cart"), hedy);
  keep(add({ partName: "Gearbox plate", subassembly: "Intake", material: "Aluminum sheet", thickness: "1/4 in", length: 8, width: 5, method: "shapeoko", priority: "high" }));
  keep(add({ partName: "Camera mount", subassembly: "Intake", material: "PETG", thickness: "", length: 3, width: 2, method: "print", print: { printer: "Prusa MK4", filament: "PETG", estMinutes: 120, estGrams: 40 } }));
  // Planned on Inventory's demo sheet (its demo data has a planned cut job for a gusset plate), so the part page can draw the plan.
  keep({ ...add({ partName: "Gusset plate", subassembly: "Climber", material: "Aluminum sheet", thickness: "1/8 in", length: 4, width: 3, quantity: 1 }), cutJobIds: ["PR-00000001"], cutStock: '6061 Aluminum, 1/8 in' });
  const hook = rules.claim(add({ partName: "Hook plate", subassembly: "Climber", quantity: 2 }), member);
  keep(rules.finish(keep(hook, member), member, "Shop → Metal rack"), member);
});
