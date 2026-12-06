// One order. Three modes share the page:
//   Edit    the people building the order type, add, move and remove items; when it is ready they press Finalize order
//   Review  Mentors and Boosters approve (sign) lines, one at a time, or a whole vendor
//   Order   whoever places the order types the vendor's total and ticks Ordered; Received is ticked as things arrive
import { useEffect, useMemo, useState } from "react";
import { bom, type BomLine } from "@team6220/data";
import { Btn, Icon, Note, PageHeader, Screen, Tabs } from "@team6220/ui";
import { Placeholders } from "./Placeholders";
import { ReceiveDialog } from "./ReceiveDialog";
import { type Mode, type RowContext } from "./Rows";
import { useSelection } from "./useSelection";
import { VendorBox } from "./VendorBox";
import type { BomData } from "./Bom";

const BIG_KEY = "team6220.bom.big";
const readBig = () => { try { return localStorage.getItem(BIG_KEY) === "1"; } catch { return false; } };

const HINTS: Record<Mode, string> = {
  edit: "Edit: type in any box. Enter goes to the next row (a new one after the last). The ⋮⋮ handles pick rows to copy, paste, move or remove them; the ⋯ menu adds a row below or a note.",
  review: "Review: mentors and boosters approve a line, or a whole vendor at once. Approve shows once the order is finalized.",
  order: "Order: whoever places the order enters the vendor's total (with tax and shipping) first; only then can Ordered be ticked, and Received when it arrives.",
};

