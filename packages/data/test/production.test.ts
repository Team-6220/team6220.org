// Production: the life of a part, the badge rules, and the demo backend.
import { describe, expect, it } from "vitest";
import { production } from "../src/index";
import { mockDb, mockTransport, resetMock } from "../src/ops/mock";
import { makeOps } from "./helpers/ops-server";
import { rolesFor } from "../src/ops/roles";
import type { Part, PartRequest } from "../src/production/types";

const hedy = { id: "p-hedy", name: "Hedy" };
const ryan = { id: "p-ryan", name: "Ryan" };
const request = (over: Partial<PartRequest> = {}): PartRequest => ({
  partName: "Elevator upright", projectId: "", taskId: "", subassembly: "Elevator", cadLink: "", files: [], material: "Aluminum tube", thickness: "",
  length: 38.5, width: 1, quantity: 2, method: "handmade", accuracy: "", priority: "normal", dueDate: "", details: "", ...over,
});
const part = (over: Partial<PartRequest> = {}): Part => ({ ...production.newPart(request(over), 123, hedy), _id: "part-1" });
/** Applies a step the way the server does: the changed part is what gets saved. */
const apply = (c: { part: Part }) => c.part;

describe("who may do what", () => {
  const roles = (...badges: string[]) => rolesFor(badges);
  it("comes from the Design and Manufacturing badges, and Leads can do everything", () => {
    expect(roles("Team Member", "Subteam: Design")).toMatchObject({ design: true, manufacturing: false });
    expect(roles("Team Member", "Subteam: Manufacturing")).toMatchObject({ design: false, manufacturing: true });
    expect(roles("Team Member", "Subteam: Programming")).toMatchObject({ design: false, manufacturing: false });
    expect(roles("Team Member", "Lead")).toMatchObject({ design: true, manufacturing: true });
    expect(roles("Team Member", "Subteam: Design", "Subteam: Manufacturing")).toMatchObject({ design: true, manufacturing: true });
  });
});

