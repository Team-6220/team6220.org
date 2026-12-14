import type { Item } from "../ops/types";

// What the Business app keeps. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Business
// Every collection is Admin-only in Wix and is reached through /api/ops, which decides who sees which fields.

/** A sponsor's stage on the Sponsor tracker. The number is the stage; two statuses share stage 4 and 5. */
export const SPONSOR_STATUSES = ["0. Needs research", "1. Request in progress", "2. Pending", "3. Discussing", "4. Accepted", "4. Declined", "5. Received monetary", "5. Received in-kind"] as const;
export type SponsorStatus = (typeof SPONSOR_STATUSES)[number];

/** A grant's stage on the Grant tracker. */
export const GRANT_STATUSES = ["0. Needs research", "1. Applying", "2. Submitted", "3. Follow-up", "4. Accepted", "4. Declined", "5. Received"] as const;
export type GrantStatus = (typeof GRANT_STATUSES)[number];

export const TIERS = ["Lion", "Eagle", "Griffin"] as const;
export type Tier = (typeof TIERS)[number];

export const SUPPORT_TYPES = ["Sponsorship (money)", "In-kind", "Both"] as const;
export type SupportType = (typeof SUPPORT_TYPES)[number];

/** The stage's name, shown in the "How it works" key and the tab counts. */
export const SPONSOR_STAGES = ["Needs research", "Request in progress", "Pending", "Discussing", "Decided", "Received"] as const;
export const GRANT_STAGES = ["Needs research", "Applying", "Submitted", "Follow-up", "Decided", "Received"] as const;

/** A question from a grant application and the answer we gave. */
export interface QA {
  question: string;
  answer: string;
}

/** One company on the Sponsor tracker (`biz_sponsors`). */
export interface Sponsor extends Item {
  /** The school year it was added in: "2026–27". */
  season: string;
  company: string;
  /** The student to ask: free text, or a person from the roster. */
  studentContact: string;
  /** Who to write to, as one line: "Bruce · bruce@example.com · (555) 010-0102". */
  contact: string;
  status: SponsorStatus;
  support: SupportType | "";
  /** The amount or what they are giving: "$1,000" or "Laser cut parts". */
  amount: string;
  notes: string;
  tier: Tier | "";
  /** The type of funder: local, corporate, a foundation... (the same list as grants). */
  kind: GrantKind | "";
  /** Accepted in any earlier season: shown as small grey text under the name. */
  prior: boolean;
  createdAt: string;
}

/** What everyone on the team sees of a sponsor: enough that two people never pitch the same company. */
export type SponsorPublic = Pick<Sponsor, "_id" | "season" | "company" | "studentContact" | "status" | "prior">;

/** One grant on the Grant tracker (`biz_grants`). */
export interface Grant extends Item {
  season: string;
  title: string;
  organization: string;
  link: string;
  /** Who is writing it. */
  writer: string;
  status: GrantStatus;
  /** As typed: "Jan 17, 2026", "Rolling". */
  deadline: string;
  /** What was received (or asked for): "$2,000". */
  amount: string;
  notes: string;
  /** The application's questions, which also load into the Answer bank. */
  questions: string;
  /** The application's questions and our answers, one pair each. */
  qa: QA[];
  /** Received in an earlier season. */
  prior: boolean;
  /** A received grant's giver was added to the Sponsor tracker. */
  sponsored: boolean;
  /** What kind of funder it is (Stats counts grants by kind). Empty until someone picks one. */
  kind: GrantKind | "";
  createdAt: string;
}

/** What kind of funder a grant is, for the Stats screen. */
export const GRANT_KINDS = ["FIRST / FRC-specific", "Local (school, city)", "Corporate", "Foundation", "Government"] as const;
export type GrantKind = (typeof GRANT_KINDS)[number];

export type GrantPublic = Pick<Grant, "_id" | "season" | "title" | "link" | "status" | "deadline" | "prior">;

/** The numbers on the Stats screen. */
export interface BizStats {
  season: string;
  /** Money raised this season, from received sponsors' and grants' amounts. */
  raised: { sponsors: number; grants: number };
  /** Sponsors at each stage 0 to 5, and how the decided ones ended. */
  sponsorStages: number[];
  pitches: { accepted: number; declined: number; deciding: number };
  grantStages: number[];
  grants: { applied: number; accepted: number };
  /** Grants filled out (stage 2 and on) and accepted, for each kind. */
  kinds: { kind: GrantKind; filled: number; accepted: number }[];
  /** Money raised in each season that has anything, oldest first. */
  seasonsRaised: { season: string; raised: number }[];
  /** Sponsor pitches sent by the end of each month, August to January (a running total). */
  pitchesByMonth: number[];
  /** Restaurant fundraiser days taken this season, and the limit. */
  restaurant: { used: number; limit: number };
  /** Students by 1-2-3-100 status. */
  progress: { done: number; waiting: number; inProgress: number; notStarted: number };
}

/** The first number of a status: its stage. */
export const stageOf = (status: string): number => Number(status.slice(0, 1)) || 0;

