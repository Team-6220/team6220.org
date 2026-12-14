// Your own account, on the server: your profile on the team, the frame settings that follow you to every device, and
// finishing your profile when you first sign in (students on the roster become Team Members straight away). SERVER ONLY.
// Everything here acts on the person asking, never on anyone else.
import { usernameFor } from "./shared";
import { BADGES, SUBTEAM_BADGE_PREFIX } from "../../config";
import { COLLECTION_PEOPLE, COLLECTION_ROSTER, text, type Ctx } from "./context";
import { apiError, type Doc } from "./env";
import * as notify from "./notify";

const ROLES = ["student", "parent", "mentor", "booster", "alumni", "guest", "public"] as const;
const MAX_PREFS_BYTES = 20_000;

async function myRow(ctx: Ctx): Promise<Doc | undefined> {
  return (await ctx.data.query(COLLECTION_PEOPLE, { memberId: ctx.actor.id }, 1))[0];
}

function splitName(name: string): [string, string] {
  const parts = name.trim().split(/\s+/);
  return [parts[0] ?? "", parts.slice(1).join(" ")];
}

/** {} -> { profile, prefs }. */
export async function getAccount(ctx: Ctx) {
  const [row, roster] = await Promise.all([myRow(ctx), ctx.data.query(COLLECTION_ROSTER, { memberId: ctx.actor.id }, 1).catch(() => [])]);
  const [first, last] = splitName(String(row?.customName || ctx.actor.name || ""));
  const r = roster[0];
  return {
    profile: {
      firstName: String(row?.firstName ?? first),
      lastName: String(row?.lastName ?? last),
      githubLogin: String(row?.githubLogin ?? ""),
      discordName: String(row?.discordName ?? ""),
      ...(row?.photoUrl ? { photoUrl: String(row.photoUrl) } : {}),
      ...(r ? { grade: String(r.grade ?? ""), studentId: String(r.studentId ?? "") } : {}),
    },
    prefs: row?.prefs && typeof row.prefs === "object" ? row.prefs : null,
  };
}

/**
 * { studentId, lastName } -> { profile }. Link your account to your roster row after signing up, for someone who is
 * already in (a lead, someone who signed up before the roster, or whose ID didn't match then). It checks the student ID and
 * last name against the roster like signing up does, and links only a row nobody else has. It gives no badge: roles come
 * from badges. Attendance uses the link for Did I sign in? and My hours.
 */
