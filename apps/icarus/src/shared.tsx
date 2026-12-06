// What every Icarus screen shares: the loaded data, which season is showing, and how a change is run.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { calendar, icarus, ops, OpsError, type CalEvent, type Draft, type IcarusData, type Me, type Person, type Project, type Season, type Task } from "@team6220/data";
import { Note } from "@team6220/ui";

export type Screen = "gantt" | "board" | "all" | "log" | "projects" | "people" | "plan" | "task";

export interface IcarusScreenData {
  me: Me;
  /** Every subteam, in the team's order. */
  subteams: string[];
  data: IcarusData;
  people: Person[];
  projects: Project[];
  /** The season on screen: the one this person is previewing, else the current season. null when there is none. */
  season: Season | null;
  /** The season everyone sees (a Lead sets it on Plan the season). */
  currentSeason: Season | null;
  /** True when this person is looking at another season than the current one (only on their own screen). */
  previewing: boolean;
  /** Look at another season on this screen only ("" goes back to the current one). Nobody else sees the change. */
  setPreview: (seasonId: string) => void;
  /** School breaks from the Calendar (the chart shades them). */
  breaks: CalEvent[];
  /** The tasks of that season. */
  tasks: Task[];
  today: string;
  message: { tone: "ok" | "error"; text: string } | null;
  /** Runs a change, shows what happened, and reloads either way. */
  run: (change: () => Promise<string | void>) => Promise<boolean>;
  /**
   * Instant changes, like BOM: `apply` shows the change on the page straight away, `change` is sent to the server in the
   * background, one at a time and in order. When the last one is saved the page quietly takes what the server has; if one
   * fails it does so at once and says why.
   */
  act: (change: () => Promise<string | void>, apply?: () => void) => Promise<void>;
  /** Changes a task on the page now and saves it in the background. */
  patchTask: (task: Task, changes: Partial<Task>, message?: string) => Promise<void>;
  /** The same for a project's dates and details (Leads). */
  patchProject: (project: Project, changes: Partial<Project>, message?: string) => Promise<void>;
  /** Adds a task: it shows at once, with its number once the server has given it one. */
  createTask: (draft: Draft<Task>) => Promise<void>;
  /** Removes a task from the page now and from the server in the background. */
  deleteTask: (task: Task) => Promise<void>;
  /** The state of the background saving, for the dot. */
  saving: { busy: boolean; failed: boolean };
  reload: () => Promise<void>;
  /** "Hedy, Ada" from member ids (first names). */
  names: (ids: string[]) => string;
  /** Members change only tasks they own (and ones they made); Leads change anything; Guests nothing. */
  canMove: (task: Pick<Task, "ownerIds" | "createdBy">) => boolean;
}

/** True on a phone (700px or narrower). A phone only looks at the Gantt chart and the Kanban board; changes are made on the task's page. */
export function usePhone(): boolean {
  const query = "(max-width: 700px)";
  const [phone, setPhone] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const change = () => setPhone(media.matches);
    media.addEventListener("change", change);
    return () => media.removeEventListener("change", change);
  }, []);
  return phone;
}

const PREVIEW_KEY = "team6220.icarus.preview";
const remembered = () => {
  try { return localStorage.getItem(PREVIEW_KEY) ?? ""; } catch { return ""; }
};