export function Order({ data, orderId, bomName }: { data: BomData; orderId: string; bomName: string }) {
  const { me, orders, sections, lines, projects } = data;
  const order = orders.find((o) => o._id === orderId);
  const finalized = !!order && bom.isFinalized(order);
  const [mode, setMode] = useState<Mode>(finalized && me.roles.approver ? "review" : "edit");
  const [big, setBig] = useState(readBig);
  const [suggestions, setSuggestions] = useState<bom.ItemSuggestion[]>([]);
  const [receiving, setReceiving] = useState<BomLine | null>(null);
  useEffect(() => { void bom.itemHistory().then((h) => setSuggestions(h.suggestions), () => undefined); }, []);

  const boxes = useMemo(() => sections.filter((s) => s.orderId === orderId).sort(bom.bySortOrder), [sections, orderId]);
  const boxLines = (sectionId: string) => lines.filter((l) => l.sectionId === sectionId);
  const orderLines = boxes.flatMap((s) => boxLines(s._id));
  const signable = useMemo(() => new Set(me.roles.approver && finalized ? orderLines.filter((l) => bom.cantSign(l, me.id) === "").map((l) => l._id) : []), [orderLines, me, finalized]);
  const pickable = mode === "edit" ? orderLines.filter((l) => !l.orderedAt).map((l) => l._id) : mode === "review" ? [...signable] : [];
  const selection = useSelection(pickable);
  const chosen = orderLines.filter((l) => selection.selected.has(l._id));
  const otherOrders = orders.filter((o) => o._id !== orderId);

  // Copy and paste with the keyboard when rows are picked.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement).closest("input, textarea, select") || !(e.ctrlKey || e.metaKey) || mode !== "edit" || !chosen.length) return;
      if (e.key.toLowerCase() === "c") { e.preventDefault(); void copyRows(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  const copyRows = () => navigator.clipboard.writeText(bom.linesToTsv(chosen)).then(() => data.say(`Copied ${chosen.length} ${chosen.length === 1 ? "row" : "rows"}. Paste them into a sheet, or click a vendor box and press Ctrl+V.`));

  if (!order) {
    return (
      <Screen>
        <PageHeader title="Orders" />
        <Note>{me.roles.lead ? "This BOM has no orders yet." : "This BOM has no orders yet. A lead can start one."}</Note>
        {me.roles.lead && <div><Btn kind="primary" href="/apps/bom/neworder">New order</Btn></div>}
      </Screen>
    );
  }

  const name = bom.orderName(order, projects);
  const requested = bom.totalCost(orderLines);
  const paid = boxes.reduce((sum, s) => sum + (s.finalTotal ?? 0), 0);
  const ctx: RowContext = { data, mode, suggestions, selected: selection.selected, press: selection.press, only: selection.only, dragOver: selection.dragOver, signable, otherOrders, receive: setReceiving };
  const inOrder = new Set(boxes.map((s) => s.vendor.toLowerCase()));
  const finalizer = order.finalizedBy;
  const canReopen = finalized && (finalizer?.memberId === me.id || me.roles.lead) && !orderLines.some((l) => l.orderedAt);
  const toggleBig = () => { try { localStorage.setItem(BIG_KEY, big ? "0" : "1"); } catch { /* the choice still applies here */ } setBig(!big); };

  return (
    <div className={big ? "bo bo--big" : "bo"} onPointerUp={() => undefined}>
      <Screen>
        <PageHeader
          title={name}
          sub={`${bomName} · Requested ${bom.formatMoney(requested)} · Paid ${bom.formatMoney(paid)}`}
          actions={(
            <>
              <Btn onClick={toggleBig}>{big ? "Compact" : "Bigger text"}</Btn>
              <details className="bo-menu">
                <summary className="k-btn">Export ▾</summary>
                <div className="k-menu k-menu--right" role="menu">
                  <button type="button" role="menuitem" onClick={() => download(name, bom.toCsv(bom.orderToSheetRows({ order, sections: boxes.map((section) => ({ section, lines: boxLines(section._id) })) })))}>CSV in the sheet's layout</button>
                  <button type="button" role="menuitem" onClick={() => void navigator.clipboard.writeText(bom.linesToTsv(orderLines)).then(() => data.say(`Copied ${orderLines.length} rows. Paste them into a sheet.`))}>Copy all rows</button>
                </div>
              </details>
              {me.roles.team && mode === "edit" && !finalized && <AddVendor data={data} orderId={orderId} inOrder={inOrder} />}
            </>
          )}
        />

        <div className="bo-modebar">
          <Tabs<Mode> items={[{ id: "edit", label: "Edit" }, { id: "review", label: "Review" }, { id: "order", label: "Order" }]} value={mode} onChange={setMode} />
          {finalized ? (
            <span className="bo-final">✓ Finalized {finalizer?.at ? shortDate(finalizer.at) : ""}{finalizer?.name ? ` by ${finalizer.name}` : ""} · mentors were notified to sign
              {canReopen && <button type="button" className="bo-linkbtn" onClick={() => void data.act(async () => void (await bom.reopenOrder(orderId)), () => data.setOrders((all) => all.map((o) => (o._id === orderId ? { ...o, finalizedAt: "", finalizedBy: null } : o))))}>Reopen</button>}
            </span>
          ) : (
            me.roles.team && <Btn kind="primary" disabled={!orderLines.length} onClick={() => window.confirm(`Finalize ${name}? Mentors and boosters are told it is ready to approve.`) && void data.act(async () => void (await bom.finalizeOrder(orderId)), () => { data.setOrders((all) => all.map((o) => (o._id === orderId ? { ...o, finalizedAt: new Date().toISOString(), finalizedBy: { memberId: me.id, name: me.name, at: new Date().toISOString() } } : o))); setMode(me.roles.approver ? "review" : "edit"); })}>Finalize order</Btn>
          )}
        </div>
        <p className="bo-hint">{HINTS[mode]}</p>

        {mode === "edit" && chosen.length > 0 && (
          <div className="bo-pickbar" role="toolbar" aria-label="Picked rows">
            <strong>{chosen.length} {chosen.length === 1 ? "row" : "rows"} picked · {bom.formatMoney(bom.totalCost(chosen))}</strong>
            <Btn small onClick={() => void copyRows()}>Copy</Btn>
            {otherOrders.length > 0 && (
              <label className="bo-moveto">
                <span className="k-btn k-btn--small">Move to…</span>
                <select value="" aria-label="Move the picked rows to another order" onChange={(e) => {
                  const target = otherOrders.find((o) => o._id === e.target.value);
                  if (target) {
                    const ids = chosen.map((l) => l._id);
                    void data.act(async () => { await bom.moveLines(ids.map(data.resolveId), target._id); return `Moved ${ids.length} to ${bom.orderName(target, projects)}.`; },
                      () => { data.setLines((all) => all.filter((l) => !ids.includes(l._id))); selection.clear(); });
                  }
                }}>
                  <option value="">Move to…</option>
                  {otherOrders.map((o) => <option key={o._id} value={o._id}>{bom.orderName(o, projects)}</option>)}
                </select>
              </label>
            )}
            <Btn small kind="danger" disabled={chosen.some((l) => l.signatures.length > 0)} title={chosen.some((l) => l.signatures.length > 0) ? "Rows that are approved can't be removed" : undefined}
              onClick={() => {
                if (!window.confirm(`Remove ${chosen.length} ${chosen.length === 1 ? "row" : "rows"}?`)) return;
                const ids = chosen.map((l) => l._id);
                void data.act(async () => { for (const id of ids) await bom.removeLine(data.resolveId(id)); }, () => { data.setLines((all) => all.filter((l) => !ids.includes(l._id))); selection.clear(); });
              }}>Remove</Btn>
            <Btn small onClick={selection.clear}>Clear</Btn>
          </div>
        )}
        {mode === "review" && me.roles.approver && (
          <div className="bo-pickbar">
            <strong>{chosen.length ? `${chosen.length} ${chosen.length === 1 ? "line" : "lines"} picked · ${bom.formatMoney(bom.totalCost(chosen))}` : finalized ? "Tick lines (shift-click or drag down the boxes), then approve them together." : "Approving starts once the order is finalized."}</strong>
            <Btn small disabled={!signable.size} onClick={() => selection.add([...signable])}>Pick all I can approve ({signable.size})</Btn>
            {chosen.length > 0 && <Btn small kind="primary" onClick={() => {
              const ids = chosen.map((l) => l._id);
              void data.act(async () => { const r = await bom.signLines(ids.map(data.resolveId)); return `Approved ${r.signed.length} for ${bom.formatMoney(r.total)}.${r.skipped.length ? ` ${r.skipped.length} skipped: ${r.skipped[0].reason}` : ""}`; },
                () => { data.setLines((all) => all.map((l) => (ids.includes(l._id) ? { ...l, signatures: [...l.signatures, { memberId: me.id, name: me.name, at: new Date().toISOString() }] } : l))); selection.clear(); });
            }}>Approve picked</Btn>}
            {chosen.length > 0 && <Btn small onClick={selection.clear}>Clear</Btn>}
          </div>
        )}

        {mode === "edit" && <Placeholders data={data} orderId={orderId} />}

        {boxes.map((section) => <VendorBox key={section._id} section={section} lines={boxLines(section._id)} ctx={ctx} orderName={name} />)}
        {!boxes.length && <Note>{me.roles.team ? "No vendors yet. Use + Add vendor, or approve a placeholder." : "Nothing in this order yet."}</Note>}
      </Screen>

      {receiving && (
        <ReceiveDialog line={receiving} onClose={() => setReceiving(null)}
          onDone={(message) => { setReceiving(null); void data.act(async () => message); }} />
      )}
    </div>
  );
}

/** "+ Add vendor": a list of the vendors that aren't in this order yet, and Other (a new box called Untitled vendor, with no picture). */
function AddVendor({ data, orderId, inOrder }: { data: BomData; orderId: string; inOrder: Set<string> }) {
  const left = data.vendors.filter((v) => !inOrder.has(v.name.toLowerCase()));
  const close = (e: React.MouseEvent) => (e.target as HTMLElement).closest("details")?.removeAttribute("open");
  return (
    <details className="bo-menu">
      <summary className="k-btn k-btn--primary"><Icon name="plus" /> Add vendor</summary>
      <div className="k-menu k-menu--right" role="menu">
        {left.map((v) => (
          <button key={v._id} type="button" role="menuitem" onClick={(e) => { close(e); void data.act(async () => void (await bom.addSection(orderId, v.name))); }}>
            {v.icon ? <img className="bo-micon" src={v.icon} alt="" /> : <span className="bo-micon" />}{v.name}
          </button>
        ))}
        <button type="button" role="menuitem" onClick={(e) => { close(e); void data.act(async () => void (await bom.addSection(orderId))); }}>
          <span className="bo-micon" />Other…
        </button>
      </div>
    </details>
  );
}

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

function download(name: string, csv: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  link.download = `${name}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
}
