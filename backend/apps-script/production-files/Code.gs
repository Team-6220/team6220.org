/**
 * 6220 Production Files
 *
 * Keeps the files for Production parts (STL files for prints, STEP files for the Shapeoko, toolpaths, drawings) in one Google Drive folder, so
 * they don't use the website's storage and are never public. The website's server (/api/ops) is the only caller: it checks who the member
 * is, then asks this script to put a file in the folder or to hand one back. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Production
 * This is a different script from the Business Files one, with its own folder and its own secret.
 *
 * Script Properties (Project Settings > Script Properties):
 *   FILES_SECRET     required. The same value as the Wix secret PRODUCTION_FILES_SECRET (20 or more random characters). SECRET.
 *   ROOT_FOLDER_ID   required. The ID of the Drive folder to keep the files in (the long part of its address).
 *
 * Deploy as a web app: Execute as "Me", Who has access "Anyone". The address it gives goes in the Wix secret PRODUCTION_FILES_URL.
 * Every request must carry the secret; without it this script answers { ok: false } and does nothing.
 */

/** Opening the web address in a browser: a plain note that the script is there (it does nothing without the secret). */
function doGet() {
  return ContentService.createTextOutput("The 6220 Production Files helper is running.");
}

/** Run this once from the editor (pick "authorize" and press Run, then allow what it asks for). Then deploy a new version. */
function authorize() {
  DriveApp.getRootFolder();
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
    if (call.action === "check") return json_(check_());
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    // The message never holds the secret; it says what went wrong (for example a permission that was not allowed yet).
    console.error(String(err));
    return json_({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

/** { action: "check" } -> { ok, folder } : what works, in words. */
function check_() {
  const out = { ok: true };
  try {
    out.folder = "Drive folder: " + DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID")).getName();
  } catch (err) { out.folder = "Drive folder: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  return out;
}

/** { action: "put", student, name, mime, data (base64) } -> { ok, id }. One folder for each person who uploads. */
function put_(call) {
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID"));
  const folder = child_(root, String(call.student || "Unknown"));
  const blob = Utilities.newBlob(Utilities.base64Decode(call.data), call.mime || "application/octet-stream", call.name || "file");
  return { ok: true, id: folder.createFile(blob).getId() };
}

/** { action: "get", id } -> { ok, mime, data (base64) } (only files inside the root folder) */
function get_(call) {
  const file = DriveApp.getFileById(call.id);
  if (!isInside_(file, PropertiesService.getScriptProperties().getProperty("ROOT_FOLDER_ID"))) return { ok: false };
  return { ok: true, mime: file.getMimeType(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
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

function json_(object) {
  return ContentService.createTextOutput(JSON.stringify(object)).setMimeType(ContentService.MimeType.JSON);
}
