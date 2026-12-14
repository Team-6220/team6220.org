// The three endpoints of the operations server, as plain functions from Request to Response so they are tested
// directly (src/server/ops-route.ts and friends are thin wrappers). SERVER ONLY.
//
//   POST /api/ops           the apps' protected actions (the table below); one-to-one with the old Apps Script's.
//   POST /api/ops-timer     jobs run by Apps Script time triggers (Wix has no scheduler), checked with a shared secret.
//   POST /api/github-hook   GitHub's webhook, checked with its signature.
//
// Answers are { ok: true, ... } or { ok: false, error: "<code>", message: "..." }, as the apps already expect.
import { failureStatus, guardSameSite, readJsonObject, reply } from "../../server/http";
import { SiteError } from "../../site/types";
import type { VerifyViewer } from "../../site/verify";
import { actorFor, requireRole, type Who } from "./auth";
import * as account from "./account";
import * as archive from "./archive";
import * as attendance from "./attendance";
import * as bom from "./bom";
import * as business from "./business";
import * as calendar from "./calendar";
import { withCallBudget } from "./budget";
import { eventItems, icsText } from "../../calendar/ics";
import { publicEvents } from "../../calendar/public";
import type { CalEvent } from "../../calendar/types";
import { Ctx, sha256Hex, VISITOR, type Actor } from "./context";
import { ApiError, apiError, type Doc, type OpsEnv } from "./env";
import * as events from "./events";
import { backupInventory } from "./inventory-backup";
import * as inventoryPhotos from "./inventory-photos";
import * as fundraising from "./fundraising";
import * as resources from "./resources";
import * as benefits from "./benefits";
import * as github from "./github";
import * as icarus from "./icarus";
import * as rsvp from "./rsvp";
import * as inbox from "./inbox";
import * as notify from "./notify";
import { runBizReminders, runReminders, runRsvpReminders } from "./notify/reminders";
import * as production from "./production";
import * as records from "./records";
import * as shared from "./shared";
import * as supervision from "./supervision";

type Action = (ctx: Ctx, body: Doc) => Promise<object>;

/**
 * Every action the API answers. `who` is the role needed (see rolesFor in ../roles.ts); `agent: true` also lets Apollo
 * call it. To add an action, add one line here and its function in another file.
 */
