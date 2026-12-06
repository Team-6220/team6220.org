// Icarus: the Gantt chart's numbers, templates, task numbering and the planning-record rules.
import { beforeEach, describe, expect, it } from "vitest";
import { icarus, ops } from "../src/index";
import { mockTransport } from "../src/ops/mock";
import type { Me, Project } from "../src/ops/types";
import type { Milestone, Season, Task, TeamEvent } from "../src/icarus/types";
import { makeOps } from "./helpers/ops-server";

const season: Season = { _id: "s1", name: "2027 Competition", startDate: "2027-01-09", endDate: "2027-05-01", eventIds: ["e1"] };
const task = (over: Partial<Task>): Task => ({ ...icarus.emptyTask("s1"), _id: `id-${over.number}`, number: "1", title: "Task", createdBy: "x", ...over }) as Task;

describe("dates", () => {
  it("adds and counts days without time-zone surprises", () => {
    expect(icarus.addDays("2027-01-30", 3)).toBe("2027-02-02");
    expect(icarus.addDays("2027-03-14", 1)).toBe("2027-03-15"); // the day clocks change in the US
    expect(icarus.daysBetween("2027-01-09", "2027-05-01")).toBe(112);
    expect(icarus.eachDay("2027-02-27", "2027-03-02")).toEqual(["2027-02-27", "2027-02-28", "2027-03-01", "2027-03-02"]);
    expect(icarus.weekday("2027-01-09")).toBe(6);
  });
});

