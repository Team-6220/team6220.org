// Production: requesting parts and moving them along. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Production. SERVER ONLY.
//
// Members can read production_parts and production_events but not write them, so every change comes through here
// and the badge rules are real:
//   - Design (and Leads) request parts, edit them, and cancel them;
//   - Manufacturing (and Leads) claim, pause and finish parts, set up Shapeoko parts, and move prints along;
//   - anyone on the team can comment, and Design or Manufacturing can reorder the print queue.
// The steps themselves (what may follow what) are the pure functions in production/rules.ts, shared with the demo
// backend (production/mock.ts). Claiming a part also claims its Icarus task, and finishing it marks the task done.
import { getRecord, text, type Ctx } from "./context";
import { apiError, type Doc } from "./env";
import * as notify from "./notify";
import { BADGES } from "../../config";
import { rolesFor } from "../roles";
import * as rules from "../../production/rules";
import type { Part, PartEvent, PartRequest } from "../../production/types";

export const COLLECTION_PARTS = "production_parts";
export const COLLECTION_EVENTS = "production_events";
const COLLECTION_TASKS = "icarus_tasks";
const MAX_PARTS_PER_REQUEST = 50;

const who = (ctx: Ctx): rules.Who => ({ id: ctx.actor.id, name: ctx.actor.name });
/** Apollo has no badges but may request and comment (the actions marked `agent` in handler.ts); it is treated as Design for those. */
const roles = (ctx: Ctx) => ({ ...rolesFor(ctx.actor.badges), ...(ctx.actor.agent ? { design: true } : {}) });

function need(allowed: boolean, message: string): void {
  if (!allowed) throw apiError("forbidden", message);
}

async function addEvent(ctx: Ctx, part: Doc, event: { kind: PartEvent["kind"]; text: string; minutes?: number }): Promise<void> {
  await ctx.data.save(COLLECTION_EVENTS, {
    partId: String(part._id),
    partName: String(part.partName),
    kind: event.kind,
    memberId: ctx.actor.id,
    name: ctx.actor.name,
    at: ctx.env.now().toISOString(),
    text: event.text,
    minutes: event.minutes ?? 0,
  });
  ctx.log({ kind: "part", id: String(part._id) }, event.kind, `${rules.partLabel(part as Part)} ${part.partName}`);
}

/** The members of Manufacturing and the Leads, who hear when a Shapeoko part needs setting up. */
const manufacturing = (ctx: Ctx) => notify.membersWithBadge(ctx, ["Subteam: Manufacturing", BADGES.lead]);

/** A file link sent by the browser ({ name, url }), or nothing. */
function readFile(raw: unknown): { name: string; url: string } | undefined {
  const f = raw as Doc | undefined;
  const url = f && typeof f.url === "string" ? f.url.trim().slice(0, 500) : "";
  return url ? { name: text(f?.name, "file name", 200, true) || "Toolpath", url } : undefined;
}

/** Reads a request from the browser into a PartRequest, refusing anything the form could not have sent. */
function readRequest(raw: Doc): PartRequest {
  const method = raw.method;
  if (method !== "handmade" && method !== "shapeoko" && method !== "print") throw apiError("bad-request", "Pick how the part will be made.");
  const number = (v: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 100000 ? Number(v) : 0);
  const files = Array.isArray(raw.files) ? raw.files.slice(0, 10).map((f: Doc) => ({ name: text(f?.name, "file name", 200, true), url: text(f?.url, "file link", 500, true) })).filter((f) => f.url) : [];
  const print = raw.print && typeof raw.print === "object" ? (raw.print as Doc) : {};
  return {
    partName: text(raw.partName, "part name", 120),
    projectId: text(raw.projectId, "project", 100, true),
    taskId: text(raw.taskId, "task", 100, true),
    subassembly: text(raw.subassembly, "subassembly", 60, true),
    cadLink: text(raw.cadLink, "CAD link", 500, true),
    files,
    material: text(raw.material, "material", 60, true),
    thickness: text(raw.thickness, "thickness", 40, true),
    length: number(raw.length),
    width: number(raw.width),
    quantity: Math.floor(number(raw.quantity)),
    method,
    accuracy: text(raw.accuracy, "accuracy", 40, true),
    priority: ["low", "normal", "high", "urgent"].includes(String(raw.priority)) ? (raw.priority as PartRequest["priority"]) : "normal",
    dueDate: text(raw.dueDate, "due date", 10, true),
    details: text(raw.details, "notes", 2000, true),
    print: method === "print" ? { printer: text(print.printer, "printer", 60, true), filament: text(print.filament, "filament", 60, true), estMinutes: number(print.estMinutes), estGrams: number(print.estGrams) } : undefined,
  };
}

