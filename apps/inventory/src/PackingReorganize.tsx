// Packing List > Edit list > Reorganize: the original app's way of editing the list in place. Every entry has ▲ ▼ to move it among
// the entries beside it, ✎ to rename it, give it a note, move it into another group or link it to a part or tool, and 🗑 to delete it
// (with everything inside it). Each group has an "Add…" box at the bottom.
import { useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Pencil } from "./icons";
import type { InventoryData } from "./shared";

interface Node { row: Row; children: Node[] }
const MAX_DEPTH = 3;

const TRASH = <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>;

export function PackingReorganize({ data, tree }: { data: InventoryData; tree: Node[] }) {
  const [editing, setEditing] = useState("");
  return (
    <div className="k-stack">
      <p className="inv-note">Editing the list for everyone. Type in an "Add…" box and press Enter to add quickly. Use ✎ for notes, links to inventory, or to move something into a group.</p>
      <div className="pk-card pk-reorg">
        <Level data={data} nodes={tree} parentId="" depth={0} editing={editing} setEditing={setEditing} tree={tree} />
      </div>
    </div>
  );
}

function Level({ data, nodes, parentId, depth, editing, setEditing, tree }: { data: InventoryData; nodes: Node[]; parentId: string; depth: number; editing: string; setEditing: (id: string) => void; tree: Node[] }) {
  const ids = nodes.map((n) => n.row.id);
  const move = (i: number, dir: -1 | 1) => {
    const next = ids.slice();
    [next[i], next[i + dir]] = [next[i + dir], next[i]];
    void data.write(() => data.svc.reorder("packingItems", next));
  };
  return (
    <>
      {nodes.map((n, i) => (
        <div key={n.row.id} className="pk-reorg-node">
          <div className="pk-reorg-row" style={{ paddingLeft: 12 + depth * 24 }}>
            <span className="pk-reorg-name">
              {depth === 0 && n.children.length ? <strong>{String(n.row.name)}</strong> : String(n.row.name)}
              {n.row.note ? <small>{String(n.row.note)}</small> : null}
              {n.row.linkId ? <small className="pk-reorg-link">Linked to {data.name(n.row.linkTable === "tools" ? "tools" : "parts", n.row.linkId) || "an item"}</small> : null}
            </span>
            <span className="inv-set-actions">
              <button type="button" className="inv-iconbtn" aria-label={`Move ${n.row.name} up`} disabled={i === 0} onClick={() => move(i, -1)}>▲</button>
              <button type="button" className="inv-iconbtn" aria-label={`Move ${n.row.name} down`} disabled={i === nodes.length - 1} onClick={() => move(i, 1)}>▼</button>
              <button type="button" className="inv-iconbtn" aria-label={`Edit ${n.row.name}`} aria-pressed={editing === n.row.id} onClick={() => setEditing(editing === n.row.id ? "" : n.row.id)}><Pencil /></button>
              <button type="button" className="inv-iconbtn is-danger" aria-label={`Delete ${n.row.name}`} onClick={() => remove(data, n)}>{TRASH}</button>
            </span>
          </div>
          {editing === n.row.id && <EntryEditor data={data} node={n} tree={tree} close={() => setEditing("")} />}
          {n.children.length > 0 && <Level data={data} nodes={n.children} parentId={n.row.id} depth={depth + 1} editing={editing} setEditing={setEditing} tree={tree} />}
          {n.children.length > 0 && depth + 1 < MAX_DEPTH && <AddBox data={data} parentId={n.row.id} depth={depth + 1} placeholder={`Add to ${n.row.name}…`} />}
        </div>
      ))}
      {depth === 0 && <AddBox data={data} parentId={parentId} depth={0} placeholder="Add an entry or a group…" />}
    </>
  );
}

function count(n: Node): number {
  return n.children.reduce((s, c) => s + 1 + count(c), 0);
}

function remove(data: InventoryData, n: Node) {
  const inside = count(n);
  if (!window.confirm(inside ? `Delete "${n.row.name}" and the ${inside} entr${inside === 1 ? "y" : "ies"} inside it?` : `Delete "${n.row.name}" from the list for everyone?`)) return;
  void data.write(() => data.svc.packingDelete(n.row.id));
}