describe("the Gantt chart", () => {
  const events: TeamEvent[] = [
    { _id: "e1", code: "x", displayName: "Beach Blitz", officialName: "", startDate: "2027-03-13", endDate: "2027-03-14", location: "", source: "manual" },
    { _id: "e2", code: "y", displayName: "Not in this season", officialName: "", startDate: "2027-02-01", endDate: "2027-02-01", location: "", source: "manual" },
  ];
  const milestones: Milestone[] = [
    { _id: "m1", name: "Kickoff", date: "2027-01-09", subteams: [], seasonId: "s1", eventId: "" },
    { _id: "m2", name: "Design review", date: "2027-01-23", subteams: ["Design"], seasonId: "s1", eventId: "" },
  ];
  const tasks = [
    task({ number: "1", title: "Fix swerve", subteams: ["Programming"], startDate: "2027-01-10", dueDate: "2027-01-13", status: "done" }),
    task({ number: "2", title: "Vision", subteams: ["Programming"], startDate: "2027-01-19", dueDate: "2027-02-06", status: "in-progress" }),
    task({ number: "2.1", parentId: "id-2", title: "Camera mounts", subteams: ["Programming"], startDate: "2027-01-19", dueDate: "2027-01-20" }),
    task({ number: "3", title: "CAD", subteams: ["Design", "Manufacturing"], startDate: "2027-01-12", dueDate: "2027-01-15" }),
    task({ number: "4", title: "Build", subteams: ["Manufacturing"], startDate: "2027-01-16", dueDate: "2027-01-30", blockedBy: ["id-3"] }),
    task({ number: "5", title: "Team dinner", dueDate: "2027-02-01" }),
    task({ number: "6", title: "No dates yet", subteams: ["Operations"] }),
    task({ number: "7", title: "Another season", seasonId: "other", startDate: "2027-01-10", dueDate: "2027-01-11" }),
  ];
  const project: Project = { _id: "p1", number: 3, name: "Super Pit", description: "", subteams: ["Design", "Operations"], status: "active", githubRepo: "", startDate: "2027-01-16", endDate: "2027-02-01", color: "" };
  const withProject = [
    ...tasks,
    task({ number: "8", title: "Pit layout", projectId: "p1", subteams: ["Design"], startDate: "2027-01-16", dueDate: "2027-01-22" }),
    task({ number: "9", title: "Pit banners", projectId: "p1", subteams: ["Operations"], startDate: "2027-01-25", dueDate: "2027-01-29" }),
    task({ number: "10", title: "Dropped", subteams: ["Design"], startDate: "2027-01-12", dueDate: "2027-01-13", status: "cancelled" }),
  ];
  const breaks = [{ title: "Winter break", startDate: "2027-01-20", endDate: "2027-01-21" }];
  const chart = icarus.buildGantt({ season, tasks: withProject, milestones, events, breaks, projects: [project], subteams: ["Design", "Manufacturing", "Programming", "Operations"], today: "2027-01-18" });
  const titles = (items: icarus.GanttItem[]) => items.map((i) => (i.kind === "task" ? `${"  ".repeat(i.depth)}${i.task.title}` : `◆ ${i.name}`));
  const group = (name: string) => chart.groups.find((g) => g.name === name)!;

  it("has one column per day, with the weekday letter, weekends and today", () => {
    expect(chart.days).toHaveLength(113);
    expect(chart.days[0]).toMatchObject({ date: "2027-01-09", dayOfMonth: 9, month: "Jan", letter: "S", isWeekend: true });
    expect(chart.days[2]).toMatchObject({ letter: "M", isWeekend: false });
    expect(chart.todayColumn).toBe(9);
  });

  it("groups tasks by subteam (General only when it has something), and puts subtasks under their parent", () => {
    expect(chart.groups.map((g) => g.name)).toEqual(["General", "Design", "Manufacturing", "Programming", "Operations"]);
    expect(titles(group("General").items)).toEqual(["◆ Kickoff", "Team dinner"]);
    expect(titles(group("Design").items)).toEqual(["◆ Design review", "CAD"]); // CAD is on two subteams: drawn once, under the first
    expect(titles(group("Manufacturing").items)).toEqual(["Build"]);
    expect(titles(group("Programming").items)).toEqual(["Fix swerve", "Vision", "  Camera mounts"]);
    expect(group("Programming").items[2]).toMatchObject({ last: true });
    expect(chart.unscheduled.map((t) => t.title)).toEqual(["No dates yet"]);
  });

  it("lists a project under each of its subteams, with that subteam's tasks inside it; cancelled tasks are left out", () => {
    expect(group("Design").projects.map((p) => [p.project.name, titles(p.items)])).toEqual([["Super Pit", ["Pit layout"]]]);
    expect(group("Operations").projects.map((p) => [p.project.name, titles(p.items)])).toEqual([["Super Pit", ["Pit banners"]]]);
    expect(group("Design").projects[0]).toMatchObject({ from: 7, to: 23, color: "#2fb8a6" });
    expect(titles(group("Design").items)).not.toContain("Dropped");
  });

  it("places bars by day", () => {
    const item = (title: string) => chart.groups.flatMap((g) => g.items).find((i) => i.kind === "task" && i.task.title === title) as Extract<icarus.GanttItem, { kind: "task" }>;
    expect(item("Fix swerve").bar).toEqual({ from: 1, to: 4 });
    expect(item("Team dinner").bar).toEqual({ from: 23, to: 23 }); // only a due date, and no date added: a one-day bar
    expect(item("Team dinner").bar).toEqual({ from: 23, to: 23 });
  });

  it("starts a task with only a due date the day it was added, and runs one with only a start date to the season's end", () => {
    const odd = [task({ number: "11", title: "Due only", dueDate: "2027-01-20", _createdDate: "2027-01-12T10:00:00Z" } as Partial<Task>), task({ number: "12", title: "Start only", startDate: "2027-01-20" })];
    const small = icarus.buildGantt({ season, tasks: odd, milestones: [], events: [], subteams: [], today: "2027-01-18" });
    const rows = small.groups[0].items.map((i) => (i.kind === "task" ? [i.task.title, i.bar] : null));
    expect(rows).toEqual([["Due only", { from: 3, to: 11 }], ["Start only", { from: 11, to: 112 }]]);
  });

  it("draws events and breaks as columns, and turns repeated target dates into one row of diamonds", () => {
    expect(chart.events).toEqual([{ column: 63, date: "2027-03-13", name: "Beach Blitz", color: "#4054e4" }]);
    expect(chart.breaks).toEqual([{ from: 11, to: 12, name: "Winter break" }]);
    expect(group("Design").items[0]).toEqual({ kind: "milestone", name: "Design review", marks: [{ column: 14, date: "2027-01-23" }] });
  });

  it("says how long is left and how far away things are", () => {
    expect(icarus.timeLeft("2027-01-29", "2027-01-18")).toBe("1w 4d left");
    expect(icarus.timeLeft("2027-01-17", "2027-01-18")).toBe("ended");
    expect(icarus.daysToNextEvent("2027-03-01", chart.events)).toBe(12);
    expect(icarus.daysToNextEvent("2027-03-20", chart.events)).toBeNull();
    expect([0, 5, 7, 12, 14].map(icarus.inWords)).toEqual(["today", "5 days", "1 week", "1 week 5 days", "2 weeks"]);
  });

  it("sorts t42.2 before t42.10", () => {
    const sorted = [{ number: "42.10" }, { number: "42.2" }, { number: "5" }, { number: "42" }].sort(icarus.byNumber);
    expect(sorted.map((t) => t.number)).toEqual(["5", "42", "42.2", "42.10"]);
  });
});

