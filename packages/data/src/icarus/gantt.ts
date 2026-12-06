// Works out what the Gantt chart shows. No drawing happens here: apps/icarus/src/Gantt.tsx turns this into the grid
// the design draws (one column per day, tasks grouped under each subteam, projects as boxes under their subteams).
import type { Project } from "../ops/types";
import type { CalEvent } from "../calendar/types";
import { daysBetween, eachDay, weekday } from "./dates";
import type { Milestone, Season, Task, TeamEvent } from "./types";

/** The group for tasks and target dates that belong to no subteam. It only shows when it has something in it. */
export const GENERAL = "General";

/** The colours events are drawn in, in turn: the design's blue, then red. */
export const EVENT_COLORS = ["#4054e4", "#e5484d", "#9d5cff", "#2fb8a6"];
/** A project with no colour of its own is drawn in this teal, as in the design. */
export const DEFAULT_PROJECT_COLOR = "#2fb8a6";

export interface GanttDay {
  date: string;
  dayOfMonth: number;
  month: string;
  /** One letter: M T W T F S S. */
  letter: string;
  isWeekend: boolean;
  isSunday: boolean;
  isToday: boolean;
}

/** One row of the chart: a task (or subtask), or a target date that comes up several times. */
export type GanttItem =
  | {
      kind: "task";
      task: Task;
      /** 0 for a task, 1 for a subtask, 2 below that. */
      depth: number;
      /** The first and last day columns of the bar, or null when the task has no dates. */
      bar: { from: number; to: number } | null;
      /** True for the last subtask under its parent (the tree line stops there). */
      last: boolean;
    }
  | { kind: "milestone"; name: string; /** Day columns and dates, in order. */ marks: { column: number; date: string }[] };

export interface GanttProject {
  project: Project;
  color: string;
  /** The project bar's first and last day columns. */
  from: number;
  to: number;
  items: GanttItem[];
}

export interface GanttGroup {
  name: string;
  items: GanttItem[];
  projects: GanttProject[];
}

/** A line down the whole chart: an event or competition. */
export interface GanttEvent {
  column: number;
  date: string;
  name: string;
  color: string;
}

export interface Gantt {
  days: GanttDay[];
  groups: GanttGroup[];
  events: GanttEvent[];
  /** School breaks from the Calendar, as day columns (inclusive). */
  breaks: { from: number; to: number; name: string }[];
  todayColumn: number;
  /** Tasks with no start or due date. They aren't on the chart but are in the Tasks table. */
  unscheduled: Task[];
}

export interface GanttInput {
  season: Season;
  tasks: Task[];
  milestones: Milestone[];
  events: TeamEvent[];
  /** Calendar events of type "break". */
  breaks?: Pick<CalEvent, "title" | "startDate" | "endDate">[];
  projects?: Project[];
  /** Every subteam, in the team's order. */
  subteams: string[];
  today: string;
}