export async function linkStudentId(ctx: Ctx, body: Doc) {
  const studentId = text(body.studentId, "student ID", 12);
  if (!/^\d{6,12}$/.test(studentId)) throw apiError("bad-request", "A student ID is 6 to 12 digits.");
  const lastName = text(body.lastName, "last name", 60);
  if ((await ctx.data.query(COLLECTION_ROSTER, { memberId: ctx.actor.id }, 1))[0]) throw apiError("bad-request", "Your account is already linked to the roster.");
  const row = (await ctx.data.query(COLLECTION_ROSTER, { studentId }, 1))[0];
  const same = (a: unknown, b: string) => String(a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
  // The same answer for a wrong ID and a wrong last name, so this can't be used to find out which IDs exist.
  if (!row || !same(row.lastName, lastName)) throw apiError("bad-request", "We couldn't find that student ID with that last name on the roster.");
  if (row.memberId && row.memberId !== ctx.actor.id) throw apiError("bad-request", "That student ID is already linked to another account. Ask a lead or a web admin.");
  await ctx.data.save(COLLECTION_ROSTER, { ...row, memberId: ctx.actor.id });
  await refreshUsername(ctx, ctx.actor.id);
  ctx.log({ kind: "person", id: ctx.actor.id }, "linked", "linked their account to the roster");
  return { profile: (await getAccount(ctx)).profile };
}

/** { profile: { firstName, lastName, githubLogin } } -> { profile }. A name typed here wins over the Google name. (Discord is linked, never typed: inbox.ts.) */
export async function saveMyProfile(ctx: Ctx, body: Doc) {
  const p = (body.profile ?? {}) as Doc;
  const row = (await myRow(ctx)) ?? { memberId: ctx.actor.id, name: ctx.actor.name, subteams: [], active: true };
  const firstName = p.firstName === undefined ? String(row.firstName ?? "") : text(p.firstName, "first name", 60);
  const lastName = p.lastName === undefined ? String(row.lastName ?? "") : text(p.lastName, "last name", 60, true);
  const githubLogin = p.githubLogin === undefined ? String(row.githubLogin ?? "") : text(p.githubLogin, "GitHub username", 39, true);
  if (githubLogin && !/^[A-Za-z0-9-]+$/.test(githubLogin)) throw apiError("bad-request", "A GitHub username has only letters, numbers and dashes.");
  const customName = `${firstName} ${lastName}`.trim();
  const next = { ...row, firstName, lastName, githubLogin, customName, name: customName || row.name };
  await ctx.data.save(COLLECTION_PEOPLE, next);
  // Students: the roster keeps the same name.
  const roster = (await ctx.data.query(COLLECTION_ROSTER, { memberId: ctx.actor.id }, 1).catch(() => []))[0];
  if (roster && (roster.firstName !== firstName || roster.lastName !== lastName)) await ctx.data.save(COLLECTION_ROSTER, { ...roster, firstName, lastName });
  ctx.log({ kind: "person", id: ctx.actor.id }, "profile", "changed their profile", { type: "person.profile" });
  return { profile: (await getAccount(ctx)).profile };
}

/** { prefs } -> {}. The frame's settings (layout, pins, hidden apps, keybinds), so they follow the account. */
export async function savePrefs(ctx: Ctx, body: Doc) {
  const prefs = body.prefs;
  if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) throw apiError("bad-request", "Missing settings.");
  if (JSON.stringify(prefs).length > MAX_PREFS_BYTES) throw apiError("bad-request", "Those settings are too big to save.");
  const row = (await myRow(ctx)) ?? { memberId: ctx.actor.id, name: ctx.actor.name, subteams: [], active: true };
  await ctx.data.save(COLLECTION_PEOPLE, { ...row, prefs });
  return {};
}

/**
 * { form: { role, firstName, lastName, studentId?, subteams?, githubLogin? } } -> { approved, message }.
 * A student whose ID and last name match a roster row (not yet linked to someone else) gets the Team Member badge, the
 * roster's subteam and any they picked, their Wix account is approved, and the roster row is linked to them. Anyone else
 * is saved for a person to approve, and the Web Admins are told.
 */
