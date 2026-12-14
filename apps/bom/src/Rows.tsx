// One row of a vendor box, in each of the three modes, and the empty row a person types a new item into.
//   Edit    every box can be typed in; ⋮⋮ picks rows; the menu adds a row below, a note, moves or removes
//   Review  Mentors and Boosters approve (sign) a line
//   Order   whoever places the order ticks Ordered; whoever the order arrives for ticks Received
import { useState } from "react";
import { bom, type BomLine, type BomOrder, type BomSection } from "@team6220/data";
import { Icon } from "@team6220/ui";
import { LinkInput, NameInput, NumberInput } from "./cells";
import type { BomData } from "./Bom";

export type Mode = "edit" | "review" | "order";

/** What every row needs from the page around it. */
export interface RowContext {
  data: BomData;
  mode: Mode;
  suggestions: bom.ItemSuggestion[];
  /** The lines that are picked (by the ⋮⋮ handle in Edit, the box in Review). */
  selected: Set<string>;
  press: (id: string, shiftKey: boolean) => void;
  /** Choose only this row. */
  only: (id: string) => void;
  dragOver: (id: string) => void;
  /** Lines this person can still approve. */
  signable: Set<string>;
  /** The other orders in this BOM, for "Move to…". */
  otherOrders: BomOrder[];
  receive: (line: BomLine) => void;
}

type LineFields = { name: string; link: string; unitCost: number; quantity: number; comments: string };

/** Saves a changed line from the values in the boxes. The page shows the change first; the server catches up in the background. */
function saveEdit(ctx: RowContext, line: BomLine, section: BomSection, fields: LineFields) {
  const { data } = ctx;
  const link = bom.fullLink(fields.link);
  const buying = fields.name !== line.name || link !== line.link || fields.unitCost !== line.unitCost || fields.quantity !== line.quantity;
  void data.act(
    async () => {
      const result = await bom.saveLine({ ...fields, link, vendorPartNumber: line.vendorPartNumber, _id: data.resolveId(line._id), sectionId: section._id });
      return result.signaturesCleared ? "Saved. The signatures were removed, so it needs approving again." : undefined;
    },
    // Changing what is bought takes the approvals away, here as on the server.
    () => data.setLines((all) => all.map((l) => (l._id === line._id ? { ...l, ...fields, link, signatures: buying ? [] : l.signatures } : l))),
  );
}

/** Adds a new line after another (or at the end). It appears at once under a made-up id; returns that id. */
function saveNew(ctx: RowContext, section: BomSection, fields: LineFields, afterLineId: string): string {
  const { data } = ctx;
  const fake = `new-${Math.random().toString(36).slice(2, 10)}`;
  const link = bom.fullLink(fields.link);
  const me = data.me;
  const stamp = { memberId: me.id, name: me.name, at: new Date().toISOString() };
  const temp: BomLine = { _id: fake, sectionId: section._id, vendorPartNumber: "", requestedBy: stamp, signatures: [], orderedAt: "", receivedQty: 0, receivedAt: "", receivedBy: null, inventoryItemId: "", ...fields, link };
  void data.act(
    async () => {
      const result = await bom.saveLine({ ...fields, link, vendorPartNumber: "", sectionId: section._id, afterLineId: data.resolveId(afterLineId) });
      data.learnId(fake, result.line._id);
    },
    () => data.setLines((all) => {
      const box = all.filter((l) => l.sectionId === section._id);
      return [...all.filter((l) => l.sectionId !== section._id), ...bom.numberLines([...box, temp], [fake], afterLineId)];
    }),
  );
  return fake;
}

/** The row being dragged by its ⋮⋮, so the vendor box knows where it may be dropped (the same box only). */
export const dragging: { id: string; sectionId: string } = { id: "", sectionId: "" };

/** A click that isn't on a box, button or link: the empty space of the row. */
const onEmptySpace = (e: React.PointerEvent) => !(e.target as HTMLElement).closest("input, button, a, select, textarea, details, label, .bo-handle, .bo-suggest");

