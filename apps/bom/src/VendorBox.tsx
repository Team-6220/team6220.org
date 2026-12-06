// One vendor's box in an order: its name and picture, what it adds up to, its rows, and the buttons for the mode.
import { useEffect, useState } from "react";
import { bom, type BomLine, type BomSection } from "@team6220/data";
import { Icon } from "@team6220/ui";
import { DraftRow, LineRow, dragging, type RowContext } from "./Rows";

/** A vendor's name; in Edit mode it can be typed over (the "other" boxes start as Untitled vendor). */
function VendorName({ section, editable, ctx }: { section: BomSection; editable: boolean; ctx: RowContext }) {
  const [name, setName] = useState(section.vendor);
  useEffect(() => setName(section.vendor), [section.vendor]);
  if (!editable) return <h2 className="bo-vname">{section.vendor}</h2>;
  const commit = () => {
    if (!name.trim() || name === section.vendor) return setName(section.vendor);
    void ctx.data.act(async () => void (await bom.renameSection(section._id, name.trim())));
  };
  return (
    <input className="bo-in bo-vname" value={name} aria-label="Vendor name" onChange={(e) => setName(e.target.value)} onBlur={commit}
      onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
  );
}

/** What the store charged in all (with tax and shipping), typed by whoever places the order. */
function TotalInput({ section, ctx }: { section: BomSection; ctx: RowContext }) {
  const shown = section.finalTotal === null ? "" : section.finalTotal.toFixed(2);
  const [text, setText] = useState(shown);
  useEffect(() => setText(shown), [shown]);
  const commit = () => {
    const n = Number(text.replace(/[$,\s]/g, ""));
    if (text.trim() === "" || !Number.isFinite(n) || n < 0) return setText(shown);
    if (n !== section.finalTotal) void ctx.data.act(async () => void (await bom.setTotal({ sectionId: section._id, finalTotal: n })));
  };
  const can = ctx.data.me.roles.approver;
  return (
    <label className="bo-total">
      <span>Order total <small>(tax + shipping)</small></span>
      <span className="bo-money"><i aria-hidden="true">$</i>
        <input className="bo-in" inputMode="decimal" value={text} disabled={!can} placeholder="0.00" aria-label={`Order total for ${section.vendor}`}
          onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()} />
      </span>
      {section.finalTotal === null && <em>Add the order total to continue</em>}
    </label>
  );
}