const ACTIONS: Record<string, { who: Who; agent?: boolean; run: Action }> = {
  whoAmI: { who: "viewer", run: shared.whoAmI },
  // Your own account (account.ts)
  getAccount: { who: "signedIn", run: account.getAccount },
  saveMyProfile: { who: "signedIn", run: account.saveMyProfile },
  savePrefs: { who: "signedIn", run: account.savePrefs },
  linkStudentId: { who: "signedIn", run: account.linkStudentId },
  finishProfile: { who: "signedIn", run: account.finishProfile },
  setMyPhoto: { who: "signedIn", run: account.setMyPhoto },
  deleteMyAccount: { who: "signedIn", run: account.deleteMyAccount },
  importRoster: { who: "peopleAdmin", run: account.importRoster },
  listRoster: { who: "peopleAdmin", agent: true, run: account.listRoster },
  // Your inbox, notification settings and Discord link (inbox.ts)
  myInbox: { who: "signedIn", run: inbox.myInbox },
  markRead: { who: "signedIn", run: inbox.markRead },
  getNotificationSettings: { who: "signedIn", run: inbox.getNotificationSettings },
  saveNotificationPrefs: { who: "signedIn", run: inbox.saveNotificationPrefs },
  startDiscordLink: { who: "signedIn", run: inbox.startDiscordLink },
  unlinkDiscord: { who: "signedIn", run: inbox.unlinkDiscord },
  // Apollo only (it checks): someone typed /link <code> in Discord.
  linkDiscordCode: { who: "signedIn", agent: true, run: inbox.linkDiscordCode },
  nextNumber: { who: "team", agent: true, run: shared.nextNumber },
  logHistory: { who: "team", run: shared.logHistory },
  // Reads and simple writes the apps make through the server (records.ts)
  listRecords: { who: "viewer", run: records.listRecords },
  saveRecord: { who: "team", run: records.saveRecord },
  removeRecord: { who: "team", run: records.removeRecord },
  saveProject: { who: "lead", run: shared.saveProject },
  setMySubteams: { who: "team", run: shared.setMySubteams },
  setSubteams: { who: "peopleAdmin", run: shared.setSubteams },
  syncPeople: { who: "peopleAdmin", run: shared.syncPeople },
  // Archiving finished seasons and watching the Wix item limit (archive.ts).
  archiveAttendance: { who: "peopleAdmin", run: archive.archiveAttendance },
  archiveBom: { who: "peopleAdmin", run: archive.archiveBom },
  archiveIcarus: { who: "peopleAdmin", run: archive.archiveIcarus },
  restoreArchive: { who: "peopleAdmin", run: archive.restoreArchive },
  listArchives: { who: "peopleAdmin", run: archive.listArchives },
  dataUsage: { who: "peopleAdmin", run: archive.dataUsage },
  // BOM (bom.ts)
  saveBom: { who: "lead", run: bom.saveBom },
  createOrder: { who: "lead", run: bom.createOrder },
  addSection: { who: "team", run: bom.addSection },
  renameSection: { who: "team", run: bom.renameSection },
  removeSection: { who: "team", run: bom.removeSection },
  finalizeOrder: { who: "team", run: bom.finalizeOrder },
  reopenOrder: { who: "team", run: bom.reopenOrder },
  moveLines: { who: "team", run: bom.moveLines },
  reorderLine: { who: "team", run: bom.reorderLine },
  // Production (production.ts): Design and Manufacturing are checked inside, from badges
  requestParts: { who: "team", agent: true, run: production.requestParts },
  partStep: { who: "team", run: production.partStep },
  savePart: { who: "team", agent: true, run: production.savePart },
  listParts: { who: "team", agent: true, run: production.listParts },
  uploadPartFile: { who: "team", run: production.uploadPartFile },
  uploadInventoryPhoto: { who: "team", run: inventoryPhotos.uploadInventoryPhoto },
  getInventoryPhoto: { who: "anyone", run: inventoryPhotos.getInventoryPhoto },
  getPartFile: { who: "team", run: production.getPartFile },
  savePrint: { who: "team", run: production.savePrint },
  addPartComment: { who: "team", agent: true, run: production.addPartComment },
  reorderPrints: { who: "team", run: production.reorderPrints },
  rememberCutPlan: { who: "team", run: production.rememberCutPlan },
  clearCutPlan: { who: "team", run: production.clearCutPlan },
  addPlaceholder: { who: "team", agent: true, run: bom.addPlaceholder },
  savePlaceholder: { who: "team", run: bom.savePlaceholder },
  removePlaceholder: { who: "team", run: bom.removePlaceholder },
  approvePlaceholder: { who: "team", run: bom.approvePlaceholder },
  saveVendor: { who: "lead", run: bom.saveVendor },
  removeVendor: { who: "lead", run: bom.removeVendor },
  savePreference: { who: "lead", run: bom.savePreference },
  removePreference: { who: "lead", run: bom.removePreference },
  bomArriving: { who: "team", agent: true, run: bom.arriving },
  bomWaiting: { who: "approver", agent: true, run: bom.waiting },
  saveLine: { who: "team", agent: true, run: bom.saveLine },
  addLines: { who: "team", agent: true, run: bom.addLines },
  removeLine: { who: "team", run: bom.removeLine },
  reopenLine: { who: "lead", run: bom.reopenLine },
  signLines: { who: "approver", run: bom.signLines },
  approveSection: { who: "approver", run: bom.approveSection },
  setTotal: { who: "approver", run: bom.setTotal },
  setOrdered: { who: "approver", run: bom.setOrdered },
  receiveLines: { who: "team", agent: true, run: bom.receiveLines },
  linkLineToInventory: { who: "team", agent: true, run: bom.linkLineToInventory },
  importOrder: { who: "lead", run: bom.importOrder },
  // Calendar (calendar.ts). publicCalendar is for anyone, signed in or not.
  publicCalendar: { who: "anyone", run: calendar.publicCalendar },
  saveCalEvent: { who: "scheduler", run: calendar.saveCalEvent },
  removeCalEvent: { who: "scheduler", run: calendar.removeCalEvent },
  saveSchedule: { who: "scheduler", run: calendar.saveSchedule },
  assignMeetings: { who: "lead", run: calendar.assignMeetings },
  // Calendar supervision (supervision.ts). The actions check who may sign up or take someone off a shift.
  signUpShift: { who: "viewer", run: supervision.signUpShift },
  withdrawShift: { who: "viewer", run: supervision.withdrawShift },
  saveSupervisor: { who: "scheduler", run: supervision.saveSupervisor },
  mySupervisorRow: { who: "signedIn", run: supervision.mySupervisorRow },
  askToSupervise: { who: "signedIn", run: supervision.askToSupervise },
  // Attendance (attendance.ts). The kiosk actions use the kiosk's own token, not a login.
  // Apollo may read the day, past meetings, stats and the month copy (the monthly report for the school), not change anything.
  attDay: { who: "attendance", agent: true, run: attendance.attDay },
  attMine: { who: "attendance", run: attendance.attMine },
  attPast: { who: "attendance", agent: true, run: attendance.attPast },
  attStats: { who: "attendance", agent: true, run: attendance.attStats },
  attCopyMonth: { who: "attendanceAdmin", agent: true, run: attendance.attCopyMonth },
  attImport: { who: "attendanceAdmin", run: attendance.attImport },
  attOpenKiosk: { who: "attendanceAdmin", run: attendance.attOpenKiosk },
  attCloseKiosk: { who: "anyone", run: attendance.attCloseKiosk },
  attKioskSignIn: { who: "anyone", run: attendance.attKioskSignIn },
  attKioskRegister: { who: "anyone", run: attendance.attKioskRegister },
  attKioskToday: { who: "anyone", run: attendance.attKioskToday },
  attKioskQuick: { who: "anyone", run: attendance.attKioskQuick },
  // Business: Sponsor tracker, Grant tracker, Stats (business.ts)
  bizSponsors: { who: "team", run: business.bizSponsors },
  bizAddSponsor: { who: "team", run: business.bizAddSponsor },
  bizSaveSponsor: { who: "business", run: business.bizSaveSponsor },
  bizImportSponsors: { who: "business", run: business.bizImportSponsors },
  bizGrants: { who: "team", run: business.bizGrants },
  bizAddGrant: { who: "team", run: business.bizAddGrant },
  bizSaveGrant: { who: "business", run: business.bizSaveGrant },
  bizImportGrants: { who: "business", run: business.bizImportGrants },
  bizImportSponsorsCsv: { who: "business", run: business.bizImportSponsorsCsv },
  bizImportGrantsCsv: { who: "business", run: business.bizImportGrantsCsv },
  bizDeleteSponsor: { who: "business", run: business.bizDeleteSponsor },
  bizDeleteGrant: { who: "business", run: business.bizDeleteGrant },
  bizGrantToSponsor: { who: "business", run: business.bizGrantToSponsor },
  bizStats: { who: "team", run: business.bizStats },
  // 1-2-3-100 (fundraising.ts)
  bizMy: { who: "team", run: fundraising.bizMy },
  bizPick: { who: "team", run: fundraising.bizPick },
  bizItemSave: { who: "team", run: fundraising.bizItemSave },
  bizItemSend: { who: "team", run: fundraising.bizItemSend },
  bizAttach: { who: "team", run: fundraising.bizAttach },
  bizFile: { who: "team", run: fundraising.bizFile },
  bizPitchSent: { who: "team", run: fundraising.bizPitchSent },
  bizPitchReply: { who: "team", run: fundraising.bizPitchReply },
  bizPitchSend: { who: "team", run: fundraising.bizPitchSend },
  bizFollowUpSent: { who: "team", run: fundraising.bizFollowUpSent },
  bizMerchAdd: { who: "team", run: fundraising.bizMerchAdd },
  bizMerchRemove: { who: "team", run: fundraising.bizMerchRemove },
  bizMerchDone: { who: "team", run: fundraising.bizMerchDone },
  bizApprovals: { who: "business", run: fundraising.bizApprovals },
  bizReview: { who: "business", run: fundraising.bizReview },
  bizDecide: { who: "bizApprover", run: fundraising.bizDecide },
  bizStatus: { who: "business", run: fundraising.bizStatus },
  bizRemind: { who: "bizApprover", run: fundraising.bizRemind },
  bizRoster: { who: "business", run: fundraising.bizRoster },
  bizGetSettings: { who: "team", run: fundraising.bizGetSettings },
  bizSaveSettings: { who: "lead", run: fundraising.bizSaveSettings },
  bizDistance: { who: "team", run: fundraising.bizDistance },
  bizTemplates: { who: "team", run: resources.bizTemplates },
  bizTemplateSave: { who: "bizApprover", run: resources.bizTemplateSave },
  bizEmails: { who: "business", run: resources.bizEmails },
  bizBenefits: { who: "business", run: benefits.bizBenefits },
  bizBenefitSet: { who: "business", run: benefits.bizBenefitSet },
  bizLogoSet: { who: "business", run: benefits.bizLogoSet },
  bizPostMark: { who: "business", run: benefits.bizPostMark },
  bizSocial: { who: "business", run: benefits.bizSocial },
  bizSocialSave: { who: "bizApprover", run: benefits.bizSocialSave },
  bizSocialBackground: { who: "bizApprover", run: benefits.bizSocialBackground },
  bizSocialImage: { who: "business", run: benefits.bizSocialImage },
  bizPacket: { who: "team", run: benefits.bizPacket },
  bizPacketUpload: { who: "packetUploader", run: benefits.bizPacketUpload },
  bizPacketFile: { who: "team", run: benefits.bizPacketFile },
  bizSendEmail: { who: "bizApprover", run: resources.bizSendEmail },
  bizHelperCheck: { who: "bizApprover", run: resources.bizHelperCheck },
  bizTestEmails: { who: "bizApprover", run: resources.bizTestEmails },
  bizBank: { who: "team", run: resources.bizBank },
  bizBankAdd: { who: "team", run: resources.bizBankAdd },
  bizBankSave: { who: "lead", run: resources.bizBankSave },
  bizBankRemove: { who: "lead", run: resources.bizBankRemove },
  // RSVP (rsvp.ts)
  rsvpOpen: { who: "team", run: rsvp.rsvpOpen },
  rsvpAnswer: { who: "team", run: rsvp.rsvpAnswer },
  rsvpResults: { who: "team", run: rsvp.rsvpResults },
  rsvpManage: { who: "lead", run: rsvp.rsvpManage },
  rsvpSaveForm: { who: "lead", run: rsvp.rsvpSaveForm },
  rsvpRemind: { who: "lead", run: rsvp.rsvpRemind },
  rsvpGetSettings: { who: "lead", run: rsvp.rsvpGetSettings },
  rsvpSaveSettings: { who: "lead", run: rsvp.rsvpSaveSettings },
  // Icarus (icarus.ts)
  saveIcarusRecord: { who: "lead", run: icarus.saveIcarusRecord },
  removeIcarusRecord: { who: "lead", run: icarus.removeIcarusRecord },
  listTasks: { who: "viewer", agent: true, run: icarus.listTasks },
  saveTask: { who: "team", agent: true, run: icarus.saveTask },
  uploadTaskFile: { who: "team", run: icarus.uploadTaskFile },
  getTaskFile: { who: "viewer", run: icarus.getTaskFile },
  addTaskComment: { who: "team", agent: true, run: icarus.addTaskComment },
  needsAttention: { who: "viewer", agent: true, run: icarus.needsAttention },
  lookupEvent: { who: "team", agent: true, run: events.lookupEvent },
  // GitHub (github.ts)
  createGithubIssue: { who: "team", run: github.createGithubIssue },
  linkGithubIssue: { who: "team", run: github.linkGithubIssue },
  listGithubIssues: { who: "team", run: github.listGithubIssues },
  syncGithubNow: { who: "team", run: github.syncGithubNow },
  setGithubLogin: { who: "team", run: github.setGithubLogin },
  listTeamEvents: { who: "team", agent: true, run: events.listTeamEvents },
};

