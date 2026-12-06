// Shapes of the Production app's records. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Production.
// Parts live in production_parts and the log (events and comments) in production_events. Members read both straight
// from Wix; every change goes through the ops API (server/production.ts), which checks the Design and
// Manufacturing badges. The same rules run in demo mode (mock.ts).
import type { Item } from "../ops/types";

export type Method = "handmade" | "shapeoko" | "print";
export type Priority = "low" | "normal" | "high" | "urgent";

/**
 * Where a part is:
 *   pending-setup     a Shapeoko part waiting for someone to set the stock size and toolpath
 *   open              can be picked up (nobody has it)
 *   in-progress       someone has claimed it (several people can)
 *   paused            everyone who started it stopped; it says where the piece is
 *   printing          a 3D print that is running
 *   done              finished, with where it was put
 *   cancel-requested  Design asked to cancel; whoever claimed it must verify
 *   cancelled         closed
 */
export type PartStatus = "pending-setup" | "open" | "in-progress" | "paused" | "printing" | "done" | "cancel-requested" | "cancelled";

/** One stretch of work on a part by one person. Kept even when they don't finish. */
export interface WorkEntry {
  memberId: string;
  name: string;
  startedAt: string;
  /** "" while they are still working on it. */
  endedAt: string;
  result: "" | "finished" | "paused";
  /** Where the piece was put (finished) or left (paused). */
  location: string;
}

/** Where a 3D print is in the queue. */
export type PrintStage = "queued" | "next" | "printing" | "done" | "failed";

/** Extra details for a 3D printed part (the print queue). */
export interface PrintDetails {
  printer: string;
  /** "PETG black" */
  filament: string;
  estMinutes: number;
  estGrams: number;
  stage: PrintStage;
  /** 1 prints first. */
  order: number;
  /** Why the last print failed, or "". */
  failReason: string;
}

/** A file kept in the team's Google Drive folder (uploaded on the site, or pasted as a link). */
export interface FileLink {
  name: string;
  url: string;
}

export interface Part extends Item {
  /** Shown as PR-0123. */
  number: number;
  /** "Same as CAD". */
  partName: string;
  designerId: string;
  designerName: string;
  /** From the task when there is one. */
  projectId: string;
  /** The _id of the Icarus task this part is for, or "". */
  taskId: string;
  /** Free text, remembered from earlier parts ("Elevator", "Intake"). "" = none. */
  subassembly: string;
  cadLink: string;
  /** The STL (prints) or STEP (Shapeoko) file, and any other drawings. */
  files: FileLink[];
  material: string;
  thickness: string;
  /** Inches. 0 when not given. */
  length: number;
  width: number;
  quantity: number;
  method: Method;
  /** Tolerance, as the designer wrote it ("±1/32 in"). */
  accuracy: string;
  priority: Priority;
  dueDate: string;
  /** Notes, and how strong the part needs to be. */
  details: string;
  status: PartStatus;
  work: WorkEntry[];
  /** Where the finished (or paused) piece is now. */
  location: string;
  /** For Shapeoko parts: the stock size and toolpath notes from whoever set it up, and who that was. */
  setupNotes: string;
  setupBy: string;
  /** Who asked to cancel it (status cancel-requested). */
  cancelRequestedBy: string;
  print: PrintDetails | null;
  /**
   * The Inventory cut jobs that reserve this part's spots on stock pieces (one per copy of the part), set by the Cut
   * planner. Empty when it has not been planned on Inventory stock. Confirm cut uses them to update the stock.
   */
  cutJobIds: string[];
  /** Which stock, for showing on the card: "6061 Aluminum, 1/8\"". */
  cutStock: string;
  createdAt: string;
}

/** What the request form collects. */
export type PartRequest = Pick<
  Part,
  | "partName" | "projectId" | "taskId" | "subassembly" | "cadLink" | "files" | "material" | "thickness" | "length" | "width"
  | "quantity" | "method" | "accuracy" | "priority" | "dueDate" | "details"
> & { print?: Partial<PrintDetails> };

/** What shows in the Log. */
export type EventKind = "requested" | "released" | "claimed" | "paused" | "finished" | "cancel-requested" | "cancelled" | "edited" | "comment" | "planned";

export interface PartEvent extends Item {
  partId: string;
  partName: string;
  kind: EventKind;
  memberId: string;
  name: string;
  at: string;
  /** The comment, what changed ("quantity"), or where it was put. */
  text: string;
  /** For "finished": minutes from the claim to the finish. 0 otherwise. */
  minutes: number;
}