/** Loads everything the screens need once, and keeps it in step as changes are made. */
export function useIcarus(me: Me, subteams: string[]): IcarusScreenData | null {
  const [loaded, setLoaded] = useState<Pick<IcarusScreenData, "data" | "people" | "projects" | "breaks"> | null>(null);
  const [message, setMessage] = useState<IcarusScreenData["message"]>(null);
  const [previewId, setPreviewId] = useState(remembered);
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState(false);
  const outstanding = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());
  const latest = useRef<IcarusData | null>(null);

  const reload = useCallback(async () => {
    // Breaks are a nicety: if the Calendar can't be read, the chart just has none.
    const breaks = () => calendar.load().catch(() => calendar.loadPublic()).then((c) => c.events.filter((e) => e.type === "break"), () => [] as CalEvent[]);
    const [data, people, projects, shaded] = await Promise.all([icarus.loadAll(), ops.listPeople(), ops.listProjects(), breaks()]);
    setLoaded({ data, people, projects, breaks: shaded });
  }, []);
  useEffect(() => {
    reload().catch((err) => setMessage({ tone: "error", text: err instanceof Error ? err.message : "We couldn't load Icarus." }));
  }, [reload]);
  latest.current = loaded?.data ?? null;

  const run = useCallback(
    async (change: () => Promise<string | void>) => {
      let ok = true;
      try {
        const text = await change();
        setMessage(text ? { tone: "ok", text } : null);
      } catch (err) {
        ok = false;
        setMessage({ tone: "error", text: err instanceof OpsError || err instanceof Error ? err.message : "That didn't work. Try again." });
      }
      await reload().catch(() => undefined);
      return ok;
    },
    [reload],
  );

  const act = useCallback(
    (change: () => Promise<string | void>, apply?: () => void) => {
      apply?.();
      outstanding.current += 1;
      setBusy(outstanding.current);
      const send = async () => {
        let ok = true;
        try {
          const text = await change();
          setMessage(text ? { tone: "ok", text } : null);
          setFailed(false);
        } catch (err) {
          ok = false;
          setFailed(true);
          setMessage({ tone: "error", text: err instanceof OpsError || err instanceof Error ? err.message : "That didn't work. Try again." });
        }
        outstanding.current -= 1;
        setBusy(outstanding.current);
        if (!ok || outstanding.current === 0) await reload().catch(() => undefined);
      };
      queue.current = queue.current.then(send);
      return queue.current;
    },
    [reload],
  );

  // Leaving while something is still being saved asks first.
  useEffect(() => {
    const ask = (e: BeforeUnloadEvent) => { if (outstanding.current > 0) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload", ask);
    return () => window.removeEventListener("beforeunload", ask);
  }, []);

  const patchTask = useCallback(
    (task: Task, changes: Partial<Task>, text?: string) =>
      act(
        async () => {
          await icarus.saveTask({ ...task, ...changes }, me, latest.current?.tasks ?? []);
          return text;
        },
        () => setLoaded((l) => (l ? { ...l, data: { ...l.data, tasks: l.data.tasks.map((t) => (t._id === task._id ? { ...t, ...changes } : t)) } } : l)),
      ),
    [act, me],
  );

  const patchProject = useCallback(
    (project: Project, changes: Partial<Project>, text?: string) =>
      act(
        async () => {
          await ops.saveProject({ ...project, ...changes });
          return text;
        },
        () => setLoaded((l) => (l ? { ...l, projects: l.projects.map((p) => (p._id === project._id ? { ...p, ...changes } : p)) } : l)),
      ),
    [act],
  );

  const createTask = useCallback(
    (draft: Draft<Task>) =>
      act(
        async () => {
          const saved = await icarus.saveTask(draft, me, latest.current?.tasks ?? []);
          return `Added ${icarus.taskLabel(saved)} ${saved.title}.`;
        },
        () => setLoaded((l) => (l ? { ...l, data: { ...l.data, tasks: [...l.data.tasks, { ...draft, _id: `new-${Date.now()}`, number: "…" } as Task] } } : l)),
      ),
    [act, me],
  );

  const deleteTask = useCallback(
    (task: Task) =>
      act(
        async () => {
          await icarus.removeTask(task, latest.current?.tasks ?? []);
          return `Deleted ${icarus.taskLabel(task)} ${task.title}.`;
        },
        () => setLoaded((l) => (l ? { ...l, data: { ...l.data, tasks: l.data.tasks.filter((t) => t._id !== task._id) } } : l)),
      ),
    [act],
  );

  const setPreview = useCallback((seasonId: string) => {
    setPreviewId(seasonId);
    try { seasonId ? localStorage.setItem(PREVIEW_KEY, seasonId) : localStorage.removeItem(PREVIEW_KEY); } catch { /* the choice just isn't remembered */ }
  }, []);

  return useMemo(() => {
    if (!loaded) return null;
    const today = icarus.today();
    const seasons = loaded.data.seasons;
    const currentSeason = seasons.find((s) => s.current) ?? seasons.find((s) => s.startDate <= today && today <= s.endDate) ?? seasons[0] ?? null;
    const previewed = seasons.find((s) => s._id === previewId && s._id !== currentSeason?._id) ?? null;
    const season = previewed ?? currentSeason;
    return {
      me,
      subteams,
      ...loaded,
      season,
      currentSeason,
      previewing: !!previewed,
      setPreview,
      tasks: season ? loaded.data.tasks.filter((t) => t.seasonId === season._id) : [],
      today,
      message,
      run,
      act,
      patchTask,
      patchProject,
      createTask,
      deleteTask,
      saving: { busy: busy > 0, failed },
      reload,
      names: (ids) => ids.map((id) => loaded.people.find((p) => p.memberId === id)).filter((p) => !!p).map((p) => shortName(p!.name, loaded.people)).join(", "),
      canMove: (task) => me.roles.lead || (me.roles.team && icarus.canEditTask(me, task)),
    };
  }, [loaded, me, subteams, message, run, act, patchTask, patchProject, createTask, deleteTask, busy, failed, reload, previewId, setPreview]);
}

/** The message from the last change, as a banner. */
export function Message({ message }: { message: IcarusScreenData["message"] }): ReactNode {
  return message ? <Note tone={message.tone === "ok" ? "ok" : "bad"}>{message.text}</Note> : null;
}

/** "Hedy", or "Sam T." when another member is also called Sam. */
function shortName(name: string, people: Person[]): string {
  const [first, ...rest] = name.split(" ");
  const shared = people.filter((p) => p.name.split(" ")[0] === first).length > 1;
  return shared && rest.length ? `${first} ${rest.at(-1)![0]}.` : first;
}

/** Where a task is addressed: /apps/icarus/task?t=<id>. */
export const taskHref = (task: Pick<Task, "_id">) => `/apps/icarus/task?t=${encodeURIComponent(task._id)}`;

/** "Nov 14" from yyyy-mm-dd. */
export function shortDate(date: string): string {
  return date ? new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" }) : "";
}
