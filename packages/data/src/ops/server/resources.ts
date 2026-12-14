// The Business resources on the server: the Answer bank and the email templates. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Business. SERVER ONLY.
// What is in them (EIN, contacts, the real email text) is kept in Wix, never in the code: the code only has plain starter text.
//   bizTemplates / bizTemplateSave          the email templates (everyone reads; Operations and leads change them)
//   bizBank / bizBankSave / bizBankRemove   the Answer bank (everyone on the team reads; leads change it)
import { ATTACHED_IMAGES, HELPER_VERSION, LOGO_URL, emailHtml } from "../../business/emailHtml";
import { COLLECTION_PACKETS } from "../../business/benefits";
import { COLLECTION_ANSWERS, COLLECTION_EMAILS, COLLECTION_TEMPLATES, OPERATIONS_ADDRESS, cleanAnswer, cleanTemplate, composeEmail, dayLabel, emailQueue, emailable, monthName, sampleValues, templatesWithStarters } from "../../business/fundraising";
import { BizError, COLLECTION_GRANTS, COLLECTION_SPONSORS, qaOf, seasonLabel } from "../../business/plan";
import { TEMPLATE_SLOTS, type AnswerRow, type EmailTemplate, type Grant, type SentEmail, type Sponsor } from "../../business/types";
import type { CalEvent } from "../../calendar/types";
import { getRecord, type Ctx } from "./context";
import { apiError, type Doc } from "./env";
import { drive, settingsOf } from "./fundraising";

export const RESOURCE_COLLECTIONS = [COLLECTION_ANSWERS, COLLECTION_EMAILS] as const;

function plan<T>(step: () => T): T {
  try {
    return step();
  } catch (e) {
    if (e instanceof BizError) throw apiError("bad-request", e.message);
    throw e;
  }
}

/** {} -> { templates, cc }. Every template, with starter text where the team hasn't written its own yet. */
export async function bizTemplates(ctx: Ctx) {
  const [rows, settings] = await Promise.all([ctx.data.query(COLLECTION_TEMPLATES, {}, 200), settingsOf(ctx)]);
  return { templates: templatesWithStarters(rows as unknown as EmailTemplate[]), cc: settings.pitchCc };
}

/** { kind, name, subject, body } -> { template }. */
export async function bizTemplateSave(ctx: Ctx, body: Doc) {
  const slot = TEMPLATE_SLOTS.find((s) => s.kind === body.kind && s.name === body.name);
  if (!slot) throw apiError("bad-request", "There is no template like that.");
  const clean = plan(() => cleanTemplate(body));
  const existing = (await ctx.data.query(COLLECTION_TEMPLATES, { kind: slot.kind, name: slot.name }, 1))[0];
  const saved = await ctx.data.save(COLLECTION_TEMPLATES, { ...(existing ?? { kind: slot.kind, name: slot.name, order: TEMPLATE_SLOTS.indexOf(slot) }), ...clean } as unknown as Doc);
  ctx.log({ kind: "biz", id: "templates" }, "updated", slot.title);
  return { template: saved };
}

/** {} -> { rows, fromGrants }. The answer bank, and the questions pasted into grants on the Grant tracker. */
export async function bizBank(ctx: Ctx) {
  const [rows, grants] = await Promise.all([ctx.data.query(COLLECTION_ANSWERS, {}, 500), ctx.data.query(COLLECTION_GRANTS, {}, 1000)]);
  return {
    rows: (rows as unknown as AnswerRow[]).sort((a, b) => a.order - b.order),
    fromGrants: (grants as unknown as Grant[]).filter((g) => qaOf(g).length).map((g) => ({ title: g.title, season: g.season, qa: qaOf(g) })),
  };
}

/** { row: { _id?, kind, label, value, usedIn } } -> { row }. Leads. */
export async function bizBankSave(ctx: Ctx, body: Doc) {
  const input = (body.row ?? {}) as Record<string, unknown>;
  const before = input._id ? ((await getRecord(ctx, COLLECTION_ANSWERS, input._id, "answer")) as unknown as AnswerRow) : null;
  const clean = plan(() => cleanAnswer(input));
  const order = before?.order ?? (await ctx.data.query(COLLECTION_ANSWERS, {}, 500)).length;
  const saved = await ctx.data.save(COLLECTION_ANSWERS, { ...(before ?? {}), ...clean, order } as unknown as Doc);
  ctx.log({ kind: "biz", id: "bank" }, before ? "updated" : "added", clean.label || "the note");
  return { row: saved };
}

