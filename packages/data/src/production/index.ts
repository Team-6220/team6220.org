// production: the functions /apps/production uses. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Production.
//
//   import { production } from "@team6220/data";
//   const parts = await production.listParts();
//   await production.requestParts([request]);                    // Design and Leads
//   await production.step(part, "claim");                        // Manufacturing and Leads
//
// Reading goes straight to Wix. Every change goes through the ops API (ops/server/production.ts), which checks the
// Design and Manufacturing badges, writes the Log, and keeps the part's Icarus task in step.
import "./mock"; // registers the demo data and demo rules (only used in demo mode)
import { callOps, store } from "../ops";
import * as cutting from "../inventory/cutting";
import { byUrgency, isOpen, partLabel } from "./rules";
import type { FileLink, Part, PartEvent, PartRequest, PrintDetails, PrintStage } from "./types";

/** Every part, most urgent first. */
export async function listParts(): Promise<Part[]> {
  return (await store().list<Part>("production_parts")).sort(byUrgency);
}

/** The Log: everything that happened to parts, newest first. */
export async function listEvents(): Promise<PartEvent[]> {
  return (await store().list<PartEvent>("production_events")).sort((a, b) => b.at.localeCompare(a.at));
}

/** Design and Leads submit one or more parts. A part's project and due date come from its task when it has one. */
export async function requestParts(requests: PartRequest[]): Promise<Part[]> {
  if (!requests.length) return [];
  return (await callOps<{ parts: Part[] }>("requestParts", { parts: requests })).parts;
}

export type Step =
  | { step: "claim" }
  | { step: "pause"; location: string }
  | { step: "finish"; location: string }
  | { step: "release"; notes: string; file?: FileLink }
  | { step: "requestCancel" }
  | { step: "verifyCancel" }
  | { step: "printStage"; stage: PrintStage; reason?: string };

/** One step in a part's life. The server checks the badge and the rule, so a refused step throws a sentence a person can read. */
export async function step(part: Pick<Part, "_id">, change: Step): Promise<Part> {
  return (await callOps<{ part: Part }>("partStep", { partId: part._id, ...change })).part;
}

/**
 * Finishing a part that was planned on Inventory stock first turns the stock piece into what is left of it (Inventory's
 * "Mark as cut" rule, the Confirm cut step), then marks the part done. Returns a sentence saying what happened.
 */
export async function finishPart(part: Part, location: string): Promise<string> {
  let stockNote = "";
  if (isPlanned(part)) {
    let left = 0;
    for (const jobId of part.cutJobIds) left = (await cutting.confirmCut(jobId)).leftovers;
    stockNote = left ? " Inventory updated to what is left; leftovers are flagged to measure at the next audit." : " Inventory updated: the stock piece was used up.";
  }
  const saved = await step(part, { step: "finish", location });
  return `${partLabel(saved)} is done.${stockNote}`;
}

/** Design asks to cancel a part, giving its reserved spot on the stock back first. */
export async function cancelPart(part: Part): Promise<void> {
  for (const jobId of part.cutJobIds ?? []) await cutting.release(jobId).catch(() => undefined); // already gone is fine
  if ((part.cutJobIds ?? []).length) await callOps("clearCutPlan", { partId: part._id });
  await step(part, { step: "requestCancel" });
}

/** Design edits a request (a cell in the Requests table). Your own requests, or anyone's if you are a Lead. */
export async function saveChanges(part: Pick<Part, "_id">, changes: Partial<Pick<Part, "partName" | "subassembly" | "cadLink" | "material" | "thickness" | "length" | "width" | "quantity" | "accuracy" | "priority" | "dueDate" | "details" | "taskId">>): Promise<Part> {
  return (await callOps<{ part: Part }>("savePart", { partId: part._id, changes })).part;
}

/** Reads a file as base64 (without the "data:...;base64," start). */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("We couldn't read that file."));
    reader.readAsDataURL(file);
  });

/** Puts a file in the team's Drive (up to 25 MB) and returns the link the part keeps. */
export async function uploadFile(file: File): Promise<FileLink> {
  if (file.size > 25 * 1024 * 1024) throw new Error("Pick a file up to 25 MB.");
  return (await callOps<{ file: FileLink }>("uploadPartFile", { name: file.name, mime: file.type, data: await toBase64(file) })).file;
}

/** Where a part's file link goes: a web address as it is, or a file kept in Drive (opened through the site). */
export const isDriveFile = (link: FileLink) => link.url.startsWith("drive:");

/** Downloads a file kept in Drive. */
export async function openFile(part: Pick<Part, "_id">, link: FileLink): Promise<void> {
  const file = await callOps<{ name: string; mime: string; data: string }>("getPartFile", { partId: part._id, url: link.url });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** A print's printer, filament and estimates (cells of the Print queue). */
export async function savePrint(part: Pick<Part, "_id">, print: Partial<Pick<PrintDetails, "printer" | "filament" | "estMinutes" | "estGrams">>): Promise<Part> {
  return (await callOps<{ part: Part }>("savePrint", { partId: part._id, print })).part;
}

export async function addComment(part: Pick<Part, "_id">, text: string): Promise<void> {
  await callOps("addPartComment", { partId: part._id, text });
}

/** The print queue in its new order (first prints first). */
export async function saveQueueOrder(ids: string[]): Promise<void> {
  await callOps("reorderPrints", { ids });
}

/** After the Cut planner reserved spots: remembers on each part which Inventory cut jobs hold its spots. */
export async function rememberCutJobs(spots: { partId: string; jobIds: string[]; stock: string }[]): Promise<void> {
  await callOps("rememberCutPlan", { spots });
}

/** True when a part's stock has been planned on Inventory pieces. */
export function isPlanned(part: Pick<Part, "cutJobIds">): boolean {
  return (part.cutJobIds ?? []).length > 0;
}

/** For the "Needs you" list on the dashboard: parts this person is making, and Shapeoko parts waiting for setup. */
export async function needsMe(me: { id: string }): Promise<{ claimed: number; pendingSetup: number; unclaimed: Part[] }> {
  const parts = await store().list<Part>("production_parts");
  return {
    claimed: parts.filter((p) => p.status === "in-progress" && p.work.some((w) => !w.endedAt && w.memberId === me.id)).length,
    pendingSetup: parts.filter((p) => p.status === "pending-setup").length,
    // Parts nobody is making yet (for Home's "Parts to make" card).
    unclaimed: parts.filter((p) => (p.status === "open" || p.status === "paused") && p.method !== "print" && isOpen(p)),
  };
}

export * from "./rules";
export { stlSize, type StlSize } from "./stl";
export type * from "./types";
