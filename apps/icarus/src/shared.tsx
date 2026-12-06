// What every Icarus screen shares: the loaded data, which season is showing, and how a change is run.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { calendar, icarus, ops, OpsError, type CalEvent, type IcarusData, type Me, type Person, type Project, type Season, type Task } from "@team6220/data";
import { Note } from "@team6220/ui";

export type Screen = "gantt" | "board" | "all" | "log" | "projects" | "people" | "plan" | "task";

export interface IcarusScreenData {
  me: Me;
  /** Every subteam, in the team's order. */
  subteams: string[];
  data: IcarusData;
  people: Person[];
  projects: Project[];
  /** The season on screen: `?season=<id>`, else the one running today, else the newest. null when there is none. */
  season: Season | null;
  /** School breaks from the Calendar (the chart shades them). */
  breaks: CalEvent[];
  /** The tasks of that season. */
  tasks: Task[];
  today: string;
  message: { tone: "ok" | "error"; text: string } | null;
  /** Runs a change, shows what happened, and reloads either way. */
  run: (change: () => Promise<string | void>) => Promise<boolean>;
  reload: () => Promise<void>;
  /** "Hedy, Ada" from member ids (first names). */
  names: (ids: string[]) => string;
  /** Members change only tasks they own (and ones they made); Leads change anything; Guests nothing. */
  canMove: (task: Pick<Task, "ownerIds" | "createdBy">) => boolean;
}

/** Loads everything the screens need once, and again after every change. */
export function useIcarus(me: Me, subteams: string[]): IcarusScreenData | null {
  const [loaded, setLoaded] = useState<Pick<IcarusScreenData, "data" | "people" | "projects" | "breaks"> | null>(null);
  const [message, setMessage] = useState<IcarusScreenData["message"]>(null);

  const reload = useCallback(async () => {
    // Breaks are a nicety: if the Calendar can't be read, the chart just has none.
    const breaks = () => calendar.load().catch(() => calendar.loadPublic()).then((c) => c.events.filter((e) => e.type === "break"), () => [] as CalEvent[]);
    const [data, people, projects, shaded] = await Promise.all([icarus.loadAll(), ops.listPeople(), ops.listProjects(), breaks()]);
    setLoaded({ data, people, projects, breaks: shaded });
  }, []);
  useEffect(() => {
    reload().catch((err) => setMessage({ tone: "error", text: err instanceof Error ? err.message : "We couldn't load Icarus." }));
  }, [reload]);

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

  return useMemo(() => {
    if (!loaded) return null;
    const today = icarus.today();
    const wanted = new URLSearchParams(window.location.search).get("season");
    const seasons = loaded.data.seasons;
    const season = seasons.find((s) => s._id === wanted) ?? seasons.find((s) => s.startDate <= today && today <= s.endDate) ?? seasons[0] ?? null;
    return {
      me,
      subteams,
      ...loaded,
      season,
      tasks: season ? loaded.data.tasks.filter((t) => t.seasonId === season._id) : [],
      today,
      message,
      run,
      reload,
      names: (ids) => ids.map((id) => loaded.people.find((p) => p.memberId === id)).filter((p) => !!p).map((p) => shortName(p!.name, loaded.people)).join(", "),
      canMove: (task) => me.roles.lead || (me.roles.team && icarus.canEditTask(me, task)),
    };
  }, [loaded, me, subteams, message, run, reload]);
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
