// Design > Inventory Audits: count everything together. Start an audit of some sections, split up and mark each item Confirmed,
// Different (with the real count) or Missing, then finalize: quantities update and missing items get a Needs check flag.
// The rules (including what happens when a quantity changed while counting) are in the inventory service.
import { useState } from "react";
import { AUDIT_SECTIONS, TABLES, type AuditConflict, type AuditSection, type AuditStatus, type Row } from "@team6220/data/inventory";
import { InventoryError } from "@team6220/data/inventory";
import { Btn, Note, PageHeader, Screen, SearchBox } from "@team6220/ui";
import { logAudit } from "./history";
import { Message, plural, type InventoryData } from "./shared";

const STATUSES: { id: AuditStatus | "all"; label: string }[] = [
  { id: "unchecked", label: "Not checked" }, { id: "confirmed", label: "Confirmed" }, { id: "different", label: "Different" }, { id: "missing", label: "Missing" }, { id: "all", label: "All" },
];
const NOUN: Record<string, [string, string]> = { parts: ["to count", ""], rawMaterials: ["pieces", ""], tools: ["to count", ""], wire: ["spools", ""] };
const SECTION_TITLE: Record<string, string> = { parts: "Parts", rawMaterials: "Raw materials", tools: "Tools", wire: "Wire" };
const unitOf = (data: InventoryData, table: string, row: Row | undefined) => (table === "wire" && row ? ` ${data.name("lists", row.lengthUnitId)}` : "");

export function Audits({ data }: { data: InventoryData }) {
  const active = data.tables.auditSessions.find((s) => s.status === "active");
  return active ? <ActiveAudit data={data} audit={active} /> : <StartAudit data={data} />;
}

function StartAudit({ data }: { data: InventoryData }) {
  const [open, setOpen] = useState(false);
  const stamp = new Date().toLocaleDateString(undefined, { month: "short", year: "numeric" });
  const [name, setName] = useState(`${data.packingMeta.season ? `${data.packingMeta.season} ` : ""}audit ${stamp}`);
  const [sections, setSections] = useState<AuditSection[]>([...AUDIT_SECTIONS]);
  const [error, setError] = useState("");
  const past = data.tables.auditSessions.filter((s) => s.status !== "active").sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const count = (s: AuditSection) => data.active(s).length;

  async function start() {
    setError("");
    try { await data.write(() => data.svc.startAudit(name, sections)); } catch (err) { setError((err as Error).message); }
  }

  return (
    <Screen>
      <PageHeader title="Inventory Audits" sub="Preseason and postseason counts" actions={!data.readOnly && <Btn kind="primary" onClick={() => setOpen(true)}>Start an audit</Btn>} />
      <Message message={data.message} />
      <p className="inv-note"><b>Count everything, together.</b> Starting an audit marks every item in the sections you choose as not checked. Split up; anyone with the link can mark items Confirmed, Different (enter the real count) or Missing. Finalize when you're done: quantities update and missing items get a Needs check flag.</p>
      <div className="inv-statcards">
        {AUDIT_SECTIONS.map((s) => (
          <div key={s} className="inv-card inv-stat"><span className="inv-sectionlabel">{SECTION_TITLE[s]}</span><strong>{count(s)}</strong><span className="inv-fieldhint">{NOUN[s][0]}</span></div>
        ))}
      </div>
      {open && !data.readOnly && (
        <section className="k-box inv-start k-stack">
          <label className="k-field">Name<input aria-label="Audit name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} /></label>
          <fieldset className="inv-scope">
            <legend>What to count</legend>
            {AUDIT_SECTIONS.map((s) => (
              <label key={s}><input type="checkbox" checked={sections.includes(s)} onChange={(e) => setSections(e.target.checked ? [...sections, s] : sections.filter((x) => x !== s))} /> {SECTION_TITLE[s]} <span className="k-muted">{count(s)}</span></label>
            ))}
          </fieldset>
          <p className="k-hint">Nothing in the inventory changes until the audit is finalized. Items added after you start won't be included.</p>
          {error && <Note tone="bad">{error}</Note>}
          <div className="k-row"><Btn kind="primary" disabled={!name.trim() || !sections.length} onClick={() => void start()}>Start audit</Btn><Btn onClick={() => setOpen(false)}>Cancel</Btn></div>
        </section>
      )}
      <h3 className="inv-sectionlabel">Past audits</h3>
      <div className="k-box inv-set">
        {past.length === 0 && <p className="inv-set-empty">No audits yet.</p>}
        {past.slice(0, 30).map((s) => {
          const sum = (s.summary ?? {}) as Record<string, number>;
          return (
            <div key={s.id} className="inv-set-row inv-archive-row">
              <span><strong>{String(s.name)}</strong><br /><small className="k-muted">{new Date(String(s.createdAt)).toLocaleDateString()}{s.status === "finalized" ? ` · ${sum.confirmed ?? 0} confirmed, ${sum.updated ?? 0} updated, ${sum.missing ?? 0} missing` : ""}</small></span>
              <span className={`inv-flag ${s.status === "finalized" ? "is-ok" : ""}`}>{s.status === "finalized" ? "Finalized" : "Cancelled"}</span>
            </div>
          );
        })}
      </div>
    </Screen>
  );
}

