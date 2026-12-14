// Plan the season (design: S_ica_plan). A season holds its own events and milestones, can be saved as a template, and can
// be deleted. Leads choose the current season, which everyone sees; anyone can preview another season on their own screen.
import { useState } from "react";
import { icarus, type Draft, type Milestone, type Season, type TeamEvent } from "@team6220/data";
import { Btn, Chips, DataTable, Field, Fields, Note, PageHeader, Pill, Screen, Section, type Column } from "@team6220/ui";
import { Message, shortDate, type IcarusScreenData } from "./shared";

const range = (from: string, to: string) => (!from ? "TBD" : to && to !== from ? `${shortDate(from)} – ${shortDate(to)}` : shortDate(from));
const NONE = "none";

export function Plan({ data }: { data: IcarusScreenData }) {
  const lead = data.me.roles.lead;
  const [editing, setEditing] = useState<string>("");
  const [creating, setCreating] = useState(false);
  if (data.me.roles.guest) return <Screen><PageHeader title="Plan the season" /><Note tone="warn">Planning the season is for team members.</Note></Screen>;
  const seasons = data.data.seasons;
  const edited = seasons.find((s) => s._id === editing);

  const columns: Column<Season>[] = [
    {
      key: "name", label: "Season", width: "minmax(0, 2fr)",
      render: (s) => (
        <>
          {s.name}{" "}
          {s._id === data.currentSeason?._id && <Pill tone="ok">Current</Pill>}{" "}
          {s._id === data.season?._id && data.previewing && <Pill tone="blue">Previewing</Pill>}
        </>
      ),
    },
    { key: "startDate", label: "Dates", width: "minmax(0, 1.4fr)", render: (s) => `${range(s.startDate, s.endDate)}, ${s.startDate.slice(0, 4)}` },
  ];

  return (
    <Screen>
      <PageHeader title="Plan the season" sub="Leads set seasons, events, milestones, and templates" />
      <Message message={data.message} />
      <div className="k-split ica-plan">
        <div className="k-stack">
          <Section title="Seasons" right={lead && <Btn small onClick={() => { setCreating(true); setEditing(""); }}>+ New season</Btn>}>
            {data.previewing && (
              <Note tone="blue">
                You are previewing {data.season?.name}. Only you see this; everyone else is still on {data.currentSeason?.name}.{" "}
                <button type="button" className="k-link" onClick={() => data.setPreview("")}>Stop previewing</button>
              </Note>
            )}
            <DataTable
              columns={columns}
              rows={seasons}
              rowKey={(s) => s._id}
              actions={(s) => (
                <>
                  {s._id !== data.currentSeason?._id && (s._id === data.season?._id && data.previewing
                    ? <Btn small onClick={() => data.setPreview("")}>Stop preview</Btn>
                    : <Btn small title="Look at this season on your screen only" onClick={() => data.setPreview(s._id)}>Preview</Btn>)}
                  {lead && s._id !== data.currentSeason?._id && (
                    <Btn small title="Everyone sees this season" onClick={() => void data.run(async () => { await icarus.savePlanning("season", { ...s, current: true }); data.setPreview(""); return `${s.name} is now the current season for everyone.`; })}>Make current</Btn>
                  )}
                  {lead && <Btn small icon="edit" title={`Edit ${s.name}`} onClick={() => { setEditing(editing === s._id ? "" : s._id); setCreating(false); }} />}
                </>
              )}
              actionsWidth="auto"
              empty="No seasons yet."
            />
          </Section>

          {creating && lead && <NewSeason data={data} onDone={() => setCreating(false)} />}
          {edited && lead && <SeasonEditor key={edited._id} data={data} season={edited} onClose={() => setEditing("")} />}
        </div>
        <div className="k-stack">
          <Templates data={data} lead={lead} />
        </div>
      </div>
    </Screen>
  );
}

// ----- starting a season -----

