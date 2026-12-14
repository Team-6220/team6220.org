// The Gantt screen's Import and Export buttons: picking a file, and saving one.
import { icarus, ops } from "@team6220/data";
import type { IcarusScreenData } from "./shared";

export type ExportKind = "csv" | "icarus" | "print";

function save(filename: string, text: string, type: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = filename;
  link.click();
  URL.revokeObjectURL(link.href);
}

export function exportFile(kind: ExportKind, data: IcarusScreenData): void {
  const { season, tasks, people, projects } = data;
  if (kind === "print") return window.print();
  if (!season) return;
  const name = season.name.replace(/[^\w.-]+/g, "-");
  if (kind === "csv") return save(`${name}.csv`, ops.toCsv(icarus.tasksToSheetRows(tasks, people)), "text/csv");
  const file = icarus.toIcarusFile({
    season,
    tasks,
    milestones: data.data.milestones.filter((m) => m.seasonId === season._id),
    projects,
    people,
  });
  save(`${name}.icarus`, JSON.stringify(file, null, 2), "application/json");
}

/** Reads an old sheet (CSV, XLSX) or a .icarus file and adds its tasks to the season on screen. Returns what to tell the person. */
export async function importFile(file: File, data: IcarusScreenData): Promise<string> {
  const { season, me, people, projects } = data;
  if (!season) throw new Error("There is no season to import into. A lead can create one on Plan the season.");
  if (!me.roles.team) throw new Error("Only team members can import tasks.");
  const { file: icarusFile, tasks } = await icarus.readTaskFile(file.name, new Uint8Array(await file.arrayBuffer()), { seasonStart: season.startDate, subteams: data.subteams });
  // Projects named in a .icarus file are created when a Lead imports it; for anyone else those tasks just have no project.
  const projectIds = new Map(projects.map((p) => [p.name.toLowerCase(), p._id]));
  if (icarusFile && me.roles.lead) {
    for (const p of icarusFile.projects) {
      if (!projectIds.has(p.name.toLowerCase())) projectIds.set(p.name.toLowerCase(), (await ops.saveProject({ ...p })) ._id);
    }
  }
  const result = await icarus.importTasks(tasks, { season, me, existing: data.data.tasks, people, projectIds });
  const unknown = result.unknownOwners.length ? ` Not on the team, so left unassigned: ${result.unknownOwners.join(", ")}.` : "";
  return `Imported ${result.added} task${result.added === 1 ? "" : "s"} from ${file.name}${result.skipped ? ` (${result.skipped} already there)` : ""}.${unknown}`;
}
