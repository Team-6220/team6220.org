// The life of a part: which step can follow which, and what each step records.
// Every step takes a part and returns the changed part plus the line for the Log (or throws when the step isn't
// allowed), so the rules can be tested without a screen or a database. The server (ops/server/production.ts) and the
// demo backend (mock.ts) both run these; who may do a step is checked there, from badges.
import type { Draft } from "../ops/types";
import type { EventKind, Method, Part, PartRequest, PartStatus, Priority, PrintDetails, PrintStage, WorkEntry } from "./types";

export const METHOD_LABELS: Record<Method, string> = { handmade: "Handmade", shapeoko: "Shapeoko (CNC)", print: "3D print" };
export const PRIORITY_LABELS: Record<Priority, string> = { low: "Low", normal: "Normal", high: "High", urgent: "Urgent" };
const PRIORITY_ORDER: Priority[] = ["urgent", "high", "normal", "low"];
export const STATUS_LABELS: Record<PartStatus, string> = {
  "pending-setup": "Pending setup",
  open: "Open",
  "in-progress": "In progress",
  paused: "Paused",
  printing: "Printing",
  done: "Done",
  "cancel-requested": "Cancel requested",
  cancelled: "Cancelled",
};
export const PRINT_STAGE_LABELS: Record<PrintStage, string> = { queued: "Queued", next: "Next", printing: "Printing", done: "Done", failed: "Failed" };

/** What the request form offers for each method. Free text is not allowed: Inventory's lists and the cut planner need these exact words. */
export const MATERIALS: Record<Method, string[]> = {
  handmade: ["Aluminum sheet", "Polycarbonate sheet", "Aluminum tube", "Aluminum bracket or angle", "Hex shaft", "Other (say in Notes)"],
  shapeoko: ["Aluminum sheet", "Polycarbonate sheet"],
  print: ["PETG", "PLA", "TPU (flexible)", "ABS"],
};
export const THICKNESSES = ["1/16 in", "1/8 in", "3/16 in", "1/4 in"];
export const HEX_SIZES = ["1/2 in hex", "3/8 in hex"];
export const ACCURACIES = ["±1/2 in", "±1/4 in", "±1/8 in", "±1/16 in", "±1/32 in"];

/** "PR-0123" */
export function partLabel(part: Pick<Part, "number">): string {
  return `PR-${String(part.number).padStart(4, "0")}`;
}

export interface Who {
  id: string;
  name: string;
}

/** A step's result: the changed part and what to write in the Log. */
export interface Change {
  part: Part;
  event: { kind: EventKind; text: string; minutes?: number };
}

const now = () => new Date().toISOString();
const EMPTY_PRINT: PrintDetails = { printer: "", filament: "", estMinutes: 0, estGrams: 0, stage: "queued", order: 0, failReason: "" };

function fail(message: string): never {
  throw new Error(message);
}

/** A new part from the request form. Shapeoko parts start in "pending setup"; everything else is open. */
export function newPart(request: PartRequest, number: number, designer: Who): Draft<Part> {
  if (!request.partName.trim()) fail("A part needs a name.");
  if (!(Number.isInteger(request.quantity) && request.quantity >= 1)) fail("Quantity must be 1 or more.");
  if (!MATERIALS[request.method]) fail("Pick how the part will be made.");
  return {
    ...request,
    partName: request.partName.trim(),
    subassembly: (request.subassembly ?? "").trim(),
    files: request.files ?? [],
    number,
    designerId: designer.id,
    designerName: designer.name,
    status: request.method === "shapeoko" ? "pending-setup" : "open",
    work: [],
    location: "",
    setupNotes: "",
    setupBy: "",
    cancelRequestedBy: "",
    print: request.method === "print" ? { ...EMPTY_PRINT, ...request.print, stage: "queued" } : null,
    cutJobIds: [],
    cutStock: "",
    createdAt: now(),
  };
}

/** Everyone who has the part right now. */
export function currentWorkers(part: Pick<Part, "work">): WorkEntry[] {
  return part.work.filter((w) => !w.endedAt);
}

