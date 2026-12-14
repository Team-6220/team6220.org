// Projects (design: S_ica_projects): the list shared with Production and BOM. A card shows what all three apps know about
// a project; a Lead opens one to change it, connect it to a GitHub repository, or starts a new one.
import { useEffect, useState } from "react";
import { bom, icarus, ops, production, type Part, type Project, type ProjectStatus } from "@team6220/data";
import { Btn, Cards, Chips, Field, Fields, PageHeader, Screen, Section, type CardItem, type Tone } from "@team6220/ui";
import { Message, shortDate, taskHref, type IcarusScreenData } from "./shared";

/** The colours a project can have: the design's six, or any other from the colour picker. */
const COLORS = ["#4aa8e8", "#2fb8a6", "#e5484d", "#8e7cf2", "#e879c9", "#7fb38a"];
const STATUS: Record<ProjectStatus, { label: string; tone: Tone }> = { active: { label: "Active", tone: "ok" }, done: { label: "Done", tone: "blue" }, cancelled: { label: "Cancelled", tone: "calm" } };

interface Form {
  _id?: string;
  name: string;
  description: string;
  startDate: string;
  endDate: string;
  subteams: string[];
  status: ProjectStatus;
  color: string;
  githubRepo: string;
}

const blank = (): Form => ({ name: "", description: "", startDate: icarus.today(), endDate: icarus.addDays(icarus.today(), 42), subteams: [], status: "active", color: COLORS[1], githubRepo: "" });
const fromProject = (p: Project): Form => ({ _id: p._id, name: p.name, description: p.description, startDate: p.startDate, endDate: p.endDate, subteams: p.subteams, status: p.status, color: p.color || icarus.DEFAULT_PROJECT_COLOR, githubRepo: p.githubRepo });

export function Projects({ data }: { data: IcarusScreenData }) {
  const { me, projects, tasks } = data;
  const wanted = new URLSearchParams(window.location.search);
  const [form, setForm] = useState<Form | null>(() => (wanted.get("new") === "1" && me.roles.lead ? blank() : null));
  const [openId, setOpenId] = useState(wanted.get("p") ?? "");
  const [parts, setParts] = useState<Part[]>([]);
  const [spending, setSpending] = useState<Map<string, { requested: number; paid: number }>>(new Map());
  useEffect(() => {
    // The other apps' numbers are extra: if one can't be read, the cards still show the tasks.
    production.listParts().then(setParts, () => undefined);
    bom.spendingByProject().then(setSpending, () => undefined);
  }, []);

  const opened = projects.find((p) => p._id === openId);
  const cards: CardItem[] = projects.map((p) => {
    const mine = data.data.tasks.filter((t) => t.projectId === p._id);
    const done = mine.filter((t) => t.status === "done").length;
    const making = parts.filter((part) => part.projectId === p._id && production.isOpen(part)).length;
    const money = spending.get(p._id);
    return {
      key: p._id,
      title: <><span style={{ color: p.color || icarus.DEFAULT_PROJECT_COLOR }}>p{p.number}</span> {p.name}</>,
      pill: { label: STATUS[p.status].label, tone: STATUS[p.status].tone },
      accent: p.color || icarus.DEFAULT_PROJECT_COLOR,
      onOpen: () => { setOpenId(openId === p._id ? "" : p._id); setForm(null); },
      lines: [
        `${p.subteams.join(", ") || "Whole team"} · ${making ? `${making} parts being made` : money ? `BOM: ${bom.formatMoney(money.requested)} requested` : "no parts"}`,
        `${money && making ? `BOM: ${bom.formatMoney(money.paid)} paid of ${bom.formatMoney(money.requested)} · ` : ""}${mine.length ? `${done} of ${mine.length} tasks done` : "No tasks yet"}`,
        p.startDate || p.endDate ? `${shortDate(p.startDate)} – ${shortDate(p.endDate)}` : "No dates yet",
      ],
    };
  });

  return (
    <Screen>
      <PageHeader title="Projects" sub="Shared with Production and BOM" actions={me.roles.lead && <Btn kind="primary" onClick={() => { setForm(blank()); setOpenId(""); }}>+ New project</Btn>} />
      <Message message={data.message} />
      {projects.length === 0 && <p className="k-hint">No projects yet.{me.roles.lead ? " Start one with + New project." : ""}</p>}
      <Cards items={cards} cols={3} />

      {form && <ProjectForm key={form._id ?? "new"} data={data} initial={form} onDone={() => setForm(null)} />}

      {opened && !form && (
        <Section title={`p${opened.number} ${opened.name}`} right={me.roles.lead && <Btn small onClick={() => setForm(fromProject(opened))}>Edit this project</Btn>}>
          <div className="k-box ica-pad k-stack">
            {opened.description && <p>{opened.description}</p>}
            {opened.githubRepo && <p>GitHub: <a href={`https://github.com/${opened.githubRepo}`} target="_blank" rel="noreferrer">{opened.githubRepo}</a> <span className="k-hint">Its issues and these tasks stay in step both ways.</span></p>}
            <div className="k-stack" style={{ gap: 4 }}>
              {tasks.filter((t) => t.projectId === opened._id).sort(icarus.byNumber).map((t) => <a key={t._id} href={taskHref(t)}><span className="ica-num">{icarus.taskLabel(t)}</span> {t.title}</a>)}
              {data.data.tasks.every((t) => t.projectId !== opened._id) && <span className="k-hint">No tasks in this project yet.</span>}
            </div>
            {me.roles.team && <div><Btn small href={`/apps/icarus/task?new=1&project=${encodeURIComponent(opened._id)}`}>Add a task</Btn></div>}
          </div>
        </Section>
      )}
    </Screen>
  );
}