export async function finishProfile(ctx: Ctx, body: Doc) {
  const f = (body.form ?? {}) as Doc;
  const role = String(f.role ?? "") as (typeof ROLES)[number];
  if (!ROLES.includes(role)) throw apiError("bad-request", "Pick who you are.");
  const firstName = text(f.firstName, "first name", 60);
  const lastName = text(f.lastName, "last name", 60);
  const githubLogin = text(f.githubLogin, "GitHub username", 39, true);
  const row = (await myRow(ctx)) ?? { memberId: ctx.actor.id, subteams: [], active: true };
  const customName = `${firstName} ${lastName}`.trim();
  await ctx.data.save(COLLECTION_PEOPLE, { ...row, name: customName, customName, firstName, lastName, githubLogin, signupRole: role });

  if (role === "public") return { approved: false, message: "Done. You can use the apps that are open to everyone; nobody needs to approve you." };
  if (role !== "student") {
    ctx.log({ kind: "person", id: ctx.actor.id }, "signup", `${customName} signed up as ${role}`, { type: "person.signup", data: { role } });
    await tellWebAdmins(ctx, customName, role);
    return { approved: false, message: "Thanks! A web admin will approve your account soon." };
  }

  const studentId = text(f.studentId, "student ID", 12);
  if (!/^\d{6,12}$/.test(studentId)) throw apiError("bad-request", "A student ID is 6 to 12 digits.");
  const match = (await ctx.data.query(COLLECTION_ROSTER, { studentId }, 2))[0];
  const same = (a: unknown, b: string) => String(a ?? "").trim().toLowerCase() === b.trim().toLowerCase();
  if (!match || !same(match.lastName, lastName) || (match.memberId && match.memberId !== ctx.actor.id)) {
    ctx.log({ kind: "person", id: ctx.actor.id }, "signup", `${customName} signed up as a student (no roster match)`, { type: "person.signup", data: { role, rosterMatch: false } });
    await tellWebAdmins(ctx, customName, "a student (not on the roster)");
    return { approved: false, message: "We couldn't find you on the roster with that student ID and last name. A web admin will approve you by hand." };
  }

  // On the roster: Team Member, their subteams, and the roster row linked to them.
  const titles = await ctx.siteBadges();
  const idOf = (title: string) => Object.keys(titles).find((id) => titles[id] === title);
  const team = idOf(BADGES.teamMember);
  if (!team) throw apiError("not-configured", `The "${BADGES.teamMember}" badge doesn't exist on the site.`);
  const picked = Array.isArray(f.subteams) ? f.subteams.map(String) : [];
  const subteams = [...new Set(match.subteam ? [String(match.subteam), ...picked] : picked)];
  const wanted = subteams.map((s) => idOf(SUBTEAM_BADGE_PREFIX + s)).filter(Boolean) as string[];
  await ctx.env.badges.assign([team, ...wanted].map((badgeId) => ({ badgeId, memberId: ctx.actor.id })));
  if (!ctx.actor.approved) await ctx.env.members.approve(ctx.actor.id);
  await ctx.data.save(COLLECTION_ROSTER, { ...match, memberId: ctx.actor.id, firstName, lastName });
  await refreshUsername(ctx, ctx.actor.id);
  ctx.log({ kind: "person", id: ctx.actor.id }, "approved", `${customName} matched the roster and became a Team Member`, { type: "person.approved", data: { by: "roster" } });
  await notify.sendAll(ctx, [notify.rules.accountNews(ctx.actor.id, "You're approved: welcome to the team!", subteams.length ? `Subteam: ${subteams.join(", ")}` : "")]);
  return { approved: true, message: `You're on the roster${match.grade ? ` (${match.grade})` : ""}. Welcome to the team!` };
}

/**
 * { rows: [{ studentId, firstName, lastName, grade, subteam? }] } -> { added, updated }. The one-time import of the roster (and
 * later updates). Rows are matched by student ID; links to members are kept. Web Admins, Leads and Mentors.
 */
export async function importRoster(ctx: Ctx, body: Doc) {
  const rows = Array.isArray(body.rows) ? (body.rows as Doc[]) : [];
  if (!rows.length || rows.length > 1000) throw apiError("bad-request", "Send between 1 and 1000 roster rows.");
  const clean = rows.map((r, i) => {
    const studentId = String(r.studentId ?? "").trim();
    if (!/^\d{6,12}$/.test(studentId)) throw apiError("bad-request", `Row ${i + 1}: a student ID is 6 to 12 digits.`);
    return { studentId, firstName: text(r.firstName, `row ${i + 1} first name`, 60), lastName: text(r.lastName, `row ${i + 1} last name`, 60), grade: text(r.grade, `row ${i + 1} grade`, 20, true), subteam: text(r.subteam, `row ${i + 1} subteam`, 40, true) };
  });
  const existing = new Map((await ctx.data.query(COLLECTION_ROSTER, {})).map((d) => [String(d.studentId), d]));
  const docs = clean.map((r) => ({ ...existing.get(r.studentId), ...r, active: true }));
  await ctx.data.saveMany(COLLECTION_ROSTER, docs);
  ctx.log({ kind: "person", id: "roster" }, "imported", `${docs.length} roster rows`, { type: "roster.imported" });
  const updated = clean.filter((r) => existing.has(r.studentId)).length;
  return { added: clean.length - updated, updated };
}

/**
 * {} or { all: true } -> { roster: [{ studentId, firstName, lastName, grade, subteam, linked, active }] }, sorted by last name.
 * Active students only unless `all`. Web Admins, Leads and Mentors, and Apollo (for the school's attendance reports).
 */
