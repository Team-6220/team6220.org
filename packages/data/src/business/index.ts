// business: the functions /apps/business uses. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Business.
//
//   import { business } from "@team6220/data";
//   const { rows, full } = await business.sponsors("2026–27");   // everyone sees company, stage, student contact; `full` adds the rest
//   await business.saveSponsor({ _id, status: "2. Pending" });  // Operations, leads, mentors and boosters
//
// Every call goes to the team server (/api/ops), which checks who is asking. Demo mode (?demo=lead|member) uses made-up
// data (./mock.ts).
import "./mock"; // the demo data (only used in demo mode)
import "./mock-fundraising";
import { callOps } from "../ops";
import type { BizStats, Grant, GrantPublic, Sponsor, SponsorPublic } from "./types";

export * from "./types";
export { dollars, seasonLabel } from "./plan";

export type SponsorList = { season: string; seasons: string[]; full: boolean; rows: (Sponsor | SponsorPublic)[] };
export type GrantList = { season: string; seasons: string[]; full: boolean; rows: (Grant | GrantPublic)[] };

/** The Sponsor tracker for a season (this one by default). */
export const sponsors = (season?: string): Promise<SponsorList> => callOps("bizSponsors", { season });
/** Anyone on the team adds a company; the rest is filled in as it moves along. */
export const addSponsor = async (sponsor: Partial<Sponsor>) => (await callOps<{ sponsor: Sponsor | SponsorPublic }>("bizAddSponsor", { sponsor })).sponsor;
/** Changes the fields sent. Operations, leads, mentors and boosters. */
export const saveSponsor = async (sponsor: Partial<Sponsor> & { _id: string }) => (await callOps<{ sponsor: Sponsor }>("bizSaveSponsor", { sponsor })).sponsor;
/** Brings last seasons' companies, contacts and notes into this season (not statuses). */
export const importSponsors = async (from: string) => (await callOps<{ added: number }>("bizImportSponsors", { from })).added;

export const grants = (season?: string): Promise<GrantList> => callOps("bizGrants", { season });
export const addGrant = async (grant: Partial<Grant>) => (await callOps<{ grant: Grant | GrantPublic }>("bizAddGrant", { grant })).grant;
export const saveGrant = async (grant: Partial<Grant> & { _id: string }) => (await callOps<{ grant: Grant }>("bizSaveGrant", { grant })).grant;
/** Companies and grants from a CSV file the browser read. */
export { rowsFromCsv } from "./csv";
export { qaOf } from "./plan";
export type { QA } from "./types";
/** The team members who are asked to do 1-2-3-100 (shown in the roster). */
export const roster = async () => (await callOps<{ people: { memberId: string; name: string }[] }>("bizRoster")).people;
export const importSponsorsCsv = (rows: Record<string, string>[]) => callOps<{ added: number; skipped: string[] }>("bizImportSponsorsCsv", { rows });
export const importGrantsCsv = (rows: Record<string, string>[]) => callOps<{ added: number; skipped: string[] }>("bizImportGrantsCsv", { rows });
export const deleteSponsor = (id: string) => callOps("bizDeleteSponsor", { id });
export const deleteGrant = (id: string) => callOps("bizDeleteGrant", { id });
export const importGrants = async (from: string) => (await callOps<{ added: number }>("bizImportGrants", { from })).added;
/** A received grant's giver becomes a row on the Sponsor tracker, with the note "Received through <grant>". */
export const grantToSponsor = async (grantId: string) => (await callOps<{ sponsor: Sponsor }>("bizGrantToSponsor", { grantId })).sponsor;

export const stats = (season?: string): Promise<{ stats: BizStats; seasons: string[] }> => callOps("bizStats", { season });

// ----- 1-2-3-100 -----
export { FAR_MILES, MERCH_GOAL, MERCH_ITEMS, REPLY_STATUS, followUpsFor, isApproved, isOpen, merchTotal, wordCount } from "./fundraising";
import type { ProgressRow, StudentRecords } from "./fundraising";
import type { Approval, BizSettings, Choice, MerchSale, Option, Pitch, RestaurantDay, StudentGrant, Standing } from "./types";
export type { ProgressRow, StudentRecords };

export type My = { settings: BizSettings; records: StudentRecords; rows: ProgressRow[]; restaurantUsed: number };
export type ItemKind = "restaurant" | "grant" | "pitch";
export type ItemOf<K extends ItemKind> = K extends "restaurant" ? RestaurantDay : K extends "grant" ? StudentGrant : Pitch;
export type ApprovalRow = { kind: ItemKind | "merch"; id: string; step: "plan" | "result" | "done"; memberId: string; student: string; option: string; what: string; sentAt: string; status: Approval["status"] };
export type StatusRow = { memberId: string; name: string; subteams: string[]; option: Option | ""; standing: Standing; detail: string; lastActivity: string };
export type Review = { item: Record<string, unknown> & { _id: string }; student: string; records: StudentRecords; rows: ProgressRow[]; settings: BizSettings };

