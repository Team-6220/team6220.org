// Moving tasks in and out of Icarus: the old Gantt sheets (CSV and XLSX) and the .icarus file.
import { beforeEach, describe, expect, it } from "vitest";
import { icarus, ops } from "../src/index";
import type { Me } from "../src/ops/types";
import type { Season, Task } from "../src/icarus/types";
import { OLD_GANTT_XLSX_BASE64 } from "./fixtures/old-gantt-xlsx";

const season: Season = { _id: "s1", name: "2027 Competition", startDate: "2027-01-09", endDate: "2027-05-01", eventIds: [] };
const subteams = ["Design", "Programming"];
const options = { seasonStart: season.startDate, subteams };
const bytes = (text: string) => new TextEncoder().encode(text);

describe("reading an old Gantt sheet", () => {
  it("understands the dates people type", () => {
    expect(icarus.parseSheetDate("1/9", "2027-01-09")).toBe("2027-01-09");
    expect(icarus.parseSheetDate("12/20", "2026-11-15")).toBe("2026-12-20");
    expect(icarus.parseSheetDate("2/3", "2026-11-15")).toBe("2027-02-03"); // before the season's month: next year
    expect(icarus.parseSheetDate("1/9/27", "2027-01-09")).toBe("2027-01-09");
    expect(icarus.parseSheetDate("Feb 2", "2027-01-09")).toBe("2027-02-02");
    expect(icarus.parseSheetDate("2027-03-04", "2027-01-09")).toBe("2027-03-04");
    expect(icarus.parseSheetDate("soon", "2027-01-09")).toBe("");
    expect(icarus.parseSheetDate("13/40", "2027-01-09")).toBe("");
  });

  it("understands the status icons and words", () => {
    expect(["🗒️", "✏️", "✅", "🚫", "In progress", "Done", "not started", "", "complete"].map(icarus.parseSheetStatus)).toEqual(["not-started", "in-progress", "done", "cancelled", "in-progress", "done", "not-started", "not-started", "done"]);
  });

  it("reads groups, numbered tasks and subtasks from a CSV", async () => {
    const csv = "TASK,OWNER(S),NOTES,STATUS,START,DUE\nDESIGN,,,,,\nt5 Fix the bumpers,\"Hedy, Ada\",Red foam,In progress,1/12,1/15\nt5.1 Cut the foam,,,Not started,1/13,1/14\nProgramming,,,,,\nVision,Ada,,Done,,2/2\n";
    const { tasks, file } = await icarus.readTaskFile("old.csv", bytes(csv), options);
    expect(file).toBeUndefined();
    expect(tasks.map((t) => [t.key, t.parentKey, t.title, t.subteams, t.owners, t.status, t.startDate, t.dueDate])).toEqual([
      ["5", "", "Fix the bumpers", ["Design"], ["Hedy", "Ada"], "in-progress", "2027-01-12", "2027-01-15"],
      ["5.1", "5", "Cut the foam", ["Design"], [], "not-started", "2027-01-13", "2027-01-14"],
      ["", "", "Vision", ["Programming"], ["Ada"], "done", "", "2027-02-02"],
    ]);
  });

  it("explains a file that isn't a task sheet", async () => {
    await expect(icarus.readTaskFile("x.csv", bytes("a,b\n1,2\n"), options)).rejects.toThrow(/no TASK column/);
    await expect(icarus.readTaskFile("x.csv", bytes("TASK,START\n"), options)).rejects.toThrow(/no tasks/);
  });

  it("reads an .xlsx workbook, with real date cells", async () => {
    const xlsx = Uint8Array.from(atob(OLD_GANTT_XLSX_BASE64), (c) => c.charCodeAt(0));
    const rows = await icarus.readXlsxRows(xlsx);
    expect(rows[0]).toEqual(["TASK", "OWNER(S)", "NOTES", "STATUS", "START", "DUE"]);
    expect(rows[2].slice(0, 3)).toEqual(["t5 Fix the bumpers", "Hedy, Ada", "Use the red foam"]);
    expect(rows[2].slice(4)).toEqual(["2027-01-12", "2027-01-15"]);
    const { tasks } = await icarus.readTaskFile("old.xlsx", xlsx, options);
    expect(tasks.map((t) => [t.title, t.subteams[0], t.status, t.dueDate])).toEqual([
      ["Fix the bumpers", "Design", "in-progress", "2027-01-15"],
      ["Cut the foam", "Design", "not-started", "2027-01-14"],
      ["Vision & more", "Programming", "done", "2027-02-02"],
    ]);
  });
});

