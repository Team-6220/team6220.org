// icarus: the functions /apps/icarus uses. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Icarus.
//
//   import { icarus } from "@team6220/data";
//   const data = await icarus.loadAll();                     // tasks, milestones, events, seasons, templates
//   const chart = icarus.buildGantt({ season, ...data, subteams, today: icarus.today() });
//   await icarus.saveTask({ title: "Wire the elevator", ... }, me);   // gets the next t-number
//
// Tasks are written straight to Wix by members (like Inventory items). Milestones, events, seasons and
// templates can only be changed by a Lead, through the ops API (backend/apps-script/ops-api/Icarus.gs).
import "./mock"; // registers the demo data and demo rules (only used in demo mode)
import { callOps, logHistory, nextNumber, store } from "../ops";
import type { Draft, Me, Person } from "../ops/types";
import type { FileLink } from "../production/types";
import { byNumber, STATUS_LABELS } from "./gantt";
import type { FileTask } from "./exchange";
import { previewTemplate } from "./templates";
import type { MaterialNeed, Milestone, PlanningRecords, Season, Task, TaskComment, TeamEvent, Template } from "./types";

export interface IcarusData {
  tasks: Task[];
  milestones: Milestone[];
  events: TeamEvent[];
  seasons: Season[];
  templates: Template[];
}

/** Everything Icarus shows, read in one go. */
export async function loadAll(): Promise<IcarusData> {
  const s = store();
  const [tasks, milestones, events, seasons, templates] = await Promise.all([
    s.list<Task>("icarus_tasks"),
    s.list<Milestone>("icarus_milestones"),
    s.list<TeamEvent>("icarus_events"),
    s.list<Season>("icarus_seasons"),
    s.list<Template>("icarus_templates"),
  ]);
  return {
    tasks: tasks.sort(byNumber),
    milestones: milestones.sort((a, b) => a.date.localeCompare(b.date)),
    events: events.sort((a, b) => a.startDate.localeCompare(b.startDate)),
    seasons: seasons.sort((a, b) => b.startDate.localeCompare(a.startDate)),
    templates,
  };
}

// ----- tasks -----

/** "t42", "t42.1" */
export function taskLabel(task: Pick<Task, "number">): string {
  return `t${task.number}`;
}

/** Subtasks go two levels deep: t1, t1.2, t1.2.3 and no further. */
export const MAX_TASK_DEPTH = 3;
export const canHaveSubtask = (task: Pick<Task, "number">) => task.number.split(".").length < MAX_TASK_DEPTH;

/** A task with nothing filled in, for the "new task" form. */
export function emptyTask(seasonId: string, parentId = ""): Draft<Task> {
  return {
    number: "", parentId, title: "", description: "", projectId: "", subteams: [], ownerIds: [], status: "not-started",
    startDate: "", dueDate: "", notes: "", seasonId, blockedBy: [], related: [], needs: [], labels: [], files: [], createdBy: "",
  };
}

/**
 * Who may change a task: a Lead, its owners, and whoever created it. This only decides which buttons show
 * (https://github.com/Team-6220/team6220.org/wiki/Operations-Architecture, "Known limit").
 */
export function canEditTask(me: Me, task: Pick<Task, "ownerIds" | "createdBy">): boolean {
  return me.roles.lead || (me.roles.team && (task.ownerIds.includes(me.id) || task.createdBy === me.id));
}

/**
 * Create or change a task. A new task gets the next t-number from the server; a new subtask gets its parent's
 * number plus ".1", ".2", ... `allTasks` is the current list, used to find the parent and its other subtasks.
 */
export async function saveTask(task: Draft<Task>, me: Me, allTasks: Task[]): Promise<Task> {
  const title = task.title.trim();
  if (!title) throw new Error("A task needs a title.");
  if (task.startDate && task.dueDate && task.dueDate < task.startDate) throw new Error("The due date is before the start date.");
  const isNew = !task._id;
  let number = task.number;
  if (isNew) {
    const parent = allTasks.find((t) => t._id === task.parentId);
    if (parent) {
      if (!canHaveSubtask(parent)) throw new Error(`Subtasks go two levels deep at most (like t1.2.3), so ${taskLabel(parent)} can't have one.`);
      const siblings = allTasks.filter((t) => t.parentId === parent._id).map((t) => Number(t.number.split(".").pop()));
      number = `${parent.number}.${Math.max(0, ...siblings) + 1}`;
    } else number = String(await nextNumber("task"));
  }
  // updatedAt tells the GitHub sync this task changed in Icarus since it last synced.
  const saved = await store().save<Task>("icarus_tasks", { ...task, title, number, createdBy: task.createdBy || me.id, updatedAt: new Date().toISOString() });
  const summary = `${taskLabel(saved)} ${saved.title} (${STATUS_LABELS[saved.status]})`;
  const before = isNew ? undefined : allTasks.find((t) => t._id === task._id);
  for (const change of before ? changesBetween(before, saved) : ["created"]) await logHistory({ kind: "task", id: saved._id }, change, summary);
  return saved;
}