const claimOf = (part: Pick<Part, "work">, who: Who) => part.work.find((w) => !w.endedAt && w.memberId === who.id);

/** Ends one person's open work entry. */
function endWork(part: Part, who: Who, result: "finished" | "paused", location: string): WorkEntry[] {
  return part.work.map((w) => (w.endedAt || w.memberId !== who.id ? w : { ...w, endedAt: now(), result, location }));
}

/** A Shapeoko part gets its real stock size and toolpath, and becomes open. */
export function release(part: Part, who: Who, setupNotes: string, toolpath?: { name: string; url: string }): Change {
  if (part.status !== "pending-setup") fail("This part isn't waiting for setup.");
  if (!setupNotes.trim()) fail("Write the stock size and where the toolpath file is.");
  return { part: { ...part, status: "open", setupNotes: setupNotes.trim(), setupBy: who.name, files: toolpath?.url ? [...part.files, toolpath] : part.files }, event: { kind: "released", text: setupNotes.trim() } };
}

/** Someone starts making the part. Several people can; their names stay on it even if they don't finish. */
export function claim(part: Part, who: Who): Change {
  if (part.method === "print") fail("A print is started from the Print queue.");
  if (part.status !== "open" && part.status !== "paused" && part.status !== "in-progress") fail("This part can't be claimed right now.");
  if (claimOf(part, who)) fail("You already have this part.");
  const entry: WorkEntry = { memberId: who.id, name: who.name, startedAt: now(), endedAt: "", result: "", location: "" };
  return { part: { ...part, status: "in-progress", work: [...part.work, entry] }, event: { kind: "claimed", text: "" } };
}

/** Someone stops before finishing and says where they left the piece. */
export function pause(part: Part, who: Who, location: string): Change {
  if (!claimOf(part, who)) fail("Only someone working on the part can pause it.");
  if (!location.trim()) fail("Say where you left it.");
  const work = endWork(part, who, "paused", location.trim());
  const others = currentWorkers({ work }).length > 0;
  return { part: { ...part, work, status: others ? "in-progress" : "paused", location: location.trim() }, event: { kind: "paused", text: location.trim() } };
}

/** Done, and where it was put. Anyone who has claimed it can say so; it finishes for everyone. */
export function finish(part: Part, who: Who, location: string): Change {
  const mine = claimOf(part, who);
  if (!mine) fail("Claim the part before you finish it.");
  if (!location.trim()) fail("Say where you put it.");
  const minutes = Math.max(0, Math.round((Date.parse(now()) - Date.parse(mine.startedAt)) / 60000));
  const work = part.work.map((w) => (w.endedAt ? w : { ...w, endedAt: now(), result: "finished" as const, location: w.memberId === who.id ? location.trim() : w.location }));
  return { part: { ...part, work, status: "done", location: location.trim() }, event: { kind: "finished", text: location.trim(), minutes } };
}

/**
 * Design asks to cancel. A part nobody has claimed is cancelled at once; one someone has claimed waits for them to
 * verify, so nobody is left holding a cut piece without knowing.
 */
export function requestCancel(part: Part, who: Who): Change {
  if (part.status === "done" || part.status === "cancelled" || part.status === "cancel-requested") fail("This part is already closed.");
  if (!currentWorkers(part).length && !part.work.some((w) => w.result === "paused")) {
    return { part: { ...part, status: "cancelled", cancelRequestedBy: who.name }, event: { kind: "cancelled", text: "" } };
  }
  return { part: { ...part, status: "cancel-requested", cancelRequestedBy: who.name }, event: { kind: "cancel-requested", text: "" } };
}

/** Someone who had the part says the cancel is fine. */
export function verifyCancel(part: Part, who: Who): Change {
  if (part.status !== "cancel-requested") fail("Nobody has asked to cancel this part.");
  if (!part.work.some((w) => w.memberId === who.id)) fail("Only someone who claimed the part can verify the cancel.");
  const work = part.work.map((w) => (w.endedAt ? w : { ...w, endedAt: now(), result: "paused" as const }));
  return { part: { ...part, work, status: "cancelled" }, event: { kind: "cancelled", text: "Verified" } };
}