const LETTERS = ["S", "M", "T", "W", "T", "F", "S"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function buildGantt({ season, tasks, milestones, events, breaks = [], projects = [], subteams, today }: GanttInput): Gantt {
  const dates = eachDay(season.startDate, season.endDate);
  const last = dates.length - 1;
  /** A date's column, kept inside the chart. Null when the date is empty. */
  const column = (date: string) => (date ? Math.min(last, Math.max(0, daysBetween(season.startDate, date))) : null);
  const inSeason = (date: string) => date >= season.startDate && date <= season.endDate;

  const days: GanttDay[] = dates.map((date) => ({
    date,
    dayOfMonth: Number(date.slice(8, 10)),
    month: MONTHS[Number(date.slice(5, 7)) - 1],
    letter: LETTERS[weekday(date)],
    isWeekend: weekday(date) === 0 || weekday(date) === 6,
    isSunday: weekday(date) === 0,
    isToday: date === today,
  }));

  const mine = tasks.filter((t) => t.seasonId === season._id && t.status !== "cancelled");
  const byId = new Map(mine.map((t) => [t._id, t]));
  const projectOf = new Map(projects.map((p) => [p._id, p]));
  const scheduled = (t: Task) => !!(t.startDate || t.dueDate);

  /**
   * A task's bar. With both dates it is those days. With only a due date it starts the day the task was added (Wix keeps
   * that as _createdDate); with only a start date it runs to the end of the season.
   */
  function bar(task: Task): { from: number; to: number } | null {
    const added = typeof task._createdDate === "string" ? task._createdDate.slice(0, 10) : "";
    const start = task.startDate || (task.dueDate && added && added < task.dueDate ? added : task.dueDate);
    const from = column(start);
    const to = task.dueDate ? column(task.dueDate) : task.startDate ? last : null;
    return from === null || to === null ? null : { from: Math.min(from, to), to: Math.max(from, to) };
  }

  /** A task followed by its subtasks, and theirs, in number order. */
  function withSubtasks(task: Task, depth: number, isLast: boolean): GanttItem[] {
    const children = mine.filter((t) => t.parentId === task._id).sort(byNumber);
    return [
      { kind: "task", task, depth, bar: bar(task), last: isLast },
      ...children.flatMap((child, i) => withSubtasks(child, depth + 1, i === children.length - 1)),
    ];
  }

  /** The group a task is drawn under: its first subteam, else its project's first subteam, else General. */
  const groupOf = (t: Task) => t.subteams[0] ?? projectOf.get(t.projectId)?.subteams[0] ?? GENERAL;
  const topLevel = mine.filter((t) => !t.parentId || !byId.has(t.parentId));

  const groups: GanttGroup[] = [GENERAL, ...subteams].map((name) => {
    const here = topLevel.filter((t) => groupOf(t) === name && scheduled(t));
    // A target date that comes up more than once ("Design review") is one row with a diamond for each.
    const names = [...new Set(milestones.filter((m) => m.seasonId === season._id && (name === GENERAL ? m.subteams.length === 0 : m.subteams.includes(name)) && inSeason(m.date)).map((m) => m.name))];
    const milestoneItems: GanttItem[] = names.map((n) => ({
      kind: "milestone",
      name: n,
      marks: milestones
        .filter((m) => m.seasonId === season._id && m.name === n && (name === GENERAL ? m.subteams.length === 0 : m.subteams.includes(name)) && inSeason(m.date))
        .sort((a, b) => a.date.localeCompare(b.date))
        .map((m) => ({ column: column(m.date)!, date: m.date })),
    }));
    const plain = here.filter((t) => !t.projectId || !projectOf.has(t.projectId)).sort(byStart);
    const ganttProjects: GanttProject[] = projects
      .filter((p) => p.status !== "cancelled" && (p.subteams.includes(name) || (p.subteams.length === 0 && name === GENERAL) || here.some((t) => t.projectId === p._id)))
      .flatMap((p) => {
        const inside = here.filter((t) => t.projectId === p._id).sort(byStart);
        const all = mine.filter((t) => t.projectId === p._id && scheduled(t));
        // A project with no dates of its own spans its tasks.
        const start = p.startDate || all.map((t) => t.startDate || t.dueDate).sort()[0] || "";
        const end = p.endDate || all.map((t) => t.dueDate || t.startDate).sort().at(-1) || "";
        if (!start && !end) return [];
        const from = column(start || end)!;
        const to = column(end || start)!;
        return [{ project: p, color: p.color || DEFAULT_PROJECT_COLOR, from: Math.min(from, to), to: Math.max(from, to), items: inside.flatMap((t) => withSubtasks(t, 0, false)) }];
      });
    return { name, items: [...milestoneItems, ...plain.flatMap((t) => withSubtasks(t, 0, false))], projects: ganttProjects };
  }).filter((g) => g.name !== GENERAL || g.items.length > 0 || g.projects.length > 0);

  const ganttEvents: GanttEvent[] = events
    .filter((e) => season.eventIds.includes(e._id) && e.endDate >= season.startDate && e.startDate <= season.endDate)
    .sort((a, b) => a.startDate.localeCompare(b.startDate))
    .map((e, i) => ({ column: column(e.startDate)!, date: e.startDate, name: e.displayName, color: EVENT_COLORS[i % EVENT_COLORS.length] }));

  return {
    days,
    groups,
    events: ganttEvents,
    breaks: breaks
      .filter((b) => b.endDate >= season.startDate && b.startDate <= season.endDate)
      .map((b) => ({ from: column(b.startDate)!, to: column(b.endDate)!, name: b.title || "Break" })),
    todayColumn: days.findIndex((d) => d.isToday),
    unscheduled: topLevel.filter((t) => !scheduled(t)).sort(byNumber),
  };
}

/** "1w 4d left" for something due on `end` (yyyy-mm-dd), or "ended" when that day has passed. */
export function timeLeft(end: string, today: string): string {
  const days = daysBetween(today, end);
  return days < 0 ? "ended" : `${Math.floor(days / 7)}w ${days % 7}d left`;
}

/** Days from `date` to the next event on or after it, or null when there is none. */
export function daysToNextEvent(date: string, events: { date: string }[]): number | null {
  const next = events.find((e) => e.date >= date);
  return next ? daysBetween(date, next.date) : null;
}

/** "1 week", "5 days", "2 weeks 3 days": how far away something is, in words. */
export function inWords(days: number): string {
  if (days <= 0) return "today";
  const weeks = Math.floor(days / 7), rest = days % 7;
  const w = `${weeks} week${weeks === 1 ? "" : "s"}`, d = `${rest} day${rest === 1 ? "" : "s"}`;
  return weeks === 0 ? d : rest === 0 ? w : `${w} ${d}`;
}

export function byNumber(a: Pick<Task, "number">, b: Pick<Task, "number">): number {
  const pa = a.number.split(".").map(Number);
  const pb = b.number.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    if ((pa[i] ?? -1) !== (pb[i] ?? -1)) return (pa[i] ?? -1) - (pb[i] ?? -1);
  }
  return 0;
}

function byStart(a: Task, b: Task): number {
  return (a.startDate || a.dueDate).localeCompare(b.startDate || b.dueDate) || byNumber(a, b);
}

export const STATUS_LABELS: Record<Task["status"], string> = {
  "not-started": "Not started",
  "in-progress": "In progress",
  done: "Done",
  cancelled: "Cancelled",
};
/** The icons the team's Gantt sheets use in the STATUS column. */
export const STATUS_ICONS: Record<Task["status"], string> = {
  "not-started": "🗒️",
  "in-progress": "✏️",
  done: "✅",
  cancelled: "🚫",
};
