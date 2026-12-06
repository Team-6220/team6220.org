// /apps/business/grants: Grants, for 1-2-3-100. Apply for two. Step 1 is getting approval to apply; step 2 is sending the
// submitted application. The grant goes on the Grant tracker once Operations approves step 2.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, Chips, Field, Fields, Note, PageHeader, Screen } from "@team6220/ui";
import { Fold, PeopleList, businessHref } from "./shared";
import { ErrorNote, FileDrop, OutLink, PdfHelp, Step, stateOf, useAct, useMy } from "./student";

const BLANK = { title: "", organization: "", kind: "", link: "", deadline: "", asking: "", amount: "", notes: "", submittedOn: "", resultNotes: "" };

/** The team facts grant forms keep asking for (from the Answer bank), each with a Copy button. */
function QuickAnswers() {
  const [facts, setFacts] = useState<business.AnswerRow[]>([]);
  const [copied, setCopied] = useState("");
  useEffect(() => void business.bank().then((b) => setFacts(b.rows.filter((r) => r.kind === "fact")), () => undefined), []);
  if (!facts.length) return null;
  const copy = (id: string, text: string) => { void navigator.clipboard.writeText(text).catch(() => undefined); setCopied(id); };
  return (
    <Fold icon="list" title="Quick answers: team facts to copy into the form">
      {facts.map((f) => {
        const value = f.value.split(" | ")[0];
        return (
          <div key={f._id} className="biz-row">
            <span className="k-hint">{f.label}</span><strong>{value}</strong>
            <Btn small onClick={() => copy(f._id, value)}>{copied === f._id ? "Copied" : "Copy"}</Btn>
          </div>
        );
      })}
      <p className="k-hint">The Answer bank in the menu has more, including long answers.</p>
    </Fold>
  );
}

