// Design > A part: its details, quantity, history, where it is used, and the BOM lines waiting for it. With ?edit=1 (or ?new=1) it is the
// edit form (PartEdit). Opened from the Parts list at /apps/inventory/part?id=<part>.
import { useEffect, useState } from "react";
import { bom, icarus, ops, type HistoryEntry, type Task } from "@team6220/data";
import { KeyValue, PageHeader, Screen, Section } from "@team6220/ui";
import { Head } from "./FormShell";
import { Pencil } from "./icons";
import { AddToBom, Qty } from "./controls";
import { logPartChange } from "./history";
import { PartEdit } from "./PartEdit";
import { PhotoBox } from "./photos";
import { isLow, Message, partHref, wantedFor, type InventoryData } from "./shared";

const shortDate = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export function PartPage({ data }: { data: InventoryData }) {
  const query = new URLSearchParams(location.search);
  const id = query.get("id") ?? "";
  const part = data.get("parts", id);
  if (query.get("new") === "1" || (id === "new" && query.get("edit") === "1")) return <PartEdit data={data} />;
  if (!part) {
    return (
      <Screen>
        <PageHeader title="Part not found" back={{ label: "Parts", href: "/apps/inventory" }} />
        <p className="k-hint">That part isn't in the inventory any more. It may have been removed.</p>
      </Screen>
    );
  }
  if (query.get("edit") === "1" && !data.readOnly) return <PartEdit data={data} part={part} />;
  return <PartDetails data={data} partId={part.id} />;
}

function PartDetails({ data, partId }: { data: InventoryData; partId: string }) {
  const part = data.get("parts", partId)!;
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [usedBy, setUsedBy] = useState<Task[]>([]);
  const [openLines, setOpenLines] = useState<{ text: string; href: string }[]>([]);

  // History, the tasks that need this part, and the BOM lines or placeholders asking for it.
  useEffect(() => {
    let live = true;
    ops.listHistory({ kind: "inventoryItem", id: partId }).then((rows) => live && setHistory(rows), () => live && setHistory([]));
    ops.store().list<Task>("icarus_tasks").then((tasks) => live && setUsedBy(tasks.filter((t) => (t.needs ?? []).some((n) => n.itemId === partId))), () => undefined);
    const key = String(part.name).trim().toLowerCase();
    bom.listBoms().then(async (boms) => {
      const found: { text: string; href: string }[] = [];
      for (const b of boms.slice(0, 3)) {
        const [loaded, placeholders] = await Promise.all([bom.loadBom(b._id), bom.listPlaceholders(b._id)]);
        for (const line of loaded.lines) {
          if (String(line.name).trim().toLowerCase() === key && !line.receivedAt) found.push({ text: `${b.name}: ${line.quantity} ${line.orderedAt ? "ordered" : "waiting to be ordered"}`, href: "/apps/bom" });
        }
        for (const p of placeholders) if (String(p.name).trim().toLowerCase() === key) found.push({ text: `${b.name}: ${p.quantity} waiting for a vendor`, href: "/apps/bom" });
      }
      if (live) setOpenLines(found);
    }).catch(() => undefined);
    return () => { live = false; };
  }, [partId, part.name]);

  const supplier = data.get("suppliers", part.supplierId);
  const tags = (part.tagIds as string[]).map((t) => data.name("tags", t)).filter(Boolean);
  const sub = [data.name("categories", part.categoryId), data.where(part.locationId), `${Number(part.quantity)} in stock`].filter(Boolean).join(" · ");

  async function archive() {
    if (!window.confirm(`Archive ${part.name}? It leaves the lists but can be restored in Settings.`)) return;
    const done = await data.write(() => data.svc.archive("parts", part.id));
    if (done) { await logPartChange(part.id, "archive", "Archived"); location.assign("/apps/inventory"); }
  }

  return (
    <Screen>
      <Head crumb="Parts" href="/apps/inventory" title={String(part.name)} sub={sub}>
        {!data.readOnly && (
          <>
            <a className="inv-iconbtn is-big" href={partHref(part.id, true)} title="Edit" aria-label="Edit"><Pencil /></a>
            <button type="button" className="inv-btn" onClick={() => void archive()}>Archive</button>
            <AddToBom data={data} items={[{ name: String(part.name), quantity: wantedFor(part) }]} note={isLow(part) ? "low stock" : "Parts"} big />
          </>
        )}
      </Head>
      <Message message={data.message} />
      <div className="inv-split">
        <div className="k-stack">
          <PhotoBox imageId={String(part.imageId || "")} name={String(part.name)} />
          <KeyValue
            items={[
              ["Tags", tags.length ? tags.join(" · ") : "none"],
              ["Description", String(part.description || "") || "none"],
              ["Supplier", supplier ? <span>{String(supplier.name)}{supplier.url ? <> · <a href={/^https?:/i.test(String(supplier.url)) ? String(supplier.url) : `https://${supplier.url}`} target="_blank" rel="noreferrer">{String(supplier.url)}</a></> : null}</span> : "none"],
              ["Warning level", part.lowStockThreshold === "" || part.lowStockThreshold == null ? "none" : String(part.lowStockThreshold)],
              ["Open BOM lines", openLines.length ? <span>{openLines.map((l, i) => <span key={l.text}>{i ? ", " : ""}<a href={l.href}>{l.text}</a></span>)}</span> : "none"],
              ["Used by", usedBy.length ? <span>{usedBy.map((t, i) => <span key={t._id}>{i ? ", " : ""}<a href={`/apps/icarus/task?t=${encodeURIComponent(t._id)}`}><span className="inv-num">{icarus.taskLabel(t)}</span> {t.title}</a></span>)}</span> : "none"],
            ]}
          />
        </div>
        <div className="k-stack">
          <Section title="Quantity">
            <div className="inv-qty-big"><Qty data={data} table="parts" row={part} /></div>
            {part.needsCheck ? <p className="k-hint">Marked <b>needs check</b>: the next audit will count it.{!data.readOnly && <> <button type="button" className="k-link" onClick={() => void data.write(() => data.svc.setNeedsCheck("parts", part.id, false))}>Clear</button></>}</p> : null}
          </Section>
          <Section title="History">
            {history === null && <p className="k-hint">Loading…</p>}
            {history !== null && history.length === 0 && <p className="k-hint">Nothing has been recorded for this part yet.</p>}
            {history !== null && history.length > 0 && (
              <div className="k-box inv-history">
                <div className="inv-history-head"><span>When</span><span>What</span></div>
                {history.slice().sort((a, b) => String(b.at).localeCompare(String(a.at))).slice(0, 30).map((h, i) => (
                  <div key={`${h.at}-${i}`} className="inv-history-row"><span>{shortDate(h.at)}</span><span>{h.actorName ? `${h.actorName}: ` : ""}{h.summary || h.action}</span></div>
                ))}
              </div>
            )}
          </Section>
        </div>
      </div>
    </Screen>
  );
}
