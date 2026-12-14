// Nightly copy of the inventory into a Google Sheet, so the team can look at it, search it and keep a copy that doesn't depend on Wix.
// The Wix collections stay the database; the Sheet is only ever written to by this job (it is replaced every night, so editing it by
// hand changes nothing). The Files helper writes the Sheet (backend/apps-script/files). SERVER ONLY.
import { fromWixItem } from "../../inventory/wix-mapping";
import { TABLES, TABLE_KEYS, type TableKey } from "../../inventory/schema";
import type { Ctx } from "./context";
import type { Doc } from "./env";
import { drive } from "./files";

/** Audit counts are history, one row for each item for each audit; they are not backed up. */
const SKIPPED: TableKey[] = ["auditItems"];
const PAGE = 1000;

const cell = (v: unknown): string | number | boolean => (v === null || v === undefined ? "" : typeof v === "object" ? JSON.stringify(v) : (v as string | number | boolean));

async function readAll(ctx: Ctx, collection: string): Promise<Doc[]> {
  const out: Doc[] = [];
  for (let skip = 0; ; skip += PAGE) {
    const page = await ctx.data.query(collection, {}, PAGE, undefined, skip);
    out.push(...page);
    if (page.length < PAGE) return out;
  }
}

/** Writes every inventory table to its own tab of the backup Sheet. */
export async function backupInventory(ctx: Ctx) {
  const sheets: Record<string, { columns: string[]; rows: (string | number | boolean)[][] }> = {};
  let rows = 0;
  for (const key of TABLE_KEYS.filter((k) => !SKIPPED.includes(k))) {
    const columns = TABLES[key].columns.map((c) => c.name);
    const records = (await readAll(ctx, TABLES[key].wix)).map((item) => fromWixItem(key, item));
    sheets[TABLES[key].sheet] = { columns, rows: records.map((r) => columns.map((c) => cell(r[c]))) };
    rows += records.length;
  }
  await drive(ctx, { action: "backup", sheets });
  return { tables: Object.keys(sheets).length, rows };
}
