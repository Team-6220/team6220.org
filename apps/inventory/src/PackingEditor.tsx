// Design > Packing List > Edit list: the list written as bullet points, and notes for next time.
//   A line with no bullet starts a group. Each "-" line is one item; an indented "-" line goes under the item above it.
//   Saving keeps the entries that are still there (their packed ticks and notes stay) and adds, removes and reorders the rest.
import { useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, Note } from "@team6220/ui";
import { InventoryError } from "@team6220/data/inventory";
import { PackingReorganize } from "./PackingReorganize";
import type { InventoryData } from "./shared";

interface Node { row: Row; children: Node[] }
interface Line { name: string; depth: number; path: string; parent: string }

/** The list as text. Top-level items before the first group get a bullet; a group's items are bulleted under it. */
export function treeToText(tree: Node[]): string {
  const out: string[] = [];
  let grouped = false;
  const walk = (nodes: Node[], depth: number) => {
    for (const n of nodes) {
      const bullet = depth === 0 ? (!grouped && !n.children.length ? "- " : "") : `${"  ".repeat(depth - 1)}- `;
      if (depth === 0 && (n.children.length || grouped)) grouped = true;
      out.push(`${bullet}${n.row.name}`);
      walk(n.children, depth + 1);
    }
  };
  walk(tree, 0);
  return out.join("\n");
}

/** The text as entries, each with the names above it ("Tools / Hex keys / 3/32") so a re-saved entry is recognised. */
export function parseList(text: string): Line[] {
  const lines: Line[] = [];
  const stack: Line[] = [];
  let grouped = false;
  for (const raw of text.split("\n")) {
    if (!raw.trim()) continue;
    const bullet = /^(\s*)[-•*]\s*(.*)$/.exec(raw);
    const name = (bullet ? bullet[2] : raw).trim().slice(0, 150);
    if (!name) continue;
    let depth: number;
    if (!bullet) { depth = 0; grouped = true; }
    else depth = Math.floor(bullet[1].replace(/\t/g, "  ").length / 2) + (grouped ? 1 : 0);
    depth = Math.min(depth, (stack.length ? stack.length : 0));
    stack.length = depth;
    const parent = stack[depth - 1];
    const line: Line = { name, depth, parent: parent?.path ?? "", path: `${parent?.path ?? ""}/${name.toLowerCase()}` };
    stack[depth] = line;
    lines.push(line);
  }
  return lines;
}