function AddBox({ data, parentId, depth, placeholder }: { data: InventoryData; parentId: string; depth: number; placeholder: string }) {
  const [text, setText] = useState("");
  const add = () => {
    const name = text.trim();
    if (!name) return;
    setText("");
    void data.write(() => data.svc.packingCreate({ name, parentId, section: "always" }));
  };
  return (
    <div className="pk-reorg-add" style={{ paddingLeft: 12 + depth * 24 }}>
      <input aria-label={placeholder} placeholder={placeholder} value={text} maxLength={150} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
      <button type="button" className="inv-btn is-small" disabled={!text.trim()} onClick={add}>+ Add</button>
    </div>
  );
}

/** Name, note, where it goes on the list, and the part or tool it is linked to (its photo shows in the list). */
function EntryEditor({ data, node, tree, close }: { data: InventoryData; node: Node; tree: Node[]; close: () => void }) {
  const r = node.row;
  const [name, setName] = useState(String(r.name ?? ""));
  const [note, setNote] = useState(String(r.note ?? ""));
  const [parentId, setParentId] = useState(String(r.parentId ?? ""));
  const [link, setLink] = useState(r.linkId ? `${r.linkTable}:${r.linkId}` : "");
  const [error, setError] = useState("");

  // Places it can go: the top level, or inside any entry that isn't itself or inside it, no deeper than the list allows.
  const inside = new Set<string>();
  const mark = (n: Node) => { inside.add(n.row.id); n.children.forEach(mark); };
  mark(node);
  const places: { id: string; label: string }[] = [{ id: "", label: "Top level" }];
  const walk = (nodes: Node[], depth: number) => nodes.forEach((n) => {
    if (inside.has(n.row.id) || depth >= MAX_DEPTH - 1) return;
    places.push({ id: n.row.id, label: `${"— ".repeat(depth + 1)}${n.row.name}` });
    walk(n.children, depth + 1);
  });
  walk(tree, 0);
  const byName = (a: Row, b: Row) => String(a.name).localeCompare(String(b.name));

  async function save() {
    setError("");
    const [linkTable, linkId] = link ? link.split(":") : ["", ""];
    const changes: Record<string, unknown> = {};
    if (name.trim() && name.trim() !== r.name) changes.name = name.trim();
    if (note.trim() !== String(r.note ?? "")) changes.note = note.trim();
    if (parentId !== String(r.parentId ?? "")) changes.parentId = parentId;
    if (linkTable !== String(r.linkTable ?? "") || linkId !== String(r.linkId ?? "")) { changes.linkTable = linkTable; changes.linkId = linkId; }
    if (!Object.keys(changes).length) { close(); return; }
    try {
      await data.write(() => data.svc.packingUpdate(r.id, changes));
      close();
    } catch (err) { setError(err instanceof Error ? err.message : "That couldn't be saved."); }
  }

  return (
    <div className="pk-reorg-edit">
      <div className="inv-fields cols-2">
        <label className="inv-field">Name<input aria-label="Name" value={name} maxLength={150} onChange={(e) => setName(e.target.value)} /></label>
        <label className="inv-field">Note<input aria-label="Note" value={note} maxLength={500} placeholder="e.g. The good ones" onChange={(e) => setNote(e.target.value)} /></label>
        <label className="inv-field">Where it goes on the list
          <select aria-label="Where it goes on the list" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            {places.map((p) => <option key={p.id || "top"} value={p.id}>{p.label}</option>)}
          </select>
        </label>
        <label className="inv-field">Linked inventory item
          <select aria-label="Linked inventory item" value={link} onChange={(e) => setLink(e.target.value)}>
            <option value="">Not linked</option>
            <optgroup label="Tools & Equipment">{data.active("tools").sort(byName).map((t) => <option key={t.id} value={`tools:${t.id}`}>{String(t.name)}</option>)}</optgroup>
            <optgroup label="Parts">{data.active("parts").sort(byName).map((p) => <option key={p.id} value={`parts:${p.id}`}>{String(p.name)}</option>)}</optgroup>
          </select>
          <span className="inv-fieldhint">Shows its photo and where it's stored.</span>
        </label>
      </div>
      {error && <span className="inv-fieldhint" role="alert">{error}</span>}
      <div className="k-row"><button type="button" className="inv-btn is-small is-primary" onClick={() => void save()}>Save</button><button type="button" className="inv-btn is-small" onClick={close}>Cancel</button></div>
    </div>
  );
}
