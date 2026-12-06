// Manufacturing > Shapeoko pending: Shapeoko parts waiting for someone to set the stock and toolpath.
import { useState } from "react";
import { production, type Part } from "@team6220/data";
import { Box, Btn, Cards, Field, Fields, Note, PageHeader, Screen } from "@team6220/ui";
import { Message, partHref, type ProductionData } from "./shared";

export function Shapeoko({ data }: { data: ProductionData }) {
  const waiting = data.parts.filter((p) => p.status === "pending-setup");
  const [open, setOpen] = useState<Part | null>(null);
  const [stock, setStock] = useState("");
  const [toolpath, setToolpath] = useState("");
  const [notes, setNotes] = useState("");
  const choose = (part: Part | null) => { setOpen(part); setStock(""); setToolpath(""); setNotes(""); };
  const release = () => open && data.run(async () => {
    const text = [`Stock: ${stock.trim()}`, `Toolpath: ${toolpath.trim()}`, notes.trim() && `Notes: ${notes.trim()}`].filter(Boolean).join(". ");
    await production.step(open, { step: "release", notes: stock.trim() && toolpath.trim() ? text : "" });
    choose(null);
    return `${open.partName} is open in the Tracker.`;
  });

  return (
    <Screen>
      <PageHeader title="Shapeoko pending" sub="Shapeoko parts waiting for someone to set the stock and toolpath" />
      <Message message={data.message} />
      <Note tone="blue">Every part requested with the Shapeoko lands here first. Manufacturing is notified (Discord and the badge on this page) when one arrives. Releasing it moves it to the Tracker as Open.</Note>
      {waiting.length === 0 && <p className="k-hint">No Shapeoko parts are waiting for setup.</p>}
      <Cards
        cols={3}
        items={waiting.map((p) => ({
          key: p._id,
          title: <a href={partHref(p)}>{p.partName}</a>,
          pill: { label: "Pending setup", tone: "gold" as const },
          lines: [
            `${production.describe(p)}${p.taskId ? ` · task ${data.taskName(p.taskId).split(" ")[0]}` : ""}${p.dueDate ? ` due ${p.dueDate}` : ""}${p.files.length ? " · STEP file attached" : ""}`,
            `Requested by ${p.designerName}`,
          ],
          actions: data.canMake ? <Btn kind="primary" onClick={() => choose(p)}>Set up and release</Btn> : undefined,
        }))}
      />
      {open && (
        <Box className="k-form">
          <h3 className="k-label">Set up {open.partName}</h3>
          <Fields cols={3}>
            <Field label="Stock size"><input className="k-input" placeholder="9 × 6 in" value={stock} onChange={(e) => setStock(e.target.value)} /></Field>
            <Field label="Toolpath file" hint="Where it is in Drive."><input className="k-input" placeholder="Drive › CAM › gearbox-plate.c2d" value={toolpath} onChange={(e) => setToolpath(e.target.value)} /></Field>
            <Field label="Notes"><textarea className="k-input" rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
          </Fields>
          <div className="prod__ask-actions"><Btn onClick={() => choose(null)}>Never mind</Btn><Btn kind="primary" onClick={() => void release()} disabled={!stock.trim() || !toolpath.trim()}>Release to Ready</Btn></div>
        </Box>
      )}
    </Screen>
  );
}
