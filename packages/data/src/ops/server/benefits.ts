// Sponsor benefits on the server: what each sponsor has been given, the logo files, and the social posts. The rules are in
// ../../business/benefits.ts (the demo backend uses them too). Everyone with the `business` role can change anything here.
//   bizBenefits      the whole screen: every sponsor's benefits, the numbers, and what to do next
//   bizBenefitSet    changes one benefit's status for one sponsor
//   bizLogoSet       says whether a sponsor's logo is missing, a PNG, or an SVG
//   bizPostMark      marks a sponsor's thank-you post as posted or skipped
import { BENEFIT_STATUSES, COLLECTION_BENEFITS, COLLECTION_PACKETS, COLLECTION_POSTS, COLLECTION_SOCIAL, LOGO_STATES, benefitsView, socialWith, withBenefits, type BenefitRow, type PacketRow, type PostRow, type SocialTemplate } from "../../business/benefits";
import { COLLECTION_EMAILS } from "../../business/fundraising";
import { COLLECTION_SPONSORS, seasonLabel } from "../../business/plan";
import { DEFAULT_BENEFITS, benefitsFor, type SentEmail, type Sponsor, type Tier } from "../../business/types";
import type { Ctx } from "./context";
import { apiError, type Doc } from "./env";
import { drive } from "./fundraising";

export const BENEFIT_COLLECTIONS = [COLLECTION_BENEFITS, COLLECTION_POSTS, COLLECTION_SOCIAL, COLLECTION_PACKETS] as const;

async function load(ctx: Ctx) {
  const here = seasonLabel(ctx.today());
  const [sponsors, saved, sent, posts, social] = await Promise.all([
    ctx.data.query(COLLECTION_SPONSORS, { season: here }, 1000),
    ctx.data.query(COLLECTION_BENEFITS, { season: here }, 2000),
    ctx.data.query(COLLECTION_EMAILS, { season: here }, 500),
    ctx.data.query(COLLECTION_POSTS, { season: here }, 500),
    ctx.data.query(COLLECTION_SOCIAL, {}, 1),
  ]);
  return { here, sponsors: sponsors as unknown as Sponsor[], saved: saved as unknown as BenefitRow[], sent: sent as unknown as SentEmail[], posts: posts as unknown as PostRow[], social: (social as unknown as SocialTemplate[])[0] };
}

export async function bizBenefits(ctx: Ctx) {
  const { sponsors, saved, sent, posts, social } = await load(ctx);
  return benefitsView({ today: ctx.today(), sponsors, saved, sent, posts, social });
}

function sponsorFor(id: unknown, here: string, sponsors: Sponsor[]) {
  const sponsor = withBenefits(sponsors).find((s) => s._id === id && s.season === here);
  if (!sponsor) throw apiError("bad-request", "That sponsor isn't on the benefits list.");
  return sponsor;
}

async function saveValue(ctx: Ctx, here: string, sponsorId: string, benefitId: string, value: string) {
  const existing = ((await ctx.data.query(COLLECTION_BENEFITS, { season: here, sponsorId, benefitId }, 1)) as unknown as BenefitRow[])[0];
  await ctx.data.save(COLLECTION_BENEFITS, { ...(existing ?? {}), season: here, sponsorId, benefitId, value, doneAt: value === "Done" ? ctx.today() : "" } as unknown as Doc);
}

/** { sponsorId, benefitId, status } -> view. */
export async function bizBenefitSet(ctx: Ctx, body: Doc) {
  const { here, sponsors, saved, sent, posts } = await load(ctx);
  const sponsor = sponsorFor(body.sponsorId, here, sponsors);
  if (!benefitsFor(sponsor.tier as Tier, DEFAULT_BENEFITS).some((b) => b.id === body.benefitId)) throw apiError("bad-request", "That isn't one of this sponsor's benefits.");
  if (!(BENEFIT_STATUSES as readonly string[]).includes(String(body.status))) throw apiError("bad-request", "Pick a status from the list.");
  await saveValue(ctx, here, sponsor._id, String(body.benefitId), String(body.status));
  ctx.log({ kind: "biz", id: sponsor._id }, "benefit", `${sponsor.company}: ${body.benefitId} ${body.status}`);
  return bizBenefits(ctx);
}

/** { sponsorId, logo } -> view. */
export async function bizLogoSet(ctx: Ctx, body: Doc) {
  const { here, sponsors } = await load(ctx);
  const sponsor = sponsorFor(body.sponsorId, here, sponsors);
  if (!(LOGO_STATES as readonly string[]).includes(String(body.logo))) throw apiError("bad-request", "Pick Missing, SVG or PNG.");
  await saveValue(ctx, here, sponsor._id, "logo", String(body.logo));
  return bizBenefits(ctx);
}

/** { sponsorId, status: "posted" | "skipped" } -> view. Only Eagle and Griffin sponsors have a post. */
export async function bizPostMark(ctx: Ctx, body: Doc) {
  const { here, sponsors } = await load(ctx);
  const sponsor = sponsorFor(body.sponsorId, here, sponsors);
  if (sponsor.tier !== "Eagle" && sponsor.tier !== "Griffin") throw apiError("bad-request", "Only Eagle and Griffin sponsors get a post.");
  if (body.status !== "posted" && body.status !== "skipped") throw apiError("bad-request", "Mark it posted or skipped.");
  const existing = ((await ctx.data.query(COLLECTION_POSTS, { season: here, sponsorId: sponsor._id }, 1)) as unknown as PostRow[])[0];
  await ctx.data.save(COLLECTION_POSTS, { ...(existing ?? {}), season: here, sponsorId: sponsor._id, status: body.status, at: ctx.env.now().toISOString() } as unknown as Doc);
  ctx.log({ kind: "biz", id: sponsor._id }, "post", `${sponsor.company}: ${body.status}`);
  return bizBenefits(ctx);
}