/** { parts: PartRequest[] } -> { parts }. Design and Leads. A part's project, due date and urgency come from its task when it has one. */
export async function requestParts(ctx: Ctx, body: Doc) {
  need(roles(ctx).design, "Only Design and Leads can request parts.");
  const list = Array.isArray(body.parts) ? (body.parts as Doc[]) : [];
  if (!list.length || list.length > MAX_PARTS_PER_REQUEST) throw apiError("bad-request", `Send 1 to ${MAX_PARTS_PER_REQUEST} parts.`);
  const requests = list.map(readRequest);
  const existing = await ctx.data.query(COLLECTION_PARTS, {});
  let number = (await ctx.takeNumber("part", requests.length));
  const saved: Doc[] = [];
  for (const request of requests) {
    if (request.taskId) {
      const task = await getRecord(ctx, COLLECTION_TASKS, request.taskId, "task");
      request.projectId = String(task.projectId ?? "");
      request.dueDate = String(task.dueDate ?? "") || request.dueDate;
    }
    const draft = rules.newPart(request, number++, who(ctx));
    if (draft.print) draft.print = { ...draft.print, order: rules.nextPrintOrder([...(existing as unknown as Part[]), ...(saved as unknown as Part[])]) };
    const part = await ctx.data.save(COLLECTION_PARTS, draft);
    saved.push(part);
    await addEvent(ctx, part, { kind: "requested", text: `x${part.quantity}` });
  }
  const setup = saved.filter((p) => p.status === "pending-setup");
  if (setup.length) {
    await notify.sendAll(ctx, [
      { kind: "part.setup", to: await manufacturing(ctx), title: setup.length === 1 ? `${setup[0].partName} needs Shapeoko setup` : `${setup.length} parts need Shapeoko setup`, text: setup.map((p) => p.partName).join(", ").slice(0, 140), url: "/apps/production" },
    ]);
  }
  return { parts: saved };
}

type Step = "claim" | "pause" | "finish" | "release" | "requestCancel" | "verifyCancel" | "printStage";

/** { partId, step, location?, notes?, stage?, reason? } -> { part }. The one door for a part's life; see the table in the file header. */
export async function partStep(ctx: Ctx, body: Doc) {
  const step = String(body.step) as Step;
  const r = roles(ctx);
  need(step === "requestCancel" ? r.design : r.manufacturing, step === "requestCancel" ? "Only Design and Leads can cancel a part." : "Only Manufacturing and Leads can do that.");
  const part = (await getRecord(ctx, COLLECTION_PARTS, body.partId, "part")) as unknown as Part;
  const me = who(ctx);
  const location = text(body.location, "location", 120, true);
  let change: rules.Change;
  try {
    if (step === "claim") change = rules.claim(part, me);
    else if (step === "pause") change = rules.pause(part, me, location);
    else if (step === "finish") change = rules.finish(part, me, location);
    else if (step === "release") change = rules.release(part, me, text(body.notes, "setup notes", 1000, true), readFile(body.file));
    else if (step === "requestCancel") change = rules.requestCancel(part, me);
    else if (step === "verifyCancel") change = rules.verifyCancel(part, me);
    else if (step === "printStage") change = rules.setPrintStage(part, String(body.stage) as never, me, text(body.reason, "reason", 300, true));
    else throw apiError("bad-request", "Unknown step.");
  } catch (err) {
    // The rules explain themselves in plain words; pass those on as a normal refusal.
    if (err instanceof Error && err.name !== "ApiError") throw apiError("bad-request", err.message);
    throw err;
  }
  const saved = await ctx.data.save(COLLECTION_PARTS, change.part as unknown as Doc);
  await addEvent(ctx, saved, change.event);
  await syncTask(ctx, part, saved);
  await notify.partSaved(ctx, part as unknown as Doc, saved);
  return { part: saved };
}

