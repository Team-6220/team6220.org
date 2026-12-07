// Design > Packing List: what goes in the trailer. Three tabs: Packing (tick what is packed), Final check (one person confirms
// every item) and Edit list (the list as bullet points, plus notes for next time). A round starts fresh each event.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Row } from "@team6220/data/inventory";
import { Btn, Note, PageHeader, Screen, SearchBox, Tabs } from "@team6220/ui";
import { PackingEditor } from "./PackingEditor";
import { Thumb } from "./photos";
import { Message, plural, type InventoryData } from "./shared";

type Tab = "packing" | "check" | "edit";
const TABS: { id: Tab; label: string }[] = [{ id: "packing", label: "Packing" }, { id: "check", label: "Final check" }, { id: "edit", label: "Edit list" }];
const TOKEN_KEY = "inventory-final-check";

interface Node { row: Row; children: Node[] }

/** The list as a tree, in the order people set. */
export function packingTree(rows: Row[]): Node[] {
  const byParent = new Map<string, Row[]>();
  for (const r of rows) byParent.set(String(r.parentId || ""), [...(byParent.get(String(r.parentId || "")) ?? []), r]);
  const build = (parent: string): Node[] => (byParent.get(parent) ?? []).sort((a, b) => Number(a.sortOrder) - Number(b.sortOrder)).map((row) => ({ row, children: build(row.id) }));
  return build("");
}
const leaves = (n: Node): Row[] => (n.children.length ? n.children.flatMap(leaves) : [n.row]);

export function Packing({ data }: { data: InventoryData }) {
  const [tab, setTab] = useState<Tab>("packing");
  const [q, setQ] = useState("");
  const [zoom, setZoom] = useState(1);
  const rows = data.tables.packingItems;
  const tree = useMemo(() => packingTree(rows), [rows]);
  const all = tree.flatMap(leaves);
  const packed = all.filter((r) => r.packed).length;
  const { event, roundStartedAt } = data.packingMeta;

  async function newRound() {
    const name = window.prompt("Start a new packing round. This clears every packed and verified tick. What event is it for?", event || "");
    if (name === null) return;
    await data.write(() => data.svc.packingReset(name));
  }

  return (
    <Screen>
      <PageHeader
        title="Packing List"
        sub={`${event || "No event named"}${roundStartedAt ? ` · round started ${new Date(roundStartedAt).toLocaleDateString()}` : ""} · ${packed} of ${all.length} packed`}
        actions={
          <>
            <Btn small aria-label="Zoom out" onClick={() => setZoom((z) => Math.max(0.8, z - 0.15))}>A−</Btn>
            <Btn small aria-label="Zoom in" onClick={() => setZoom((z) => Math.min(1.8, z + 0.15))}>A+</Btn>
            {!data.readOnly && <Btn onClick={() => void newRound()}>Start new packing round</Btn>}
          </>
        }
      />
      <Message message={data.message} />
      <Tabs items={data.readOnly ? TABS.filter((t) => t.id === "packing") : TABS} value={tab} onChange={setTab} />
      <div style={{ fontSize: `${zoom}em` }} className="k-stack">
        {tab === "packing" && <PackingChecklist data={data} tree={tree} q={q} setQ={setQ} />}
        {tab === "check" && <FinalCheck data={data} tree={tree} q={q} setQ={setQ} />}
        {tab === "edit" && <PackingEditor data={data} tree={tree} />}
      </div>
    </Screen>
  );
}

/** Which of the tree's entries match what was typed (an entry is kept if it or something inside it matches). */
function filterTree(nodes: Node[], q: string): Node[] {
  const needle = q.trim().toLowerCase();
  if (!needle) return nodes;
  const keep = (n: Node): Node | null => {
    if (String(n.row.name).toLowerCase().includes(needle)) return n;
    const kids = n.children.map(keep).filter((k): k is Node => !!k);
    return kids.length ? { row: n.row, children: kids } : null;
  };
  return nodes.map(keep).filter((n): n is Node => !!n);
}

/** The picture of the part or tool whose name this entry has exactly. */
function useLinkedImage(data: InventoryData) {
  return (name: string): string => {
    const n = name.trim().toLowerCase();
    const hit = [...data.active("parts"), ...data.active("tools")].find((r) => String(r.name).trim().toLowerCase() === n && r.imageId);
    return hit ? String(hit.imageId) : "";
  };
}

