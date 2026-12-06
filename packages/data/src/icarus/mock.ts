// Demo backend for Icarus: made-up data, and the same rules for planning records as
// backend/apps-script/ops-api/Icarus.gs. Change both together.
import { mockActions, mockWantedSubteams, seedMock, type MockDb } from "../ops/mock";
import { OpsError, type Draft } from "../ops/types";
import { addDays, isDate } from "./dates";
import { BUILT_IN_TEMPLATES, previewTemplate } from "./templates";
import type { Milestone, Season, Task, TeamEvent } from "./types";

/** For each kind: its collection, and its fields with the type each must have (as in Icarus.gs). */
const KINDS: Record<string, { collection: string; fields: Record<string, string> }> = {
  milestone: { collection: "icarus_milestones", fields: { name: "text", date: "date", subteams: "subteams", seasonId: "text?", eventId: "text?" } },
  event: {
    collection: "icarus_events",
    fields: { code: "text", displayName: "text", officialName: "text?", startDate: "date", endDate: "date", location: "text?", source: "text?" },
  },
  season: { collection: "icarus_seasons", fields: { name: "text", startDate: "date", endDate: "date", eventIds: "list", current: "bool", githubRepo: "repo" } },
  template: { collection: "icarus_templates", fields: { name: "text", tasks: "list", milestones: "list" } },
};

function kindOf(name: unknown) {
  const kind = typeof name === "string" && Object.hasOwn(KINDS, name) ? KINDS[name] : null;
  if (!kind) throw new OpsError("bad-request", "Unknown kind of record.");
  return kind;
}

function field(type: string, value: unknown, name: string): unknown {
  const optional = type.endsWith("?");
  const base = optional ? type.slice(0, -1) : type;
  if (base === "subteams") return mockWantedSubteams(value);
  if (base === "list") return Array.isArray(value) ? value : [];
  if (base === "bool") return value === true;
  if (base === "repo") {
    const repo = typeof value === "string" ? value.trim() : "";
    if (repo && !/^Team-6220\/[A-Za-z0-9._-]+$/.test(repo)) throw new OpsError("bad-request", "Only repositories in the Team-6220 organization can be linked, like Team-6220/robot-2027.");
    return repo;
  }
  const s = typeof value === "string" ? value.trim() : "";
  if (!s && !optional) throw new OpsError("bad-request", `Missing ${name}.`);
  if (base === "date" && !isDate(s)) throw new OpsError("bad-request", `${name} must be a date (yyyy-mm-dd).`);
  return s;
}

function existing(db: MockDb, collection: string, id: unknown, what: string) {
  const row = db.rows(collection).find((r) => r._id === id);
  if (!row) throw new OpsError("bad-request", `That ${what} doesn't exist any more. Reload the page.`);
  return row;
}

/** Made-up events standing in for The Blue Alliance in demo mode (codes start with "demo" so they can't be confused). */
function demoTbaEvents(year: number): Draft<TeamEvent>[] {
  return [
    { code: `${year}demosd`, officialName: "San Diego Regional (demo)", displayName: "San Diego Regional (demo)", startDate: `${year}-03-04`, endDate: `${year}-03-07`, location: "Del Mar, CA", source: "tba" },
    { code: `${year}demola`, officialName: "Los Angeles Regional (demo)", displayName: "Los Angeles Regional (demo)", startDate: `${year}-03-25`, endDate: `${year}-03-28`, location: "Los Angeles, CA", source: "tba" },
  ];
}