/** Claiming a part claims its Icarus task; finishing the part marks the task done (the task's other parts permitting). */
async function syncTask(ctx: Ctx, before: Part, after: Doc): Promise<void> {
  if (!after.taskId) return;
  const task = (await ctx.data.queryIds(COLLECTION_TASKS, [String(after.taskId)]))[0];
  if (!task) return;
  const owners = Array.isArray(task.ownerIds) ? (task.ownerIds as string[]) : [];
  if (after.status === "in-progress" && before.status !== "in-progress" && !owners.includes(ctx.actor.id)) {
    await ctx.data.save(COLLECTION_TASKS, { ...task, ownerIds: [...owners, ctx.actor.id], status: task.status === "not-started" ? "in-progress" : task.status });
  } else if (after.status === "done" && before.status !== "done") {
    const siblings = (await ctx.data.query(COLLECTION_PARTS, { taskId: String(after.taskId) })).filter((p) => p._id !== after._id && p.status !== "cancelled");
    if (siblings.every((p) => p.status === "done")) await ctx.data.save(COLLECTION_TASKS, { ...task, status: "done" });
  }
}

/** Fields Design may change on a request. Status, claims and stock reservations only change through steps. */
const EDITABLE = ["partName", "subassembly", "cadLink", "material", "thickness", "length", "width", "quantity", "accuracy", "priority", "dueDate", "details", "taskId"] as const;

/** { partId, changes } -> { part }. Design: your own requests, or anyone's if you are a Lead. */
export async function savePart(ctx: Ctx, body: Doc) {
  const r = roles(ctx);
  need(r.design, "Only Design and Leads can edit a request.");
  const part = await getRecord(ctx, COLLECTION_PARTS, body.partId, "part");
  need(r.lead || part.designerId === ctx.actor.id, "You can edit your own requests. Leads can edit anyone's.");
  const changes = (body.changes ?? {}) as Doc;
  const next: Doc = { ...part };
  const edited: string[] = [];
  for (const field of EDITABLE) {
    if (!(field in changes) || changes[field] === part[field]) continue;
    const value = changes[field];
    if (field === "quantity") {
      if (!Number.isInteger(value) || (value as number) < 1) throw apiError("bad-request", "Quantity must be 1 or more.");
    } else if (["length", "width"].includes(field)) {
      if (!Number.isFinite(Number(value)) || Number(value) < 0) throw apiError("bad-request", `${field} must be a number.`);
    } else if (field === "priority") {
      if (!["low", "normal", "high", "urgent"].includes(String(value))) throw apiError("bad-request", "Unknown priority.");
    } else {
      text(value, field, 2000, field !== "partName");
    }
    next[field] = value;
    edited.push(field);
  }
  if (!edited.length) return { part };
  if (next.taskId && next.taskId !== part.taskId) {
    const task = await getRecord(ctx, COLLECTION_TASKS, next.taskId, "task");
    next.projectId = String(task.projectId ?? "");
  }
  const saved = await ctx.data.save(COLLECTION_PARTS, next);
  await addEvent(ctx, saved, { kind: "edited", text: edited.join(", ") });
  return { part: saved };
}

/** { partId, print: { printer?, filament?, estMinutes?, estGrams? } } -> { part }. A print's details: Design, Manufacturing or Leads. */
export async function savePrint(ctx: Ctx, body: Doc) {
  const r = roles(ctx);
  need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can change a print.");
  const part = await getRecord(ctx, COLLECTION_PARTS, body.partId, "part");
  if (part.method !== "print" || !part.print) throw apiError("bad-request", "That part isn't a 3D print.");
  const input = (body.print ?? {}) as Doc;
  const number = (v: unknown, fallback: unknown) => (Number.isFinite(Number(v)) && Number(v) >= 0 && Number(v) < 100000 ? Number(v) : Number(fallback));
  const print = {
    ...(part.print as Doc),
    printer: "printer" in input ? text(input.printer, "printer", 60, true) : (part.print as Doc).printer,
    filament: "filament" in input ? text(input.filament, "filament", 60, true) : (part.print as Doc).filament,
    estMinutes: number(input.estMinutes, (part.print as Doc).estMinutes),
    estGrams: number(input.estGrams, (part.print as Doc).estGrams),
  };
  const saved = await ctx.data.save(COLLECTION_PARTS, { ...part, print });
  await addEvent(ctx, saved, { kind: "edited", text: "print details" });
  return { part: saved };
}

