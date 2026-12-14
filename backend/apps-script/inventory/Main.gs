/**
 * Main.gs — Golden Griffins Inventory
 * ---------------------------------------------------------------------------
 * Web app entry point. Serves the interface (Index.html) and embeds the
 * current data in the page, so the app is usable as soon as it loads
 * instead of waiting for a second request.
 */

function doGet() {
  if (movedTo_()) return movedPage_(movedTo_());
  const t = HtmlService.createTemplateFromFile('Index');
  t.bootJson = bootJson_();
  return t.evaluate()
    .setTitle(APP.NAME)
    .addMetaTag('viewport', 'width=device-width, initial-scale=1, viewport-fit=cover');
}

/** Used by Index.html to pull in the other HTML files. Returns only page source, so it is safe to be public. */
function include(name) {
  if (['Styles', 'Fonts', 'Brand', 'JsCore', 'JsSearch', 'JsParts', 'JsSections', 'JsGeometry', 'JsRaw', 'JsPlanner', 'JsAudits', 'JsPacking', 'JsSettings'].indexOf(name) < 0) return '';
  return HtmlService.createHtmlOutputFromFile(name).getContent();
}

/**
 * Initial data as JSON that is safe to place inside a <script> tag.
 * If anything fails, the page falls back to loading data with apiGetAll.
 */
function bootJson_() {
  const res = apiGetAll();
  const payload = res.ok ? { ok: true, data: res.data } : { ok: false, error: res.error };
  return JSON.stringify(payload)
    .replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

// ─────────────────────────── moved to team6220.org (Dec 2026) ───────────────────────────
// team6220.org: the inventory moved to https://www.team6220.org/apps/inventory. Setting the Script Property MOVED_TO to
// that address freezes this app: the page only links to the new one, and every change is refused (withLock_ in Db.gs),
// so nobody edits this Sheet after its data was copied to the website. Delete the property to undo.

/** The new address, or '' while this app is still in use. */
function movedTo_() {
  return PropertiesService.getScriptProperties().getProperty('MOVED_TO') || '';
}

/** The page shown instead of the app once it has moved. */
function movedPage_(to) {
  const safe = String(to).replace(/[^\w:\/.\-?=&#%]/g, '');
  const html = '<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#fff;font:16px system-ui,sans-serif;text-align:center">' +
    '<div style="max-width:440px;padding:24px"><h1 style="font-size:22px">The inventory has moved</h1>' +
    '<p style="color:#c5c6cd">It now lives on the team website. Everything that was here is there, and this copy no longer saves changes.</p>' +
    '<p><a href="' + safe + '" target="_top" style="display:inline-block;padding:12px 18px;border-radius:4px;background:#ffa300;color:#000;font-weight:700;text-decoration:none">Open the inventory</a></p>' +
    '<p style="color:#8a8a96;font-size:13px">' + safe + '</p></div></body>';
  return HtmlService.createHtmlOutput(html).setTitle(APP.NAME + ' (moved)').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}
