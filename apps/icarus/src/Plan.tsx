// Plan the season (design: S_ica_plan): seasons, events, milestones and templates. Everyone can look; Leads change them.
import { useState } from "react";
import { icarus, type Draft, type Milestone, type Season, type TeamEvent } from "@team6220/data";
import { Btn, Chips, DataTable, Field, Fields, Note, PageHeader, Screen, Section, type Column } from "@team6220/ui";
import { Message, shortDate, type IcarusScreenData } from "./shared";

const range = (from: string, to: string) => (!from ? "TBD" : to && to !== from ? `${shortDate(from)} – ${shortDate(to)}` : shortDate(from));

export function Plan({ data }: { data: IcarusScreenData }) {
  const lead = data.me.roles.lead;
  if (data.me.roles.guest) return <Screen><PageHeader title="Plan the season" /><Note tone="warn">Planning the season is for team members.</Note></Screen>;
  return (
    <Screen>
      <PageHeader title="Plan the season" sub="Leads set seasons, events, milestones, and templates" />
      <Message message={data.message} />
      <div className="k-split ica-plan">
        <div className="k-stack">
          <Seasons data={data} lead={lead} />
          <Events data={data} lead={lead} />
        </div>
        <div className="k-stack">
          <Milestones data={data} lead={lead} />
          <Templates data={data} lead={lead} />
        </div>
      </div>
    </Screen>
  );
}

// ----- seasons -----

function Seasons({ data, lead }: { data: IcarusScreenData; lead: boolean }) {
  const { season } = data;
  const [editing, setEditing] = useState<Draft<Season> | null>(null);
  const columns: Column<Season>[] = [
    { key: "name", label: "Season", width: "minmax(0, 2fr)", render: (s) => (s._id === season?._id ? <b>{s.name}</b> : <a href={`?season=${encodeURIComponent(s._id)}`} title="Show this season's chart and tasks">{s.name}</a>) },
    { key: "startDate", label: "Dates", width: "minmax(0, 1.4fr)", render: (s) => range(s.startDate, s.endDate) },
  ];
  const save = () => editing && data.run(async () => {
    if (!editing.name.trim() || !editing.startDate || !editing.endDate) throw new Error("A season needs a name, a first day and a last day.");
    const saved = await icarus.savePlanning("season", editing);
    setEditing(null);
    return `Saved ${saved.name}.`;
  });
  return (
    <Section title="Seasons" right={lead && <Btn small onClick={() => setEditing({ name: "", startDate: "", endDate: "", eventIds: [] })}>+ New season</Btn>}>
      <DataTable
        columns={columns}
        rows={data.data.seasons}
        rowKey={(s) => s._id}
        actions={lead ? (s) => <Btn small icon="edit" title={`Edit ${s.name}`} onClick={() => setEditing(editing?._id === s._id ? null : s)} /> : undefined}
        actionsWidth="44px"
        empty="No seasons yet."
      />
      {editing && (
        <div className="k-box ica-pad k-stack">
          <p className="k-hint">A season is one Gantt chart. The countdown counts down to its last day (for example the last event).</p>
          <Fields cols={3}>
            <Field label="Name"><input className="k-input" value={editing.name} placeholder="2027 Competition" onChange={(e) => setEditing({ ...editing, name: e.target.value })} autoFocus /></Field>
            <Field label="First day (for example kickoff)"><input className="k-input" type="date" value={editing.startDate} onChange={(e) => setEditing({ ...editing, startDate: e.target.value })} /></Field>
            <Field label="Last day"><input className="k-input" type="date" value={editing.endDate} min={editing.startDate || undefined} onChange={(e) => setEditing({ ...editing, endDate: e.target.value })} /></Field>
          </Fields>
          <div className="k-row"><Btn kind="primary" onClick={() => void save()}>{editing._id ? "Save season" : "Create season"}</Btn><Btn onClick={() => setEditing(null)}>Cancel</Btn></div>
        </div>
      )}
    </Section>
  );
}

// ----- events -----

