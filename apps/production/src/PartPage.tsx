// One part: what it is, the cut plan, and its history and comments. /apps/production/part?p=<id>
import { useState } from "react";
import { production } from "@team6220/data";
import { Box, Btn, KeyValue, Note, PageHeader, Screen, Section } from "@team6220/ui";
import { PieceBar } from "./PieceDrawing";
import { Message, shortDate, StatusPill, type ProductionData } from "./shared";

export function PartPage({ data }: { data: ProductionData }) {
  const id = new URLSearchParams(location.search).get("p") ?? "";
  const part = data.parts.find((p) => p._id === id);
  const [comment, setComment] = useState("");
  if (!part) {
    return <Screen><PageHeader title="Part" back={{ label: "Tracker", href: "/apps/production" }} /><Note>That part doesn't exist any more.</Note></Screen>;
  }
  const { me } = data;
  const mine = production.currentWorkers(part).some((w) => w.memberId === me.id);
  const closed = part.status === "done" || part.status === "cancelled";
  const history = data.events.filter((e) => e.partId === part._id).sort((a, b) => b.at.localeCompare(a.at));
  const task = part.taskId ? data.taskName(part.taskId) : "";
  const project = data.projects.find((p) => p._id === part.projectId);
  const makers = part.work.map((w) => `${w.name}${w.result === "finished" ? " ✓" : w.result === "paused" ? " (paused)" : ""}`);
  const rows: [string, React.ReactNode][] = [
    ["What", production.describe(part)],
    ["Method", production.METHOD_LABELS[part.method]],
    ...(part.accuracy ? ([["Accuracy", part.accuracy]] as [string, React.ReactNode][]) : []),
    ...(part.subassembly ? ([["Subassembly", part.subassembly]] as [string, React.ReactNode][]) : []),
    ...(task ? ([["Task", <a key="t" href={`/apps/icarus/task?t=${encodeURIComponent(part.taskId)}`}>{task}{part.dueDate ? ` · due ${part.dueDate}` : ""}</a>]] as [string, React.ReactNode][]) : []),
    ...(part.details ? ([["Notes", part.details]] as [string, React.ReactNode][]) : []),
    ...(part.cadLink ? ([["CAD", <a key="c" href={/^https?:/.test(part.cadLink) ? part.cadLink : `https://${part.cadLink}`} target="_blank" rel="noreferrer">Onshape link</a>]] as [string, React.ReactNode][]) : []),
    ...part.files.map((f): [string, React.ReactNode] => [
      "File",
      production.isDriveFile(f)
        ? <button key={f.url} type="button" className="prod__cell" onClick={() => void data.run(async () => void (await production.openFile(part, f)))}>{f.name} (download)</button>
        : <a key={f.url} href={/^https?:/.test(f.url) ? f.url : `https://${f.url}`} target="_blank" rel="noreferrer">{f.name}</a>,
    ]),
    ...(part.setupNotes ? ([["Shapeoko setup", `${part.setupNotes} (${part.setupBy})`]] as [string, React.ReactNode][]) : []),
    ...(makers.length ? ([["Made by", makers.join(", ")]] as [string, React.ReactNode][]) : []),
    ...(part.location ? ([["Where it is", part.location]] as [string, React.ReactNode][]) : []),
  ];
  const addComment = () => {
    const text = comment.trim();
    if (!text) return;
    setComment("");
    void data.run(async () => void (await production.addComment(part, text)));
  };

  return (
    <Screen>
      <PageHeader
        title={part.partName}
        back={{ label: "Tracker", href: "/apps/production" }}
        sub={<>{production.partLabel(part)} · requested by {part.designerName} on {shortDate(part.createdAt)}{project ? ` · ${project.name}` : ""} <StatusPill status={part.status} /></>}
        actions={
          <>
            {data.canDesign && !closed && part.status !== "cancel-requested" && (me.roles.lead || part.designerId === me.id) && <Btn onClick={() => void data.run(async () => { await production.cancelPart(part); return "Asked to cancel."; })}>Cancel part</Btn>}
            {data.canMake && !closed && part.method !== "print" && part.status !== "pending-setup" && part.status !== "cancel-requested" && !mine && <Btn kind="primary" onClick={() => void data.run(async () => { await production.step(part, { step: "claim" }); return "You claimed it."; })}>Claim</Btn>}
          </>
        }
      />
      <Message message={data.message} />
      <KeyValue items={rows} />
      {part.cutStock && (
        <Section title="Cut plan">
          <Box className="k-form"><PieceBar part={part} /><p className="k-hint">{part.cutStock} · {part.cutJobIds.length} reserved {part.cutJobIds.length === 1 ? "spot" : "spots"}</p></Box>
        </Section>
      )}
      <Section title="History and comments">
        <Box className="k-form">
          <ul className="prod__history">
            {history.map((e) => (
              <li key={e._id}><strong>{shortDate(e.at)}</strong> <span>{e.kind === "comment" ? `${e.name}: ${e.text}` : `${eventWord(e.kind)} · ${e.name}${e.text ? ` · ${e.text}` : ""}`}</span></li>
            ))}
          </ul>
          <div className="prod__comment">
            <textarea className="k-input" rows={2} placeholder="Add a comment" aria-label="Comment" value={comment} onChange={(e) => setComment(e.target.value)} />
            <Btn onClick={addComment} disabled={!comment.trim()}>Comment</Btn>
          </div>
        </Box>
      </Section>
    </Screen>
  );
}

export const EVENT_WORDS: Record<string, string> = {
  requested: "Requested", released: "Set up for the Shapeoko", claimed: "Claimed", paused: "Paused", finished: "Finished", "cancel-requested": "Cancel requested",
  cancelled: "Cancelled", edited: "Edited", comment: "Comment added", planned: "Planned on stock",
};
const eventWord = (kind: string) => EVENT_WORDS[kind] ?? kind;
