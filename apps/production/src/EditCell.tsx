// A table cell you click to edit (Requests, Print queue). Saves when you press Enter or leave the cell; Esc puts it back.
import { useState } from "react";

export function EditCell({ value, onSave, disabled, number, hint }: { value: string | number; onSave?: (value: string) => unknown; disabled?: boolean; number?: boolean; hint?: string }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(String(value));
  if (disabled) return <span>{value}</span>;
  if (!editing) {
    return (
      <button type="button" className="prod__cell" title={hint ?? "Click to edit"} onClick={() => { setText(String(value)); setEditing(true); }}>
        {String(value) || <span className="k-hint">—</span>}
      </button>
    );
  }
  const done = (save: boolean) => {
    setEditing(false);
    if (save && text.trim() !== String(value)) void onSave?.(text.trim());
  };
  return (
    <input
      className="k-input prod__cell-input"
      autoFocus
      inputMode={number ? "numeric" : undefined}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => done(true)}
      onKeyDown={(e) => {
        if (e.key === "Enter") done(true);
        if (e.key === "Escape") done(false);
      }}
    />
  );
}
