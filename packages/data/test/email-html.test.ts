// How a sponsor email looks (business/emailHtml.ts): paragraphs, links that work, and the signature with the logo and wing.
import { describe, expect, it } from "vitest";
import { ATTACHED_IMAGES, WEB_IMAGES, emailHtml } from "../src/business/emailHtml";
import { composeEmail, templatesWithStarters } from "../src/business/fundraising";

const letter = [
  "Dear Mr. Adams,",
  "We would be happy to answer questions at our lead mentor's email (mentor@example.com), or by phone (657 222-6220).",
  "For more information, please see the attached sponsorship packet (in PDF format) or visit https://www.team6220.org/ today.",
  "Sincerely,\nHoss Harman - Operations\nLos Al Robotics / Golden Griffins / FRC Team 6220\nteam6220.org / (657) 222-6220",
];

describe("emailHtml", () => {
  const html = emailHtml(letter);

  it("keeps the words as written and turns web addresses, emails and phone numbers into links", () => {
    expect(html).toContain('<a href="mailto:mentor@example.com"');
    expect(html).toContain('<a href="tel:+16572226220"');
    expect(html).toContain('<a href="https://www.team6220.org/"');
    expect(html).toContain('<a href="https://team6220.org"'); // the bare site name in the signature
    expect(html.replace(/<[^>]+>/g, "")).toContain("Dear Mr. Adams,");
    expect(html.replace(/<[^>]+>/g, "")).toContain("(657) 222-6220".replace("(657) ", "")); // the number is still there
  });

  it("puts the closing in its own line and the signature in a table with the logo and the wing", () => {
    expect(html).toContain("<p style=\"margin:0 0 14px 0;\">Sincerely,</p>");
    expect(html).toContain('<img src="cid:logo"');
    expect(html).toContain('<img src="cid:wing"');
    expect(html).toContain("<b>Los Al Robotics / Golden Griffins / FRC Team 6220</b>");
    expect(html.indexOf("Sincerely,")).toBeLessThan(html.indexOf("<table"));
  });

  it("bolds the phrase the letters have always had in bold, and only it", () => {
    expect(html).toContain("<b>attached sponsorship packet (in PDF format)</b>");
    expect((html.match(/<b>/g) ?? []).length).toBe(3); // the phrase, the team line, and the site and phone line
  });

  it("uses web addresses for the pictures when pasted into Gmail, and escapes anything typed", () => {
    expect(emailHtml(["Hi <b>you</b> & \"co\"", "Sincerely,\nMe"], WEB_IMAGES)).toContain('src="https://www.team6220.org/assets/shared/logos/6220LogoGold.png"');
    const risky = emailHtml(["Hi <script>alert(1)</script> & co"], ATTACHED_IMAGES);
    expect(risky).not.toContain("<script>");
    expect(risky).toContain("&lt;script&gt;");
    expect(risky).not.toContain("<table"); // no closing, so no signature
  });

  it("does the same for every template", () => {
    for (const template of templatesWithStarters([])) {
      const email = composeEmail(template, { sponsor: { company: "Example", amount: "500", support: "Sponsorship (money)", tier: "Eagle" }, contactName: "Mr. Adams", yourName: "Hoss", month: "December", why: "They fit us.", about: "Come see it.", highlights: "Good month.", events: "Scrimmage.", event: { title: "Scrimmage", date: "Saturday", place: "Gym" } });
      const page = emailHtml(email.paragraphs);
      expect(page, template.name).toContain('cid:logo');
      expect(page, template.name).not.toMatch(/\[[A-Z][^\]]*\]/); // nothing is left in brackets, except the optional [Local?] in a subject
    }
    expect(composeEmail(templatesWithStarters([])[4], { sponsor: { company: "X", amount: "1", support: "Sponsorship (money)", tier: "Eagle" }, contactName: "A", yourName: "B" }).paragraphs.join(" ")).toContain("As an Eagle sponsor");
  });
});