function ProjectForm({ data, initial, onDone }: { data: IcarusScreenData; initial: Form; onDone: () => void }) {
  const [f, setF] = useState<Form>(initial);
  const set = (changes: Partial<Form>) => setF({ ...f, ...changes });
  const creating = !f._id;

  function submit() {
    void data.run(async () => {
      const repo = f.githubRepo.trim() ? ops.teamRepoFrom(f.githubRepo) : "";
      if (repo === null) throw new Error("GitHub sync only works with repositories in the Team-6220 organization, like https://github.com/Team-6220/robot-2027.");
      if (f.startDate && f.endDate && f.endDate < f.startDate) throw new Error("The end date is before the start date.");
      const saved = await ops.saveProject({ ...f, githubRepo: repo });
      onDone();
      return creating ? `Created ${ops.projectLabel(saved)} ${saved.name}.` : `Saved ${ops.projectLabel(saved)}.`;
    });
  }

  return (
    <Section title={creating ? "New project" : `Edit ${f.name}`}>
      <div className="k-box ica-pad k-stack">
        <Fields cols={2}>
          <Field label="Name"><input className="k-input" value={f.name} maxLength={80} onChange={(e) => set({ name: e.target.value })} autoFocus /></Field>
          <Field label="Start"><input className="k-input" type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
          <Field label="End"><input className="k-input" type="date" value={f.endDate} min={f.startDate || undefined} onChange={(e) => set({ endDate: e.target.value })} /></Field>
          <Field label="Subteams">
            <Chips multi items={data.subteams.map((s) => ({ id: s, label: s }))} value={f.subteams} onChange={(s) => set({ subteams: f.subteams.includes(s) ? f.subteams.filter((x) => x !== s) : [...f.subteams, s] })} />
          </Field>
          {!creating && <Field label="Status"><select className="k-input" value={f.status} onChange={(e) => set({ status: e.target.value as ProjectStatus })}>{Object.entries(STATUS).map(([id, s]) => <option key={id} value={id}>{s.label}</option>)}</select></Field>}
          {!creating && <Field label="GitHub repository" hint="Optional. Its issues and this project's tasks stay in step both ways."><input className="k-input" value={f.githubRepo} placeholder="https://github.com/Team-6220/robot-2027" onChange={(e) => set({ githubRepo: e.target.value })} /></Field>}
        </Fields>
        {!creating && <Field label="Description" wide><textarea className="k-input" rows={3} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field>}
        <div className="ica-colour">
          <span className="ica-colour-label">Project colour</span>
          <div role="radiogroup" aria-label="Project colour" className="ica-swatches">
            {COLORS.map((c) => (
              <label key={c} title={c}>
                <input type="radio" name="pcol" checked={f.color === c} onChange={() => set({ color: c })} />
                <span className="ica-swatch" style={{ background: c }} />
              </label>
            ))}
            <label title="Custom colour" className="ica-custom">
              <input type="color" value={/^#[0-9a-f]{6}$/i.test(f.color) ? f.color : "#ff7a45"} aria-label="Custom colour" onChange={(e) => set({ color: e.target.value })} />
              Custom
            </label>
          </div>
        </div>
        <div className="k-row">
          <Btn kind="primary" disabled={!f.name.trim()} onClick={submit}>{creating ? "Create project" : "Save project"}</Btn>
          <Btn onClick={onDone}>Cancel</Btn>
          {!creating && f.githubRepo && <Btn onClick={() => void data.run(async () => { const r = await icarus.syncGithubNow(); return `Synced ${r.repos} repositor${r.repos === 1 ? "y" : "ies"}: ${r.pulled} tasks updated from GitHub, ${r.pushed} issues updated from Icarus.`; })}>Sync with GitHub now</Btn>}
        </div>
      </div>
    </Section>
  );
}
