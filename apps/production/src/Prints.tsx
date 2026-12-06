// Design > Print queue: 3D printed parts, highest priority at the top. Drag a row to change the order; click a cell to edit it.
import { production, type Part, type PrintStage } from "@team6220/data";
import { Btn, DataTable, Note, PageHeader, Screen, StatusChip, type Column } from "@team6220/ui";
import { useState } from "react";
import { Ask } from "./Ask";
import { EditCell } from "./EditCell";
import { Message, partHref, type ProductionData } from "./shared";

const STAGES: PrintStage[] = ["queued", "next", "printing", "done", "failed"];
const TONES = { Queued: "calm", Next: "gold", Printing: "blue", Done: "ok", Failed: "bad" } as const;
const OPTIONS = STAGES.map((s) => ({ label: production.PRINT_STAGE_LABELS[s], tone: TONES[production.PRINT_STAGE_LABELS[s] as keyof typeof TONES] }));

const estimate = (p: Part) => `${p.print?.estMinutes ? `${Math.floor(p.print.estMinutes / 60) ? `${Math.floor(p.print.estMinutes / 60)} h` : ""}${p.print.estMinutes % 60 ? ` ${p.print.estMinutes % 60} m` : ""}`.trim() : "?"} · ${p.print?.estGrams ?? 0} g`;

export function Prints({ data }: { data: ProductionData }) {
  const [failing, setFailing] = useState<Part | null>(null);
  const prints = data.parts.filter((p) => p.method === "print" && p.print && p.status !== "cancelled" && p.status !== "done").sort((a, b) => a.print!.order - b.print!.order);
  const canEdit = data.canDesign || data.canMake;
  const savePrint = (part: Part, print: Parameters<typeof production.savePrint>[1]) => data.run(async () => void (await production.savePrint(part, print)));
  const stage = (part: Part, next: PrintStage, reason = "") => data.run(async () => void (await production.step(part, { step: "printStage", stage: next, reason })));

  const columns: Column<Part>[] = [
    { key: "order", label: "Order", width: "60px", value: (p) => p.print!.order, render: (p) => p.print!.order },
    { key: "partName", label: "Part", width: "minmax(0, 2fr)", menu: ["text"], render: (p) => <a href={partHref(p)}>{p.partName}{p.quantity > 1 ? ` × ${p.quantity}` : ""}</a> },
    { key: "filament", label: "Filament", width: "minmax(0, 1.2fr)", menu: ["text", "group"], value: (p) => p.print!.filament, render: (p) => <EditCell value={p.print!.filament} disabled={!canEdit} onSave={(v) => savePrint(p, { filament: v })} /> },
    { key: "printer", label: "Printer", width: "minmax(0, 1.2fr)", menu: ["text", "group"], value: (p) => p.print!.printer, render: (p) => <EditCell value={p.print!.printer} disabled={!canEdit} onSave={(v) => savePrint(p, { printer: v })} /> },
    { key: "est", label: "Est.", width: "110px", render: estimate },
    {
      key: "stage", label: "Status", width: "minmax(0, 1fr)", divider: true, menu: ["text", "group"], value: (p) => production.PRINT_STAGE_LABELS[p.print!.stage],
      render: (p) => (
        <StatusChip
          value={production.PRINT_STAGE_LABELS[p.print!.stage]}
          options={OPTIONS}
          disabled={!data.canMake}
          onChange={(v) => {
            const next = STAGES.find((s) => production.PRINT_STAGE_LABELS[s] === v)!;
            if (next === "failed") setFailing(p);
            else void stage(p, next);
          }}
        />
      ),
    },
  ];

  return (
    <Screen>
      <PageHeader title="Print queue" sub="3D printed parts, highest priority at the top" actions={data.canDesign && <Btn kind="primary" href="/apps/production/request?method=print">Add a print</Btn>} />
      <Message message={data.message} />
      <Note tone="blue">The order is the priority: number 1, at the top, prints first. Drag a row by ⋮⋮ (or use the arrows) to change the order. Click a status to change it, or any other cell to edit it.</Note>
      <DataTable
        columns={columns}
        rows={prints}
        rowKey={(p) => p._id}
        statusKey="stage"
        empty="The print queue is empty."
        onReorder={canEdit ? (rows) => void data.run(() => production.saveQueueOrder(rows.map((r) => r._id))) : undefined}
      />
      {failing && (
        <Ask
          title={`${failing.partName} failed`}
          label="What went wrong?"
          confirm="Back in the queue"
          onCancel={() => setFailing(null)}
          onSubmit={(reason) => {
            const part = failing;
            setFailing(null);
            void stage(part, "failed", reason);
          }}
        />
      )}
    </Screen>
  );
}