/**
 * { status?, method?, unclaimed?, dueWithinDays? } -> { parts, counts }. For Apollo (and anyone on the team): a short list of parts, so it can
 * answer "what is unclaimed and due this week?". `unclaimed`: open or paused with nobody working on it (prints go through the Print queue and are
 * left out). `dueWithinDays`: due that many days from today or sooner, overdue included; finished and cancelled parts are skipped.
 */
export async function listParts(ctx: Ctx, body: Doc) {
  const all = (await ctx.data.query(COLLECTION_PARTS, {}, 5000)) as unknown as (Part & Doc)[];
  const statuses = Array.isArray(body.status) ? (body.status as unknown[]).map(String) : typeof body.status === "string" && body.status ? [body.status] : [];
  const days = Number(body.dueWithinDays);
  const limit = Number.isFinite(days) && days >= 0 ? new Date(ctx.env.now().getTime() + days * 864e5).toISOString().slice(0, 10) : "";
  const shown = all
    .filter((p) => !statuses.length || statuses.includes(p.status))
    .filter((p) => !body.method || p.method === body.method)
    .filter((p) => !body.unclaimed || ((p.status === "open" || p.status === "paused") && p.method !== "print" && !rules.currentWorkers(p).length))
    .filter((p) => !limit || (p.dueDate && p.dueDate <= limit && p.status !== "done" && p.status !== "cancelled"))
    .sort(rules.byUrgency)
    .slice(0, 100);
  const counts: Record<string, number> = {};
  for (const p of all) counts[p.status] = (counts[p.status] ?? 0) + 1;
  return {
    parts: shown.map((p) => ({
      id: p._id, number: rules.partLabel(p), name: p.partName, quantity: p.quantity, method: p.method, material: p.material, status: p.status, subassembly: p.subassembly,
      priority: p.priority, dueDate: p.dueDate, requestedBy: p.designerName, workingOnIt: rules.currentWorkers(p).map((w) => w.name), location: p.location,
    })),
    counts,
  };
}

/** { partId, text } -> { event }. Anyone on the team. */
export async function addPartComment(ctx: Ctx, body: Doc) {
  const part = await getRecord(ctx, COLLECTION_PARTS, body.partId, "part");
  await addEvent(ctx, part, { kind: "comment", text: text(body.text, "comment", 2000) });
  return {};
}

/** { ids: string[] } -> { changed }. The print queue in its new order. Design, Manufacturing or Leads. */
export async function reorderPrints(ctx: Ctx, body: Doc) {
  const r = roles(ctx);
  need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can change the print queue.");
  const ids = Array.isArray(body.ids) ? (body.ids as unknown[]).map(String).slice(0, 500) : [];
  const prints = (await ctx.data.query(COLLECTION_PARTS, { method: "print" })) as unknown as (Part & Doc)[];
  const changed = rules.reorderPrints(prints, ids);
  for (const part of changed) await ctx.data.save(COLLECTION_PARTS, part as unknown as Doc);
  return { changed: changed.length };
}

/** { spots: [{ partId, jobIds, stock }] } -> {}. The Cut planner reserved spots on Inventory stock. Manufacturing. */
export async function rememberCutPlan(ctx: Ctx, body: Doc) {
  need(roles(ctx).manufacturing, "Only Manufacturing and Leads can plan cuts.");
  const spots = Array.isArray(body.spots) ? (body.spots as Doc[]).slice(0, 200) : [];
  for (const spot of spots) {
    const part = await getRecord(ctx, COLLECTION_PARTS, spot.partId, "part");
    const jobIds = Array.isArray(spot.jobIds) ? (spot.jobIds as unknown[]).map(String) : [];
    const saved = await ctx.data.save(COLLECTION_PARTS, { ...part, cutJobIds: jobIds, cutStock: text(spot.stock, "stock", 120, true) });
    await addEvent(ctx, saved, { kind: "planned", text: String(saved.cutStock) });
  }
  return {};
}