function NewSeason({ data, onDone }: { data: IcarusScreenData; onDone: () => void }) {
  const templates = [...icarus.BUILT_IN_TEMPLATES, ...data.data.templates];
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [repo, setRepo] = useState("");
  const [template, setTemplate] = useState(NONE);
  const create = () =>
    data.run(async () => {
      if (!name.trim() || !start || !end) throw new Error("A season needs a name, a first day and a last day.");
      const made = await icarus.savePlanning("season", { name: name.trim(), startDate: start, endDate: end, eventIds: [], current: false, githubRepo: repo.trim() });
      const chosen = template === NONE ? null : templates[Number(template)];
      const count = chosen ? await icarus.startSeasonFromTemplate(chosen, made, data.me) : 0;
      onDone();
      return `Created ${made.name}${chosen ? ` with ${count} tasks from ${chosen.name}` : ""}. Preview it, or make it the current season.`;
    });
  return (
    <Section title="New season">
      <div className="k-box ica-pad k-stack">
        <p className="k-hint">A season is one Gantt chart. The countdown counts down to its last day (for example the last event).</p>
        <Fields cols={3}>
          <Field label="Name"><input className="k-input" value={name} placeholder="2028 Competition" onChange={(e) => setName(e.target.value)} autoFocus /></Field>
          <Field label="First day (for example kickoff)"><input className="k-input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
          <Field label="Last day"><input className="k-input" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></Field>
          <Field label="Start from a template">
            <select className="k-input" value={template} onChange={(e) => setTemplate(e.target.value)}>
              <option value={NONE}>Empty season</option>
              {templates.map((t, i) => <option key={t.name} value={i}>{t.name}</option>)}
            </select>
          </Field>
          <Field label="GitHub repository" hint="Optional. What #123 points to in this season's tasks.">
            <input className="k-input" value={repo} placeholder="Team-6220/robot-2028" onChange={(e) => setRepo(e.target.value)} />
          </Field>
        </Fields>
        <div className="k-row"><Btn kind="primary" onClick={() => void create()}>Create season</Btn><Btn onClick={onDone}>Cancel</Btn></div>
      </div>
    </Section>
  );
}

// ----- one season: details, events, milestones, template, delete -----

function SeasonEditor({ data, season, onClose }: { data: IcarusScreenData; season: Season; onClose: () => void }) {
  const [draft, setDraft] = useState<Season>(season);
  const [confirming, setConfirming] = useState(false);
  const [typed, setTyped] = useState("");
  const tasks = data.data.tasks.filter((t) => t.seasonId === season._id);
  const milestones = data.data.milestones.filter((m) => m.seasonId === season._id);
  const events = data.data.events.filter((e) => season.eventIds.includes(e._id));

  const save = () => data.run(async () => {
    if (!draft.name.trim() || !draft.startDate || !draft.endDate) throw new Error("A season needs a name, a first day and a last day.");
    await icarus.savePlanning("season", draft);
    return `Saved ${draft.name}.`;
  });
  const remove = () => data.run(async () => {
    await icarus.removePlanning("season", season._id);
    data.setPreview("");
    onClose();
    return `Deleted ${season.name} and everything in it.`;
  });

  return (
    <Section
      title={`${season.name}`}
      right={<Btn small kind="danger" icon="remove" title={`Delete ${season.name}`} onClick={() => setConfirming(!confirming)} />}
    >
      <div className="k-box ica-pad k-stack">
        <Fields cols={3}>
          <Field label="Name"><input className="k-input" value={draft.name} onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
          <Field label="First day"><input className="k-input" type="date" value={draft.startDate} onChange={(e) => setDraft({ ...draft, startDate: e.target.value })} /></Field>
          <Field label="Last day"><input className="k-input" type="date" value={draft.endDate} min={draft.startDate} onChange={(e) => setDraft({ ...draft, endDate: e.target.value })} /></Field>
          <Field label="GitHub repository" hint="What #123 points to in this season's tasks (a project's own repository wins).">
            <input className="k-input" value={draft.githubRepo ?? ""} placeholder="Team-6220/robot-2027" onChange={(e) => setDraft({ ...draft, githubRepo: e.target.value })} />
          </Field>
        </Fields>
        <div className="k-row">
          <Btn kind="primary" onClick={() => void save()}>Save season</Btn>
          <Btn onClick={() => {
            const name = window.prompt("Name for the new template", `${season.name} template`);
            if (name) void data.run(async () => { await icarus.savePlanning("template", { name, ...icarus.seasonToTemplate(season, data.data.tasks, data.data.milestones) }); return `Saved "${name}" from this season's scheduled tasks and milestones.`; });
          }}>Save this season as a template</Btn>
          <Btn onClick={onClose}>Close</Btn>
        </div>

        {confirming && (
          <div className="ica-danger k-stack">
            <p>
              <b>Delete {season.name} for good?</b> This removes the season, its <b>{tasks.length} tasks</b> (with their comments), its <b>{milestones.length} milestones</b> and
              its <b>{events.length} events</b>. Everyone loses them, and it can't be undone. Export an .icarus file first if you may want any of it back.
            </p>
            <Field label={`Type "${season.name}" to confirm`}>
              <input className="k-input" value={typed} onChange={(e) => setTyped(e.target.value)} autoFocus />
            </Field>
            <div className="k-row">
              <Btn kind="danger" disabled={typed !== season.name} icon="remove" onClick={() => void remove()}>Delete this season</Btn>
              <Btn onClick={() => { setConfirming(false); setTyped(""); }}>Keep it</Btn>
            </div>
          </div>
        )}
      </div>

      <Events data={data} season={season} events={events} />
      <Milestones data={data} season={season} milestones={milestones} />
    </Section>
  );
}

