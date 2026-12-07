// The Inventory app: checks who is looking, loads the inventory once, and shows the screen the address asks for.
import { useEffect, useState, type ReactNode } from "react";
import { auth, ops, type Me } from "@team6220/data";
import { Btn, Note, PageHeader, Screen as Page } from "@team6220/ui";
import { Fasteners } from "./Fasteners";
import { Parts } from "./Parts";
import { Audits } from "./Audits";
import { Packing } from "./Packing";
import { Raw } from "./Raw";
import { PartPage } from "./PartPage";
import { Settings } from "./Settings";
import { Tools } from "./Tools";
import { Wire } from "./Wire";
import { useInventory, type InventoryData, type Screen } from "./shared";

type State = { kind: "loading" } | { kind: "signed-out" } | { kind: "pending" } | { kind: "error"; message: string } | { kind: "ready"; me: Me; subteams: string[] };

export default function Inventory({ screen = "parts" }: { screen?: Screen }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    ops.readDemoFromUrl();
    // Guests (signed in, not on the team) can look at the inventory, so they are let in.
    ops.getViewer({ guests: true }).then(
      (viewer) => setState(viewer.kind === "member" ? { kind: "ready", me: viewer.me, subteams: viewer.subteams } : viewer.kind === "signed-out" ? { kind: "signed-out" } : { kind: "pending" }),
      (err) => setState({ kind: "error", message: err instanceof Error ? err.message : "We couldn't load the inventory." }),
    );
  }, []);

  if (state.kind === "loading") return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  if (state.kind === "signed-out") {
    return (
      <Page>
        <PageHeader title="Inventory" />
        <Note>Sign in to see the team's parts, tools and packing list.</Note>
        <div><Btn kind="primary" onClick={() => void auth.login(location.pathname + location.search)}>Sign in with Google</Btn></div>
      </Page>
    );
  }
  if (state.kind === "pending") return <Page><PageHeader title="Inventory" /><Note tone="warn">The inventory opens once a web admin approves your account.</Note></Page>;
  if (state.kind === "error") return <Page><PageHeader title="Inventory" /><Note tone="bad">{state.message}</Note></Page>;
  return <Loaded me={state.me} subteams={state.subteams} screen={screen} />;
}

function Loaded({ me, subteams, screen }: { me: Me; subteams: string[]; screen: Screen }) {
  const data = useInventory(me, subteams);
  if (!data) return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  const notice = ops.demoNotice();
  return (
    <>
      <div className={`inv-sync ${data.saving.failed ? "is-bad" : data.saving.busy ? "is-busy" : "is-ok"}`} role="status" aria-live="polite">
        <span className="inv-sync-dot" aria-hidden="true" />
        {data.saving.failed ? "Couldn't save the last change" : data.saving.busy ? "Saving…" : "All changes saved"}
        {data.saving.failed && <button type="button" className="k-link" onClick={() => void data.reload()}>Reload</button>}
      </div>
      {notice && <div className="inv__demo"><Note tone="blue">{notice}</Note></div>}
      {pageFor(screen, data)}
    </>
  );
}

function pageFor(screen: Screen, data: InventoryData): ReactNode {
  switch (screen) {
    case "part": return <PartPage data={data} />;
    case "tools": return <Tools data={data} />;
    case "wire": return <Wire data={data} />;
    case "fasteners": return <Fasteners data={data} />;
    case "settings": return <Settings data={data} />;
    case "raw": return <Raw data={data} />;
    case "audits": return <Audits data={data} />;
    case "packing": return <Packing data={data} />;
    default: return <Parts data={data} />;
  }
}
