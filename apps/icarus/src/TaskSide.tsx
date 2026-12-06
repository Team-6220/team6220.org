// The right-hand column of a task page: status, people, labels, project, subteam, dates, relationships, the GitHub
// issue, and the materials the task needs (design: S_ica_task). Each section shows its value; the ⚙ opens its editor.
import { useEffect, useState, type ReactNode } from "react";
import { icarus, production, stock, type Draft, type MaterialNeed, type Part, type StockItem, type Task, type TaskStatus } from "@team6220/data";
import { Btn, StatusChip, type Tone } from "@team6220/ui";
import { labelColors } from "./labels";
import { shortDate, taskHref, type IcarusScreenData } from "./shared";

export interface SideProps {
  data: IcarusScreenData;
  draft: Draft<Task>;
  set: (changes: Partial<Draft<Task>>) => void;
  /** The saved task, or null for a task that isn't saved yet. */
  saved: Task | null;
  canEdit: boolean;
}

const STATUSES: TaskStatus[] = ["not-started", "in-progress", "done", "cancelled"];
const TONES: Record<TaskStatus, Tone> = { "not-started": "calm", "in-progress": "blue", done: "ok", cancelled: "calm" };

/** A titled block of the sidebar. The ⚙ turns the section's editor on and off. */
function Section({ title, edit, children }: { title: string; edit?: (close: () => void) => ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="ica-side-section">
      {edit ? (
        // The whole heading, from the words to the gear, opens the editor (like GitHub's sidebar).
        <button type="button" className="ica-side-head ica-side-head--edit" title="Edit" aria-label={`Edit ${title.toLowerCase()}`} aria-expanded={open} onClick={() => setOpen(!open)}>
          <span>{title}</span>
          <span aria-hidden="true">⚙</span>
        </button>
      ) : (
        <div className="ica-side-head"><span>{title}</span></div>
      )}
      <div className="ica-side-body">{open && edit ? edit(() => setOpen(false)) : children}</div>
    </div>
  );
}

export function TaskSide(props: SideProps) {
  const { data, draft, set, saved, canEdit } = props;
  const { me, people, projects } = data;
  const project = projects.find((p) => p._id === draft.projectId);
  const seasonTasks = data.data.tasks.filter((t) => t.seasonId === draft.seasonId);
  const subtasks = saved ? seasonTasks.filter((t) => t.parentId === saved._id) : [];

  return (
    <div className="ica-side">
      <Section title="Status">
        <StatusChip
          value={icarus.STATUS_LABELS[draft.status]}
          options={STATUSES.map((s) => ({ label: icarus.STATUS_LABELS[s], tone: TONES[s] }))}
          disabled={!canEdit}
          onChange={(label) => set({ status: STATUSES.find((s) => icarus.STATUS_LABELS[s] === label)! })}
        />
      </Section>

      <Section title="People" edit={canEdit ? () => <PeopleEditor {...props} /> : undefined}>
        {draft.ownerIds.length === 0 && <span className="k-hint">No one yet</span>}
        {draft.ownerIds.map((id) => people.find((p) => p.memberId === id)).filter(Boolean).map((p) => `@${p!.username || p!.name}`).join(" · ")}
        {canEdit && me.roles.team && !draft.ownerIds.includes(me.id) && <><br /><button type="button" className="k-link" onClick={() => set({ ownerIds: [...draft.ownerIds, me.id] })}>Add yourself</button></>}
      </Section>

      <Section title="Labels" edit={canEdit ? () => <LabelsEditor {...props} /> : undefined}>
        {(draft.labels ?? []).length === 0 && <span className="k-hint">None</span>}
        {(draft.labels ?? []).map((label) => <span key={label} className="ica-label" style={labelColors(label)}>{label}</span>)}
      </Section>

      <Section title="Project" edit={canEdit ? () => (
        <select aria-label="Project" className="k-input" value={draft.projectId} onChange={(e) => set({ projectId: e.target.value })}>
          <option value="">No project</option>
          {projects.map((p) => <option key={p._id} value={p._id}>p{p.number} {p.name}</option>)}
        </select>
      ) : undefined}>
        {project ? <><a href={`/apps/icarus/projects?p=${encodeURIComponent(project._id)}`} style={{ color: project.color || icarus.DEFAULT_PROJECT_COLOR }}>p{project.number}</a> {project.name}</> : <span className="k-hint">None</span>}
      </Section>

      <Section title="Subteam" edit={canEdit ? () => (
        <div className="k-stack" style={{ gap: 6 }}>
          {data.subteams.map((name) => (
            <label key={name} className="k-toggle">
              <input type="checkbox" checked={draft.subteams.includes(name)} onChange={() => set({ subteams: draft.subteams.includes(name) ? draft.subteams.filter((s) => s !== name) : [...draft.subteams, name] })} />
              {name}
            </label>
          ))}
        </div>
      ) : undefined}>
        {draft.subteams.join(", ") || "Whole team"}
      </Section>

      <Section title="Dates">
        <DatesEditor {...props} />
      </Section>

      <Section title="Relationships" edit={canEdit ? () => <RelationsEditor {...props} /> : undefined}>
        <Relations {...props} subtasks={subtasks} />
      </Section>

      {saved && <Section title="Development"><Development data={data} task={saved} /></Section>}

      <Section title="Needs materials" edit={canEdit ? () => <MaterialsEditor {...props} /> : undefined}>
        <Materials {...props} />
      </Section>
      {saved && <Parts task={saved} projectId={draft.projectId} />}
    </div>
  );
}

