// Pictures of inventory items. A new photo is a file in the team's Drive (the Files helper's `inventory` area), kept on the item as
// "drive:<id>". Older photos are plain Drive IDs that the page shows straight from Drive. SERVER ONLY.
import type { Ctx } from "./context";
import { apiError, type Doc } from "./env";
import { cleanFileName, drive } from "./files";

const MAX_PHOTO_BYTES = 8 * 1024 * 1024;
const PHOTO_TYPES = /\.(png|jpe?g|gif|webp)$/i;

/** { name, mime, data (base64) } -> { id: "drive:<id>" }. Team members only (the action table checks). */
export async function uploadInventoryPhoto(ctx: Ctx, body: Doc) {
  const data = typeof body.data === "string" ? body.data : "";
  if (!data || Math.floor((data.length * 3) / 4) > MAX_PHOTO_BYTES) throw apiError("bad-request", "Pick a picture up to 8 MB.");
  const name = cleanFileName(body.name);
  if (!PHOTO_TYPES.test(name)) throw apiError("bad-request", "Pick a PNG, JPG, GIF or WebP picture.");
  const stored = await drive(ctx, { action: "put", area: "inventory", student: ctx.actor.name, name, mime: String(body.mime ?? "image/jpeg"), data });
  return { id: `drive:${String(stored.id)}` };
}

/** { id: "drive:<id>" } -> { mime, data (base64) }. Anyone, so guests can see the inventory too. */
export async function getInventoryPhoto(ctx: Ctx, body: Doc) {
  const id = String(body.id ?? "");
  if (!/^drive:[\w-]{10,80}$/.test(id)) throw apiError("bad-request", "That isn't one of the team's photos.");
  const got = await drive(ctx, { action: "get", area: "inventory", id: id.slice("drive:".length) });
  return { mime: String(got.mime ?? "image/jpeg"), data: String(got.data ?? "") };
}