/** Your pick, your things, and what is left to do. */
export const my = (): Promise<My> => callOps("bizMy");
export const pick = async (option: Option): Promise<Choice> => (await callOps<{ choice: Choice }>("bizPick", { option })).choice;
/** Starts (slot) or changes (id) a restaurant day, grant or pitch. Only the fields still open change. */
export const itemSave = async <K extends ItemKind>(kind: K, fields: Record<string, unknown>, where: { id?: string; slot?: number } = {}): Promise<ItemOf<K>> => (await callOps<{ item: ItemOf<K> }>("bizItemSave", { kind, fields, ...where })).item;
/** Sends a step to Operations: "plan", "result", or (restaurant) "setup". */
export const itemSend = async <K extends ItemKind>(kind: K, id: string, step: "plan" | "result" | "setup"): Promise<ItemOf<K>> => (await callOps<{ item: ItemOf<K> }>("bizItemSend", { kind, id, step })).item;
export const pitchSent = async (id: string, sentOn: string, sentBy: string) => (await callOps<{ item: Pitch }>("bizPitchSent", { id, sentOn, sentBy })).item;
export const pitchReply = async (id: string, reply: string) => (await callOps<{ item: Pitch }>("bizPitchReply", { id, reply })).item;
/** Sends the pitch email (or a follow-up) from business@ with the sponsorship packet attached. */
export const pitchSend = async (id: string, followUp = 0) => (await callOps<{ item: Pitch }>("bizPitchSend", { id, followUp })).item;
export const followUpSent = async (id: string, n: number) => (await callOps<{ item: Pitch }>("bizFollowUpSent", { id, n })).item;
export const merchAdd = async (sale: { item: string; quantity: number; price: number; boughtBy: string; payment?: string }) => (await callOps<{ sale: MerchSale }>("bizMerchAdd", { sale })).sale;
export const merchRemove = (id: string) => callOps("bizMerchRemove", { id });
export const merchDone = async () => (await callOps<{ choice: Choice }>("bizMerchDone")).choice;
/** Miles from the school, from the address (null when it isn't found). */
export const distance = (address: string): Promise<{ miles: number | null; far: boolean }> => callOps("bizDistance", { address });

export const approvals = (): Promise<{ rows: ApprovalRow[]; restaurantUsed: number; restaurantLimit: number }> => callOps("bizApprovals");
export const review = (kind: ItemKind | "merch", id: string): Promise<Review> => callOps("bizReview", { kind, id });
export const decide = (kind: ItemKind | "merch", id: string, step: "plan" | "result" | "done", decision: "approve" | "back", note = "") => callOps("bizDecide", { kind, id, step, decision, note });
export const status = (): Promise<{ deadline: string; exempt: { memberId: string; reason: string }[]; rows: StatusRow[] }> => callOps("bizStatus");
export const remind = async (memberIds?: string[]) => (await callOps<{ sent: number }>("bizRemind", { memberIds })).sent;
export const settings = async (): Promise<BizSettings> => (await callOps<{ settings: BizSettings }>("bizGetSettings")).settings;
export const saveSettings = async (changes: Partial<BizSettings>): Promise<BizSettings> => (await callOps<{ settings: BizSettings }>("bizSaveSettings", { settings: changes })).settings;

/** Reads a file as base64 (without the "data:...;base64," start). */
const toBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
    reader.onerror = () => reject(new Error("We couldn't read that file."));
    reader.readAsDataURL(file);
  });

/** Puts a PDF or image in the team's Drive folder and attaches it to a step (up to 25 MB). */
export async function attach<K extends ItemKind>(kind: K, id: string, field: "flyer" | "proof" | "application" | "finalFile", file: File): Promise<ItemOf<K>> {
  if (file.size > 25 * 1024 * 1024) throw new Error("Pick a file up to 25 MB.");
  return (await callOps<{ item: ItemOf<K> }>("bizAttach", { kind, id, field, name: file.name, mime: file.type, data: await toBase64(file) })).item;
}

/** Opens a file (Operations, or the student who sent it) in a new tab. */
export async function openFile(kind: ItemKind, id: string, field: string): Promise<void> {
  const file = await callOps<{ name: string; mime: string; data: string }>("bizFile", { kind, id, field });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  window.open(URL.createObjectURL(new Blob([bytes], { type: file.mime })), "_blank");
}

export type { EmailTemplate } from "./types";
export { fillTemplate, isLocalKind, tidySubject } from "./fundraising";
/** Every email template (starter text where none is saved yet), and who is copied on pitch emails. */
export const templates = (): Promise<{ templates: import("./types").EmailTemplate[]; cc: string }> => callOps("bizTemplates");
/** Operations and leads change a template. */
export const saveTemplate = async (template: { kind: string; name: string; subject: string; body: string }) => (await callOps<{ template: import("./types").EmailTemplate }>("bizTemplateSave", template)).template;