describe("the Log", () => {
  const history = (id: string, recordId: string, action: string, at: string, recordKind: "task" | "project" = "task") =>
    ({ _id: id, recordKind, recordId, actorId: "m1", actorName: "Hedy", actorIsAgent: false, action, summary: "", at });
  const t = task({ number: "3", title: "CAD" });

  it("says what a save did", () => {
    const base = { ...t, status: "not-started" as const };
    expect(icarus.changesBetween(base, { ...base, status: "in-progress" })).toEqual(["started"]);
    expect(icarus.changesBetween({ ...base, status: "in-progress" }, { ...base, status: "done", title: "CAD v2" })).toEqual(["marked done", "edited title"]);
    expect(icarus.changesBetween({ ...base, status: "done" }, { ...base, status: "in-progress" })).toEqual(["reopened"]);
    expect(icarus.changesBetween(base, { ...base, description: "x", dueDate: "2027-02-01" })).toEqual(["edited description", "edited"]);
    expect(icarus.changesBetween(base, { ...base, status: "cancelled" })).toEqual(["cancelled"]);
  });

  it("lists history and comments newest first, and counts the days a task took", () => {
    const rows = icarus.buildLog({
      history: [history("h1", t._id, "started", "2027-01-10T10:00:00Z"), history("h2", t._id, "marked done", "2027-01-19T10:00:00Z"), history("h3", "p1", "created", "2027-01-05T10:00:00Z", "project"), history("h4", t._id, "edited description", "2027-01-12T10:00:00Z")],
      comments: [{ _id: "c1", taskId: t._id, authorId: "m2", authorName: "Ada", body: "hi", at: "2027-01-15T10:00:00Z" }],
      tasks: [t],
    });
    expect(rows.map((r) => r.label)).toEqual(["Done", "Comment added", "Edited description", "Started", "Project created"]);
    expect(rows[0]).toMatchObject({ kind: "done", days: 9 });
    expect(rows[1]).toMatchObject({ kind: "comment", actorName: "Ada" });
    expect(rows.at(-1)).toMatchObject({ recordKind: "project" });
  });

  it("groups by day", () => {
    const now = new Date(2027, 0, 15, 12);
    expect(icarus.dayGroup(new Date(2027, 0, 15, 8).toISOString(), now)).toBe("Today · Fri Jan 15");
    expect(icarus.dayGroup(new Date(2027, 0, 14, 8).toISOString(), now)).toBe("Yesterday · Thu Jan 14");
    expect(icarus.dayGroup(new Date(2027, 0, 11, 8).toISOString(), now)).toBe("Earlier this week");
    expect(icarus.dayGroup(new Date(2026, 10, 3, 8).toISOString(), now)).toBe("November 2026");
  });
});

