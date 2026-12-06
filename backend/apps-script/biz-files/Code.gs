/**
 * 6220 Business Files
 *
 * Keeps the files students send for 1-2-3-100 (restaurant flyers, proofs, grant applications) in one Google Drive folder, so they
 * don't use the website's storage and are never public. The website's server (/api/ops) is the only caller: it checks who the student
 * is, then asks this script to put a file in the folder or to hand one back. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Business
 *
 * Script Properties (Project Settings > Script Properties):
 *   FILES_SECRET     required. The same value as the Wix secret BIZ_FILES_SECRET (20 or more random characters). SECRET.
 *   ROOT_FOLDER_ID   required. The ID of the Drive folder to keep everything in (the long part of its address).
 *   PRODUCTION_FOLDER_ID   for Production's STL and STEP files: the ID of a separate Drive folder (not inside the Business one). Without it, Production uploads are refused.
 *
 * It also sends the sponsor emails Operations clicks Send on, one at a time, from whichever account owns this script (business@team6220.org),
 * with replies going to operations@. Nothing is sent unless a request carries the secret.
 *
 * Deploy as a web app: Execute as "Me", Who has access "Anyone". The address it gives goes in the Wix secret BIZ_FILES_URL.
 * Every request must carry the secret; without it this script answers { ok: false } and does nothing.
 */

/** Opening the web address in a browser: a plain note that the script is there (it does nothing without the secret). */
function doGet() {
  return ContentService.createTextOutput("The 6220 Business Files helper is running.");
}

/**
 * Run this once from the editor (pick "authorize" and press Run, then allow everything it asks for). It touches Drive, email and
 * web requests, so Google asks for every permission the script needs. After that, deploy a new version (Deploy > Manage deployments > edit > New version).
 */
function authorize() {
  DriveApp.getRootFolder();
  MailApp.getRemainingDailyQuota();
  Logger.log("All permissions are granted.");
}

