// The Business resources on the server (ops/server/resources.ts): the email templates and the Answer bank.
import { handleSponsorshipPacket } from "../src/ops/server";
import { describe, expect, it } from "vitest";
import { makeOps } from "./helpers/ops-server";

const ada = "tok-ada-0123456789abcdef";
const ops = "tok-ops-0123456789abcdef";
const lead = "tok-lead-0123456789abcdef";
const mentor = "tok-mentor-0123456789abcdef";

function team() {
  const s = makeOps({
    [ada]: { id: "m-ada", status: "APPROVED", badges: ["b-team", "b-programming"] },
    [ops]: { id: "m-ops", status: "APPROVED", badges: ["b-team", "b-operations"] },
    [lead]: { id: "m-lead", status: "APPROVED", badges: ["b-team", "b-lead"] },
    [mentor]: { id: "m-mentor", status: "APPROVED", badges: ["b-mentor"] },
  });
  s.setNow(new Date("2026-11-22T20:00:00Z"));
  return s;
}

describe("email templates", () => {
  it("shows every template, with plain starter text until the team writes its own", async () => {
    const s = team();
    const { templates } = await s.post({ action: "bizTemplates", token: ada });
    expect(templates.map((t: { kind: string; name: string }) => `${t.kind}/${t.name}`)).toEqual(["pitch/Main", "pitch/Follow-up 1", "pitch/Follow-up 2", "invitation/Invitation", "thanks/Thank you", "update/Team update"]);
    expect(templates[0].body).toContain("[Company]");
    expect(JSON.stringify(templates)).not.toMatch(/\d{2}-\d{7}/); // no real EIN in the code's starter text
  });

  it("lets only Operations and leads change one, and keeps it", async () => {
    const s = team();
    const change = { action: "bizTemplateSave", kind: "pitch", name: "Main", subject: "Hello [Company]", body: "Dear [Contact],\n\nThanks." };
    expect((await s.post({ ...change, token: ada })).error).toBe("forbidden");
    expect((await s.post({ ...change, token: mentor })).error).toBe("forbidden");
    expect((await s.post({ ...change, token: ops })).template.subject).toBe("Hello [Company]");
    const again = (await s.post({ action: "bizTemplates", token: ada })).templates[0];
    expect(again).toMatchObject({ subject: "Hello [Company]", body: "Dear [Contact],\n\nThanks." });
    expect(s.rows("biz_templates")).toHaveLength(1);
    await s.post({ ...change, token: lead, subject: "Changed again" });
    expect(s.rows("biz_templates")).toHaveLength(1); // one row per template, changed in place
    expect((await s.post({ ...change, token: ops, name: "Nope" })).message).toContain("no template like that");
  });
});

describe("answer bank", () => {
  it("lets leads add, change and remove lines; everyone on the team reads them, and sees questions pasted into grants", async () => {
    const s = team();
    expect((await s.post({ action: "bizBankSave", token: ops, row: { kind: "fact", label: "Team number", value: "6220" } })).error).toBe("forbidden");
    const fact = (await s.post({ action: "bizBankSave", token: lead, row: { kind: "fact", label: "Team number", value: "6220" } })).row;
    expect(fact).toMatchObject({ kind: "fact", label: "Team number", value: "6220", order: 0 });
    await s.post({ action: "bizBankSave", token: lead, row: { kind: "long", label: "Philosophy", value: "Students lead.", usedIn: "Website" } });
    await s.post({ action: "bizBankSave", token: lead, row: { _id: fact._id, kind: "fact", label: "Team number", value: "6220!" } });
    s.rows("biz_grants").push({ _id: "g1", season: "2026–27", title: "PTSA Grant", qa: [{ question: "What will you buy?", answer: "A workbench" }], status: "1. Applying" });
    const bank = await s.post({ action: "bizBank", token: ada });
    expect(bank.rows.map((r: { value: string }) => r.value)).toEqual(["6220!", "Students lead."]);
    expect(bank.fromGrants).toEqual([{ title: "PTSA Grant", season: "2026–27", qa: [{ question: "What will you buy?", answer: "A workbench" }] }]);
    expect((await s.post({ action: "bizBankSave", token: lead, row: { kind: "long", label: "", value: "x" } })).message).toContain("question");
    await s.post({ action: "bizBankRemove", token: lead, id: fact._id });
    expect((await s.post({ action: "bizBank", token: ada })).rows).toHaveLength(1);
  });
});