function Events({ data, lead }: { data: IcarusScreenData; lead: boolean }) {
  const { season } = data;
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [found, setFound] = useState<{ officialName: string; location: string } | null>(null);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState("");
  const [edit, setEdit] = useState<TeamEvent | null>(null);
  const [year, setYear] = useState(() => Number((season?.endDate || icarus.today()).slice(0, 4)));
  const [teamList, setTeamList] = useState<Draft<TeamEvent>[] | null>(null);

  /** Adds an event, and shows it on the season on screen. */
  const addEvent = (event: Draft<TeamEvent>) =>
    data.run(async () => {
      const created = await icarus.savePlanning("event", event);
      if (season) await icarus.savePlanning("season", { ...season, eventIds: [...season.eventIds, created._id] });
      return `Added ${created.displayName}.`;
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
    <Section title="Events">
      {lead && (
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
                  Add event{season ? ` to ${season.name}` : ""}
                </Btn>
              </div>
            </>
          )}
        </div>
      )}
      <DataTable
        columns={columns}
        rows={data.data.events}
        rowKey={(e) => e._id}
        actions={lead ? (e) => <Btn small icon="edit" title={`Edit ${e.displayName}`} onClick={() => { setEditing(editing === e._id ? "" : e._id); setEdit(e); }} /> : undefined}
        actionsWidth="44px"
        rowExtra={(e) =>
          editing === e._id && edit ? (
            <div className="k-stack ica-people-edit">
              <Fields cols={3}>
                <Field label="Display name"><input className="k-input" value={edit.displayName} onChange={(x) => setEdit({ ...edit, displayName: x.target.value })} /></Field>
                <Field label="First day"><input className="k-input" type="date" value={edit.startDate} onChange={(x) => setEdit({ ...edit, startDate: x.target.value })} /></Field>
                <Field label="Last day"><input className="k-input" type="date" value={edit.endDate} min={edit.startDate} onChange={(x) => setEdit({ ...edit, endDate: x.target.value })} /></Field>
              </Fields>
              {season && (
                <label className="k-toggle">
                  <input type="checkbox" checked={season.eventIds.includes(e._id)} onChange={() => void data.run(async () => void (await icarus.savePlanning("season", { ...season, eventIds: season.eventIds.includes(e._id) ? season.eventIds.filter((id) => id !== e._id) : [...season.eventIds, e._id] })))} />
                  Show on the chart for {season.name}
                </label>
              )}
              <div className="k-row">
                <Btn kind="primary" small onClick={() => void data.run(async () => { await icarus.savePlanning("event", edit); setEditing(""); return `Saved ${edit.displayName}.`; })}>Save</Btn>
                <Btn small onClick={() => setEditing("")}>Cancel</Btn>
                <Btn kind="danger" small onClick={() => window.confirm(`Remove ${e.displayName}?`) && void data.run(() => icarus.removePlanning("event", e._id))}>Remove</Btn>
              </div>
            </div>
          ) : null
        }
        empty="No events yet."
      />
      {lead && (
        <div className="k-row">
          <input className="k-input ica-year" type="number" value={year} aria-label="Year" onChange={(e) => setYear(Number(e.target.value))} />
          <Btn small onClick={() => void icarus.teamEvents(year).then(setTeamList, (err) => setMessage(err instanceof Error ? err.message : "The team's events couldn't be loaded."))}>Show Team 6220's {year} events</Btn>
        </div>
      )}
      {teamList && (
        <div className="k-stack" style={{ gap: 6 }}>
          {teamList.length === 0 && <p className="k-hint">The Blue Alliance lists no {year} events for the team yet.</p>}
          {teamList.map((event) => (
            <span key={event.code}>
              <b>{event.officialName}</b> <span className="k-hint">({event.code}) {event.location} · {range(event.startDate, event.endDate)}</span>{" "}
              {data.data.events.some((e) => e.code === event.code) ? <span className="k-hint">added</span> : <Btn small onClick={() => void addEvent(event)}>Add</Btn>}
            </span>
          ))}
        </div>
      )}
    </Section>
  );
}

// ----- milestones -----

function Milestones({ data, lead }: { data: IcarusScreenData; lead: boolean }) {
  const { season } = data;
  const [editing, setEditing] = useState<Draft<Milestone> | null>(null);
  if (!season) return <Section title="Milestones"><p className="k-hint">Make a season first.</p></Section>;
  const rows = data.data.milestones.filter((m) => m.seasonId === season._id);
  const columns: Column<Milestone>[] = [
    { key: "name", label: "Milestone", width: "minmax(0, 2fr)", render: (m) => <>{m.name} <span className="k-hint">{m.subteams.join(", ") || "whole team"}</span></> },
    { key: "date", label: "Date", width: "minmax(0, 1fr)", menu: ["date"], render: (m) => shortDate(m.date) },
  ];
  return (
    <Section title="Milestones" right={lead && <Btn small onClick={() => setEditing({ name: "", date: "", subteams: [], seasonId: season._id, eventId: "" })}>+ New milestone</Btn>}>
      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(m) => m._id}
        sort={{ key: "date", dir: "asc" }}
        actions={lead ? (m) => <Btn small icon="edit" title={`Edit ${m.name}`} onClick={() => setEditing(editing?._id === m._id ? null : m)} /> : undefined}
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
    </Section>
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
        actions={lead && season ? (t) => <Btn small onClick={() => setChosen(templates.indexOf(t))}>Start a season</Btn> : undefined}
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
      {lead && season && (
        <div>
          <Btn small onClick={() => {
            const name = window.prompt("Name for the new template", `${season.name} template`);
            if (name) void data.run(async () => { await icarus.savePlanning("template", { name, ...icarus.seasonToTemplate(season, data.data.tasks, data.data.milestones) }); return `Saved "${name}" from this season's scheduled tasks and milestones.`; });
          }}>Save this season as a template</Btn>
        </div>
      )}
    </Section>
  );
}
