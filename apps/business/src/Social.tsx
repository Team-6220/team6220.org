// /apps/business/social: the thank-you post made for each new Eagle or Griffin sponsor: the background picture and the captions.
import { useEffect, useState } from "react";
import { business, type Me } from "@team6220/data";
import { Btn, Note, PageHeader, Screen } from "@team6220/ui";
import { FileDrop, ErrorNote } from "./student";
import { postSvg } from "./postImage";

export function Social({ me }: { me: Me }) {
  const [template, setTemplate] = useState<business.SocialTemplate | null>(null);
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [instagram, setInstagram] = useState("");
  const [linkedin, setLinkedin] = useState("");
  const [background, setBackground] = useState("");
  const take = (t: business.SocialTemplate) => { setTemplate(t); setInstagram(t.instagram); setLinkedin(t.linkedin); if (t.background) void business.backgroundUrl().then(setBackground); };
  useEffect(() => void business.social().then(take, (e) => setError(e instanceof Error ? e.message : "We couldn't load the template.")), []);
  if (!template) return <Screen><PageHeader title="Social post template" />{error ? <ErrorNote message={error} /> : <p className="k-hint" role="status">Loading…</p>}</Screen>;

  const canEdit = me.roles.bizApprover;
  const act = async (what: () => Promise<business.SocialTemplate>, done: string) => {
    setError(""); setNote("");
    try { take(await what()); setNote(done); } catch (e) { setError(e instanceof Error ? e.message : "That didn't save."); }
  };
  const bg = template.background;
  const add = (field: string, set: (v: string) => void, value: string) => set(`${value}${value && !value.endsWith(" ") ? " " : ""}${field}`);
  const preview = postSvg({ company: "Example Company", tier: "Eagle" }, background, 360);

  return (
    <Screen>
      <PageHeader title="Social post template" sub="The thank-you post made for each new Eagle or Griffin tier sponsor. Operations keeps it up to date." />
      <ErrorNote message={error} />
      {note && <Note tone="ok">{note}</Note>}
      <div className="biz-send">
        <div className="k-box biz-box biz-send-form biz-social-form">
          <FileDrop label="Background image" hint="Drop a new background (PNG, 1080 × 1080) or click to choose" file={bg} disabled={!canEdit} onFile={(f) => void act(() => business.uploadBackground(f), "Background saved.")} />
          {bg && <span className="k-hint">{bg.name} · uploaded {template.backgroundAt.slice(0, 10)} by {template.backgroundBy}</span>}
          <span className="k-hint">Design it in Canva on the free account (operations@team6220.org), export it as a PNG, and upload it here. Leave the middle empty: the app puts the sponsor's logo box, name, and tier there. Until one is uploaded, a plain black design is used.</span>
          <div className="biz-row"><span className="k-hint">Fields:</span>{business.SOCIAL_FIELDS.map((f) => <Btn key={f} small disabled={!canEdit} onClick={() => add(f, setInstagram, instagram)}>{f}</Btn>)}<span className="k-hint">click to add one to the Instagram caption</span></div>
          <label className="biz-drop-label">Instagram caption<textarea className="k-input" rows={5} value={instagram} disabled={!canEdit} onChange={(e) => setInstagram(e.target.value)} /></label>
          <label className="biz-drop-label">LinkedIn caption<textarea className="k-input" rows={6} value={linkedin} disabled={!canEdit} onChange={(e) => setLinkedin(e.target.value)} /></label>
          <div><strong>Which sponsors get a post</strong><br /><span className="k-hint">Eagle and Griffin tier, when they reach 5. Received. Lion tier sponsors do not get a post.</span></div>
          {canEdit && <div><Btn kind="primary" onClick={() => void act(() => business.saveSocial({ instagram, linkedin }), "Template saved.")}>Save template</Btn></div>}
        </div>
        <div className="biz-send-preview">
          <strong>Preview</strong>
          <div dangerouslySetInnerHTML={{ __html: preview }} />
          <span className="k-hint">Made-up sponsor. The real ones use each sponsor's own name and tier.</span>
        </div>
      </div>
    </Screen>
  );
}