// ----- people and labels -----

function PeopleEditor({ data, draft, set }: SideProps) {
  const [typed, setTyped] = useState("");
  const words = typed.replace(/^@/, "").trim().toLowerCase();
  const matches = data.people.filter((p) => !draft.ownerIds.includes(p.memberId) && (!words || p.name.toLowerCase().includes(words) || (p.username ?? "").includes(words))).slice(0, 8);
  return (
    <div className="k-stack" style={{ gap: 6 }}>
      <div className="k-row">
        {draft.ownerIds.map((id) => {
          const p = data.people.find((x) => x.memberId === id);
          return <span key={id} className="ica-label" style={labelColors("person")}>@{p?.username || p?.name || "former member"}<button type="button" aria-label={`Remove ${p?.name ?? "member"}`} onClick={() => set({ ownerIds: draft.ownerIds.filter((x) => x !== id) })}>×</button></span>;
        })}
      </div>
      <input className="k-input" value={typed} placeholder="Type @ and a name" aria-label="Add a person" onChange={(e) => setTyped(e.target.value)} />
      {typed && (
        <div className="ica-pick">
          {matches.length === 0 && <span className="k-hint">Nobody matches.</span>}
          {matches.map((p) => <button key={p.memberId} type="button" onClick={() => (set({ ownerIds: [...draft.ownerIds, p.memberId] }), setTyped(""))}><b>@{p.username || p.name}</b> {p.name}</button>)}
        </div>
      )}
    </div>
  );
}

function LabelsEditor({ data, draft, set }: SideProps) {
  const [typed, setTyped] = useState("");
  const labels = draft.labels ?? [];
  const known = [...new Set(data.data.tasks.flatMap((t) => t.labels ?? []))].filter((l) => !labels.includes(l)).sort();
  const add = (label: string) => {
    const clean = label.trim().toLowerCase().slice(0, 30);
    if (clean && !labels.includes(clean)) set({ labels: [...labels, clean] });
    setTyped("");
  };
  return (
    <div className="k-stack" style={{ gap: 6 }}>
      <div className="k-row">
        {labels.map((label) => <span key={label} className="ica-label" style={labelColors(label)}>{label}<button type="button" aria-label={`Remove ${label}`} onClick={() => set({ labels: labels.filter((l) => l !== label) })}>×</button></span>)}
      </div>
      <input className="k-input" value={typed} list="ica-known-labels" placeholder="Add a label, then Enter" aria-label="Add a label"
        onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(typed); } }} onBlur={() => add(typed)} />
      <datalist id="ica-known-labels">{known.map((l) => <option key={l} value={l} />)}</datalist>
    </div>
  );
}

