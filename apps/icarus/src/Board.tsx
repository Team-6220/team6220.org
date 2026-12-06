// The Kanban board (design: S_ica_board). Columns are status by default; drag a card to another column to change it.
// A column is a status, a subteam, a person or a label, and dropping a card on it sets that on the task.
import { useState, type DragEvent } from "react";
import { icarus, type Task, type TaskStatus } from "@team6220/data";
import { Chips, PageHeader, Screen } from "@team6220/ui";
import { NewMenu } from "./Menu";
import { Message, shortDate, taskHref, usePhone, type IcarusScreenData } from "./shared";

type Columns = "status" | "subteam" | "people" | "label";
type Scope = "all" | "subteam" | "mine";

interface Column {
  id: string;
  name: string;
  dot: string;
  /** The tasks that belong in the column. */
  has: (t: Task) => boolean;
  /** What dropping a task here changes. */
  drop: (t: Task, from: string) => Partial<Task>;
}

const STATUS_COLUMNS: { status: TaskStatus; dot: string }[] = [
  { status: "not-started", dot: "#c5c6cd" },
  { status: "in-progress", dot: "#4054e4" },
  { status: "done", dot: "#9be0a9" },
  { status: "cancelled", dot: "#4e4a5b" },
];
const WHOLE_TEAM = "Whole team";
const NO_LABEL = "No label";
const UNASSIGNED = "Unassigned";