/** Jobs the timer may run. */
const JOBS: Record<string, Action> = {
  syncGithub: (ctx) => github.syncGithub(ctx),
  archiveOldSeasons: (ctx) => archive.archiveOldSeasons(ctx),
  backupInventory: (ctx) => backupInventory(ctx),
  refreshEvents: (ctx) => events.refreshEvents(ctx),
  sendDeliveries: (ctx) => notify.sendDeliveries(ctx),
  runReminders: (ctx) => runReminders(ctx),
  runRsvpReminders: (ctx) => runRsvpReminders(ctx),
  runBizReminders: (ctx) => runBizReminders(ctx),
};

/** Big enough for a 25 MB file sent as text (about a third bigger), which is the largest upload there is. */
const MAX_BODY_BYTES = 36_000_000;

export interface OpsDeps {
  /** Who is asking, from the Wix session (site/verify.ts). */
  verify: VerifyViewer;
  env: OpsEnv;
}

/** Runs one action as the actor, then writes the history lines it logged (even after an error, so saved work is on record). */
async function run(ctx: Ctx, action: Action, body: Doc): Promise<Response> {
  try {
    return reply(200, { ok: true, ...(await action(ctx, body)) });
  } finally {
    await ctx.flushHistory().catch((err) => console.error("ops: couldn't write history", err instanceof Error ? err.name : "unknown"));
  }
}