const shortDay = (day: string) => {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(day) ? `${day}T12:00:00` : day);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export function VendorBox({ section, lines, ctx, orderName }: { section: BomSection; lines: BomLine[]; ctx: RowContext; orderName: string }) {
  const { data, mode } = ctx;
  const { team, approver } = data.me.roles;
  // Where a new row is being typed: after this line ("" = at the end), or nowhere.
  const [draftAfter, setDraftAfter] = useState<string | null>(null);
  const icon = data.vendors.find((v) => v.name.toLowerCase() === section.vendor.toLowerCase())?.icon ?? "";
  const signable = lines.filter((l) => ctx.signable.has(l._id));
  const allSigned = lines.length > 0 && lines.every((l) => l.signatures.length >= bom.SIGNATURES_NEEDED);
  const ordered = lines.some((l) => l.orderedAt);

  const pasteHere = async (text: string, afterLineId = "") => {
    const pasted = bom.parsePastedRows(text);
    if (!pasted.lines.length) return data.say("Nothing to paste. Copy rows from the BOM sheet (or from here) first: item, link, cost and quantity in the first four columns.", "bad");
    const skipped = pasted.skipped.length ? `\n\nLeft out:\n${pasted.skipped.join("\n")}` : "";
    if (!window.confirm(`Add ${pasted.lines.length} rows (${bom.formatMoney(bom.totalCost(pasted.lines))}) to ${section.vendor}?${skipped}`)) return;
    await data.act(async () => `Added ${(await bom.addLines(section._id, pasted.lines, afterLineId)).length} rows to ${section.vendor}.`);
  };
  const addBelow = (afterId: string) => setDraftAfter(afterId);
  // A row being dragged over another: drop it above or below.
  const [drop, setDrop] = useState<{ id: string; below: boolean } | null>(null);
  // The new-item row sits under the line it was opened after; a made-up id and its real one are the same line.
  const isDraftHere = (lineId: string) => draftAfter !== null && (draftAfter === lineId || data.resolveId(draftAfter) === lineId);
  const afterOf = (index: number) => (index < 0 ? "^" : lines[index]._id);
  const moveTo = (lineId: string, afterId: string) => void data.act(
    async () => void (await bom.reorderLine(data.resolveId(lineId), data.resolveId(afterId))),
    () => data.setLines((all) => {
      const box = all.filter((l) => l.sectionId === section._id);
      return [...all.filter((l) => l.sectionId !== section._id), ...bom.numberLines(box, [lineId], afterId)];
    }),
  );
  const gap = (afterId: string, key: string) => mode === "edit" && team ? (
    <button key={key} type="button" className="bo-gap" aria-label="Add an item here" title="Click to add an item here" onClick={() => setDraftAfter(afterId)} />
  ) : null;

  const subtitle = section.approval
    ? `approved by ${section.approval.name}${section.orderDate ? ` · ordered ${shortDay(section.orderDate)}` : ""}`
    : "no approval to order yet";

  return (
    <section className="bo-box" id={`vendor-${section._id}`} onPaste={(e) => {
      if (!team || mode !== "edit" || (e.target as HTMLElement).closest("input, textarea, select")) return;
      e.preventDefault();
      void pasteHere(e.clipboardData.getData("text/plain"), [...ctx.selected].filter((id) => lines.some((l) => l._id === id)).pop() ?? "");
    }} tabIndex={-1}>
      <header className="bo-box-head">
        <span className="bo-vicon" aria-hidden="true">{icon ? <img src={icon} alt="" /> : <Icon name="box" />}</span>
        <div className="bo-vtitle">
          <VendorName section={section} editable={mode === "edit" && team && !ordered} ctx={ctx} />
          <p>{lines.length ? subtitle : "empty"}</p>
        </div>
        <div className="bo-vtotals">
          <span className="bo-sub">Subtotal <strong>{bom.formatMoney(bom.totalCost(lines))}</strong></span>
          {mode === "order" && <TotalInput section={section} ctx={ctx} />}
        </div>
        <div className="bo-vbtns">
          {lines.some((l) => l.link) && (
            <button type="button" className="k-btn k-btn--small" onClick={() => lines.forEach((l) => l.link && window.open(bom.fullLink(l.link), "_blank", "noopener"))}>
              <Icon name="external" /> Open all links
            </button>
          )}
          {mode === "review" && approver && signable.length > 0 && (
            <button type="button" className="k-btn k-btn--small k-btn--primary"
              onClick={() => window.confirm(`Approve ${signable.length} ${signable.length === 1 ? "line" : "lines"} (${bom.formatMoney(bom.totalCost(signable))}) from ${section.vendor}?`) && void data.act(
                async () => { const r = await bom.signLines(signable.map((l) => data.resolveId(l._id))); return `Approved ${r.signed.length} for ${bom.formatMoney(r.total)}.${r.skipped.length ? ` ${r.skipped.length} skipped: ${r.skipped[0].reason}` : ""}`; },
                () => { const ids = new Set(signable.map((l) => l._id)); data.setLines((all) => all.map((l) => (ids.has(l._id) ? { ...l, signatures: [...l.signatures, { memberId: data.me.id, name: data.me.name, at: new Date().toISOString() }] } : l))); },
              )}>
              Approve all
            </button>
          )}
          {mode === "review" && approver && !section.approval && allSigned && (
            <button type="button" className="k-btn k-btn--small" onClick={() => void data.act(async () => void (await bom.approveSection(section._id)))}>Approval to order</button>
          )}
          {mode === "edit" && team && (
            <>
              <button type="button" className="k-btn k-btn--small k-btn--icon" aria-label={`Add an item to ${section.vendor}`} title="Add an item" onClick={() => setDraftAfter(lines[lines.length - 1]?._id ?? "")}><Icon name="plus" /></button>
              <details className="bo-menu">
                <summary className="k-btn k-btn--small k-btn--icon" aria-label={`More for ${section.vendor}`} title="More"><Icon name="more" /></summary>
                <div className="k-menu k-menu--right" role="menu">
                  {lines.length > 0 && <button type="button" role="menuitem" onClick={() => void data.act(async () => (await navigator.clipboard.writeText(bom.linesToTsv(lines)), `Copied ${lines.length} rows from ${section.vendor}. Paste them into a sheet or another order.`))}>Copy rows</button>}
                  <button type="button" role="menuitem" onClick={() => void navigator.clipboard.readText().then((t) => pasteHere(t), () => data.say("Click the box, then press Ctrl+V to paste rows.", "bad"))}>Paste rows</button>
                  {lines.length === 0 && <button type="button" role="menuitem" className="is-danger" onClick={() => void data.act(async () => void (await bom.removeSection(section._id)))}>Remove this vendor</button>}
                </div>
              </details>
            </>
          )}
        </div>
      </header>

      <div className={`bo-cols bo-cols--${mode}`} aria-hidden="true">
        <span />
        <span>Item</span><span>Each</span><span>Qty</span><span>Cost</span>
        {mode === "order" && <span>Ordered · received</span>}
        {mode !== "edit" && <span>Approved by</span>}
        {mode !== "order" && <span />}
      </div>
      {draftAfter === "^" && <DraftRow section={section} row={-1} afterLineId="^" ctx={ctx} onDone={(id, more) => setDraftAfter(more && id ? id : null)} />}
      {lines.length > 0 && gap("^", "gap-top")}
      {lines.map((line, i) => (
        <div key={data.keyOf(line._id)}
          className={drop?.id === line._id ? (drop.below ? "is-drop-below" : "is-drop-above") : undefined}
          onDragOver={(e) => {
            // Only a row of this same box can be dropped here.
            if (!dragging.id || dragging.sectionId !== section._id || dragging.id === line._id) return;
            e.preventDefault();
            const box = e.currentTarget.getBoundingClientRect();
            setDrop({ id: line._id, below: e.clientY > box.top + box.height / 2 });
          }}
          onDragLeave={() => setDrop((d) => (d?.id === line._id ? null : d))}
          onDrop={(e) => {
            if (!dragging.id || dragging.sectionId !== section._id) return;
            e.preventDefault();
            const below = e.clientY > e.currentTarget.getBoundingClientRect().top + e.currentTarget.getBoundingClientRect().height / 2;
            const moved = dragging.id;
            setDrop(null);
            moveTo(moved, below ? line._id : afterOf(i - 1));
          }}>
          <LineRow line={line} section={section} row={i} ctx={ctx} onAddBelow={addBelow}
            canUp={i > 0} canDown={i < lines.length - 1} onMove={(dir) => moveTo(line._id, dir < 0 ? afterOf(i - 2) : lines[i + 1]._id)} />
          {isDraftHere(line._id) && <DraftRow section={section} row={i + 1} afterLineId={line._id} ctx={ctx} onDone={(id, more) => setDraftAfter(more && id ? id : null)} />}
          {!isDraftHere(line._id) && gap(line._id, `gap-${line._id}`)}
        </div>
      ))}
      {draftAfter === "" && <DraftRow section={section} row={lines.length} afterLineId="" ctx={ctx} onDone={(id, more) => setDraftAfter(more && id ? id : null)} />}
      {lines.length === 0 && draftAfter === null && <p className="bo-empty">{mode === "edit" && team ? <button type="button" className="k-btn k-btn--small" onClick={() => setDraftAfter("")}>Add the first item</button> : `Nothing from ${section.vendor} in ${orderName} yet.`}</p>}
    </section>
  );
}
