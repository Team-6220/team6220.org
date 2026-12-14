// Manufacturing > Tracker: what to make next, grouped by subassembly. Big buttons for the shop floor.
// Several people can claim a part. Finishing asks where the piece was put; pausing asks where it was left.
import { useState } from "react";
import { production, type Part } from "@team6220/data";
import { Btn, Chips, Note, PageHeader, Pill, Screen, Section, Toggle } from "@team6220/ui";
import { Ask, type AskProps } from "./Ask";
import { Message, partHref, StatusPill, type ProductionData } from "./shared";

type Question = Pick<AskProps, "title" | "label" | "confirm"> & { ask: (answer: string) => Promise<unknown> };

function claimers(part: Part): string {
  const now = production.currentWorkers(part).map((w) => w.name);
  if (now.length) return now.join(", ");
  const before = [...new Set(part.work.map((w) => w.name))];
  return before.length ? (part.status === "done" ? `Made by ${before.join(", ")}` : `Started by ${before.join(", ")}`) : "Nobody yet";
}

/** One part: what it is, who has it, and the buttons that fit the moment. */
function Row({ part, data, ask }: { part: Part; data: ProductionData; ask: (q: Question) => void }) {
  const { me } = data;
  const mine = production.currentWorkers(part).some((w) => w.memberId === me.id);
  const touched = part.work.some((w) => w.memberId === me.id);
  const closed = part.status === "done" || part.status === "cancelled";
  const step = (change: Parameters<typeof production.step>[1], text: string) => data.run(async () => { await production.step(part, change); return text; });
  const task = part.taskId ? data.taskName(part.taskId) : "";
  const detail = [
    production.METHOD_LABELS[part.method],
    `${part.material.toLowerCase()}${part.thickness ? ` ${part.thickness}` : ""}`,
    part.accuracy,
    part.status === "paused" && part.location ? `paused on ${part.location}` : "",
    part.status === "done" && part.location ? `on ${part.location}` : "",
    part.status === "cancel-requested" ? `${part.cancelRequestedBy || "Design"} asked to cancel; the claimer must verify` : "",
  ].filter(Boolean).join(" · ");
  return (
    <div className="k-box prod__row">
      <div className="prod__row-main">
        <h4 className="prod__row-title"><a href={partHref(part)}>{part.partName}</a> <span className="k-hint">× {part.quantity}</span></h4>
        <p className="k-card-line">{detail}</p>
        <p className="k-card-line">{claimers(part)}{task && <> · <a href={`/apps/icarus/task?t=${encodeURIComponent(part.taskId)}`}>{task.split(" ")[0]}</a></>}</p>
      </div>
      <StatusPill status={part.status} />
      <div className="prod__row-actions">
        {data.canMake && !closed && part.method !== "print" && part.status !== "pending-setup" && part.status !== "cancel-requested" && !mine && <Btn kind="primary" onClick={() => void step({ step: "claim" }, `You claimed ${part.partName}.`)}>Claim</Btn>}
        {mine && part.status !== "cancel-requested" && (
          <>
            <Btn kind="primary" onClick={() => ask({ title: `Finished ${part.partName}`, label: "Where did you put it?", confirm: "Mark finished", ask: (where) => data.run(async () => production.finishPart(part, where)) })}>Finished ✓</Btn>
            <Btn onClick={() => ask({ title: `Pause ${part.partName}`, label: "Started, but not done. Where did you leave it?", confirm: "Pause and save location", ask: (where) => step({ step: "pause", location: where }, `Paused ${part.partName}.`) })}>Pause</Btn>
          </>
        )}
        {part.status === "cancel-requested" && touched && <Btn kind="primary" onClick={() => void step({ step: "verifyCancel" }, `Cancelled ${part.partName}.`)}>Verify cancel</Btn>}
        {part.method === "print" && !closed && <Btn href="/apps/production/print">Print queue</Btn>}
        {data.canDesign && !closed && part.status !== "cancel-requested" && (me.roles.lead || part.designerId === me.id) && (
          <Btn small onClick={() => void data.run(async () => { await production.cancelPart(part); return `Asked to cancel ${part.partName}.`; })} title="Cancel part">Cancel</Btn>
        )}
      </div>
    </div>
  );
}

export function Tracker({ data }: { data: ProductionData }) {
  const [group, setGroup] = useState("");
  const [method, setMethod] = useState("");
  const [mine, setMine] = useState(false);
  const [unclaimed, setUnclaimed] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);

  const active = data.parts.filter((p) => p.status !== "pending-setup" && p.status !== "cancelled");
  const shown = active.filter(
    (p) =>
      (!group || p.subassembly === group) &&
      (!method || p.method === method) &&
      (!mine || p.work.some((w) => w.memberId === data.me.id && !w.endedAt)) &&
      (!unclaimed || (production.currentWorkers(p).length === 0 && p.status !== "done")),
  );
  const groups = production.bySubassembly(shown);
  const pending = data.parts.filter((p) => p.status === "pending-setup").length;

  return (
    <Screen>
      <PageHeader title="Tracker" sub={`${shown.length} parts, grouped by subassembly`} actions={data.canDesign && <Btn kind="primary" href="/apps/production/request">Request a part</Btn>} />
      <Message message={data.message} />
      <div className="prod__filters">
        <select className="k-input" aria-label="Subassembly" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Every subassembly</option>
          {data.subassemblies.map((s) => <option key={s}>{s}</option>)}
        </select>
        <Chips items={[{ id: "", label: "Every method" }, ...(Object.keys(production.METHOD_LABELS) as (keyof typeof production.METHOD_LABELS)[]).map((m) => ({ id: m as string, label: production.METHOD_LABELS[m] }))]} value={method} onChange={setMethod} />
        <Toggle label="Mine" checked={mine} onChange={setMine} />
        <Toggle label="Unclaimed" checked={unclaimed} onChange={setUnclaimed} />
      </div>
      <Note tone="blue">
        Parts can be linked to tasks. Claiming a part here claims its task too, and finishing it marks the task done. Several people can claim the same part, which helps when 3 or more are needed.
        When you are done, tap Finished ✓ and say where it is placed. If it is only started, tap Pause and say where you left it.
        Cancelling a part is for design and leads only; whoever claimed it must verify the cancel before it is removed.
      </Note>
      {pending > 0 && <Note>{pending} Shapeoko {pending === 1 ? "part is" : "parts are"} waiting for setup. <a href="/apps/production/shapeoko">Open Shapeoko pending</a>.</Note>}
      {groups.length === 0 && <p className="k-hint">Nothing to make with these filters.</p>}
      {groups.map((g) => (
        <Section
          key={g.name}
          title={g.name || "No subassembly"}
          right={<><Pill tone={g.made === g.total && g.total ? "ok" : "calm"}>{g.made} of {g.total} made</Pill>{g.name && !group && <Btn small onClick={() => setGroup(g.name)}>Open subassembly</Btn>}</>}
        >
          <div className="prod__rows">{g.parts.map((p) => <Row key={p._id} part={p} data={data} ask={setQuestion} />)}</div>
        </Section>
      ))}
      {question && (
        <Ask
          title={question.title}
          label={question.label}
          confirm={question.confirm}
          options={data.locations}
          onCancel={() => setQuestion(null)}
          onSubmit={(answer) => {
            const q = question;
            setQuestion(null);
            void q.ask(answer);
          }}
        />
      )}
    </Screen>
  );
}