describe("templates", () => {
  it("lays the built-in season template onto real dates", () => {
    const plan = icarus.previewTemplate(icarus.BUILT_IN_TEMPLATES[0], season);
    expect(plan.tasks.find((t) => t.key === "swerve")).toMatchObject({ startDate: "2027-01-10", dueDate: "2027-01-19", subteams: ["Programming"] });
    expect(plan.milestones[0]).toEqual({ name: "Kickoff", subteams: [], date: "2027-01-09" });
    // Every subtask's parent comes earlier in the list, which startSeasonFromTemplate relies on.
    for (const template of icarus.BUILT_IN_TEMPLATES) {
      template.tasks.forEach((t, i) => t.parentKey && expect(template.tasks.findIndex((p) => p.key === t.parentKey)).toBeLessThan(i));
    }
  });

  it("turns a season back into a template that gives the same dates", () => {
    const tasks = [
      task({ number: "1", title: "Early", startDate: "2027-01-10", dueDate: "2027-01-13" }),
      task({ number: "1.1", parentId: "id-1", title: "Sub", startDate: "2027-01-10", dueDate: "2027-01-11" }),
      task({ number: "2", title: "Before the last event", startDate: "2027-04-20", dueDate: "2027-04-30" }),
    ];
    const template = icarus.seasonToTemplate(season, tasks, []);
    expect(template.tasks[1]).toMatchObject({ key: "t1.1", parentKey: "t1" });
    expect(template.tasks[2].due).toEqual({ anchor: "end", offsetDays: -1 });
    const again = icarus.previewTemplate(template, season);
    expect(again.tasks.map((t) => [t.startDate, t.dueDate])).toEqual(tasks.map((t) => [t.startDate, t.dueDate]));
    // On a season that ends a week later, late tasks move with the end and early ones stay with the start.
    const later = icarus.previewTemplate(template, { ...season, endDate: "2027-05-08" });
    expect(later.tasks.map((t) => t.dueDate)).toEqual(["2027-01-13", "2027-01-11", "2027-05-07"]);
  });
});

describe("Icarus in demo mode", () => {
  let me: Me;
  beforeEach(async () => {
    ops.resetMock();
    const viewer = await ops.getViewer();
    if (viewer.kind !== "member") throw new Error("expected the demo lead");
    me = viewer.me;
  });

  it("numbers new tasks and subtasks, and logs them", async () => {
    const { tasks, seasons } = await icarus.loadAll();
    const top = Math.max(...tasks.filter((t) => !t.parentId).map((t) => Number(t.number)));
    const created = await icarus.saveTask({ ...icarus.emptyTask(seasons[0]._id), title: "Wire the elevator" }, me, tasks);
    expect(created.number).toBe(String(top + 1));
    const all = [...tasks, created];
    const sub1 = await icarus.saveTask({ ...icarus.emptyTask(seasons[0]._id, created._id), title: "Crimp connectors" }, me, all);
    const sub2 = await icarus.saveTask({ ...icarus.emptyTask(seasons[0]._id, created._id), title: "Label wires" }, me, [...all, sub1]);
    expect([icarus.taskLabel(sub1), icarus.taskLabel(sub2)]).toEqual([`t${top + 1}.1`, `t${top + 1}.2`]);
    expect(await ops.listHistory({ kind: "task", id: created._id })).toMatchObject([{ action: "created", actorName: "Demo Lead" }]);
    await expect(icarus.removeTask(created, [...all, sub1, sub2])).rejects.toThrow(/subtasks first/);
    await expect(icarus.saveTask({ ...created, startDate: "2027-02-02", dueDate: "2027-02-01" }, me, all)).rejects.toThrow(/before the start/);
  });

  it("starts a season from a template", async () => {
    const created = await icarus.savePlanning("season", { name: "2028 Competition", startDate: "2028-01-08", endDate: "2028-04-29", eventIds: [] });
    const count = await icarus.startSeasonFromTemplate(icarus.BUILT_IN_TEMPLATES[0], created, me);
    const { tasks, milestones } = await icarus.loadAll();
    const mine = tasks.filter((t) => t.seasonId === created._id);
    expect(mine).toHaveLength(count);
    expect(new Set(mine.map((t) => t.number)).size).toBe(count); // no two tasks share a number
    const cad = mine.find((t) => t.title === "CAD the robot")!;
    expect(mine.filter((t) => t.parentId === cad._id).map((t) => t.number)).toEqual([`${cad.number}.1`, `${cad.number}.2`]);
    expect(milestones.filter((m) => m.seasonId === created._id).map((m) => m.name)).toContain("Kickoff");
  });

  it("exports tasks in the sheet's column order", async () => {
    const { tasks } = await icarus.loadAll();
    const rows = icarus.tasksToSheetRows(tasks.slice(0, 1), await ops.listPeople());
    expect(rows[0]).toEqual(["TASK", "OWNER(S)", "NOTES", "STATUS", "START", "DUE"]);
    expect(rows[1][0]).toMatch(/^t1 /);
  });
});

