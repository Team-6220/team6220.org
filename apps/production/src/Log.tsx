// Manufacturing > Log: everything that happened to parts, by day. Filter by what happened, subassembly, or person.
import { useMemo, useState } from "react";
import { DataTable, PageHeader, Chips, Screen, Section, Toggle, type Column } from "@team6220/ui";
import type { PartEvent } from "@team6220/data";
import { EVENT_WORDS } from "./PartPage";
import { partHref, type ProductionData } from "./shared";

const FILTERS = [
  { id: "", label: "All events" }, { id: "claimed", label: "Claimed" }, { id: "finished", label: "Finished" }, { id: "paused", label: "Paused" },
  { id: "cancelled", label: "Cancelled" }, { id: "edited", label: "Edited" }, { id: "comment", label: "Comments" },
];

const dayName = (iso: string) => {
  const day = new Date(iso);
  const today = new Date();
  const diff = Math.round((new Date(today.toDateString()).getTime() - new Date(day.toDateString()).getTime()) / 864e5);
  const full = day.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
  return diff === 0 ? `Today · ${full}` : diff === 1 ? `Yesterday · ${full}` : full;
};
const timeTaken = (minutes: number) => (minutes ? `${Math.floor(minutes / 60) ? `${Math.floor(minutes / 60)} h ` : ""}${String(minutes % 60).padStart(Math.floor(minutes / 60) ? 2 : 1, "0")} m` : "—");

export function Log({ data }: { data: ProductionData }) {
  const [kind, setKind] = useState("");
  const [group, setGroup] = useState("");
  const [person, setPerson] = useState("");
  const [mine, setMine] = useState(false);
  const [search, setSearch] = useState("");
  const parts = useMemo(() => new Map(data.parts.map((p) => [p._id, p])), [data.parts]);
  const people = [...new Set(data.events.map((e) => e.name))].sort();

  const shown = data.events.filter((e) => {
    const part = parts.get(e.partId);
    const wanted = kind === "cancelled" ? e.kind === "cancelled" || e.kind === "cancel-requested" : !kind || e.kind === kind;
    const text = `${e.partName} ${e.name} ${e.text}`.toLowerCase();
    return wanted && (!group || part?.subassembly === group) && (!person || e.name === person) && (!mine || e.memberId === data.me.id) && (!search || text.includes(search.toLowerCase()));
  });
  const days = [...new Set(shown.map((e) => dayName(e.at)))].map((day) => ({ day, events: shown.filter((e) => dayName(e.at) === day) }));

  const columns: Column<PartEvent>[] = [
    { key: "partName", label: "Task", width: "minmax(0, 2fr)", render: (e) => (parts.get(e.partId) ? <a href={partHref({ _id: e.partId })}>{e.partName}</a> : e.partName) },
    { key: "kind", label: "Event", width: "minmax(0, 1.4fr)", value: (e) => EVENT_WORDS[e.kind] ?? e.kind, render: (e) => `${EVENT_WORDS[e.kind] ?? e.kind}${e.kind !== "claimed" && e.text ? ` · ${e.text}` : ""}` },
    { key: "name", label: "Who", width: "minmax(0, 1fr)" },
    { key: "at", label: "Date", width: "minmax(0, 1.2fr)", render: (e) => new Date(e.at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) },
    { key: "minutes", label: "Time taken", width: "100px", render: (e) => timeTaken(e.minutes) },
  ];

  return (
    <Screen>
      <PageHeader title="Log" sub="Parts and 3D prints · claimed, finished, paused, cancelled, and edited" />
      <div className="prod__filters">
        <input className="k-input prod__search" type="search" placeholder="Search a part or a person" aria-label="Search" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Chips items={FILTERS} value={kind} onChange={setKind} />
        <select className="k-input" aria-label="Subassembly" value={group} onChange={(e) => setGroup(e.target.value)}>
          <option value="">Subassembly</option>
          {data.subassemblies.map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="k-input" aria-label="People" value={person} onChange={(e) => setPerson(e.target.value)}>
          <option value="">People</option>
          {people.map((n) => <option key={n}>{n}</option>)}
        </select>
        <Toggle label="Just my tasks" checked={mine} onChange={setMine} />
      </div>
      {days.length === 0 && <p className="k-hint">Nothing matches.</p>}
      {days.map(({ day, events }) => (
        <Section key={day} title={day}>
          <DataTable columns={columns} rows={events} rowKey={(e) => e._id} empty="" />
        </Section>
      ))}
    </Screen>
  );
}