/** { question, answer, usedIn? } -> { row }. Anyone on the team can add a question they met on a grant, with the answer. It is always a long answer; leads change or remove it. */
export async function bizBankAdd(ctx: Ctx, body: Doc) {
  const clean = plan(() => cleanAnswer({ kind: "long", label: body.question, value: body.answer, usedIn: body.usedIn ?? "" }));
  const order = (await ctx.data.query(COLLECTION_ANSWERS, {}, 500)).length;
  const saved = await ctx.data.save(COLLECTION_ANSWERS, { ...clean, order } as unknown as Doc);
  ctx.log({ kind: "biz", id: "bank" }, "added", `${clean.label} (by ${ctx.actor.name})`);
  return { row: saved };
}

/** { id } -> {}. Leads. */
export async function bizBankRemove(ctx: Ctx, body: Doc) {
  const row = await getRecord(ctx, COLLECTION_ANSWERS, body.id, "answer");
  await ctx.data.remove(COLLECTION_ANSWERS, String(row._id));
  return {};
}

// ----- sponsor emails -----

/** What Operations can send: the thank-you letters and the monthly update that are due, the events to invite sponsors to, who can be emailed, and what was sent. */
export async function bizEmails(ctx: Ctx) {
  const here = seasonLabel(ctx.today());
  const [sponsors, sent, events, templates] = await Promise.all([ctx.data.query(COLLECTION_SPONSORS, { season: here }, 1000), ctx.data.query(COLLECTION_EMAILS, { season: here }, 500), ctx.data.query("cal_events", {}, 1000), ctx.data.query(COLLECTION_TEMPLATES, {}, 100)]);
  return emailQueue({ today: ctx.today(), yourName: ctx.actor.name, sponsors: sponsors as unknown as Sponsor[], sent: sent as unknown as SentEmail[], events: events as unknown as CalEvent[], templates: templates as unknown as EmailTemplate[] });
}

const KIND_SLOT = { invitation: "invitation/Invitation", thanks: "thanks/Thank you", update: "update/Team update" } as const;

/** { kind, sponsorIds, eventId?, highlights?, events? } -> { sent }. Each sponsor gets their own copy, from business@, replies to operations@. Operations and leads only. */
export async function bizSendEmail(ctx: Ctx, body: Doc) {
  const kind: "invitation" | "thanks" | "update" | null = body.kind === "invitation" || body.kind === "thanks" || body.kind === "update" ? (body.kind as "invitation" | "thanks" | "update") : null;
  if (!kind) throw apiError("bad-request", "Pick which email to send.");
  const here = seasonLabel(ctx.today());
  const [rows, templateRows, events] = await Promise.all([ctx.data.query(COLLECTION_SPONSORS, { season: here }, 1000), ctx.data.query(COLLECTION_TEMPLATES, {}, 100), ctx.data.query("cal_events", {}, 1000)]);
  const wanted = new Set(Array.isArray(body.sponsorIds) ? body.sponsorIds.map(String) : []);
  const to = emailable(rows as unknown as Sponsor[]).filter((s) => wanted.has(s._id));
  if (!to.length) throw apiError("bad-request", "Pick at least one sponsor with an email address.");
  if (to.length > 40) throw apiError("bad-request", "Send to up to 40 sponsors at a time.");
  const template = templatesWithStarters(templateRows as unknown as EmailTemplate[]).find((t) => `${t.kind}/${t.name}` === KIND_SLOT[kind])!;
  const event = kind === "invitation" ? (events as unknown as CalEvent[]).find((e) => e._id === body.eventId) : undefined;
  if (kind === "invitation" && !event) throw apiError("bad-request", "Pick the event to invite them to.");
  const values = { yourName: ctx.actor.name, event: event ? { title: event.title, date: dayLabel(event.startDate), place: event.location } : undefined, about: String(body.about ?? "").slice(0, 2000), highlights: String(body.highlights ?? "").slice(0, 4000), events: String(body.events ?? "").slice(0, 2000), month: monthName(ctx.today()) };
  const composed = to.map((s) => ({ sponsor: s, email: composeEmail(template, { ...values, sponsor: s, contactName: s.contactName }) }));
  const bad = new Set(await sendBatch(ctx, composed.map(({ sponsor, email }) => ({ to: sponsor.to, subject: email.subject, paragraphs: email.paragraphs }))));
  const sentTo = composed.filter(({ sponsor }) => !bad.has(sponsor.to)).map(({ sponsor }) => sponsor as Sponsor);
  const failed = composed.filter(({ sponsor }) => bad.has(sponsor.to)).map(({ sponsor }) => sponsor.company);
  const subject = composed[0].email.subject;
  if (sentTo.length) {
    await ctx.data.save(COLLECTION_EMAILS, { kind, subject, sentAt: ctx.env.now().toISOString(), sentBy: ctx.actor.name, sponsorIds: sentTo.map((s) => s._id), companies: sentTo.map((s) => s.company), about: event?.title ?? monthName(ctx.today()), season: here } as unknown as Doc);
    ctx.log({ kind: "biz", id: "emails" }, "sent", `${kind} to ${sentTo.length} sponsors`);
  }
  return { sent: sentTo.length, failed };
}

