// /apps/business/bank: the answers grant forms ask for again and again. Leads keep them up to date; students copy them.
// What is in it (EIN, contacts) is kept in Wix, never in the code.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, DataTable, Note, PageHeader, Screen, Section, type Column } from "@team6220/ui";
import { ErrorNote } from "./student";

/** What a piece of a fact is, for its Copy button: a web address is a Link, then Email, Phone, otherwise the Name. */
const partLabel = (part: string, fact: string) => (/instagram/i.test(fact) && !/^https?:\/\//i.test(part) ? "Handle" : /^https?:\/\//i.test(part) ? "Link" : /@/.test(part) ? "Email" : /^[\d()+ .-]{7,}$/.test(part) ? "Phone" : "Name");
const copy = (text: string) => void navigator.clipboard.writeText(text).catch(() => undefined);

type Row = business.AnswerRow;
type Long = { key: string; row: Row | null; question: string; answer: string; usedIn: string };

export function Bank({ me }: { me: Me }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof business.bank>> | null>(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Partial<Row> | null>(null);
  const load = () => business.bank().then(setData, (e) => setError(e instanceof Error ? e.message : "We couldn't load the answer bank."));
  useEffect(() => void load(), []);
  const lead = me.roles.lead;

  if (!data) return <Screen><PageHeader title="Answer bank" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;
  const act = async (what: () => Promise<unknown>) => {
    setError("");
    try { await what(); await load(); } catch (e) { setError(e instanceof Error ? e.message : "That didn't save."); }
  };
  const note = data.rows.find((r) => r.kind === "note");
  const facts = data.rows.filter((r) => r.kind === "fact");
  const longs: Long[] = [
    ...data.rows.filter((r) => r.kind === "long").map((r) => ({ key: r._id, row: r, question: r.label, answer: r.value, usedIn: r.usedIn })),
    ...data.fromGrants.flatMap((g) => g.qa.map((x, i) => ({ key: `grant:${g.season}:${g.title}:${i}`, row: null, question: x.question, answer: x.answer, usedIn: g.title }))),
  ];
  const columns: Column<Long>[] = [
    { key: "question", label: "Question", width: "minmax(0, 1.2fr)", menu: ["text"] },
    { key: "answer", label: "Answer", width: "minmax(0, 2.6fr)", render: (r) => <span className="biz-clamp">{r.answer}</span> },
    { key: "usedIn", label: "Used in", width: "minmax(0, 1fr)", menu: ["text"] },
  ];

  return (
    <Screen>
      <PageHeader title="Answer bank" sub="The answers grant forms ask for again and again. Leads keep them up to date, students copy them." actions={lead ? <Btn onClick={() => setEditing(!editing)}>{editing ? "Done" : "✎ Edit"}</Btn> : undefined} />
      <ErrorNote message={error} />
      {(note || editing) && (editing
        ? <textarea className="k-input" rows={2} aria-label="Note at the top" defaultValue={note?.value ?? ""} placeholder="A note at the top, for everyone" onBlur={(e) => e.target.value !== (note?.value ?? "") && void act(() => business.saveAnswer({ ...(note ? { _id: note._id } : {}), kind: "note", label: "", value: e.target.value }))} />
        : <Note tone="blue">{note!.value}</Note>)}

      <Section title="Team facts">
        <div className="k-box biz-facts">
          {facts.map((f) => {
            const parts = f.value.split(" | ");
            return editing ? (
              <div key={f._id} className="biz-fact biz-fact--edit">
                <input className="k-input" aria-label="Name" defaultValue={f.label} onBlur={(e) => e.target.value !== f.label && void act(() => business.saveAnswer({ _id: f._id, kind: "fact", label: e.target.value, value: f.value }))} />
                <input className="k-input" aria-label={`${f.label}: answer`} defaultValue={f.value} onBlur={(e) => e.target.value !== f.value && void act(() => business.saveAnswer({ _id: f._id, kind: "fact", label: f.label, value: e.target.value }))} />
                <Btn icon="remove" title="Remove this line" onClick={() => void act(() => business.removeAnswer(f._id))} />
              </div>
            ) : (
              <div key={f._id} className="biz-fact">
                <span className="k-hint">{f.label}</span>
                {parts.length > 1 ? (
                  <span className="biz-parts">{parts.map((p, i) => <span key={i}>{p}<Btn small icon="copy" onClick={() => copy(p)}>{partLabel(p, f.label)}</Btn></span>)}</span>
                ) : <><span>{f.value}</span><Btn small icon="copy" onClick={() => copy(f.value)}>Copy</Btn></>}
              </div>
            );
          })}
          {facts.length === 0 && <p className="k-hint">Nothing here yet.{lead ? " Use Edit to add the team's facts." : ""}</p>}
        </div>
        {editing && <div><Btn onClick={() => void act(() => business.saveAnswer({ kind: "fact", label: "New fact", value: "…" }))}>+ Add a fact</Btn><span className="k-hint"> For a contact, write the parts as: Name | email | phone</span></div>}
      </Section>

      <Section title="Longer answers - use for inspiration">
        <Note>Got a new question on a grant you filled out? Add it here with your answer, so the next person has it.</Note>
        <DataTable columns={columns} rows={longs} rowKey={(r) => r.key} actionsWidth="92px" empty="No answers yet."
          actions={(r) => <>{lead && r.row && <Btn icon="edit" title="Change this answer" onClick={() => setDraft(r.row!)} />}<Btn icon="copy" title="Copy the answer" onClick={() => copy(r.answer)} /></>} />
        <div><Btn onClick={() => setDraft({ kind: "long", label: "", value: "", usedIn: "" })}>+ Add a question and answer</Btn></div>
        {draft && (
          <div className="k-box biz-box k-form">
            <input className="k-input" placeholder="Question" value={draft.label ?? ""} onChange={(e) => setDraft({ ...draft, label: e.target.value })} />
            <textarea className="k-input" rows={5} placeholder="Answer" value={draft.value ?? ""} onChange={(e) => setDraft({ ...draft, value: e.target.value })} />
            <input className="k-input" placeholder="Used in (optional)" value={draft.usedIn ?? ""} onChange={(e) => setDraft({ ...draft, usedIn: e.target.value })} />
            <div className="biz-row">
              <Btn kind="primary" onClick={() => void act(async () => { await (lead || draft._id ? business.saveAnswer({ ...draft, kind: "long" }) : business.addAnswer(draft.label ?? "", draft.value ?? "", draft.usedIn ?? "")); setDraft(null); })}>Save</Btn>
              <Btn onClick={() => setDraft(null)}>Cancel</Btn>
              {draft._id && <Btn icon="remove" title="Remove this answer" onClick={() => void act(async () => { await business.removeAnswer(draft._id!); setDraft(null); })} />}
            </div>
          </div>
        )}
      </Section>
      <Note>Questions pasted into a grant in the Grant tracker also show up here.</Note>
    </Screen>
  );
}