function ActiveAudit({ data, audit }: { data: InventoryData; audit: Row }) {
  const items = data.tables.auditItems.filter((i) => i.auditId === audit.id);
  const [status, setStatus] = useState<AuditStatus | "all">("unchecked");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState("");
  const [count, setCount] = useState("");
  const [conflicts, setConflicts] = useState<AuditConflict[] | null>(null);
  const [choice, setChoice] = useState<Record<string, "counted" | "current">>({});
  const [error, setError] = useState("");

  const n = (s: AuditStatus) => items.filter((i) => i.status === s).length;
  const done = items.length - n("unchecked");
  const pct = (k: number) => `${items.length ? (k / items.length) * 100 : 0}%`;
  const shown = items
    .filter((i) => (status === "all" || i.status === status) && (!q.trim() || String(i.nameSnapshot).toLowerCase().includes(q.trim().toLowerCase())))
    .map((i) => ({ i, row: data.get(i.itemTable as never, i.itemId), place: data.where(data.get(i.itemTable as never, i.itemId)?.locationId) || "No location" }))
    .sort((a, b) => a.place.localeCompare(b.place) || String(a.i.nameSnapshot).localeCompare(String(b.i.nameSnapshot)));

  const mark = (i: Row, next: AuditStatus, counted?: number) => data.write(() => data.svc.setAuditCount(i.id, next, counted));

  async function finalize(resolutions: Record<string, "counted" | "current"> = {}) {
    setError("");
    try {
      const counted = items.map((i) => ({ itemTable: String(i.itemTable), itemId: String(i.itemId), status: String(i.status), baselineQty: i.baselineQty, countedQty: i.countedQty }));
      await data.write(() => data.svc.finalizeAudit(audit.id, resolutions));
      void logAudit(counted);
      setConflicts(null);
      data.say("Audit finalized. Quantities are updated.");
      await data.reload();
    } catch (err) {
      if (err instanceof InventoryError && err.code === "AUDIT_CONFLICTS") setConflicts(((err.details as { conflicts?: AuditConflict[] })?.conflicts) ?? []);
      else setError((err as Error).message);
    }
  }
  async function cancel() {
    if (!window.confirm("Cancel this audit? Nothing in the inventory changes.")) return;
    await data.write(() => data.svc.cancelAudit(audit.id));
  }

  if (conflicts) {
    return (
      <Screen>
        <PageHeader title="Quantities changed while you counted" back={{ label: "Audit", href: "/apps/inventory/audits" }} />
        <p>These items were counted, but their quantity was also changed in the inventory after the audit started (for example, someone used some). Choose which number to keep.</p>
        <div className="k-row">
          <button type="button" className="k-link" onClick={() => setChoice(Object.fromEntries(conflicts.map((c) => [c.auditItemId, "counted"])))}>Use counted for all</button>
          <button type="button" className="k-link" onClick={() => setChoice(Object.fromEntries(conflicts.map((c) => [c.auditItemId, "current"])))}>Keep current for all</button>
        </div>
        <div className="k-box inv-set">
          {conflicts.map((c) => (
            <div key={c.auditItemId} className="inv-set-row inv-archive-row">
              <span><strong>{c.name}</strong><br /><small className="k-muted">Was {c.baseline} when the audit started · counted {c.counted} · changed to {c.current} since</small></span>
              <span className="k-row">
                <button type="button" className="k-chip" aria-pressed={choice[c.auditItemId] === "counted"} onClick={() => setChoice({ ...choice, [c.auditItemId]: "counted" })}>Use counted ({c.counted})</button>
                <button type="button" className="k-chip" aria-pressed={choice[c.auditItemId] === "current"} onClick={() => setChoice({ ...choice, [c.auditItemId]: "current" })}>Keep current ({c.current})</button>
              </span>
            </div>
          ))}
        </div>
        {error && <Note tone="bad">{error}</Note>}
        <div className="k-row"><Btn onClick={() => setConflicts(null)}>Back to audit</Btn><Btn kind="primary" disabled={conflicts.some((c) => !choice[c.auditItemId])} onClick={() => void finalize(choice)}>Finalize audit</Btn></div>
      </Screen>
    );
  }

  return (
    <Screen>
      <PageHeader
        title={String(audit.name)}
        sub={`${done} of ${items.length} checked · started ${new Date(String(audit.createdAt)).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}`}
        actions={!data.readOnly && <><Btn onClick={() => void cancel()}>Cancel audit</Btn><Btn kind="primary" onClick={() => { if (n("unchecked") === 0 || window.confirm(`${plural(n("unchecked"), "item")} never checked will stay the same. Finalize?`)) void finalize(); }}>Finalize</Btn></>}
      />
      <Message message={data.message} />
      {error && <Note tone="bad">{error}</Note>}
      <div className="inv-progress" role="progressbar" aria-valuemin={0} aria-valuemax={items.length} aria-valuenow={done} aria-label="Audit progress">
        <span className="seg is-confirmed" style={{ width: pct(n("confirmed")) }} /><span className="seg is-different" style={{ width: pct(n("different")) }} /><span className="seg is-missing" style={{ width: pct(n("missing")) }} />
      </div>
      <p className="k-hint">{n("confirmed")} confirmed · {n("different")} different · {n("missing")} missing</p>
      <SearchBox value={q} onChange={setQ} placeholder="Search the audit" />
      <div className="k-row">
        {STATUSES.map((s) => <button key={s.id} type="button" className="k-chip" aria-pressed={status === s.id} onClick={() => setStatus(s.id)}>{s.label}{s.id !== "all" && <> <b>{n(s.id as AuditStatus)}</b></>}</button>)}
      </div>
      {shown.length === 0 && <div className="inv-empty"><strong>{status === "unchecked" && items.length && done === items.length ? "Everything is checked" : "Nothing to show"}</strong><p>{status === "unchecked" && done === items.length ? "Review anything marked Different or Missing, then press Finalize." : "Try a different filter."}</p></div>}
      <div className="k-box inv-set">
        {shown.slice(0, 200).map(({ i, row, place }, at) => {
          const unit = unitOf(data, String(i.itemTable), row);
          return (
            <div key={i.id}>
              {(at === 0 || shown[at - 1].place !== place) && <div className="inv-audit-group">{place}</div>}
              <div className={`inv-audit-row is-${i.status}`}>
                <span><strong>{String(i.nameSnapshot)}</strong><br /><small className="k-muted">{TABLES[i.itemTable as keyof typeof TABLES]?.label} · expected {Number(i.baselineQty)}{unit}{i.status === "different" ? ` · counted ${Number(i.countedQty)}` : ""}</small></span>
                {!data.readOnly && (editing === i.id ? (
                  <span className="inv-inline">
                    <input aria-label="Counted amount" type="number" min={0} step="any" autoFocus value={count} onChange={(e) => setCount(e.target.value)} />
                    <Btn small kind="primary" disabled={count === ""} onClick={() => { void mark(i, "different", Number(count)); setEditing(""); }}>Save</Btn>
                    <Btn small onClick={() => setEditing("")}>Cancel</Btn>
                  </span>
                ) : (
                  <span className="k-row">
                    <button type="button" className="k-chip" aria-pressed={i.status === "confirmed"} onClick={() => void mark(i, i.status === "confirmed" ? "unchecked" : "confirmed")}>✓ {Number(i.baselineQty)}{unit}</button>
                    <button type="button" className="k-chip" aria-pressed={i.status === "different"} onClick={() => { setEditing(i.id); setCount(i.countedQty == null ? "" : String(i.countedQty)); }}>Different</button>
                    <button type="button" className="k-chip" aria-pressed={i.status === "missing"} onClick={() => void mark(i, i.status === "missing" ? "unchecked" : "missing")}>Missing</button>
                  </span>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {shown.length > 200 && <p className="k-hint">Showing the first 200. Search or filter to narrow it down.</p>}
    </Screen>
  );
}
