// "Needs my signature": every line in a finalized order that this person can still sign, by vendor, across the orders.
import { useMemo } from "react";
import { bom } from "@team6220/data";
import { Btn, Note, PageHeader, Pill, Screen } from "@team6220/ui";
import { useSelection } from "./useSelection";
import type { BomData } from "./Bom";

export function Sign({ data }: { data: BomData }) {
  const { me, orders, sections, lines, projects } = data;
  const finalized = new Set(orders.filter(bom.isFinalized).map((o) => o._id));
  const mine = me.roles.approver ? lines.filter((l) => finalized.has(sections.find((s) => s._id === l.sectionId)?.orderId ?? "") && bom.cantSign(l, me.id) === "") : [];
  const groups = useMemo(() => {
    const byVendor = new Map<string, typeof mine>();
    for (const line of mine) {
      const vendor = sections.find((s) => s._id === line.sectionId)?.vendor ?? "";
      byVendor.set(vendor, [...(byVendor.get(vendor) ?? []), line]);
    }
    return [...byVendor];
  }, [mine.map((l) => l._id).join("|")]);
  const selection = useSelection(groups.flatMap(([, list]) => list.map((l) => l._id)));
  const chosen = mine.filter((l) => selection.selected.has(l._id));
  if (!me.roles.approver) return <Screen><PageHeader title="Needs my signature" /><Note>Only mentors and boosters sign lines.</Note></Screen>;
  const orderOf = (sectionId: string) => orders.find((o) => o._id === sections.find((s) => s._id === sectionId)?.orderId);

  return (
    <Screen>
      <PageHeader
        title="Needs my signature"
        sub="Lines you can sign: you haven't signed them and they're ready"
        actions={mine.length > 0 && (
          <Btn kind="primary" disabled={!chosen.length} onClick={() => void data.act(async () => {
            const r = await bom.signLines(chosen.map((l) => l._id));
            selection.clear();
            return `Signed ${r.signed.length} for ${bom.formatMoney(r.total)}.${r.skipped.length ? ` ${r.skipped.length} skipped: ${r.skipped[0].reason}` : ""}`;
          })}>
            Sign selected ({chosen.length} {chosen.length === 1 ? "line" : "lines"}, {bom.formatMoney(bom.totalCost(chosen))})
          </Btn>
        )}
      />
      {mine.length === 0 ? <Note tone="ok">Nothing is waiting for your signature.</Note> : <Note>Drag down the checkboxes or shift-click to pick many lines at once.</Note>}
      {groups.map(([vendor, list]) => (
        <section key={vendor} className="bo-group">
          <div className="bo-group-head"><h2>{vendor}</h2><span>Subtotal <strong>{bom.formatMoney(bom.totalCost(list))}</strong></span></div>
          <div className="bo-table">
            <div className="bo-trow bo-trow--head"><span>Item</span><span>Order</span><span>Cost</span><span /></div>
            {list.map((line) => {
              const order = orderOf(line.sectionId);
              return (
                <div key={line._id} className={`bo-trow${selection.selected.has(line._id) ? " is-picked" : ""}`} onPointerEnter={() => selection.dragOver(line._id)}>
                  <span className="bo-pick" onPointerDown={(e) => { e.preventDefault(); selection.press(line._id, e.shiftKey); }}>
                    <input type="checkbox" checked={selection.selected.has(line._id)} readOnly aria-label={`Pick ${line.name}`}
                      onKeyDown={(e) => e.key === " " && (e.preventDefault(), selection.press(line._id, e.shiftKey))} />
                    <a href={order ? `/apps/bom/order?o=${order._id}#vendor-${line.sectionId}` : "#"} onPointerDown={(e) => e.stopPropagation()}>{line.name}</a>
                  </span>
                  <span>{order ? bom.orderName(order, projects) : ""}</span>
                  <span>{bom.formatMoney(bom.lineCost(line))}</span>
                  <span><Pill tone="warn">Needs {bom.SIGNATURES_NEEDED - line.signatures.length}</Pill></span>
                </div>
              );
            })}
          </div>
        </section>
      ))}
    </Screen>
  );
}
