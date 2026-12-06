// /apps/bom: the list of things to buy. One component for every BOM page; `screen` says which one. Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-BOM
//   order      one order: Edit, Review and Order modes (the address says which: /apps/bom/order?o=<id>)
//   sign       lines waiting for this person's signature
//   arriving   ordered lines that haven't all arrived
//   neworder   start an order (a lead)        newbom   start a BOM (a lead)
//   prefs      the vendor list and where things usually go
//   spending   what is asked for and what was paid
// This file loads who is looking, the BOMs, orders, vendors and preferences, fills the shared menu (the BOM picker, the
// list of orders, the counts) and draws the screen. Each screen is its own file.
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { auth, bom, ops, OpsError, type Bom as BomRecord, type BomLine, type BomOrder, type BomPlaceholder, type BomPreference, type BomSection, type BomVendor, type Me, type Project } from "@team6220/data";
import { Btn, Note, PageHeader, Screen, frame } from "@team6220/ui";
import { Arriving } from "./Arriving";
import { NewBom, NewOrder } from "./NewOrder";
import { Order } from "./Order";
import { Prefs } from "./Prefs";
import { Sign } from "./Sign";
import { Spending } from "./Spending";

export type BomScreen = "order" | "sign" | "arriving" | "neworder" | "newbom" | "prefs" | "spending";

/** Everything a screen needs, loaded once here and handed down. `reload` fetches it again after a change. */
export interface BomData {
  me: Me;
  boms: BomRecord[];
  bomId: string;
  orders: BomOrder[];
  projects: Project[];
  vendors: BomVendor[];
  preferences: BomPreference[];
  placeholders: BomPlaceholder[];
  /** Every vendor box and line of the chosen BOM, across its orders. */
  sections: BomSection[];
  lines: BomLine[];
  reload: () => Promise<void>;
  /** Runs a change, shows its error (or the words it returns), and reloads either way. */
  act: (change: () => Promise<string | void>) => Promise<void>;
  say: (text: string, tone?: "ok" | "bad") => void;
}

const BOM_KEY = "team6220.bom.bom";
const remembered = () => {
  try { return localStorage.getItem(BOM_KEY) ?? ""; } catch { return ""; }
};
const remember = (id: string) => {
  try { localStorage.setItem(BOM_KEY, id); } catch { /* the choice still applies on this page */ }
};

type State = { kind: "loading" } | { kind: "signed-out" } | { kind: "pending" } | { kind: "error"; message: string } | { kind: "ready"; me: Me };

export default function Bom({ screen = "order" }: { screen?: BomScreen }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    ops.readDemoFromUrl();
    ops.getViewer().then(
      (viewer) => setState(viewer.kind === "member" && viewer.me.roles.team ? { kind: "ready", me: viewer.me } : viewer.kind === "signed-out" ? { kind: "signed-out" } : { kind: "pending" }),
      (err) => setState({ kind: "error", message: err instanceof Error ? err.message : "We couldn't load the BOM." }),
    );
  }, []);

  if (state.kind === "loading") return <Screen><p className="k-hint" role="status">Loading…</p></Screen>;
  if (state.kind === "signed-out") {
    return (
      <Screen>
        <PageHeader title="BOM" />
        <Note>Sign in to see what the team is buying.</Note>
        <div><Btn kind="primary" onClick={() => auth.login(location.pathname + location.search)}>Sign in with Google</Btn></div>
      </Screen>
    );
  }
  if (state.kind === "pending") return <Screen><PageHeader title="BOM" /><Note tone="warn">The BOM opens once a web admin approves your account and you have the Team Member badge.</Note></Screen>;
  if (state.kind === "error") return <Screen><PageHeader title="BOM" /><Note tone="bad">{state.message}</Note></Screen>;
  return <Loaded me={state.me} screen={screen} />;
}

