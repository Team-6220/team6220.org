// Starting things (leads): an order inside a BOM, or a whole new BOM. Either can start from an old BOM sheet saved as a CSV.
import { useState } from "react";
import { bom } from "@team6220/data";
import { ProjectPicker, Btn, Field, Fields, Note, PageHeader, Screen } from "@team6220/ui";
import type { BomData } from "./Bom";

/** A sheet tab (CSV), read and checked, with what was understood shown before anything is saved. */
async function readSheet(file: File): Promise<bom.ImportedOrder | null> {
  const imported = bom.parseSheetRows(bom.parseCsv(await file.text()));
  const count = imported.sections.reduce((n, s) => n + s.lines.length, 0);
  const warnings = imported.warnings.length ? `\n\n${imported.warnings.join("\n")}` : "";
  return window.confirm(`Import ${count} lines from ${imported.sections.length} vendors?${warnings}`) ? imported : null;
}

export function NewOrder({ data }: { data: BomData }) {
  const [projectId, setProjectId] = useState("");
  const [customName, setCustomName] = useState("");
  if (!data.me.roles.lead) return <Screen><PageHeader title="New order" /><Note>Only leads start orders.</Note></Screen>;
  const go = (id: string) => location.assign(`/apps/bom/order?o=${id}`);
  return (
    <Screen>
      <PageHeader title="New order" sub="An order is one round of buying. It starts empty: add vendors as you need them." />
      <div className="k-box bo-form">
        <Fields cols={1}>
          <ProjectPicker label="Project (optional)" projects={data.projects} value={projectId} onChange={setProjectId} />
          <Field label="Custom name (optional)" hint="Leave empty for “Order 3”, or the project's name and a number.">
            <input className="k-input" value={customName} onChange={(e) => setCustomName(e.target.value)} maxLength={80} />
          </Field>
        </Fields>
        <div className="bo-btns">
          <Btn kind="primary" onClick={() => void data.act(async () => go((await bom.createOrder({ bomId: data.bomId, projectId, customName }))._id))}>Create order</Btn>
          <label className="k-btn">
            Import a sheet tab (CSV)
            <input type="file" accept=".csv,text/csv" hidden onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void data.act(async () => {
                const imported = await readSheet(file);
                if (imported) go((await bom.importOrder(data.bomId, customName || file.name.replace(/\.csv$/i, ""), imported))._id);
              });
            }} />
          </label>
        </div>
      </div>
    </Screen>
  );
}

export function NewBom({ data }: { data: BomData }) {
  const year = new Date().getFullYear();
  const [name, setName] = useState(`${year + 1} Competition BOM`);
  const [season, setSeason] = useState(String(year + 1));
  if (!data.me.roles.lead) return <Screen><PageHeader title="New BOM" /><Note>Only leads start a BOM.</Note></Screen>;
  const create = (file?: File) => void data.act(async () => {
    const imported = file ? await readSheet(file) : null;
    const made = await bom.saveBom({ name: name.trim(), season: season.trim() });
    localStorage.setItem("team6220.bom.bom", made._id);
    if (imported && file) await bom.importOrder(made._id, file.name.replace(/\.csv$/i, ""), imported);
    location.assign("/apps/bom");
  });
  return (
    <Screen>
      <PageHeader title="New BOM" sub="Leads create a BOM per season, then orders inside it" />
      <div className="k-box bo-form">
        <Fields cols={1}>
          <Field label="Name"><input className="k-input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} /></Field>
          <Field label="Season"><input className="k-input" value={season} onChange={(e) => setSeason(e.target.value)} maxLength={40} placeholder="2027" /></Field>
        </Fields>
        <div className="bo-btns">
          <Btn kind="primary" disabled={!name.trim()} onClick={() => create()}>Create BOM</Btn>
          <label className="k-btn">
            Create it from an old sheet (CSV)
            <input type="file" accept=".csv,text/csv" hidden disabled={!name.trim()} onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) create(file); }} />
          </label>
        </div>
      </div>
    </Screen>
  );
}
