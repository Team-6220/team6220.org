// Archiving finished seasons, and watching how full the Wix database is. SERVER ONLY.
//
// Why: Wix allows only 4,000 items across ALL collections on this site's plan, and a full database refuses every save
// (issue https://github.com/Team-6220/team6220.org/issues/363). A finished season's rows are packed into ONE item in the
// ops_archive collection (Wix allows items up to 500 KB), and the screens keep showing them: the readers below put the
// archived rows back next to the live ones (attendance.ts and records.ts call them).
//
//   archiveAttendance   { season }  packs a finished season's sign-ins into one item        peopleAdmin
//   archiveBom          { bomId }   packs a finished BOM's orders, sections and lines       peopleAdmin
//   archiveIcarus       { seasonId } packs a finished season's tasks and comments               peopleAdmin
//   restoreArchive      { id }      puts an archived item's rows back (needs free items)    peopleAdmin
//   listArchives        {}          what is archived                                        peopleAdmin
//   dataUsage           {}          items in use, the limit, and a warning level            peopleAdmin
//   archiveOldSeasons   (timer, once a day) archives the oldest attendance season that is more than a year over
//
// Every archive writes the item FIRST, reads it back and compares it, and only then removes the live rows. Nothing is
// ever deleted that isn't already stored in the archive. Full instructions: the wiki page "Data limits".
import { seasonOf } from "../../attendance/stats";
import { COLLECTION_BOMS, COLLECTION_LINES, COLLECTION_ORDERS, COLLECTION_SECTIONS } from "./bom";
import { COLLECTION_SEASONS, COLLECTION_TASKS } from "./icarus";
import { getRecord, text, type Ctx } from "./context";
import { ApiError, apiError, type Doc } from "./env";

export const COLLECTION_ARCHIVE = "ops_archive";
export const ARCHIVE_COLLECTIONS = [COLLECTION_ARCHIVE] as const;

const SIGNINS = "att_signins";
const COMMENTS = "icarus_comments";
/** The collections a BOM's rows live in. */
const BOM_ROWS = [COLLECTION_ORDERS, COLLECTION_SECTIONS, COLLECTION_LINES] as const;
/** Wix items may be 500 KB; stay well under it. */
const MAX_ITEM_BYTES = 450_000;
const PAGE = 1000;
const MAX_PAGES = 8;

const attendanceId = (season: string) => `att_signins:${season}`;
const bomArchiveId = (bomId: string) => `bom:${bomId}`;
const icarusArchiveId = (seasonId: string) => `icarus:${seasonId}`;

/** A row as it is archived: without the fields Wix adds itself. */
const bare = ({ _createdDate, _updatedDate, _owner, ...rest }: Doc): Doc => rest;

/** The same row whatever order its fields came back in. */
const canonical = (row: Doc) => JSON.stringify(Object.keys(row).sort().map((key) => [key, row[key]]));

// ---------------------------------------------------------------------------------------------------------
// Reading (the screens see archived rows next to live ones)
// ---------------------------------------------------------------------------------------------------------

/** The sign-ins of a season that was archived, or none. */
export async function archivedSignIns(ctx: Ctx, season: string): Promise<Doc[]> {
  const [item] = await ctx.data.queryIds(COLLECTION_ARCHIVE, [attendanceId(season)]);
  return Array.isArray(item?.rows) ? item.rows : [];
}

/** Every archived row of one BOM collection (bom_orders, bom_sections or bom_lines). */
export async function archivedBomRows(ctx: Ctx, collection: string): Promise<Doc[]> {
  const items = await ctx.data.query(COLLECTION_ARCHIVE, { kind: "bom" }, 500);
  return items.flatMap((item) => (Array.isArray(item.rows?.[collection]) ? item.rows[collection] : []));
}