function Loaded({ me, screen }: { me: Me; screen: BomScreen }) {
  const [boms, setBoms] = useState<BomRecord[]>([]);
  const [bomId, setBomId] = useState("");
  const [orders, setOrders] = useState<BomOrder[]>([]);
  const [sections, setSections] = useState<BomSection[]>([]);
  const [lines, setLines] = useState<BomLine[]>([]);
  const [placeholders, setPlaceholders] = useState<BomPlaceholder[]>([]);
  const [vendors, setVendors] = useState<BomVendor[]>([]);
  const [preferences, setPreferences] = useState<BomPreference[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState<{ text: string; tone: "ok" | "bad" } | null>(null);
  const say = useCallback((text: string, tone: "ok" | "bad" = "ok") => setMessage(text ? { text, tone } : null), []);

  /** Everything again: the BOMs, the chosen one's orders, boxes and lines, and the lists that go with them. */
  const reload = useCallback(async () => {
    const [allBoms, allVendors, allPreferences, allProjects] = await Promise.all([bom.listBoms(), bom.listVendors(), bom.listPreferences(), ops.listProjects()]);
    const wanted = allBoms.find((b) => b._id === bomId) ?? allBoms.find((b) => b._id === remembered()) ?? allBoms.find((b) => b.status === "open") ?? allBoms[0];
    const loaded = wanted ? await bom.loadBom(wanted._id) : { orders: [], sections: [], lines: [] };
    const waiting = wanted ? await bom.listPlaceholders(wanted._id) : [];
    setBoms(allBoms);
    setVendors(allVendors);
    setPreferences(allPreferences);
    setProjects(allProjects);
    setBomId(wanted?._id ?? "");
    setOrders(loaded.orders);
    setSections(loaded.sections);
    setLines(loaded.lines);
    setPlaceholders(waiting);
  }, [bomId]);

  useEffect(() => {
    reload().then(async () => {
      // Opened from "Add to BOM" in another app: /apps/bom?add=<item name>&qty=<how many>. It waits as a placeholder.
      const query = new URLSearchParams(location.search);
      const name = query.get("add");
      if (name) {
        history.replaceState(null, "", location.pathname);
        try {
          const { merged } = await bom.addPlaceholder({ name, quantity: Math.max(1, Math.floor(Number(query.get("qty")) || 1)), source: "parts", sourceNote: "Added with Add to BOM" });
          say(`${merged ? "Added more of" : "Added"} ${name} to the placeholders. Pick its vendor and press Approve.`);
          await reload();
        } catch (err) {
          say(err instanceof Error ? err.message : "That couldn't be added.", "bad");
        }
      }
      setReady(true);
    }, (err) => setError(err instanceof Error ? err.message : "We couldn't load the BOM."));
  }, []); // once; later loads come from act()

  const act = useCallback(async (change: () => Promise<string | void>) => {
    try {
      const text = await change();
      say(text || "");
    } catch (err) {
      say(err instanceof OpsError || err instanceof Error ? err.message : "That didn't work. Try again.", "bad");
    }
    await reload().catch(() => undefined);
  }, [reload, say]);

  const chooseBom = useCallback((id: string) => {
    remember(id);
    setBomId(id);
    void Promise.all([bom.loadBom(id), bom.listPlaceholders(id)]).then(([loaded, waiting]) => {
      setOrders(loaded.orders);
      setSections(loaded.sections);
      setLines(loaded.lines);
      setPlaceholders(waiting);
    });
  }, []);

  // The order on screen: the address's, else the newest.
  const orderId = useMemo(() => {
    const asked = new URLSearchParams(location.search).get("o");
    return orders.find((o) => o._id === asked)?._id ?? orders[orders.length - 1]?._id ?? "";
  }, [orders]);

  // The shared menu: which BOM, the list of orders, and the counts beside "Needs my signature" and "Waiting to arrive".
  const chosen = boms.find((b) => b._id === bomId);
  useEffect(() => {
    const f = frame();
    f.setContext?.(chosen ? {
      label: chosen.name,
      options: boms.map((b) => ({ label: b.name, current: b._id === bomId })),
      onPick: (label) => { const pick = boms.find((b) => b.name === label); if (pick) chooseBom(pick._id); },
      ...(me.roles.lead ? { newLabel: "New BOM", onNew: () => location.assign("/apps/bom/newbom") } : {}),
    } : null);
    f.setItems?.("Orders", orders.map((o) => ({ name: bom.orderName(o, projects), icon: "list", view: "order", query: `?o=${o._id}`, on: screen === "order" && o._id === orderId })));
    const finalized = new Set(orders.filter((o) => bom.isFinalized(o)).map((o) => o._id));
    const boxes = new Map(sections.map((s) => [s._id, s]));
    const toSign = me.roles.approver ? lines.filter((l) => finalized.has(boxes.get(l.sectionId)?.orderId ?? "") && bom.cantSign(l, me.id) === "").length : 0;
    const toArrive = lines.filter((l) => l.orderedAt && l.receivedQty < l.quantity).length;
    f.setCount?.("sign", toSign || null);
    f.setCount?.("arriving", toArrive || null);
  }, [boms, bomId, orders, sections, lines, projects, orderId, screen, chosen, me]);

  if (error) return <Screen><PageHeader title="BOM" /><Note tone="bad">{error}</Note></Screen>;
  if (!ready) return <Screen><p className="k-hint" role="status">Loading…</p></Screen>;

  const data: BomData = { me, boms, bomId, orders, projects, vendors, preferences, placeholders, sections, lines, reload, act, say };
  const notice = ops.demoNotice();
  return (
    <>
      {notice && <div className="bo-demo"><Note tone="blue">{notice}</Note></div>}
      {message && <div className="bo-message"><Note tone={message.tone === "bad" ? "bad" : "ok"}>{message.text}</Note></div>}
      {pageFor(screen, data, orderId, chosen)}
    </>
  );
}

function pageFor(screen: BomScreen, data: BomData, orderId: string, chosen: BomRecord | undefined): ReactNode {
  const noBom = !chosen && screen !== "newbom" && screen !== "prefs";
  if (noBom) {
    return (
      <Screen>
        <PageHeader title="BOM" />
        <Note>{data.me.roles.lead ? "There is no BOM yet." : "There is no BOM yet. A lead can start one."}</Note>
        {data.me.roles.lead && <div><Btn kind="primary" href="/apps/bom/newbom">New BOM</Btn></div>}
      </Screen>
    );
  }
  switch (screen) {
    case "sign": return <Sign data={data} />;
    case "arriving": return <Arriving data={data} />;
    case "neworder": return <NewOrder data={data} />;
    case "newbom": return <NewBom data={data} />;
    case "prefs": return <Prefs data={data} />;
    case "spending": return <Spending data={data} bomName={chosen?.name ?? ""} />;
    default: return <Order data={data} orderId={orderId} bomName={chosen?.name ?? ""} />;
  }
}
