// /apps/business/benefits: what each sponsor has been given, the logos we still need, and the thank-you posts to make.
// Everyone with the Business role can change anything here. Benefits that come from an email or a post tick by themselves.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, Note, PageHeader, Pill, Screen, Section, Stats, StatusChip, Tabs, type StatusOption } from "@team6220/ui";
import { businessHref } from "./shared";
import { ErrorNote, shortDate } from "./student";

type View = business.BenefitsView;
type Sponsor = View["sponsors"][number];

const STATUS: StatusOption[] = [
  { label: "To do", tone: "calm" }, { label: "Requested", tone: "warn" }, { label: "Scheduled", tone: "blue" }, { label: "Done", tone: "ok" }, { label: "Not wanted", tone: "calm" },
];
const LOGO: StatusOption[] = [{ label: "Missing", tone: "bad" }, { label: "PNG", tone: "warn" }, { label: "SVG", tone: "ok" }];
const copy = (text: string) => void navigator.clipboard.writeText(text).catch(() => undefined);

/** The 1080 x 1080 picture for a sponsor's post. Drawn as SVG so it stays sharp; "Download image" turns it into a PNG. */
function postSvg(sponsor: Sponsor): string {
  const post = business.postFor(sponsor);
  const name = post.company.toUpperCase().replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const plain = post.company.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080"><rect width="1080" height="1080" fill="#000"/><rect x="36" y="36" width="1008" height="1008" fill="none" stroke="#ffa300" stroke-width="6"/><path d="M36 860 L1044 700 L1044 1044 L36 1044 Z" fill="#ffa300" opacity=".14"/>`
    + `<text x="540" y="150" fill="#ffa300" font-size="44" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="6">LOS AL ROBOTICS · 6220</text>`
    + `<text x="540" y="290" fill="#fff" font-size="96" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="4">${post.headline}</text>`
    + `<rect x="290" y="360" width="500" height="300" rx="24" fill="#fff"/><text x="540" y="535" fill="#1b1b22" font-size="72" font-family="Arial, sans-serif" font-weight="700" text-anchor="middle">${name.length > 14 ? name.slice(0, 13) + "…" : name}</text>`
    + `<text x="540" y="770" fill="#fff" font-size="64" font-family="Jura, Arial, sans-serif" font-weight="700" text-anchor="middle">${plain}</text>`
    + `<rect x="330" y="820" width="420" height="84" rx="42" fill="#ffa300"/><text x="540" y="876" fill="#000" font-size="40" font-family="Orbitron, Arial, sans-serif" font-weight="800" text-anchor="middle" letter-spacing="3">${post.tierLabel}</text>`
    + `<text x="540" y="990" fill="#c5c6cd" font-size="30" font-family="Jura, Arial, sans-serif" text-anchor="middle">team6220.org</text></svg>`;
}

