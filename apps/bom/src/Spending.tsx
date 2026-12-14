// Spending: what is asked for on orders not placed yet, and what was paid (with tax and shipping), by order and by vendor.
import { bom } from "@team6220/data";
import { Pill, PageHeader, Screen, Stats } from "@team6220/ui";
import type { BomData } from "./Bom";

export function Spending({ data, bomName }: { data: BomData; bomName: string }) {
  const { orders, sections, lines, projects } = data;
  const boxLines = (sectionId: string) => lines.filter((l) => l.sectionId === sectionId);
  const pendingOf = (sectionIds: string[]) => bom.totalCost(lines.filter((l) => sectionIds.includes(l.sectionId) && !l.orderedAt));
  const spentOf = (list: typeof sections) => list.reduce((sum, s) => sum + (s.finalTotal ?? 0), 0);

  const perOrder = orders.map((o) => {
    const mine = sections.filter((s) => s.orderId === o._id);
    return { order: o, name: bom.orderName(o, projects), pending: pendingOf(mine.map((s) => s._id)), spent: spentOf(mine) };
  });
  const vendors = [...new Set(sections.map((s) => s.vendor))].map((vendor) => {
    const mine = sections.filter((s) => s.vendor === vendor);
    const ordered = mine.filter((s) => boxLines(s._id).some((l) => l.orderedAt));
    return { vendor, subtotal: bom.totalCost(mine.flatMap((s) => boxLines(s._id))), total: ordered.length ? spentOf(ordered) : null, added: ordered.length > 0 && ordered.every((s) => s.finalTotal !== null) };
  }).filter((v) => v.subtotal > 0);

  const exportCsv = () => {
    const rows = [["Order", "Pending spending", "Spent"], ...perOrder.map((r) => [r.name, r.pending.toFixed(2), r.spent.toFixed(2)]), [], ["Vendor", "Subtotal", "Order total (with tax and shipping)"], ...vendors.map((v) => [v.vendor, v.subtotal.toFixed(2), v.total === null ? "" : v.total.toFixed(2)])];
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bom.toCsv(rows)], { type: "text/csv" }));
    link.download = `${bomName} spending.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <Screen>
      <PageHeader title="Spending" sub={bomName} actions={<button type="button" className="k-btn" onClick={exportCsv}>Export CSV</button>} />
      <Stats items={[
        { label: "Pending spending", value: bom.formatMoney(perOrder.reduce((n, r) => n + r.pending, 0)), note: "on orders not placed yet" },
        { label: "Spent", value: bom.formatMoney(spentOf(sections)), note: "with tax and shipping" },
      ]} />
      <div className="bo-table">
        <div className="bo-trow bo-trow--spend bo-trow--head"><span>Order</span><span>Pending spending</span><span>Spent</span></div>
        {perOrder.map((r) => (
          <div key={r.order._id} className="bo-trow bo-trow--spend">
            <a href={`/apps/bom/order?o=${r.order._id}`}>{r.name}</a><span>{bom.formatMoney(r.pending)}</span><span>{bom.formatMoney(r.spent)}</span>
          </div>
        ))}
      </div>
      <h2 className="bo-h2">By vendor</h2>
      <div className="bo-table">
        <div className="bo-trow bo-trow--vendors bo-trow--head"><span>Vendor</span><span>Subtotal</span><span>Order total (with tax and shipping)</span><span /></div>
        {vendors.map((v) => (
          <div key={v.vendor} className="bo-trow bo-trow--vendors">
            <span>{v.vendor}</span><span>{bom.formatMoney(v.subtotal)}</span><span>{v.total === null ? "—" : bom.formatMoney(v.total)}</span>
            <span>{v.added ? <Pill tone="ok">Total added</Pill> : <Pill tone="warn">Total needed</Pill>}</span>
          </div>
        ))}
      </div>
    </Screen>
  );
}
