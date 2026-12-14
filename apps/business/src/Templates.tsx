// /apps/business/templates: the master copy of every email to sponsors. Operations and leads change them.
// What they say (EIN, phone numbers) is kept in Wix, never in the code; the code only has plain starter text.
import { useEffect, useState, type ReactNode } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, Chips, Note, PageHeader, Screen, Tabs } from "@team6220/ui";
import { ErrorNote } from "./student";

type Group = "pitch" | "invitation" | "thanks" | "update";
const GROUPS: { id: Group; label: string; about: string }[] = [
  { id: "pitch", label: "Pitches", about: "Students use these from a sponsor pitch, where they fill in themselves." },
  { id: "invitation", label: "Invitations", about: "Sent to sponsors when Operations clicks Send for an event. Never sent automatically." },
  { id: "thanks", label: "Thank you", about: "Sent once to each new sponsor when Operations clicks Send. The benefits are filled in from the sponsor's tier." },
  { id: "update", label: "Team updates", about: "Operations writes the highlights each month and clicks Send." },
];
const FROM: Record<Group, string> = {
  pitch: "From business@team6220.org · copies a mentor and operations@team6220.org",
  invitation: "From business@team6220.org · replies go to operations@team6220.org · sent from Sponsor emails",
  thanks: "From business@team6220.org · replies go to operations@team6220.org · sent from Sponsor emails",
  update: "From business@team6220.org · replies go to operations@team6220.org · sent from Sponsor emails",
};

/** The message with each [Field] picked out in gold: those are filled in automatically. */
export function Highlighted({ text }: { text: string }): ReactNode {
  return text.split(/(\[[^\]]+\])/g).map((part, i) => (/^\[[^\]]+\]$/.test(part) ? <mark key={i} className="biz-field">{part}</mark> : part));
}

export function Templates({ me }: { me: Me }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof business.templates>> | null>(null);
  const [error, setError] = useState("");
  const [group, setGroup] = useState<Group>("pitch");
  const [name, setName] = useState("Main");
  const [editing, setEditing] = useState(false);
  const [form, setForm] = useState({ subject: "", body: "" });
  const [testTo, setTestTo] = useState("");
  const [note, setNote] = useState("");
  const [check, setCheck] = useState<string[]>([]);
  const [working, setWorking] = useState<"" | "sending" | "checking">("");
  const load = () => business.templates().then(setData, (e) => setError(e instanceof Error ? e.message : "We couldn't load the templates."));
  useEffect(() => void load(), []);

  if (!data) return <Screen><PageHeader title="Email templates" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;
  const inGroup = data.templates.filter((t) => t.kind === group);
  const shown = inGroup.find((t) => t.name === name) ?? inGroup[0];
  const slot = business.TEMPLATE_SLOTS.find((s) => s.kind === shown?.kind && s.name === shown?.name);
  const pick = (next: Group) => { setGroup(next); setName(data.templates.find((t) => t.kind === next)?.name ?? ""); setEditing(false); };
  const canEdit = me.roles.bizApprover;

  return (
    <Screen>
      <PageHeader title="Email templates" sub="The master copy of every email to sponsors." actions={canEdit ? <Btn onClick={() => { setEditing(!editing); if (shown) setForm({ subject: shown.subject, body: shown.body }); }}>{editing ? "Cancel" : "✎ Edit templates"}</Btn> : undefined} />
      <ErrorNote message={error} />
      {note && <Note tone="ok">{note}</Note>}
      <Tabs items={GROUPS.map((g) => ({ id: g.id, label: g.label }))} value={group} onChange={pick} />
      <p className="k-hint">{GROUPS.find((g) => g.id === group)!.about}</p>
      {group === "pitch" && <Chips items={inGroup.map((t) => ({ id: t.name, label: business.TEMPLATE_SLOTS.find((s) => s.name === t.name)?.title ?? t.name }))} value={shown?.name ?? ""} onChange={(n) => { setName(n); setEditing(false); }} />}
      {shown && (
        <div className="k-box biz-mailbox">
          {editing ? (
            <>
              <label className="biz-drop-label">Subject<input className="k-input" value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} /></label>
              <label className="biz-drop-label">Message<textarea className="k-input" rows={18} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
              <p className="k-hint">Leave a blank line between paragraphs. Write fields like [Contact] and [Company] in square brackets and they are filled in automatically.</p>
              <div><Btn kind="primary" onClick={() => void business.saveTemplate({ kind: shown.kind, name: shown.name, ...form }).then(() => { setEditing(false); return load(); }, (e) => setError(e instanceof Error ? e.message : "That didn't save."))}>Save {slot?.title.toLowerCase()}</Btn></div>
            </>
          ) : (
            <>
              <div className="biz-mailhead"><span><b>Subject</b> <Highlighted text={shown.subject} /></span><span className="k-hint">{FROM[group]}</span></div>
              {shown.body.split("\n\n").map((p, i) => <p key={i}>{p.split("\n").map((line, j) => <span key={j}>{j > 0 && <br />}<Highlighted text={line} /></span>)}</p>)}
            </>
          )}
        </div>
      )}
      <Note>Gold highlights are filled in automatically. The logo with wings is added at the bottom of every email.</Note>
      {canEdit && (
        <div className="k-box biz-box biz-tests">
          <strong>Send a test of every template</strong>
          <p className="k-hint">Sends all six to one address, filled in with made-up details, exactly as sponsors would get them. Check them in Gmail before anything real goes out.</p>
          <div className="biz-row">
            <input className="k-input" type="email" placeholder="you@example.com" aria-label="Send the tests to" value={testTo} onChange={(e) => setTestTo(e.target.value)} />
            <Btn kind="primary" disabled={!testTo.trim() || !!working} onClick={() => { setError(""); setNote(""); setWorking("sending"); void business.sendTests(testTo).then((n) => setNote(`Sent ${n} test emails to ${testTo}. They should arrive within a minute.`), (e) => setError(e instanceof Error ? e.message : "The tests didn't send.")).finally(() => setWorking("")); }}>{working === "sending" ? "Sending…" : "Send the tests"}</Btn>
            <Btn disabled={!!working} onClick={() => { setError(""); setNote(""); setCheck([]); setWorking("checking"); void business.checkHelper().then(setCheck, (e) => setError(e instanceof Error ? e.message : "The check didn't run.")).finally(() => setWorking("")); }}>{working === "checking" ? "Checking…" : "Check that sending works"}</Btn>
          </div>
          {working && <p className="k-hint biz-working" role="status"><span className="biz-spin" aria-hidden="true" /> {working === "sending" ? "Sending six emails. This can take up to a minute, so please wait." : "Checking. This can take a few seconds."}</p>}
          {check.length > 0 && <ul className="k-hint">{check.map((l) => <li key={l}>{l}</li>)}</ul>}
        </div>
      )}
    </Screen>
  );
}