/** Every archived row of one Icarus collection (icarus_tasks or icarus_comments). */
export async function archivedIcarusRows(ctx: Ctx, collection: string): Promise<Doc[]> {
  const items = await ctx.data.query(COLLECTION_ARCHIVE, { kind: "icarus" }, 500);
  return items.flatMap((item) => (Array.isArray(item.rows?.[collection]) ? item.rows[collection] : []));
}

/** Archived tasks are read-only: saving one would make a second, live copy. Throws when `taskId` is archived. */
export async function refuseArchivedTask(ctx: Ctx, taskId: string): Promise<void> {
  if ((await archivedIcarusRows(ctx, COLLECTION_TASKS)).some((t) => String(t._id) === taskId)) {
    throw apiError("conflict", "That task is in an archived season, so it can't be changed. A web admin can restore the season.");
  }
}

// ---------------------------------------------------------------------------------------------------------
// Archiving
// ---------------------------------------------------------------------------------------------------------

/** Writes the archive item, reads it back and checks every row, so the live rows can be removed safely. */
async function storeChecked(ctx: Ctx, item: Doc, rowsOf: (stored: Doc) => Doc[][], expected: Doc[][]): Promise<void> {
  if (JSON.stringify(item).length > MAX_ITEM_BYTES) throw apiError("bad-request", "That is too big to archive as one item. Ask a web admin.");
  await ctx.data.insert(COLLECTION_ARCHIVE, item);
  const [stored] = await ctx.data.queryIds(COLLECTION_ARCHIVE, [String(item._id)]);
  const back = stored ? rowsOf(stored) : [];
  const same = back.length === expected.length && expected.every((rows, i) => {
    const byId = new Map((back[i] ?? []).map((r) => [r._id, canonical(bare(r))]));
    return byId.size === rows.length && rows.every((r) => byId.get(r._id) === canonical(bare(r)));
  });
  if (!same) {
    await ctx.data.remove(COLLECTION_ARCHIVE, String(item._id)); // nothing live was touched, so just undo
    throw apiError("conflict", "The archive didn't read back the same, so nothing was removed. Try again.");
  }
}

/** Every live sign-in of one season, a page at a time. */
async function liveSignIns(ctx: Ctx, season: string): Promise<Doc[]> {
  const rows: Doc[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const part = await ctx.data.query(SIGNINS, { season }, PAGE, undefined, page * PAGE);
    rows.push(...part);
    if (part.length < PAGE) return rows;
  }
  throw apiError("server-error", "This season has more sign-ins than one request can read. Ask a web admin.");
}

/** { season: "2025" } -> { archived }. Only a season that is over (an earlier school year than today's) can be archived. */
export async function archiveAttendance(ctx: Ctx, body: Doc) {
  const season = text(body.season, "season", 4);
  if (!/^\d{4}$/.test(season)) throw apiError("bad-request", "A season is a year, like 2025.");
  if (Number(season) >= Number(seasonOf(ctx.today()))) throw apiError("bad-request", "That season isn't over yet, so it can't be archived.");
  if ((await ctx.data.queryIds(COLLECTION_ARCHIVE, [attendanceId(season)])).length) throw apiError("conflict", "That season is already archived. Restore it first to archive it again.");
  const rows = await liveSignIns(ctx, season);
  if (!rows.length) throw apiError("bad-request", "There are no sign-ins in that season to archive.");
  const kept = rows.map(bare);
  const item = { _id: attendanceId(season), kind: "attendance", key: season, count: kept.length, rows: kept };
  await storeChecked(ctx, item, (stored) => [stored.rows as Doc[]], [rows]);
  await ctx.data.removeMany(SIGNINS, rows.map((r) => String(r._id)));
  ctx.log({ kind: "archive", id: item._id }, "archived", `${kept.length} sign-ins of the ${season} season`);
  return { archived: kept.length };
}

/** How many school years back a season stays live (the current one and the one before it, for the stats and "last year"). */
const KEEP_SEASONS = 2;
/** How far back the daily job looks for a season still holding live rows. */
const LOOK_BACK = 5;