function Events({ data, season, events }: { data: IcarusScreenData; season: Season; events: TeamEvent[] }) {
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [found, setFound] = useState<{ officialName: string; location: string } | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState("");
  const [edit, setEdit] = useState<TeamEvent | null>(null);
  const [teamList, setTeamList] = useState<Draft<TeamEvent>[] | null>(null);
  const year = Number(season.startDate.slice(0, 4));

  /** Adds an event to this season. */
  const addEvent = (event: Draft<TeamEvent>) =>
    data.run(async () => {
      const created = await icarus.savePlanning("event", event);
      await icarus.savePlanning("season", { ...season, eventIds: [...season.eventIds, created._id] });
      return `Added ${created.displayName} to ${season.name}.`;
    });

  async function lookUp() {
    try {
      const event = await icarus.lookupEvent(code);
      setFound({ officialName: event.officialName, location: event.location });
      setName((n) => n || event.displayName);
      setStart(event.startDate);
      setEnd(event.endDate);
      setMessage(`Found: ${event.officialName}, ${event.location}, ${shortDate(event.startDate)} – ${shortDate(event.endDate)}. Change the display name if the team calls it something else.`);
    } catch (err) {
      setFound(null);
      setMessage(err instanceof Error ? err.message : "That event couldn't be looked up. Type the dates in by hand.");
    }
  }
  const columns: Column<TeamEvent>[] = [
    { key: "displayName", label: "Event", width: "minmax(0, 2fr)", render: (e) => <>{e.displayName} <span className="k-hint">({e.code})</span></> },
    { key: "startDate", label: "Dates", width: "minmax(0, 1.4fr)", render: (e) => range(e.startDate, e.endDate) },
  ];
  return (
    <div className="k-stack">
      <p className="k-label">Events in {season.name}</p>
      <div className="k-box ica-pad k-stack">
        <Field label="Event code (The Blue Alliance)" hint="Like 2027casd, or make one up for a local scrimmage. Looked-up events keep their dates up to date.">
          <span className="ica-inline-row">
            <input className="k-input" value={code} placeholder="2027casd" onChange={(e) => { setCode(e.target.value); setFound(null); }} />
            <Btn kind="primary" disabled={!/^\d{4}\w+$/.test(code.trim())} onClick={() => void lookUp()}>Look up</Btn>
          </span>
        </Field>
        {message && <p className="k-hint">{message}</p>}
        {(found || code.trim()) && (
          <>
            <Fields cols={3}>
              <Field label="Display name"><input className="k-input" value={name} placeholder="Beach Blitz" onChange={(e) => setName(e.target.value)} /></Field>
              <Field label="First day"><input className="k-input" type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
              <Field label="Last day"><input className="k-input" type="date" value={end} min={start || undefined} onChange={(e) => setEnd(e.target.value)} /></Field>
            </Fields>
            <div>
              <Btn disabled={!code.trim() || !name.trim() || !start} onClick={() => void addEvent({ code: code.trim(), displayName: name.trim(), officialName: found?.officialName ?? "", startDate: start, endDate: end || start, location: found?.location ?? "", source: found ? "tba" : "manual" }).then(() => { setCode(""); setName(""); setStart(""); setEnd(""); setFound(null); setMessage(""); })}>
                Add event to {season.name}
              </Btn>
            </div>
          </>
        )}
        <div className="k-row">
          <Btn small onClick={() => void icarus.teamEvents(year).then(setTeamList, (err) => setMessage(err instanceof Error ? err.message : "The team's events couldn't be loaded."))}>Show Team 6220's {year} events</Btn>
        </div>
        {teamList && (
          <div className="k-stack" style={{ gap: 6 }}>
            {teamList.length === 0 && <p className="k-hint">The Blue Alliance lists no {year} events for the team yet.</p>}
            {teamList.map((event) => (
              <span key={event.code}>
                <b>{event.officialName}</b> <span className="k-hint">({event.code}) {event.location} · {range(event.startDate, event.endDate)}</span>{" "}
                {events.some((e) => e.code === event.code) ? <span className="k-hint">added</span> : <Btn small onClick={() => void addEvent(event)}>Add</Btn>}
              </span>
            ))}
          </div>
        )}
      </div>
      <DataTable
        columns={columns}
        rows={events}
        rowKey={(e) => e._id}
        actions={(e) => <Btn small icon="edit" title={`Edit ${e.displayName}`} onClick={() => { setEditing(editing === e._id ? "" : e._id); setEdit(e); }} />}
        actionsWidth="44px"
        rowExtra={(e) =>
          editing === e._id && edit ? (
            <div className="k-stack ica-people-edit">
              <Fields cols={3}>
                <Field label="Display name"><input className="k-input" value={edit.displayName} onChange={(x) => setEdit({ ...edit, displayName: x.target.value })} /></Field>
                <Field label="First day"><input className="k-input" type="date" value={edit.startDate} onChange={(x) => setEdit({ ...edit, startDate: x.target.value })} /></Field>
                <Field label="Last day"><input className="k-input" type="date" value={edit.endDate} min={edit.startDate} onChange={(x) => setEdit({ ...edit, endDate: x.target.value })} /></Field>
              </Fields>
              <div className="k-row">
                <Btn kind="primary" small onClick={() => void data.run(async () => { await icarus.savePlanning("event", edit); setEditing(""); return `Saved ${edit.displayName}.`; })}>Save</Btn>
                <Btn small onClick={() => setEditing("")}>Cancel</Btn>
                <Btn kind="danger" small onClick={() => window.confirm(`Remove ${e.displayName} from ${season.name}?`) && void data.run(async () => { await icarus.savePlanning("season", { ...season, eventIds: season.eventIds.filter((id) => id !== e._id) }); await icarus.removePlanning("event", e._id); })}>Remove</Btn>
              </div>
            </div>
          ) : null
        }
        empty="No events in this season yet."
      />
    </div>
  );
}

