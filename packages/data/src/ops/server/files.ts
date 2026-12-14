// The team's Files helper: an Apps Script on the programming account that keeps uploads in Google Drive, one folder per "area"
// (backend/apps-script/files). Production's STL and STEP files are the `production` area; task attachments are `icarus`. SERVER ONLY.
import type { Ctx } from "./context";
import { apiError } from "./env";

/** The kinds of file the helper keeps. Each is a folder of its own inside the helper's FILES_FOLDER. */
export type FileArea = "production" | "icarus" | "inventory";

export const FILE_TYPES = /\.(stl|step|stp|dxf|pdf|c2d|nc|gcode|3mf|svg|png|jpg|jpeg|gif|webp|txt|md|csv|xlsx|docx|zip)$/i;
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** The team's Files helper (an Apps Script on the programming account; Production's files are its `production` area): its address and secret are Wix secrets TEAM_FILES_URL and TEAM_FILES_SECRET. */
export async function drive(ctx: Ctx, call: Record<string, unknown>): Promise<Record<string, any>> {
  const [url, secret] = await Promise.all([ctx.env.secret("TEAM_FILES_URL"), ctx.env.secret("TEAM_FILES_SECRET")]);
  if (!url || !secret) throw apiError("bad-request", "File uploads aren't set up yet: ask a web admin to finish the Files helper (TEAM_FILES_URL and TEAM_FILES_SECRET). Pasting a link works meanwhile.");
  const response = await ctx.env.fetch(url, { method: "POST", headers: { "Content-Type": "text/plain" }, body: JSON.stringify({ secret, ...call }) });
  const answer = (await response.json().catch(() => null)) as Record<string, any> | null;
  if (!response.ok || !answer || answer.ok === false) {
    const said = typeof answer?.error === "string" ? answer.error : !response.ok ? `it answered ${response.status}` : "it sent back something unexpected";
    throw apiError("bad-request", `The file didn't go through (${said}). Try again in a minute, or ask a web admin to check the Files helper.`);
  }
  return answer;
}


/** The file name as it is kept: letters, digits and a few marks, at most 100 characters. */
export const cleanFileName = (name: unknown) => String(name ?? "file").replace(/[^\w .()-]/g, "_").slice(0, 100);
