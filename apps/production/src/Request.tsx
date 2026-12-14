// Design > Request a part. Pick how it will be made first; the rest of the form follows.
// Replaces the Production Form (Google Form). Only Design and Leads can submit (the server checks the badge).
import { useState } from "react";
import { production, type FileLink, type PartMethod, type PartRequest } from "@team6220/data";
import { Box, Btn, Field, Fields, Note, PageHeader, Screen } from "@team6220/ui";
import { FileField } from "./FileField";
import { Message, type ProductionData } from "./shared";

const METHODS: PartMethod[] = ["handmade", "shapeoko", "print"];

const blank = (method: PartMethod, task: { taskId: string; projectId: string }): PartRequest => ({
  partName: "", projectId: task.projectId, taskId: task.taskId, subassembly: "", cadLink: "", files: [],
  material: production.MATERIALS[method][0], thickness: "", length: 0, width: 0, quantity: 1, method,
  accuracy: "±1/16 in", priority: "normal", dueDate: "", details: "", print: { filament: production.MATERIALS.print[0] },
});

/** Tube and shaft are cut to a length; sheet and brackets are cut to a size. */
const isLinear = (material: string) => /tube|shaft|angle/i.test(material);
const isSheet = (material: string) => /sheet/i.test(material);
const isHex = (material: string) => /hex/i.test(material);