function doPost(e) {
  try {
    const call = JSON.parse(e.postData.contents);
    const secret = PropertiesService.getScriptProperties().getProperty("FILES_SECRET");
    if (!secret) return json_({ ok: false, error: "FILES_SECRET is not set in Script Properties" });
    if (call.secret !== secret) return json_({ ok: false, error: "the secret does not match FILES_SECRET" });
    if (call.action === "put") return json_(put_(call));
    if (call.action === "get") return json_(get_(call));
    if (call.action === "mail") return json_(mail_(call));
    if (call.action === "check") return json_(check_(call));
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    // The message never holds the secret; it says what went wrong (for example a permission that was not allowed yet).
    console.error(String(err));
    return json_({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

/** { action: "check" } -> { ok, folder, mail, web } : what works, in words (used by "Check the helper" on Email templates). */
/** Goes up when the script gains something the website needs (3: attachments and CC). The website refuses to send a pitch to an older script. */
const HELPER_VERSION = 4; // keep the same as HELPER_VERSION in packages/data/src/business/emailHtml.ts

function check_(call) {
  const out = { ok: true, version: HELPER_VERSION };
  try {
    out.folder = "Drive folder: " + DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID")).getName();
  } catch (err) { out.folder = "Drive folder: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  try {
    const productionId = PropertiesService.getScriptProperties().getProperty("PRODUCTION_FOLDER_ID");
    out.production = productionId ? "Production files folder: " + DriveApp.getFolderById(productionId).getName() : "Production files folder: not set (add PRODUCTION_FOLDER_ID in Script Properties)";
  } catch (err) { out.production = "Production files folder: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  try {
    out.mail = "Email: can send " + MailApp.getRemainingDailyQuota() + " more today";
  } catch (err) { out.mail = "Email: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  try {
    picture_("", "logo");
    out.web = "Logo picture: working";
  } catch (err) { out.web = "Logo picture: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  if (call && call.fileId) {
    try {
      const file = DriveApp.getFileById(String(call.fileId));
      const inside = isInside_(file, PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID"));
      out.packet = "Sponsorship packet: " + file.getName() + " (" + Math.round(file.getSize() / 1024) + " KB)" + (inside ? " is in the team's folder and can be attached" : " is NOT inside the team's folder, so it can't be attached");
    } catch (err) { out.packet = "Sponsorship packet: NOT readable (" + String(err.message || err).slice(0, 120) + ")"; }
  }
  return out;
}

/** { action: "put", season (or area: "production"), student, name, mime, data (base64) } -> { ok, id } */
function put_(call) {
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID"));
  // Production's STL and STEP files go in their own Drive folder (PRODUCTION_FOLDER_ID), not the Business one.
  let top;
  if (call.area === "production") {
    const productionId = PropertiesService.getScriptProperties().getProperty("PRODUCTION_FOLDER_ID");
    if (!productionId) throw new Error("PRODUCTION_FOLDER_ID is not set in Script Properties");
    top = DriveApp.getFolderById(productionId);
  } else {
    top = child_(root, "1-2-3-100 " + String(call.season || ""));
  }
  const folder = child_(top, String(call.student || "Unknown"));
  const blob = Utilities.newBlob(Utilities.base64Decode(call.data), call.mime || "application/octet-stream", call.name || "file");
  const file = folder.createFile(blob);
  return { ok: true, id: file.getId() };
}

/** { action: "get", id } -> { ok, mime, data (base64) } (only files inside the root folder) */
function get_(call) {
  const file = DriveApp.getFileById(call.id);
  const props = PropertiesService.getScriptProperties();
  // Business files, or Production's files (their own folder): nothing else in the Drive can be read through here.
  if (!isInside_(file, props.getProperty("ROOT_FOLDER_ID")) && !(props.getProperty("PRODUCTION_FOLDER_ID") && isInside_(file, props.getProperty("PRODUCTION_FOLDER_ID")))) return { ok: false };
  return { ok: true, mime: file.getMimeType(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

/**
 * { action: "mail", messages: [{ to, subject, text, html }], replyTo, images } -> { ok, failed: [addresses] }
 * Sends each message from the account that owns this script, one email each (nobody sees anyone else's address).
 * images: { logo: ... } puts the team logo inside the emails (cid:logo in their HTML). The picture itself is kept in this script.
 */
function mail_(call) {
  const messages = call.messages || [];
  const base = { replyTo: call.replyTo || undefined, name: "Los Al Robotics" };
  if (call.cc) base.cc = String(call.cc);
  if (call.attachmentIds) {
    // Files kept in the Drive folder (for example the sponsorship packet), attached to every message in this call.
    const rootId = PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID");
    base.attachments = call.attachmentIds.map(function (id) {
      const file = DriveApp.getFileById(String(id));
      if (!isInside_(file, rootId)) throw new Error("That file is not in the team's folder");
      return file.getBlob();
    });
  }
  if (call.images) {
    base.inlineImages = {};
    Object.keys(call.images).forEach(function (name) {
      base.inlineImages[name] = picture_(String(call.images[name]), name);
    });
  }
  const failed = [];
  messages.forEach(function (message) {
    try {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(message.to || ""))) throw new Error("not an address");
      const options = Object.assign({}, base, { htmlBody: message.html || undefined });
      if (base.attachments && base.inlineImages) sendWithFile_(message, call, base);
      else GmailApp.sendEmail(message.to, message.subject || "", message.text || "", options);
    } catch (err) {
      failed.push(String(message.to || ""));
    }
  });
  return { ok: true, failed: failed, attached: base.attachments ? base.attachments.length : 0 };
}

/**
 * An email with both the logo inside it and a file attached. GmailApp mixes the two up (the logo turns into a second attachment and
 * the picture in the email breaks), so this builds the message itself: text and HTML, with the logo tied to the HTML, and the file beside it.
 * Needs the Gmail service (appsscript.json). If that isn't available the plain way is used, which attaches the file but can break the logo.
 */
function sendWithFile_(message, call, base) {
  try {
    const wrap = function (blob) { return Utilities.base64Encode(blob.getBytes()).replace(/(.{76})/g, "$1\r\n"); };
    const text = function (value) { return Utilities.base64Encode(Utilities.newBlob(String(value), "text/plain").getBytes()).replace(/(.{76})/g, "$1\r\n"); };
    const header = function (value) { return "=?UTF-8?B?" + Utilities.base64Encode(Utilities.newBlob(String(value)).getBytes()) + "?="; };
    const id = Utilities.getUuid();
    const mixed = "mixed_" + id, related = "related_" + id, alt = "alt_" + id;
    const lines = ["To: " + message.to];
    if (call.cc) lines.push("Cc: " + call.cc);
    if (call.replyTo) lines.push("Reply-To: " + call.replyTo);
    lines.push(
      "From: " + header(base.name) + " <" + Session.getEffectiveUser().getEmail() + ">",
      "Subject: " + header(message.subject || ""),
      "MIME-Version: 1.0",
      "Content-Type: multipart/mixed; boundary=\"" + mixed + "\"", "",
      "--" + mixed,
      "Content-Type: multipart/related; boundary=\"" + related + "\"", "",
      "--" + related,
      "Content-Type: multipart/alternative; boundary=\"" + alt + "\"", "",
      "--" + alt, "Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", text(message.text || ""),
      "--" + alt, "Content-Type: text/html; charset=UTF-8", "Content-Transfer-Encoding: base64", "", text(message.html || ""),
      "--" + alt + "--"
    );
    Object.keys(base.inlineImages).forEach(function (name) {
      const blob = base.inlineImages[name];
      lines.push("--" + related, "Content-Type: " + blob.getContentType() + "; name=\"" + name + ".png\"", "Content-Transfer-Encoding: base64",
        "Content-ID: <" + name + ">", "Content-Disposition: inline; filename=\"" + name + ".png\"", "", wrap(blob));
    });
    lines.push("--" + related + "--");
    base.attachments.forEach(function (blob) {
      lines.push("--" + mixed, "Content-Type: " + blob.getContentType() + "; name=\"" + header(blob.getName()) + "\"", "Content-Transfer-Encoding: base64",
        "Content-Disposition: attachment; filename=\"" + header(blob.getName()) + "\"", "", wrap(blob));
    });
    lines.push("--" + mixed + "--");
    const raw = Utilities.base64EncodeWebSafe(Utilities.newBlob(lines.join("\r\n")).getBytes());
    Gmail.Users.Messages.send({ raw: raw }, "me");
  } catch (err) {
    GmailApp.sendEmail(message.to, message.subject || "", message.text || "", Object.assign({}, base, { htmlBody: message.html || undefined }));
  }
}

/** A picture from the website, kept for a few hours so a batch of emails doesn't fetch it again each time. Only the team's own site. */
function picture_(address, name) {
  // The logo is kept inside this script, so an email never depends on fetching it from the website (which can be refused or slow).
  if (name !== "logo") throw new Error("Only the logo can be put in an email");
  return Utilities.newBlob(Utilities.base64Decode(LOGO_PNG_BASE64), "image/png", "logo.png");
}

/** The team logo with its wings (black, transparent background), 620 x 230. */
const LOGO_PNG_BASE64 = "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";

/** The folder called `name` inside `parent`, made if it isn't there. */
function child_(parent, name) {
  const found = parent.getFoldersByName(name);
  return found.hasNext() ? found.next() : parent.createFolder(name);
}

/** Whether the file is somewhere under the root folder, so a made-up ID can't read anything else in the Drive. */
function isInside_(file, rootId) {
  let parents = file.getParents();
  while (parents.hasNext()) {
    const parent = parents.next();
    if (parent.getId() === rootId) return true;
    if (isInside_(parent, rootId)) return true;
  }
  return false;
}

function json_(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}