mockActions({
  uploadTaskFile: {
    who: "team",
    run: (request) => {
      const name = String(request.name ?? "file");
      if (!/\.(pdf|png|jpg|jpeg|gif|webp|txt|md|csv|xlsx|docx|zip|stl|step|stp|dxf|svg|3mf|c2d|nc|gcode)$/i.test(name)) throw new OpsError("bad-request", "That kind of file can't be attached. Pictures, PDFs, text, spreadsheets, documents and zip files can.");
      return { file: { name, url: `drive:demo-${name}` } };
    },
  },
  getTaskFile: {
    who: "viewer",
    run: (request, _actor, db) => {
      const task = db.rows<Task>("icarus_tasks").find((t) => t._id === request.taskId);
      const on = [task, ...db.rows<{ _id: string; taskId: string; files?: { name: string; url: string }[] }>("icarus_comments").filter((c) => c.taskId === request.taskId)].flatMap((r) => r?.files ?? []);
      const file = on.find((f) => f.url === request.url);
      if (!file) throw new OpsError("bad-request", "That file isn't on this task.");
      return { name: file.name, mime: "text/plain", data: btoa(`Demo file: ${file.name}`) };
    },
  },
  lookupEvent: {
    who: "team",
    run: (request) => {
      const code = String(request.code ?? "").trim().toLowerCase();
      if (!/^\d{4}[a-z0-9]+$/.test(code)) throw new OpsError("bad-request", "Event codes look like 2027casd: the year, then the event's short code.");
      const event = demoTbaEvents(Number(code.slice(0, 4))).find((e) => e.code === code);
      if (!event) throw new OpsError("bad-request", `The Blue Alliance has no event called ${code}. (Demo: try ${code.slice(0, 4)}demosd.)`);
      return { event };
    },
  },
  // The same summary the real server gives Apollo, worked out from the demo data.
  needsAttention: {
    who: "viewer",
    run: (_request, _actor, db) => {
      const today = new Date().toLocaleDateString("en-CA");
      const tasks = db.rows<Task>("icarus_tasks");
      const open = (t: Task) => t.status === "not-started" || t.status === "in-progress";
      const brief = (t: Task) => ({ _id: t._id, number: t.number, title: t.title, dueDate: t.dueDate, ownerIds: t.ownerIds });
      const lines = db.rows<Record<string, unknown> & { _id: string }>("bom_lines");
      return {
        overdueTasks: tasks.filter((t) => open(t) && t.dueDate && t.dueDate < today).map(brief),
        blockedTasks: tasks.filter((t) => open(t) && t.blockedBy.some((id) => tasks.some((o) => o._id === id && open(o)))).map(brief),
        linesWaitingForSignatures: lines.filter((l) => !l.orderedAt && (l.signatures as unknown[]).length < 2).map((l) => ({ _id: l._id, name: l.name })),
        orderedNotReceived: lines.filter((l) => l.orderedAt && Number(l.receivedQty) < Number(l.quantity)).map((l) => ({ _id: l._id, name: l.name })),
        partsPendingSetup: db.rows<Record<string, unknown> & { _id: string }>("production_parts").filter((p) => p.status === "pending-setup").map((p) => ({ _id: p._id, number: p.number, partName: p.partName })),
      };
    },
  },
  // Demo GitHub: a few made-up issues for any Team-6220 repository.
  listGithubIssues: {
    who: "team",
    run: (request) => {
      if (!/^Team-6220\/[A-Za-z0-9._-]+$/.test(String(request.repo ?? ""))) throw new OpsError("bad-request", "Only repositories in the Team-6220 organization can be read, like Team-6220/robot-2027.");
      return { issues: [{ number: 229, title: "Kanban board", state: "open" }, { number: 231, title: "Gantt chart", state: "open" }, { number: 148, title: "Apollo", state: "open" }, { number: 41, title: "Wire the climber", state: "closed" }] };
    },
  },
  // Demo GitHub: links an issue number you give it, without calling GitHub.
  linkGithubIssue: {
    who: "team",
    run: (request, _actor, db) => {
      const task = existing(db, "icarus_tasks", request.taskId, "task") as Task;
      if (task.githubIssue) throw new OpsError("conflict", "This task already has a GitHub issue.");
      const project = db.rows<{ _id: string; githubRepo: string }>("ops_projects").find((p) => p._id === task.projectId);
      if (!project || !/^Team-6220\/[A-Za-z0-9._-]+$/.test(project.githubRepo)) {
        throw new OpsError("bad-request", "Put the task in a project that is connected to a GitHub repository first.");
      }
      const number = Math.floor(Number(request.number));
      if (!(number >= 1)) throw new OpsError("bad-request", "Give the issue's number.");
      const taken = db.rows<Task>("icarus_tasks").find((t) => t.githubIssue?.repo === project.githubRepo && t.githubIssue.number === number);
      if (taken) throw new OpsError("conflict", `That issue is already linked to t${taken.number}.`);
      const now = new Date().toISOString();
      const saved: Task = { ...task, updatedAt: now, githubIssue: { repo: project.githubRepo, number, url: `https://github.com/${project.githubRepo}/issues/${number}`, updatedAt: now, syncedAt: now, closed: false } };
      db.save("icarus_tasks", saved);
      return { task: saved };
    },
  },
  // Demo GitHub: links a made-up issue number and never calls GitHub.
  createGithubIssue: {
    who: "team",
    run: (request, _actor, db) => {
      const task = existing(db, "icarus_tasks", request.taskId, "task") as Task;
      if (task.githubIssue) throw new OpsError("conflict", "This task already has a GitHub issue.");
      const project = db.rows<{ _id: string; githubRepo: string }>("ops_projects").find((p) => p._id === task.projectId);
      if (!project || !/^Team-6220\/[A-Za-z0-9._-]+$/.test(project.githubRepo)) {
        throw new OpsError("bad-request", "Put the task in a project that is connected to a GitHub repository first.");
      }
      const number = 100 + db.rows<Task>("icarus_tasks").filter((t) => t.githubIssue?.repo === project.githubRepo).length;
      const now = new Date().toISOString();
      const saved: Task = {
        ...task,
        updatedAt: now,
        githubIssue: { repo: project.githubRepo, number, url: `https://github.com/${project.githubRepo}/issues/${number}`, updatedAt: now, syncedAt: now, closed: false },
      };
      db.save("icarus_tasks", saved);
      return { task: saved };
    },
  },
  syncGithubNow: {
    who: "team",
    run: (_request, _actor, db) => ({
      repos: db.rows<{ _id: string; githubRepo: string }>("ops_projects").filter((p) => p.githubRepo.startsWith("Team-6220/")).length,
      pulled: 0,
      pushed: 0,
    }),
  },
  listTeamEvents: { who: "team", run: (request) => ({ events: demoTbaEvents(Math.floor(Number(request.year))) }) },
  saveIcarusRecord: {
    who: "lead",
    run: (request, actor, db) => {
      const kind = kindOf(request.kind);
      const input = (request.record ?? {}) as Record<string, unknown>;
      const old = input._id ? existing(db, kind.collection, input._id, String(request.kind)) : null;
      const record: Record<string, unknown> = old ? { _id: old._id } : {};
      for (const [name, type] of Object.entries(kind.fields)) record[name] = field(type, input[name], name);
      if (record.startDate && record.endDate && String(record.endDate) < String(record.startDate)) {
        throw new OpsError("bad-request", "The end date is before the start date.");
      }
      const saved = db.save(kind.collection, record);
      if (request.kind === "season" && saved.current) for (const other of db.rows<{ _id: string; current?: boolean }>("icarus_seasons")) if (other._id !== saved._id && other.current) db.save("icarus_seasons", { ...other, current: false });
      db.writeHistory(actor, { kind: String(request.kind), id: saved._id }, old ? "updated" : "created", String(saved.name ?? saved.displayName ?? ""));
      return { record: saved };
    },
  },
  removeIcarusRecord: {
    who: "lead",
    run: (request, actor, db) => {
      const kind = kindOf(request.kind);
      const record = existing(db, kind.collection, request.id, String(request.kind));
      if (request.kind === "season") {
        const tasks = db.rows<Task>("icarus_tasks").filter((t) => t.seasonId === record._id);
        const taskIds = new Set(tasks.map((t) => t._id));
        for (const c of db.rows<{ _id: string; taskId: string }>("icarus_comments")) if (taskIds.has(c.taskId)) db.remove("icarus_comments", c._id);
        for (const t of tasks) db.remove("icarus_tasks", t._id);
        for (const m of db.rows<Milestone>("icarus_milestones")) if (m.seasonId === record._id) db.remove("icarus_milestones", m._id);
        const others = db.rows<Season>("icarus_seasons").filter((x) => x._id !== record._id);
        for (const eventId of (record as unknown as Season).eventIds ?? []) if (!others.some((o) => o.eventIds.includes(eventId))) db.remove("icarus_events", eventId);
      }
      db.remove(kind.collection, record._id);
      db.writeHistory(actor, { kind: String(request.kind), id: record._id }, "removed", String(record.name ?? record.displayName ?? ""));
      return {};
    },
  },
});

