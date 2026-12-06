// Small pure helpers about BOM records, used by the screens, the export and the demo backend.
// The rules that decide who may do what are enforced in backend/apps-script/ops-api/Bom.gs.
import type { Project } from "../ops/types";
import type { Line, LineState, Order, Preference, Section } from "./types";

export const SIGNATURES_NEEDED = 2;

/** The team's usual suppliers, which Vendor preferences starts with. */
export const STARTING_VENDORS = ["AndyMark", "Amazon", "REV Robotics", "WestCoast Products", "The Thrifty Bot", "McMaster-Carr", "CTR Electronics"];
/** The item types Vendor preferences starts with, each with the vendor it usually goes to. */
export const STARTING_TYPES: [string, string][] = [
  ["Fasteners (screws, nuts, washers)", "McMaster-Carr"],
  ["Motors and motor controllers", "REV Robotics"],
  ["Electrical connectors", "Amazon"],
  ["Consumables (zip ties, tape, gloves)", "Amazon"],
  ["Belts, bearings, and gears", "WestCoast Products"],
];

/** Money is added in whole cents so $0.10 + $0.20 is exactly $0.30. */
const cents = (dollars: number) => Math.round(dollars * 100);

/** Unit cost times quantity, in dollars. */
export function lineCost(line: Pick<Line, "unitCost" | "quantity">): number {
  return (cents(line.unitCost) * line.quantity) / 100;
}

export function totalCost(lines: Pick<Line, "unitCost" | "quantity">[]): number {
  return lines.reduce((sum, line) => sum + cents(line.unitCost) * line.quantity, 0) / 100;
}

/** "$1,234.50" */
export function formatMoney(dollars: number): string {
  return dollars.toLocaleString("en-US", { style: "currency", currency: "USD" });
}

export function lineState(line: Pick<Line, "signatures" | "orderedAt" | "receivedQty" | "quantity">): LineState {
  if (line.receivedQty >= line.quantity) return "received";
  if (line.receivedQty > 0) return "partly-received";
  if (line.orderedAt) return "ordered";
  if (line.signatures.length >= SIGNATURES_NEEDED) return "approved";
  return line.signatures.length ? "signed-once" : "draft";
}

export const LINE_STATE_LABELS: Record<LineState, string> = {
  draft: "Needs signatures",
  "signed-once": "Signed 1 of 2",
  approved: "Approved",
  ordered: "Ordered",
  "partly-received": "Partly received",
  received: "Received",
};

/** Why this person can't sign this line, or "" when they can. Mirrors cantSign_ in Bom.gs. */
export function cantSign(line: Line, memberId: string): string {
  if (line.orderedAt) return "Already ordered.";
  if (line.signatures.length >= SIGNATURES_NEEDED) return "Already has two signatures.";
  if (line.signatures.some((s) => s.memberId === memberId)) return "You already signed this line.";
  if (!line.name || !(line.quantity >= 1)) return "The line isn't filled in yet.";
  return "";
}

/**
 * What an order is called: its custom name, or "<project name> 2" when it belongs to a project,
 * or "Order 3" (team decision, Nov 12, 2026).
 */
export function orderName(order: Pick<Order, "customName" | "projectId" | "sequence">, projects: Pick<Project, "_id" | "name">[]): string {
  if (order.customName) return order.customName;
  const project = order.projectId ? projects.find((p) => p._id === order.projectId) : undefined;
  return `${project ? project.name : "Order"} ${order.sequence}`;
}

export function bySortOrder(a: Section, b: Section): number {
  return a.sortOrder - b.sortOrder;
}

/** An item name compared without caring about capitals, spacing or punctuation: "Spark  Flex!" matches "spark flex". */
export const nameKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** Lines in the order they are shown: by position, and lines from before positions existed keep the order they came in. */
export function byLineOrder<T extends object>(lines: T[]): T[] {
  const place = (line: T, i: number) => (line as { sortOrder?: number }).sortOrder ?? i;
  return lines.map((line, i) => ({ line, i })).sort((a, b) => place(a.line, a.i) - place(b.line, b.i) || a.i - b.i).map((x) => x.line);
}

/**
 * A vendor box's lines with `ids` put after `afterLineId` ("^" = first, "" = last), every line numbered 1, 2, 3...
 * The server, the demo backend and the page (to show a move at once) all use this, so they agree.
 */