/**
 * What a save did, in the words the Log shows: "started", "marked done", "reopened", "cancelled" for a status change,
 * "edited title" and "edited description", and "edited" for anything else (dates, people, labels, project...).
 */
export function changesBetween(before: Task, after: Task): string[] {
  const open = (t: Task) => t.status === "not-started" || t.status === "in-progress";
  const changes: string[] = [];
  if (before.status !== after.status) {
    if (after.status === "done") changes.push("marked done");
    else if (after.status === "cancelled") changes.push("cancelled");
    else if (!open(before)) changes.push("reopened");
    else if (after.status === "in-progress") changes.push("started");
    else changes.push("edited");
  }
  if (before.title !== after.title) changes.push("edited title");
  if (before.description !== after.description) changes.push("edited description");
  const rest: (keyof Task)[] = ["subteams", "ownerIds", "startDate", "dueDate", "projectId", "notes", "blockedBy", "related", "needs", "labels", "files", "parentId"];
  if (rest.some((key) => JSON.stringify(before[key] ?? null) !== JSON.stringify(after[key] ?? null)) && !changes.includes("edited")) changes.push("edited");
  return changes.length ? changes : ["edited"];
}

/** Removes a task. Its subtasks have to be removed (or moved) first, so nothing is lost by accident. */
export async function removeTask(task: Task, allTasks: Task[]): Promise<void> {
  if (allTasks.some((t) => t.parentId === task._id)) throw new Error("Remove this task's subtasks first.");
  await store().remove("icarus_tasks", task._id);
  await logHistory({ kind: "task", id: task._id }, "removed", `${taskLabel(task)} ${task.title}`);
}

// ----- relations and comments -----

export type RelationType = "needs" | "blocks" | "related";
export const RELATION_LABELS: Record<RelationType, string> = {
  needs: "Needs completion of",
  blocks: "Blocks",
  related: "Related to",
};

/** Every relation of a task, including the ones stored on the OTHER task ("t7 needs this one" shows here as "Blocks t7"). */
export function relationsOf(task: Pick<Task, "_id" | "blockedBy" | "related">, allTasks: Task[]): { type: RelationType; task: Task }[] {
  const find = (id: string) => allTasks.find((t) => t._id === id);
  const out: { type: RelationType; task: Task }[] = [];
  for (const id of task.blockedBy) if (find(id)) out.push({ type: "needs", task: find(id)! });
  for (const other of allTasks) if (task._id && other.blockedBy.includes(task._id)) out.push({ type: "blocks", task: other });
  const relatedIds = new Set([...(task.related ?? []), ...allTasks.filter((t) => task._id && (t.related ?? []).includes(task._id)).map((t) => t._id)]);
  for (const id of relatedIds) if (find(id)) out.push({ type: "related", task: find(id)! });
  return out;
}

/** The comments on one task, oldest first. */
export async function listComments(taskId: string): Promise<TaskComment[]> {
  return (await store().list<TaskComment>("icarus_comments")).filter((c) => c.taskId === taskId).sort((a, b) => a.at.localeCompare(b.at));
}

export async function addComment(task: Pick<Task, "_id">, body: string, me: Me, files: FileLink[] = []): Promise<TaskComment> {
  const text = body.trim();
  if (!text && !files.length) throw new Error("Write something first.");
  return store().save<TaskComment>("icarus_comments", { taskId: task._id, authorId: me.id, authorName: me.name, body: text.slice(0, 4000), at: new Date().toISOString(), ...(files.length ? { files } : {}) });
}

/** Reads a file as base64 (without the "data:...;base64," start). */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("We couldn't read that file."));
    reader.readAsDataURL(file);
  });

