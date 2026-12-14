// Moving tasks in and out of Icarus: the team's old Gantt sheets (CSV or XLSX) and the .icarus file (plain JSON).
// Everything here only reads and writes text; apps/icarus/src/exchange.ts does the file picking and saving.
import { parseCsv } from "../business/csv";
import { STATUS_ICONS, STATUS_LABELS } from "./gantt";
import { addDays, isDate } from "./dates";
import type { Task, TaskStatus } from "./types";

/** A task as it travels in a file. Subtasks point at their parent by `key` (the t-number the task had). */
export interface FileTask {
  key: string;
  parentKey: string;
  title: string;
  /** Names, not ids: ids mean nothing on another site. */
  owners: string[];
  subteams: string[];
  status: TaskStatus;
  startDate: string;
  dueDate: string;
  notes: string;
  description: string;
  labels: string[];
  /** The project's name, or "". */
  project: string;
}

export interface IcarusFile {
  format: "icarus";
  version: 1;
  exportedAt: string;
  season: { name: string; startDate: string; endDate: string };
  tasks: FileTask[];
  milestones: { name: string; date: string; subteams: string[] }[];
  projects: { name: string; description: string; subteams: string[]; startDate: string; endDate: string; color: string }[];
}

// ----- the .icarus file -----

export function toIcarusFile(input: {
  season: { name: string; startDate: string; endDate: string };
  tasks: Task[];
  milestones: { name: string; date: string; subteams: string[] }[];
  projects: { _id: string; name: string; description: string; subteams: string[]; startDate: string; endDate: string; color?: string }[];
  people: { memberId: string; name: string }[];
  now?: string;
}): IcarusFile {
  const person = (id: string) => input.people.find((p) => p.memberId === id)?.name ?? "";
  const byId = new Map(input.tasks.map((t) => [t._id, t]));
  const used = new Set(input.tasks.map((t) => t.projectId).filter(Boolean));
  return {
    format: "icarus",
    version: 1,
    exportedAt: input.now ?? new Date().toISOString(),
    season: { ...input.season },
    tasks: input.tasks.map((t) => ({
      key: t.number,
      parentKey: byId.get(t.parentId)?.number ?? "",
      title: t.title,
      owners: t.ownerIds.map(person).filter(Boolean),
      subteams: t.subteams,
      status: t.status,
      startDate: t.startDate,
      dueDate: t.dueDate,
      notes: t.notes,
      description: t.description,
      labels: t.labels ?? [],
      project: input.projects.find((p) => p._id === t.projectId)?.name ?? "",
    })),
    milestones: input.milestones.map(({ name, date, subteams }) => ({ name, date, subteams })),
    projects: input.projects.filter((p) => used.has(p._id)).map(({ name, description, subteams, startDate, endDate, color }) => ({ name, description, subteams, startDate, endDate, color: color ?? "" })),
  };
}

/** Reads a .icarus file, and says what is wrong when it isn't one. */
export function parseIcarusFile(text: string): IcarusFile {
  let raw: Partial<IcarusFile>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error("That file isn't an Icarus export (it isn't readable text).");
  }
  if (raw?.format !== "icarus" || !Array.isArray(raw.tasks)) throw new Error("That file isn't an Icarus export.");
  if (raw.version !== 1) throw new Error("That Icarus export is from a newer version of the site.");
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  const date = (v: unknown) => (typeof v === "string" && isDate(v) ? v : "");
  const statuses: TaskStatus[] = ["not-started", "in-progress", "done", "cancelled"];
  return {
    format: "icarus",
    version: 1,
    exportedAt: str(raw.exportedAt),
    season: { name: str(raw.season?.name), startDate: date(raw.season?.startDate), endDate: date(raw.season?.endDate) },
    tasks: raw.tasks.map((t) => ({
      key: str(t.key), parentKey: str(t.parentKey), title: str(t.title).trim(), owners: list(t.owners), subteams: list(t.subteams),
      status: statuses.includes(t.status) ? t.status : "not-started", startDate: date(t.startDate), dueDate: date(t.dueDate),
      notes: str(t.notes), description: str(t.description), labels: list(t.labels), project: str(t.project),
    })).filter((t) => t.title),
    milestones: (raw.milestones ?? []).map((m) => ({ name: str(m.name), date: date(m.date), subteams: list(m.subteams) })).filter((m) => m.name && m.date),
    projects: (raw.projects ?? []).map((p) => ({ name: str(p.name), description: str(p.description), subteams: list(p.subteams), startDate: date(p.startDate), endDate: date(p.endDate), color: str(p.color) })).filter((p) => p.name),
  };
}

// ----- the old sheets -----