describe("the life of a part", () => {
  it("starts open, or pending setup for the Shapeoko, and prints join the end of the queue", () => {
    expect(part()).toMatchObject({ status: "open", designerName: "Hedy", print: null, subassembly: "Elevator" });
    expect(part({ method: "shapeoko" }).status).toBe("pending-setup");
    expect(part({ method: "print", print: { filament: "PETG black" } }).print).toMatchObject({ filament: "PETG black", stage: "queued" });
    expect(production.partLabel(part())).toBe("PR-0123");
    expect(() => production.newPart(request({ partName: " " }), 1, hedy)).toThrow(/needs a name/);
    expect(() => production.newPart(request({ quantity: 0 }), 1, hedy)).toThrow(/Quantity/);
  });

  it("needs setup notes before a Shapeoko part can be made, and records who set it up", () => {
    const pending = part({ method: "shapeoko" });
    expect(() => production.claim(pending, ryan)).toThrow(/can't be claimed/);
    expect(() => production.release(pending, ryan, " ")).toThrow(/stock size/);
    expect(production.release(pending, ryan, "Stock 9 x 6").part).toMatchObject({ status: "open", setupBy: "Ryan", setupNotes: "Stock 9 x 6" });
  });

  it("lets several people claim a part, and pausing keeps the part in progress while someone still has it", () => {
    const one = apply(production.claim(part(), ryan));
    const two = apply(production.claim(one, hedy));
    expect(two.status).toBe("in-progress");
    expect(production.currentWorkers(two).map((w) => w.name)).toEqual(["Ryan", "Hedy"]);
    expect(() => production.claim(two, ryan)).toThrow(/already have/);
    expect(() => production.pause(two, ryan, " ")).toThrow(/where you left/);
    const oneLeft = apply(production.pause(two, ryan, "Shop → Red cart"));
    expect(oneLeft.status).toBe("in-progress");
    const none = apply(production.pause(oneLeft, hedy, "Shop → Red cart"));
    expect(none).toMatchObject({ status: "paused", location: "Shop → Red cart" });
    expect(none.work.map((w) => w.result)).toEqual(["paused", "paused"]);
    // Someone else can pick it up again.
    expect(apply(production.claim(none, ryan)).status).toBe("in-progress");
  });

  it("finishes for everyone, with where it was put and how long it took", () => {
    const claimed = apply(production.claim(part(), ryan));
    expect(() => production.finish(claimed, hedy, "Pit cart")).toThrow(/Claim the part/);
    expect(() => production.finish(claimed, ryan, "")).toThrow(/where you put it/);
    const done = production.finish(claimed, ryan, "Pit cart");
    expect(done.part).toMatchObject({ status: "done", location: "Pit cart" });
    expect(done.event).toMatchObject({ kind: "finished", text: "Pit cart" });
    expect(production.currentWorkers(done.part)).toEqual([]);
  });

  it("cancels at once when nobody has the part, and waits for the claimer to verify when someone does", () => {
    expect(production.requestCancel(part(), hedy).part.status).toBe("cancelled");
    const claimed = apply(production.claim(part(), ryan));
    const asked = apply(production.requestCancel(claimed, hedy));
    expect(asked).toMatchObject({ status: "cancel-requested", cancelRequestedBy: "Hedy" });
    expect(() => production.verifyCancel(asked, hedy)).toThrow(/claimed the part/);
    expect(production.verifyCancel(asked, ryan).part.status).toBe("cancelled");
    expect(() => production.requestCancel(production.finish(claimed, ryan, "Pit cart").part, hedy)).toThrow(/already closed/);
  });

  it("moves prints along the queue, and a failed print goes back with the reason", () => {
    const print = part({ method: "print", print: { filament: "PETG" } });
    expect(() => production.claim(print, ryan)).toThrow(/Print queue/);
    const printing = apply(production.setPrintStage(print, "printing", ryan));
    expect(printing).toMatchObject({ status: "printing", print: { stage: "printing" } });
    expect(() => production.setPrintStage(printing, "failed", ryan, " ")).toThrow(/what went wrong/);
    const failed = apply(production.setPrintStage(printing, "failed", ryan, "Warped off the bed"));
    expect(failed).toMatchObject({ status: "open", print: { stage: "queued", failReason: "Warped off the bed" } });
    expect(apply(production.setPrintStage(apply(production.setPrintStage(failed, "printing", ryan)), "done", ryan)).status).toBe("done");
  });

  it("puts prints in the order given and numbers only the ones that moved", () => {
    const make = (id: string, order: number) => ({ ...part({ method: "print" }), _id: id, print: { ...part({ method: "print" }).print!, order } });
    const prints = [make("a", 1), make("b", 2), make("c", 3)];
    expect(production.reorderPrints(prints, ["c", "a", "b"]).map((p) => [p._id, p.print!.order])).toEqual([["c", 1], ["a", 2], ["b", 3]]);
    expect(production.reorderPrints(prints, ["a", "b", "c"])).toEqual([]);
    expect(production.nextPrintOrder(prints)).toBe(4);
  });

  it("groups parts by subassembly with how many are made, ignoring cancelled ones", () => {
    const done = { ...part(), _id: "1", status: "done" as const };
    const cancelled = { ...part(), _id: "2", status: "cancelled" as const };
    const other = { ...part({ subassembly: "Intake" }), _id: "3" };
    const none = { ...part({ subassembly: "" }), _id: "4" };
    expect(production.bySubassembly([done, cancelled, other, none]).map((g) => [g.name, g.made, g.total])).toEqual([["Elevator", 1, 1], ["Intake", 0, 1], ["", 0, 1]]);
    expect(production.subassemblyNames([done, other, none])).toEqual(["Elevator", "Intake"]);
  });
});

// The badge rules, checked against BOTH backends with the same steps:
//   - the real one: ops/server/production.ts, run in Node against a fake Wix;
//   - the demo one: production/mock.ts.
type Answer = Record<string, any>;
interface Backend {
  send(role: string, action: string, args?: Record<string, unknown>): Promise<Answer>;
  rows(collection: string): Record<string, any>[];
}
function realBackend(): Backend {
  const tokens: Record<string, string> = { lead: "tok-lead-0123456789abcdef", member: "tok-member-0123456789abcdef", mentor: "tok-mentor-0123456789abcdef" };
  const script = makeOps({
    [tokens.lead]: { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] },
    [tokens.member]: { id: "m-member", status: "APPROVED", badges: ["b-team", "b-programming", "b-manufacturing"] },
    [tokens.mentor]: { id: "m-mentor", status: "APPROVED", badges: ["b-mentor"] },
  });
  return { send: async (role, action, args = {}) => script.post({ action, token: tokens[role], ...args }), rows: (c) => script.rows(c) as Record<string, any>[] };
}
function demoBackend(): Backend {
  resetMock();
  for (const collection of ["production_parts", "production_events"]) mockDb().rows(collection).length = 0;
  return { send: (role, action, args = {}) => mockTransport({ action, token: `mock:${role}`, ...args }), rows: (c) => mockDb().rows(c) as Record<string, any>[] };
}