/** A row's own fields, before it is saved: no _id or createdAt (and none of Item's catch-all index signature). */
export type NewRow<T> = { [K in keyof T as string extends K ? never : K extends "_id" | "createdAt" ? never : K]: T[K] };

// ---------------------------------------------------------------------------------------------------------------------
// 1-2-3-100: each student does one of four things, and Operations approves the plan before they start and the result after.
// ---------------------------------------------------------------------------------------------------------------------

export const OPTIONS = ["restaurant", "grant", "sponsor", "merch"] as const;
export type Option = (typeof OPTIONS)[number];

/** A file kept in the team's Google Drive folder. Only Operations and the student who sent it can open it. */
export interface FileRef {
  id: string;
  name: string;
  size: number;
}

/** Operations' answer to something a student sent. A student can change it until it is approved. */
export interface Approval {
  status: "draft" | "waiting" | "approved" | "sent-back";
  sentAt: string;
  decidedAt: string;
  /** Who decided. */
  by: string;
  /** What Operations said when sending it back. */
  note: string;
}
export const NO_APPROVAL: Approval = { status: "draft", sentAt: "", decidedAt: "", by: "", note: "" };

/** One student's pick for a season (collection biz_choices). */
export interface Choice extends Item {
  season: string;
  memberId: string;
  option: Option | "";
  /** Merch only: "I'm done", confirmed by Operations. */
  merchDone: Approval;
}

export interface RestaurantDay extends Item {
  season: string;
  memberId: string;
  /** 1 for a student; Operations can have more than one day. */
  slot: number;
  restaurant: string;
  /** The other student doing it with them (required). */
  partner: string;
  date: string;
  allDay: boolean;
  startTime: string;
  endTime: string;
  address: string;
  /** Miles from Los Alamitos High School, worked out from the address (0 until it is). */
  miles: number;
  link: string;
  notes: string;
  /** Step 1: approval to do it. */
  plan: Approval;
  /** Step 2. */
  flyer: FileRef | null;
  proof: FileRef | null;
  setupNotes: string;
  /** "Tell Operations it's all set up": there is no result to approve. */
  setUp: boolean;
}

/** One of a student's two grants (collection biz_student_grants). Its result becomes a row on the Grant tracker. */
export interface StudentGrant extends Item {
  season: string;
  memberId: string;
  slot: number;
  title: string;
  organization: string;
  /** What kind of grant it is (feeds the Stats). */
  kind: GrantKind | "";
  link: string;
  deadline: string;
  asking: string;
  amount: string;
  notes: string;
  application: FileRef | null;
  plan: Approval;
  submittedOn: string;
  finalFile: FileRef | null;
  resultNotes: string;
  result: Approval;
  /** The Grant tracker row the approved result wrote. */
  trackerId: string;
}

export const PITCH_METHODS = ["email", "person", "phone"] as const;
export type PitchMethod = (typeof PITCH_METHODS)[number];
export const REPLIES = ["none", "replied", "yes", "no", "money", "inkind"] as const;
export type Reply = (typeof REPLIES)[number];

/** One of a student's three sponsor pitches (collection biz_pitches). Its result becomes a row on the Sponsor tracker. */
export interface Pitch extends Item {
  season: string;
  memberId: string;
  slot: number;
  company: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  /** The type of funder (required for a pitch). */
  kind: GrantKind | "";
  method: PitchMethod;
  /** "Why this company fits us": at least the minimum number of words (a setting). */
  why: string;
  plan: Approval;
  /** The packet that went out with the first email, by file name. Empty when it was sent from the app without one, or by the student. */
  sentPacket?: string;
  /** In person or by phone: what happened. */
  visit: { date: string; who: string; what: string };
  template: string;
  /** When it was sent, and how. */
  sentOn: string;
  sentBy: string;
  /** Follow-ups, each due a week after the one before. */
  followUps: { n: number; dueOn: string; sentOn: string }[];
  reply: Reply;
  result: { status: string; support: string; amount: string; tier: string; expires: boolean; endDate: string; followUpsDone: boolean; notes: string };
  resultApproval: Approval;
  trackerId: string;
}

export interface MerchSale extends Item {
  season: string;
  memberId: string;
  item: string;
  quantity: number;
  /** Price of one, in dollars. */
  price: number;
  /** Who bought it: a description is fine ("friend", "Mr. Jones"). */
  boughtBy: string;
  date: string;
  /** How the money got to a booster. */
  payment: string;
}

export interface ExemptStudent {
  memberId: string;
  reason: string;
}
export interface ReminderStep {
  /** From this many weeks before the deadline, down to the next step. */
  weeks: number;
  everyDays: number;
}
/** The 1-2-3-100 settings for one season (collection biz_settings). Leads change them. */
export interface BizSettings extends Item {
  season: string;
  /** The due date for everyone, yyyy-mm-dd. */
  deadline: string;
  reminders: ReminderStep[];
  /** How reminders arrive. */
  ways: { discord: boolean; badge: boolean; push: boolean };
  followUps: number;
  minWords: number;
  restaurantLimit: number;
  exempt: ExemptStudent[];
  /** Who is copied on every pitch email, as typed: "a@x.org, b@y.org". Kept in Wix, never in the code. */
  pitchCc: string;
  /** The live restaurant fundraiser list and the live grant list (Google Sheets). Kept in Wix, never in the code. */
  restaurantListUrl: string;
  grantListUrl: string;
}

