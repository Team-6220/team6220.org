// /apps/business/emails: every email Operations sends to sponsors (invitations, thank-yous, team updates).
// Nothing goes out by itself: the app gets each one ready and Operations clicks Send. Pitches are sent from a student's pitch page.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, DataTable, Note, PageHeader, Pill, Screen, Section, type Column, type Tone } from "@team6220/ui";
import { ErrorNote, shortDate } from "./student";

type Kind = business.SentEmail["kind"];
const KINDS: { id: Kind; label: string; pill: string; tone: Tone }[] = [
  { id: "invitation", label: "Invitation to an event", pill: "Invitation", tone: "blue" },
  { id: "thanks", label: "Thank-you letter", pill: "Thank you", tone: "ok" },
  { id: "update", label: "Team update", pill: "Team update", tone: "gold" },
];
const kindOf = (id: Kind) => KINDS.find((k) => k.id === id)!;
const SENDING = "Sent from business@team6220.org, one email per sponsor (they never see each other). Replies go to operations@team6220.org.";

export function Emails({ me }: { me: Me }) {
  const [data, setData] = useState<business.EmailQueue | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [kind, setKind] = useState<Kind>("invitation");
  const [eventId, setEventId] = useState("");
  const [chosen, setChosen] = useState<Set<string> | null>(null);
  const [about, setAbout] = useState("");
  const [highlights, setHighlights] = useState("");
  const [coming, setComing] = useState("");
  const [sending, setSending] = useState(false);
  const load = () => business.emails().then(setData, (e) => setError(e instanceof Error ? e.message : "We couldn't load the emails."));
  useEffect(() => void load(), []);

  if (!data) return <Screen><PageHeader title="Sponsor emails" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;
  const canSend = me.roles.bizApprover;
  const everyone = data.sponsors.map((s) => s._id);
  const picked = chosen ?? new Set(everyone);
  const event = data.events.find((e) => e._id === eventId) ?? data.events[0];
  const recipients = data.sponsors.filter((s) => picked.has(s._id));
  const template = data.templates.find((t) => t.kind === kind);
  const preview = recipients[0] && template && (kind !== "invitation" || event)
    ? business.composeEmail(template, {
      sponsor: recipients[0], contactName: recipients[0].contactName, yourName: data.yourName, month: data.month,
      event: event ? { title: event.title, date: event.date, place: event.location } : undefined,
      about, highlights, events: coming,
    })
    : null;

  const prepare = (next: Kind, sponsorIds?: string[]) => {
    setKind(next);
    setChosen(sponsorIds ? new Set(sponsorIds) : null);
    setNote("");
    document.getElementById("send-form")?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const send = async () => {
    setError(""); setNote(""); setSending(true);
    try {
      const done = await business.sendEmail({ kind, sponsorIds: recipients.map((s) => s._id), eventId: kind === "invitation" ? event?._id : undefined, about, highlights, events: coming });
      setNote(`Sent to ${done.sent} sponsor${done.sent === 1 ? "" : "s"}.${done.failed.length ? ` These didn't go through: ${done.failed.join(", ")}.` : ""}`);
      setChosen(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That didn't send.");
    } finally {
      setSending(false);
    }
  };

  const columns: Column<business.SentEmail>[] = [
    { key: "sentAt", label: "Date", width: "80px", menu: ["date"], render: (r) => shortDate(r.sentAt) },
    { key: "kind", label: "Email", width: "120px", menu: ["group"], value: (r) => kindOf(r.kind).pill, render: (r) => <Pill tone={kindOf(r.kind).tone}>{kindOf(r.kind).pill}</Pill> },
    { key: "subject", label: "Subject", width: "minmax(0, 2fr)" },
    { key: "companies", label: "To", width: "minmax(0, 1.4fr)", value: (r) => r.companies.join(", ") },
    { key: "sentBy", label: "Sent by", width: "110px", menu: ["group"] },
  ];

  return (
    <Screen>
      <PageHeader title="Sponsor emails" sub="Every email Operations sends to sponsors: event invitations, thank-you letters, and team updates. Pitches are sent by students from their pitch page." />
      <Note tone="blue"><strong>Nothing is sent automatically.</strong> The app gets each email ready (who it is for, the template, the details filled in), and it only goes out when an Operations member clicks Send. {SENDING}</Note>
      <ErrorNote message={error} />
      {note && <Note tone="ok">{note}</Note>}

      <Section title={`Ready to send · ${data.ready.length}`}>
        <div className="k-box biz-ready">
          {data.ready.length === 0 && <p className="k-hint biz-pad">Nothing is waiting. Thank-you letters appear when a sponsor reaches Received, and the team update once a month.</p>}
          {data.ready.map((r, i) => (
            <div key={`${r.kind}:${r.id}`} className="biz-ready-row">
              <Pill tone={kindOf(r.kind).tone}>{kindOf(r.kind).pill}</Pill>
              <span className="biz-ready-text"><strong>{r.title}</strong><br /><span className="k-hint">{r.detail} · To: {data.sponsors.filter((s) => r.sponsorIds.includes(s._id)).map((s) => s.company).join(", ")}</span></span>
              <Btn small kind={i === 0 ? "primary" : "quiet"} onClick={() => prepare(r.kind, r.sponsorIds)}>{r.kind === "update" ? "Write the update" : "Review and send"}</Btn>
            </div>
          ))}
        </div>
      </Section>

      <Section id="send-form" title="Review and send">
        <div className="k-box biz-box biz-mail-send">
          <div className="biz-mail-form">
            <label className="biz-drop-label">Email
              <select className="k-input" value={kind} onChange={(e) => { setKind(e.target.value as Kind); setNote(""); }}>
                {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
              </select>
            </label>
            {kind === "invitation" && (
              <label className="biz-drop-label">Event
                <select className="k-input" value={event?._id ?? ""} onChange={(e) => setEventId(e.target.value)}>
                  {data.events.map((e) => <option key={e._id} value={e._id}>{e.title} · {shortDate(e.startDate)}</option>)}
                </select>
                <span className="k-hint">Any upcoming competition or event on the Calendar.</span>
              </label>
            )}
            {kind === "invitation" && <label className="biz-drop-label biz-wide">About the event (optional)<textarea className="k-input" rows={3} value={about} onChange={(e) => setAbout(e.target.value)} /></label>}
            {kind === "update" && <label className="biz-drop-label biz-wide">Highlights<textarea className="k-input" rows={4} value={highlights} onChange={(e) => setHighlights(e.target.value)} /><span className="k-hint">What the team did this month. A blank line starts a new paragraph.</span></label>}
            {kind === "update" && <label className="biz-drop-label biz-wide">Coming up<textarea className="k-input" rows={2} value={coming} onChange={(e) => setComing(e.target.value)} /></label>}
            <div className="biz-drop-label biz-wide">To
              <div className="k-box biz-recipients">
                {data.sponsors.length === 0 && <span className="k-hint">No sponsors with an email address yet. A sponsor needs to be Accepted or Received, with an email in the Contact column.</span>}
                {data.sponsors.map((s) => (
                  <label key={s._id} className="biz-check">
                    <input type="checkbox" checked={picked.has(s._id)} onChange={(e) => { const next = new Set(picked); if (e.target.checked) next.add(s._id); else next.delete(s._id); setChosen(next); }} />
                    {s.company} <span className="k-hint">{[s.contactName, s.tier].filter(Boolean).join(" · ")}</span>
                  </label>
                ))}
              </div>
            </div>
          </div>
          <div className="biz-mail-preview">
            {preview ? (
              <>
                <div><strong>Subject</strong> {preview.subject}</div>
                <div className="biz-mailpaper" dangerouslySetInnerHTML={{ __html: business.emailHtml(preview.paragraphs, business.WEB_IMAGES) }} />
                <span className="k-hint">Preview for {recipients[0].company}. Each sponsor gets their own copy with their contact's name.</span>
              </>
            ) : <p className="k-hint">{recipients.length ? "Pick an event to see the email." : "Pick at least one sponsor to see the email."}</p>}
          </div>
        </div>
        <div className="biz-row biz-send-actions">
          <Btn kind="primary" disabled={!canSend || sending || !recipients.length || !preview} onClick={() => void send()}>{sending ? "Sending…" : `Send to ${recipients.length} sponsor${recipients.length === 1 ? "" : "s"}`}</Btn>
          <Btn onClick={() => { setChosen(null); setAbout(""); setHighlights(""); setComing(""); setNote(""); }}>Cancel</Btn>
          <span className="k-hint">{canSend ? SENDING : "Only Operations and leads can send. You can look at what is ready and what was sent."}</span>
        </div>
      </Section>

      <Section title="Sent">
        <DataTable columns={columns} rows={data.sent} rowKey={(r) => r._id} sort={{ key: "sentAt", dir: "desc" }} statusKey="kind" empty="Nothing sent yet." />
      </Section>
      <Note>Templates for each email are in Email templates. Reminders about emails waiting here go to Operations once a month on Discord.</Note>
    </Screen>
  );
}