describe("sponsor emails and uploads", () => {
  function withSponsors() {
    const s = team();
    s.rows("biz_sponsors").push(
      { _id: "boeing", season: "2026–27", company: "Boeing", status: "4. Accepted", contact: "Bruce Wayne · bruce@example.com · (555) 010-0102", amount: "3,000", support: "Sponsorship (money)", tier: "Griffin" },
      { _id: "ray", season: "2026–27", company: "Raytheon", status: "5. Received monetary", contact: "pat@example.com", amount: "1,500", support: "Sponsorship (money)", tier: "Eagle" },
      { _id: "no-email", season: "2026–27", company: "Nameless", status: "5. Received monetary", contact: "Just a name", amount: "100", support: "Sponsorship (money)", tier: "Lion" },
      { _id: "declined", season: "2026–27", company: "Nope", status: "4. Declined", contact: "no@example.com", amount: "", support: "", tier: "" },
    );
    s.rows("cal_events").push({ _id: "e1", type: "event", title: "Week 0 scrimmage", startDate: "2026-12-12", endDate: "2026-12-12", location: "LAHS gym", cancelled: false });
    return s;
  }

  it("lists what is ready to send: thank-yous for new sponsors, the monthly update, and only sponsors with an email who said yes", async () => {
    const s = withSponsors();
    const queue = await s.post({ action: "bizEmails", token: ops });
    expect(queue.sponsors.map((x: { company: string }) => x.company)).toEqual(["Boeing", "Raytheon"]);
    expect(queue.sponsors[0]).toMatchObject({ contactName: "Bruce Wayne", to: "bruce@example.com" });
    expect(queue.ready.map((r: { title: string }) => r.title)).toEqual(["Thank-you letter to Raytheon", "November team update"]);
    expect(queue.events.map((e: { title: string }) => e.title)).toEqual(["Week 0 scrimmage"]);
    expect((await s.post({ action: "bizEmails", token: ada })).error).toBe("forbidden");
  });

  it("sends one email per sponsor, filled in, replies to operations, and then stops offering what was sent", async () => {
    const s = withSponsors();
    expect((await s.post({ action: "bizSendEmail", token: mentor, kind: "thanks", sponsorIds: ["ray"] })).error).toBe("forbidden");
    const sent = await s.post({ action: "bizSendEmail", token: ops, kind: "thanks", sponsorIds: ["ray"] });
    expect(sent).toMatchObject({ sent: 1, failed: [] });
    expect(s.mail.sent).toHaveLength(1);
    expect(s.mail.sent[0]).toMatchObject({ to: "pat@example.com", replyTo: "operations@team6220.org", subject: "Thank you from Los Al Robotics, FRC Team 6220" });
    expect(s.mail.sent[0].text).toContain("Raytheon");
    expect(s.mail.sent[0].text).toContain("$1,500");
    expect(s.mail.sent[0].text).toContain("Eagle");
    expect(s.mail.sent[0].text).not.toMatch(/\[[A-Z]/); // nothing is left in brackets
    const queue = await s.post({ action: "bizEmails", token: ops });
    expect(queue.ready.map((r: { title: string }) => r.title)).toEqual(["November team update"]);
    expect(queue.sent[0]).toMatchObject({ kind: "thanks", companies: ["Raytheon"] });
    expect(String(queue.sent[0].sentBy).length).toBeGreaterThan(0);
  });

  it("invites sponsors to an event picked on the screen, one copy each, and tells what failed", async () => {
    const s = withSponsors();
    s.rows("biz_sponsors").push({ _id: "bounce", season: "2026–27", company: "Bouncy", status: "4. Accepted", contact: "bounce@example.com", amount: "", support: "", tier: "" });
    expect((await s.post({ action: "bizSendEmail", token: lead, kind: "invitation", sponsorIds: ["boeing"] })).message).toContain("Pick the event");
    const sent = await s.post({ action: "bizSendEmail", token: lead, kind: "invitation", eventId: "e1", about: "See the robot drive.", sponsorIds: ["boeing", "ray", "bounce"] });
    expect(sent).toMatchObject({ sent: 2, failed: ["Bouncy"] });
    expect(s.mail.sent.map((m) => m.to)).toEqual(["bruce@example.com", "pat@example.com"]);
    expect(s.mail.sent[0].subject).toContain("Week 0 scrimmage");
    expect(s.mail.sent[0].text).toContain("Dear Bruce Wayne,");
    expect(s.mail.sent[1].text).toContain("Dear friend of the team,");
    expect((await s.post({ action: "bizSendEmail", token: lead, kind: "update", sponsorIds: ["nobody"] })).message).toContain("at least one sponsor");
  });

  it("keeps a student's file in Drive and only lets Operations or that student open it", async () => {
    const s = team();
    await s.post({ action: "bizPick", token: ada, option: "grant" });
    const id = (await s.post({ action: "bizItemSave", token: ada, kind: "grant", slot: 1, fields: { title: "PTSA", deadline: "Rolling" } })).item._id;
    const file = { action: "bizAttach", token: ada, kind: "grant", id, field: "application", name: "app.pdf", mime: "application/pdf", data: "AAAA" };
    const saved = (await s.post(file)).item;
    expect(saved.application).toMatchObject({ id: "drive-1", name: "app.pdf" });
    expect(s.driveFiles[0]).toMatchObject({ action: "put", season: "2026–27" });
    expect(String(s.driveFiles[0].student).length).toBeGreaterThan(0);
    expect((await s.post({ ...file, field: "flyer" })).message).toContain("isn't a place for a file");
    expect((await s.post({ ...file, field: "finalFile" })).message).toContain("isn't open");
    expect((await s.post({ action: "bizFile", token: ops, kind: "grant", id, field: "application" })).mime).toBe("application/pdf");
    expect((await s.post({ action: "bizFile", token: lead, kind: "grant", id, field: "application" })).name).toBe("app.pdf");
    const nik = "tok-nik-0123456789abcdef";
    s.members[nik] = { id: "m-nik", status: "APPROVED", badges: ["b-team"] };
    expect((await s.post({ action: "bizFile", token: nik, kind: "grant", id, field: "application" })).error).toBe("forbidden");
    s.secrets.delete("BIZ_FILES_URL");
    expect((await s.post(file)).message).toContain("Uploads aren't set up yet");
  });
});

describe("test sends", () => {
  it("attaches the packet to the three pitch tests and to nothing else", async () => {
    const s = team();
    await s.post({ action: "bizPacketUpload", token: ops, name: "Packet.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4").toString("base64") });
    expect((await s.post({ action: "bizTestEmails", token: ops, to: "me@example.com" })).sent).toBe(6);
    expect(s.mail.sent.map((m) => [m.subject.split("]")[0], m.attachmentIds?.length ?? 0])).toEqual([["[TEST Main", 1], ["[TEST Follow-up 1", 1], ["[TEST Follow-up 2", 1], ["[TEST Invitation", 0], ["[TEST Thank you", 0], ["[TEST Team update", 0]]);
  });

  it("sends one test of every template to the address given, with the logo inside, and only Operations and leads may", async () => {
    const s = team();
    expect((await s.post({ action: "bizTestEmails", token: ada, to: "me@example.com" })).error).toBe("forbidden");
    expect((await s.post({ action: "bizTestEmails", token: ops, to: "not an address" })).message).toContain("Type the address");
    expect((await s.post({ action: "bizTestEmails", token: ops, to: "me@example.com" })).sent).toBe(6);
    expect(s.mail.sent.map((m) => m.subject.split("]")[0])).toEqual(["[TEST Main", "[TEST Follow-up 1", "[TEST Follow-up 2", "[TEST Invitation", "[TEST Thank you", "[TEST Team update"]);
    expect(new Set(s.mail.sent.map((m) => m.to))).toEqual(new Set(["me@example.com"]));
    expect(s.mail.sent[0].replyTo).toBe("operations@team6220.org");
    expect(s.mail.sent[0].html).toContain("cid:logo");
    expect(s.mail.sent[0].images).toEqual({ logo: "https://www.team6220.org/assets/shared/logos/6220WingsAndLogo.png" });
  });
});