function Milestones({ data, season, milestones }: { data: IcarusScreenData; season: Season; milestones: Milestone[] }) {
  const [editing, setEditing] = useState<Draft<Milestone> | null>(null);
  const columns: Column<Milestone>[] = [
    { key: "name", label: "Milestone", width: "minmax(0, 2fr)", render: (m) => <>{m.name} <span className="k-hint">{m.subteams.join(", ") || "whole team"}</span></> },
    { key: "date", label: "Date", width: "minmax(0, 1fr)", menu: ["date"], render: (m) => shortDate(m.date) },
  ];
  return (
    <div className="k-stack">
      <div className="k-row">
        <p className="k-label" style={{ flex: 1 }}>Milestones in {season.name}</p>
        <Btn small onClick={() => setEditing({ name: "", date: "", subteams: [], seasonId: season._id, eventId: "" })}>+ New milestone</Btn>
      </div>
      <DataTable
        columns={columns}
        rows={milestones}
        rowKey={(m) => m._id}
        sort={{ key: "date", dir: "asc" }}
        actions={(m) => <Btn small icon="edit" title={`Edit ${m.name}`} onClick={() => setEditing(editing?._id === m._id ? null : m)} />}
        actionsWidth="44px"
        empty="No milestones in this season yet."
      />
      {editing && (
        <div className="k-box ica-pad k-stack">
          <Fields cols={2}>
            <Field label="Milestone"><input className="k-input" value={editing.name} placeholder="Design review" onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus /></Field>
            <Field label="Date"><input className="k-input" type="date" value={editing.date} min={season.startDate} max={season.endDate} onChange={(e) => setEditing({ ...editing, date: e.target.value })} /></Field>
          </Fields>
          <Field label="Subteams" hint="Leave all off for a whole-team date, shown with the General tasks.">
            <Chips multi items={data.subteams.map((s) => ({ id: s, label: s }))} value={editing.subteams} onChange={(s) => setEditing({ ...editing, subteams: editing.subteams.includes(s) ? editing.subteams.filter((x) => x !== s) : [...editing.subteams, s] })} />
          </Field>
          <div className="k-row">
            <Btn kind="primary" disabled={!editing.name.trim() || !editing.date} onClick={() => void data.run(async () => { await icarus.savePlanning("milestone", editing); setEditing(null); return `Saved ${editing.name}.`; })}>Save</Btn>
            <Btn onClick={() => setEditing(null)}>Cancel</Btn>
            {editing._id && <Btn kind="danger" onClick={() => void data.run(async () => { await icarus.removePlanning("milestone", editing._id!); setEditing(null); })}>Remove</Btn>}
          </div>
        </div>
      )}
    </div>
  );
}

