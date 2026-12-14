// What every Production screen shares: the loaded data, how a part's status looks, and how a change is run.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { icarus, ops, production, type Me, type Part, type PartEvent, type PartStatus, type Project, type Task } from "@team6220/data";
import { Note, Pill, type Tone } from "@team6220/ui";

export type Screen = "request" | "all" | "print" | "tracker" | "shapeoko" | "planner" | "optimizer" | "log" | "part";

/** The colour of each status. The same on every screen. */
export const STATUS_TONES: Record<PartStatus, Tone> = {
  "pending-setup": "gold",
  open: "calm",
  "in-progress": "blue",
  paused: "warn",
  printing: "blue",
  done: "ok",
  "cancel-requested": "bad",
  cancelled: "calm",
};

export const statusLabel = (status: PartStatus) => production.STATUS_LABELS[status];
export const StatusPill = ({ status }: { status: PartStatus }) => <Pill tone={STATUS_TONES[status]}>{statusLabel(status)}</Pill>;

/** Where pieces usually go. People can type another; places used before are offered too. */
const COMMON_LOCATIONS = ["Shop → Red cart", "Shop → Metal rack", "Shop → Drawer A", "Pit cart"];

export interface ProductionData {
  me: Me;
  parts: Part[];
  events: PartEvent[];
  projects: Project[];
  tasks: Task[];
  /** Pickable places for "Where did you put it?". */
  locations: string[];
  subassemblies: string[];
  /** A message from the last change, and how to show a new one. */
  message: { tone: "ok" | "error"; text: string } | null;
  /** Runs a change, shows what happened, and reloads either way. */
  run: (change: () => Promise<string | void>) => Promise<boolean>;
  reload: () => Promise<void>;
  taskName: (taskId: string) => string;
  /** Design and Leads: request, edit, cancel. */
  canDesign: boolean;
  /** Manufacturing and Leads: claim, pause, finish, set up. */
  canMake: boolean;
}

/** Loads everything the screens need once, and again after every change. */
export function useProduction(me: Me): ProductionData | null {
  const [loaded, setLoaded] = useState<Pick<ProductionData, "parts" | "events" | "projects" | "tasks"> | null>(null);
  const [message, setMessage] = useState<ProductionData["message"]>(null);

  const reload = useCallback(async () => {
    const [parts, events, projects, tasks] = await Promise.all([production.listParts(), production.listEvents(), ops.listProjects(), ops.store().list<Task>("icarus_tasks")]);
    setLoaded({ parts, events, projects, tasks });
  }, []);
  useEffect(() => {
    reload().catch((err) => setMessage({ tone: "error", text: err instanceof Error ? err.message : "We couldn't load Production." }));
  }, [reload]);

  const run = useCallback(
    async (change: () => Promise<string | void>) => {
      let ok = true;
      try {
        const text = await change();
        setMessage(text ? { tone: "ok", text } : null);
      } catch (err) {
        ok = false;
        setMessage({ tone: "error", text: err instanceof Error ? err.message : "That didn't work. Try again." });
      }
      await reload().catch(() => undefined);
      return ok;
    },
    [reload],
  );

  return useMemo(() => {
    if (!loaded) return null;
    const taskName = (id: string) => {
      const task = loaded.tasks.find((t) => t._id === id);
      return task ? `${icarus.taskLabel(task)} ${task.title}` : "";
    };
    return {
      me,
      ...loaded,
      locations: [...new Set([...COMMON_LOCATIONS, ...loaded.parts.map((p) => p.location).filter(Boolean)])],
      subassemblies: production.subassemblyNames(loaded.parts),
      message,
      run,
      reload,
      taskName,
      canDesign: me.roles.design,
      canMake: me.roles.manufacturing,
    };
  }, [loaded, me, message, run, reload]);
}

/** The message from the last change, as a banner. */
export function Message({ message }: { message: ProductionData["message"] }): ReactNode {
  return message ? <Note tone={message.tone === "ok" ? "ok" : "bad"}>{message.text}</Note> : null;
}

/** "Nov 14" from an ISO time. */
export const shortDate = (iso: string) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "");

/** Where a part is addressed: /apps/production/part?p=<id>. */
export const partHref = (part: Pick<Part, "_id">) => `/apps/production/part?p=${encodeURIComponent(part._id)}`;
