// Sponsor benefits: what each sponsor was promised for their tier, and whether it has been given. Pure rules shared by the
// server and the demo backend. Sponsors appear once they reach 4. Accepted. Benefits that come from an email Operations sent
// (thank-you, updates, invitations) and the social post tick by themselves; the rest are changed by hand.
import { daysBetween, monthName } from "./fundraising";
import { DEFAULT_BENEFITS, benefitsFor, type BenefitDef, type SentEmail, type Sponsor, type Tier } from "./types";

export const COLLECTION_BENEFITS = "biz_benefits";
export const COLLECTION_POSTS = "biz_posts";

export const BENEFIT_STATUSES = ["To do", "Requested", "Scheduled", "Done", "Not wanted"] as const;
export type BenefitStatus = (typeof BENEFIT_STATUSES)[number];
export const LOGO_STATES = ["Missing", "SVG", "PNG"] as const;
export type LogoState = (typeof LOGO_STATES)[number];

/** One saved answer: a benefit's status for one sponsor, or (benefitId "logo") the state of their logo file. */
export type BenefitRow = {
  _id: string;
  season: string;
  sponsorId: string;
  benefitId: string;
  value: string;
  doneAt: string;
};
/** A sponsor's social post: Eagle and Griffin tier sponsors get one. */
export type PostRow = {
  _id: string;
  season: string;
  sponsorId: string;
  status: "posted" | "skipped";
  at: string;
};

/** The sponsors that have benefits: accepted or received, with a tier. */
export const withBenefits = (sponsors: Sponsor[]) => sponsors.filter((s) => (s.status === "4. Accepted" || s.status.startsWith("5. Received")) && s.tier);
export const wantsPost = (s: Pick<Sponsor, "tier">) => s.tier === "Eagle" || s.tier === "Griffin";

const EMAIL_BENEFIT: Record<SentEmail["kind"], string> = { thanks: "thanks", update: "updates", invitation: "invites" };

export interface BenefitLine {
  id: string;
  name: string;
  how: BenefitDef["how"];
  note: string;
  due: string;
  status: BenefitStatus;
  /** The day it was given, when it was done by an email or a post (or someone ticked it). */
  doneAt: string;
  /** Ticked by itself, so it can't be changed by hand. */
  auto: boolean;
}

/** Each sponsor's benefits with where they stand. */
export function benefitLines(
  sponsor: Sponsor,
  saved: BenefitRow[],
  sent: SentEmail[],
  posts: PostRow[],
  defs: BenefitDef[] = DEFAULT_BENEFITS,
): BenefitLine[] {
  const mine = saved.filter((r) => r.sponsorId === sponsor._id);
  return benefitsFor(sponsor.tier as Tier, defs).map((def) => {
    const row = mine.find((r) => r.benefitId === def.id);
    const email = sent.filter((e) => e.sponsorIds.includes(sponsor._id) && EMAIL_BENEFIT[e.kind] === def.id).sort((a, b) => b.sentAt.localeCompare(a.sentAt))[0];
    const post = def.id === "post" ? posts.find((p) => p.sponsorId === sponsor._id && p.status === "posted") : undefined;
    const given = email ? email.sentAt.slice(0, 10) : post ? post.at.slice(0, 10) : "";
    if (given && row?.value !== "Not wanted") return { id: def.id, name: def.name, how: def.how, note: def.note, due: def.due, status: "Done", doneAt: given, auto: true };
    const status = (BENEFIT_STATUSES as readonly string[]).includes(row?.value ?? "") ? (row!.value as BenefitStatus) : "To do";
    return { id: def.id, name: def.name, how: def.how, note: def.note, due: def.due, status, doneAt: status === "Done" ? row?.doneAt ?? "" : "", auto: false };
  });
}

export const logoOf = (sponsor: Sponsor, saved: BenefitRow[]): LogoState => {
  const value = saved.find((r) => r.sponsorId === sponsor._id && r.benefitId === "logo")?.value;
  return (LOGO_STATES as readonly string[]).includes(value ?? "") ? (value as LogoState) : "Missing";
};