// ----- 3D prints (the Print queue) -----

/** A print moves along the queue. A failed print goes back to Queued with the reason, at the end of the line. */
export function setPrintStage(part: Part, stage: PrintStage, who: Who, reason = ""): Change {
  if (part.method !== "print" || !part.print) fail("Only a 3D print has a print stage.");
  if (stage === "failed" && !reason.trim()) fail("Say what went wrong, so the next try can avoid it.");
  const print = { ...part.print, stage: stage === "failed" ? "queued" : stage, failReason: stage === "failed" ? reason.trim() : "" } as PrintDetails;
  const status: PartStatus = stage === "printing" ? "printing" : stage === "done" ? "done" : "open";
  const work = stage === "printing" ? [...part.work, { memberId: who.id, name: who.name, startedAt: now(), endedAt: "", result: "" as const, location: "" }] : endWork(part, who, "finished", "");
  const kind: EventKind = stage === "printing" ? "claimed" : stage === "done" ? "finished" : "edited";
  return { part: { ...part, print, status, work: stage === "printing" || stage === "done" ? work : part.work }, event: { kind, text: stage === "failed" ? `Print failed: ${reason.trim()}` : `Print ${stage}` } };
}

/** Puts the prints in the order given (first prints first). Returns the prints whose number changed. */
export function reorderPrints<T extends { _id: string; print: PrintDetails | null }>(prints: T[], orderedIds: string[]): T[] {
  const byId = new Map(prints.map((p) => [p._id, p]));
  const sequence = [...orderedIds.filter((id) => byId.has(id)), ...prints.map((p) => p._id).filter((id) => !orderedIds.includes(id))];
  return sequence.flatMap((id, index) => {
    const part = byId.get(id)!;
    return part.print && part.print.order !== index + 1 ? [{ ...part, print: { ...part.print, order: index + 1 } }] : [];
  });
}

/** The number a new print gets: the end of the queue. */
export function nextPrintOrder(parts: Pick<Part, "print">[]): number {
  return Math.max(0, ...parts.map((p) => p.print?.order ?? 0)) + 1;
}

// ----- lists -----

export const isOpen = (part: Pick<Part, "status">) => part.status !== "done" && part.status !== "cancelled";

/** The order the tracker lists parts in: most urgent first, then the soonest due date, then the oldest. */
export function byUrgency(a: Part, b: Part): number {
  return (
    PRIORITY_ORDER.indexOf(a.priority) - PRIORITY_ORDER.indexOf(b.priority) ||
    (a.dueDate || "9999").localeCompare(b.dueDate || "9999") ||
    a.number - b.number
  );
}

/** Parts grouped by subassembly with how many are made ("1 of 4 made"). Cancelled parts don't count. Parts with no subassembly come last. */
export function bySubassembly(parts: Part[]): { name: string; parts: Part[]; made: number; total: number }[] {
  const groups = new Map<string, Part[]>();
  for (const part of parts) groups.set(part.subassembly, [...(groups.get(part.subassembly) ?? []), part]);
  return [...groups]
    .map(([name, list]) => {
      const counted = list.filter((p) => p.status !== "cancelled");
      return { name, parts: list, made: counted.filter((p) => p.status === "done").length, total: counted.length };
    })
    .sort((a, b) => (a.name === "" ? 1 : b.name === "" ? -1 : a.name.localeCompare(b.name)));
}

/** The subassembly names used so far, for the request form's picker. */
export function subassemblyNames(parts: Pick<Part, "subassembly">[]): string[] {
  return [...new Set(parts.map((p) => p.subassembly).filter(Boolean))].sort();
}

/** "6 × PETG" / "2 × aluminum tube, 1/16 in wall" for the part page. */
export function describe(part: Pick<Part, "quantity" | "material" | "thickness">): string {
  return `${part.quantity} × ${part.material.toLowerCase()}${part.thickness ? ` ${part.thickness}` : ""}`;
}
