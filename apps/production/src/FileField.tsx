// A file for a part (STL for a print, STEP for the Shapeoko): upload it here and it goes to the team's Google Drive,
// or paste a link to one that is already there.
import { useState } from "react";
import { production, type FileLink } from "@team6220/data";
import { Btn, Field } from "@team6220/ui";

const ACCEPT = { stl: ".stl,.3mf", step: ".step,.stp" };

export function FileField({ label, kind, file, onChange }: { label: string; kind: "stl" | "step"; file: FileLink | null; onChange: (file: FileLink | null) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ext = kind.toUpperCase();
  async function pick(chosen: File | undefined) {
    if (!chosen) return;
    setBusy(true);
    setError("");
    try {
      onChange(await production.uploadFile(chosen));
    } catch (err) {
      setError(err instanceof Error ? err.message : "That didn't upload.");
    }
    setBusy(false);
  }
  const kept = file && production.isDriveFile(file);
  return (
    <Field label={label} hint={`Upload the ${ext} file (it is kept in the team's Google Drive), or paste a link to it.`} wide>
      {kept ? (
        <span className="prod__file"><strong>{file.name}</strong> <Btn small onClick={() => onChange(null)}>Remove</Btn></span>
      ) : (
        <span className="prod__file">
          <input className="k-input" type="file" accept={ACCEPT[kind]} aria-label={`Upload the ${ext} file`} disabled={busy} onChange={(e) => void pick(e.target.files?.[0])} />
          <input
            className="k-input"
            placeholder="or paste a drive.google.com link"
            aria-label={`${ext} file link`}
            value={file?.url ?? ""}
            onChange={(e) => onChange(e.target.value.trim() ? { name: file?.name || `${ext} file`, url: e.target.value.trim() } : null)}
          />
        </span>
      )}
      {busy && <span className="k-hint" role="status">Uploading…</span>}
      {error && <span className="k-hint" role="alert">{error}</span>}
    </Field>
  );
}