describe("sponsor benefits", () => {
  function withSponsors() {
    const s = team();
    s.rows("biz_sponsors").push(
      { _id: "boeing", season: "2026–27", company: "Boeing", status: "5. Received monetary", contact: "bruce@example.com", amount: "3,000", support: "Sponsorship (money)", tier: "Griffin" },
      { _id: "lion", season: "2026–27", company: "Small Co", status: "5. Received monetary", contact: "x@example.com", amount: "100", support: "Sponsorship (money)", tier: "Lion" },
      { _id: "early", season: "2026–27", company: "Not yet", status: "3. Discussing", contact: "", amount: "", support: "", tier: "Eagle" },
    );
    return s;
  }

  it("lists sponsors who said yes with the benefits their tier earns, and a post only for Eagle and Griffin", async () => {
    const view = await withSponsors().post({ action: "bizBenefits", token: ops });
    expect(view.sponsors.map((x: { company: string }) => x.company)).toEqual(["Boeing", "Small Co"]);
    expect(view.sponsors[0].lines).toHaveLength(12);
    expect(view.sponsors[1].lines).toHaveLength(7);
    expect(view.sponsors.map((x: { post: string }) => x.post)).toEqual(["ready", "none"]);
    expect(view.todo.map((t: { id: string }) => t.id)).toContain("post:boeing");
  });

  it("changes a status, a logo and a post, and ticks the email benefits by itself", async () => {
    const s = withSponsors();
    expect((await s.post({ action: "bizBenefits", token: ada })).error).toBe("forbidden");
    let view = await s.post({ action: "bizBenefitSet", token: mentor, sponsorId: "boeing", benefitId: "demo", status: "Requested" });
    expect(view.stats.requested).toBe(1);
    expect((await s.post({ action: "bizBenefitSet", token: ops, sponsorId: "lion", benefitId: "demo", status: "Done" })).message).toContain("isn't one of this sponsor's benefits");
    view = await s.post({ action: "bizLogoSet", token: ops, sponsorId: "boeing", logo: "SVG" });
    expect(view.sponsors[0].logo).toBe("SVG");
    view = await s.post({ action: "bizPostMark", token: ops, sponsorId: "boeing", status: "posted" });
    expect(view.sponsors[0].lines.find((l: { id: string }) => l.id === "post")).toMatchObject({ status: "Done", auto: true });
    expect((await s.post({ action: "bizPostMark", token: ops, sponsorId: "lion", status: "posted" })).message).toContain("Only Eagle and Griffin");
    await s.post({ action: "bizSendEmail", token: ops, kind: "thanks", sponsorIds: ["boeing"] });
    view = await s.post({ action: "bizBenefits", token: ops });
    expect(view.sponsors[0].lines.find((l: { id: string }) => l.id === "thanks")).toMatchObject({ status: "Done", auto: true });
  });
});