/** An error as the apps expect it. Unexpected errors are logged by name only (never request bodies, tokens or keys). */
function opsFailure(err: unknown, who: string): Response {
  if (err instanceof ApiError || err instanceof SiteError) {
    return reply(failureStatus(err.code), { ok: false, error: err.code, message: err.message });
  }
  // Wix refuses every save once the site holds its limit of data items (WDE0195). Say so, because it looks like a bug otherwise.
  const wixCode = (err as { details?: { applicationError?: { code?: string } } } | null)?.details?.applicationError?.code;
  if (wixCode === "WDE0195" || (err instanceof Error && err.message.includes("WDE0195"))) {
    console.error(`${who}: the site's data item limit is full`);
    return reply(507, { ok: false, error: "database-full", message: "The team's database is full (Wix allows 4,000 items on this site), so nothing new can be saved. Tell a web admin." });
  }
  console.error(`${who}: unexpected error`, err instanceof Error ? err.name : "unknown");
  return reply(500, { ok: false, error: "server-error", message: "Something went wrong on the operations server." });
}

export async function handleOpsRequest(request: Request, deps: OpsDeps): Promise<Response> {
  let who = "ops api";
  try {
    if (request.method !== "POST") throw apiError("bad-request", "Use POST.");
    const body = await readJsonObject(request, MAX_BODY_BYTES);
    const action = typeof body.action === "string" && Object.hasOwn(ACTIONS, body.action) ? ACTIONS[body.action] : undefined;
    if (!action) throw apiError("bad-request", "Unknown action.");
    who = `ops api (${body.action})`; // so the log says which action failed
    // Sign-in lives in a cookie, so refuse other websites' requests. Apollo sends a key, not a cookie.
    if (typeof body.apiKey !== "string" || !body.apiKey) guardSameSite(request);
    const env = withCallBudget(deps.env);
    const actor = action.who === "anyone" ? VISITOR : await actorFor(body, deps.verify, env);
    if (actor.agent && !action.agent) throw apiError("forbidden", "Apollo isn't allowed to do that.");
    if (!actor.agent) requireRole(actor, action.who);
    return await run(new Ctx(env, actor), action.run, body);
  } catch (err) {
    return opsFailure(err, who);
  }
}

