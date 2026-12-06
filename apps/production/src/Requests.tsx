// Design > Requests: every part requested this season, newest first. Click a cell to edit it (your own requests, or anyone's if you are a lead).
import { useState } from "react";
import { production, type Part } from "@team6220/data";
import { Btn, DataTable, PageHeader, Screen, StatusChip, Toggle, type Column } from "@team6220/ui";
import { EditCell } from "./EditCell";
import { Message, partHref, shortDate, STATUS_TONES, statusLabel, type ProductionData } from "./shared";

export function Requests({ data }: { data: ProductionData }) {
  const [mine, setMine] = useState(false);
  const { me } = data;
  const rows = data.parts.filter((p) => !mine || p.designerId === me.id);
  const canEdit = (p: Part) => data.canDesign && (me.roles.lead || p.designerId === me.id);
  const save = (part: Part, changes: Parameters<typeof production.saveChanges>[1]) => data.run(async () => void (await production.saveChanges(part, changes)));

  const columns: Column<Part>[] = [
    { key: "requested", label: "Requested", width: "90px", menu: ["date"], value: (p) => p.createdAt, render: (p) => shortDate(p.createdAt) },
    { key: "partName", label: "Part", width: "minmax(0, 2fr)", menu: ["text"], render: (p) => <span className="prod__part"><a href={partHref(p)}>{production.partLabel(p)}</a> <EditCell value={p.partName} disabled={!canEdit(p)} onSave={(v) => save(p, { partName: v })} /></span> },
    { key: "task", label: "Task", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (p) => data.taskName(p.taskId), render: (p) => (p.taskId ? <a href={`/apps/icarus/task?t=${encodeURIComponent(p.taskId)}`}>{data.taskName(p.taskId).split(" ")[0]}</a> : "") },
    { key: "method", label: "Method", width: "minmax(0, 1fr)", menu: ["text", "group"], value: (p) => production.METHOD_LABELS[p.method], render: (p) => production.METHOD_LABELS[p.method] },
    { key: "material", label: "Material", width: "minmax(0, 1.4fr)", menu: ["text", "group"], value: (p) => `${p.material} ${p.thickness}`.trim(), render: (p) => <EditCell value={`${p.material} ${p.thickness}`.trim()} disabled hint="Material changes: cancel and request again" /> },
    { key: "quantity", label: "Qty", width: "70px", menu: ["num"], render: (p) => <EditCell number value={p.quantity} disabled={!canEdit(p)} onSave={(v) => save(p, { quantity: Math.floor(Number(v)) })} /> },
    {
      key: "status", label: "Status", width: "minmax(9rem, 1.3fr)", menu: ["text", "group"], divider: true, value: (p) => statusLabel(p.status),
      render: (p) => {
        const options = [{ label: statusLabel(p.status), tone: STATUS_TONES[p.status] }, ...(canEdit(p) && ["open", "in-progress", "paused", "pending-setup"].includes(p.status) ? [{ label: "Cancel requested", tone: STATUS_TONES["cancel-requested"] }] : [])];
        return (
          <StatusChip
            value={statusLabel(p.status)}
            options={options}
            disabled={options.length < 2}
            onChange={(v) => v === "Cancel requested" && void data.run(async () => { await production.cancelPart(p); return `Asked to cancel ${p.partName}.`; })}
          />
        );
      },
    },
    { key: "designer", label: "Requested by", width: "minmax(0, 1.2fr)", menu: ["text", "group"], value: (p) => p.designerName, render: (p) => p.designerName },
  ];

  return (
    <Screen>
      <PageHeader title="Requests" sub="Every part requested this season, newest first. Click a cell to edit it: your own requests, or anyone's if you are a lead." actions={data.canDesign && <Btn kind="primary" href="/apps/production/request">Request a part</Btn>} />
      <Message message={data.message} />
      <Toggle label="Just my requests" checked={mine} onChange={setMine} />
      <DataTable columns={columns} rows={rows} rowKey={(p) => p._id} sort={{ key: "requested", dir: "desc" }} statusKey="status" empty={mine ? "You haven't requested any parts yet." : "No parts have been requested yet."} />
    </Screen>
  );
}