/** The next day a "MM-DD" due date falls on, from `today`. */
export function nextDue(due: string, today: string): string {
  if (!/^\d{2}-\d{2}$/.test(due)) return "";
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-${due}`;
  return thisYear >= today ? thisYear : `${year + 1}-${due}`;
}

export type BenefitsView = {
  sponsors: { _id: string; company: string; tier: Tier; status: string; amount: string; logo: LogoState; lines: BenefitLine[]; post: "none" | "ready" | "posted" | "skipped" }[];
  stats: { given: number; total: number; dueSoon: number; requested: number; logosMissing: number; logosPng: number };
  /** Things Operations should do next, most urgent first. `go` says where the button leads. */
  social: { instagram: string; linkedin: string; hasBackground: boolean };
  todo: { id: string; title: string; detail: string; button: string; go: "emails" | "schedule" | "logos" | "posts"; sponsorId?: string; benefitId?: string }[];
};

export function benefitsView(input: { social?: Partial<SocialTemplate>; today: string; sponsors: Sponsor[]; saved: BenefitRow[]; sent: SentEmail[]; posts: PostRow[]; defs?: BenefitDef[] }): BenefitsView {
  const people = withBenefits(input.sponsors).sort((a, b) => a.company.localeCompare(b.company));
  const rows = people.map((s) => {
    const lines = benefitLines(s, input.saved, input.sent, input.posts, input.defs);
    const post = input.posts.find((p) => p.sponsorId === s._id);
    const received = s.status.startsWith("5. Received");
    const postState: BenefitsView["sponsors"][number]["post"] = !wantsPost(s) ? "none" : post ? post.status : received ? "ready" : "none";
    return { _id: s._id, company: s.company, tier: s.tier as Tier, status: s.status, amount: s.amount, logo: logoOf(s, input.saved), lines, post: postState };
  });
  const all = rows.flatMap((r) => r.lines);
  const wanted = all.filter((l) => l.status !== "Not wanted");
  const batchSoon = (l: BenefitLine) => l.how === "batch" && l.status !== "Done" && l.status !== "Not wanted" && l.due && daysBetween(input.today, nextDue(l.due, input.today)) <= 30;
  const stats = {
    given: wanted.filter((l) => l.status === "Done").length,
    total: wanted.length,
    dueSoon: all.filter(batchSoon).length,
    requested: all.filter((l) => l.status === "Requested").length,
    logosMissing: rows.filter((r) => r.logo === "Missing").length,
    logosPng: rows.filter((r) => r.logo === "PNG").length,
  };

  const todo: BenefitsView["todo"] = [];
  const lastUpdate = input.sent.filter((e) => e.kind === "update").sort((x, y) => y.sentAt.localeCompare(x.sentAt))[0];
  if (people.length && !(lastUpdate && lastUpdate.sentAt.startsWith(input.today.slice(0, 7)))) {
    todo.push({ id: "update", title: `Send the ${monthName(input.today)} team update`, detail: `${people.map((s) => s.company).join(", ")}. ${lastUpdate ? `The last one went out ${lastUpdate.sentAt.slice(0, 10)}.` : "None sent yet."}`, button: "Open Sponsor emails", go: "emails" });
  }
  const asked = rows.flatMap((r) => r.lines.filter((l) => l.status === "Requested").map((l) => ({ r, l })));
  for (const { r, l } of asked) todo.push({ id: `${r._id}:${l.id}`, title: `${r.company} asked for: ${l.name.toLowerCase()}`, detail: `${r.tier} benefit. Schedule it, then mark it Scheduled here.`, button: "Mark scheduled", go: "schedule", sponsorId: r._id, benefitId: l.id });
  const batches = new Map<string, BenefitLine>();
  for (const l of all.filter(batchSoon)) if (!batches.has(l.id)) batches.set(l.id, l);
  for (const l of batches.values()) {
    const missing = rows.filter((r) => r.logo === "Missing" && r.lines.some((x) => x.id === l.id && x.status !== "Not wanted"));
    if (!missing.length) continue;
    const due = nextDue(l.due, input.today);
    todo.push({ id: `logos:${l.id}`, title: `${l.name} is due ${monthName(due)} ${Number(due.slice(8))}: ${missing.length} logo${missing.length === 1 ? "" : "s"} still missing`, detail: `${missing.map((m) => m.company).join(", ")} ${missing.length === 1 ? "has" : "have"} not sent a logo.`, button: "Ask for logos", go: "logos" });
  }
  const ready = rows.filter((r) => r.post === "ready");
  for (const r of ready) todo.push({ id: `post:${r._id}`, title: `${r.company}'s thank-you post is ready`, detail: "Download the image and copy a caption below, then mark it posted.", button: "Open the post", go: "posts", sponsorId: r._id });
  const social = socialWith(input.social);
  return { sponsors: rows, stats, todo, social: { instagram: social.instagram, linkedin: social.linkedin, hasBackground: !!social.background } };
}

// ----- the social post -----

export const COLLECTION_SOCIAL = "biz_social";
export const COLLECTION_PACKETS = "biz_packets";

/** The social post template (one row in biz_social): two captions with {company}, {tier} and {link}, and the background picture. */
export type SocialTemplate = {
  _id?: string;
  instagram: string;
  linkedin: string;
  background: { id: string; name: string; size: number } | null;
  backgroundAt: string;
  backgroundBy: string;
};
export const DEFAULT_SOCIAL: SocialTemplate = {
  instagram: "Thank you to {company} for becoming one of our {tier} Tier sponsors at Los Al Robotics, FRC Team 6220! Your support helps our students design, build, and compete this season. #FRC #FIRSTRobotics #Team6220 #LosAlRobotics",
  linkedin: "Los Al Robotics (FRC Team 6220) is proud to welcome {company} as one of our {tier} Tier sponsors. Support like this lets our students design, build, and compete in the FIRST Robotics Competition, and learn engineering, business, and leadership along the way. Thank you, {company}!",
  background: null,
  backgroundAt: "",
  backgroundBy: "",
};
export const socialWith = (row: Partial<SocialTemplate> | undefined): SocialTemplate => ({ ...DEFAULT_SOCIAL, ...(row ?? {}) });
/** The caption fields people can click to add. */
export const SOCIAL_FIELDS = ["{company}", "{tier}", "{link}"] as const;

/** One sponsor's post: the picture's words and the two captions, filled in from the template. Operations can still edit the captions. */
export function postFor(sponsor: Pick<Sponsor, "company" | "tier">, template: Pick<SocialTemplate, "instagram" | "linkedin"> = DEFAULT_SOCIAL) {
  const fill = (text: string) => text.replace(/\{company\}/g, sponsor.company).replace(/\{tier\}/g, sponsor.tier).replace(/\{link\}/g, "https://www.team6220.org/sponsors/");
  return { headline: "THANK YOU", company: sponsor.company, tierLabel: `${sponsor.tier} Tier`.toUpperCase(), instagram: fill(template.instagram), linkedin: fill(template.linkedin) };
}

/** The sponsorship packet's upload history (collection biz_packets), newest first. */
export type PacketRow = { _id: string; name: string; file: { id: string; name: string; size: number }; uploadedAt: string; uploadedBy: string; season: string };