// ---------------------------------------------------------------------------------------------------------
// The sponsorship packet
// ---------------------------------------------------------------------------------------------------------

/** GET /api/sponsorship-packet.pdf: the newest packet uploaded on the Business app's Sponsorship packet screen, for the
 *  main site's Sponsors page. Public (the packet is meant to be shared). Until one is uploaded, or if the Drive helper
 *  can't be reached, it sends people to the packet kept in the website's own files. */
/** The newest packet's bytes, kept for a while so the next person doesn't wait for Drive. */
const packetCache = new Map<string, { bytes: Uint8Array; until: number }>();

export async function handleSponsorshipPacket(request: Request, deps: { env: OpsEnv }): Promise<Response> {
  const fallback = () => new Response(null, { status: 302, headers: { location: new URL("/sponsorship-packet.pdf", request.url).href, "cache-control": "no-store" } });
  try {
    if (request.method !== "GET") throw apiError("bad-request", "Use GET.");
    const env = withCallBudget(deps.env);
    const rows = (await env.data.query("biz_packets", {}, 100)) as unknown as { file: { id: string; name: string }; uploadedAt: string }[];
    const newest = [...rows].reverse().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
    if (!newest) return fallback();
    let bytes = packetCache.get(newest.file.id);
    if (!bytes || bytes.until < Date.now()) {
      const got = await fundraising.drive(new Ctx(env, VISITOR), { action: "get", id: newest.file.id });
      const data = Uint8Array.from(atob(String(got.data ?? "")), (c) => c.charCodeAt(0));
      if (!data.length) return fallback();
      bytes = { bytes: data, until: Date.now() + 60 * 60 * 1000 };
      packetCache.clear();
      packetCache.set(newest.file.id, bytes);
    }
    return new Response(bytes.bytes.slice().buffer as ArrayBuffer, { status: 200, headers: { "content-type": "application/pdf", "content-disposition": `inline; filename="Los Al Robotics Sponsorship Packet.pdf"`, "cache-control": "public, max-age=3600" } });
  } catch (err) {
    console.error("sponsorship packet: using the saved file", err instanceof Error ? err.name : "unknown");
    return fallback();
  }
}

