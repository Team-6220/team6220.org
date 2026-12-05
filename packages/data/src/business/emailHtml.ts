// How a sponsor email looks: the message's paragraphs, links that work, and the signature with the team's logo and wing.
// One function makes the HTML for every email (pitches, follow-ups, invitations, thank-yous, updates, and the test sends), so
// they all look the same. The words come only from the template: this adds the look, never any text.
// Browser-safe and pure: used by the server (to send) and the apps (to preview and to "Copy with formatting").

/** The team's logo and wing, as served by the website. */
export const LOGO_URL = "https://www.team6220.org/assets/shared/logos/6220LogoGold.png";
export const WING_URL = "https://www.team6220.org/assets/shared/logos/6220GriffinWingGold.png";

/** Where the two pictures come from: web addresses (to paste into Gmail) or "cid:" names (attached inside a sent email). */
export interface EmailImages {
  logo: string;
  wing: string;
}
export const WEB_IMAGES: EmailImages = { logo: LOGO_URL, wing: WING_URL };
export const ATTACHED_IMAGES: EmailImages = { logo: "cid:logo", wing: "cid:wing" };

const FONT = "Arial, Helvetica, sans-serif";
const INK = "#222222";
const LINK = "#1155cc";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What gets picked out of the text: web addresses, email addresses, phone numbers, and the team's own site name. */
const LINKABLE = /(https?:\/\/[^\s<]*[^\s<.,;:!?)\]])|([\w.+-]+@[\w-]+\.[\w.-]*[A-Za-z])|(\(?\d{3}\)?[ .-]\d{3}-\d{4})|(\bteam6220\.org\b)/g;
/** Phrases the letters have always had in bold. */
const BOLD = [/attached sponsorship packet \(in PDF format\)/];

function links(text: string, bold = false): string {
  const wrap = (html: string) => (bold ? `<b>${html}</b>` : html);
  let out = "";
  let last = 0;
  for (const m of text.matchAll(LINKABLE)) {
    out += escape(text.slice(last, m.index));
    const whole = m[0];
    const href = m[1] ? whole : m[2] ? `mailto:${whole}` : m[3] ? `tel:+1${whole.replace(/\D/g, "")}` : `https://${whole}`;
    out += wrap(`<a href="${escape(href)}" style="color:${LINK};">${escape(whole)}</a>`);
    last = (m.index ?? 0) + whole.length;
  }
  return out + escape(text.slice(last));
}

/** One line of a paragraph, with its bold phrases and links. */
function line(text: string, bold = false): string {
  if (bold) return `<b>${links(text, true).replace(/<\/?b>/g, "")}</b>`.replace(/<b>(<a [^>]*>)/g, "$1").replace(/(<\/a>)<\/b>/g, "$1");
  const parts: string[] = [];
  let rest = text;
  for (const pattern of BOLD) {
    const found = rest.match(pattern);
    if (!found || found.index === undefined) continue;
    parts.push(links(rest.slice(0, found.index)), `<b>${escape(found[0])}</b>`);
    rest = rest.slice(found.index + found[0].length);
  }
  return parts.join("") + links(rest);
}

const paragraph = (lines: string[]) => `<p style="margin:0 0 14px 0;">${lines.map((l) => line(l)).join("<br>")}</p>`;

/** A closing like "Sincerely," starts the signature. */
const CLOSING = /^(sincerely|best regards|with gratitude|warm regards|regards|thank you),?$/i;
/** The line naming the team is always bold: "Los Al Robotics / Golden Griffins / FRC Team 6220". */
const TEAM_LINE = /^Los Al Robotics\b.*Team 6220$/;

/** The signature: the logo and wing, then the template's own lines under the closing. */
function signature(lines: string[], images: EmailImages): string {
  const text = lines
    .map((l) => (TEAM_LINE.test(l) || /^team6220\.org\b/.test(l) ? `<b>${links(l, false).replace(/<a /g, '<a ')}</b>` : links(l)))
    .join("<br>");
  return `<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:6px 0 0 0;border-collapse:collapse;"><tr>`
    + `<td style="padding:0 12px 0 0;vertical-align:middle;"><img src="${escape(images.logo)}" width="56" height="56" alt="Los Al Robotics, Team 6220" style="display:block;border:0;width:56px;height:56px;"></td>`
    + `<td style="padding:0 16px 0 0;vertical-align:middle;"><img src="${escape(images.wing)}" width="48" height="42" alt="" style="display:block;border:0;width:48px;height:42px;"></td>`
    + `<td style="vertical-align:middle;font-family:${FONT};font-size:14px;line-height:1.45;color:${INK};">${text}</td>`
    + `</tr></table>`;
}

/** The whole email as HTML. `paragraphs` are the template's paragraphs (each may have several lines). */
export function emailHtml(paragraphs: string[], images: EmailImages = ATTACHED_IMAGES): string {
  const split = paragraphs.length - 1 >= 0 && CLOSING.test(paragraphs[paragraphs.length - 1].split("\n")[0].trim()) ? paragraphs.length - 1 : -1;
  const body = (split < 0 ? paragraphs : paragraphs.slice(0, split)).map((p) => paragraph(p.split("\n")));
  let tail = "";
  if (split >= 0) {
    const [closing, ...rest] = paragraphs[split].split("\n");
    tail = paragraph([closing]) + (rest.length ? signature(rest, images) : "");
  }
  return `<div style="font-family:${FONT};font-size:14px;line-height:1.55;color:${INK};max-width:680px;">${body.join("")}${tail}</div>`;
}
