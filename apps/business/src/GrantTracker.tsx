// /apps/business/grant-tracker: every grant we could apply to, and how far along it is. Everyone sees the grant and its
// stage; Operations, leads, mentors and boosters also see writers, outcomes and amounts, and click any text to change it.
import { useEffect, useMemo, useState } from "react";
import { business, type Grant, type GrantPublic, type Me } from "@team6220/data";
import { Btn, DataTable, Field, Fields, Note, PageHeader, Screen, Section, StatusChip, Tabs, Toggle, type Column } from "@team6220/ui";
import { EditMoney, EditText, ExportMenu, GRANT_OPTIONS, ImportMenu, PeopleList, PrivateNote, SeasonSelect, savedSeason, Stages } from "./shared";

type Row = Grant | GrantPublic;
const isFull = (r: Row): r is Grant => "writer" in r;

const STAGE_NOTES = ["Is it a good fit?", "A student is writing it", "Waiting for a reply", "Checking in", "Accepted or declined", "Money or items arrived"];

export function GrantTracker({ me }: { me: Me }) {
  const canEdit = me.roles.business;
  const [list, setList] = useState<business.GrantList | null>(null);
  const [season, setSeason] = useState<string | undefined>();
  const [stage, setStage] = useState("all");
  const [wrap, setWrap] = useState(false);
  const [error, setError] = useState("");
  const [add, setAdd] = useState({ title: "", link: "" });
  const [importFrom, setImportFrom] = useState("");
  const [note, setNote] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  /** Received grants just added to the Sponsor tracker, by id. */
  const [added, setAdded] = useState<string[]>([]);

  const load = (s?: string) => business.grants(s).then((l) => { setList(l); setSeason(l.season); }, (e) => setError(e instanceof Error ? e.message : "We couldn't load the tracker."));
  useEffect(() => void load(savedSeason()), []);

  const rows = list?.rows ?? [];
  const shown = stage === "all" ? rows : rows.filter((r) => business.stageOf(r.status) === Number(stage));
  const counts = useMemo(() => [0, 1, 2, 3, 4, 5].map((n) => rows.filter((r) => business.stageOf(r.status) === n).length), [rows]);
  const editRow = rows.find((r) => r._id === editing);

  const change = async (row: Row, fields: Partial<Grant>) => {
    setError("");
    try {
      const saved = await business.saveGrant({ _id: row._id, ...fields });
      setList((l) => l && { ...l, rows: l.rows.map((r) => (r._id === saved._id ? saved : r)) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
      void load(season);
    }
  };

  const addGrant = async () => {
    setError("");
    try {
      await business.addGrant(add);
      setAdd({ title: "", link: "" });
      await load(season);
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't save. Try again.");
    }
  };

  /** Under a received grant: offer its giver to the Sponsor tracker. */
  const offer = (r: Row) => {
    if (!canEdit || !isFull(r) || r.status !== "5. Received") return null;
    if (r.sponsored && !added.includes(r._id)) return null;
    const name = r.organization || r.title;
    return (
      <div className="biz-offer">
        {added.includes(r._id) ? (
          <span role="status">Added to the Sponsor tracker with the note: Received through {r.title}</span>
        ) : r.sponsored ? null : (
          <>
            <span>Received. Add <b>{name}</b> to the Sponsor tracker? It gets the note <i>Received through {r.title}</i>.</span>
            <Btn kind="primary" small onClick={() => void business.grantToSponsor(r._id).then(() => { setAdded((a) => [...a, r._id]); setTimeout(() => setAdded((a) => a.filter((x) => x !== r._id)), 6000); return load(season); }, (e) => setError(e instanceof Error ? e.message : "That didn't save."))}>Add to Sponsor tracker</Btn>
          </>
        )}
      </div>
    );
  };

  const columns: Column<Row>[] = [
    { key: "title", label: "Grant", width: "minmax(0, 1.5fr)", menu: ["text"], render: (r) => (
      <span className="biz-company">
        {r.link ? <a className="k-link" href={r.link} target="_blank" rel="noreferrer">{r.title}</a> : <strong>{r.title}</strong>}
        {isFull(r) && r.organization && <span className="k-hint biz-prior">{r.organization}</span>}
        {r.prior && <span className="k-hint biz-prior">Prior funder</span>}
      </span>
    ) },
    ...(canEdit ? [{ key: "writer", label: "Writer", width: "130px", menu: ["text"], render: (r: Row) => isFull(r) ? <EditText value={r.writer} label="Writer" list="biz-people" placeholder="Type a name" onSave={(writer) => change(r, { writer })} /> : null }] as Column<Row>[] : []),
    { key: "status", label: "Status", width: "180px", menu: ["group"], divider: true, render: (r) => <StatusChip value={r.status} options={GRANT_OPTIONS} label={`${r.title} status`} onChange={canEdit ? (status) => change(r, { status: status as Grant["status"] }) : undefined} /> },
    { key: "deadline", label: "Deadline", width: "130px", menu: ["text"], divider: true, render: (r) => canEdit ? <EditText value={r.deadline} label="Deadline" multiline single onSave={(deadline) => change(r, { deadline })} /> : r.deadline || "" },
    ...(canEdit ? [
      { key: "amount", label: "Received", width: "minmax(0, 1fr)", menu: ["text"], render: (r: Row) => isFull(r) ? <EditMoney value={r.amount} label="Received" onSave={(amount) => change(r, { amount })} /> : null },
      { key: "notes", label: "Notes", width: "minmax(0, 1.5fr)", menu: ["text"], divider: true, render: (r: Row) => isFull(r) ? <EditText value={r.notes} label="Notes" multiline placeholder="Add a note" onSave={(notes) => change(r, { notes })} /> : null },
    ] as Column<Row>[] : []),
  ];

  const exportRows = () => [
    ["Grant", "Link", ...(canEdit ? ["Writer"] : []), "Status", "Deadline", ...(canEdit ? ["Received", "Notes"] : [])],
    ...shown.map((r) => [r.title, r.link, ...(isFull(r) ? [r.writer] : []), r.status, r.deadline, ...(isFull(r) ? [r.amount, r.notes] : [])]),
  ];

  if (error && !list) return <Screen><PageHeader title="Grant tracker" /><Note tone="bad">{error}</Note></Screen>;
  if (!list) return <Screen><p className="k-hint" role="status">Loading…</p></Screen>;
  const previous = list.seasons.filter((s) => s !== list.season);

  const csv = (text: string) => {
    setError(""); setNote("");
    business.importGrantsCsv(business.rowsFromCsv("grant", text)).then(
      (r) => { setNote(`Added ${r.added} ${r.added === 1 ? "grant" : "grants"}.${r.skipped.length ? ` Skipped ${r.skipped.length}: ${r.skipped.slice(0, 5).join("; ")}${r.skipped.length > 5 ? "…" : ""}` : ""}`); return load(season); },
      (e) => setError(e instanceof Error ? e.message : "That file didn't import."),
    );
  };

  return (
    <Screen>
      <PageHeader title="Grant tracker" sub="Every grant we have found or applied for, and how far along it is." actions={
        <>
          <SeasonSelect seasons={list.seasons} value={list.season} onChange={(s) => void load(s)} />
          <Btn onClick={() => setAddOpen(!addOpen)}>+ Add a grant</Btn>
          {canEdit && <ImportMenu onPrevious={previous.length ? () => setImportOpen(true) : undefined} onCsv={csv} />}
          <ExportMenu filename={`grant-tracker-${list.season}.csv`} rows={exportRows} />
        </>
      } />
      {error && <Note tone="bad">{error}</Note>}
      {addOpen && (
        <div className="k-box k-form">
          <p className="k-hint">Anyone can add a grant and its link. The rest is filled in as it moves along.</p>
          <Fields cols={2}>
            <Field label="Grant title"><input className="k-input" value={add.title} onChange={(e) => setAdd({ ...add, title: e.target.value })} /></Field>
            <Field label="Application link"><input className="k-input" type="url" value={add.link} onChange={(e) => setAdd({ ...add, link: e.target.value })} /></Field>
          </Fields>
          <div className="biz-row"><Btn kind="primary" onClick={() => void addGrant()}>Add to the tracker</Btn><Btn onClick={() => setAddOpen(false)}>Close</Btn></div>
        </div>
      )}
      {canEdit && importOpen && (
        <div className="k-box k-form">
          <div className="biz-row">
            <Field label="Import grants from a previous season">
              <select className="k-input" value={importFrom} onChange={(e) => setImportFrom(e.target.value)}>
                <option value="">Pick a season…</option>
                {previous.map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </Field>
            <Btn kind="primary" disabled={!importFrom} onClick={() => void business.importGrants(importFrom).then((n) => { setNote(n ? `Added ${n} ${n === 1 ? "grant" : "grants"}.` : "Everything from that season is already here."); setImportOpen(false); return load(season); }, (e) => setError(e instanceof Error ? e.message : "That didn't import."))}>Import</Btn>
            <Btn onClick={() => setImportOpen(false)}>Close</Btn>
          </div>
          <p className="k-hint">Brings over each grant, its link and its notes. It does not bring statuses. A grant that was accepted before is marked Prior funder automatically.</p>
        </div>
      )}
      {note && <p className="k-hint" role="status">{note}</p>}
      <Toggle label="Wrap text (show everything that is cut off)" checked={wrap} onChange={setWrap} />
      <Tabs items={[{ id: "all", label: `All ${rows.length}` }, ...counts.map((n, i) => ({ id: String(i), label: `Stage ${i} · ${n}` }))]} value={stage} onChange={setStage} />
      <PrivateNote>
        Everyone sees the grant and its stage. Writers, outcomes, and amounts are for Operations, leads, boosters, and mentors, who can also change anything in the tracker.
        {canEdit ? " Click any text to change it. Grant titles stay as links." : ""}
      </PrivateNote>
      <div className={`biz-table${wrap ? " biz-wrap" : ""}`}>
        <DataTable columns={columns} rows={shown} rowKey={(r) => r._id} statusKey="status" rowExtra={offer} actionsWidth="44px" actions={canEdit ? (r) => <Btn icon="edit" title={`Edit ${r.title}`} onClick={() => setEditing(r._id)} /> : undefined} empty={rows.length ? "Nothing at this stage." : "No grants yet this season. Add one above."} />
      </div>
      {canEdit && editRow && isFull(editRow) && <EditGrant key={editRow._id} grant={editRow} onSave={async (fields) => { await change(editRow, fields); setEditing(null); }} onClose={() => setEditing(null)} onDelete={async () => { await business.deleteGrant(editRow._id).then(() => { setEditing(null); return load(season); }, (e) => setError(e instanceof Error ? e.message : "That didn't delete.")); }} />}
      <Stages stages={business.GRANT_STAGES} notes={STAGE_NOTES} footer="A student's grant writes a row here after Operations approves it. The live grant list (grants we can apply to) stays in its spreadsheet." />
      <PeopleList id="biz-people" />
    </Screen>
  );
}

/** "Editing: <grant>": the fields that don't fit in a row, the application's questions and our answers, and taking the grant off the tracker. */
function EditGrant({ grant, onSave, onDelete, onClose }: { grant: Grant; onSave: (fields: Partial<Grant>) => Promise<void>; onDelete: () => Promise<void>; onClose: () => void }) {
  const [form, setForm] = useState({ title: grant.title, organization: grant.organization, link: grant.link, deadline: grant.deadline, kind: grant.kind });
  const [qa, setQa] = useState<business.QA[]>(business.qaOf(grant));
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });
  const change = (i: number, field: keyof business.QA, value: string) => setQa(qa.map((x, n) => (n === i ? { ...x, [field]: value } : x)));
  return (
    <Section title="Edit">
      <div className="k-box k-form">
        <div className="biz-edit-head"><strong>Editing: {grant.title}</strong><span className="biz-row"><Btn kind="primary" small onClick={() => void onSave({ ...form, qa, questions: "" } as Partial<Grant>)}>Save</Btn><Btn small onClick={onClose}>Close</Btn></span></div>
        <Fields cols={2}>
          <Field label="Grant title"><input className="k-input" value={form.title} onChange={set("title")} /></Field>
          <Field label="Organization or company"><input className="k-input" value={form.organization} onChange={set("organization")} /></Field>
          <Field label="Application link"><input className="k-input" type="url" value={form.link} onChange={set("link")} /></Field>
          <Field label="Deadline"><input className="k-input" value={form.deadline} onChange={set("deadline")} /></Field>
          <Field label="Type of funder" hint="Stats counts the grants we fill out by type.">
            <select className="k-input" value={form.kind} onChange={set("kind")}>
              <option value=""></option>
              {business.GRANT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
          </Field>
        </Fields>
        <div className="biz-qa">
          <strong>Questions from the application</strong>
          <span className="k-hint">Optional, but highly recommended. They load into the Answer bank under Longer answers, so the next person has them.</span>
          {qa.map((x, i) => (
            <div key={i} className="biz-qa-row">
              <input className="k-input" aria-label={`Question ${i + 1}`} placeholder="Question" value={x.question} onChange={(e) => change(i, "question", e.target.value)} />
              <textarea className="k-input" aria-label={`Answer ${i + 1}`} rows={3} placeholder="Our answer" value={x.answer} onChange={(e) => change(i, "answer", e.target.value)} />
              <Btn icon="remove" title="Remove this question" onClick={() => setQa(qa.filter((_, n) => n !== i))} />
            </div>
          ))}
          <div><Btn onClick={() => setQa([...qa, { question: "", answer: "" }])}>+ Add a question</Btn></div>
        </div>
        <div><Btn onClick={() => { if (window.confirm(`Take ${grant.title} off the Grant tracker? This can't be undone.`)) void onDelete(); }}>Delete this grant</Btn></div>
      </div>
    </Section>
  );
}