// ---------------------------------------------------------------------------------------------------------
// The calendar feed
// ---------------------------------------------------------------------------------------------------------

/** GET /api/calendar.ics: the public calendar as an .ics feed, for "Add to Google Calendar" and "Subscribe" on Apple
 *  Calendar, which keep it current by themselves. Public meetings, competitions, events and breaks only: no shifts,
 *  supervisors, team-only meetings or notes. */
export async function handleCalendarFeed(request: Request, deps: { env: OpsEnv }): Promise<Response> {
  try {
    if (request.method !== "GET") throw apiError("bad-request", "Use GET.");
    const env = withCallBudget(deps.env);
    const rows = (await env.data.query("cal_events", { public: true }, 1000)) as unknown as CalEvent[];
    const text = icsText(eventItems(publicEvents(rows)), "Team 6220 calendar", env.now());
    return new Response(text, { status: 200, headers: { "content-type": "text/calendar; charset=utf-8", "cache-control": "public, max-age=900" } });
  } catch (err) {
    return opsFailure(err, "calendar feed");
  }
}

// ---------------------------------------------------------------------------------------------------------
// The timer
// ---------------------------------------------------------------------------------------------------------

const TIMER: Actor = { id: "timer", name: "Timer", agent: true, approved: true, badges: [] };

/** Compares two secrets without stopping at the first difference. */
async function sameSecret(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256Hex(a), sha256Hex(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** POST { job: "syncGithub" | "refreshEvents" } with the header `x-timer-secret` (the Wix secret OPS_TIMER_SECRET). */
export async function handleTimerRequest(request: Request, deps: { env: OpsEnv }): Promise<Response> {
  try {
    if (request.method !== "POST") throw apiError("bad-request", "Use POST.");
    const env = withCallBudget(deps.env, 20);
    const expected = await env.secret("OPS_TIMER_SECRET");
    const given = request.headers.get("x-timer-secret") ?? "";
    if (!expected || expected.length < 20 || !given || !(await sameSecret(given, expected))) throw apiError("signed-out", "That timer secret isn't valid.");
    const body = await readJsonObject(request, 10_000);
    const job = typeof body.job === "string" && Object.hasOwn(JOBS, body.job) ? JOBS[body.job] : undefined;
    if (!job) throw apiError("bad-request", "Unknown job.");
    return await run(new Ctx(env, TIMER), job, body);
  } catch (err) {
    return opsFailure(err, "ops timer");
  }
}

// ---------------------------------------------------------------------------------------------------------
// GitHub's webhook
// ---------------------------------------------------------------------------------------------------------

/** HMAC-SHA256 of the body with the webhook secret, as GitHub writes it: "sha256=<hex>". */
async function githubSignature(secret: string, body: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(body));
  return `sha256=${[...new Uint8Array(mac)].map((b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** An issue changed on GitHub: bring that repository up to date at once. Other events are acknowledged and ignored. */
export async function handleGithubWebhook(request: Request, deps: { env: OpsEnv }): Promise<Response> {
  try {
    if (request.method !== "POST") throw apiError("bad-request", "Use POST.");
    const env = withCallBudget(deps.env, 20);
    const raw = await request.text();
    if (raw.length > 5_000_000) throw apiError("bad-request", "That request is too large.");
    const secret = await env.secret("GITHUB_WEBHOOK_SECRET");
    const signature = request.headers.get("x-hub-signature-256") ?? "";
    if (!secret || !signature || !(await sameSecret(signature, await githubSignature(secret, raw)))) throw apiError("signed-out", "That signature isn't valid.");

    const kind = request.headers.get("x-github-event");
    if (kind === "ping") return reply(200, { ok: true, pong: true });
    if (kind !== "issues") return reply(200, { ok: true, ignored: kind });
    let repo: unknown;
    try {
      repo = JSON.parse(raw)?.repository?.full_name;
    } catch {
      throw apiError("bad-request", "The request body must be JSON.");
    }
    if (!github.isTeamRepo(repo)) return reply(200, { ok: true, ignored: "not a team repository" });
    return await run(new Ctx(env, TIMER), (ctx) => github.syncGithub(ctx, { repos: [repo as string] }), {});
  } catch (err) {
    return opsFailure(err, "github webhook");
  }
}