// ----- the social post template -----

const MAX_PICTURE = 4 * 1024 * 1024;
const cleanName = (name: unknown) => String(name ?? "file").replace(/[^\w .()-]/g, "_").slice(0, 100);

async function socialRow(ctx: Ctx) {
  return ((await ctx.data.query(COLLECTION_SOCIAL, {}, 1)) as unknown as SocialTemplate[])[0];
}

/** -> { template }. Everyone with the Business role. */
export async function bizSocial(ctx: Ctx) {
  return { template: socialWith(await socialRow(ctx)) };
}

/** { instagram, linkedin } -> { template }. Operations and leads. */
export async function bizSocialSave(ctx: Ctx, body: Doc) {
  const text = (value: unknown, what: string) => {
    const t = String(value ?? "").trim();
    if (!t) throw apiError("bad-request", `Type the ${what}.`);
    return t.slice(0, 2500);
  };
  const row = await socialRow(ctx);
  const saved = await ctx.data.save(COLLECTION_SOCIAL, { ...socialWith(row), ...(row ? { _id: row._id } : {}), instagram: text(body.instagram, "Instagram caption"), linkedin: text(body.linkedin, "LinkedIn caption") } as unknown as Doc);
  ctx.log({ kind: "biz", id: "social" }, "updated", "caption template");
  return { template: socialWith(saved as unknown as SocialTemplate) };
}

/** { name, mime, data } -> { template }. A PNG, 1080 x 1080, from Canva. Operations and leads. */
export async function bizSocialBackground(ctx: Ctx, body: Doc) {
  const data = typeof body.data === "string" ? body.data : "";
  if (!data || (data.length * 3) / 4 > MAX_PICTURE) throw apiError("bad-request", "Pick a PNG up to 4 MB.");
  if (body.mime !== "image/png") throw apiError("bad-request", "The background has to be a PNG.");
  const name = cleanName(body.name);
  const stored = await drive(ctx, { action: "put", season: "social", student: ctx.actor.name, name, mime: "image/png", data });
  const row = await socialRow(ctx);
  const saved = await ctx.data.save(COLLECTION_SOCIAL, { ...socialWith(row), ...(row ? { _id: row._id } : {}), background: { id: String(stored.id), name, size: Math.floor((data.length * 3) / 4) }, backgroundAt: ctx.env.now().toISOString(), backgroundBy: ctx.actor.name } as unknown as Doc);
  return { template: socialWith(saved as unknown as SocialTemplate) };
}

/** -> { mime, data }. The background, for drawing the post. */
export async function bizSocialImage(ctx: Ctx) {
  const row = socialWith(await socialRow(ctx));
  if (!row.background) throw apiError("bad-request", "There is no background yet.");
  const got = await drive(ctx, { action: "get", id: row.background.id });
  return { mime: String(got.mime ?? "image/png"), data: String(got.data ?? "") };
}

// ----- the sponsorship packet -----

/** -> { current, history }. Everyone on the team can download it. */
export async function bizPacket(ctx: Ctx) {
  const rows = [...((await ctx.data.query(COLLECTION_PACKETS, {}, 100)) as unknown as PacketRow[])].reverse().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt));
  return { current: rows[0] ?? null, history: rows };
}

/** { name, data } -> same as bizPacket. A PDF up to 25 MB. Operations and leads. */
export async function bizPacketUpload(ctx: Ctx, body: Doc) {
  const data = typeof body.data === "string" ? body.data : "";
  const size = Math.floor((data.length * 3) / 4);
  if (!data || size > 25 * 1024 * 1024) throw apiError("bad-request", "Pick a PDF up to 25 MB.");
  if (body.mime !== "application/pdf") throw apiError("bad-request", "The packet has to be a PDF.");
  const name = cleanName(body.name);
  const stored = await drive(ctx, { action: "put", season: "packet", student: ctx.actor.name, name, mime: "application/pdf", data });
  await ctx.data.save(COLLECTION_PACKETS, { season: seasonLabel(ctx.today()), name: name.replace(/\.pdf$/i, ""), file: { id: String(stored.id), name, size }, uploadedAt: ctx.env.now().toISOString(), uploadedBy: ctx.actor.name } as unknown as Doc);
  ctx.log({ kind: "biz", id: "packet" }, "uploaded", name);
  return bizPacket(ctx);
}

/** { id } -> { name, mime, data }. */
export async function bizPacketFile(ctx: Ctx, body: Doc) {
  const rows = (await ctx.data.query(COLLECTION_PACKETS, {}, 100)) as unknown as PacketRow[];
  const row = rows.find((r) => r._id === body.id);
  if (!row) throw apiError("bad-request", "That packet isn't in the history.");
  const got = await drive(ctx, { action: "get", id: row.file.id });
  return { name: row.file.name, mime: "application/pdf", data: String(got.data ?? "") };
}