// The planning-record rules, checked against both backends with the same steps (like bom-rules.test.ts).
describe.each([
  ["ops-api (Icarus.gs)", () => {
    const script = makeOps({
      "tok-lead-0123456789abcdef": { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] },
      "tok-member-0123456789abcdef": { id: "m-member", status: "APPROVED", badges: ["b-team"] },
    });
    return async (role: string, action: string, args: object) => script.post({ action, token: `tok-${role}-0123456789abcdef`, ...args });
  }],
  ["demo (icarus/mock.ts)", () => {
    ops.resetMock();
    return (role: string, action: string, args: object) => mockTransport({ action, token: `mock:${role}`, ...args });
  }],
])("planning records: %s", (_name, make) => {
  it("lets only leads save and remove them, and checks their fields", async () => {
    const send = make();
    const milestone = { name: "Design review", date: "2027-01-23", subteams: ["Design"], seasonId: "s1" };
    expect(await send("member", "saveIcarusRecord", { kind: "milestone", record: milestone })).toMatchObject({ ok: false, error: "forbidden" });
    const saved = await send("lead", "saveIcarusRecord", { kind: "milestone", record: { ...milestone, sneaky: "extra field" } });
    expect(saved).toMatchObject({ ok: true, record: { name: "Design review", subteams: ["Design"], eventId: "" } });
    expect(saved.record).not.toHaveProperty("sneaky");

    const bad = (record: object, kind = "milestone") => send("lead", "saveIcarusRecord", { kind, record });
    expect(await bad({ ...milestone, date: "January 23" })).toMatchObject({ ok: false, error: "bad-request" });
    expect(await bad({ ...milestone, subteams: ["Lead"] })).toMatchObject({ ok: false, error: "bad-request" });
    expect(await bad({ name: "Backwards", startDate: "2027-05-01", endDate: "2027-01-09", eventIds: [] }, "season")).toMatchObject({ ok: false, error: "bad-request" });
    expect(await bad(milestone, "task")).toMatchObject({ ok: false, error: "bad-request" });

    expect(await send("member", "removeIcarusRecord", { kind: "milestone", id: saved.record._id })).toMatchObject({ ok: false, error: "forbidden" });
    expect(await send("lead", "removeIcarusRecord", { kind: "milestone", id: saved.record._id })).toMatchObject({ ok: true });
  });
});

