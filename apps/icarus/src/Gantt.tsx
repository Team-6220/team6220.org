// The Gantt chart, ported from the design (S_ica_gantt): one column per day, a task and people column pinned on the
// left, tasks grouped under each subteam with projects as boxes below them. icarus.buildGantt (packages/data/src/icarus/gantt.ts)
// works out every number; this file draws them with the design's own sizes and colours, and adds what the design only
// described: drag a bar to move it, drag an end to resize it, click a bar to change its status, click an empty spot to add a task.
import { Fragment, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { icarus, ops, type GanttItem, type GanttProject, type Project, type Task } from "@team6220/data";
import { Btn, Chips, PageHeader, Screen, Tabs, Toggle } from "@team6220/ui";
import { Menu, NewMenu } from "./Menu";
import { importFile, exportFile, type ExportKind } from "./exchange";
import { Message, shortDate, taskHref, type IcarusScreenData } from "./shared";

// Sizes from the design.
const DAY = 22;
const WEEK_W = 44;
const NAME_W = 250;
/** On a phone the left column is just the task number, as in the design's phone Gantt. */
const PHONE_LABEL_W = 64;
const PHONE_QUERY = "(max-width: 700px)";
const PEOPLE_W = 130;
const ROW = 30; // a task row
const MILESTONE_ROW = 28;
const GROUP_ROW = 26;
const PROJECT_ROW = 28;

const STATUS_COLORS: Record<Task["status"], string> = { "not-started": "#4e4a5b", "in-progress": "#4054e4", done: "#7fb38a", cancelled: "#4e4a5b" };
const NEXT_STATUS: Record<Task["status"], Task["status"]> = { "not-started": "in-progress", "in-progress": "done", done: "not-started", cancelled: "not-started" };
const SEPARATOR = "inset 0 -1px 0 #1a1a20";

/** A colour mixed toward the chart's dark background, for a project's box (8%) and bar (40%). */
function tint(hex: string, amount: number): string {
  const base = [0x0b, 0x0b, 0x0e];
  const mixed = [1, 3, 5].map((i, k) => Math.round(parseInt(hex.slice(i, i + 2), 16) * amount + base[k] * (1 - amount)));
  return `#${mixed.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

type Scope = "all" | "subteam" | "mine";
type TimeUnit = "days" | "weeks";
type Override = Map<string, { s: number; e: number }>;
type Adding = { group: string; projectId: string; s: number; e: number };

export function Gantt({ data }: { data: IcarusScreenData }) {
  const { me, season, tasks, projects, subteams, today, run, canMove } = data;
  const canDelete = (t: Task) => me.roles.lead || (me.roles.team && t.createdBy === me.id);
  const [scope, setScope] = useState<Scope>("all");
  const [hideDone, setHideDone] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [unit, setUnit] = useState<TimeUnit>("days");
  // Weeks view squeezes seven days into one 44 px column (the header then shows only each Sunday's date).
  const dayW = unit === "weeks" ? WEEK_W / 7 : DAY;
  // A phone only looks (the design's phone Gantt): no dragging, resizing, adding or right-click menus, and the left column is
  // just the task number. A tap opens the task, where everything is edited.
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const query = window.matchMedia(PHONE_QUERY);
    const change = () => setPhone(query.matches);
    query.addEventListener("change", change);
    return () => query.removeEventListener("change", change);
  }, []);
  const [showPeopleChoice, setShowPeople] = useState(true);
  const showPeople = showPeopleChoice && !phone;
  const [showTimeTill, setShowTimeTill] = useState(false);
  const [showTimeLeft, setShowTimeLeft] = useState(true);
  const [showSubtasks, setShowSubtasks] = useState(true);
  const [override, setOverride] = useState<Override>(new Map());
  const [adding, setAdding] = useState<Adding | null>(null);
  // A new task being dragged out on a heading row, and the right-click menu.
  const [ghost, setGhost] = useState<Adding | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; items: { label: string; danger?: boolean; run: () => void }[] } | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const visible = useMemo(() => {
    const keep = (t: Task) =>
      (!hideDone || t.status !== "done") && (scope !== "mine" || t.ownerIds.includes(me.id)) && (!projectId || t.projectId === projectId);
    return tasks.filter(keep);
  }, [tasks, hideDone, scope, projectId, me.id]);
  const shownSubteams = scope === "subteam" ? subteams.filter((s) => me.subteams.includes(s)) : subteams;

  const chart = useMemo(
    () =>
      season
        ? icarus.buildGantt({ season, tasks: visible, milestones: data.data.milestones, events: data.data.events, breaks: data.breaks, projects: projectId ? projects.filter((p) => p._id === projectId) : projects, subteams: shownSubteams, today })
        : null,
    [season, visible, data.data.milestones, data.data.events, data.breaks, projects, projectId, shownSubteams.join("|"), today],
  );

  // Escape closes the right-click menu.
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);

  // Start with today near the left, like opening the sheet at this week.
  useEffect(() => {
    if (scroller.current && chart && chart.todayColumn > 0) scroller.current.scrollLeft = Math.max(0, chart.todayColumn * dayW - 120);
  }, [chart === null]);

  // The page keeps scrolling normally except over the chart, where the wheel moves it sideways (until it reaches an end).
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const atEnd = (e.deltaY < 0 && el.scrollLeft <= 0) || (e.deltaY > 0 && el.scrollLeft >= el.scrollWidth - el.clientWidth - 1);
      if (atEnd || el.scrollWidth <= el.clientWidth) return;
      el.scrollLeft += e.deltaY;
      e.preventDefault();
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [chart === null]);

  if (!season || !chart) {
    return (
      <Screen>
        <PageHeader title="Gantt chart" sub="There is no season yet. A lead can create one on Plan the season." />
        <Message message={data.message} />
      </Screen>
    );
  }

  const days = chart.days;
  const last = days.length - 1;
  const trackW = days.length * dayW;
  const labelW = phone ? PHONE_LABEL_W : showPeople ? NAME_W + PEOPLE_W : NAME_W;
  const nextEvent = chart.events.find((e) => e.date >= today);
  const eventName = nextEvent?.name ?? "event";
  const startOf = (id: string, own: { s: number; e: number }) => override.get(id) ?? own;
  const taskCount = chart.groups.reduce((n, g) => n + countTasks(g.items) + g.projects.reduce((m, p) => m + countTasks(p.items), 0), 0);
  const extraProjects = new Set(chart.groups.flatMap((g) => g.projects.map((p) => p.project._id))).size;
  const untilNext = nextEvent ? icarus.daysBetween(today, nextEvent.date) : null;
  const canAdd = me.roles.team && !phone;

  // ----- changing things -----

  const dateOf = (column: number) => days[Math.max(0, Math.min(last, column))].date;
  const columnAt = (clientX: number, row: HTMLElement) => Math.floor((clientX - (row.closest<HTMLElement>("[data-track]") ?? row).getBoundingClientRect().left) / dayW);
  const columnOfDate = (date: string) => Math.max(0, Math.min(last, icarus.daysBetween(season!.startDate, date)));
  /** The first and last column a heading row may add a task in: the whole chart, or inside its project. */
  function limits(pid: string) {
    const project = chart!.groups.flatMap((g) => g.projects).find((p) => p.project._id === pid);
    return project ? { lo: startOf(pid, { s: project.from, e: project.to }).s, hi: startOf(pid, { s: project.from, e: project.to }).e } : { lo: 0, hi: last };
  }

  /**
   * One handler for the bars and the empty heading rows. On a bar: drag to move, drag an end to resize, click to open the
   * task. On an empty spot of a heading row: drag out the days, and on letting go the new task asks for its name.
   */
  function pointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (phone || event.button !== 0) return; // a right click opens the menu instead; a phone only taps (below)
    const target = event.target as HTMLElement;
    const bar = target.closest<HTMLElement>("[data-k=t],[data-k=p]");
    if (!bar) {
      const row = target.closest<HTMLElement>("[data-k=row]");
      if (row && canAdd) startCreate(event, row);
      return;
    }
    const isProject = bar.dataset.k === "p";
    const id = bar.dataset.id!;
    const project = isProject ? projects.find((p) => p._id === id) : undefined;
    const task = isProject ? undefined : data.data.tasks.find((t) => t._id === id);
    const open = () => location.assign(isProject ? `/apps/icarus/projects?p=${encodeURIComponent(id)}` : taskHref(task!));
    // Moving a task: members only their own, Leads any. Moving a project: Leads. Anyone else's click just opens it.
    const allowed = isProject ? me.roles.lead : !!task && canMove(task);
    if (!allowed) {
      window.addEventListener("pointerup", open, { once: true });
      return;
    }
    event.preventDefault();
    const rect = bar.getBoundingClientRect();
    const x = event.clientX - rect.left;
    const mode = x < 7 ? "l" : x > rect.width - 7 ? "r" : "m";
    const s0 = Number(bar.dataset.s), e0 = Number(bar.dataset.e), x0 = event.clientX;
    // A task stays inside its project's dates; a project can't shrink past its tasks.
    const owner = task && task.projectId ? chart!.groups.flatMap((g) => g.projects).find((p) => p.project._id === task.projectId) : undefined;
    const lo = owner ? startOf(owner.project._id, { s: owner.from, e: owner.to }).s : 0;
    const hi = owner ? startOf(owner.project._id, { s: owner.from, e: owner.to }).e : last;
    const kids = project ? data.data.tasks.filter((t) => t.projectId === id && t.seasonId === season!._id && (t.startDate || t.dueDate)).map((t) => ({ task: t, s: columnOfDate(t.startDate || t.dueDate), e: columnOfDate(t.dueDate || t.startDate) })) : [];
    let moved = false, ns = s0, ne = e0, dd = 0;

    const move = (e2: PointerEvent) => {
      if (Math.abs(e2.clientX - x0) > 3) moved = true;
      if (!moved) return;
      dd = Math.round((e2.clientX - x0) / dayW);
      ns = s0; ne = e0;
      if (mode === "m") {
        dd = isProject ? Math.max(-s0, Math.min(last - e0, dd)) : Math.max(lo - s0, Math.min(hi - e0, dd));
        ns = s0 + dd; ne = e0 + dd;
      } else if (mode === "l") {
        ns = Math.max(isProject ? 0 : lo, Math.min(s0 + dd, e0));
        if (isProject && kids.length) ns = Math.min(ns, ...kids.map((k) => k.s));
      } else {
        ne = Math.min(isProject ? last : hi, Math.max(e0 + dd, s0));
        if (isProject && kids.length) ne = Math.max(ne, ...kids.map((k) => k.e));
      }
      const next: Override = new Map(override);
      next.set(id, { s: ns, e: ne });
      if (isProject && mode === "m") kids.forEach((k) => next.set(k.task._id, { s: k.s + dd, e: k.e + dd }));
      setOverride(next);
    };
    const up = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (!moved) return open();
      // The page already shows the new dates; saving happens in the background (see the dot at the top).
      if (project) {
        void data.patchProject(project, { startDate: dateOf(ns), endDate: dateOf(ne) });
        if (mode === "m" && dd) kids.forEach((k) => void data.patchTask(k.task, { startDate: dateOf(k.s + dd), dueDate: dateOf(k.e + dd) }));
      } else if (task) {
        void data.patchTask(task, { startDate: dateOf(ns), dueDate: dateOf(ne) });
      }
      setOverride(new Map());
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /** The pointer near either end of a bar shows the resize cursor. */
  function hover(event: React.PointerEvent<HTMLDivElement>) {
    const bar = (event.target as HTMLElement).closest<HTMLElement>("[data-k=t],[data-k=p]");
    if (!bar) return;
    const x = event.clientX - bar.getBoundingClientRect().left;
    bar.style.cursor = x < 7 || x > bar.offsetWidth - 7 ? "ew-resize" : "pointer";
  }

  /** Dragging across an empty heading row (or a project's header) picks the days for a new task. */
  function startCreate(event: React.PointerEvent<HTMLDivElement>, row: HTMLElement) {
    const group = row.dataset.group ?? "";
    const projectId = row.dataset.pid ?? "";
    const { lo, hi } = limits(projectId);
    const first = columnAt(event.clientX, row);
    if (first < lo || first > hi) return;
    event.preventDefault();
    const x0 = event.clientX;
    let moved = false, s = first, e = first;
    const range = (clientX: number) => {
      const d = Math.max(lo, Math.min(hi, columnAt(clientX, row)));
      s = Math.min(first, d);
      e = Math.max(first, d);
    };
    const move = (e2: PointerEvent) => {
      if (Math.abs(e2.clientX - x0) > 3) moved = true;
      if (!moved) return;
      range(e2.clientX);
      setGhost({ group, projectId, s, e });
    };
    const up = (e2: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      setGhost(null);
      if (!moved) return;
      range(e2.clientX);
      setAdding({ group, projectId, s, e });
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }

  /** Right click: on a task, mark it done or delete it (Delete only for those who may); on empty space, a Lead adds a milestone. */
  /** A phone: tapping a bar opens its task or project. */
  function tap(event: React.MouseEvent<HTMLDivElement>) {
    const bar = (event.target as HTMLElement).closest<HTMLElement>("[data-k=t],[data-k=p]");
    if (!bar) return;
    const id = bar.dataset.id!;
    const task = data.data.tasks.find((t) => t._id === id);
    location.assign(bar.dataset.k === "p" ? `/apps/icarus/projects?p=${encodeURIComponent(id)}` : task ? taskHref(task) : "/apps/icarus/all");
  }

  function contextMenu(event: React.MouseEvent<HTMLDivElement>) {
    if (phone) return;
    const target = event.target as HTMLElement;
    const bar = target.closest<HTMLElement>("[data-k=t],[data-k=p]");
    const at = { x: Math.min(event.clientX, window.innerWidth - 200), y: Math.min(event.clientY, window.innerHeight - 140) };
    if (bar?.dataset.k === "t") {
      const task = data.data.tasks.find((t) => t._id === bar.dataset.id);
      if (!task) return;
      event.preventDefault();
      setMenu({
        ...at,
        items: [
          { label: "Open", run: () => location.assign(taskHref(task)) },
          ...(canMove(task) && task.status !== "done" ? [{ label: "Mark as done", run: () => void data.patchTask(task, { status: "done" as const }) }] : []),
          ...(canDelete(task) ? [{ label: "Delete", danger: true, run: () => window.confirm(`Delete ${icarus.taskLabel(task)} ${task.title}? This can't be undone.`) && void data.deleteTask(task) }] : []),
        ],
      });
      return;
    }
    const lane = target.closest<HTMLElement>("[data-k=row],[data-k=lane]");
    if (bar || !lane || !me.roles.lead) return;
    const day = Math.max(0, Math.min(last, columnAt(event.clientX, lane)));
    const group = lane.dataset.group ?? "";
    event.preventDefault();
    setMenu({
      ...at,
      items: [{
        label: `Add a milestone on ${shortDate(dateOf(day))}`,
        run: () => {
          const name = window.prompt(`Milestone on ${shortDate(dateOf(day))}${group && group !== icarus.GENERAL ? ` for ${group}` : " for the whole team"}. Name:`);
          if (name?.trim()) void run(async () => { await icarus.savePlanning("milestone", { name: name.trim(), date: dateOf(day), subteams: group && group !== icarus.GENERAL ? [group] : [], seasonId: season!._id, eventId: "" }); return `Added the milestone "${name.trim()}".`; });
        },
      }],
    });
  }

  function createTask(title: string) {
    const where = adding!;
    setAdding(null);
    if (!title.trim()) return;
    void data.createTask({ ...icarus.emptyTask(season!._id), title: title.trim(), subteams: where.group && where.group !== icarus.GENERAL ? [where.group] : [], projectId: where.projectId, ownerIds: [me.id], startDate: dateOf(where.s), dueDate: dateOf(where.e) });
  }

  // ----- drawing -----

  const barStyle = (s: number, e: number): CSSProperties => ({ left: s * dayW, width: (e - s + 1) * dayW });

  function newTaskRow(where: Adding, indent: number) {
    return (
      <div className="gr" style={{ display: "flex", height: ROW, alignItems: "center", borderTop: "1px solid #1a1a20" }}>
        <div style={{ width: labelW, flex: "none", boxSizing: "border-box", paddingLeft: 28 + indent, fontSize: 13 }}>
          <input
            autoFocus
            defaultValue="New task"
            aria-label="Task name"
            onFocus={(e) => e.currentTarget.select()}
            onKeyDown={(e) => { if (e.key === "Enter") createTask(e.currentTarget.value); if (e.key === "Escape") setAdding(null); }}
            onBlur={(e) => { if (e.currentTarget.value !== "New task" && e.currentTarget.value.trim()) createTask(e.currentTarget.value); }}
            style={{ font: "inherit", color: "#fff", background: "#0b0b0e", border: "1px solid #ffa300", borderRadius: 4, padding: "2px 6px", width: 180 }}
          />
        </div>
        <div style={{ position: "relative", width: trackW, height: ROW, flex: "none", zIndex: 2 }}>
          <span style={{ position: "absolute", top: 8, height: 14, borderRadius: 3, background: STATUS_COLORS["not-started"], ...barStyle(where.s, where.e) }} />
        </div>
      </div>
    );
  }

  function labelCell(style: CSSProperties, children: ReactNode) {
    return (
      <div className="glw" style={{ position: "sticky", left: 0, zIndex: 4, alignSelf: "stretch", display: "flex", alignItems: "center", gap: 5, overflow: "hidden", textOverflow: "ellipsis", background: "#181820", boxShadow: "0 -1px 0 #181820, 1px 0 0 #4a4a58, 1px -1px 0 #4a4a58", width: labelW, flex: "none", boxSizing: "border-box", ...style }}>
        {children}
      </div>
    );
  }

  function itemRow(item: GanttItem, key: string, base: number, color: string, isLast: boolean, group: string) {
    const line = isLast ? undefined : SEPARATOR;
    if (item.kind === "milestone") {
      return (
        <div key={key} style={{ display: "flex", height: MILESTONE_ROW, alignItems: "center" }}>
          {labelCell({ paddingLeft: 10 + base, fontSize: 13, color: "#fff", whiteSpace: "nowrap" }, <><span style={{ color: "#ffa300" }}>◆</span>{phone ? "" : ` ${item.name}`}</>)}
          <div data-k="lane" data-track="" data-group={group} style={{ position: "relative", width: trackW, height: MILESTONE_ROW, flex: "none", zIndex: 2, boxShadow: line }}>
            {item.marks.map((m, i) => (
              <Fragment key={m.date}>
                <span title={`${item.name}${item.marks.length > 1 ? ` ${i + 1}` : ""}: ${shortDate(m.date)}`} style={{ position: "absolute", left: m.column * dayW, width: dayW, textAlign: "center", top: 5, zIndex: 3, fontSize: 20, lineHeight: "18px", color: "#ffa300" }}>◆</span>
                {item.marks.length > 1 && <span aria-hidden="true" style={{ position: "absolute", left: m.column * dayW, width: dayW, textAlign: "center", top: 5, zIndex: 4, fontSize: 9, fontWeight: 800, lineHeight: "18px", color: "#000" }}>{i + 1}</span>}
              </Fragment>
            ))}
          </div>
        </div>
      );
    }
    const { task, depth, bar } = item;
    const own = bar ? { s: bar.from, e: bar.to } : null;
    const range = own ? startOf(task._id, own) : null;
    const dragging = !!range && override.has(task._id);
    const mayMove = canMove(task);
    const left = base + (depth === 0 ? 0 : 18 + (depth - 1) * 14);
    return (
      <div key={key} className={depth > 0 ? "gr gsub" : "gr"} style={{ display: showSubtasks || depth === 0 ? "flex" : "none", height: ROW, alignItems: "center" }}>
        {labelCell({ display: "grid", gridTemplateColumns: phone ? `${PHONE_LABEL_W}px 0` : showPeople ? `${NAME_W}px ${PEOPLE_W}px` : `${NAME_W}px 0`, paddingLeft: phone ? 0 : 10, fontSize: 13 },
          <>
            {depth > 0 && !phone && (
              <>
                <i style={{ position: "absolute", background: "#5a5a66", left: 14 + base + (depth - 1) * 14, top: 3, width: 1, ...(item.last ? { height: "calc(50% - 3px)" } : { bottom: 3 }) }} />
                <i style={{ position: "absolute", background: "#5a5a66", left: 14 + base + (depth - 1) * 14, top: "50%", width: 10, height: 1 }} />
              </>
            )}
            <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", paddingLeft: phone ? 4 : left }}>
              <a href={taskHref(task)} style={{ color: "#fff", textDecoration: "none" }}>
                <span style={{ color }}>{icarus.taskLabel(task)}</span>{phone ? "" : ` ${task.title}`}
              </a>
            </span>
            <span className="gown" style={{ color: "#c5c6cd", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", visibility: showPeople ? "visible" : "hidden" }}>{data.names(task.ownerIds)}</span>
          </>,
        )}
        <div data-k="lane" data-track="" data-group={group} style={{ position: "relative", width: trackW, height: ROW, flex: "none", zIndex: 2, boxShadow: line }}>
          {range && (
            <span
              data-k="t"
              data-id={task._id}
              data-st={task.status}
              data-s={range.s}
              data-e={range.e}
              data-lt={task.status === "done" ? "" : icarus.timeLeft(dateOf(range.e), today)}
              title={`${shortDate(dateOf(range.s))} to ${shortDate(dateOf(range.e))}${mayMove ? "" : " (only the owners and Leads can move this)"}`}
              style={{ touchAction: phone ? "auto" : "none", cursor: "pointer", color: "#fff", fontSize: 10, lineHeight: "14px", overflow: "hidden", whiteSpace: "nowrap", textIndent: 4, position: "absolute", top: 8, height: 14, borderRadius: 3, background: STATUS_COLORS[task.status], ...barStyle(range.s, range.e) }}
            >
              {dragging ? `${shortDate(dateOf(range.s))} – ${shortDate(dateOf(range.e))}` : ""}
            </span>
          )}
        </div>
      </div>
    );
  }

  function projectBlock(p: GanttProject, group: string) {
    const range = startOf(p.project._id, { s: p.from, e: p.to });
    const label = `${shortDate(dateOf(range.s))} to ${shortDate(dateOf(range.e))}`;
    const mayMove = me.roles.lead;
    return (
      <div key={`${group}:${p.project._id}`} style={{ position: "relative", isolation: "isolate", zIndex: 2 }}>
        <span className="glw" style={{ position: "absolute", zIndex: -1, left: 0, width: labelW, top: 0, bottom: 0, background: tint(p.color, 0.08), borderLeft: `4px solid ${p.color}`, boxSizing: "border-box" }} />
        <span style={{ position: "absolute", zIndex: -1, left: labelW + range.s * dayW, width: (range.e - range.s + 1) * dayW, top: 0, bottom: 0, boxSizing: "border-box", borderRadius: 6, pointerEvents: "none", background: tint(p.color, 0.08) }} />
        <div style={{ display: "flex", height: PROJECT_ROW, alignItems: "center" }}>
          {labelCell({ paddingLeft: 10, fontWeight: 700, color: p.color, whiteSpace: "nowrap" },
            <>
              {!phone && <span style={{ fontSize: 10, letterSpacing: "0.08em", padding: "1px 5px", marginRight: 6, borderRadius: 3, background: p.color, color: "#000" }}>PROJECT</span>}
              <a href={`/apps/icarus/projects?p=${encodeURIComponent(p.project._id)}`} style={{ color: p.color, textDecoration: "none" }}><span>p{p.project.number}</span>{phone ? "" : ` ${p.project.name}`}</a>
            </>,
          )}
          <div data-k="row" data-track="" data-group={group} data-pid={p.project._id} title={canAdd ? "Drag across empty days to add a task" : undefined} style={{ position: "relative", width: trackW, height: PROJECT_ROW, flex: "none", cursor: canAdd ? "cell" : "default" }}>
            {ghost && ghost.projectId === p.project._id && ghost.group === group && <span className="gnt-ghost" style={{ top: 6, height: 16, ...barStyle(ghost.s, ghost.e) }} />}
            <span
              data-k="p"
              data-id={p.project._id}
              data-s={range.s}
              data-e={range.e}
              data-lt={icarus.timeLeft(dateOf(range.e), today)}
              title={`${label}${mayMove ? "" : " (Leads can move projects)"}`}
              style={{ touchAction: phone ? "auto" : "none", cursor: "pointer", position: "absolute", top: 0, height: PROJECT_ROW, boxSizing: "border-box", borderRadius: "5px 5px 0 0", background: tint(p.color, 0.4), color: "#fff", fontSize: 10, lineHeight: `${PROJECT_ROW}px`, overflow: "hidden", whiteSpace: "nowrap", textIndent: 8, ...barStyle(range.s, range.e) }}
            />
          </div>
        </div>
        {adding?.projectId === p.project._id && adding.group === group && newTaskRow(adding, 14)}
        {p.items.map((item, i) => itemRow(item, `${p.project._id}:${i}`, 14, p.color, false, group))}
        <span style={{ position: "absolute", zIndex: 3, left: labelW + range.s * dayW, width: (range.e - range.s + 1) * dayW, top: 0, bottom: 0, boxSizing: "border-box", borderRadius: 6, pointerEvents: "none", border: `2px solid ${p.color}` }} />
      </div>
    );
  }

  // The "Time till <event>" row and the day numbers share one header; both are drawn from the same columns.
  const timeTillDays = days.map((d, i) => ({ i, n: icarus.daysToNextEvent(d.date, chart.events) }));
  const months: { name: string; from: number; length: number }[] = [];
  days.forEach((d, i) => (months.at(-1)?.name === d.month ? months.at(-1)!.length++ : months.push({ name: d.month, from: i, length: 1 })));
  const monthFull = (i: number) => new Date(`${days[i].date}T00:00:00Z`).toLocaleString("en-US", { month: "long", timeZone: "UTC" });

  const headerTrack: CSSProperties = { position: "relative", width: trackW, flex: "none" };

  return (
    <Screen>
      <PageHeader
        title="Gantt chart"
        sub={`${shownSubteams.length} subteams · ${extraProjects} extra project${extraProjects === 1 ? "" : "s"} · ${taskCount} tasks${untilNext !== null ? ` · ${icarus.inWords(untilNext)}${untilNext > 0 ? " till" : ""} ${eventName}` : ""}`}
        actions={
          <>
            <Btn onClick={() => fileInput.current?.click()}>Import (old CSV, XLSX, .icarus)</Btn>
            <input ref={fileInput} type="file" accept=".csv,.xlsx,.icarus,.json" hidden aria-label="Import a file"
              onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void run(() => importFile(file, data)); }} />
            <Menu label="Export ▾" items={[["Tasks as CSV (the old sheet's columns)", "csv"], ["Everything as .icarus (JSON)", "icarus"], ["Print the chart", "print"]]} onPick={(kind) => exportFile(kind as ExportKind, data)} />
            {canAdd && <NewMenu canProject={me.roles.lead} />}
          </>
        }
      />
      <Message message={data.message} />

      <label className="gnt-project">
        Project
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All</option>
          {projects.map((p) => <option key={p._id} value={p._id}>p{p.number} {p.name}</option>)}
        </select>
      </label>
      <div className="gnt-filters">
        <Chips items={[{ id: "all", label: "All subteams" }, { id: "subteam", label: "My subteam" }, { id: "mine", label: "My tasks" }]} value={scope} onChange={setScope} />
        <Chips multi items={[{ id: "hide", label: "Hide done" }]} value={hideDone ? ["hide"] : []} onChange={() => setHideDone(!hideDone)} />
        <Tabs items={[{ id: "days", label: "Days" }, { id: "weeks", label: "Weeks" }]} value={unit} onChange={setUnit} />
      </div>

      <div ref={wrap} className={`gnt${showTimeLeft ? " gnt--lt" : ""}`}>
        <div className="gnt-options">
          <span className="gnt-dates">Dates are shown as month, day.</span>
          <span className="gnt-toggles">
            {!phone && <Toggle label="Show people" checked={showPeopleChoice} onChange={setShowPeople} />}
            <Toggle label={`Show time till ${eventName}`} checked={showTimeTill} onChange={setShowTimeTill} />
            <Toggle label="Show time left" checked={showTimeLeft} onChange={setShowTimeLeft} />
            <Toggle label="Show subtasks" checked={showSubtasks} onChange={setShowSubtasks} />
            <button type="button" className="gnt-full" title="Full screen" aria-label="Full screen" onClick={() => (document.fullscreenElement ? void document.exitFullscreen() : void wrap.current?.requestFullscreen())}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" /></svg>
            </button>
          </span>
        </div>

        <div ref={scroller} className="gnt-scroll" onPointerDown={pointerDown} onPointerMove={hover} onContextMenu={contextMenu} onClick={phone ? tap : undefined}
          // Keep the new task's name box focused when the click that made it finishes.
          onMouseDown={(e) => { if ((e.target as HTMLElement).closest("[data-k=row]")) e.preventDefault(); }}>
          <div className="glc" style={{ position: "relative", width: labelW + trackW }}>
            <div style={{ position: "sticky", top: 0, zIndex: 6 }}>
              {showTimeTill && (
                <div style={{ display: "flex", background: "#121216", borderBottom: "1px solid #33333f" }}>
                  {labelCell({ display: "flex", padding: "5px 0 0 10px", fontSize: 11, letterSpacing: "0.14em", color: "#c5c6cd", textTransform: "uppercase", alignItems: "flex-start" }, <>Time till {eventName} · {unit}</>)}
                  <div style={{ ...headerTrack, height: 24 }}>
                    {unit === "days"
                      ? timeTillDays.map(({ i, n }) => n !== null && <span key={i} style={{ position: "absolute", left: i * dayW, width: dayW, top: 5, textAlign: "center", fontSize: 10, color: "#c5c6cd" }}>{n}</span>)
                      : timeTillDays.filter(({ i }) => i % 7 === 0).map(({ i, n }) => n !== null && <span key={i} style={{ position: "absolute", left: i * dayW, width: 7 * dayW, top: 5, textAlign: "center", fontSize: 10, color: "#c5c6cd" }}>{(n / 7).toFixed(1)}</span>)}
                  </div>
                </div>
              )}
              <div style={{ display: "flex", background: "#121216", borderBottom: "1px solid #33333f" }}>
                {labelCell({ display: "grid", gridTemplateColumns: phone ? `${PHONE_LABEL_W}px 0` : showPeople ? `${NAME_W}px ${PEOPLE_W}px` : `${NAME_W}px 0`, alignItems: "end", padding: "0 0 8px 10px", fontSize: 11, letterSpacing: "0.14em", color: "#c5c6cd" }, <><span>TASK</span><span style={{ visibility: showPeople ? "visible" : "hidden" }}>PEOPLE</span></>)}
                <div style={{ ...headerTrack, height: 78 }}>
                  {chart.events.map((e) => (
                    <Fragment key={e.date + e.name}>
                      <span style={{ position: "absolute", right: trackW - ((e.column * dayW + (dayW - 4) / 2) + 4), top: 52, height: 18, lineHeight: "18px", padding: "0 6px", borderRadius: "3px 0 0 3px", borderRight: `4px solid ${e.color}`, background: `${e.color}33`, color: "#fff", fontSize: 10, fontWeight: 700, whiteSpace: "nowrap" }}>{e.name} · {shortDate(e.date)}</span>
                      <span style={{ position: "absolute", left: e.column * dayW + (dayW - 4) / 2, width: 4, top: 70, height: 8, background: e.color, opacity: 0.4 }} />
                    </Fragment>
                  ))}
                  {chart.breaks.map((b) => <span key={b.name + b.from} style={{ position: "absolute", left: b.from * dayW + 4, top: 56, fontSize: 10, letterSpacing: "0.04em", color: "#ffa300", whiteSpace: "nowrap" }}>{b.name}</span>)}
                  {months.map((m) => <span key={m.from} style={{ position: "absolute", left: m.from * dayW, width: m.length * dayW, top: 3, paddingLeft: 6, boxSizing: "border-box", fontSize: 10, letterSpacing: "0.14em", color: "#ffa300", borderLeft: "1px solid #33333f", overflow: "hidden", whiteSpace: "nowrap", textTransform: "uppercase" }}>{m.length > 2 ? monthFull(m.from) : m.name}</span>)}
                  {unit === "days"
                    ? days.map((d, i) => (
                        <span key={d.date} style={{ position: "absolute", left: i * dayW, width: dayW, top: 18, height: 30, textAlign: "center", fontSize: 11, lineHeight: "14px", color: d.isWeekend ? "#8a8a96" : "#c5c6cd", ...(d.isToday ? { background: "#fff", color: "#000", fontWeight: 700, borderRadius: 3 } : {}) }}>
                          {d.letter}<br />{d.dayOfMonth}
                        </span>
                      ))
                    : days.map((d, i) => d.isSunday && (
                        <span key={d.date} title={`Week of Sunday ${shortDate(d.date)}`} style={{ position: "absolute", left: i * dayW, width: WEEK_W, top: 18, height: 30, textAlign: "center", fontSize: 11, lineHeight: "14px", color: "#c5c6cd" }}>
                          {d.month}<br />{d.dayOfMonth}
                        </span>
                      ))}
                  {chart.todayColumn >= 0 && <span style={{ position: "absolute", left: chart.todayColumn * dayW + (dayW - 2) / 2, width: 2, top: 48, height: 30, background: "#fff" }} />}
                </div>
              </div>
            </div>

            <div style={{ position: "relative" }}>
              {/* Weekends and breaks tint whole columns; events and today are lines down the chart, under the bars. */}
              <div style={{ position: "absolute", left: labelW, top: 0, width: trackW, bottom: 0, pointerEvents: "none" }}>
                {unit === "days" && days.map((d, i) => d.isWeekend && <span key={d.date} style={{ position: "absolute", left: i * dayW, width: dayW, top: 0, bottom: 0, background: "rgba(150,150,165,.13)" }} />)}
                {chart.breaks.map((b) => <span key={b.name + b.from} title={b.name} style={{ position: "absolute", left: b.from * dayW, width: (b.to - b.from + 1) * dayW, top: 0, bottom: 0, background: "rgba(255,163,0,.09)" }} />)}
              </div>
              <div style={{ position: "absolute", left: labelW, top: 0, width: trackW, bottom: 0, pointerEvents: "none", zIndex: 1 }}>
                {chart.events.map((e) => <span key={e.date + e.name} title={`${e.name}: ${shortDate(e.date)}`} style={{ position: "absolute", left: e.column * dayW + (dayW - 4) / 2, width: 4, top: 0, bottom: 0, background: e.color, opacity: 0.55 }} />)}
                {chart.todayColumn >= 0 && <span title={`Today, ${shortDate(today)}`} style={{ position: "absolute", left: chart.todayColumn * dayW + (dayW - 2) / 2, width: 2, top: 0, bottom: 0, background: "#fff" }} />}
              </div>

              {chart.groups.map((g) => {
                // Every row but the last in a subteam has a thin line under it.
                const lastItem = g.projects.length ? -1 : g.items.length - 1;
                return (
                  <Fragment key={g.name}>
                    <div style={{ display: "flex", height: GROUP_ROW, alignItems: "center", borderTop: "1px solid #33333f", position: "relative", background: "#181820" }}>
                      {labelCell({ paddingLeft: 10, overflow: "visible", fontFamily: "Karnivore, Orbitron, sans-serif", fontWeight: 800, fontSize: 12, letterSpacing: "0.08em", textTransform: "uppercase" }, g.name)}
                      <div data-k="row" data-track="" data-group={g.name} data-pid="" title={canAdd ? "Drag across empty days to add a season task" : undefined} style={{ position: "relative", width: trackW, height: GROUP_ROW, flex: "none", cursor: canAdd ? "cell" : "default" }}>
                        {ghost && !ghost.projectId && ghost.group === g.name && <span className="gnt-ghost" style={{ top: 6, height: 14, ...barStyle(ghost.s, ghost.e) }} />}
                      </div>
                    </div>
                    {adding && adding.group === g.name && !adding.projectId && newTaskRow(adding, 0)}
                    {g.items.map((item, i) => itemRow(item, `${g.name}:${i}`, 0, "#ffa300", i === lastItem, g.name))}
                    {g.projects.map((p) => projectBlock(p, g.name))}
                  </Fragment>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {menu && (
        <>
          <button type="button" className="ica-ctx-backdrop" aria-label="Close the menu" onClick={() => setMenu(null)} onContextMenu={(e) => { e.preventDefault(); setMenu(null); }} />
          <div className="ica-menu-list ica-ctx" role="menu" style={{ left: menu.x, top: menu.y }} onKeyDown={(e) => e.key === "Escape" && setMenu(null)}>
            {menu.items.map((item) => (
              <button key={item.label} type="button" role="menuitem" className={item.danger ? "is-danger" : undefined} onClick={() => { setMenu(null); item.run(); }}>{item.label}</button>
            ))}
          </div>
        </>
      )}
      <Legend />
    </Screen>
  );
}

function countTasks(items: GanttItem[]): number {
  return items.filter((i) => i.kind === "task").length;
}

/** What the colours and marks on the chart mean. */
function Legend() {
  const swatch = (child: ReactNode) => <span className="gnt-swatch">{child}</span>;
  const row = (mark: ReactNode, text: string) => <span className="gnt-legend-row">{swatch(mark)}{text}</span>;
  const bar = (background: string) => <span style={{ width: 22, height: 10, borderRadius: 2, background }} />;
  return (
    <div className="gnt-legend">
      <div>
        <span className="gnt-legend-head">Status</span>
        {row(bar(STATUS_COLORS.done), "Done")}
        {row(bar(STATUS_COLORS["in-progress"]), "In progress")}
        {row(bar(STATUS_COLORS["not-started"]), "Not started")}
      </div>
      <div>
        <span className="gnt-legend-head">Items</span>
        {row(<span style={{ width: 22, height: 12, boxSizing: "border-box", border: "2px solid #ffa300", borderRadius: 3, background: "rgba(255,163,0,.14)" }} />, "Project")}
        {row(<span style={{ color: "#ffa300", fontSize: 14 }}>◆</span>, "Milestone")}
        {row(<span style={{ width: 4, height: 14, borderRadius: 2, background: "#4054e4" }} />, "Event or competition")}
      </div>
      <div>
        <span className="gnt-legend-head">Calendar</span>
        {row(bar("rgba(255,163,0,.35)"), "Break")}
        {row(bar("rgba(150,150,165,.3)"), "Weekend")}
        {row(<span style={{ width: 2, height: 14, background: "#fff" }} />, "Today")}
      </div>
    </div>
  );
}
