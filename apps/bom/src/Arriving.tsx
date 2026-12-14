// "Waiting to arrive": ordered lines that haven't all come, by vendor. The gold Received button asks how many arrived and
// what to do in Inventory (add to the part, make a new part, or don't track it).
import { useState } from "react";
import { bom, type BomLine } from "@team6220/data";
import { Note, PageHeader, Pill, Screen } from "@team6220/ui";
import { ReceiveDialog } from "./ReceiveDialog";
import type { BomData } from "./Bom";

export function Arriving({ data }: { data: BomData }) {
  const { sections, lines, orders, projects } = data;
  const [receiving, setReceiving] = useState<BomLine | null>(null);
  const waiting = lines.filter((l) => l.orderedAt && l.receivedQty < l.quantity);
  const boxes = sections.filter((s) => waiting.some((l) => l.sectionId === s._id));
  const orderName = (id: string) => { const o = orders.find((x) => x._id === id); return o ? bom.orderName(o, projects) : ""; };

  return (
    <Screen>
      <PageHeader title="Waiting to arrive" sub="Ordered, not received" />
      {boxes.length === 0 && <Note tone="ok">Nothing is waiting to arrive.</Note>}
      {boxes.map((section) => {
        const mine = waiting.filter((l) => l.sectionId === section._id);
        return (
          <section key={section._id} className="bo-group">
            <div className="bo-group-head">
              <h2>{section.vendor}{orders.length > 1 && <small> · {orderName(section.orderId)}</small>}</h2>
              <span>
                {section.finalTotal !== null && <>Order total with tax and shipping <strong>{bom.formatMoney(section.finalTotal)}</strong> · </>}
                Subtotal <strong>{bom.formatMoney(bom.totalCost(lines.filter((l) => l.sectionId === section._id)))}</strong>
              </span>
            </div>
            <div className="bo-table">
              <div className="bo-trow bo-trow--arrive bo-trow--head"><span>Item</span><span>Ordered</span><span>Received</span><span /><span /></div>
              {mine.map((line) => (
                <div key={line._id} className="bo-trow bo-trow--arrive">
                  <span>{line.name}</span>
                  <span>{shortDate(section.orderDate || line.orderedAt)}</span>
                  <span>{line.receivedQty} of {line.quantity}</span>
                  <span><Pill tone={line.receivedQty > 0 ? "warn" : "blue"}>{line.receivedQty > 0 ? "Partly received" : "Ordered"}</Pill></span>
                  <span><button type="button" className="k-btn k-btn--primary k-btn--small" onClick={() => setReceiving(line)}>Received</button></span>
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {receiving && <ReceiveDialog line={receiving} onClose={() => setReceiving(null)} onDone={(message) => { setReceiving(null); void data.act(async () => message); }} />}
    </Screen>
  );
}

function shortDate(value: string) {
  const d = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
