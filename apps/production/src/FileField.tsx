// A file for a part (STL for a print, STEP for the Shapeoko, a toolpath): drop it on the box or click to choose and it goes to
// the team's Google Drive, like the other upload boxes in the apps. "Paste a link instead" is there for a file that already lives somewhere.
import { useRef, useState } from "react";
import { production, type FileLink } from "@team6220/data";
import { Btn, Icon } from "@team6220/ui";

const ACCEPT = { stl: ".stl,.3mf", step: ".step,.stp", drawing: ".step,.stp,.dxf,.pdf", toolpath: ".c2d,.nc,.gcode,.tap,.dxf" };
const NAMES = { stl: "STL", step: "STEP", drawing: "drawing or STEP", toolpath: "toolpath" };

export function FileField({ label, kind, file, onChange }: { label: string; kind: keyof typeof ACCEPT; file: FileLink | null; onChange: (file: FileLink | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [link, setLink] = useState(false);
  const what = NAMES[kind];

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

  return (
    <div className="prod__drop-field k-field--wide">
      <span className="prod__drop-label">{label}</span>
      {file ? (
        <div className="prod__drop prod__drop--done">
          <Icon name="upload" inline />
          <span><strong>{file.name}</strong> <span className="k-hint">{production.isDriveFile(file) ? "uploaded to Drive" : "link"}</span></span>
          <Btn small onClick={() => onChange(null)}>Remove</Btn>
        </div>
      ) : (
        <div
          className={`prod__drop${over ? " is-over" : ""}`}
          onDragOver={(e) => { e.preventDefault(); if (!busy) setOver(true); }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => { e.preventDefault(); setOver(false); if (!busy) void pick(e.dataTransfer.files[0]); }}
        >
          <button type="button" disabled={busy} onClick={() => input.current?.click()}>
            <Icon name="upload" inline />
            <span>{busy ? "Uploading…" : `Drop the ${what} file here, or click to choose`}</span>
          </button>
          <input ref={input} type="file" hidden accept={ACCEPT[kind]} aria-label={`Upload the ${what} file`} onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
        </div>
      )}
      {!file && (link ? (
        <input className="k-input" autoFocus placeholder="Paste a drive.google.com link" aria-label={`${what} file link`} onChange={(e) => onChange(e.target.value.trim() ? { name: `${what} file`, url: e.target.value.trim() } : null)} />
      ) : (
        <button type="button" className="prod__link-switch" onClick={() => setLink(true)}>Paste a link instead</button>
      ))}
      {error && <span className="k-hint" role="alert">{error}</span>}
    </div>
  );
}