function Entry({ data, node, field, onTick, depth }: { data: InventoryData; node: Node; field: "packed" | "verified"; onTick: (ids: string[], value: boolean) => void; depth: number }) {
  const image = useLinkedImage(data)(String(node.row.name));
  const own = leaves(node);
  const done = own.filter((r) => r[field]).length;
  const whole = own.length > 0 && done === own.length;
  const mixed = done > 0 && !whole;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { if (ref.current) ref.current.indeterminate = mixed; }, [mixed]);
  const group = node.children.length > 0;
  return (
    <li className={`inv-pack-item${group ? " is-group" : ""}`} style={{ marginLeft: depth ? 18 : 0 }}>
      <label className="inv-pack-row">
        <input ref={ref} type="checkbox" checked={whole} disabled={data.readOnly && field === "verified"} aria-label={group ? `Pack all of ${node.row.name}` : String(node.row.name)} onChange={(e) => onTick(own.map((r) => r.id), e.target.checked)} />
        {image && <Thumb imageId={image} name={String(node.row.name)} />}
        <span className={whole ? "is-done" : ""}>{String(node.row.name)}</span>
        {group && <span className="k-muted inv-pack-count">{done}/{own.length}</span>}
      </label>
      {group && <ul className="inv-pack-list">{node.children.map((c) => <Entry key={c.row.id} data={data} node={c} field={field} onTick={onTick} depth={depth + 1} />)}</ul>}
    </li>
  );
}

function PackingChecklist({ data, tree, q, setQ }: { data: InventoryData; tree: Node[]; q: string; setQ: (q: string) => void }) {
  const shown = filterTree(tree, q);
  return (
    <>
      <SearchBox value={q} onChange={setQ} placeholder="Search the packing list" />
      {tree.length === 0 && <p className="k-hint">The list is empty. {!data.readOnly && "Use Edit list to add what the team packs."}</p>}
      <ul className="inv-pack-list">
        {shown.map((n) => <Entry key={n.row.id} data={data} node={n} field="packed" depth={0} onTick={(ids, value) => void data.write(() => data.svc.packingSetPacked(ids, value))} />)}
      </ul>
    </>
  );
}

function FinalCheck({ data, tree, q, setQ }: { data: InventoryData; tree: Node[]; q: string; setQ: (q: string) => void }) {
  const fc = data.packingMeta.finalCheck;
  const [name, setName] = useState(() => data.me.name ?? "");
  const [token, setToken] = useState(() => { try { return sessionStorage.getItem(TOKEN_KEY) ?? ""; } catch { return ""; } });
  const [error, setError] = useState("");
  const mine = !!token && fc.state === "active" && fc.by !== undefined;
  const keep = (t: string) => { setToken(t); try { t ? sessionStorage.setItem(TOKEN_KEY, t) : sessionStorage.removeItem(TOKEN_KEY); } catch { /* the check just won't survive a reload */ } };

  // While the checker is here the page says "still here" every 30 seconds, and says "paused" when they leave.
  useEffect(() => {
    if (!mine) return;
    const timer = window.setInterval(() => void data.svc.finalCheckPing(token).catch(() => keep("")), 30_000);
    const leave = () => void data.svc.finalCheckPause(token).catch(() => undefined);
    window.addEventListener("pagehide", leave);
    return () => { window.clearInterval(timer); window.removeEventListener("pagehide", leave); };
  }, [mine, token]); // eslint-disable-line react-hooks/exhaustive-deps

  async function claim(restart = false) {
    setError("");
    try {
      const got = await data.write(() => data.svc.finalCheckClaim(name, restart));
      if (got) keep(got.token);
    } catch (err) { setError((err as Error).message); }
  }
  async function pause() {
    await data.write(() => data.svc.finalCheckPause(token));
    keep("");
  }
  async function complete() {
    await data.write(() => data.svc.finalCheckComplete(token));
    keep("");
  }

  if (mine) {
    const shown = filterTree(tree, q);
    return (
      <>
        <Note>You're doing the final check ({fc.by}). Tick each item as you confirm it's actually packed. Stay on this page — leaving pauses the check.</Note>
        <div className="k-row"><Btn onClick={() => void pause()}>Pause</Btn><Btn kind="primary" onClick={() => void complete()}>Complete final check</Btn></div>
        <SearchBox value={q} onChange={setQ} placeholder="Search the packing list" />
        <ul className="inv-pack-list">
          {shown.map((n) => <Entry key={n.row.id} data={data} node={n} field="verified" depth={0} onTick={(ids, value) => void data.write(() => data.svc.finalCheckVerify(token, ids, value))} />)}
        </ul>
      </>
    );
  }

  const live = fc.state === "active";
  return (
    <div className="k-stack">
      <p className="k-hint">Before leaving, one person goes through the whole list and confirms each item is actually packed — instead of everyone glancing at bits of it. Stay on this page while you check; leaving pauses it.</p>
      {fc.state === "complete" && <Note tone="ok">Final check complete{fc.by ? ` by ${fc.by}` : ""}: {plural(fc.verified ?? 0, "item")} of {fc.total ?? 0} confirmed.</Note>}
      {live && <Note>{fc.by} is doing the final check right now.</Note>}
      {fc.state === "paused" && <Note>The final check by {fc.by} is paused at {fc.verified ?? 0} verified. Start it under your name to carry on.</Note>}
      {error && <Note tone="bad">{error}</Note>}
      {!data.readOnly && !live && (
        <div className="inv-inline">
          <input aria-label="Your name" placeholder="Your name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} />
          <Btn kind="primary" disabled={!name.trim()} onClick={() => void claim(fc.state === "complete")}>{fc.state === "complete" ? "Start another final check" : "Start final check"}</Btn>
        </div>
      )}
    </div>
  );
}
