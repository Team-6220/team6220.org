// What every Inventory screen shares: the loaded inventory, how a change is made, and a few lookups.
//
// The rules (what may be saved, versions, audits, the packing final check) live in the inventory service
// (packages/data/src/inventory/service.ts). The screens only call it. A change shows on the page at once and is sent in the
// background, one at a time and in order (like BOM and Icarus); the dot at the top right says whether everything is saved.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { inventoryForOtherApps, TABLES, type Changes, type InventoryService, type PackingMeta, type Row, type TableKey, type Tables, type WriteResult } from "@team6220/data/inventory";
import { ops, type Me } from "@team6220/data";
import { Note } from "@team6220/ui";

export type Screen = "parts" | "part" | "raw" | "stock" | "tools" | "tool" | "fasteners" | "wire" | "audits" | "packing" | "settings";

export interface InventoryData {
  me: Me;
  /** The team's subteams, in order. */
  subteams: string[];
  svc: InventoryService;
  /** Guests may look; nothing changes for them. */
  readOnly: boolean;
  tables: Tables;
  packingMeta: PackingMeta;
  /** The rows of one table that are not archived. */
  active: (key: TableKey) => Row[];
  get: (key: TableKey, id: string | undefined) => Row | undefined;
  /** The name of a category, tag, supplier or location (a dropdown list entry's value) from its id. */
  name: (key: TableKey, id: string | undefined) => string;
  /** A location with the area it is in: "Shop → Drawer A". */
  where: (id: string | undefined) => string;
  message: { tone: "ok" | "error"; text: string } | null;
  say: (text: string, tone?: "ok" | "error") => void;
  /**
   * Makes a change. `optimistic` is what the page should look like straight away (a quantity going up by one). The call then
   * runs in the background; when it is done the page takes the server's version of what changed. A failure says why and reloads.
   */
  write: <T>(call: () => Promise<WriteResult<T>>, optimistic?: Changes) => Promise<T | undefined>;
  reload: () => Promise<void>;
  saving: { busy: boolean; failed: boolean };
}

const EMPTY_META: PackingMeta = { event: "", season: "", roundStartedAt: "", finalCheck: { state: "none" } };

/** Puts what a write changed into the page's copy of the tables. */
export function applyChanges(tables: Tables, changes: Changes): Tables {
  const next = { ...tables };
  for (const [key, rows] of Object.entries(changes.upserts ?? {}) as [TableKey, Row[]][]) {
    const list = [...(next[key] ?? [])];
    for (const row of rows ?? []) {
      const at = list.findIndex((r) => r.id === row.id);
      if (at === -1) list.push(row);
      else list[at] = row;
    }
    next[key] = list;
  }
  for (const [key, ids] of Object.entries(changes.removals ?? {}) as [TableKey, string[]][]) {
    next[key] = (next[key] ?? []).filter((r) => !(ids ?? []).includes(r.id));
  }
  return next;
}

/** Loads the whole inventory once (it is a few hundred rows), keeps it fresh, and gives the screens their tools. */
export function useInventory(me: Me, subteams: string[]): InventoryData | null {
  const [svc, setSvc] = useState<InventoryService | null>(null);
  const [tables, setTables] = useState<Tables | null>(null);
  const [packingMeta, setPackingMeta] = useState<PackingMeta>(EMPTY_META);
  const [message, setMessage] = useState<InventoryData["message"]>(null);
  const [busy, setBusy] = useState(0);
  const [failed, setFailed] = useState(false);
  const outstanding = useRef(0);
  const queue = useRef<Promise<void>>(Promise.resolve());

  const say = useCallback((text: string, tone: "ok" | "error" = "ok") => setMessage({ tone, text }), []);

  const reload = useCallback(async () => {
    const service = await inventoryForOtherApps();
    const snapshot = await service.loadAll();
    setSvc(service);
    setTables(snapshot.tables);
    setPackingMeta(snapshot.packingMeta);
  }, []);

  useEffect(() => {
    reload().catch((err) => setMessage({ tone: "error", text: err instanceof Error ? err.message : "We couldn't load the inventory." }));
  }, [reload]);

  // Other people change the inventory too: look again when the tab comes back, and every minute it is in front.
  useEffect(() => {
    const again = () => {
      if (document.visibilityState === "visible" && outstanding.current === 0) void reload().catch(() => undefined);
    };
    const timer = window.setInterval(again, 60_000);
    document.addEventListener("visibilitychange", again);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", again);
    };
  }, [reload]);

  const write = useCallback(
    <T,>(call: () => Promise<WriteResult<T>>, optimistic?: Changes): Promise<T | undefined> => {
      if (optimistic) setTables((t) => (t ? applyChanges(t, optimistic) : t));
      outstanding.current += 1;
      setBusy(outstanding.current);
      let result: T | undefined;
      const send = async () => {
        let ok = true;
        try {
          const done = await call();
          result = done.value;
          setTables((t) => (t ? applyChanges(t, done.changes) : t));
          if (done.changes.packingMeta) setPackingMeta(done.changes.packingMeta);
          setFailed(false);
        } catch (err) {
          ok = false;
          setFailed(true);
          setMessage({ tone: "error", text: err instanceof Error ? err.message : "That didn't work. Try again." });
        }
        outstanding.current -= 1;
        setBusy(outstanding.current);
        if (!ok) await reload().catch(() => undefined);
      };
      queue.current = queue.current.then(send);
      return queue.current.then(() => result);
    },
    [reload],
  );

  return useMemo(() => {
    if (!svc || !tables) return null;
    const rows = (key: TableKey) => tables[key] ?? [];
    const active = (key: TableKey) => rows(key).filter((r) => !r.archivedAt);
    const get = (key: TableKey, id: string | undefined) => (id ? rows(key).find((r) => r.id === id) : undefined);
    const name = (key: TableKey, id: string | undefined) => {
      const row = get(key, id);
      return row ? String(row.name ?? row.value ?? "") : "";
    };
    const where = (id: string | undefined) => {
      const place = get("locations", id);
      if (!place) return "";
      const area = get("locations", place.parentId);
      return area ? `${area.name} → ${place.name}` : String(place.name);
    };
    return { me, subteams, svc, readOnly: !me.roles.team, tables, packingMeta, active, get, name, where, message, say, write, reload, saving: { busy: busy > 0, failed } };
  }, [svc, tables, packingMeta, message, busy, failed, me, subteams, say, write, reload]);
}

/** The text of the last change's message. */
export function Message({ message }: { message: InventoryData["message"] }): ReactNode {
  return message ? <Note tone={message.tone === "ok" ? "ok" : "bad"}>{message.text}</Note> : null;
}

// ----- small helpers every list uses -----

/** Below or at the warning level (a part with no warning level never counts as low). */
export const isLow = (row: Row): boolean => row.lowStockThreshold !== null && row.lowStockThreshold !== undefined && row.lowStockThreshold !== "" && Number(row.quantity) <= Number(row.lowStockThreshold);

/** How many to ask for: enough to get back up to twice the warning level. */
export const wantedFor = (row: Row): number => Math.max(1, 2 * Number(row.lowStockThreshold || 0) - Number(row.quantity || 0));

/** "1 part", "2 parts". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Where a part's page is. */
export const partHref = (id: string, edit = false) => `/apps/inventory/part?id=${encodeURIComponent(id)}${edit ? "&edit=1" : ""}`;

export const emptyChanges = (key: TableKey, row: Row): Changes => ({ upserts: { [key]: [row] }, removals: {} });

/** The table's label, for messages. */
export const labelOf = (key: TableKey) => TABLES[key].label;
