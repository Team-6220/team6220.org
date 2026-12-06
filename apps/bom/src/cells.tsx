// The boxes a person types into on the order page: an item name that suggests old items (Tab takes the suggestion), a link
// that shows without https://www. and clips when long, and dollar and quantity boxes. Every box saves when you leave it, and
// Enter moves down a row like a spreadsheet (a new row appears under the last one).
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { bom } from "@team6220/data";

/** Which box this is: the vendor box, the row, and the column. Used to move between boxes with Enter and the arrow keys. */
export interface CellAt { box: string; row: number; col: string }
const cellKey = (at: CellAt) => `${at.box}:${at.row}:${at.col}`;

/** Puts the cursor in another box of the grid; true when there was one. */
export function focusCell(at: CellAt): boolean {
  const next = document.querySelector<HTMLInputElement>(`[data-cell="${CSS.escape(cellKey(at))}"]`);
  next?.focus();
  next?.select?.();
  return !!next;
}

/** Enter (or ↑ ↓) goes to the same column of the next (or previous) row; past the last row it asks for a new one. */
function moveKeys(e: KeyboardEvent<HTMLInputElement>, at: CellAt, commit: () => void, addBelow?: () => void, across?: string) {
  // In the row for a new item, Enter goes to the next box in the row instead (the last box saves the item).
  if (across && e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    commit();
    focusCell({ ...at, col: across });
    return;
  }
  const down = e.key === "Enter" && !e.shiftKey ? 1 : e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" || (e.key === "Enter" && e.shiftKey) ? -1 : 0;
  if (!down) return;
  e.preventDefault();
  commit();
  if (!focusCell({ ...at, row: at.row + down }) && down === 1 && e.key === "Enter") addBelow?.();
}

interface Common {
  at: CellAt;
  disabled?: boolean;
  label: string;
  /** Called to add a new row under this one when Enter is pressed in the last row. */
  addBelow?: () => void;
  /** Enter goes to this box of the same row (the new-item row) instead of down a row. */
  across?: string;
}

/** An item name. While typing, old items that match are listed; Tab takes the highlighted one (the first, if none is). */
export function NameInput({ value, onChange, onCommit, onPick, suggestions, at, disabled, label, addBelow, across, autoFocus }: Common & {
  value: string;
  onChange: (v: string) => void;
  onCommit: () => void;
  /** An old item was taken: fill in what it knew (link, cost). */
  onPick: (s: bom.ItemSuggestion) => void;
  suggestions: bom.ItemSuggestion[];
  autoFocus?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [at_, setAt] = useState(0);
  const matches = open ? bom.matchSuggestions(suggestions, value) : [];
  const pick = (s: bom.ItemSuggestion) => {
    onChange(s.name);
    onPick(s);
    setOpen(false);
  };
  return (
    <div className="bo-suggest">
      <input
        className="bo-in" value={value} aria-label={label} disabled={disabled} autoFocus={autoFocus} data-cell={cellKey(at)}
        autoComplete="off" spellCheck={false} aria-autocomplete="list" aria-expanded={matches.length > 0}
        onChange={(e) => { onChange(e.target.value); setOpen(true); setAt(0); }}
        onFocus={() => setOpen(true)}
        onBlur={() => { setOpen(false); onCommit(); }}
        onKeyDown={(e) => {
          // Tab takes the suggestion and goes on to the next box, like Tab in a spreadsheet.
          if (matches.length && e.key === "Tab" && !e.shiftKey) { e.preventDefault(); pick(matches[Math.min(at_, matches.length - 1)]); setTimeout(() => focusCell({ ...at, col: "link" }), 0); return; }
          if (matches.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setAt((a) => (a + (e.key === "ArrowDown" ? 1 : matches.length - 1)) % matches.length); return; }
          if (e.key === "Escape") { setOpen(false); return; }
          if (matches.length && e.key === "Enter" && at_ > 0) { e.preventDefault(); pick(matches[at_]); return; }
          moveKeys(e, at, onCommit, addBelow, across);
        }}
      />
      {matches.length > 0 && (
        <ul className="bo-suggest-list" role="listbox">
          {matches.map((s, i) => (
            <li key={s.name} role="option" aria-selected={i === at_} className={i === at_ ? "is-on" : ""} onMouseDown={(e) => { e.preventDefault(); pick(s); }}>
              <span>{s.name}</span>
              <small>{s.vendor ? `${s.vendor} · ` : ""}{bom.formatMoney(s.unitCost)}{i === at_ ? " · Tab" : ""}</small>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A link. Shown without https://www. and clipped when long; click into it to see and change the whole thing. */
export function LinkInput({ value, onChange, onCommit, at, disabled, label, addBelow, across }: Common & { value: string; onChange: (v: string) => void; onCommit: () => void }) {
  const [focused, setFocused] = useState(false);
  const full = bom.fullLink(value);
  return (
    <span className="bo-link">
      <input
        className="bo-in bo-in--link" aria-label={label} disabled={disabled} data-cell={cellKey(at)} placeholder="Link" spellCheck={false}
        value={focused ? value : bom.shortLink(value)} title={full}
        onFocus={() => setFocused(true)}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => { setFocused(false); onCommit(); }}
        onKeyDown={(e) => moveKeys(e, at, onCommit, addBelow, across)}
      />
      {full && <a className="bo-open" tabIndex={-1} href={full} target="_blank" rel="noreferrer" aria-label={`Open ${label}`} title="Open in a new tab">↗</a>}
    </span>
  );
}

/** A dollar amount or a count. Saves when you leave the box or press Enter; text that isn't a number goes back to what it was. */
export function NumberInput({ value, onCommit, at, disabled, label, money, addBelow, across, wide }: Common & { value: number; onCommit: (n: number) => void; money?: boolean; wide?: boolean }) {
  const shown = money ? value.toFixed(2) : String(value);
  const [text, setText] = useState(shown);
  const last = useRef(shown);
  useEffect(() => { setText(shown); last.current = shown; }, [shown]);
  const commit = () => {
    const n = Number(text.replace(/[$,\s]/g, ""));
    const ok = Number.isFinite(n) && n >= 0 && (money || (Number.isInteger(n) && n >= 1));
    if (!ok) { setText(last.current); return; }
    const next = money ? Math.round(n * 100) / 100 : n;
    setText(money ? next.toFixed(2) : String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <span className={money ? "bo-money" : "bo-count"}>
      {money && <i aria-hidden="true">$</i>}
      <input
        className={wide ? "bo-in bo-in--wide" : "bo-in"} inputMode={money ? "decimal" : "numeric"} aria-label={label} disabled={disabled}
        data-cell={cellKey(at)} value={text}
        onFocus={(e) => e.target.select()}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => moveKeys(e, at, commit, addBelow, across)}
      />
    </span>
  );
}