export function LineRow({ line, section, row, ctx, onAddBelow, onMove, canUp, canDown }: { line: BomLine; section: BomSection; row: number; ctx: RowContext; onAddBelow: (afterId: string) => void; onMove: (dir: -1 | 1) => void; canUp: boolean; canDown: boolean }) {
  const [name, setName] = useState(line.name);
  const [link, setLink] = useState(line.link);
  const [unitCost, setUnitCost] = useState(line.unitCost);
  const [quantity, setQuantity] = useState(line.quantity);
  const [note, setNote] = useState(line.comments);
  const [noting, setNoting] = useState(false);
  const { mode, data } = ctx;
  const frozen = !!line.orderedAt; // an ordered line can't be changed
  const editable = mode === "edit" && !frozen && !line._id.startsWith("new-");
  const state = bom.lineState(line);
  const at = { box: section._id, row };

  /** Saves what is in the boxes right now, if any of it differs from what is stored. */
  const commit = (over: Partial<{ name: string; link: string; unitCost: number; quantity: number; note: string }> = {}) => {
    const next = { name, link, unitCost, quantity, note, ...over };
    if (!next.name.trim()) { setName(line.name); return; } // a line keeps its name
    if (next.name === line.name && bom.fullLink(next.link) === line.link && next.unitCost === line.unitCost && next.quantity === line.quantity && next.note === line.comments) return;
    saveEdit(ctx, line, section, { name: next.name.trim(), link: next.link, unitCost: next.unitCost, quantity: next.quantity, comments: next.note });
  };
  const picked = ctx.selected.has(line._id);
  const canApprove = ctx.signable.has(line._id);
  const total = bom.lineCost({ unitCost, quantity });
  const approvedBy = line.signatures.map((s) => s.name + (s.imported ? " (imported)" : "")).join(", ");
  const left = line.quantity - line.receivedQty;
  const orderReady = !!section.approval && section.finalTotal !== null && line.signatures.length >= bom.SIGNATURES_NEEDED;

  return (
    <div className={`bo-row bo-row--${mode}${picked ? " is-picked" : ""}`} data-line={line._id} onPointerEnter={() => ctx.dragOver(line._id)}
      // Edit: click the empty space of a row to pick it (Shift for a range, Ctrl or Cmd to add one), like a spreadsheet.
      onPointerDown={(e) => {
        if (mode !== "edit" || frozen || e.button !== 0 || !onEmptySpace(e)) return;
        if (e.shiftKey) ctx.press(line._id, true);
        else if (e.ctrlKey || e.metaKey) ctx.press(line._id, false);
        else ctx.only(line._id);
      }}>
      {mode === "edit" && (
        <span className="bo-handle">
          <span className="bo-drag" draggable title="Drag to move this row up or down" aria-label={`Drag ${line.name}`}
            onDragStart={(e) => { dragging.id = line._id; dragging.sectionId = section._id; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", line.name); const rowEl = (e.target as HTMLElement).closest(".bo-row"); if (rowEl) e.dataTransfer.setDragImage(rowEl, 20, 20); }}
            onDragEnd={() => { dragging.id = ""; dragging.sectionId = ""; }}>⋮⋮</span>
          {/* On a phone there is no drag and no empty space to tap, so a box picks the row. */}
          {!frozen && <input className="bo-check" type="checkbox" checked={picked} onChange={() => ctx.press(line._id, false)} aria-label={`Pick ${line.name}`} />}
        </span>
      )}
      {mode === "review" && canApprove && (
        <span className="bo-handle" title="Click to pick this line. Shift-click or drag to pick many."
          onPointerDown={(e) => { e.preventDefault(); ctx.press(line._id, e.shiftKey); }}
          role="checkbox" aria-checked={picked} aria-label={`Pick ${line.name}`} tabIndex={0}
          onKeyDown={(e) => { if (e.key === " ") { e.preventDefault(); ctx.press(line._id, e.shiftKey); } }}>
          <input type="checkbox" checked={picked} readOnly tabIndex={-1} />
        </span>
      )}
      {mode === "review" && !canApprove && <span className="bo-handle" aria-hidden="true" />}
      {mode === "order" && <span className="bo-handle" aria-hidden="true" />}

      <div className="bo-c-name">
        {editable ? (
          <>
            <NameInput value={name} onChange={setName} onCommit={() => commit()} suggestions={ctx.suggestions} at={{ ...at, col: "name" }} label="Item name" addBelow={() => onAddBelow(line._id)}
              onPick={(s) => { const nextLink = link || s.link; const nextCost = unitCost || s.unitCost; setLink(nextLink); setUnitCost(nextCost); commit({ name: s.name, link: nextLink, unitCost: nextCost }); }} />
            <LinkInput value={link} onChange={setLink} onCommit={() => commit()} at={{ ...at, col: "link" }} label={`Link for ${line.name}`} addBelow={() => onAddBelow(line._id)} />
          </>
        ) : (
          <>
            <span className="bo-name">{line.name}{line.vendorPartNumber && <small> {line.vendorPartNumber}</small>}</span>
            {line.link && <a className="bo-linktext" href={bom.fullLink(line.link)} target="_blank" rel="noreferrer" title={bom.fullLink(line.link)}>{bom.shortLink(line.link)} ↗</a>}
          </>
        )}
        {(note || noting) && (editable ? (
          <input className="bo-in bo-note" value={note} placeholder="Add a note" aria-label={`Note for ${line.name}`} autoFocus={noting && !note} data-cell={`${section._id}:${row}:note`}
            onChange={(e) => setNote(e.target.value)} onBlur={() => { commit(); if (!note) setNoting(false); }}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); (e.target as HTMLInputElement).blur(); } }} />
        ) : (note && <span className="bo-note">{note}</span>))}
      </div>

      <div className="bo-c-each"><span className="bo-lab">Each</span>
        {editable ? <NumberInput money value={unitCost} onCommit={(n) => { setUnitCost(n); commit({ unitCost: n }); }} at={{ ...at, col: "each" }} label="Cost of one" addBelow={() => onAddBelow(line._id)} /> : <span>{bom.formatMoney(line.unitCost)}</span>}
      </div>
      <div className="bo-c-qty"><span className="bo-lab">Qty</span>
        {editable ? <NumberInput value={quantity} onCommit={(n) => { setQuantity(n); commit({ quantity: n }); }} at={{ ...at, col: "qty" }} label="Quantity" addBelow={() => onAddBelow(line._id)} /> : <span>{line.quantity}</span>}
      </div>
      <div className="bo-c-cost"><span className="bo-lab">Total</span><strong>{bom.formatMoney(editable ? total : bom.lineCost(line))}</strong></div>

      {mode === "order" && (
        <div className="bo-c-chk">
          <label className={`bo-tick${orderReady && data.me.roles.approver ? "" : " is-off"}`} title={orderReady ? "" : "Needs the order total, Approval to Order and two approvals first"}>
            <input type="checkbox" checked={!!line.orderedAt} disabled={!data.me.roles.approver || !orderReady || line.receivedQty > 0}
              onChange={(e) => {
                const ordered = e.target.checked;
                void data.act(async () => void (await bom.setOrdered([data.resolveId(line._id)], ordered)),
                  () => data.setLines((all) => all.map((l) => (l._id === line._id ? { ...l, orderedAt: ordered ? new Date().toISOString() : "" } : l))));
              }} />
            Ordered
          </label>
          <label className={`bo-tick${line.orderedAt && left > 0 ? "" : " is-off"}`}>
            <input type="checkbox" checked={line.receivedQty >= line.quantity} disabled={!line.orderedAt || left <= 0}
              onChange={() => ctx.receive(line)} />
            Received{line.receivedQty > 0 && left > 0 ? ` ${line.receivedQty} of ${line.quantity}` : ""}
          </label>
        </div>
      )}
      {mode !== "edit" && (
        <div className="bo-c-ap">
          <span className="bo-lab">Approved by</span>
          {approvedBy ? <span>{approvedBy}</span> : <span className="bo-muted">Needs approvals</span>}
          {state === "partly-received" && mode !== "order" && <span className="bo-muted"> · {line.receivedQty} of {line.quantity} arrived</span>}
        </div>
      )}
      {mode === "review" && (
        <div className="bo-c-act">
          {canApprove && <button type="button" className="k-btn k-btn--small k-btn--primary" onClick={() => void data.act(async () => { const r = await bom.signLines([data.resolveId(line._id)]); return r.skipped.length ? r.skipped[0].reason : undefined; },
                () => data.setLines((all) => all.map((l) => (l._id === line._id ? { ...l, signatures: [...l.signatures, { memberId: data.me.id, name: data.me.name, at: new Date().toISOString() }] } : l))))}>Approve</button>}
        </div>
      )}
      {mode === "edit" && (
        <div className="bo-c-act">
          {!frozen && (
            <details className="bo-menu">
              <summary className="k-btn k-btn--small k-btn--icon" aria-label={`More for ${line.name}`} title="More"><Icon name="more" /></summary>
              <div className="k-menu k-menu--right" role="menu">
                <button type="button" role="menuitem" onClick={(e) => { (e.target as HTMLElement).closest("details")?.removeAttribute("open"); onAddBelow(line._id); }}>Add item below</button>
                <button type="button" role="menuitem" disabled={!canUp} onClick={(e) => { (e.target as HTMLElement).closest("details")?.removeAttribute("open"); onMove(-1); }}>Move up</button>
                <button type="button" role="menuitem" disabled={!canDown} onClick={(e) => { (e.target as HTMLElement).closest("details")?.removeAttribute("open"); onMove(1); }}>Move down</button>
                <button type="button" role="menuitem" onClick={(e) => { (e.target as HTMLElement).closest("details")?.removeAttribute("open"); setNoting(true); }}>{note ? "Edit the note" : "Add a note"}</button>
                {line.link && <a role="menuitem" href={bom.fullLink(line.link)} target="_blank" rel="noreferrer">Open item link in new tab</a>}
                {ctx.otherOrders.length > 0 && (
                  <label className="bo-menu-select" role="menuitem">
                    Move to…
                    <select value="" onChange={(e) => {
                      const target = ctx.otherOrders.find((o) => o._id === e.target.value);
                      if (target) void data.act(async () => { await bom.moveLines([data.resolveId(line._id)], target._id); return `Moved ${line.name} to ${bom.orderName(target, data.projects)}.`; },
                        () => data.setLines((all) => all.filter((l) => l._id !== line._id)));
                    }}>
                      <option value="">Choose an order</option>
                      {ctx.otherOrders.map((o) => <option key={o._id} value={o._id}>{bom.orderName(o, data.projects)}</option>)}
                    </select>
                  </label>
                )}
                {state === "draft" && <button type="button" role="menuitem" className="is-danger" onClick={() => void data.act(() => bom.removeLine(data.resolveId(line._id)), () => data.setLines((all) => all.filter((l) => l._id !== line._id)))}>Remove item</button>}
              </div>
            </details>
          )}
          {frozen && <span className="bo-muted" title="Ordered lines can't be changed">Ordered</span>}
          {frozen && data.me.roles.lead && line.receivedQty === 0 && <button type="button" className="k-btn k-btn--small" onClick={() => void data.act(async () => void (await bom.reopenLine(line._id)))}>Reopen</button>}
        </div>
      )}
    </div>
  );
}