export function StudentGrants({ me }: { me: Me }) {
  const ops = me.roles.bizApprover; // Operations can write more than two grants, and don't have to pick this option first
  const { my, error, reload, setError } = useMy();
  const { act, busy } = useAct(reload, setError);
  const [slot, setSlot] = useState("1");
  const grant = my?.records.grants.find((g) => g.slot === Number(slot)) ?? null;
  const [form, setForm] = useState(BLANK);
  useEffect(() => {
    setForm(grant ? { title: grant.title, organization: grant.organization, kind: grant.kind, link: grant.link, deadline: grant.deadline, asking: grant.asking, amount: grant.amount, notes: grant.notes, submittedOn: grant.submittedOn, resultNotes: grant.resultNotes } : BLANK);
  }, [grant?._id, grant?.plan.status, grant?.result.status, slot]);
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  if (!my) return <Screen><PageHeader title="Grants" back={{ label: "My 1-2-3-100", href: businessHref("my") }} />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;
  if (!ops && my.records.choice?.option !== "grant") return <Screen><PageHeader title="Grants" back={{ label: "My 1-2-3-100", href: businessHref("my") }} /><Note>You picked something else. Choose Grants on <a className="k-link" href={businessHref("my")}>My 1-2-3-100</a> to do this one.</Note></Screen>;

  const done = my.records.grants.filter((g) => business.isApproved(g.result)).length;
  const waiting = my.records.grants.filter((g) => g.plan.status === "waiting" || g.result.status === "waiting").length;
  const planOpen = !grant || business.isOpen(grant.plan);
  const approved = !!grant && grant.plan.status === "approved";
  const resultOpen = approved && business.isOpen(grant!.result);
  const save = () => business.itemSave("grant", form, grant ? { id: grant._id } : { slot: Number(slot) });
  const ensure = async () => grant ?? (await save());

  return (
    <Screen>
      <PageHeader title="Grants" sub="Apply for two grants. Step 1 is getting approval to apply. Step 2 is sending the submitted application." back={{ label: "My 1-2-3-100", href: businessHref("my") }} actions={<OutLink href={my.settings.grantListUrl}>Open the live grant list</OutLink>} />
      <div className="biz-row"><strong>Your grants</strong><span className="k-hint">{done} of 2 done{waiting ? ` · ${waiting} waiting on Operations` : ""}</span></div>
      <div className="biz-row">
        <Chips items={[...new Set([...(ops ? my.records.grants.map((g) => g.slot) : [1, 2]), Number(slot), 1, 2])].sort((a, b) => a - b).map((n) => ({ id: String(n), label: `Grant ${n}` }))} value={slot} onChange={setSlot} />
        {ops && <Btn onClick={() => setSlot(String(Math.max(2, ...my.records.grants.map((g) => g.slot), Number(slot)) + 1))}>+ Add another grant</Btn>}
      </div>
      <ErrorNote message={error} />
      <Step n={1} title="Plan and review" state={grant ? stateOf(grant.plan.status) : "your-turn"} note={grant?.plan.status === "sent-back" ? `Operations sent it back: ${grant.plan.note}` : "Type it in, add your application, then send it to Operations."}>
        {planOpen && <p className="biz-warn"><b>DO NOT SUBMIT THE APPLICATION YET.</b> Only upload it here, so Operations can review it. Wait until Operations approves step 1. Then come back for step 2.</p>}
        {planOpen && <QuickAnswers />}
        <Fields cols={2}>
          <Field label="Grant title"><input className="k-input" value={form.title} onChange={set("title")} disabled={!planOpen} /></Field>
          <Field label="Organization or company (optional)" hint="Who gives the grant, if there is one"><input className="k-input" value={form.organization} onChange={set("organization")} disabled={!planOpen} /></Field>
          <Field label="Kind of grant" hint="Pick the closest one. Operations can change it"><select className="k-input" value={form.kind} onChange={set("kind")} disabled={!planOpen}><option value="">Not sure</option>{business.GRANT_KINDS.map((k) => <option key={k} value={k}>{k}</option>)}</select></Field>
          <Field label="Application link"><input className="k-input" type="url" value={form.link} onChange={set("link")} disabled={!planOpen} /></Field>
          <Field label="Deadline" hint="Type it in from the application. Type Rolling if it never closes"><input className="k-input" value={form.deadline} onChange={set("deadline")} disabled={!planOpen} /></Field>
        </Fields>
        <Field label="What we are asking for"><textarea className="k-input" rows={3} value={form.asking} onChange={set("asking")} disabled={!planOpen} /></Field>
        <Field label="Amount requested"><span className="biz-money-in">$ <input className="k-input" inputMode="decimal" value={form.amount} onChange={set("amount")} disabled={!planOpen} /></span></Field>
        <FileDrop label="Your application before you submit it (PDF is best, or screenshots)" hint="Drop a PDF here, or screenshots of every page" file={grant?.application ?? null} disabled={!planOpen} onFile={(f) => void act(async () => { const g = await ensure(); await business.itemSave("grant", form, { id: g._id }); await business.attach("grant", g._id, "application", f); })} />
        <PdfHelp />
        <p className="k-hint">This is for Operations to review. It is not kept once you send the finished version in step 2.</p>
        <Field label="Notes or questions for Operations" hint="Optional. Operations sees this when they review"><textarea className="k-input" rows={3} value={form.notes} onChange={set("notes")} disabled={!planOpen} /></Field>
        {planOpen && <div><Btn kind="primary" disabled={busy} onClick={() => void act(async () => { const g = await save(); await business.itemSend("grant", g._id, "plan"); })}>{ops ? "Save and move to step 2" : "Send to Operations for approval"}</Btn></div>}
      </Step>
      <Step n={2} title="Submit and send the final version" state={grant?.result.status === "approved" ? "done" : approved ? stateOf(grant!.result.status) : "locked"} note={approved ? "Submit it, then send the submitted version here" : "Opens after approval. Submit it only after Operations approves step 1"}>
        <Fields cols={2}>
          <Field label="Date you submitted"><input className="k-input" type="date" value={form.submittedOn} onChange={set("submittedOn")} disabled={!resultOpen} /></Field>
        </Fields>
        <FileDrop label="The submitted application (PDF is best, or screenshots)" hint="Drop the final PDF here, or screenshots of every page" file={grant?.finalFile ?? null} disabled={!resultOpen} onFile={(f) => void act(() => business.attach("grant", grant!._id, "finalFile", f))} />
        <PdfHelp />
        <Field label="Notes or questions for Operations" hint="Optional. Operations sees this when they review"><textarea className="k-input" rows={3} value={form.resultNotes} onChange={set("resultNotes")} disabled={!resultOpen} /></Field>
        <div><Btn kind="primary" disabled={!resultOpen || busy} onClick={() => void act(async () => { await business.itemSave("grant", { submittedOn: form.submittedOn, resultNotes: form.resultNotes }, { id: grant!._id }); await business.itemSend("grant", grant!._id, "result"); })}>{ops ? "Save and finish" : "Send to Operations"}</Btn></div>
        <p className="k-hint">When you finish, this grant is added to the Grant tracker for you. The outcome and amount are filled in there when the grant answers.</p>
      </Step>
      <PeopleList id="biz-people" />
    </Screen>
  );
}