export function Request({ data }: { data: ProductionData }) {
  const forTask = (() => {
    const query = new URLSearchParams(location.search);
    return { taskId: query.get("task") ?? "", projectId: query.get("project") ?? "" };
  })();
  const [draft, setDraft] = useState<PartRequest>(() => blank("handmade", forTask));
  const [strength, setStrength] = useState("");
  // Filament: one of the list, or "Other" with its own box.
  const [otherFilament, setOtherFilament] = useState(false);
  const [busy, setBusy] = useState(false);
  const set = (change: Partial<PartRequest>) => setDraft((d) => ({ ...d, ...change }));
  const method = draft.method;
  const hasTask = !!draft.taskId;

  if (!data.canDesign) {
    return (
      <Screen>
        <PageHeader title="Request a part" />
        <Note>Only Design and Leads can request parts. Ask someone on Design to request it, or ask a lead to add you to the Design subteam.</Note>
      </Screen>
    );
  }

  const pickMethod = (next: PartMethod) => {
    set({ method: next, material: production.MATERIALS[next][0], thickness: "", print: next === "print" ? { filament: production.MATERIALS.print[0] } : undefined });
    setOtherFilament(false);
  };
  const pickTask = (taskId: string) => {
    const task = data.tasks.find((t) => t._id === taskId);
    set({ taskId, projectId: task?.projectId ?? "", dueDate: task?.dueDate ?? draft.dueDate });
  };
  const addFile = (file: FileLink | null) => set({ files: file ? [file] : [] });

  async function submit() {
    setBusy(true);
    const details = [strength.trim() && `Strength: ${strength.trim()}`, draft.details.trim()].filter(Boolean).join("\n");
    const ok = await data.run(async () => `Submitted ${production.partLabel((await production.requestParts([{ ...draft, details }]))[0])}.`);
    setBusy(false);
    if (!ok) return;
    setDraft((d) => ({ ...blank(d.method, { taskId: d.taskId, projectId: d.projectId }), subassembly: d.subassembly, dueDate: d.dueDate }));
    setStrength("");
  }

  return (
    <Screen>
      <PageHeader title="Request a part" sub="Pick how it will be made first; the rest of the form follows" />
      <Message message={data.message} />
      <Box className="k-form">
        <Fields cols={2}>
          <Field label="Part name (same as in CAD)"><input className="k-input" value={draft.partName} onChange={(e) => set({ partName: e.target.value })} /></Field>
          <Field label="Subassembly" hint="Elevator, Intake… so the Tracker can group the parts.">
            <input className="k-input" list="prod-subassemblies" value={draft.subassembly} onChange={(e) => set({ subassembly: e.target.value })} />
            <datalist id="prod-subassemblies">{data.subassemblies.map((s) => <option key={s} value={s} />)}</datalist>
          </Field>
          <Field label="Task" hint={hasTask ? "The part is linked to this task. Its project, due date, and urgency come from the task." : "Optional. Link the part to a task and it follows the task."} wide>
            <select className="k-input" value={draft.taskId} onChange={(e) => pickTask(e.target.value)}>
              <option value="">No task</option>
              {data.tasks.filter((t) => t.status !== "done" && t.status !== "cancelled").map((t) => <option key={t._id} value={t._id}>{data.taskName(t._id)}</option>)}
            </select>
          </Field>
          {!hasTask && (
            <>
              <Field label="Project">
                <select className="k-input" value={draft.projectId} onChange={(e) => set({ projectId: e.target.value })}>
                  <option value="">No project</option>
                  {data.projects.map((p) => <option key={p._id} value={p._id}>{p.name}</option>)}
                </select>
              </Field>
              <Field label="Needed by"><input className="k-input" type="date" value={draft.dueDate} onChange={(e) => set({ dueDate: e.target.value })} /></Field>
              <Field label="Urgency">
                <select className="k-input" value={draft.priority} onChange={(e) => set({ priority: e.target.value as PartRequest["priority"] })}>
                  {(Object.keys(production.PRIORITY_LABELS) as PartRequest["priority"][]).map((p) => <option key={p} value={p}>{production.PRIORITY_LABELS[p]}</option>)}
                </select>
              </Field>
            </>
          )}
        </Fields>
      </Box>

      <Box className="k-form">
        <fieldset className="prod__methods">
          <legend className="k-label">How will it be made?</legend>
          {METHODS.map((m) => (
            <label key={m} className="prod__method">
              <input type="radio" name="method" checked={method === m} onChange={() => pickMethod(m)} />
              {production.METHOD_LABELS[m]}
            </label>
          ))}
        </fieldset>
        <Fields cols={2}>
          <Field label={method === "print" ? "Filament" : "Material"}>
            {method === "print" ? (
              <>
                <select className="k-input" value={otherFilament ? "Other" : draft.print?.filament ?? ""} onChange={(e) => {
                  const other = e.target.value === "Other";
                  setOtherFilament(other);
                  set({ material: other ? "" : e.target.value, print: { ...draft.print, filament: other ? "" : e.target.value } });
                }}>
                  {production.MATERIALS.print.map((m) => <option key={m}>{m}</option>)}
                  <option value="Other">Other</option>
                </select>
                {otherFilament && (
                  <input className="k-input" aria-label="Which filament?" placeholder="Which filament? (for example Nylon, ASA, carbon fiber)" value={draft.print?.filament ?? ""}
                    onChange={(e) => set({ material: e.target.value, print: { ...draft.print, filament: e.target.value } })} />
                )}
              </>
            ) : (
              <select className="k-input" value={draft.material} onChange={(e) => set({ material: e.target.value, thickness: "" })}>
                {production.MATERIALS[method].map((m) => <option key={m}>{m}</option>)}
              </select>
            )}
          </Field>
          {method !== "print" && (isSheet(draft.material) || /tube|angle/i.test(draft.material)) && (
            <Field label="Thickness" hint={/tube|angle/i.test(draft.material) ? "For a tube, the wall thickness." : undefined}>
              <select className="k-input" value={draft.thickness} onChange={(e) => set({ thickness: e.target.value })}>
                <option value="">Pick one</option>
                {production.THICKNESSES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          )}
          {method !== "print" && isHex(draft.material) && (
            <Field label="Diameter" hint="Across the flats.">
              <select className="k-input" value={draft.thickness} onChange={(e) => set({ thickness: e.target.value })}>
                <option value="">Pick one</option>
                {production.HEX_SIZES.map((t) => <option key={t}>{t}</option>)}
              </select>
            </Field>
          )}
          {method !== "print" && (
            <Field label={isLinear(draft.material) ? "Length (in)" : "Size (in)"} hint="Lets the Cut planner place it on stock.">
              <span className="prod__size">
                <input className="k-input" inputMode="decimal" aria-label="Length in inches" value={draft.length || ""} onChange={(e) => set({ length: Number(e.target.value) || 0 })} />
                {!isLinear(draft.material) && (
                  <>
                    <span aria-hidden="true">×</span>
                    <input className="k-input" inputMode="decimal" aria-label="Width in inches" value={draft.width || ""} onChange={(e) => set({ width: Number(e.target.value) || 0 })} />
                  </>
                )}
              </span>
            </Field>
          )}
          <Field label="How strong does it need to be?" wide><textarea className="k-input" rows={2} value={strength} onChange={(e) => setStrength(e.target.value)} /></Field>
          <Field label="Quantity"><input className="k-input" inputMode="numeric" value={draft.quantity || ""} onChange={(e) => set({ quantity: Math.floor(Number(e.target.value)) || 0 })} /></Field>
          {method !== "print" && (
            <Field label="Accuracy">
              <select className="k-input" value={draft.accuracy} onChange={(e) => set({ accuracy: e.target.value })}>
                {production.ACCURACIES.map((a) => <option key={a}>{a}</option>)}
              </select>
            </Field>
          )}
          <Field label="CAD link" hint="Link to the Part Studio or Assembly tab the part is in, so whoever makes it can see where it goes." wide>
            <input className="k-input" placeholder="cad.onshape.com/…" value={draft.cadLink} onChange={(e) => set({ cadLink: e.target.value })} />
          </Field>
          {method === "print" && <FileField label="STL file" kind="stl" file={draft.files[0] ?? null} onChange={addFile} />}
          {method === "shapeoko" && <FileField label="STEP file" kind="step" file={draft.files[0] ?? null} onChange={addFile} />}
          {method === "handmade" && <FileField label="Drawing or STEP file (optional)" kind="drawing" file={draft.files[0] ?? null} onChange={addFile} />}
          <Field label="Notes" wide><textarea className="k-input" rows={3} value={draft.details} onChange={(e) => set({ details: e.target.value })} /></Field>
        </Fields>
        {method === "shapeoko" && <Note tone="blue">Shapeoko parts go to Shapeoko pending first. Manufacturing is notified to set the stock and toolpath; then the part shows as Open in the Tracker.</Note>}
        <div><Btn kind="primary" onClick={() => void submit()} disabled={busy}>Request part</Btn></div>
      </Box>
    </Screen>
  );
}