const normal = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
const COLUMNS: Record<string, "task" | "owners" | "notes" | "status" | "start" | "due"> = {
  task: "task", tasks: "task", name: "task", owner: "owners", owners: "owners", ownersplural: "owners", assignedto: "owners", notes: "notes",
  status: "status", start: "start", startdate: "start", begin: "start", due: "due", duedate: "due", end: "due", enddate: "due", finish: "due",
};

/** "1/9", "1/9/27", "1/9/2027", "Jan 9", "2027-01-09" -> yyyy-mm-dd. A date with no year is the first such day on or after the season starts. */
export function parseSheetDate(text: string, seasonStart: string): string {
  const t = text.trim();
  if (!t) return "";
  if (isDate(t)) return t;
  const iso = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  const us = t.match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  const named = t.match(/^([A-Za-z]{3,9})\.? (\d{1,2})(?:,? (\d{4}))?$/);
  let month = 0, day = 0, year = 0;
  if (iso) [year, month, day] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
  else if (us) [month, day, year] = [Number(us[1]), Number(us[2]), us[3] ? Number(us[3]) : 0];
  else if (named) {
    month = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"].indexOf(named[1].slice(0, 3).toLowerCase()) + 1;
    [day, year] = [Number(named[2]), named[3] ? Number(named[3]) : 0];
  } else return "";
  if (!month || month > 12 || !day || day > 31) return "";
  if (year && year < 100) year += 2000;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (!year) {
    const startYear = Number(seasonStart.slice(0, 4));
    year = `${startYear}-${pad(month)}-${pad(day)}` >= seasonStart ? startYear : startYear + 1;
  }
  const out = `${year}-${pad(month)}-${pad(day)}`;
  return isDate(out) ? out : "";
}

/** The status from an icon ("✅"), or a word ("Done", "In progress"). */
export function parseSheetStatus(text: string): TaskStatus {
  const t = text.trim().toLowerCase();
  for (const status of Object.keys(STATUS_ICONS) as TaskStatus[]) if (t.includes(STATUS_ICONS[status]) || t === STATUS_LABELS[status].toLowerCase()) return status;
  if (/(done|complete|finish)/.test(t)) return "done";
  if (/(progress|working|started|doing)/.test(t) && !/not/.test(t)) return "in-progress";
  if (/(cancel|drop|skip)/.test(t)) return "cancelled";
  return "not-started";
}

/**
 * The rows of an old Gantt sheet. The first row with a TASK column names the columns (any order, loosely matched). A row with
 * only a task cell that is a subteam's name starts that subteam; "t12 Title" keeps its number as the key and "t12.1 ..." is
 * a subtask of t12. Rows that are only the date header are skipped.
 */
export function parseSheet(rows: string[][], options: { seasonStart: string; subteams: string[] }): FileTask[] {
  const headerAt = rows.findIndex((r) => r.some((c) => COLUMNS[normal(c)] === "task"));
  if (headerAt === -1) throw new Error("This doesn't look like a task sheet: there is no TASK column.");
  const where: Partial<Record<"task" | "owners" | "notes" | "status" | "start" | "due", number>> = {};
  rows[headerAt].forEach((c, i) => { const kind = COLUMNS[normal(c)]; if (kind && where[kind] === undefined) where[kind] = i; });
  const cell = (row: string[], kind: keyof typeof where) => (where[kind] === undefined ? "" : (row[where[kind]!] ?? "").trim());
  const subteamNamed = (text: string) => options.subteams.find((s) => normal(s) === normal(text));
  const out: FileTask[] = [];
  let group = "";
  rows.slice(headerAt + 1).forEach((row) => {
    const text = cell(row, "task");
    if (!text) return;
    const others = row.filter((c, i) => i !== where.task && c.trim()).length;
    if (!others && subteamNamed(text)) { group = subteamNamed(text)!; return; }
    const numbered = text.match(/^t(\d+(?:\.\d+)*)\s+(.*)$/i);
    const key = numbered?.[1] ?? "";
    out.push({
      key,
      parentKey: key.includes(".") ? key.slice(0, key.lastIndexOf(".")) : "",
      title: (numbered?.[2] ?? text).trim(),
      owners: cell(row, "owners").split(/[,&/]|\band\b/i).map((s) => s.trim()).filter(Boolean),
      subteams: group ? [group] : [],
      status: parseSheetStatus(cell(row, "status")),
      startDate: parseSheetDate(cell(row, "start"), options.seasonStart),
      dueDate: parseSheetDate(cell(row, "due"), options.seasonStart),
      notes: cell(row, "notes"),
      description: "",
      labels: [],
      project: "",
    });
  });
  if (!out.length) throw new Error("The sheet has a TASK column but no tasks under it.");
  return out;
}