/** A student's overall standing, for Everyone's status and Stats. */
export type Standing = "done" | "waiting" | "inProgress" | "notStarted" | "exempt";

/** An email template (collection biz_templates): the master copy of an email to sponsors. */
export interface EmailTemplate extends Item {
  /** "pitch" (first email, follow-ups), "invitation", "thanks" or "update". */
  kind: "pitch" | "invitation" | "thanks" | "update";
  name: string;
  subject: string;
  /** Paragraphs separated by a blank line. [Company], [Contact], [Your name] and the like are filled in. */
  body: string;
  order: number;
}

/** A line in the Answer bank (collection biz_answers): the note at the top, a fact grant forms ask for, or a longer answer. */
export interface AnswerRow extends Item {
  kind: "note" | "fact" | "long";
  /** The fact's name or the long answer's question. */
  label: string;
  value: string;
  /** Where a long answer was used ("Website", "PTSA Innovation Grant"). */
  usedIn: string;
  order: number;
}

/** The email templates there are. Each is one row in biz_templates, found by its kind and name. */
export const TEMPLATE_SLOTS = [
  { kind: "pitch", name: "Main", title: "First email" },
  { kind: "pitch", name: "Follow-up 1", title: "Follow-up 1" },
  { kind: "pitch", name: "Follow-up 2", title: "Follow-up 2" },
  { kind: "invitation", name: "Invitation", title: "Invitation to an event" },
  { kind: "thanks", name: "Thank you", title: "Thank-you letter" },
  { kind: "update", name: "Team update", title: "Team update" },
] as const;

// ----- sponsor benefits and emails -----

/** How a benefit gets done: it ticks by itself, is done in a batch, on request, by email, or in person. */
export type BenefitHow = "auto" | "batch" | "request" | "email" | "person";
export interface BenefitDef {
  id: string;
  /** The lowest tier that gets it: Lion, Eagle or Griffin (each tier also gets the ones below). */
  tier: Tier;
  name: string;
  how: BenefitHow;
  note: string;
  /** When a batch is due, as "MM-DD" each season. */
  due: string;
}

/** The benefits in the sponsorship packet, until the team changes them. */
export const DEFAULT_BENEFITS: BenefitDef[] = [
  { id: "web", tier: "Lion", name: "Logo on our website", how: "auto", note: "Auto: ticks when the logo is on the Sponsors page in Site Management", due: "" },
  { id: "robot", tier: "Lion", name: "Logo on the robot", how: "batch", note: "Batch: robot logo panel, due for the first competition", due: "" },
  { id: "uniform", tier: "Lion", name: "Logo on team uniforms", how: "batch", note: "Batch: uniform order", due: "" },
  { id: "tour", tier: "Lion", name: "Workshop and testing-field tour", how: "request", note: "On request: offered in the thank-you letter", due: "" },
  { id: "thanks", tier: "Lion", name: "Thank-you letter", how: "email", note: "Sent from Sponsor emails when Operations clicks Send", due: "" },
  { id: "updates", tier: "Lion", name: "Regular team updates", how: "email", note: "Monthly: Operations sends one update to every sponsor from Sponsor emails", due: "" },
  { id: "invites", tier: "Lion", name: "Invitations to tournaments and team events", how: "email", note: "Operations picks an event on Sponsor emails and clicks Send", due: "" },
  { id: "materials", tier: "Eagle", name: "Logo on promotional and technical materials", how: "batch", note: "Batch: banner, pit display and technical binder", due: "" },
  { id: "post", tier: "Eagle", name: "A dedicated social media post", how: "auto", note: "Auto: ticks when Operations marks the post posted", due: "" },
  { id: "prominent", tier: "Griffin", name: "Most prominent logo spot on the robot and promo material", how: "batch", note: "Batch: with the robot logo panel", due: "" },
  { id: "demo", tier: "Griffin", name: "Robot demo and team appearance at their event", how: "request", note: "On request: adds an event to Calendar when scheduled", due: "" },
  { id: "shirt", tier: "Griffin", name: "A team uniform", how: "person", note: "Given in person; ordered with the team uniforms", due: "" },
];

/** What each tier gets: its own benefits and every tier below it. */
export function benefitsFor(tier: Tier | "", defs: BenefitDef[] = DEFAULT_BENEFITS): BenefitDef[] {
  const rank = { Lion: 1, Eagle: 2, Griffin: 3 } as const;
  return tier ? defs.filter((b) => rank[b.tier] <= rank[tier]) : [];
}

/** One email send to some sponsors (collection biz_emails). */
export interface SentEmail extends Item {
  kind: "invitation" | "thanks" | "update";
  subject: string;
  sentAt: string;
  sentBy: string;
  /** The sponsors it went to: their tracker row IDs and company names. */
  sponsorIds: string[];
  companies: string[];
  /** What it was about: the event, or the month. */
  about: string;
  season: string;
}
