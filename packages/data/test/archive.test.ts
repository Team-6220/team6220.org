// Archiving finished seasons (ops/server/archive.ts): the rows are stored first and checked, the screens still see them,
// they can be restored, and web admins are warned before the Wix database fills up (issue #363).
import { beforeEach, describe, expect, it } from "vitest";
import { makeOps } from "./helpers/ops-server";

const lead = "tok-lead-0123456789abcdef";
const member = "tok-member-0123456789abcdef";
const attendanceAdmin = "tok-attendance-0123456789abcdef";

function team() {
  const s = makeOps({
    [lead]: { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] },
    [member]: { id: "m-ada", status: "APPROVED", badges: ["b-team", "b-programming"] },
    [attendanceAdmin]: { id: "m-att", status: "APPROVED", badges: ["b-attendance"] },
  });
  s.rows("ops_roster").push({ _id: "r1", studentId: "4829173650", firstName: "Ada", lastName: "Lovelace", grade: "11th", subteam: "Programming", memberId: "m-ada", active: true });
  s.setNow(new Date("2026-12-06T20:00:00Z")); // the 2026 season; 2025 is over
  return s;
}

const signIn = (n: number, season = "2025") => ({ _id: `s${season}-${n}`, season, date: `2026-0${(n % 5) + 1}-1${n % 9}`, studentId: "4829173650", signedInAt: "2026-02-03T23:30:00.000Z", signedOutAt: "", source: "import" });

describe("archiving attendance", () => {
  let s: ReturnType<typeof team>;
  beforeEach(() => {
    s = team();
    for (let n = 0; n < 12; n++) s.rows("att_signins").push(signIn(n));
    s.rows("att_signins").push(signIn(1, "2026"));
  });

  it("packs a finished season into one item and removes its live rows", async () => {
    const done = await s.post({ action: "archiveAttendance", token: lead, season: "2025" });
    expect(done).toMatchObject({ ok: true, archived: 12 });
    expect(s.rows("att_signins").map((r) => r.season)).toEqual(["2026"]); // the current season is untouched
    const [item] = s.rows("ops_archive");
    expect(item).toMatchObject({ _id: "att_signins:2025", kind: "attendance", key: "2025", count: 12 });
    expect(item.rows).toHaveLength(12);
  });

  it("still shows the archived sign-ins where the season is read", async () => {
    const before = (await s.post({ action: "attCopyMonth", token: attendanceAdmin, month: "2026-02" })).rows;
    expect(before.length).toBeGreaterThan(0);
    await s.post({ action: "archiveAttendance", token: lead, season: "2025" });
    expect((await s.post({ action: "attCopyMonth", token: attendanceAdmin, month: "2026-02" })).rows).toEqual(before);
  });

  it("refuses the current season, a second archive of the same season, and an empty one", async () => {
    expect((await s.post({ action: "archiveAttendance", token: lead, season: "2026" })).error).toBe("bad-request");
    expect((await s.post({ action: "archiveAttendance", token: lead, season: "2024" })).error).toBe("bad-request");
    await s.post({ action: "archiveAttendance", token: lead, season: "2025" });
    expect((await s.post({ action: "archiveAttendance", token: lead, season: "2025" })).error).toBe("conflict");
  });

  it("is for Leads, Mentors and Web Admins only", async () => {
    expect((await s.post({ action: "archiveAttendance", token: member, season: "2025" })).error).toBe("forbidden");
    expect(s.rows("att_signins")).toHaveLength(13);
  });

  it("removes nothing when the archive can't be written back the same", async () => {
    // an item that comes back with a row changed, as a bad write would
    const real = s.env.data.queryIds.bind(s.env.data);
    s.env.data.queryIds = async (collection, ids) => {
      const found = await real(collection, ids);
      return collection === "ops_archive" ? found.map((i) => ({ ...i, rows: (i.rows as unknown[]).slice(1) })) : found;
    };
    const done = await s.post({ action: "archiveAttendance", token: lead, season: "2025" });
    expect(done.error).toBe("conflict");
    expect(s.rows("att_signins")).toHaveLength(13); // every live row is still there
    expect(s.rows("ops_archive")).toHaveLength(0); // and the bad archive was undone
  });

  it("restores a season, and the archive item goes away", async () => {
    await s.post({ action: "archiveAttendance", token: lead, season: "2025" });
    expect((await s.post({ action: "listArchives", token: lead })).archives).toEqual([{ id: "att_signins:2025", kind: "attendance", key: "2025", name: "", count: 12 }]);
    expect(await s.post({ action: "restoreArchive", token: lead, id: "att_signins:2025" })).toMatchObject({ ok: true, restored: 12 });
    expect(s.rows("att_signins")).toHaveLength(13);
    expect(s.rows("ops_archive")).toHaveLength(0);
  });
});