export type { AnswerRow } from "./types";
export type FromGrant = { title: string; season: string; qa: { question: string; answer: string }[] };
/** The Answer bank, and the questions pasted into grants on the Grant tracker. */
export const bank = (): Promise<{ rows: import("./types").AnswerRow[]; fromGrants: FromGrant[] }> => callOps("bizBank");
export const saveAnswer = async (row: Partial<import("./types").AnswerRow>) => (await callOps<{ row: import("./types").AnswerRow }>("bizBankSave", { row })).row;
export const addAnswer = async (question: string, answer: string, usedIn = "") => (await callOps<{ row: import("./types").AnswerRow }>("bizBankAdd", { question, answer, usedIn })).row;
export const removeAnswer = (id: string) => callOps("bizBankRemove", { id });
export { TEMPLATE_SLOTS } from "./types";

/** Asks the Drive and mail helper what works, in plain lines. Operations and leads. */
export const checkHelper = async () => (await callOps<{ lines: string[] }>("bizHelperCheck")).lines;

/** Sends one test of every template to an address, filled in with made-up details. Operations and leads. */
export const sendTests = async (to: string) => (await callOps<{ sent: number }>("bizTestEmails", { to })).sent;
export { ATTACHED_IMAGES, WEB_IMAGES, emailHtml } from "./emailHtml";

export type { SentEmail } from "./types";
export { composeEmail } from "./fundraising";
/** Sponsor emails: what is ready to send, who can get one, the events to invite them to, and what was sent. */
export const emails = (): Promise<EmailQueue> => callOps("bizEmails");
export type EmailQueue = ReturnType<typeof import("./fundraising").emailQueue>;
/** Sends one email to the chosen sponsors, each their own copy. Operations and leads. */
export const sendEmail = (request: { kind: "invitation" | "thanks" | "update"; sponsorIds: string[]; eventId?: string; about?: string; highlights?: string; events?: string }) =>
  callOps<{ sent: number; failed: string[] }>("bizSendEmail", request);

export { BENEFIT_STATUSES, LOGO_STATES, SOCIAL_FIELDS, postFor } from "./benefits";
export type { BenefitsView, BenefitStatus, LogoState, PacketRow, SocialTemplate } from "./benefits";
/** Every sponsor's benefits, the numbers, and what to do next. */
export const benefits = (): Promise<import("./benefits").BenefitsView> => callOps("bizBenefits");
export const setBenefit = (sponsorId: string, benefitId: string, status: string) => callOps<import("./benefits").BenefitsView>("bizBenefitSet", { sponsorId, benefitId, status });
export const setLogo = (sponsorId: string, logo: string) => callOps<import("./benefits").BenefitsView>("bizLogoSet", { sponsorId, logo });
export const markPost = (sponsorId: string, status: "posted" | "skipped") => callOps<import("./benefits").BenefitsView>("bizPostMark", { sponsorId, status });

/** The social post template: two captions and the background picture. */
export const social = async () => (await callOps<{ template: import("./benefits").SocialTemplate }>("bizSocial")).template;
export const saveSocial = async (captions: { instagram: string; linkedin: string }) => (await callOps<{ template: import("./benefits").SocialTemplate }>("bizSocialSave", captions)).template;
export async function uploadBackground(file: File) {
  if (file.type !== "image/png") throw new Error("The background has to be a PNG.");
  if (file.size > 4 * 1024 * 1024) throw new Error("Pick a PNG up to 4 MB.");
  return (await callOps<{ template: import("./benefits").SocialTemplate }>("bizSocialBackground", { name: file.name, mime: file.type, data: await toBase64(file) })).template;
}
/** The background as a data address, or "" when there isn't one (or in demo mode). */
export async function backgroundUrl(): Promise<string> {
  try {
    const got = await callOps<{ mime: string; data: string }>("bizSocialImage");
    return `data:${got.mime};base64,${got.data}`;
  } catch { return ""; }
}

/** The sponsorship packet and its history. */
export const packet = (): Promise<{ current: import("./benefits").PacketRow | null; history: import("./benefits").PacketRow[] }> => callOps("bizPacket");
export async function uploadPacket(file: File) {
  if (file.type !== "application/pdf") throw new Error("The packet has to be a PDF.");
  if (file.size > 25 * 1024 * 1024) throw new Error("Pick a PDF up to 25 MB.");
  return callOps<{ current: import("./benefits").PacketRow | null; history: import("./benefits").PacketRow[] }>("bizPacketUpload", { name: file.name, mime: file.type, data: await toBase64(file) });
}
export async function openPacket(id: string): Promise<void> {
  const file = await callOps<{ name: string; mime: string; data: string }>("bizPacketFile", { id });
  const bytes = Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0));
  window.open(URL.createObjectURL(new Blob([bytes], { type: file.mime })), "_blank");
}
