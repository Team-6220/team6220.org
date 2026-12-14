// People (design: S_ica_people): who is on which subteam, and everyone's GitHub username. Members pick their own subteams;
// Leads, Mentors and web admins can change anyone's. Subteams are Wix badges ("Subteam: Design"): the ops API changes
// them, never the browser.
import { useState } from "react";
import { ops, type Person } from "@team6220/data";
import { Btn, Chips, DataTable, Field, Note, PageHeader, Screen, type Column } from "@team6220/ui";
import { Message, type IcarusScreenData } from "./shared";

export function People({ data }: { data: IcarusScreenData }) {
  const { me, people, subteams } = data;
  const mePerson = people.find((p) => p.memberId === me.id);
  const [mine, setMine] = useState(me.subteams);
  const [myGithub, setMyGithub] = useState(mePerson?.githubLogin ?? "");
  const [editing, setEditing] = useState("");
  const [editSubteams, setEditSubteams] = useState<string[]>([]);
  const [editLogin, setEditLogin] = useState("");
  const toggle = (list: string[], name: string) => (list.includes(name) ? list.filter((s) => s !== name) : [...list, name]);

  // Guests (signed in, not on the team) don't see the team's roster.
  if (me.roles.guest) return <Screen><PageHeader title="People" /><Note tone="warn">The team's people list is for team members.</Note></Screen>;

  function startEdit(person: Person) {
    setEditing(editing === person.memberId ? "" : person.memberId);
    setEditSubteams(person.subteams);
    setEditLogin(person.githubLogin ?? "");
  }
  const saveEdit = (person: Person) =>
    data.run(async () => {
      await ops.setSubteams([person.memberId], editSubteams);
      if (editLogin !== (person.githubLogin ?? "")) await ops.setGithubLogin(editLogin, person.memberId);
      setEditing("");
      return `Saved ${person.name}.`;
    });

  const columns: Column<Person>[] = [
    { key: "name", label: "Name", width: "minmax(0, 2fr)", menu: ["text"], render: (p) => <>{p.name} {p.username && <span className="k-hint">@{p.username}</span>}</> },
    { key: "github", label: "GitHub", width: "minmax(0, 1.2fr)", value: (p) => p.githubLogin ?? "", render: (p) => (p.githubLogin ? <a href={`https://github.com/${p.githubLogin}`} target="_blank" rel="noreferrer">{p.githubLogin}</a> : "—") },
    { key: "subteams", label: "Subteams", width: "minmax(0, 2fr)", menu: ["text", "group"], value: (p) => p.subteams.join(", "), render: (p) => p.subteams.join(", ") || "—" },
  ];

  return (
    <Screen>
      <PageHeader
        title="People"
        sub="Members pick their own subteams; leads, mentors, and web admins can change anyone's"
        actions={me.roles.peopleAdmin && (
          <Btn onClick={() => void data.run(async () => { const r = await ops.syncPeople(); return `${r.people} members. ${r.added} added, ${r.removed} no longer members.`; })}>Update from the members list</Btn>
        )}
      />
      <Message message={data.message} />
      <div className="k-box ica-pad k-stack">
        <div className="ica-people-form">
          <Field label="My subteams">
            <Chips multi items={subteams.map((s) => ({ id: s, label: s }))} value={mine} onChange={(s) => setMine(toggle(mine, s))} />
          </Field>
          <Field label="My GitHub username" hint="So issues assigned to you on GitHub are your tasks here, and the other way round.">
            <input className="k-input" value={myGithub} maxLength={40} placeholder="octocat" onChange={(e) => setMyGithub(e.target.value)} />
          </Field>
        </div>
        <div>
          <Btn kind="primary" onClick={() => void data.run(async () => {
            const saved = await ops.setMySubteams(mine);
            if (myGithub.trim().replace(/^@/, "") !== (mePerson?.githubLogin ?? "")) await ops.setGithubLogin(myGithub);
            return `Saved: ${saved.join(", ") || "no subteams"}${myGithub.trim() ? `, @${myGithub.trim().replace(/^@/, "")} on GitHub` : ""}.`;
          })}>Save</Btn>
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={people}
        rowKey={(p) => p.memberId}
        actions={me.roles.peopleAdmin ? (p) => <Btn small icon="edit" title={`Edit ${p.name}`} onClick={() => startEdit(p)} /> : undefined}
        actionsWidth="44px"
        rowExtra={(p) =>
          editing === p.memberId ? (
            <div className="ica-people-form ica-people-edit">
              <Field label="Subteams"><Chips multi items={subteams.map((s) => ({ id: s, label: s }))} value={editSubteams} onChange={(s) => setEditSubteams(toggle(editSubteams, s))} /></Field>
              <Field label="GitHub username"><input className="k-input" value={editLogin} maxLength={40} onChange={(e) => setEditLogin(e.target.value)} /></Field>
              <div className="k-row"><Btn kind="primary" small onClick={() => void saveEdit(p)}>Save</Btn><Btn small onClick={() => setEditing("")}>Cancel</Btn></div>
            </div>
          ) : null
        }
        empty="Nobody yet. A lead or mentor can press Update from the members list."
      />
    </Screen>
  );
}
