// /apps/icarus: tasks, the Kanban board, the Gantt chart, projects, people and planning the season.
// Plan: https://github.com/Team-6220/team6220.org/wiki/Operations-Icarus. Each screen is its own address
// (/apps/icarus/<screen>) and its own entry in the app's menu (packages/assets/data/apps.json).
import { useEffect, useState, type ReactNode } from "react";
import { auth, ops, type Me } from "@team6220/data";
import { Btn, Note, PageHeader, Screen as Page, frame } from "@team6220/ui";
import { Board } from "./Board";
import { Gantt } from "./Gantt";
import { Log } from "./Log";
import { People } from "./People";
import { Plan } from "./Plan";
import { Projects } from "./Projects";
import { TaskPage } from "./TaskPage";
import { Tasks } from "./Tasks";
import { useIcarus, type IcarusScreenData, type Screen } from "./shared";

type State =
  | { kind: "loading" }
  | { kind: "signed-out" }
  | { kind: "pending" }
  | { kind: "error"; message: string }
  | { kind: "ready"; me: Me; subteams: string[] };

export default function Icarus({ screen = "gantt" }: { screen?: Screen }) {
  const [state, setState] = useState<State>({ kind: "loading" });
  useEffect(() => {
    ops.readDemoFromUrl();
    // Links made before the screens had their own addresses: /apps/icarus?task=<id>
    const old = new URLSearchParams(location.search).get("task");
    if (old) return void location.replace(`/apps/icarus/task?t=${encodeURIComponent(old)}`);
    // Guests (signed in, not on the team) can look at Icarus, so they are let in.
    ops.getViewer({ guests: true }).then(
      (viewer) => setState(viewer.kind === "member" ? { kind: "ready", me: viewer.me, subteams: viewer.subteams } : viewer.kind === "signed-out" ? { kind: "signed-out" } : { kind: "pending" }),
      (err) => setState({ kind: "error", message: err instanceof Error ? err.message : "We couldn't load Icarus." }),
    );
  }, []);

  if (state.kind === "loading") return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  if (state.kind === "signed-out") {
    return (
      <Page>
        <PageHeader title="Icarus" />
        <Note>Sign in to see the team's tasks and Gantt chart.</Note>
        <div><Btn kind="primary" onClick={() => void auth.login(location.pathname + location.search)}>Sign in with Google</Btn></div>
      </Page>
    );
  }
  if (state.kind === "pending") return <Page><PageHeader title="Icarus" /><Note tone="warn">Icarus opens once a web admin approves your account.</Note></Page>;
  if (state.kind === "error") return <Page><PageHeader title="Icarus" /><Note tone="bad">{state.message}</Note></Page>;
  return <Loaded me={state.me} subteams={state.subteams} screen={screen} />;
}

function Loaded({ me, subteams, screen }: { me: Me; subteams: string[]; screen: Screen }) {
  const data = useIcarus(me, subteams);
  // The menu's Tasks item shows how many open tasks are yours in this season.
  const mine = data ? data.tasks.filter((t) => t.ownerIds.includes(me.id) && t.status !== "done" && t.status !== "cancelled").length : 0;
  useEffect(() => {
    frame().setCount?.("all", mine || null);
  }, [mine]);
  // The season on screen, at the top of the sidebar. It is only an indicator: seasons are chosen on Plan the season.
  const seasonName = data?.season?.name ?? "";
  const previewing = !!data?.previewing;
  useEffect(() => {
    frame().setContext?.(seasonName ? { label: seasonName, countdown: previewing ? "Previewing: only you see this season" : "Current season" } : null as never);
  }, [seasonName, previewing]);
  if (!data) return <Page><p className="k-hint" role="status">Loading…</p></Page>;
  const notice = ops.demoNotice();
  return (
    <>
      <div className={`ica-sync ${data.saving.failed ? "is-bad" : data.saving.busy ? "is-busy" : "is-ok"}`} role="status" aria-live="polite">
        <span className="ica-sync-dot" aria-hidden="true" />
        {data.saving.failed ? "Couldn't save the last change" : data.saving.busy ? "Saving…" : "All changes saved"}
        {data.saving.failed && <button type="button" className="k-link" onClick={() => void data.reload()}>Reload</button>}
      </div>
      {notice && <div className="ica__demo"><Note tone="blue">{notice}</Note></div>}
      {pageFor(screen, data)}
    </>
  );
}

function pageFor(screen: Screen, data: IcarusScreenData): ReactNode {
  switch (screen) {
    case "board": return <Board data={data} />;
    case "all": return <Tasks data={data} />;
    case "task": return <TaskPage data={data} />;
    case "log": return <Log data={data} />;
    case "projects": return <Projects data={data} />;
    case "people": return <People data={data} />;
    case "plan": return <Plan data={data} />;
    default: return <Gantt data={data} />;
  }
}
