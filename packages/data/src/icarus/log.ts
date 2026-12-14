// The Log: everything that happened to tasks and projects, newest first. It is built from the change history Icarus
// writes whenever a task is saved (ops_history) plus the comments, so nothing extra is stored for it.
import type { HistoryEntry } from "../ops/types";
import type { Task, TaskComment } from "./types";

export type LogKind = "started" | "done" | "edited" | "comment" | "reopened" | "cancelled" | "project";

export interface LogRow {
  id: string;
  /** ISO date and time. */
  at: string;
  kind: LogKind;
  /** "Started", "Edited description", "Project created"... */
  label: string;
  recordKind: "task" | "project";
  recordId: string;
  actorId: string;
  actorName: string;
  /** For "Done": whole days from when the task was started to now, or null when that isn't known. */
  days: number | null;
}

/** The history actions Icarus writes for a task, as the Log words them. Anything else counts as a plain edit. */
const TASK_EVENTS: Record<string, [LogKind, string]> = {
  created: ["edited", "Created"],
  started: ["started", "Started"],
  "marked done": ["done", "Done"],
  reopened: ["reopened", "Reopened"],
  cancelled: ["cancelled", "Cancelled"],
  "edited title": ["edited", "Edited title"],
  "edited description": ["edited", "Edited description"],
};

const DAY = 24 * 3600 * 1000;

export function buildLog(input: { history: HistoryEntry[]; comments: TaskComment[]; tasks: Task[] }): LogRow[] {
  const tasks = new Map(input.tasks.map((t) => [t._id, t]));
  const rows: LogRow[] = [];
  for (const h of [...input.history].sort((a, b) => a.at.localeCompare(b.at))) {
    if (h.recordKind === "project") {
      rows.push({ id: h._id, at: h.at, kind: "project", label: h.action === "created" ? "Project created" : "Project edited", recordKind: "project", recordId: h.recordId, actorId: h.actorId, actorName: h.actorName, days: null });
      continue;
    }
    if (h.recordKind !== "task") continue;
    const [kind, label] = TASK_EVENTS[h.action] ?? ["edited", "Edited"];
    let days: number | null = null;
    if (kind === "done") {
      // From the last time it was started, else its start date.
      const started = [...rows].reverse().find((r) => r.recordId === h.recordId && r.kind === "started")?.at ?? (tasks.get(h.recordId)?.startDate ? `${tasks.get(h.recordId)!.startDate}T00:00:00Z` : "");
      if (started) days = Math.max(0, Math.round((Date.parse(h.at) - Date.parse(started)) / DAY));
    }
    rows.push({ id: h._id, at: h.at, kind, label, recordKind: "task", recordId: h.recordId, actorId: h.actorId, actorName: h.actorName, days });
  }
  for (const c of input.comments) {
    rows.push({ id: c._id, at: c.at, kind: "comment", label: "Comment added", recordKind: "task", recordId: c.taskId, actorId: c.authorId, actorName: c.authorName, days: null });
  }
  return rows.sort((a, b) => b.at.localeCompare(a.at));
}

/** "Today · Sun Nov 15", "Yesterday · Sat Nov 14", "Earlier this week", then a month ("November 2026"). */
export function dayGroup(at: string, now: Date): string {
  const day = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const when = new Date(at);
  const ago = Math.round((day(now) - day(when)) / DAY);
  const full = when.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" }).replace(",", "");
  if (ago <= 0) return `Today · ${full}`;
  if (ago === 1) return `Yesterday · ${full}`;
  if (ago < 7) return "Earlier this week";
  return when.toLocaleDateString("en-US", { month: "long", year: "numeric" });
}
