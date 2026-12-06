// A file kept in the team's Google Drive: paste its link (uploading from the site comes with the Drive helper).
import type { FileLink } from "@team6220/data";
import { Field } from "@team6220/ui";

export function FileField({ label, kind, file, onChange }: { label: string; kind: "stl" | "step"; file: FileLink | null; onChange: (file: FileLink | null) => void }) {
  const ext = kind.toUpperCase();
  return (
    <Field label={label} hint={`Paste the Google Drive link to the ${ext} file, so whoever makes it can open it.`} wide>
      <input
        className="k-input"
        placeholder="drive.google.com/…"
        value={file?.url ?? ""}
        onChange={(e) => onChange(e.target.value.trim() ? { name: file?.name || `${ext} file`, url: e.target.value.trim() } : null)}
      />
    </Field>
  );
}