describe("archiving a BOM", () => {
  let s: ReturnType<typeof team>;
  beforeEach(() => {
    s = team();
    s.rows("bom_boms").push({ _id: "b1", name: "2024 Season BOM", season: "2024" }, { _id: "b2", name: "2027 Competition BOM", season: "2027" });
    s.rows("bom_orders").push({ _id: "o1", bomId: "b1", sequence: 1, finalizedAt: "2024-03-01T00:00:00.000Z" }, { _id: "o2", bomId: "b2", sequence: 1, finalizedAt: "" });
    s.rows("bom_sections").push({ _id: "sec1", orderId: "o1", vendor: "McMaster" }, { _id: "sec2", orderId: "o2", vendor: "AndyMark" });
    s.rows("bom_lines").push({ _id: "l1", sectionId: "sec1", name: "Bolt", quantity: 4 }, { _id: "l2", sectionId: "sec1", name: "Nut", quantity: 4 }, { _id: "l3", sectionId: "sec2", name: "Wheel", quantity: 2 });
  });

  it("packs a finished BOM's rows away but keeps the BOM listed", async () => {
    expect(await s.post({ action: "archiveBom", token: lead, bomId: "b1" })).toMatchObject({ ok: true, archived: 4 });
    expect(s.rows("bom_boms")).toHaveLength(2);
    expect(s.rows("bom_orders").map((r) => r._id)).toEqual(["o2"]);
    expect(s.rows("bom_lines").map((r) => r._id)).toEqual(["l3"]);
    expect(s.rows("ops_archive")[0]).toMatchObject({ _id: "bom:b1", kind: "bom", name: "2024 Season BOM", count: 4 });
  });

  it("still lists the archived orders, sections and lines for the BOM screens", async () => {
    await s.post({ action: "archiveBom", token: lead, bomId: "b1" });
    const ids = async (collection: string) => (await s.post({ action: "listRecords", token: member, collection })).items.map((r: { _id: string }) => r._id).sort();
    expect(await ids("bom_orders")).toEqual(["o1", "o2"]);
    expect(await ids("bom_sections")).toEqual(["sec1", "sec2"]);
    expect(await ids("bom_lines")).toEqual(["l1", "l2", "l3"]);
  });

  it("refuses a BOM with an order that isn't finalized", async () => {
    expect((await s.post({ action: "archiveBom", token: lead, bomId: "b2" })).error).toBe("conflict");
    expect(s.rows("bom_lines")).toHaveLength(3);
    expect(s.rows("ops_archive")).toHaveLength(0);
  });

  it("restores a BOM's rows", async () => {
    await s.post({ action: "archiveBom", token: lead, bomId: "b1" });
    expect(await s.post({ action: "restoreArchive", token: lead, id: "bom:b1" })).toMatchObject({ ok: true, restored: 4 });
    expect(s.rows("bom_lines")).toHaveLength(3);
    expect(s.rows("bom_orders")).toHaveLength(2);
    expect(s.rows("ops_archive")).toHaveLength(0);
  });
});

describe("the database limit", () => {
  it("warns web admins at 80% and 90% and says when it is full", async () => {
    const s = team();
    const level = async (items: number) => { s.setUsage(items); return (await s.post({ action: "dataUsage", token: lead })); };
    expect(await level(2000)).toMatchObject({ items: 2000, limit: 4000, percent: 50, level: "ok" });
    expect((await level(3200)).level).toBe("warn");
    expect((await level(3600)).level).toBe("high");
    expect((await level(4000)).level).toBe("full");
  });

  it("is for Leads, Mentors and Web Admins only", async () => {
    expect((await team().post({ action: "dataUsage", token: member })).error).toBe("forbidden");
  });
});
