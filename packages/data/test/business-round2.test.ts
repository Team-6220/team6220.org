// What changed after the first real use of Business: CSV import, deleting, grant questions and answers, the type of funder,
// "[Local?]" in a pitch email's subject, and Operations approving their own work on the spot.
import { describe, expect, it } from "vitest";
import { parseCsv, rowsFromCsv } from "../src/business/csv";
import { composeEmail, templatesWithStarters, tidySubject, fillTemplate } from "../src/business/fundraising";
import { qaOf, cleanQA } from "../src/business/plan";
import { makeOps } from "./helpers/ops-server";

const ops = "tok-ops-0123456789abcdef";
const ada = "tok-ada-0123456789abcdef";
const WORDS = Array.from({ length: 80 }, (_, i) => `word${i}`).join(" ");

function team() {
  const s = makeOps({
    [ops]: { id: "m-ops", status: "APPROVED", badges: ["b-team", "b-operations"] },
    [ada]: { id: "m-ada", status: "APPROVED", badges: ["b-team", "b-programming"] },
  });
  s.setNow(new Date("2026-11-22T20:00:00Z"));
  return s;
}

describe("CSV files", () => {
  it("reads quotes, commas and line breaks inside quotes, and names the columns loosely", () => {
    expect(parseCsv('a,b\n"x, y","say ""hi"""\r\n\r\nlast,row')).toEqual([["a", "b"], ["x, y", 'say "hi"'], ["last", "row"]]);
    const rows = rowsFromCsv("sponsor", "Company Name,Student Contact,Type of Funder,Nothing\nAcme,Ada,Corporate,x\n,,,\n");
    expect(rows).toEqual([{ company: "Acme", studentContact: "Ada", kind: "Corporate" }]);
  });

  it("adds companies and grants from a file, skipping ones already there and rows that can't be used", async () => {
    const s = team();
    s.rows("biz_sponsors").push({ _id: "a", season: "2026–27", company: "Acme", status: "0. Needs research", contact: "", studentContact: "", support: "", amount: "", notes: "", tier: "", kind: "", prior: false });
    const answer = await s.post({ action: "bizImportSponsorsCsv", token: ops, rows: [{ company: "Acme" }, { company: "Beta Co", kind: "Local (school, city)", status: "2. Pending" }, { company: "" }] });
    expect(answer.added).toBe(1);
    expect(answer.skipped).toHaveLength(2);
    expect(s.rows("biz_sponsors").find((r) => r.company === "Beta Co")).toMatchObject({ kind: "Local (school, city)", status: "2. Pending", season: "2026–27" });
    expect((await s.post({ action: "bizImportSponsorsCsv", token: ada, rows: [{ company: "X" }] })).error).toBe("forbidden");
    const grants = await s.post({ action: "bizImportGrantsCsv", token: ops, rows: [{ title: "PTSA", kind: "Foundation" }] });
    expect(grants.added).toBe(1);
  });
});

describe("deleting from the trackers", () => {
  it("lets Operations take a company or a grant off, and nobody else", async () => {
    const s = team();
    s.rows("biz_sponsors").push({ _id: "a", season: "2026–27", company: "Acme", status: "0. Needs research" });
    s.rows("biz_grants").push({ _id: "g", season: "2026–27", title: "PTSA", status: "0. Needs research" });
    expect((await s.post({ action: "bizDeleteSponsor", token: ada, id: "a" })).error).toBe("forbidden");
    await s.post({ action: "bizDeleteSponsor", token: ops, id: "a" });
    await s.post({ action: "bizDeleteGrant", token: ops, id: "g" });
    expect(s.rows("biz_sponsors")).toHaveLength(0);
    expect(s.rows("biz_grants")).toHaveLength(0);
  });
});

describe("a grant's questions and answers", () => {
  it("keeps pairs, drops blank ones, and shows an older block of questions as one question", () => {
    expect(cleanQA([{ question: "What will you buy?", answer: "A bench" }, { question: "", answer: "" }, { question: "Why?", answer: "" }])).toEqual([{ question: "What will you buy?", answer: "A bench" }, { question: "Why?", answer: "" }]);
    expect(qaOf({ qa: [], questions: "1. What? 2. Why?" })).toEqual([{ question: "1. What? 2. Why?", answer: "" }]);
  });

  it("lets anyone on the team add a question to the Answer bank", async () => {
    const s = team();
    const row = (await s.post({ action: "bizBankAdd", token: ada, question: "How many students?", answer: "Over forty." })).row;
    expect(row).toMatchObject({ kind: "long", label: "How many students?", value: "Over forty." });
  });
});