export function numberLines<T extends { _id: string }>(boxLines: T[], ids: string[], afterLineId: string): (T & { sortOrder: number })[] {
  const others = byLineOrder(boxLines.filter((l) => !ids.includes(l._id)));
  const moving = ids.map((id) => boxLines.find((l) => l._id === id)).filter((l): l is T => !!l);
  const at = afterLineId && afterLineId !== "^" ? others.findIndex((l) => l._id === afterLineId) : -1;
  const ordered = afterLineId === "^" ? [...moving, ...others] : at === -1 ? [...others, ...moving] : [...others.slice(0, at + 1), ...moving, ...others.slice(at + 1)];
  return ordered.map((l, i) => ({ ...l, sortOrder: i + 1 }));
}

/** Orders from before "finalize" existed have no value and count as finalized, so signing keeps working on them. */
export const isFinalized = (order: Pick<Order, "finalizedAt">) => order.finalizedAt !== "";

/**
 * The vendor a placeholder should go to, and why: a preference for that exact item first, then one for its item type.
 * Returns null when nobody has said yet.
 */
export function preferredVendor(preferences: Pick<Preference, "kind" | "key" | "vendor">[], item: { name: string; itemType?: string }): { vendor: string; why: string } | null {
  const exact = preferences.find((p) => p.kind === "item" && nameKey(p.key) === nameKey(item.name));
  if (exact) return { vendor: exact.vendor, why: "Preferred vendor for this item" };
  const type = item.itemType ? preferences.find((p) => p.kind === "type" && p.key === item.itemType) : undefined;
  return type ? { vendor: type.vendor, why: `Preferred vendor for ${type.key.replace(/ \(.*\)$/, "").toLowerCase()}` } : null;
}

/** What old orders suggest while typing an item name: the newest line for each name, with how often it was bought and where. */
export interface ItemSuggestion { name: string; link: string; unitCost: number; vendor: string; times: number }
export function itemSuggestions(lines: Pick<Line, "sectionId" | "name" | "link" | "unitCost">[], vendorOfSection: (sectionId: string) => string): ItemSuggestion[] {
  const byName = new Map<string, ItemSuggestion>();
  for (const line of lines) {
    const key = nameKey(line.name);
    if (!key) continue;
    const seen = byName.get(key);
    byName.set(key, { name: line.name, link: line.link, unitCost: line.unitCost, vendor: vendorOfSection(line.sectionId), times: (seen?.times ?? 0) + 1 });
  }
  return [...byName.values()].sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

/** Suggestions that start with, or have a word that starts with, what was typed. Nothing for fewer than 2 letters. */
export function matchSuggestions(all: ItemSuggestion[], typed: string, limit = 6): ItemSuggestion[] {
  const q = nameKey(typed);
  if (q.length < 2) return [];
  const starts = all.filter((s) => nameKey(s.name).startsWith(q));
  const words = all.filter((s) => !starts.includes(s) && nameKey(s.name).split(" ").some((w) => w.startsWith(q)));
  return [...starts, ...words].filter((s) => nameKey(s.name) !== q).slice(0, limit);
}

/** The vendor each item was bought from most often in old orders, for "Suggested from old orders". */
export function vendorHistory(lines: Pick<Line, "sectionId" | "name">[], vendorOfSection: (sectionId: string) => string): { name: string; vendor: string; times: number }[] {
  const counts = new Map<string, Map<string, number>>();
  const names = new Map<string, string>();
  for (const line of lines) {
    const key = nameKey(line.name);
    const vendor = vendorOfSection(line.sectionId);
    if (!key || !vendor) continue;
    names.set(key, line.name);
    const byVendor = counts.get(key) ?? new Map<string, number>();
    byVendor.set(vendor, (byVendor.get(vendor) ?? 0) + 1);
    counts.set(key, byVendor);
  }
  return [...counts].map(([key, byVendor]) => {
    const [vendor, times] = [...byVendor].sort((a, b) => b[1] - a[1])[0];
    return { name: names.get(key)!, vendor, times };
  }).sort((a, b) => b.times - a.times || a.name.localeCompare(b.name));
}

/** A link as shown on the page: no "https://", no "www.", no closing "/". The full link is still what is kept and opened. */
export const shortLink = (url: string) => url.trim().replace(/^[a-z][a-z0-9+.-]*:\/\//i, "").replace(/^www\./i, "").replace(/\/$/, "");

/** What a person typed into a link box, as a full link: "amazon.com/dp/B07" becomes "https://amazon.com/dp/B07". Empty stays empty. */
export const fullLink = (typed: string) => {
  const text = typed.trim();
  return !text || /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text}`;
};