describe("social post template and sponsorship packet", () => {
  const pdf = Buffer.from("%PDF-1.4 demo").toString("base64");
  const png = Buffer.from("png-bytes").toString("base64");

  it("keeps the captions and a background picture, and only Operations and leads change them", async () => {
    const s = team();
    expect((await s.post({ action: "bizSocial", token: mentor })).template.instagram).toContain("{company}");
    expect((await s.post({ action: "bizSocialSave", token: mentor, instagram: "a", linkedin: "b" })).error).toBe("forbidden");
    expect((await s.post({ action: "bizSocialSave", token: ops, instagram: "Thanks {company}!", linkedin: "" })).message).toContain("LinkedIn");
    const saved = await s.post({ action: "bizSocialSave", token: ops, instagram: "Thanks {company}!", linkedin: "Welcome {company}, {tier}." });
    expect(saved.template).toMatchObject({ instagram: "Thanks {company}!", linkedin: "Welcome {company}, {tier}." });
    expect((await s.post({ action: "bizSocialBackground", token: ops, name: "bg.jpg", mime: "image/jpeg", data: png })).message).toContain("PNG");
    const withBg = await s.post({ action: "bizSocialBackground", token: ops, name: "bg.png", mime: "image/png", data: png });
    expect(withBg.template.background).toMatchObject({ name: "bg.png" });
    expect(s.rows("biz_social")).toHaveLength(1); // one template row, changed in place
  });

  it("stores each packet in the history, newest first, and lets the team download it", async () => {
    const s = team();
    expect((await s.post({ action: "bizPacketUpload", token: mentor, name: "Packet.pdf", mime: "application/pdf", data: pdf })).error).toBe("forbidden");
    expect((await s.post({ action: "bizPacketUpload", token: ops, name: "Packet.txt", mime: "text/plain", data: pdf })).message).toContain("PDF");
    await s.post({ action: "bizPacketUpload", token: ops, name: "Packet 2026.pdf", mime: "application/pdf", data: pdf });
    const after = await s.post({ action: "bizPacketUpload", token: lead, name: "Packet 2027.pdf", mime: "application/pdf", data: pdf });
    expect(after.history.map((r: { name: string }) => r.name)).toEqual(["Packet 2027", "Packet 2026"]);
    expect(after.current.name).toBe("Packet 2027");
    const file = await s.post({ action: "bizPacketFile", token: ada, id: after.current._id });
    expect(file).toMatchObject({ name: "Packet 2027.pdf", mime: "application/pdf" });
  });
});

