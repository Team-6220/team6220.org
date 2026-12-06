// /apps/production: part requests, the manufacturing tracker, the print queue and the cut tools.
// Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Production. Each screen is its own address (/apps/production/<screen>)
// and its own entry in the app's menu (packages/assets/data/apps.json).
import { useEffect, useState, type ReactNode } from "react";
import { auth, ops, type Me } from "@team6220/data";
import { Btn, Note, PageHeader, Screen as Page, frame } from "@team6220/ui";
import { CutOptimizer } from "./CutOptimizer";
import { CutPlanner } from "./CutPlanner";
import { Log } from "./Log";
import { PartPage } from "./PartPage";
import { Prints } from "./Prints";
import { Request } from "./Request";
import { Requests } from "./Requests";
import { Shapeoko } from "./Shapeoko";
import { Tracker } from "./Tracker";
import { useProduction, type ProductionData, type Screen } from "./shared";

type State = { kind: "loading" } | { kind: "signed-out" } | { kind: "pending" } | { kind: "error"; message: string } | { kind: "ready"; me: Me };

export default function Production({ screen = "tracker" }: { screen?: Screen }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    ops.readDemoFromUrl();
    ops.getViewer().then(
      (viewer) => setState(viewer.kind === "member" && viewer.me.roles.team ? { kind: "ready", me: viewer.me } : viewer.kind === "signed-out" ? { kind: "signed-out" } : { kind: "pending" }),
      (err) => setState({ kind: "error", message: err instanceof Error ? err.message : "We couldn't load Production." }),
    );
  }, []);

  if (state.kind === "loading") return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  if (state.kind === "signed-out") {
    return (
      <Page>
        <PageHeader title="Production" />
        <Note>Sign in to request parts and see what to make.</Note>
        <div><Btn kind="primary" onClick={() => void auth.login(location.pathname + location.search)}>Sign in with Google</Btn></div>
      </Page>
    );
  }
  if (state.kind === "pending") return <Page><PageHeader title="Production" /><Note tone="warn">Production opens once a web admin approves your account and you have the Team Member badge.</Note></Page>;
  if (state.kind === "error") return <Page><PageHeader title="Production" /><Note tone="bad">{state.message}</Note></Page>;
  return <Loaded me={state.me} screen={screen} />;
}

function Loaded({ me, screen }: { me: Me; screen: Screen }) {
  const data = useProduction(me);
  // The menu shows how many Shapeoko parts wait for setup (to Manufacturing, who set them up).
  const waiting = data ? data.parts.filter((p) => p.status === "pending-setup").length : 0;
  useEffect(() => {
    frame().setCount?.("shapeoko", me.roles.manufacturing && waiting ? waiting : null);
  }, [waiting, me]);
  if (!data) return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  const notice = ops.demoNotice();
  return <>{notice && <div className="prod__demo"><Note tone="blue">{notice}</Note></div>}{pageFor(screen, data)}</>;
}

function pageFor(screen: Screen, data: ProductionData): ReactNode {
  switch (screen) {
    case "request": return <Request data={data} />;
    case "all": return <Requests data={data} />;
    case "print": return <Prints data={data} />;
    case "shapeoko": return <Shapeoko data={data} />;
    case "planner": return <Page><PageHeader title="Cut planner" sub="On Inventory's real stock · reserves spots so nobody cuts them twice" /><CutPlanner data={data} /></Page>;
    case "optimizer": return <Page><PageHeader title="Cut optimizer" sub="Quick layouts for anything. Nothing is saved." /><CutOptimizer parts={data.parts} /></Page>;
    case "log": return <Log data={data} />;
    case "part": return <PartPage data={data} />;
    default: return <Tracker data={data} />;
  }
}