/** Puts a file in the team's Drive (up to 25 MB) and returns the link a task or comment keeps. */
export async function uploadFile(file: File): Promise<FileLink> {
  if (file.size > 25 * 1024 * 1024) throw new Error("Pick a file up to 25 MB.");
  return (await callOps<{ file: FileLink }>("uploadTaskFile", { name: file.name, mime: file.type, data: await toBase64(file) })).file;
}

/** Downloads a file kept in Drive. */
export async function openFile(task: Pick<Task, "_id">, link: FileLink): Promise<void> {
  const file = await callOps<{ name: string; mime: string; data: string }>("getTaskFile", { taskId: task._id, url: link.url });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([bytes], { type: file.mime }));
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

/** How many of a needed part are missing, given what Inventory has (0 when there is enough). */
export function shortfall(need: MaterialNeed, inStock: number | undefined): number {
  return Math.max(0, need.quantity - (inStock ?? 0));
}

/** For the "Needs you" list on the dashboard: this person's open tasks, and how many are overdue. */
export async function needsMe(me: Me, todayDate: string): Promise<{ open: number; overdue: number; tasks: Task[] }> {
  const mine = (await store().list<Task>("icarus_tasks")).filter(
    (t) => t.ownerIds.includes(me.id) && (t.status === "not-started" || t.status === "in-progress"),
  );
  // Soonest due first; tasks with no date last (for Home's "Your tasks" card).
  const tasks = mine.slice().sort((a, b) => (a.dueDate || "9999").localeCompare(b.dueDate || "9999"));
  return { open: mine.length, overdue: mine.filter((t) => t.dueDate && t.dueDate < todayDate).length, tasks };
}

// ----- planning records (Leads) -----

/** Create or change a milestone, event, season or template. Checked on the server. */
export async function savePlanning<K extends keyof PlanningRecords>(kind: K, record: Draft<PlanningRecords[K]>): Promise<PlanningRecords[K]> {
  return (await callOps<{ record: PlanningRecords[K] }>("saveIcarusRecord", { kind, record })).record;
}

/** Looks an event up on The Blue Alliance by its code ("2027casd"). Nothing is saved. */
/**
 * What needs a person's attention across Icarus, BOM and Production (the summary Apollo's reminders use).
 * The website reads its own data directly; this is here so the demo and tests can call the same action.
 */
export async function needsAttention(): Promise<Record<string, unknown[]>> {
  const { ok: _ok, ...summary } = await callOps<Record<string, unknown[]> & { ok: true }>("needsAttention");
  return summary;
}

export async function lookupEvent(code: string): Promise<Draft<TeamEvent>> {
  return (await callOps<{ event: Draft<TeamEvent> }>("lookupEvent", { code })).event;
}

/** Every event the team is registered for in a year, from The Blue Alliance. Nothing is saved. */
export async function teamEvents(year: number): Promise<Draft<TeamEvent>[]> {
  return (await callOps<{ events: Draft<TeamEvent>[] }>("listTeamEvents", { year })).events;
}

// ----- GitHub (two-way issue sync runs on the server every 5 minutes) -----

/** Opens a GitHub issue for a task whose project is connected to a Team-6220 repository, and links them. */
export async function createGithubIssue(taskId: string): Promise<Task> {
  return (await callOps<{ task: Task }>("createGithubIssue", { taskId })).task;
}

/** The newest issues of a Team-6220 repository, for the "#" list in the task editor. */
export async function listGithubIssues(repo: string): Promise<{ number: number; title: string; state: string }[]> {
  return (await callOps<{ issues: { number: number; title: string; state: string }[] }>("listGithubIssues", { repo })).issues;
}

/** Links a task to an issue that already exists in its project's repository. */
export async function linkGithubIssue(taskId: string, number: number): Promise<Task> {
  return (await callOps<{ task: Task }>("linkGithubIssue", { taskId, number })).task;
}

/** Runs GitHub sync now instead of waiting for the next 5-minute run. */
export async function syncGithubNow(): Promise<{ repos: number; pulled: number; pushed: number }> {
  const { repos, pulled, pushed } = await callOps<{ repos: number; pulled: number; pushed: number }>("syncGithubNow");
  return { repos, pulled, pushed };
}

export async function removePlanning(kind: keyof PlanningRecords, id: string): Promise<void> {
  await callOps("removeIcarusRecord", { kind, id });
}

/**
 * Lays a template onto a season: creates its tasks and milestones with real dates. Call previewTemplate first
 * and show the result, so nothing is created until the lead confirms.
 */