/**
 * Timer job. Archives the oldest attendance season that is more than a year over and still has live sign-ins, one season
 * per run (a season takes about five calls and a request may make 20); a later run takes the next. Seasons that are
 * already archived, or empty, are skipped. {} -> { archived: season | null, count }
 */
export async function archiveOldSeasons(ctx: Ctx) {
  const newest = Number(seasonOf(ctx.today())) - KEEP_SEASONS;
  for (let season = newest - LOOK_BACK + 1; season <= newest; season++) {
    try {
      const { archived } = await archiveAttendance(ctx, { season: String(season) });
      return { archived: String(season), count: archived };
    } catch (err) {
      // "No sign-ins" and "already archived" mean there is nothing to do for this season; anything else is a real problem.
      if (!(err instanceof ApiError) || (err.code !== "bad-request" && err.code !== "conflict")) throw err;
    }
  }
  return { archived: null, count: 0 };
}

/** { bomId } -> { archived }. The BOM itself stays listed; its orders, sections and lines are packed away. Every order must be finalized. */
export async function archiveBom(ctx: Ctx, body: Doc) {
  const bom = await getRecord(ctx, COLLECTION_BOMS, body.bomId, "BOM");
  const id = String(bom._id);
  if ((await ctx.data.queryIds(COLLECTION_ARCHIVE, [bomArchiveId(id)])).length) throw apiError("conflict", "That BOM is already archived. Restore it first to archive it again.");
  const orders = await ctx.data.query(COLLECTION_ORDERS, { bomId: id }, 1000);
  if (!orders.length) throw apiError("bad-request", "That BOM has no orders to archive.");
  if (orders.some((o) => !o.finalizedAt)) throw apiError("conflict", "That BOM still has an order that isn't finalized. Finish or delete it first.");
  const orderIds = new Set(orders.map((o) => String(o._id)));
  const sections = (await ctx.data.query(COLLECTION_SECTIONS, {}, 5000)).filter((s) => orderIds.has(String(s.orderId)));
  const sectionIds = new Set(sections.map((s) => String(s._id)));
  const lines = (await ctx.data.query(COLLECTION_LINES, {}, 5000)).filter((l) => sectionIds.has(String(l.sectionId)));
  const parts = [orders, sections, lines];
  const item = {
    _id: bomArchiveId(id),
    kind: "bom",
    key: id,
    name: String(bom.name ?? ""),
    count: orders.length + sections.length + lines.length,
    rows: { [COLLECTION_ORDERS]: orders.map(bare), [COLLECTION_SECTIONS]: sections.map(bare), [COLLECTION_LINES]: lines.map(bare) },
  };
  await storeChecked(ctx, item, (stored) => BOM_ROWS.map((name) => stored.rows?.[name] ?? []), parts);
  await ctx.data.removeMany(COLLECTION_LINES, lines.map((l) => String(l._id)));
  await ctx.data.removeMany(COLLECTION_SECTIONS, sections.map((s) => String(s._id)));
  await ctx.data.removeMany(COLLECTION_ORDERS, orders.map((o) => String(o._id)));
  ctx.log({ kind: "archive", id: item._id }, "archived", `${bom.name}: ${item.count} rows`);
  return { archived: item.count };
}