// ----- dates -----

function DatesEditor({ data, draft, set, canEdit }: SideProps) {
  const project = data.projects.find((p) => p._id === draft.projectId);
  const range = project?.startDate && project.endDate ? `${shortDate(project.startDate)} to ${shortDate(project.endDate)}` : "";
  return (
    <>
      <div className="ica-dates">
        <label>Start date<input type="date" className="k-input" value={draft.startDate} min={project?.startDate || undefined} max={project?.endDate || undefined} disabled={!canEdit} onChange={(e) => set({ startDate: e.target.value })} /></label>
        <label>Due date<input type="date" className="k-input" value={draft.dueDate} min={draft.startDate || project?.startDate || undefined} max={project?.endDate || undefined} disabled={!canEdit} onChange={(e) => set({ dueDate: e.target.value })} /></label>
      </div>
      <p className="k-hint">
        A task needs at least one date to show on the Gantt chart. With only a due date, it starts the day it was added. With only a start date, it runs to the end of the season.
        {range && ` A task in a project stays inside the project dates (${range}).`}
      </p>
    </>
  );
}

// ----- relationships -----

function Relations({ draft, saved, data, subtasks }: SideProps & { subtasks: Task[] }) {
  const all = data.data.tasks;
  const relations = icarus.relationsOf({ _id: saved?._id ?? "", blockedBy: draft.blockedBy, related: draft.related ?? [] }, all);
  const done = subtasks.filter((t) => t.status === "done").length;
  return (
    <div className="k-stack" style={{ gap: 4 }}>
      {relations.length === 0 && subtasks.length === 0 && <span className="k-hint">None</span>}
      {relations.map(({ type, task }) => (
        <span key={`${type}-${task._id}`}>{icarus.RELATION_LABELS[type]} <a href={taskHref(task)} className="ica-num">{icarus.taskLabel(task)}</a> {task.title}</span>
      ))}
      {subtasks.length > 0 && <span>Sub-tasks: {done} of {subtasks.length} done</span>}
      {subtasks.map((t) => <a key={t._id} href={taskHref(t)} className="ica-sub"><span className="ica-num">{icarus.taskLabel(t)}</span> {t.title}</a>)}
    </div>
  );
}

function RelationsEditor({ data, draft, set, saved }: SideProps) {
  const [type, setType] = useState<icarus.RelationType>("needs");
  const [other, setOther] = useState("");
  const all = data.data.tasks.filter((t) => t.seasonId === draft.seasonId);
  const relations = icarus.relationsOf({ _id: saved?._id ?? "", blockedBy: draft.blockedBy, related: draft.related ?? [] }, all);
  const linkable = all.filter((t) => t._id !== saved?._id && !relations.some((r) => r.task._id === t._id));
  // "Blocks t7" is kept on t7 ("needs completion of this task"), so it is saved on the other task right away.
  const saveOther = (task: Task, blockedBy: string[]) => void data.run(async () => { await icarus.saveTask({ ...task, blockedBy }, data.me, data.data.tasks); });
  return (
    <div className="k-stack" style={{ gap: 6 }}>
      {relations.map(({ type: t, task }) => (
        <span key={`${t}-${task._id}`}>
          {icarus.RELATION_LABELS[t]} <b>{icarus.taskLabel(task)}</b> {task.title}{" "}
          <button type="button" className="ica-x" aria-label="Remove relation" onClick={() => {
            if (t === "needs") set({ blockedBy: draft.blockedBy.filter((id) => id !== task._id) });
            if (t === "related") set({ related: (draft.related ?? []).filter((id) => id !== task._id) });
            if (t === "blocks" && saved) saveOther(task, task.blockedBy.filter((id) => id !== saved._id));
          }}>×</button>
        </span>
      ))}
      <select className="k-input" aria-label="Kind of relation" value={type} onChange={(e) => setType(e.target.value as icarus.RelationType)}>
        <option value="needs">{icarus.RELATION_LABELS.needs}</option>
        {saved && <option value="blocks">{icarus.RELATION_LABELS.blocks}</option>}
        <option value="related">{icarus.RELATION_LABELS.related}</option>
      </select>
      <select className="k-input" aria-label="Task" value={other} onChange={(e) => setOther(e.target.value)}>
        <option value="">Choose a task…</option>
        {linkable.map((t) => <option key={t._id} value={t._id}>{icarus.taskLabel(t)} {t.title}</option>)}
      </select>
      <Btn small disabled={!other} onClick={() => {
        if (type === "needs") set({ blockedBy: [...draft.blockedBy, other] });
        if (type === "related") set({ related: [...(draft.related ?? []), other] });
        if (type === "blocks" && saved) { const task = all.find((t) => t._id === other)!; saveOther(task, [...task.blockedBy, saved._id]); }
        setOther("");
      }}>Add</Btn>
    </div>
  );
}