export function Board({ data }: { data: IcarusScreenData }) {
  const { me, tasks, projects, people, subteams, today } = data;
  // A phone only looks: no dragging cards and no quick "done" button. Changes are made on the task's page.
  const phone = usePhone();
  const [mode, setMode] = useState<Columns>("status");
  const [projectId, setProjectId] = useState("");
  const [scope, setScope] = useState<Scope>("all");
  const [dragging, setDragging] = useState<{ id: string; from: string } | null>(null);

  const visible = tasks.filter((t) => (scope !== "subteam" || t.subteams.some((s) => me.subteams.includes(s))) && (scope !== "mine" || t.ownerIds.includes(me.id)));

  const columns: Column[] =
    mode === "status"
      ? STATUS_COLUMNS.map(({ status, dot }) => ({ id: status, name: icarus.STATUS_LABELS[status], dot, has: (t) => t.status === status, drop: () => ({ status }) }))
      : mode === "subteam"
        ? [...subteams, WHOLE_TEAM].map((name) => ({ id: name, name, dot: "#ffa300", has: (t) => (name === WHOLE_TEAM ? t.subteams.length === 0 : t.subteams.includes(name)), drop: () => ({ subteams: name === WHOLE_TEAM ? [] : [name] }) }))
        : mode === "people"
          ? [...people.filter((p) => visible.some((t) => t.ownerIds.includes(p.memberId))).map((p) => ({ id: p.memberId, name: p.name, dot: "#ffa300", has: (t: Task) => t.ownerIds.includes(p.memberId), drop: () => ({ ownerIds: [p.memberId] }) })),
            { id: UNASSIGNED, name: UNASSIGNED, dot: "#4e4a5b", has: (t: Task) => t.ownerIds.length === 0, drop: () => ({ ownerIds: [] }) }]
          : [...[...new Set(tasks.flatMap((t) => t.labels ?? []))].sort().map((label) => ({
              id: label, name: label, dot: "#ffa300", has: (t: Task) => (t.labels ?? []).includes(label),
              // Moving a card from one label to another swaps them; the card's other labels stay.
              drop: (t: Task, from: string) => ({ labels: [...new Set([...(t.labels ?? []).filter((l) => l !== from), label])] }),
            })),
            { id: NO_LABEL, name: NO_LABEL, dot: "#4e4a5b", has: (t: Task) => (t.labels ?? []).length === 0, drop: (t: Task, from: string) => ({ labels: (t.labels ?? []).filter((l) => l !== from) }) }];

  function move(task: Task, column: Column) {
    if (!data.canMove(task) || column.has(task)) return;
    void data.patchTask(task, column.drop(task, dragging?.from ?? ""));
  }
  const markDone = (task: Task) => data.patchTask(task, { status: "done" });

  function grid(list: Task[]) {
    return (
      <div className="ica-board-grid" style={{ gridTemplateColumns: `repeat(${mode === "status" ? 4 : Math.min(columns.length, 5)}, minmax(0, 1fr))` }}>
        {columns.map((column) => {
          const cards = list.filter(column.has);
          return (
            <section
              key={column.id}
              className="ica-col"
              data-col={column.name}
              onDragOver={(e: DragEvent) => e.preventDefault()}
              onDrop={(e: DragEvent) => {
                e.preventDefault();
                const task = list.find((t) => t._id === dragging?.id);
                setDragging(null);
                if (task) move(task, column);
              }}
            >
              <header>
                <span className="ica-dot" style={{ background: column.dot }} />
                <strong>{column.name}</strong>
                <span className="ica-count">{cards.length}</span>
              </header>
              {cards.map((t) => (
                <div
                  key={t._id}
                  className="ica-card"
                  draggable={!phone && data.canMove(t)}
                  onDragStart={() => setDragging({ id: t._id, from: column.id })}
                  onDragEnd={() => setDragging(null)}
                >
                  <a href={taskHref(t)} className="ica-card-main">
                    <span><span className="ica-num">{icarus.taskLabel(t)}</span> {t.title}</span>
                    <span className="ica-card-meta">
                      <span>{t.subteams.join(", ") || WHOLE_TEAM}</span>
                      <span>{shortDate(t.dueDate)}{t.dueDate && t.dueDate < today && t.status !== "done" && t.status !== "cancelled" ? " · late" : ""}</span>
                    </span>
                  </a>
                  {!phone && data.canMove(t) && t.status !== "done" && t.status !== "cancelled" && (
                    <button type="button" className="ica-card-done" title="Mark as done" aria-label="Mark as done" onClick={() => void markDone(t)}>
                      <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                    </button>
                  )}
                </div>
              ))}
            </section>
          );
        })}
      </div>
    );
  }

  const season = visible.filter((t) => !t.projectId || !projects.some((p) => p._id === t.projectId));
  const projectBoxes = projects.filter((p) => (!projectId || p._id === projectId) && visible.some((t) => t.projectId === p._id));

  return (
    <Screen>
      <PageHeader
        title="Kanban board"
        sub="Drag a card to change its status"
        actions={
          <>
            <label className="ica-inline">
              Columns
              <select aria-label="Columns" value={mode} onChange={(e) => setMode(e.target.value as Columns)}>
                <option value="status">Status</option>
                <option value="subteam">Subteam</option>
                <option value="people">People</option>
                <option value="label">Label</option>
              </select>
            </label>
            {me.roles.team && <NewMenu canProject={me.roles.lead} />}
          </>
        }
      />
      <Message message={data.message} />
      <label className="ica-inline ica-inline--strong">
        Project
        <select aria-label="Project" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
          <option value="">All</option>
          {projects.map((p) => <option key={p._id} value={p._id}>p{p.number} {p.name}</option>)}
        </select>
      </label>
      <Chips items={[{ id: "all", label: "All subteams" }, { id: "subteam", label: "My subteam" }, { id: "mine", label: "My tasks" }]} value={scope} onChange={setScope} />
      <div className="ica-board">
        {!projectId && <><h3>Season tasks</h3>{grid(season)}</>}
        {projectBoxes.map((p) => {
          const color = p.color || icarus.DEFAULT_PROJECT_COLOR;
          return (
            <div key={p._id} className="ica-pitbox" style={{ borderColor: color, background: `${color}14` }}>
              <h3><span className="ica-tag" style={{ background: color }}>PROJECT</span><span style={{ color }}>p{p.number}</span> {p.name}</h3>
              {grid(visible.filter((t) => t.projectId === p._id))}
            </div>
          );
        })}
      </div>
    </Screen>
  );
}
