// Shapes shared by the operations apps (Icarus, Production, BOM). Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Architecture.
import type { SupervisorInfo } from "../calendar/types";

/** One stored record. Every collection item has an _id; the other fields depend on the collection. */
export type Item = { _id: string } & Record<string, unknown>;
/** A record that may not be saved yet. */
export type Draft<T extends Item = Item> = { [K in keyof T as K extends "_id" ? never : K]: T[K] } & { _id?: string };

/** The kinds of record the apps can point at. */
export type RecordKind =
  | "task"
  | "project"
  | "part"
  | "bomLine"
  | "order"
  | "inventoryItem"
  | "rawMaterial"
  | "githubIssue"
  | "person"
  | "bom"
  | "bomSection"
  | "season"
  | "milestone"
  | "event"
  | "template";

/** A pointer from one record to another, in any app. Shown with <RecordLink> from @team6220/ui. */
export interface RecordLink {
  kind: RecordKind;
  id: string;
}

/** What a person's badges allow. See roles.ts. */
export interface Roles {
  /** May open the apps. Supervisors and guests can view and nothing else. */
  viewer: boolean;
  /** Only a guest: has the Guest badge and nothing that gives more. May open just the guest apps (Icarus, Inventory). */
  guest: boolean;
  /** May do everyday work: tasks, parts, BOM lines. */
  team: boolean;
  /** May plan: projects, milestones, templates, BOMs. */
  lead: boolean;
  /** May sign BOM lines and buy (Mentors and Boosters). */
  approver: boolean;
  /** May change anyone's subteams. */
  peopleAdmin: boolean;
  /** May run the Business app's trackers and approvals: Operations (the subteam), Leads, Mentors and Boosters. */
  business: boolean;
  /** May approve 1-2-3-100 plans and results: everyone in the Operations subteam, and every lead. Mentors and boosters see everything but do not approve. */
  bizApprover: boolean;
  /** May upload the sponsorship packet: Operations, Leads and Web Admins. */
  packetUploader: boolean;
  /** May request, edit and cancel parts in Production: the Design subteam and Leads. */
  design: boolean;
  /** May claim, pause and finish parts in Production, and set up Shapeoko parts: the Manufacturing subteam and Leads. */
  manufacturing: boolean;
  /** May change the Calendar: events, breaks, Meeting schedule, one day's meeting (Leads, Mentors and Boosters). */
  scheduler: boolean;
  /** May see Attendance: the team, and Attendance Admins who are not on it. */
  attendance: boolean;
  /** May open the sign-in kiosk and copy sign-in data with student IDs (the Attendance Admin badge). */
  attendanceAdmin: boolean;
}

/** The signed-in person. */
export interface Me {
  id: string;
  name: string;
  badges: string[];
  subteams: string[];
  roles: Roles;
}

/** Who is looking at an app. */
export type OpsViewer =
  | { kind: "signed-out" }
  | { kind: "pending"; name: string }
  /** A guest, in an app that is not open to guests (BOM, Production). */
  | { kind: "guest"; name: string }
  | { kind: "member"; me: Me; subteams: string[] };

/** A team member as the pickers show them (collection ops_people). */
export interface Person extends Item {
  memberId: string;
  name: string;
  /** The short name typed after "@" (from the member's Wix profile). May be "" for older rows. */
  username: string;
  /** Their GitHub username, for matching task owners to issue assignees. "" when not set. */
  githubLogin?: string;
  subteams: string[];
  active: boolean;
  /** Shown in the roster. A team member is by default; a lead can turn it off for an alt or test account, which then has everything a member has but isn't asked to fill out what each member does once (1-2-3-100, RSVP). */
  showInRoster?: boolean;
  /** A parent who supervises (or is doing the paperwork to): see the Calendar's Supervisors screen. */
  supervisor?: SupervisorInfo;
}

export type ProjectStatus = "active" | "done" | "cancelled";

/** A project, written p10 (collection ops_projects). Shared by Icarus, Production and BOM. */
export interface Project extends Item {
  number: number;
  name: string;
  description: string;
  subteams: string[];
  status: ProjectStatus;
  githubRepo: string;
  startDate: string;
  endDate: string;
  /** The project's colour on the Gantt chart and the Board ("#2dd4bf"), or "" for the default. */
  color?: string;
}

/** One line of the change log (collection ops_history). */
export interface HistoryEntry extends Item {
  recordKind: RecordKind;
  recordId: string;
  actorId: string;
  actorName: string;
  actorIsAgent: boolean;
  action: string;
  summary: string;
  at: string;
}

export type OpsErrorCode =
  | "kiosk-closed"
  | "signed-out"
  | "pending"
  | "forbidden"
  | "not-configured"
  | "bad-request"
  | "busy"
  | "conflict"
  | "wix-unavailable"
  | "server-error"
  | "network";

export class OpsError extends Error {
  readonly code: OpsErrorCode;
  constructor(code: OpsErrorCode, message: string) {
    super(message);
    this.name = "OpsError";
    this.code = code;
  }
}

export type ApiRequest = { action: string } & Record<string, unknown>;
/** Sends one request to the ops API (or the mock) and returns the parsed body ({ ok: true|false, ... }). */
export type Transport = (request: ApiRequest) => Promise<Record<string, unknown>>;

/** Reads and simple writes of collections. Real: Wix CMS as the signed-in member. Demo: memory. */
export interface Store {
  list<T extends Item = Item>(collection: string): Promise<T[]>;
  save<T extends Item = Item>(collection: string, item: Draft<T>): Promise<T>;
  remove(collection: string, id: string): Promise<void>;
}