export async function startSeasonFromTemplate(template: Pick<Template, "tasks" | "milestones">, season: Season, me: Me): Promise<number> {
  const plan = previewTemplate(template, season);
  const topLevel = plan.tasks.filter((t) => !t.parentKey);
  let number = topLevel.length ? await nextNumber("task", topLevel.length) : 0;
  const saved = new Map<string, Task>();
  const subtaskCount = new Map<string, number>();
  // Parents come before their subtasks in a template, so one pass is enough.
  for (const t of plan.tasks) {
    const parent = saved.get(t.parentKey);
    if (parent) subtaskCount.set(parent._id, (subtaskCount.get(parent._id) ?? 0) + 1);
    const task = await store().save<Task>("icarus_tasks", {
      ...emptyTask(season._id, parent?._id ?? ""),
      number: parent ? `${parent.number}.${subtaskCount.get(parent._id)}` : String(number++),
      title: t.title,
      subteams: t.subteams,
      startDate: t.startDate,
      dueDate: t.dueDate,
      createdBy: me.id,
    });
    saved.set(t.key, task);
  }
  for (const m of plan.milestones) {
    await savePlanning("milestone", { name: m.name, date: m.date, subteams: m.subteams, seasonId: season._id, eventId: "" });
  }
  await logHistory({ kind: "season", id: season._id }, "started from a template", `${plan.tasks.length} tasks, ${plan.milestones.length} milestones`);
  return plan.tasks.length;
}

// ----- import -----

/**
 * Adds the tasks of an imported file to a season. A task already in the season (same title and dates) is skipped, so
 * importing the same file twice changes nothing. `projectIds` maps a project's name to its id for tasks that name one.
 */
export async function importTasks(
  incoming: FileTask[],
  context: { season: Season; me: Me; existing: Task[]; people: Pick<Person, "memberId" | "name">[]; projectIds: Map<string, string> },
): Promise<{ added: number; skipped: number; unknownOwners: string[] }> {
  const { season, me, people, projectIds } = context;
  const all = [...context.existing];
  const same = (t: Task, f: FileTask) => t.seasonId === season._id && t.title.toLowerCase() === f.title.toLowerCase() && t.startDate === f.startDate && t.dueDate === f.dueDate;
  const ids = new Map<string, string>();
  const unknown = new Set<string>();
  let added = 0, skipped = 0;
  // Parents first, so a subtask can point at the task made for its parent.
  for (const f of [...incoming].sort((a, b) => a.key.split(".").length - b.key.split(".").length)) {
    const found = all.find((t) => same(t, f));
    if (found) {
      if (f.key) ids.set(f.key, found._id);
      skipped++;
      continue;
    }
    const owners = f.owners.flatMap((name) => {
      const match = people.find((p) => p.name.toLowerCase() === name.toLowerCase()) ?? people.find((p) => p.name.split(" ")[0].toLowerCase() === name.toLowerCase());
      if (!match) unknown.add(name);
      return match ? [match.memberId] : [];
    });
    const saved = await saveTask(
      { ...emptyTask(season._id, ids.get(f.parentKey) ?? ""), title: f.title, subteams: f.subteams, ownerIds: owners, status: f.status, startDate: f.startDate, dueDate: f.dueDate, notes: f.notes, description: f.description, labels: f.labels, projectId: projectIds.get(f.project.toLowerCase()) ?? "" },
      me,
      all,
    );
    all.push(saved);
    if (f.key) ids.set(f.key, saved._id);
    added++;
  }
  return { added, skipped, unknownOwners: [...unknown] };
}

// ----- export -----

/** Tasks as rows in the column order of the team's Gantt sheets: TASK, OWNER(S), NOTES, STATUS, START, DUE. */
export function tasksToSheetRows(tasks: Task[], people: Pick<Person, "memberId" | "name">[]): string[][] {
  const name = (id: string) => people.find((p) => p.memberId === id)?.name ?? "";
  return [
    ["TASK", "OWNER(S)", "NOTES", "STATUS", "START", "DUE"],
    ...tasks.map((t) => [
      `${taskLabel(t)} ${t.title}`,
      t.ownerIds.map(name).filter(Boolean).join(", "),
      t.notes,
      STATUS_LABELS[t.status],
      t.startDate,
      t.dueDate,
    ]),
  ];
}

export * from "./dates";
export * from "./exchange";
export * from "./gantt";
export * from "./log";
export * from "./templates";
export type * from "./types";