describe(".icarus files", () => {
  const task = (over: Partial<Task>): Task => ({ ...icarus.emptyTask("s1"), _id: `id-${over.number}`, number: "1", title: "Task", createdBy: "x", ...over }) as Task;
  const people = [{ memberId: "m1", name: "Hedy Lamarr" }];
  const tasks = [task({ number: "1", title: "Parent", ownerIds: ["m1"], labels: ["cad"], projectId: "p1", startDate: "2027-01-10", dueDate: "2027-01-20" }), task({ number: "1.1", parentId: "id-1", title: "Child", status: "done" })];
  const project = { _id: "p1", name: "Super Pit", description: "", subteams: ["Design"], startDate: "2027-01-01", endDate: "2027-02-01", color: "#2fb8a6" };

  it("round-trips tasks, with names instead of ids and subtasks pointing at their parent", () => {
    const file = icarus.toIcarusFile({ season, tasks, milestones: [{ name: "Kickoff", date: "2027-01-09", subteams: [] }], projects: [project], people, now: "2027-01-10T00:00:00Z" });
    expect(file.tasks[0]).toMatchObject({ key: "1", parentKey: "", owners: ["Hedy Lamarr"], labels: ["cad"], project: "Super Pit" });
    expect(file.tasks[1]).toMatchObject({ key: "1.1", parentKey: "1", status: "done" });
    expect(file.projects).toHaveLength(1);
    const again = icarus.parseIcarusFile(JSON.stringify(file));
    expect(again.tasks.map((t) => t.title)).toEqual(["Parent", "Child"]);
    expect(again.milestones).toEqual([{ name: "Kickoff", date: "2027-01-09", subteams: [] }]);
  });

  it("refuses files that aren't .icarus files", () => {
    expect(() => icarus.parseIcarusFile("not json")).toThrow(/isn't an Icarus export/);
    expect(() => icarus.parseIcarusFile(JSON.stringify({ format: "other" }))).toThrow(/isn't an Icarus export/);
    expect(() => icarus.parseIcarusFile(JSON.stringify({ format: "icarus", version: 2, tasks: [] }))).toThrow(/newer version/);
  });
});

describe("importing tasks", () => {
  let lead: Me;

  beforeEach(async () => {
    ops.resetMock();
    const viewer = await ops.getViewer();
    if (viewer.kind !== "member") throw new Error("expected the demo lead");
    lead = viewer.me;
  });

  it("adds the tasks with subtasks under their parent, matches owners by name, and skips what is already there", async () => {
    const people = [{ memberId: "p-hedy", name: "Hedy Lamarr" }];
    const incoming = icarus.parseSheet(
      [["TASK", "OWNER(S)", "STATUS", "START", "DUE"], ["Design"], ["t5 Fix the bumpers", "Hedy, Zed", "Done", "1/12", "1/15"], ["t5.1 Cut the foam", "", "Not started", "1/13", "1/14"]],
      options,
    );
    const first = await icarus.importTasks(incoming, { season, me: lead, existing: [], people, projectIds: new Map() });
    expect(first).toEqual({ added: 2, skipped: 0, unknownOwners: ["Zed"] });
    const saved = (await icarus.loadAll()).tasks.filter((t) => t.title === "Fix the bumpers" || t.title === "Cut the foam");
    const parent = saved.find((t) => t.title === "Fix the bumpers")!;
    expect(parent).toMatchObject({ ownerIds: ["p-hedy"], status: "done", subteams: ["Design"], seasonId: "s1" });
    expect(saved.find((t) => t.title === "Cut the foam")).toMatchObject({ parentId: parent._id });
    const second = await icarus.importTasks(incoming, { season, me: lead, existing: saved, people, projectIds: new Map() });
    expect(second).toMatchObject({ added: 0, skipped: 2 });
  });
});