/** { partId, release? } -> {}. Cut jobs given back when a part is cancelled are released by the app; this clears the part's record of them. */
export async function clearCutPlan(ctx: Ctx, body: Doc) {
  need(roles(ctx).manufacturing || roles(ctx).design, "Only Design, Manufacturing and Leads can do that.");
  const part = await getRecord(ctx, COLLECTION_PARTS, body.partId, "part");
  await ctx.data.save(COLLECTION_PARTS, { ...part, cutJobIds: [], cutStock: "" });
  return {};
}

/** The team's Files helper (an Apps Script on the programming account; Production's files are its `production` area): its address and secret are Wix secrets TEAM_FILES_URL and TEAM_FILES_SECRET. */
async function drive(ctx: Ctx, call: Record<string, unknown>): Promise<Record<string, any>> {
  const [url, secret] = await Promise.all([ctx.env.secret("TEAM_FILES_URL"), ctx.env.secret("TEAM_FILES_SECRET")]);
  if (!url || !secret) throw apiError("bad-request", "File uploads aren't set up yet: ask a web admin to finish the Files helper (TEAM_FILES_URL and TEAM_FILES_SECRET). Pasting a link works meanwhile.");
  const response = await ctx.env.fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ secret, ...call }) });
  const answer = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || !answer || answer.ok === false) {
    const said = typeof answer?.error === "string" ? answer.error : !response.ok ? `it answered ${response.status}` : "it sent back something unexpected";
    throw apiError("bad-request", `The file didn't go through (${said}). Try again in a minute, or ask a web admin to check the Files helper.`);
  }
  return answer;
}

// ----- files (STL for prints, STEP for the Shapeoko, toolpaths, drawings) -----
// They live in the team's Google Drive, in their own Production folder, kept by the team Files helper (backend/apps-script/files), area "production". The
// website never keeps them: the browser sends one here, the Drive helper stores it, and the part keeps its ID
// ("drive:<id>"). Opening one comes back through getPartFile, so nothing in Drive needs to be public.

const FILE_TYPES = /\.(stl|step|stp|dxf|pdf|c2d|nc|gcode|3mf|svg|png|jpg)$/i;
const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** { name, mime, data (base64) } -> { file: { name, url } }. Design and Manufacturing. */
export async function uploadPartFile(ctx: Ctx, body: Doc) {
  const r = roles(ctx);
  need(r.design || r.manufacturing, "Only Design, Manufacturing and Leads can upload part files.");
  const data = typeof body.data === "string" ? body.data : "";
  const size = Math.floor((data.length * 3) / 4);
  if (!data || size > MAX_FILE_BYTES) throw apiError("bad-request", "Pick a file up to 25 MB.");
  const name = String(body.name ?? "file").replace(/[^\w .()-]/g, "_").slice(0, 100);
  if (!FILE_TYPES.test(name)) throw apiError("bad-request", "Pick an STL, STEP, DXF, PDF, toolpath or picture file.");
  const stored = await drive(ctx, { action: "put", area: "production", student: ctx.actor.name, name, mime: String(body.mime ?? "application/octet-stream"), data });
  return { file: { name, url: `drive:${String(stored.id)}` } };
}

/** { partId, url } -> { name, mime, data }. Anyone on the team, for a file that really belongs to that part. */
export async function getPartFile(ctx: Ctx, body: Doc) {
  const part = await getRecord(ctx, COLLECTION_PARTS, body.partId, "part");
  const file = ((part.files as { name: string; url: string }[]) ?? []).find((f) => f.url === body.url && f.url.startsWith("drive:"));
  if (!file) throw apiError("bad-request", "That file isn't on this part.");
  const got = await drive(ctx, { action: "get", area: "production", id: file.url.slice("drive:".length) });
  return { name: file.name, mime: String(got.mime ?? "application/octet-stream"), data: String(got.data ?? "") };
}
