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
  UrlFetchApp.fetch("https://www.team6220.org/");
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
    if (call.action === "check") return json_(check_());
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    // The message never holds the secret; it says what went wrong (for example a permission that was not allowed yet).
    console.error(String(err));
    return json_({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

/** { action: "check" } -> { ok, folder, mail, web } : what works, in words (used by "Check the helper" on Email templates). */
function check_() {
  const out = { ok: true };
  try {
    out.folder = "Drive folder: " + DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID")).getName();
  } catch (err) { out.folder = "Drive folder: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  try {
    out.mail = "Email: can send " + MailApp.getRemainingDailyQuota() + " more today";
  } catch (err) { out.mail = "Email: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  try {
    UrlFetchApp.fetch("https://www.team6220.org/");
    out.web = "Website pictures: working";
  } catch (err) { out.web = "Website pictures: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  return out;
}

/** { action: "put", season, student, name, mime, data (base64) } -> { ok, id } */
function put_(call) {
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID"));
  const folder = child_(child_(root, "1-2-3-100 " + String(call.season || "")), String(call.student || "Unknown"));
  const blob = Utilities.newBlob(Utilities.base64Decode(call.data), call.mime || "application/octet-stream", call.name || "file");
  const file = folder.createFile(blob);
  return { ok: true, id: file.getId() };
}

/** { action: "get", id } -> { ok, mime, data (base64) } (only files inside the root folder) */
function get_(call) {
  const file = DriveApp.getFileById(call.id);
  const rootId = PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID");
  if (!isInside_(file, rootId)) return { ok: false };
  return { ok: true, mime: file.getMimeType(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

/**
 * { action: "mail", messages: [{ to, subject, text, html }], replyTo, images } -> { ok, failed: [addresses] }
 * Sends each message from the account that owns this script, one email each (nobody sees anyone else's address).
 * images: { logo: address, wing: address } become pictures inside the emails (cid:logo and cid:wing in their HTML).
 */
function mail_(call) {
  const messages = call.messages || [];
  const base = { replyTo: call.replyTo || undefined, name: "Los Al Robotics" };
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
      GmailApp.sendEmail(message.to, message.subject || "", message.text || "", options);
    } catch (err) {
      failed.push(String(message.to || ""));
    }
  });
  return { ok: true, failed: failed };
}

/** A picture from the website, kept for a few hours so a batch of emails doesn't fetch it again each time. Only the team's own site. */
function picture_(address, name) {
  if (address.indexOf("https://www.team6220.org/") !== 0) throw new Error("Only pictures from the team's website");
  const cache = CacheService.getScriptCache();
  const kept = cache.get("pic:" + address);
  if (kept) return Utilities.newBlob(Utilities.base64Decode(kept), "image/png", name + ".png");
  const blob = UrlFetchApp.fetch(address).getBlob().setName(name + ".png");
  const text = Utilities.base64Encode(blob.getBytes());
  if (text.length < 95000) cache.put("pic:" + address, text, 21600);
  return blob;
}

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