export function PackingEditor({ data, tree }: { data: InventoryData; tree: Node[] }) {
  const [mode, setMode] = useState<"reorganize" | "text">("reorganize");
  const [text, setText] = useState(() => treeToText(tree));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [note, setNote] = useState("");
  const notes = data.tables.packingNotes.slice().sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  async function save() {
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const want = parseList(text);
      const have = new Map<string, Row>();
      const stale: Row[] = [];
      const walk = (nodes: Node[], parent: string) => nodes.forEach((n) => {
        const path = `${parent}/${String(n.row.name).toLowerCase()}`;
        if (have.has(path)) stale.push(n.row); else have.set(path, n.row);
        walk(n.children, path);
      });
      walk(tree, "");
      const wanted = new Set(want.map((l) => l.path));
      const ids = new Map<string, string>([...have].map(([p, r]) => [p, r.id]));

      // Take out what is no longer written (anything inside it goes too).
      for (const row of [...stale, ...[...have].filter(([p]) => !wanted.has(p)).map(([, r]) => r)]) {
        try { await data.write(() => data.svc.packingDelete(row.id)); } catch (err) { if (!(err instanceof InventoryError && err.code === "NOT_FOUND")) throw err; }
      }
      // Add what is new, parents first.
      for (const line of want) {
        if (ids.has(line.path) && have.has(line.path)) continue;
        const made = await data.write(() => data.svc.packingCreate({ name: line.name, parentId: line.parent ? ids.get(line.parent) ?? "" : "", section: "always" }));
        if (made) ids.set(line.path, made.id);
      }
      // Put each group of siblings in the order written.
      const groups = new Map<string, string[]>();
      for (const line of want) {
        const id = ids.get(line.path);
        if (id) groups.set(line.parent, [...(groups.get(line.parent) ?? []), id]);
      }
      for (const order of groups.values()) if (order.length > 1) await data.write(() => data.svc.reorder("packingItems", order));
      setSaved(true);
    } catch (err) {
      setError((err as Error).message || "That couldn't be saved.");
      await data.reload();
    }
    setBusy(false);
  }

  /** Enter keeps the bullet going; Tab and Shift+Tab indent. */
  function keys(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    const el = e.currentTarget;
    const at = el.selectionStart;
    const start = text.lastIndexOf("\n", at - 1) + 1;
    const line = text.slice(start, text.indexOf("\n", at) === -1 ? undefined : text.indexOf("\n", at));
    const set = (next: string, caret: number) => { setText(next); requestAnimationFrame(() => el.setSelectionRange(caret, caret)); };
    if (e.key === "Enter") {
      const m = /^(\s*)- /.exec(line);
      if (!m) return;
      e.preventDefault();
      if (line.trim() === "-") { set(text.slice(0, start) + text.slice(start + line.length), start); return; }
      const insert = `\n${m[1]}- `;
      set(text.slice(0, at) + insert + text.slice(at), at + insert.length);
    } else if (e.key === "Tab") {
      e.preventDefault();
      if (e.shiftKey) { if (line.startsWith("  ")) set(text.slice(0, start) + text.slice(start + 2), Math.max(start, at - 2)); }
      else set(text.slice(0, start) + "  " + text.slice(start), at + 2);
    }
  }

  const preview = parseList(text);
  return (
    <div className="k-stack">
      <div className="k-row" role="radiogroup" aria-label="How to edit the list">
        <button type="button" role="radio" className="k-chip" aria-checked={mode === "reorganize"} aria-pressed={mode === "reorganize"} onClick={() => setMode("reorganize")}>Reorganize</button>
        <button type="button" role="radio" className="k-chip" aria-checked={mode === "text"} aria-pressed={mode === "text"} onClick={() => { setText(treeToText(tree)); setMode("text"); }}>Edit as text</button>
      </div>
      {mode === "reorganize" ? <PackingReorganize data={data} tree={tree} /> : (
      <div className="inv-pack-edit">
        <div className="k-stack">
          <textarea aria-label="Packing list" className="inv-pack-text" rows={18} value={text} onChange={(e) => { setText(e.target.value); setSaved(false); }} onKeyDown={keys} spellCheck={false} />
          <p className="k-hint">Bullet points only. A line with no bullet starts a group; each "-" line is one item, and an indented "-" line goes under the item above it. Enter continues the bullet. A line that matches the name of a part or tool in Inventory <b>exactly</b> shows that item's picture in the packing list. Lines that do not match show no picture.</p>
          {error && <Note tone="bad">{error}</Note>}
          {saved && <Note tone="ok">Saved.</Note>}
          <div className="k-row"><Btn kind="primary" disabled={busy} onClick={() => void save()}>Save list</Btn><Btn onClick={() => { setText(treeToText(tree)); setSaved(false); }}>Cancel</Btn></div>
        </div>
        <div className="k-stack">
          <h3 className="k-label">Preview</h3>
          <ul className="inv-pack-preview">{preview.map((l, i) => <li key={i} style={{ marginLeft: l.depth * 18 }} className={l.depth === 0 ? "is-top" : ""}>{l.name}</li>)}</ul>
        </div>
      </div>
      )}

      <section className="k-stack">
        <h3 className="k-label">Notes for next time</h3>
        <p className="k-hint">Forgot something, or brought too much? Bullet points work here too.</p>
        <div className="inv-inline">
          <input aria-label="New note" placeholder="- " value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && note.trim()) { void data.write(() => data.svc.packingNoteAdd(note.replace(/^[-•]\s*/, ""))); setNote(""); } }} />
          <Btn disabled={!note.trim()} onClick={() => { void data.write(() => data.svc.packingNoteAdd(note.replace(/^[-•]\s*/, ""))); setNote(""); }}>Add</Btn>
        </div>
        <ul className="inv-notes">
          {notes.map((n) => (
            <li key={n.id}>
              <span>• {String(n.text)}</span>
              <span className="k-muted">{n.createdAt ? new Date(String(n.createdAt)).toLocaleDateString() : ""}</span>
              <Btn small onClick={() => void data.write(() => data.svc.packingNoteDelete(n.id))}>Remove</Btn>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
