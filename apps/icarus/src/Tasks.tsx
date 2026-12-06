// Tasks: every task of the season in tables, by project, with search and filters (design: S_ica_all).
import { useMemo, useState } from "react";
import { icarus, type Task, type TaskStatus } from "@team6220/data";
import { Btn, DataTable, FilterMenu, Note, PageHeader, Screen, SearchBox, StatusChip, Tabs, Toggle, TreeName, type Column, type Tone } from "@team6220/ui";
import { NewMenu } from "./Menu";
import { Message, shortDate, taskHref, type IcarusScreenData } from "./shared";

const STATUS_TONES: Record<TaskStatus, Tone> = { "not-started": "calm", "in-progress": "blue", done: "ok", cancelled: "calm" };
const STATUSES: TaskStatus[] = ["not-started", "in-progress", "done", "cancelled"];
const isOpen = (t: Pick<Task, "status">) => t.status !== "done" && t.status !== "cancelled";
const WHOLE_TEAM = "Whole team";

export function Tasks({ data }: { data: IcarusScreenData }) {
  const { me, season, tasks, projects, people, today } = data;
  const [search, setSearch] = useState("");
  const [subteams, setSubteams] = useState<string[]>([]);
  const [owners, setOwners] = useState<string[]>([]);
  const [projectIds, setProjectIds] = useState<string[]>([]);
  const [mine, setMine] = useState(false);
  const [tab, setTab] = useState<"open" | "closed">("open");

  const matches = (t: Task) => {
    const words = search.toLowerCase().split(/\s+/).filter(Boolean);
    const text = `${icarus.taskLabel(t)} ${t.title} ${t.notes} ${t.description} ${(t.labels ?? []).join(" ")}`.toLowerCase();
    return (
      words.every((w) => text.includes(w)) &&
      (!subteams.length || (t.subteams.length ? t.subteams.some((s) => subteams.includes(s)) : subteams.includes(WHOLE_TEAM))) &&
      (!owners.length || t.ownerIds.some((id) => owners.includes(id))) &&
      (!projectIds.length || projectIds.includes(t.projectId)) &&
      (!mine || t.ownerIds.includes(me.id))
    );
  };
  const filtered = useMemo(() => tasks.filter(matches), [tasks, search, subteams, owners, projectIds, mine]);
  const open = filtered.filter(isOpen), closed = filtered.filter((t) => !isOpen(t));
  const shown = (tab === "open" ? open : closed).slice().sort(icarus.byNumber);
  const unscheduled = shown.filter((t) => !t.startDate && !t.dueDate);
  const scheduled = shown.filter((t) => t.startDate || t.dueDate);

  function setStatus(task: Task, status: TaskStatus) {
    void data.run(async () => { await icarus.saveTask({ ...task, status }, me, data.data.tasks); });
  }

  const columns: Column<Task>[] = [
    {
      key: "title", label: "Task", width: "minmax(0, 2fr)", menu: ["text"], value: (t) => t.title,
      render: (t) => {
        const link = <a className="k-link" href={taskHref(t)}><span className={t.parentId ? "ica-num" : undefined}>{icarus.taskLabel(t)}</span> {t.title}</a>;
        const parent = shown.find((p) => p._id === t.parentId);
        if (!parent) return link;
        const siblings = shown.filter((s) => s.parentId === t.parentId);
        return <TreeName last={siblings.at(-1)?._id === t._id}>{link}</TreeName>;
      },
    },
    { key: "subteam", label: "Subteam", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (t) => t.subteams.join(", ") || WHOLE_TEAM, render: (t) => t.subteams.join(", ") || WHOLE_TEAM },
    { key: "people", label: "People", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (t) => data.names(t.ownerIds) || "Unclaimed", render: (t) => data.names(t.ownerIds) || "Unclaimed" },
    { key: "due", label: "Due", width: "80px", menu: ["date"], value: (t) => t.dueDate, render: (t) => shortDate(t.dueDate) || "—" },
    {
      key: "status", label: "", width: "120px", value: (t) => icarus.STATUS_LABELS[t.status],
      render: (t) => {
        const overdue = isOpen(t) && !!t.dueDate && t.dueDate < today;
        const options = [...(overdue ? [{ label: "Overdue", tone: "bad" as Tone }] : []), ...STATUSES.map((s) => ({ label: icarus.STATUS_LABELS[s], tone: STATUS_TONES[s] }))];
        return (
          <StatusChip
            value={overdue ? "Overdue" : icarus.STATUS_LABELS[t.status]}
            options={options}
            disabled={!data.canMove(t)}
            onChange={(label) => { const next = STATUSES.find((s) => icarus.STATUS_LABELS[s] === label); if (next && next !== t.status) setStatus(t, next); }}
          />
        );
      },
    },
  ];

  const table = (rows: Task[], empty: string) => (
    <DataTable
      columns={columns}
      rows={rows}
      rowKey={(t) => t._id}
      statusKey="status"
      empty={empty}
      actionsLabel={tab === "open" ? "Mark done" : "Reopen"}
      actionsWidth="74px"
      actions={(t) => data.canMove(t) && (tab === "open" ? <Btn small icon="done" onClick={() => setStatus(t, "done")} /> : <Btn small onClick={() => setStatus(t, "not-started")}>Reopen</Btn>)}
    />
  );
  const section = (title: string, rows: Task[], extra?: React.ReactNode) => (
    <section key={title} className="k-section">
      <div className="k-section-head"><h3 className="k-label">{title} · {rows.length}</h3></div>
      {extra}
      {table(rows, "Nothing here.")}
    </section>
  );

  const seasonTasks = scheduled.filter((t) => !t.projectId || !projects.some((p) => p._id === t.projectId));
  const projectSections = projects.map((p) => ({ project: p, rows: scheduled.filter((t) => t.projectId === p._id) })).filter((s) => s.rows.length);

  return (
    <Screen>
      <PageHeader title="Tasks" sub={season ? `${season.name} · ${tasks.length} tasks` : "No season yet"} actions={me.roles.team && <NewMenu canProject={me.roles.lead} />} />
      <Message message={data.message} />
      <SearchBox value={search} onChange={setSearch} placeholder="Search t42 or words" />
      <div className="ica-filters">
        <div className="k-chips">
          <FilterMenu label="Subteam" options={[...data.subteams, WHOLE_TEAM].map((s) => ({ id: s, label: s }))} selected={subteams} onChange={setSubteams} />
          <FilterMenu label="People" options={people.map((p) => ({ id: p.memberId, label: p.name }))} selected={owners} onChange={setOwners} />
          <FilterMenu label="Project" options={projects.map((p) => ({ id: p._id, label: `p${p.number} ${p.name}` }))} selected={projectIds} onChange={setProjectIds} />
        </div>
        <Toggle label="Just my tasks" checked={mine} onChange={setMine} />
        <Tabs items={[{ id: "open", label: `Open ${open.length}` }, { id: "closed", label: `Closed ${closed.length}` }]} value={tab} onChange={setTab} />
      </div>
      {seasonTasks.length > 0 || (projectSections.length === 0 && unscheduled.length === 0) ? section("Season tasks", seasonTasks) : null}
      {projectSections.map(({ project, rows }) => section(`p${project.number} ${project.name} · project`, rows))}
      {unscheduled.length > 0 &&
        section("No dates", unscheduled, (
          <Note>These tasks have no dates, so they are not on the Gantt chart. A task needs at least one date to appear there: with only a due date it starts the day it was added, and with only a start date it runs to the end of the season.</Note>
        ))}
    </Screen>
  );
}