describe.each([
  ["ops-api", () => {
    const script = makeOps({ "tok-lead-0123456789abcdef": { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] } });
    return async (action: string, args: object) => script.post({ action, token: "tok-lead-0123456789abcdef", ...args });
  }],
  ["demo", () => {
    ops.resetMock();
    // In the demo the page reads and writes tasks through the store, not through listRecords and saveRecord.
    return async (action: string, args: Record<string, unknown>) => {
      if (action === "listRecords") return { ok: true, items: await ops.store().list(String(args.collection)) };
      if (action === "saveRecord") return { ok: true, item: await ops.store().save(String(args.collection), args.item as never) };
      return mockTransport({ action, token: "mock:lead", ...args });
    };
  }],
])("seasons: %s", (_name, make) => {
  it("keeps one current season, checks the repository, and deletes a season with everything in it", async () => {
    const send = make();
    const save = (record: object, kind = "season") => send("saveIcarusRecord", { kind, record });
    const a = (await save({ name: "A", startDate: "2027-01-01", endDate: "2027-05-01", eventIds: [], current: true })).record;
    const event = (await save({ code: "x", displayName: "Only here", startDate: "2027-03-01", endDate: "2027-03-02" }, "event")).record;
    const b = (await save({ name: "B", startDate: "2028-01-01", endDate: "2028-05-01", eventIds: [event._id], current: true, githubRepo: "Team-6220/robot-2028" })).record;
    const seasons = async () => (await send("listRecords", { collection: "icarus_seasons" })).items ?? [];
    expect((await seasons()).filter((x: { current?: boolean }) => x.current).map((x: { name: string }) => x.name)).toEqual(["B"]);
    expect(b.githubRepo).toBe("Team-6220/robot-2028");
    expect(await save({ name: "C", startDate: "2029-01-01", endDate: "2029-05-01", eventIds: [], githubRepo: "other-org/x" })).toMatchObject({ ok: false, error: "bad-request" });

    const milestone = (await save({ name: "Review", date: "2028-02-01", subteams: [], seasonId: b._id }, "milestone")).record;
    const task = (await send("saveRecord", { collection: "icarus_tasks", item: { title: "T", number: "900", seasonId: b._id, subteams: [], ownerIds: [], blockedBy: [], related: [], needs: [], status: "not-started", startDate: "", dueDate: "", notes: "", description: "", parentId: "", projectId: "", createdBy: "x" } })).item;
    expect(await send("removeIcarusRecord", { kind: "season", id: b._id })).toMatchObject({ ok: true });
    const left = async (collection: string) => ((await send("listRecords", { collection })).items ?? []).map((i: { _id: string }) => i._id);
    expect(await left("icarus_tasks")).not.toContain(task._id);
    expect(await left("icarus_milestones")).not.toContain(milestone._id);
    expect(await left("icarus_events")).not.toContain(event._id); // used by no other season
    expect(await left("icarus_seasons")).toContain(a._id);
  });
});

describe("subtask depth", () => {
  it("stops at two levels (t1.2.3)", () => {
    expect(["1", "1.2", "1.2.3"].map((number) => icarus.canHaveSubtask({ number }))).toEqual([true, true, false]);
  });
});

describe("links to the other apps", () => {
  it("works out what is missing for a task", () => {
    const need = { itemId: "PT-1", name: "NEO Vortex", quantity: 4 };
    expect(icarus.shortfall(need, 10)).toBe(0);
    expect(icarus.shortfall(need, 1)).toBe(3);
    expect(icarus.shortfall(need, undefined)).toBe(4); // the part is no longer in Inventory
  });

  it("counts what needs a person, for the dashboard", async () => {
    ops.resetMock();
    const viewer = await ops.getViewer();
    if (viewer.kind !== "member") throw new Error("expected the demo lead");
    const tasks = await icarus.needsMe(viewer.me, icarus.today());
    expect(tasks.open).toBeGreaterThan(0);
    expect(tasks.overdue).toBeLessThanOrEqual(tasks.open);
  });
});