// ----- templates -----

function Templates({ data, lead }: { data: IcarusScreenData; lead: boolean }) {
  const { season, me } = data;
  const templates = [...icarus.BUILT_IN_TEMPLATES, ...data.data.templates];
  const [chosen, setChosen] = useState<number | null>(null);
  const columns: Column<(typeof templates)[number]>[] = [
    { key: "name", label: "Template", width: "minmax(0, 2fr)" },
    { key: "tasks", label: "Tasks", width: "60px", value: (t) => t.tasks.length, render: (t) => t.tasks.length },
  ];
  const template = chosen === null ? null : templates[chosen];
  const plan = template && season ? icarus.previewTemplate(template, season) : null;
  const existing = season ? data.data.tasks.filter((t) => t.seasonId === season._id).length : 0;
  return (
    <Section title="Templates">
      <DataTable
        columns={columns}
        rows={templates}
        rowKey={(t) => t.name}
        actions={lead && season ? (t) => <Btn small title={`Add this template's tasks to ${season.name}`} onClick={() => setChosen(templates.indexOf(t))}>Start a season</Btn> : undefined}
        actionsWidth="130px"
        empty="No templates."
      />
      {template && plan && season && (
        <div className="k-box ica-pad k-stack">
          <p>This adds {plan.tasks.length} tasks and {plan.milestones.length} target dates to <b>{season.name}</b>{existing > 0 && `, which already has ${existing} tasks`}. Nothing is created until you press the button.</p>
          <ul className="ica-preview">
            {plan.tasks.map((t) => <li key={t.key} className={t.parentKey ? "ica-preview-sub" : undefined}>{t.title} <span className="k-hint">({t.subteams.join(", ") || "General"}) {shortDate(t.startDate)} – {shortDate(t.dueDate)}</span></li>)}
            {plan.milestones.map((m) => <li key={m.name}>◆ {m.name} <span className="k-hint">({m.subteams.join(", ") || "whole team"}) {shortDate(m.date)}</span></li>)}
          </ul>
          <div className="k-row">
            <Btn kind="primary" onClick={() => void data.run(async () => { setChosen(null); return `Created ${await icarus.startSeasonFromTemplate(template, season, me)} tasks in ${season.name}.`; })}>Create these in {season.name}</Btn>
            <Btn onClick={() => setChosen(null)}>Cancel</Btn>
          </div>
        </div>
      )}
    </Section>
  );
}