// ----- made-up starting data: a season that is under way today, so the chart has something to show -----

seedMock((db) => {
  // The demo season starts three weeks before today, so "today", overdue and upcoming all appear.
  const now = new Date().toLocaleDateString("en-CA");
  const startDate = addDays(now, -21);
  const events = [
    db.save<TeamEvent>("icarus_events", {
      code: "demo-showdown", displayName: "SoCal Showdown", officialName: "", startDate: addDays(startDate, 42),
      endDate: addDays(startDate, 43), location: "", source: "manual",
    }),
    db.save<TeamEvent>("icarus_events", {
      code: "demo-blitz", displayName: "Beach Blitz", officialName: "", startDate: addDays(startDate, 63),
      endDate: addDays(startDate, 64), location: "", source: "manual",
    }),
  ];
  const season = db.save<Season>("icarus_seasons", {
    name: "Demo Competition Season", startDate, endDate: addDays(startDate, 112), eventIds: events.map((e) => e._id),
  });

  const plan = previewTemplate(BUILT_IN_TEMPLATES[0], season);
  const owners: Record<string, string[]> = {
    Programming: ["demo-member", "p-ada"], Design: ["demo-lead", "p-hedy"], Manufacturing: ["p-hedy"], Electrical: ["p-nikola"],
    Operations: ["p-katherine"],
  };
  const ids = new Map<string, string>();
  const childCount = new Map<string, number>();
  for (const t of plan.tasks) {
    const parent = db.rows<Task>("icarus_tasks").find((row) => row._id === ids.get(t.parentKey));
    let number: string;
    if (parent) {
      childCount.set(parent._id, (childCount.get(parent._id) ?? 0) + 1);
      number = `${parent.number}.${childCount.get(parent._id)}`;
    } else number = String(db.takeNumber("task"));
    const status = t.dueDate < addDays(now, -3) ? "done" : t.startDate <= now ? "in-progress" : "not-started";
    const saved = db.save<Task>("icarus_tasks", {
      number, parentId: parent?._id ?? "", title: t.title, description: "", projectId: "", subteams: t.subteams,
      ownerIds: owners[t.subteams[0]] ?? ["demo-lead"], status, startDate: t.startDate, dueDate: t.dueDate, notes: "",
      seasonId: season._id, blockedBy: [], related: [], needs: [], createdBy: "demo-lead",
    });
    ids.set(t.key, saved._id);
  }
  // One dependency and one task with no dates, so those parts of the screen have an example.
  const row = (key: string) => db.rows<Task>("icarus_tasks").find((t) => t._id === ids.get(key))!;
  row("build").blockedBy = [ids.get("cad")!];
  db.save<Task>("icarus_tasks", {
    number: String(db.takeNumber("task")), parentId: "", title: "Decide on a team shirt design", description: "", projectId: "",
    subteams: ["Operations"], ownerIds: [], status: "not-started", startDate: "", dueDate: "", notes: "", seasonId: season._id,
    blockedBy: [], related: [], needs: [], createdBy: "demo-lead",
  });
  for (const m of plan.milestones) {
    db.save<Milestone>("icarus_milestones", { name: m.name, date: m.date, subteams: m.subteams, seasonId: season._id, eventId: "" });
  }

  // Super Pit is a project in two subteams, with a task in each, so the chart shows a project box under both.
  const pit = db.rows<{ _id: string; name: string }>("ops_projects").find((p) => p.name === "Super Pit");
  if (pit) {
    Object.assign(pit, { subteams: ["Design", "Operations"], startDate: addDays(now, 2), endDate: addDays(now, 20) });
    const pitTask = (title: string, subteam: string, owner: string, from: number, to: number) =>
      db.save<Task>("icarus_tasks", {
        number: String(db.takeNumber("task")), parentId: "", title, description: "", projectId: pit._id, subteams: [subteam], ownerIds: [owner],
        status: "not-started", startDate: addDays(now, from), dueDate: addDays(now, to), notes: "", seasonId: season._id, blockedBy: [],
        related: [], needs: [], labels: ["pit"], createdBy: "demo-lead",
      });
    pitTask("Pit layout", "Design", "p-hedy", 2, 9);
    pitTask("Pit banners", "Operations", "p-katherine", 11, 16);
  }
  // Some history and a comment, so the Log has days to show.
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3600 * 1000).toISOString();
  const history = (key: string, actor: [string, string], action: string, hours: number) => {
    const t = db.rows<Task>("icarus_tasks").find((row) => row._id === ids.get(key))!;
    db.save("ops_history", { recordKind: "task", recordId: t._id, actorId: actor[0], actorName: actor[1], actorIsAgent: false, action, summary: `t${t.number} ${t.title}`, at: hoursAgo(hours) });
    return t;
  };
  history("cad-drive", ["p-hedy", "Hedy Lamarr"], "started", 24 * 9);
  history("cad-drive", ["p-hedy", "Hedy Lamarr"], "marked done", 3);
  history("cad", ["p-hedy", "Hedy Lamarr"], "edited description", 5);
  history("swerve", ["demo-member", "Demo Member"], "reopened", 6);
  history("wire", ["p-nikola", "Nikola Tesla"], "started", 30);
  history("pit", ["p-katherine", "Katherine Johnson"], "edited title", 33);
  history("awards", ["demo-lead", "Demo Lead"], "cancelled", 40);
  history("auto", ["p-ada", "Ada Lovelace"], "edited", 60);
  const cad = db.rows<Task>("icarus_tasks").find((row) => row._id === ids.get("cad"))!;
  db.save("icarus_comments", { taskId: cad._id, authorId: "p-nikola", authorName: "Nikola Tesla", body: "Pit layout t14 is in p3, and this task (t3) is part of the season.", at: hoursAgo(4) });
  // A couple of tags, so the Board's "group by label" and the Tasks table have something to show.
  for (const [key, labels] of [["cad", ["cad", "high priority"]], ["swerve", ["code"]]] as const) db.rows<Task>("icarus_tasks").find((t) => t._id === ids.get(key))!.labels = [...labels];
});
