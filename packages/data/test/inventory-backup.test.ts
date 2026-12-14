import { describe, expect, it } from "vitest";
import { TABLES } from "../src/inventory/schema";
import { backupInventory } from "../src/ops/server/inventory-backup";

// The nightly backup reads each inventory collection and hands the Files helper one tab per table.
describe("nightly inventory backup", () => {
  it("sends every table but the audit counts, one header row of columns and one row per record", async () => {
    const sent: Record<string, any>[] = [];
    const ctx: any = {
      data: { query: async (collection: string) => (collection === TABLES.parts.wix ? [{ _id: "PT-aaaaaaaa", name: "Bearing", quantity: 4, tagIds: ["TG-bbbbbbbb"] }] : []) },
      env: {
        secret: async (name: string) => (name === "TEAM_FILES_URL" ? "https://files.example/exec" : "a-long-enough-secret-value"),
        fetch: async (_url: string, init: { body: string }) => {
          sent.push(JSON.parse(init.body));
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      },
    };
    const done = await backupInventory(ctx);
    expect(done.rows).toBe(1);
    expect(sent).toHaveLength(1);
    expect(sent[0].action).toBe("backup");
    const sheets = sent[0].sheets as Record<string, { columns: string[]; rows: unknown[][] }>;
    expect(Object.keys(sheets)).not.toContain(TABLES.auditItems.sheet);
    const parts = sheets[TABLES.parts.sheet];
    expect(parts.columns).toContain("name");
    const row = parts.rows[0];
    expect(row[parts.columns.indexOf("name")]).toBe("Bearing");
    expect(row[parts.columns.indexOf("quantity")]).toBe(4);
    expect(row[parts.columns.indexOf("tagIds")]).toBe('["TG-bbbbbbbb"]');
  });
});