// ----- the GitHub issue -----

/** The task's GitHub issue, or buttons to open or link one (Leads connect a project to a repository on the Projects screen). */
function Development({ data, task }: { data: IcarusScreenData; task: Task }) {
  const project = data.projects.find((p) => p._id === task.projectId);
  const issue = task.githubIssue;
  const [busy, setBusy] = useState(false);
  const synced = !!issue && (task.updatedAt ?? "") <= issue.syncedAt;
  const act = (work: () => Promise<string>) => { setBusy(true); void data.run(work).finally(() => setBusy(false)); };

  return (
    <div className="k-stack" style={{ gap: 10 }}>
      {issue ? (
        <div className="k-stack" style={{ gap: 4 }}>
          <span className="k-hint">A task with an issue</span>
          <span className="ica-issue">
            <span className={`ica-sync${synced ? " ica-sync--ok" : ""}`} title={synced ? "Confirmed synced with GitHub" : "Changed here; it will reach GitHub within 5 minutes"} aria-label={synced ? "Synced" : "Waiting to sync"} />
            <a href={issue.url} target="_blank" rel="noreferrer">{issue.repo}#{issue.number}</a>
          </span>
        </div>
      ) : (
        <div className="k-stack" style={{ gap: 6 }}>
          <span className="k-hint">A task with no issue</span>
          <span>No GitHub issue linked yet.</span>
          {data.me.roles.team && (
            <div className="k-row">
              <Btn small kind="primary" disabled={busy || !project?.githubRepo} title={project?.githubRepo ? undefined : "Put the task in a project that is connected to a GitHub repository first"}
                onClick={() => act(async () => { const linked = await icarus.createGithubIssue(task._id); return `Opened ${linked.githubIssue!.repo}#${linked.githubIssue!.number}.`; })}>
                Create GitHub issue
              </Btn>
              <Btn small disabled={busy || !project?.githubRepo} title={project?.githubRepo ? undefined : "Put the task in a project that is connected to a GitHub repository first"}
                onClick={() => {
                  const answer = window.prompt(`The number of the existing issue in ${project!.githubRepo}`);
                  const number = Number(String(answer ?? "").replace(/\D/g, ""));
                  if (number) act(async () => { const linked = await icarus.linkGithubIssue(task._id, number); return `Linked ${linked.githubIssue!.repo}#${linked.githubIssue!.number}.`; });
                }}>
                Link existing…
              </Btn>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ----- materials and parts -----

function useStock(): StockItem[] | null {
  const [items, setItems] = useState<StockItem[] | null>(null);
  useEffect(() => { stock.list().then(setItems, () => setItems([])); }, []); // if Inventory can't be reached, the list stays empty
  return items;
}

/** The materials as ticks ("received") with how many Inventory has, and "Add to BOM" for anything short. */
function Materials({ draft, set, canEdit }: SideProps) {
  const items = useStock();
  const needs = draft.needs ?? [];
  if (needs.length === 0) return <span className="k-hint">Nothing listed.</span>;
  return (
    <div className="k-stack" style={{ gap: 6 }}>
      {needs.map((need) => {
        const have = items?.find((i) => i.id === need.itemId)?.quantity;
        const short = icarus.shortfall(need, have);
        return (
          <div key={need.itemId} className="ica-need">
            <label title="Mark as received">
              <input type="checkbox" checked={!!need.received} disabled={!canEdit} aria-label={`Received: ${need.name} ×${need.quantity}`}
                onChange={() => set({ needs: needs.map((n) => (n.itemId === need.itemId ? { ...n, received: !n.received } : n)) })} />
              <span className={need.received ? "ica-received" : undefined}>{need.name} ×{need.quantity}</span>
            </label>
            {!need.received && items && (
              have === undefined ? <span className="k-hint">Not found in Inventory</span>
                : short > 0 ? <span className="ica-short">Short by {short} (have {have}) <a href={`/apps/bom?add=${encodeURIComponent(need.name)}&qty=${short}`}>Add to BOM</a></span>
                  : <span className="k-hint">In stock ({have})</span>
            )}
          </div>
        );
      })}
      <span className="k-hint">Tick a material when it has been received.</span>
    </div>
  );
}

function MaterialsEditor({ draft, set }: SideProps) {
  const items = useStock();
  const needs = draft.needs ?? [];
  const [itemId, setItemId] = useState("");
  const [quantity, setQuantity] = useState("1");
  const chosen = items?.find((i) => i.id === itemId);
  const count = Number(quantity);
  return (
    <div className="k-stack" style={{ gap: 6 }}>
      {needs.map((n) => <span key={n.itemId}>{n.quantity} × {n.name} <button type="button" className="ica-x" aria-label={`Remove ${n.name}`} onClick={() => set({ needs: needs.filter((x) => x.itemId !== n.itemId) })}>×</button></span>)}
      <select className="k-input" aria-label="Inventory part" value={itemId} disabled={!items} onChange={(e) => setItemId(e.target.value)}>
        <option value="">{items ? "Choose an Inventory part…" : "Loading Inventory…"}</option>
        {items?.filter((i) => !needs.some((n) => n.itemId === i.id)).map((i) => <option key={i.id} value={i.id}>{i.name} (have {i.quantity})</option>)}
      </select>
      <input className="k-input" type="number" min="1" value={quantity} aria-label="How many are needed" onChange={(e) => setQuantity(e.target.value)} />
      <Btn small disabled={!chosen || !(Number.isInteger(count) && count >= 1)} onClick={() => { if (chosen) { set({ needs: [...needs, { itemId: chosen.id, name: chosen.name, quantity: count } as MaterialNeed] }); setItemId(""); } }}>Add material</Btn>
    </div>
  );
}

/** The Production parts requested for this task, with who has them. */
function Parts({ task, projectId }: { task: Task; projectId: string }) {
  const [parts, setParts] = useState<Part[]>([]);
  useEffect(() => { production.listParts().then((all) => setParts(all.filter((p) => p.taskId === task._id)), () => setParts([])); }, [task._id]);
  return (
    <Section title="Parts being made">
      <div className="k-stack" style={{ gap: 4 }}>
        {parts.length === 0 && <span className="k-hint">No parts have been requested for this task.</span>}
        {parts.map((part) => (
          <span key={part._id}>
            <a href={`/apps/production/part?p=${encodeURIComponent(part._id)}`}>{production.partLabel(part)}</a> {part.partName} ×{part.quantity} · {production.STATUS_LABELS[part.status]}
            {production.currentWorkers(part).length > 0 && ` · ${production.currentWorkers(part).map((w) => w.name).join(", ")}`}
          </span>
        ))}
        <a className="k-link" href={`/apps/production/request?task=${encodeURIComponent(task._id)}&project=${encodeURIComponent(projectId)}`}>Request a part for this task</a>
      </div>
    </Section>
  );
}
