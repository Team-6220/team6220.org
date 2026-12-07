// Sending a picture to the team's Drive (the Files helper's `inventory` area) and getting one back to show.
import { ops } from "@team6220/data";

const MAX_SIDE = 1600;

/** The picture shrunk to at most 1600 px on its long side, as a JPEG (phone photos are many megabytes). */
async function shrink(file: File): Promise<{ data: string; name: string }> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const data = canvas.toDataURL("image/jpeg", 0.85).split(",")[1] ?? "";
  return { data, name: `${file.name.replace(/\.[^.]+$/, "") || "photo"}.jpg` };
}

/** Uploads a picture and returns what the item keeps as its `imageId` ("drive:<id>"). */
export async function uploadPhoto(file: File): Promise<string> {
  if (!file.type.startsWith("image/")) throw new Error("Pick a picture (PNG, JPG, GIF or WebP).");
  const { data, name } = await shrink(file).catch(() => { throw new Error("We couldn't read that picture."); });
  return (await ops.callOps<{ id: string }>("uploadInventoryPhoto", { name, mime: "image/jpeg", data })).id;
}

const cache = new Map<string, Promise<string>>();

/** A picture kept in Drive by the site ("drive:<id>"), as an address the page can show. Fetched once per page. */
export function photoUrl(imageId: string): Promise<string> {
  let url = cache.get(imageId);
  if (!url) {
    url = ops.callOps<{ mime: string; data: string }>("getInventoryPhoto", { id: imageId }).then((got) => {
      const bytes = Uint8Array.from(atob(got.data), (c) => c.charCodeAt(0));
      return URL.createObjectURL(new Blob([bytes], { type: got.mime }));
    });
    url.catch(() => cache.delete(imageId));
    cache.set(imageId, url);
  }
  return url;
}