/** The empty row for typing a new item: Enter saves it and opens the next one; leaving it empty drops it. */
export function DraftRow({ section, row, afterLineId, ctx, onDone }: { section: BomSection; row: number; afterLineId: string; ctx: RowContext; onDone: (savedId: string, more: boolean) => void }) {
  const [name, setName] = useState("");
  const [link, setLink] = useState("");
  const [unitCost, setUnitCost] = useState(0);
  const [quantity, setQuantity] = useState(1);
  const [saving, setSaving] = useState(false);
  const at = { box: section._id, row };

  const finish = (more: boolean) => {
    if (saving) return;
    if (!name.trim()) { onDone("", false); return; }
    setSaving(true);
    onDone(saveNew(ctx, section, { name: name.trim(), link, unitCost, quantity, comments: "" }, afterLineId), more);
  };
  /** Leaving the row (not just moving between its boxes) saves it. */
  const leave = (e: React.FocusEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) finish(false); };

  return (
    <div className="bo-row bo-row--edit bo-row--draft" onBlur={leave}>
      <span className="bo-handle" aria-hidden="true">+</span>
      <div className="bo-c-name">
        <NameInput value={name} onChange={setName} onCommit={() => undefined} suggestions={ctx.suggestions} at={{ ...at, col: "name" }} label="New item name" autoFocus across="link"
          onPick={(s) => { setName(s.name); setLink((l) => l || s.link); setUnitCost((c) => c || s.unitCost); }} addBelow={() => finish(true)} />
        <LinkInput value={link} onChange={setLink} onCommit={() => undefined} at={{ ...at, col: "link" }} label="Link for the new item" across="each" />
      </div>
      <div className="bo-c-each"><span className="bo-lab">Each</span><NumberInput money value={unitCost} onCommit={setUnitCost} at={{ ...at, col: "each" }} label="Cost of one" across="qty" /></div>
      <div className="bo-c-qty"><span className="bo-lab">Qty</span><NumberInput value={quantity} onCommit={setQuantity} at={{ ...at, col: "qty" }} label="Quantity" addBelow={() => finish(true)} /></div>
      <div className="bo-c-cost"><span className="bo-lab">Total</span><strong>{bom.formatMoney(bom.lineCost({ unitCost, quantity }))}</strong></div>
      <div className="bo-c-act" />
    </div>
  );
}