describe("relations and comments, like GitHub issues", () => {
  const t = (number: string, over: Partial<Task> = {}): Task => ({ ...icarus.emptyTask("s1"), _id: `id-${number}`, number, title: `Task ${number}`, ...over }) as Task;

  it("shows every relation from both sides", () => {
    const a = t("1", { blockedBy: ["id-2"], related: ["id-3"] });
    const b = t("2");
    const c = t("3");
    const d = t("4", { blockedBy: ["id-1"], related: ["id-1"] });
    const all = [a, b, c, d];
    const summary = (task: Task) => icarus.relationsOf(task, all).map((r) => `${r.type} ${r.task.number}`).sort();
    expect(summary(a)).toEqual(["blocks 4", "needs 2", "related 3", "related 4"]);
    expect(summary(b)).toEqual(["blocks 1"]);
    expect(summary(c)).toEqual(["related 1"]);
  });

  it("keeps a conversation on a task, oldest first", async () => {
    ops.resetMock();
    const viewer = await ops.getViewer();
    if (viewer.kind !== "member") throw new Error("expected the demo lead");
    const [task] = (await icarus.loadAll()).tasks;
    await icarus.addComment(task, "Started on this", viewer.me);
    await icarus.addComment(task, "Done with the first half", viewer.me);
    await expect(icarus.addComment(task, "   ", viewer.me)).rejects.toThrow(/Write something/);
    expect((await icarus.listComments(task._id)).map((c) => [c.authorName, c.body])).toEqual([
      ["Demo Lead", "Started on this"],
      ["Demo Lead", "Done with the first half"],
    ]);
  });
});

describe("GitHub in demo mode", () => {
  beforeEach(() => ops.resetMock());

  it("reads only Team-6220 repository links", () => {
    expect(ops.teamRepoFrom("https://github.com/Team-6220/robot-2027/")).toBe("Team-6220/robot-2027");
    expect(ops.teamRepoFrom("team-6220/scouting.git")).toBe("Team-6220/scouting");
    expect(ops.teamRepoFrom("https://github.com/someone/robot")).toBeNull();
    expect(ops.teamRepoFrom("Team-6220/a/b")).toBeNull();
  });

  it("creates an issue only for a task in a connected project, once", async () => {
    const me = await demoMe();
    const [project] = await ops.listProjects();
    const task = await icarus.saveTask({ ...icarus.emptyTask("", ""), title: "Wire the CANivore" }, me, []);
    await expect(icarus.createGithubIssue(task._id)).rejects.toMatchObject({ code: "bad-request" });
    await ops.saveProject({ ...project, githubRepo: "Team-6220/robot-2027" });
    await icarus.saveTask({ ...task, projectId: project._id }, me, []);
    const linked = await icarus.createGithubIssue(task._id);
    expect(linked.githubIssue).toMatchObject({ repo: "Team-6220/robot-2027", url: expect.stringContaining("github.com/Team-6220/robot-2027/issues/") });
    await expect(icarus.createGithubIssue(task._id)).rejects.toMatchObject({ code: "conflict" });
    expect(await icarus.syncGithubNow()).toEqual({ repos: 1, pulled: 0, pushed: 0 });
  });

  it("saves a member's GitHub username", async () => {
    const me = await demoMe();
    expect((await ops.setGithubLogin("@Octo-Lead")).githubLogin).toBe("Octo-Lead");
    expect((await ops.listPeople()).find((p) => p.memberId === me.id)?.githubLogin).toBe("Octo-Lead");
    await expect(ops.setGithubLogin("not valid!")).rejects.toMatchObject({ code: "bad-request" });
  });
});

async function demoMe(): Promise<Me> {
  const viewer = await ops.getViewer();
  if (viewer.kind !== "member") throw new Error("Demo should sign in as a member.");
  return viewer.me;
}