describe("the type of funder", () => {
  it("is required on a pitch plan, goes to the Sponsor tracker, and Local shows in the email subject", async () => {
    const s = team();
    const base = { company: "Discovery Cube", contactEmail: "a@example.com", method: "email", why: WORDS };
    await s.post({ action: "bizPick", token: ada, option: "sponsor" });
    const id = (await s.post({ action: "bizItemSave", token: ada, kind: "pitch", slot: 1, fields: base })).item._id;
    expect((await s.post({ action: "bizItemSend", token: ada, kind: "pitch", id, step: "plan" })).message).toContain("type of funder");
    await s.post({ action: "bizItemSave", token: ada, kind: "pitch", id, fields: { kind: "Local (school, city)" } });
    expect((await s.post({ action: "bizItemSend", token: ada, kind: "pitch", id, step: "plan" })).error).toBeUndefined(); // no contact name needed
    await s.post({ action: "bizDecide", token: ops, kind: "pitch", id, step: "plan", decision: "approve" });
    expect(s.rows("biz_sponsors").find((r) => r.company === "Discovery Cube")?.kind).toBe("Local (school, city)");

    const main = templatesWithStarters([]).find((t) => t.name === "Main")!;
    const local = composeEmail({ ...main, subject: "[Local?] Sponsorship Invitation - [Company]" }, { sponsor: { company: "Acme", amount: "", support: "", tier: "", kind: "Local (school, city)" }, contactName: "", yourName: "Me" });
    expect(local.subject).toBe("Local Sponsorship Invitation - Acme");
    const other = composeEmail({ ...main, subject: "[Local?] Sponsorship Invitation - [Company]" }, { sponsor: { company: "Acme", amount: "", support: "", tier: "", kind: "Corporate" }, contactName: "", yourName: "Me" });
    expect(other.subject).toBe("Sponsorship Invitation - Acme");
    expect(tidySubject("  a   b ")).toBe("a b");
    expect(fillTemplate("[Contact] [Local?]", { Contact: "" })).toBe("[Contact] [Local?]"); // not an optional field it knows
  });
});

describe("Operations approving their own work", () => {
  it("approves a plan on the spot, with no notification to wait for, and moves on to the next step", async () => {
    const s = team();
    s.rows("ops_people").push({ _id: "p", memberId: "m-ops", name: "Olive Ops", active: true });
    const id = (await s.post({ action: "bizItemSave", token: ops, kind: "grant", slot: 1, fields: { title: "PTSA", kind: "Foundation", deadline: "Rolling", application: null } })).item._id;
    s.rows("biz_student_grants").find((r) => r._id === id)!.application = { id: "f", name: "a.pdf", size: 10 };
    const sent = await s.post({ action: "bizItemSend", token: ops, kind: "grant", id, step: "plan" });
    expect(sent.item.plan.status).toBe("approved");
    expect(String(sent.item.plan.by).length).toBeGreaterThan(0);
    expect(s.rows("ops_notifications").filter((n) => n.kind === "biz.waiting")).toHaveLength(0);
  });
});

describe("sending a pitch from the app", () => {
  it("attaches the newest sponsorship packet, copies the people in the settings, marks it sent, and needs a packet and an email address", async () => {
    const s = team();
    const lead = "tok-lead-0123456789abcdef";
    void lead;
    await s.post({ action: "bizPick", token: ada, option: "sponsor" });
    const id = (await s.post({ action: "bizItemSave", token: ada, kind: "pitch", slot: 1, fields: { company: "Discovery Cube", kind: "Local (school, city)", contactName: "", contactEmail: "a@example.com", method: "email", why: WORDS } })).item._id;
    await s.post({ action: "bizItemSend", token: ada, kind: "pitch", id, step: "plan" });
    await s.post({ action: "bizDecide", token: ops, kind: "pitch", id, step: "plan", decision: "approve" });
    expect((await s.post({ action: "bizPitchSend", token: ada, id })).message).toContain("no sponsorship packet");
    await s.post({ action: "bizPacketUpload", token: ops, name: "Packet.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") });
    s.rows("biz_settings").push({ _id: "set", season: "2026–27", pitchCc: "one@example.com, two@example.com" });
    const sent = await s.post({ action: "bizPitchSend", token: ada, id });
    expect(sent.error).toBeUndefined();
    expect(sent.item.sentOn).toBe("2026-11-22");
    expect(sent.item.followUps).toHaveLength(2);
    expect(s.mail.sent).toHaveLength(1);
    expect(s.mail.sent[0].to).toBe("a@example.com");
    expect(s.mail.sent[0].cc).toBe("one@example.com, two@example.com");
    expect(s.mail.sent[0].attachmentIds).toHaveLength(1);
    expect(s.mail.sent[0].replyTo).toBe("operations@team6220.org");
    expect(s.mail.sent[0].subject).toBe("Local Sponsorship Invitation - Los Al Robotics Team");
    expect(s.mail.sent[0].text).toContain("Dear friend of the team,");
    expect(s.rows("biz_sponsors").find((r) => r.company === "Discovery Cube")?.status).toBe("2. Pending");
    expect((await s.post({ action: "bizPitchSend", token: ada, id })).message).toContain("already sent");
    const again = await s.post({ action: "bizPitchSend", token: ada, id, followUp: 1 });
    expect(again.item.followUps.find((f: { n: number }) => f.n === 1).sentOn).toBe("2026-11-22");
  });
});

describe("an out-of-date helper", () => {
  it("is found before a pitch is sent, so nothing goes out without the packet", async () => {
    const s = team();
    await s.post({ action: "bizPick", token: ada, option: "sponsor" });
    const id = (await s.post({ action: "bizItemSave", token: ada, kind: "pitch", slot: 1, fields: { company: "Acme", kind: "Corporate", contactEmail: "a@example.com", method: "email", why: WORDS } })).item._id;
    await s.post({ action: "bizItemSend", token: ada, kind: "pitch", id, step: "plan" });
    await s.post({ action: "bizDecide", token: ops, kind: "pitch", id, step: "plan", decision: "approve" });
    await s.post({ action: "bizPacketUpload", token: ops, name: "Packet.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") });
    s.helperVersion(2);
    expect((await s.post({ action: "bizPitchSend", token: ada, id })).message).toContain("out of date");
    expect(s.mail.sent).toHaveLength(0);
  });
});
