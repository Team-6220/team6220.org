/**
 * 6220 Files
 *
 * The team's general file store for the website, on the programming account. It keeps uploads in Google Drive so they don't use the website's
 * storage and are never public. The website's server (/api/ops) is the only caller: it checks who the member is, then asks this script to put a
 * file away or hand one back. Everything lives under ONE Drive folder (FILES_FOLDER). Each kind of file is an "area", a folder of its own inside it
 * (production, icarus, inventory photos, and later media for the gallery), then a folder for each person who uploads. Adding an area is a word in AREAS below and in the
 * server, not a new script. Business files stay in their own script (they send email as the business account).
 *
 * Script Properties (Project Settings > Script Properties):
 *   FILES_FOLDER   required. The ID of the Drive folder to keep everything in (the long part of its address).
 *   FILES_SECRET   required. The same value as the Wix secret TEAM_FILES_SECRET (20 or more random characters). SECRET.
 *   INVENTORY_BACKUP_SHEET   optional. The ID of a Google Sheet for the nightly inventory backup (a copy, not the old inventory Sheet). Needs a run of `authorize` again.
 *
 * Deploy as a web app: Execute as "Me", Who has access "Anyone". The address it gives goes in the Wix secret TEAM_FILES_URL.
 * Every request must carry the secret; without it this script answers { ok: false } and does nothing.
 */

/** The areas this script keeps files for. Anything else is refused. */
const AREAS = ["production", "icarus", "inventory"];

/** Opening the web address in a browser: a plain note that the script is there (it does nothing without the secret). */
function doGet() {
  return ContentService.createTextOutput("The 6220 Files helper is running.");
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
    if (call.action === "backup") return json_(backup_(call));
    if (call.action === "check") return json_(check_());
    return json_({ ok: false, error: "unknown action" });
  } catch (err) {
    // The message never holds the secret; it says what went wrong (for example a permission that was not allowed yet).
    console.error(String(err));
    return json_({ ok: false, error: String(err && err.message ? err.message : err).slice(0, 200) });
  }
}

/** The folder of an area (inside FILES_FOLDER), made if it isn't there. Says which Script Property is missing. */
function root_(area) {
  if (AREAS.indexOf(String(area)) === -1) throw new Error("unknown area");
  const id = PropertiesService.getScriptProperties().getProperty("FILES_FOLDER");
  if (!id) throw new Error("FILES_FOLDER is not set in Script Properties");
  return child_(DriveApp.getFolderById(id), String(area));
}

/** { action: "check" } -> { ok, folder, areas: { name: "what works" } }. */
function check_() {
  const out = { ok: true, areas: {} };
  try {
    out.folder = "Drive folder: " + DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty("FILES_FOLDER")).getName();
  } catch (err) { out.folder = "Drive folder: NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  AREAS.forEach(function (area) {
    try { out.areas[area] = "ok: " + root_(area).getName(); } catch (err) { out.areas[area] = "NOT working (" + String(err.message || err).slice(0, 120) + ")"; }
  });
  return out;
}

/** { action: "put", area, student, name, mime, data (base64) } -> { ok, id }. One folder for each person who uploads. */
function put_(call) {
  const folder = child_(root_(call.area), String(call.student || "Unknown"));
  const blob = Utilities.newBlob(Utilities.base64Decode(call.data), call.mime || "application/octet-stream", call.name || "file");
  return { ok: true, id: folder.createFile(blob).getId() };
}

/** { action: "get", area, id } -> { ok, mime, data (base64) } (only files inside that area's folder) */
function get_(call) {
  const file = DriveApp.getFileById(call.id);
  if (!isInside_(file, root_(call.area).getId())) return { ok: false };
  return { ok: true, mime: file.getMimeType(), data: Utilities.base64Encode(file.getBlob().getBytes()) };
}

/**
 * { action: "backup", sheets: { "Parts": { columns: [...], rows: [[...]] }, ... } } -> { ok, tabs, rows }.
 * Replaces each tab of the backup Sheet (Script Property INVENTORY_BACKUP_SHEET, the ID of a Google Sheet that is NOT the old inventory's database)
 * with the data sent: one header row, then one row for each record.
 */
function backup_(call) {
  const id = PropertiesService.getScriptProperties().getProperty("INVENTORY_BACKUP_SHEET");
  if (!id) throw new Error("INVENTORY_BACKUP_SHEET is not set in Script Properties");
  const book = SpreadsheetApp.openById(id);
  let rows = 0;
  Object.keys(call.sheets || {}).forEach(function (name) {
    const data = call.sheets[name];
    const tab = book.getSheetByName(name) || book.insertSheet(name);
    tab.clearContents();
    const values = [data.columns].concat(data.rows);
    tab.getRange(1, 1, values.length, data.columns.length).setValues(values);
    tab.setFrozenRows(1);
    rows += data.rows.length;
  });
  return { ok: true, tabs: Object.keys(call.sheets || {}).length, rows: rows };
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