describe.each([
  ["ops-api (production.ts)", realBackend],
  ["demo (production/mock.ts)", demoBackend],
])("Production badge rules: %s", (_name, makeBackend) => {
  const form = (over: Partial<PartRequest> = {}) => request({ partName: "Gusset", quantity: 2, ...over });

  it("lets Design and Leads request parts and refuses everyone else", async () => {
    const b = makeBackend();
    expect((await b.send("member", "requestParts", { parts: [form()] })).ok).toBe(false);
    expect((await b.send("mentor", "requestParts", { parts: [form()] })).ok).toBe(false);
    const made = await b.send("lead", "requestParts", { parts: [form(), form({ partName: "Plate", method: "shapeoko" })] });
    expect(made.ok).toBe(true);
    expect(made.parts.map((p: Part) => [p.partName, p.status, p.number])).toEqual([["Gusset", "open", expect.any(Number)], ["Plate", "pending-setup", expect.any(Number)]]);
    expect(b.rows("production_events").map((e) => e.kind)).toEqual(["requested", "requested"]);
  });

  it("lets only Manufacturing claim, finish and set up, and only Design cancel", async () => {
    const b = makeBackend();
    const [open, shapeoko] = (await b.send("lead", "requestParts", { parts: [form(), form({ method: "shapeoko" })] })).parts as Part[];
    expect((await b.send("mentor", "partStep", { partId: open._id, step: "claim" })).ok).toBe(false);
    expect((await b.send("member", "partStep", { partId: shapeoko._id, step: "claim" })).message).toMatch(/can't be claimed/);
    expect((await b.send("member", "partStep", { partId: shapeoko._id, step: "release", notes: "Stock 9 x 6" })).part.status).toBe("open");
    expect((await b.send("member", "partStep", { partId: open._id, step: "claim" })).part.status).toBe("in-progress");
    // Manufacturing cannot cancel; Design (here a Lead) can, and the claimer then has to verify.
    expect((await b.send("member", "partStep", { partId: open._id, step: "requestCancel" })).ok).toBe(false);
    expect((await b.send("lead", "partStep", { partId: open._id, step: "requestCancel" })).part.status).toBe("cancel-requested");
    expect((await b.send("lead", "partStep", { partId: open._id, step: "verifyCancel" })).ok).toBe(false);
    expect((await b.send("member", "partStep", { partId: open._id, step: "verifyCancel" })).part.status).toBe("cancelled");
    expect(b.rows("production_events").map((e) => e.kind)).toEqual(expect.arrayContaining(["claimed", "released", "cancel-requested", "cancelled"]));
  });

  it("asks where the piece is, and logs how long it took", async () => {
    const b = makeBackend();
    const [part] = (await b.send("lead", "requestParts", { parts: [form()] })).parts as Part[];
    await b.send("member", "partStep", { partId: part._id, step: "claim" });
    expect((await b.send("member", "partStep", { partId: part._id, step: "finish" })).message).toMatch(/where you put it/);
    const done = await b.send("member", "partStep", { partId: part._id, step: "finish", location: "Pit cart" });
    expect(done.part).toMatchObject({ status: "done", location: "Pit cart" });
    expect(b.rows("production_events").at(-1)).toMatchObject({ kind: "finished", text: "Pit cart", name: expect.any(String) });
  });

  it("lets you edit your own request, and anyone's if you are a Lead; comments are for the whole team", async () => {
    const b = makeBackend();
    const [part] = (await b.send("lead", "requestParts", { parts: [form()] })).parts as Part[];
    expect((await b.send("member", "savePart", { partId: part._id, changes: { quantity: 5 } })).ok).toBe(false);
    expect((await b.send("lead", "savePart", { partId: part._id, changes: { quantity: 5 } })).part.quantity).toBe(5);
    expect((await b.send("lead", "savePart", { partId: part._id, changes: { quantity: 0 } })).ok).toBe(false);
    expect((await b.send("member", "addPartComment", { partId: part._id, text: "Which side is up?" })).ok).toBe(true);
    expect(b.rows("production_events").at(-1)).toMatchObject({ kind: "comment", text: "Which side is up?" });
  });

  it("orders the print queue", async () => {
    const b = makeBackend();
    const made = (await b.send("lead", "requestParts", { parts: [form({ method: "print", print: { filament: "PETG" } }), form({ method: "print", print: { filament: "PLA" } })] })).parts as Part[];
    expect(made.map((p) => p.print!.order)).toEqual([1, 2]);
    await b.send("member", "reorderPrints", { ids: [made[1]._id, made[0]._id] });
    const orders = Object.fromEntries(b.rows("production_parts").map((p) => [p._id, p.print.order]));
    expect(orders).toEqual({ [made[1]._id]: 1, [made[0]._id]: 2 });
  });
});

describe("Production demo data", () => {
  it("has parts in every stage, with a log", async () => {
    resetMock();
    const parts = await production.listParts();
    expect(new Set(parts.map((p) => p.status))).toEqual(new Set(["open", "in-progress", "paused", "done", "pending-setup"]));
    expect((await production.listEvents()).length).toBeGreaterThan(3);
  });
});

describe("part files in Drive (ops-api)", () => {
  it("keeps an uploaded STL in the Production folder and hands it back only for the part it belongs to", async () => {
    const b = realBackend();
    expect((await b.send("mentor", "uploadPartFile", { name: "a.stl", data: "AAAA" })).ok).toBe(false);
    expect((await b.send("member", "uploadPartFile", { name: "notes.exe", data: "AAAA" })).message).toMatch(/STL, STEP/);
    const up = await b.send("member", "uploadPartFile", { name: "gear box.stl", mime: "model/stl", data: "AAAA" });
    expect(up.file).toEqual({ name: "gear box.stl", url: expect.stringMatching(/^drive:pfile-/) });
    const [part] = (await b.send("lead", "requestParts", { parts: [request({ method: "print", files: [up.file] })] })).parts as Part[];
    expect((await b.send("mentor", "getPartFile", { partId: part._id, url: up.file.url })).ok).toBe(true);
    expect((await b.send("member", "getPartFile", { partId: part._id, url: "drive:someone-elses-file" })).ok).toBe(false);
  });
});

describe("listing parts", () => {
  it.each([["ops-api", realBackend], ["demo", demoBackend]])("%s: filters by status, unclaimed and due date, and counts every status", async (_n, make) => {
    const b = make();
    const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);
    const later = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
    const made = (await b.send("lead", "requestParts", { parts: [form({ partName: "Soon", dueDate: soon }), form({ partName: "Later", dueDate: later }), form({ partName: "Print", method: "print", dueDate: soon })] })).parts as Part[];
    await b.send("member", "partStep", { partId: made[1]._id, step: "claim" });
    const all = await b.send("member", "listParts", {});
    expect(all.parts.map((p: Part & { name: string }) => p.name).sort()).toEqual(["Later", "Print", "Soon"]);
    expect(all.counts).toEqual({ open: 2, "in-progress": 1 });
    const week = await b.send("member", "listParts", { unclaimed: true, dueWithinDays: 7 });
    expect(week.parts.map((p: { name: string }) => p.name)).toEqual(["Soon"]); // Later is not due this week, Print goes through the queue
    expect((await b.send("member", "listParts", { status: "in-progress" })).parts[0]).toMatchObject({ name: "Later", workingOnIt: [expect.any(String)] });
  });
  function form(over: Partial<PartRequest>) { return request({ partName: "Gusset", quantity: 2, ...over }); }
});