/** { seasonId } -> { archived }. The season, its milestones and its events stay (they are few); its tasks and their comments are packed away. Only a season that has ended and isn't the current one. */
export async function archiveIcarus(ctx: Ctx, body: Doc) {
  const season = await getRecord(ctx, COLLECTION_SEASONS, body.seasonId, "season");
  const id = String(season._id);
  if (season.current) throw apiError("conflict", "That is the current season. Make another season current first.");
  if (!season.endDate || String(season.endDate) >= ctx.today()) throw apiError("bad-request", "That season hasn't ended yet, so it can't be archived.");
  if ((await ctx.data.queryIds(COLLECTION_ARCHIVE, [icarusArchiveId(id)])).length) throw apiError("conflict", "That season is already archived. Restore it first to archive it again.");
  const tasks = await ctx.data.query(COLLECTION_TASKS, { seasonId: id }, 5000);
  if (!tasks.length) throw apiError("bad-request", "That season has no tasks to archive.");
  const taskIds = new Set(tasks.map((t) => String(t._id)));
  const comments = (await ctx.data.query(COMMENTS, {}, 5000)).filter((c) => taskIds.has(String(c.taskId)));
  const item = {
    _id: icarusArchiveId(id),
    kind: "icarus",
    key: id,
    name: String(season.name ?? ""),
    count: tasks.length + comments.length,
    rows: { [COLLECTION_TASKS]: tasks.map(bare), [COMMENTS]: comments.map(bare) },
  };
  await storeChecked(ctx, item, (stored) => [stored.rows?.[COLLECTION_TASKS] ?? [], stored.rows?.[COMMENTS] ?? []], [tasks, comments]);
  await ctx.data.removeMany(COMMENTS, comments.map((c) => String(c._id)));
  await ctx.data.removeMany(COLLECTION_TASKS, tasks.map((t) => String(t._id)));
  ctx.log({ kind: "archive", id: item._id }, "archived", `${season.name}: ${tasks.length} tasks, ${comments.length} comments`);
  return { archived: item.count };
}

/** { id: "att_signins:2025" } -> { restored }. Puts the rows back first, then removes the archive item. Needs free items. */
export async function restoreArchive(ctx: Ctx, body: Doc) {
  const [item] = await ctx.data.queryIds(COLLECTION_ARCHIVE, [text(body.id, "archive id", 100)]);
  if (!item) throw apiError("bad-request", "There is no archive with that ID.");
  let restored = 0;
  if (item.kind === "attendance") {
    await ctx.data.saveMany(SIGNINS, item.rows);
    restored = item.rows.length;
  } else if (item.kind === "bom") {
    for (const name of BOM_ROWS) {
      const rows: Doc[] = item.rows?.[name] ?? [];
      await ctx.data.saveMany(name, rows);
      restored += rows.length;
    }
  } else if (item.kind === "icarus") {
    for (const name of [COLLECTION_TASKS, COMMENTS]) {
      const rows: Doc[] = item.rows?.[name] ?? [];
      await ctx.data.saveMany(name, rows);
      restored += rows.length;
    }
  } else throw apiError("bad-request", "That archive is of a kind this server doesn't know.");
  await ctx.data.remove(COLLECTION_ARCHIVE, String(item._id));
  ctx.log({ kind: "archive", id: String(item._id) }, "restored", `${restored} rows`);
  return { restored };
}

/** {} -> { archives: [{ id, kind, key, name, count }] } */
export async function listArchives(ctx: Ctx) {
  const items = await ctx.data.query(COLLECTION_ARCHIVE, {}, 500);
  return { archives: items.map((i) => ({ id: String(i._id), kind: String(i.kind), key: String(i.key), name: String(i.name ?? ""), count: Number(i.count ?? 0) })) };
}

// ---------------------------------------------------------------------------------------------------------
// Watching the limit
// ---------------------------------------------------------------------------------------------------------

/** "ok" below 80%, "warn" from 80%, "high" from 90%, "full" at the limit (Wix then refuses every save). */
export function usageLevel(items: number, limit: number): "ok" | "warn" | "high" | "full" {
  if (!(limit > 0)) return "ok";
  if (items >= limit) return "full";
  if (items >= limit * 0.9) return "high";
  if (items >= limit * 0.8) return "warn";
  return "ok";
}

/** {} -> { items, limit, percent, level }. The apps show web admins a banner when `level` isn't "ok". */
export async function dataUsage(ctx: Ctx) {
  const { items, limit } = await ctx.env.dataUsage();
  return { items, limit, percent: limit > 0 ? Math.round((items / limit) * 100) : 0, level: usageLevel(items, limit) };
}
