// Shapes of the BOM app's records. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-BOM. Collections: bom_boms, bom_orders,
// bom_sections, bom_lines (members can read them; every write goes through the ops API).
import type { Item } from "../ops/types";

/** Who did something, and when. */
export interface Stamp {
  memberId: string;
  name: string;
  /** ISO date and time. Empty for signatures imported from an old sheet. */
  at: string;
  /** True for a typed name copied from an old Google Sheet, which no signed-in person made. */
  imported?: boolean;
}

/** One season's purchasing, for example "2027 Competition BOM". */
export interface Bom extends Item {
  name: string;
  season: string;
  status: "open" | "closed";
}

/** One round of buying inside a BOM (a tab in the old sheets). */
export interface Order extends Item {
  bomId: string;
  /** The project this order belongs to, or "" for a plain numbered order. */
  projectId: string;
  /** 1, 2, 3... counted separately for plain orders and for each project. */
  sequence: number;
  /** A name that replaces the automatic one, for example "Mouser Order". */
  customName: string;
  createdAt: string;
  /** When the people who ordered it said it is ready for Mentors and Boosters to approve. "" = still being edited. Orders from before this existed have no value and count as finalized. */
  finalizedAt?: string;
  finalizedBy?: Stamp | null;
}

/** The lines for one vendor inside an order. */
export interface Section extends Item {
  orderId: string;
  vendor: string;
  sortOrder: number;
  /** "Approval to Order", given by a Mentor or Booster. */
  approval: Stamp | null;
  orderedBy: Stamp | null;
  /** yyyy-mm-dd */
  orderDate: string;
  /** What was really paid, with tax and shipping. Null until ordered. */
  finalTotal: number | null;
  /** yyyy-mm-dd, if known */
  expectedArrival: string;
}

/** One item to buy. */
export interface Line extends Item {
  sectionId: string;
  name: string;
  link: string;
  vendorPartNumber: string;
  /** Dollars for one. */
  unitCost: number;
  quantity: number;
  comments: string;
  requestedBy: Stamp;
  /** Up to two, from two different Mentors or Boosters. */
  signatures: Stamp[];
  /** ISO date and time, or "" when not ordered yet. */
  orderedAt: string;
  receivedQty: number;
  receivedAt: string;
  receivedBy: Stamp | null;
  /** The Inventory part this line refills, or "" when it is not tracked in Inventory (or not decided yet). */
  inventoryItemId: string;
  /** Position inside its vendor box. Lines from before this existed have none and keep the order they were added in. */
  sortOrder?: number;
}

/** A supplier the team buys from. The picture is optional: a small image kept in the record as a data address. */
export interface Vendor extends Item {
  name: string;
  icon: string;
  sortOrder: number;
}

/** Where an item usually goes: an item type ("Fasteners") or one specific item, and the vendor that is the default for it. */
export interface Preference extends Item {
  kind: "type" | "item";
  key: string;
  vendor: string;
}

/** Something asked for ("Add to BOM", Apollo, typed in) that a person still has to check and send to a vendor. */
export interface Placeholder extends Item {
  bomId: string;
  name: string;
  link: string;
  quantity: number;
  /** Dollars for one; 0 when nobody knows yet. */
  unitCost: number;
  note: string;
  /** An item type from Vendor preferences, or "" */
  itemType: string;
  source: "parts" | "apollo" | "manual";
  /** What to show under it, for example "Added from Parts · low stock". */
  sourceNote: string;
  requestedBy: Stamp;
}

/** What the form for a line collects. */
export interface LineInput {
  _id?: string;
  sectionId: string;
  name: string;
  link: string;
  vendorPartNumber: string;
  unitCost: number;
  quantity: number;
  comments: string;
}

/** Where a line is in its life. */
export type LineState = "draft" | "signed-once" | "approved" | "ordered" | "partly-received" | "received";

/** One order with everything in it, as the screen shows it. */
export interface OrderDetail {
  order: Order;
  sections: { section: Section; lines: Line[] }[];
}

export interface SignResult {
  signed: Line[];
  skipped: { lineId: string; reason: string }[];
  /** Cost of the lines that were signed, worked out on the server. */
  total: number;
}