function downloadPng(sponsor: Sponsor) {
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement("canvas");
    canvas.width = 1080; canvas.height = 1080;
    canvas.getContext("2d")?.drawImage(image, 0, 0);
    canvas.toBlob((blob) => {
      if (!blob) return;
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = `${sponsor.company.replace(/[^\w]+/g, "-")}-thank-you.png`;
      link.click();
    }, "image/png");
  };
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(postSvg(sponsor))}`;
}

function PostCard({ sponsor, onMark }: { sponsor: Sponsor; onMark: (status: "posted" | "skipped") => void }) {
  const post = business.postFor(sponsor);
  const [instagram, setInstagram] = useState(post.instagram);
  const [linkedin, setLinkedin] = useState(post.linkedin);
  return (
    <div className="k-box biz-box biz-post" id={`post-${sponsor._id}`}>
      <div className="biz-row"><strong>{sponsor.company}</strong><Pill tone="gold">{sponsor.tier}</Pill><Pill tone="ok">{sponsor.status.replace(/ (monetary|in-kind)$/i, "")}</Pill><Pill tone="blue">Ready to post</Pill></div>
      <div className="biz-post-body">
        <div className="biz-post-image">
          <div dangerouslySetInnerHTML={{ __html: postSvg(sponsor).replace('width="1080" height="1080"', 'width="260" height="260"') }} />
          <Btn icon="download" onClick={() => downloadPng(sponsor)}>Download image</Btn>
        </div>
        <div className="biz-post-captions">
          {([["Instagram caption", instagram, setInstagram], ["LinkedIn caption", linkedin, setLinkedin]] as const).map(([label, value, set]) => (
            <div key={label}>
              <div className="biz-row"><strong>{label}</strong><Btn small onClick={() => copy(value)}>Copy caption</Btn></div>
              <textarea className="k-input" rows={4} aria-label={label} value={value} onChange={(e) => set(e.target.value)} />
            </div>
          ))}
          <div className="biz-row"><Btn kind="primary" onClick={() => onMark("posted")}>Mark posted</Btn><Btn onClick={() => onMark("skipped")}>Skip</Btn></div>
        </div>
      </div>
    </div>
  );
}

export function Benefits({ me }: { me: Me }) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [by, setBy] = useState<"sponsor" | "benefit">("sponsor");
  useEffect(() => void business.benefits().then(setView, (e) => setError(e instanceof Error ? e.message : "We couldn't load the benefits.")), []);
  const act = async (what: () => Promise<View>) => {
    setError("");
    try { setView(await what()); } catch (e) { setError(e instanceof Error ? e.message : "That didn't save."); }
  };

  if (!view) return <Screen><PageHeader title="Sponsor benefits" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;
  void me;
  const { stats, sponsors } = view;
  const posts = sponsors.filter((s) => s.post === "ready");
  const benefitNames = [...new Map(sponsors.flatMap((s) => s.lines).map((l) => [l.id, l.name])).entries()];
  const setStatus = (s: Sponsor, id: string, status: string) => void act(() => business.setBenefit(s._id, id, status));
  const hint = (note: string, due: string) => (due ? `${note} (due ${shortDate(`${new Date().getFullYear()}-${due}`)})` : note);

  return (
    <Screen>
      <PageHeader title="Sponsor benefits" sub="What each sponsor has received this season. Sponsors show here once they reach 4. Accepted. Operations, leads, boosters, and mentors can change anything." />
      <ErrorNote message={error} />
      <Stats items={[
        { label: "Benefits given", value: `${stats.given} of ${stats.total}`, note: "this season" },
        { label: "Due soon", value: stats.dueSoon, note: "in the next 30 days" },
        { label: "Requested", value: stats.requested, note: "waiting to be scheduled" },
        { label: "Logos missing", value: stats.logosMissing, note: stats.logosPng ? `plus ${stats.logosPng} PNG to replace` : "every other logo is in" },
      ]} />

      <Section title="To do next">
        <div className="k-box biz-ready">
          {view.todo.length === 0 && <p className="k-hint biz-pad">Nothing to do right now.</p>}
          {view.todo.map((t) => (
            <div key={t.id} className="biz-ready-row">
              <span className="biz-ready-text"><strong>{t.title}</strong><br /><span className="k-hint">{t.detail}</span></span>
              {t.go === "emails" && <Btn small href={businessHref("emails")}>{t.button}</Btn>}
              {t.go === "schedule" && <Btn small onClick={() => t.sponsorId && t.benefitId && setStatus(sponsors.find((s) => s._id === t.sponsorId)!, t.benefitId, "Scheduled")}>{t.button}</Btn>}
              {t.go === "posts" && <Btn small href={`#post-${t.sponsorId}`}>{t.button}</Btn>}
              {t.go === "logos" && <Btn small onClick={() => setBy("sponsor")}>{t.button}</Btn>}
            </div>
          ))}
        </div>
      </Section>

      <Section title={`Sponsor posts to make · ${posts.length}`}>
        <p className="k-hint">Only Eagle and Griffin tier sponsors get a post. Nothing is posted automatically: download the image, copy a caption, post it on Instagram and LinkedIn, then mark it posted.</p>
        {posts.length === 0 && <div className="k-box biz-box"><span className="k-hint">No posts to make right now. One appears when an Eagle or Griffin sponsor reaches Received.</span></div>}
        {posts.map((s) => <PostCard key={s._id} sponsor={s} onMark={(status) => void act(() => business.markPost(s._id, status))} />)}
      </Section>

      <Section title="Benefits">
        <Tabs items={[{ id: "sponsor", label: "By sponsor" }, { id: "benefit", label: "By benefit" }]} value={by} onChange={setBy} />
        {sponsors.length === 0 && <Note>No sponsors yet. They appear here once they reach 4. Accepted and have a tier.</Note>}
        {by === "sponsor" && sponsors.map((s) => {
          const wanted = s.lines.filter((l) => l.status !== "Not wanted");
          const given = wanted.filter((l) => l.status === "Done").length;
          return (
            <div key={s._id} className="k-box biz-box biz-sponsor">
              <div className="biz-row">
                <strong>{s.company}</strong><Pill tone="gold">{s.tier}</Pill><span className="k-hint">{s.status}</span>{s.amount && <span className="k-hint">{/^\d/.test(s.amount) ? `$${s.amount}` : s.amount}</span>}
                <span className="biz-grow" /><span className="k-hint">Logo</span>
                <StatusChip label={`${s.company} logo`} value={s.logo} options={LOGO} onChange={(v) => void act(() => business.setLogo(s._id, v))} />
              </div>
              <div className="biz-meter" role="img" aria-label={`${given} of ${wanted.length} given`}><span style={{ width: `${wanted.length ? (100 * given) / wanted.length : 0}%` }} /></div>
              <span className="k-hint">{given} of {wanted.length} given</span>
              {s.lines.map((l) => (
                <div key={l.id} className="biz-benefit">
                  <span className="biz-benefit-name" title={hint(l.note, l.due)}>{l.name}{l.auto && <span className="k-hint"> · Auto</span>}</span>
                  <span className="k-hint">{l.doneAt ? shortDate(l.doneAt) : ""}</span>
                  <StatusChip label={`${s.company}: ${l.name}`} value={l.status} options={STATUS} disabled={l.auto} onChange={(v) => setStatus(s, l.id, v)} />
                </div>
              ))}
            </div>
          );
        })}
        {by === "benefit" && benefitNames.map(([id, name]) => (
          <div key={id} className="k-box biz-box biz-sponsor">
            <strong>{name}</strong>
            {sponsors.flatMap((s) => s.lines.filter((l) => l.id === id).map((l) => (
              <div key={s._id} className="biz-benefit">
                <span className="biz-benefit-name">{s.company} <span className="k-hint">{s.tier}</span></span>
                <span className="k-hint">{l.doneAt ? shortDate(l.doneAt) : ""}</span>
                <StatusChip label={`${s.company}: ${name}`} value={l.status} options={STATUS} disabled={l.auto} onChange={(v) => setStatus(s, id, v)} />
              </div>
            )))}
          </div>
        ))}
      </Section>
    </Screen>
  );
}
