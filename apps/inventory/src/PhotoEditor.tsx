// The photo part of an edit form, as drawn in the design: the picture in a 96 px box, with Upload, and a trash button to remove it. A new
// picture is shrunk here and sent to the team's Drive (the Files helper's `inventory` area).
import { useRef, useState } from "react";
import type { TableKey } from "@team6220/data/inventory";
import { NoPhoto } from "./icons";
import { Photo } from "./photos";
import { uploadPhoto } from "./photoUpload";
import type { InventoryData } from "./shared";

const TRASH = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;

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
    <div className="inv-photofield">
      Photo
      <div className="inv-photorow">
        <span className="inv-photobox">{imageId ? <Photo imageId={imageId} width={240} alt="" className="inv-framepic" /> : <NoPhoto size={44} />}</span>
        <span className="inv-photobtns">
          <button type="button" className="inv-btn is-small" disabled={busy} onClick={() => input.current?.click()}>{busy ? "Uploading…" : "Upload a photo"}</button>
          {imageId && <button type="button" className="inv-iconbtn is-danger" title="Remove" aria-label="Remove" disabled={busy} onClick={() => onChange("")}>{TRASH}</button>}
        </span>
        <input ref={input} type="file" accept="image/*" hidden aria-label="Choose a photo" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      </div>
      {error && <span className="inv-fieldhint" role="alert">{error}</span>}
    </div>
  );
}