export async function listRoster(ctx: Ctx, body: Doc) {
  const rows = await ctx.data.query(COLLECTION_ROSTER, {}, 1000);
  const roster = rows
    .filter((r) => body.all === true || r.active !== false)
    .map((r) => ({ studentId: String(r.studentId ?? ""), firstName: String(r.firstName ?? ""), lastName: String(r.lastName ?? ""), grade: String(r.grade ?? ""), subteam: String(r.subteam ?? ""), linked: Boolean(r.memberId), active: r.active !== false }))
    .sort((a, b) => a.lastName.localeCompare(b.lastName) || a.firstName.localeCompare(b.firstName));
  return { roster };
}

/** Web Admins hear that someone is waiting for approval. */
async function tellWebAdmins(ctx: Ctx, name: string, role: string) {
  try {
    await notify.sendAll(ctx, [notify.rules.newMember(name, role, await notify.membersWithBadge(ctx, [BADGES.webAdmin]))]);
  } catch (err) {
    console.error("account: couldn't tell the web admins", err instanceof Error ? err.name : "unknown");
  }
}

const PHOTO_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };
const MAX_PHOTO_BYTES = 400_000;

/**
 * { photo: "data:image/jpeg;base64,..." } -> { photoUrl }. Your profile picture: the browser shrinks it first (Account and
 * "Finish your profile" send a 256px square), it goes into the Media Manager's profile-photos folder, and it becomes your
 * Wix profile photo (in place of the Google one).
 */
export async function setMyPhoto(ctx: Ctx, body: Doc) {
  const match = /^data:(image\/[a-z]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.photo ?? ""));
  const ext = match ? PHOTO_TYPES[match[1]] : undefined;
  if (!match || !ext) throw apiError("bad-request", "Pick a JPEG, PNG or WebP picture.");
  const bytes = Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0));
  if (bytes.length > MAX_PHOTO_BYTES) throw apiError("bad-request", "That picture is too big. Try a smaller one.");
  const photoUrl = await ctx.env.media.uploadImage({ folder: "/team6220/profile-photos", fileName: `${ctx.actor.id}-${ctx.env.now().getTime()}.${ext}`, mimeType: match[1], bytes });
  await ctx.env.members.setPhoto(ctx.actor.id, photoUrl);
  const row = (await myRow(ctx)) ?? { memberId: ctx.actor.id, name: ctx.actor.name, subteams: [], active: true };
  await ctx.data.save(COLLECTION_PEOPLE, { ...row, photoUrl });
  return { photoUrl };
}

/**
 * {} -> {}. Delete my account: the Wix member is deleted, their badges go, the roster row is unlinked (it stays for
 * next year), and their row in ops_people keeps only the name, so old tasks, orders and history still read right.
 * Someone leaving the team is made alumni by a person instead (see Wix Setup and Maintenance in the wiki).
 */
export async function deleteMyAccount(ctx: Ctx) {
  const id = ctx.actor.id;
  const [row, roster, titles] = await Promise.all([myRow(ctx), ctx.data.query(COLLECTION_ROSTER, { memberId: id }, 1).catch(() => []), ctx.siteBadges()]);
  if (row) await ctx.data.save(COLLECTION_PEOPLE, { _id: row._id, memberId: id, name: row.name, username: row.username, subteams: [], active: false, deleted: true });
  if (roster[0]) await ctx.data.save(COLLECTION_ROSTER, { ...roster[0], memberId: "" });
  const held = await ctx.env.badges.assignmentsOf([id], Object.keys(titles));
  if (held.length) await ctx.env.badges.removeAssignments(held.map((a) => a.id));
  ctx.log({ kind: "person", id }, "deleted", `${row?.name ?? ctx.actor.name} deleted their account`, { type: "person.deleted" });
  await ctx.env.members.remove(id);
  return {};
}

/** Gives a member the username their roster student ID makes (after their account is linked to the roster). */
async function refreshUsername(ctx: Ctx, memberId: string): Promise<void> {
  const person = (await ctx.data.query(COLLECTION_PEOPLE, { memberId }, 1))[0];
  if (!person) return;
  const username = await usernameFor(ctx, memberId, String(person.customName || person.name), String(person.username ?? ""), true);
  if (username !== person.username) await ctx.data.save(COLLECTION_PEOPLE, { ...person, username });
}