describe("the public sponsorship packet", () => {
  it("sends the newest uploaded packet to anyone, and the saved file until one is uploaded", async () => {
    const s = team();
    const open = () => s.get("/api/sponsorship-packet.pdf", undefined, (request, deps) => handleSponsorshipPacket(request, { env: deps.env }));
    const before = await open();
    expect(before.status).toBe(302);
    expect(before.headers.get("location")).toBe("https://www.team6220.org/sponsorship-packet.pdf");
    await s.post({ action: "bizPacketUpload", token: ops, name: "Packet.pdf", mime: "application/pdf", data: Buffer.from("%PDF-1.4 demo").toString("base64") });
    const after = await open();
    expect(after.status).toBe(200);
    expect(after.headers.get("content-type")).toBe("application/pdf");
    expect((await after.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it("lets a web admin upload the packet too, but not a mentor", async () => {
    const admin = "tok-admin-0123456789abcdef";
    const s = makeOps({ [admin]: { id: "m-admin", status: "APPROVED", badges: ["b-webadmin"] }, [mentor]: { id: "m-mentor", status: "APPROVED", badges: ["b-mentor"] } });
    expect((await s.post({ action: "bizPacketUpload", token: mentor, name: "P.pdf", mime: "application/pdf", data: "AAAA" })).error).toBe("forbidden");
    expect((await s.post({ action: "bizPacketUpload", token: admin, name: "P.pdf", mime: "application/pdf", data: "AAAA" })).current.name).toBe("P");
  });
});

describe("the helper check", () => {
  it("tells Operations what works, and nobody else", async () => {
    const s = team();
    expect((await s.post({ action: "bizHelperCheck", token: ada })).error).toBe("forbidden");
    const answer = await s.post({ action: "bizHelperCheck", token: ops });
    expect(answer.lines).toEqual(["Helper script: version 4", "Drive folder: Test", "Email: can send 100 more today", "Website pictures: working", "Sponsorship packet: none uploaded yet"]);
  });
});
