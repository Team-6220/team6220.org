// Log: everything marked done, reopened, edited, commented on or cancelled, by day (design: S_ica_log).
import { useEffect, useMemo, useState } from "react";
import { icarus, ops, type HistoryEntry, type LogKind, type LogRow, type Task, type TaskComment } from "@team6220/data";
import { Chips, DataTable, FilterMenu, Pill, PageHeader, Screen, SearchBox, Section, Toggle, type Column, type Tone } from "@team6220/ui";
import { Message, taskHref, type IcarusScreenData } from "./shared";

const KINDS: { id: "" | LogKind; label: string }[] = [
  { id: "", label: "All events" }, { id: "started", label: "Started" }, { id: "done", label: "Done" }, { id: "edited", label: "Edited" },
  { id: "comment", label: "Comments" }, { id: "reopened", label: "Reopened" }, { id: "cancelled", label: "Cancelled" },
];
const TONES: Record<LogKind, Tone> = { started: "blue", done: "ok", edited: "calm", comment: "calm", reopened: "bad", cancelled: "calm", project: "blue" };

export function Log({ data }: { data: IcarusScreenData }) {
  const { me, season, projects, people } = data;
  const [rows, setRows] = useState<LogRow[] | null>(null);
  const [search, setSearch] = useState("");
  const [kind, setKind] = useState<"" | LogKind>("");
  const [subteams, setSubteams] = useState<string[]>([]);
  const [who, setWho] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [mine, setMine] = useState(false);

  // The history and the comments are read when the screen opens, and again after every change made here.
  useEffect(() => {
    Promise.all([ops.store().list<HistoryEntry>("ops_history"), ops.store().list<TaskComment>("icarus_comments")]).then(
      ([history, comments]) => setRows(icarus.buildLog({ history, comments, tasks: data.data.tasks })),
      () => setRows([]),
    );
  }, [data.data.tasks]);

  const tasks = useMemo(() => new Map(data.data.tasks.map((t) => [t._id, t])), [data.data.tasks]);
  const taskOf = (row: LogRow): Task | undefined => (row.recordKind === "task" ? tasks.get(row.recordId) : undefined);

  const shown = (rows ?? []).filter((row) => {
    const task = taskOf(row);
    // The log is of the season on screen: its tasks, and the projects.
    if (row.recordKind === "task" && (!task || (season && task.seasonId !== season._id))) return false;
    const project = row.recordKind === "project" ? projects.find((p) => p._id === row.recordId) : projects.find((p) => p._id === task?.projectId);
    const name = row.recordKind === "project" ? `p${project?.number ?? ""} ${project?.name ?? ""}` : `${task ? icarus.taskLabel(task) : ""} ${task?.title ?? ""}`;
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    return (
      (!kind || row.kind === kind) &&
      words.every((w) => `${name} ${row.label} ${row.actorName}`.toLowerCase().includes(w)) &&
      (!subteams.length || (task && (task.subteams.length ? task.subteams.some((s) => subteams.includes(s)) : subteams.includes("Whole team")))) &&
      (!who.length || who.includes(row.actorId)) &&
      (!projectIds.length || (project && projectIds.includes(project._id))) &&
      (!mine || task?.ownerIds.includes(me.id))
    );
  });
  const now = new Date();
  const groups = [...new Set(shown.map((r) => icarus.dayGroup(r.at, now)))].map((name) => ({ name, rows: shown.filter((r) => icarus.dayGroup(r.at, now) === name) }));

  const columns: Column<LogRow>[] = [
    {
      key: "task", label: "Task", width: "minmax(0, 2fr)",
      render: (row) => {
        if (row.recordKind === "project") {
          const p = projects.find((x) => x._id === row.recordId);
          return p ? <a className="k-link" href={`/apps/icarus/projects?p=${encodeURIComponent(p._id)}`} style={{ color: p.color || icarus.DEFAULT_PROJECT_COLOR }}>p{p.number} {p.name}</a> : "A project";
        }
        const task = taskOf(row)!;
        return <a className="k-link" href={taskHref(task)}>{icarus.taskLabel(task)} {task.title}</a>;
      },
    },
    { key: "label", label: "Event", width: "minmax(0, 1.4fr)", render: (row) => <Pill tone={TONES[row.kind]}>{row.label}</Pill> },
    { key: "actorName", label: "Who", width: "minmax(0, 1fr)" },
    { key: "at", label: "Date", width: "minmax(0, 1.2fr)", render: (row) => new Date(row.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) },
    { key: "days", label: "Time taken", width: "100px", render: (row) => (row.days === null ? "—" : `${row.days} day${row.days === 1 ? "" : "s"}`) },
  ];

  return (
    <Screen>
      <PageHeader title="Log" sub={`${season?.name ?? "No season yet"} · everything marked done, reopened, or cancelled`} />
      <Message message={data.message} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search t42 or words" />
      <div className="ica-filters">
        <Chips items={KINDS} value={kind} onChange={setKind} />
        <div className="k-chips">
          <FilterMenu label="Subteam" options={[...data.subteams, "Whole team"].map((s) => ({ id: s, label: s }))} selected={subteams} onChange={setSubteams} />
          <FilterMenu label="People" options={people.map((p) => ({ id: p.memberId, label: p.name }))} selected={who} onChange={setWho} />
          <FilterMenu label="Project" options={projects.map((p) => ({ id: p._id, label: `p${p.number} ${p.name}` }))} selected={projectIds} onChange={setProjectIds} />
        </div>
        <Toggle label="Just my tasks" checked={mine} onChange={setMine} />
      </div>
      {rows === null && <p className="k-hint" role="status">Loading…</p>}
      {rows !== null && groups.length === 0 && <p className="k-hint">Nothing matches.</p>}
      {groups.map(({ name, rows: list }) => (
        <Section key={name} title={name}>
          <DataTable columns={columns} rows={list} rowKey={(r) => r.id} empty="" />
        </Section>
      ))}
    </Screen>
  );
}
