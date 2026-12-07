// The photo part of an edit form: the picture now, and how to change it. A new picture is shrunk here and sent to the team's Drive
// (the Files helper's `inventory` area). The old picture stays in Drive; the item just stops pointing at it.
import { useRef, useState } from "react";
import { Btn } from "@team6220/ui";
import type { TableKey } from "@team6220/data/inventory";
import { Photo } from "./photos";
import { uploadPhoto } from "./photoUpload";
import type { InventoryData } from "./shared";

export function PhotoEditor({ imageId, onChange }: { data: InventoryData; table: TableKey; id?: string; imageId: string; onChange: (id: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function pick(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError("");
    try { onChange(await uploadPhoto(file)); } catch (err) { setError(err instanceof Error ? err.message : "That didn't upload."); }
    setBusy(false);
  }

  return (
    <div className="inv-photo-edit k-stack">
      {imageId ? <Photo imageId={imageId} width={240} alt="" height={120} /> : <div className="inv-photo is-empty">No photo yet</div>}
      <div className="k-row">
        <Btn disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : imageId ? "Replace photo" : "Upload a photo"}</Btn>
        {imageId && <Btn disabled={busy} onClick={() => onChange("")}>Remove</Btn>}
        <input ref={input} type="file" accept="image/*" hidden aria-label="Choose a photo" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {error && <span className="k-hint" role="alert">{error}</span>}
    </div>
  );
}