describe("Apollo and Production (ops-api)", () => {
  it("can request parts and comment, but not claim them", async () => {
    const b = makeOps({});
    const asApollo = (action: string, args: Record<string, unknown>) => b.post({ action, apiKey: "apollo-key-0123456789abcdef0123456789abcdef", ...args });
    const made = await asApollo("requestParts", { parts: [request({ partName: "Gusset from Discord" })] });
    expect(made.ok).toBe(true);
    const id = made.parts[0]._id;
    expect((await asApollo("addPartComment", { partId: id, text: "Asked in #build" })).ok).toBe(true);
    expect((await asApollo("partStep", { partId: id, step: "claim" })).ok).toBe(false);
    expect((await asApollo("listParts", { unclaimed: true })).parts.map((p: { name: string }) => p.name)).toEqual(["Gusset from Discord"]);
  });
});

describe("task files in Drive (ops-api)", () => {
  it("attaches a file to a task in the icarus area and hands it back only for that task", async () => {
    const b = realBackend();
    expect((await b.send("member", "uploadTaskFile", { name: "run.exe", data: "AAAA" })).message).toMatch(/can't be attached/);
    const up = await b.send("member", "uploadTaskFile", { name: "wiring.pdf", mime: "application/pdf", data: "AAAA" });
    expect(up.file).toEqual({ name: "wiring.pdf", url: expect.stringMatching(/^drive:pfile-/) });
    const saved = await b.send("member", "saveRecord", { collection: "icarus_tasks", item: { number: "1", title: "Wire", ownerIds: [], status: "not-started", files: [up.file] } });
    const id = saved.item._id;
    expect((await b.send("mentor", "getTaskFile", { taskId: id, url: up.file.url })).ok).toBe(true);
    expect((await b.send("member", "getTaskFile", { taskId: id, url: "drive:someone-elses-file" })).ok).toBe(false);
  });
});