// ----- XLSX (a zip of XML files), read without a library -----

const u16 = (b: Uint8Array, o: number) => b[o] | (b[o + 1] << 8);
const u32 = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** The text files inside a zip, by name. Only the parts of the zip format an .xlsx uses (stored or deflated entries). */
async function unzipText(bytes: Uint8Array, wanted: (name: string) => boolean): Promise<Map<string, string>> {
  let end = bytes.length - 22;
  while (end >= 0 && u32(bytes, end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("That file isn't an .xlsx workbook.");
  const count = u16(bytes, end + 10);
  let at = u32(bytes, end + 16);
  const out = new Map<string, string>();
  for (let i = 0; i < count; i++) {
    if (u32(bytes, at) !== 0x02014b50) break;
    const method = u16(bytes, at + 10), size = u32(bytes, at + 20), nameLength = u16(bytes, at + 28), extra = u16(bytes, at + 30), comment = u16(bytes, at + 32), local = u32(bytes, at + 42);
    const name = new TextDecoder().decode(bytes.slice(at + 46, at + 46 + nameLength));
    if (wanted(name)) {
      const start = local + 30 + u16(bytes, local + 26) + u16(bytes, local + 28);
      const raw = bytes.slice(start, start + size);
      out.set(name, new TextDecoder().decode(method === 0 ? raw : await inflate(raw)));
    }
    at += 46 + nameLength + extra + comment;
  }
  return out;
}

const unescapeXml = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/&amp;/g, "&");
const column = (ref: string) => [...ref.replace(/\d+/g, "")].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** The first sheet of an .xlsx workbook as rows of text. Date cells become yyyy-mm-dd. */
export async function readXlsxRows(bytes: Uint8Array): Promise<string[][]> {
  const files = await unzipText(bytes, (n) => n === "xl/sharedStrings.xml" || n === "xl/styles.xml" || /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  const sheetName = [...files.keys()].filter((n) => n.startsWith("xl/worksheets/")).sort()[0];
  if (!sheetName) throw new Error("That workbook has no sheets.");
  const strings = [...(files.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => unescapeXml([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join("")));
  // Which style numbers are dates: a built-in date format (14-22) or a custom one that mentions d/m/y.
  const styles = files.get("xl/styles.xml") ?? "";
  const custom = new Map([...styles.matchAll(/<numFmt numFmtId="(\d+)" formatCode="([^"]*)"/g)].map((m) => [Number(m[1]), m[2]]));
  const cellXfs = (styles.match(/<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/)?.[1] ?? "").match(/<xf [^>]*>/g) ?? [];
  const isDateStyle = cellXfs.map((xf) => {
    const id = Number(xf.match(/numFmtId="(\d+)"/)?.[1] ?? 0);
    return (id >= 14 && id <= 22) || (custom.has(id) && /[dmy]/i.test(custom.get(id)!.replace(/"[^"]*"/g, "")));
  });
  const rows: string[][] = [];
  for (const row of files.get(sheetName)!.matchAll(/<row [^>]*>([\s\S]*?)<\/row>/g)) {
    const cells: string[] = [];
    for (const c of row[1].matchAll(/<c ([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = c[1].match(/r="([A-Z]+\d+)"/)?.[1] ?? "";
      const type = c[1].match(/t="(\w+)"/)?.[1] ?? "";
      const style = Number(c[1].match(/s="(\d+)"/)?.[1] ?? 0);
      const raw = c[2]?.match(/<v>([\s\S]*?)<\/v>/)?.[1] ?? c[2]?.match(/<t[^>]*>([\s\S]*?)<\/t>/)?.[1] ?? "";
      let value = type === "s" ? strings[Number(raw)] ?? "" : unescapeXml(raw);
      if (type !== "s" && type !== "str" && type !== "inlineStr" && isDateStyle[style] && /^\d+(\.\d+)?$/.test(value)) value = addDays("1899-12-30", Math.floor(Number(value)));
      cells[column(ref)] = value;
    }
    rows.push(Array.from(cells, (v) => v ?? ""));
  }
  return rows;
}

/** A file picked on the Gantt screen: the sheet's rows, or the .icarus content. */
export async function readTaskFile(name: string, bytes: Uint8Array, options: { seasonStart: string; subteams: string[] }): Promise<{ file?: IcarusFile; tasks: FileTask[] }> {
  if (/\.(icarus|json)$/i.test(name)) {
    const file = parseIcarusFile(new TextDecoder().decode(bytes));
    return { file, tasks: file.tasks };
  }
  const rows = /\.xlsx$/i.test(name) ? await readXlsxRows(bytes) : parseCsv(new TextDecoder().decode(bytes));
  return { tasks: parseSheet(rows, options) };
}
