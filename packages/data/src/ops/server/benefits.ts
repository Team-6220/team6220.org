// Sponsor benefits on the server: what each sponsor has been given, the logo files, and the social posts. The rules are in
// ../../business/benefits.ts (the demo backend uses them too). Everyone with the `business` role can change anything here.
//   bizBenefits      the whole screen: every sponsor's benefits, the numbers, and what to do next
//   bizBenefitSet    changes one benefit's status for one sponsor
//   bizLogoSet       says whether a sponsor's logo is missing, a PNG, or an SVG
//   bizPostMark      marks a sponsor's thank-you post as posted or skipped
import { BENEFIT_STATUSES, COLLECTION_BENEFITS, COLLECTION_POSTS, LOGO_STATES, benefitsView, withBenefits, type BenefitRow, type PostRow } from "../../business/benefits";
import { COLLECTION_EMAILS } from "../../business/fundraising";
import { COLLECTION_SPONSORS, seasonLabel } from "../../business/plan";
import { DEFAULT_BENEFITS, benefitsFor, type SentEmail, type Sponsor, type Tier } from "../../business/types";
import type { Ctx } from "./context";
import { apiError, type Doc } from "./env";

export const BENEFIT_COLLECTIONS = [COLLECTION_BENEFITS, COLLECTION_POSTS] as const;

async function load(ctx: Ctx) {
  const here = seasonLabel(ctx.today());
  const [sponsors, saved, sent, posts] = await Promise.all([
    ctx.data.query(COLLECTION_SPONSORS, { season: here }, 1000),
    ctx.data.query(COLLECTION_BENEFITS, { season: here }, 2000),
    ctx.data.query(COLLECTION_EMAILS, { season: here }, 500),
    ctx.data.query(COLLECTION_POSTS, { season: here }, 500),
  ]);
  return { here, sponsors: sponsors as unknown as Sponsor[], saved: saved as unknown as BenefitRow[], sent: sent as unknown as SentEmail[], posts: posts as unknown as PostRow[] };
}

export async function bizBenefits(ctx: Ctx) {
  const { sponsors, saved, sent, posts } = await load(ctx);
  return benefitsView({ today: ctx.today(), sponsors, saved, sent, posts });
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