/** A batch of emails for the script to send in one call: each with plain text and the shared HTML, the logo, and replies to operations@. Returns the addresses that failed. */
async function sendBatch(ctx: Ctx, messages: { to: string; subject: string; paragraphs: string[]; pitch?: boolean }[], attachmentIds?: string[]): Promise<string[]> {
  if (!messages.length) return [];
  const answer = await drive(ctx, {
    attachmentIds,
    action: "mail",
    messages: messages.map((m) => ({ to: m.to, subject: m.subject, text: m.paragraphs.join("\n\n"), html: emailHtml(m.paragraphs, ATTACHED_IMAGES) })),
    images: { logo: LOGO_URL },
    replyTo: OPERATIONS_ADDRESS,
  });
  return Array.isArray(answer.failed) ? answer.failed.map(String) : [];
}

/** -> { lines }. Asks the Drive and mail helper what works (Drive folder, email, website pictures). Operations and leads. */
export async function bizHelperCheck(ctx: Ctx) {
  const packets = (await ctx.data.query(COLLECTION_PACKETS, {}, 100)) as unknown as { file: { id: string }; uploadedAt: string }[];
  const newest = [...packets].reverse().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  const answer = await drive(ctx, { action: "check", fileId: newest?.file.id });
  const version = Number(answer.version ?? 0);
  return {
    lines: [
      `Helper script: version ${version || "unknown (an old copy)"}${version >= HELPER_VERSION ? "" : ", NEEDS the newest code"}`,
      answer.folder, answer.mail, answer.web,
      typeof answer.packet === "string" ? answer.packet : "Sponsorship packet: none uploaded yet",
    ].filter((l): l is string => typeof l === "string"),
  };
}

/** { to } -> { sent }. One test of every template to one address, filled in with made-up details, so the team can see how they look. Operations and leads. */
export async function bizTestEmails(ctx: Ctx, body: Doc) {
  const to = typeof body.to === "string" ? body.to.trim() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) throw apiError("bad-request", "Type the address to send the tests to.");
  const rows = (await ctx.data.query(COLLECTION_TEMPLATES, {}, 100)) as unknown as EmailTemplate[];
  const month = monthName(ctx.today());
  const values = sampleValues(ctx.actor.name, month);
  const messages = templatesWithStarters(rows).map((template) => {
    const email = composeEmail(template, { ...values, sponsor: values.sponsor });
    return { to, subject: `[TEST ${template.name}] ${email.subject}`, paragraphs: email.paragraphs, pitch: template.kind === "pitch" };
  });
  // The three pitch emails go with the packet, like the real ones; the rest are plain.
  const packets = (await ctx.data.query(COLLECTION_PACKETS, {}, 100)) as unknown as { file: { id: string }; uploadedAt: string }[];
  const packet = [...packets].reverse().sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0];
  const withPacket = packet ? messages.filter((m) => m.pitch) : [];
  const failed = [
    ...(await sendBatch(ctx, withPacket, packet && [packet.file.id])),
    ...(await sendBatch(ctx, messages.filter((m) => !withPacket.includes(m)))),
  ];
  const sent = messages.length - failed.length;
  ctx.log({ kind: "biz", id: "emails" }, "tested", `${sent} templates`);
  return { sent };
}
