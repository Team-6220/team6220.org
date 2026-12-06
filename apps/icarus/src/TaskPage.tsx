// One task (design: S_ica_task), laid out like a GitHub issue: the title, the description and the conversation on the
// left, and the details on the right. /apps/icarus/task?t=<id> opens a task; ?new=1 (with optional &parent=, &project=,
// &subteam=) starts a new one on the same page.
import { useEffect, useMemo, useRef, useState } from "react";
import { icarus, ops, type Draft, type FileLink, type HistoryEntry, type Task, type TaskComment } from "@team6220/data";
import { Btn, Note, PageHeader, Screen } from "@team6220/ui";
import { HistoryList } from "@team6220/ui";
import { Editor } from "./Editor";
import { Markdown, toggleCheck, type MarkdownContext } from "./Markdown";
import { TaskSide } from "./TaskSide";
import { Message, shortDate, taskHref, type IcarusScreenData } from "./shared";

const params = () => new URLSearchParams(window.location.search);

export function TaskPage({ data }: { data: IcarusScreenData }) {
  const id = params().get("t");
  const saved = data.data.tasks.find((t) => t._id === id) ?? null;
  const starting = params().get("new") === "1";
  if (!saved && !starting) return <Screen><PageHeader title="Task not found" back={{ label: "Tasks", href: "/apps/icarus/all" }} /><Note tone="warn">There is no task here. It may have been deleted.</Note></Screen>;
  if (!saved && !data.season) return <Screen><PageHeader title="New task" back={{ label: "Tasks", href: "/apps/icarus/all" }} /><Note tone="warn">There is no season to put a task in yet. A lead can create one on Plan the season.</Note></Screen>;
  // key: a different task starts from what is saved.
  return <Form key={saved?._id ?? "new"} data={data} saved={saved} />;
}

function startingDraft(data: IcarusScreenData): Draft<Task> {
  const parent = data.data.tasks.find((t) => t._id === params().get("parent"));
  const draft = icarus.emptyTask(parent?.seasonId ?? data.season!._id, parent?._id ?? "");
  return {
    ...draft,
    projectId: parent?.projectId ?? params().get("project") ?? "",
    subteams: parent?.subteams ?? (params().get("subteam") ? [params().get("subteam")!] : []),
    ownerIds: [data.me.id],
  };
}

function Form({ data, saved }: { data: IcarusScreenData; saved: Task | null }) {
  const { me, people, projects } = data;
  const initial: Draft<Task> = useMemo(() => saved ?? startingDraft(data), [saved]);
  const [draft, setDraft] = useState<Draft<Task>>({ ...initial, related: initial.related ?? [], needs: initial.needs ?? [], labels: initial.labels ?? [], files: initial.files ?? [] });
  const [comments, setComments] = useState<TaskComment[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [comment, setComment] = useState("");
  const [commentFiles, setCommentFiles] = useState<FileLink[]>([]);
  const canEdit = !saved ? me.roles.team : data.canMove(saved);
  // Changes save the moment they are made (a new task is created with its button). The title waits for a pause in typing,
  // and the description has its own Update task button.
  const titleTimer = useRef<ReturnType<typeof setTimeout>>();
  const set = (changes: Partial<Draft<Task>>) => {
    setDraft((d) => ({ ...d, ...changes }));
    if (!saved || !canEdit) return;
    if (Object.keys(changes).length === 1 && "title" in changes) {
      clearTimeout(titleTimer.current);
      titleTimer.current = setTimeout(() => { if (String(changes.title).trim()) void data.patchTask(saved, changes as Partial<Task>); }, 700);
    } else void data.patchTask(saved, changes as Partial<Task>);
  };
  const parent = data.data.tasks.find((t) => t._id === draft.parentId);
  const project = projects.find((p) => p._id === draft.projectId);
  const descriptionChanged = !!saved && draft.description !== saved.description;
  const seasonTasks = data.data.tasks.filter((t) => t.seasonId === draft.seasonId);

  const reloadSide = () => {
    if (!saved) return;
    void ops.listHistory({ kind: "task", id: saved._id }).then(setHistory);
    void icarus.listComments(saved._id).then(setComments);
  };
  useEffect(reloadSide, [saved?._id]);

  // The title of the page is the task's; the browser tab follows it.
  useEffect(() => { if (saved) document.title = `${icarus.taskLabel(saved)} ${saved.title} | Icarus`; }, [saved?.title]);

  // "#" in the editor lists the issues of the repository linked to the task's project, else to its season.
  const season = data.data.seasons.find((x) => x._id === draft.seasonId);
  const repo = saved?.githubIssue?.repo ?? project?.githubRepo ?? season?.githubRepo ?? "";
  const [issues, setIssues] = useState<{ number: number; title: string }[]>([]);
  useEffect(() => {
    if (repo) void icarus.listGithubIssues(repo).then(setIssues, () => setIssues([]));
  }, [repo]);

  const ctx = (text: "description" | "comment"): MarkdownContext => ({
    tasks: seasonTasks,
    projects,
    people,
    repo,
    issues,
    onToggle: text === "description" && canEdit ? (line) => set({ description: toggleCheck(draft.description, line) }) : undefined,
    onConvert: saved && me.roles.team ? async (title, kind) => {
      if (kind === "subtask" && !icarus.canHaveSubtask(saved)) throw new Error("Subtasks go two levels deep at most (like t1.2.3).");
      await icarus.saveTask({ ...icarus.emptyTask(saved.seasonId, kind === "subtask" ? saved._id : ""), title, subteams: saved.subteams, projectId: saved.projectId, ownerIds: [me.id] }, me, data.data.tasks);
      await data.reload();
    } : undefined,
  });

  /** The project's dates fence a task in: a task inside a project stays inside the project dates. */
  function check() {
    if (project?.startDate && project.endDate) {
      const outside = (d: string) => d && (d < project.startDate || d > project.endDate);
      if (outside(draft.startDate) || outside(draft.dueDate)) throw new Error(`A task in a project stays inside the project dates (${shortDate(project.startDate)} to ${shortDate(project.endDate)}).`);
    }
  }

  /** Creates a new task (a saved one saves as it is changed). */
  const save = () =>
    data.run(async () => {
      check();
      const done = await icarus.saveTask(draft, me, data.data.tasks);
      location.assign(taskHref(done));
      return `Saved ${icarus.taskLabel(done)}.`;
    });
  const remove = () => saved && window.confirm(`Delete ${icarus.taskLabel(saved)}? This can't be undone.`) && void data.run(async () => { await icarus.removeTask(saved, data.data.tasks); location.assign("/apps/icarus/all"); });
  const isOpen = draft.status === "not-started" || draft.status === "in-progress";
  const opener = saved && (people.find((p) => p.memberId === saved.createdBy)?.name ?? "");
  const added = typeof saved?._createdDate === "string" ? shortDate(String(saved._createdDate).slice(0, 10)) : "";

  return (
    <Screen>
      <PageHeader
        back={{ label: "Tasks", href: "/apps/icarus/all" }}
        title={saved ? saved.title : draft.title || "New task"}
        sub={saved ? <><span className="ica-num">{icarus.taskLabel(saved)}</span>{opener ? ` · opened by ${opener}` : ""}{added ? ` on ${added}` : ""}{parent && <> · subtask of <a href={taskHref(parent)}>{icarus.taskLabel(parent)} {parent.title}</a></>}</> : parent ? `Subtask of ${icarus.taskLabel(parent)} ${parent.title}` : "Fill in the details, then create it"}
        actions={
          <>
            {saved && me.roles.team && icarus.canHaveSubtask(saved) && <Btn href={`/apps/icarus/task?new=1&parent=${encodeURIComponent(saved._id)}`}>Add subtask</Btn>}
            {saved && canEdit && (
              <button type="button" className="ica-done-btn" title={isOpen ? "Mark as done" : "Reopen"} aria-label={isOpen ? "Mark as done" : "Reopen"} onClick={() => set({ status: isOpen ? "done" : "not-started" })}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
              </button>
            )}
            {!saved && canEdit && <Btn kind="primary" disabled={!draft.title.trim()} onClick={() => void save()}>Create task</Btn>}
          </>
        }
      />
      <Message message={data.message} />
      <div className="k-split ica-split">
        <div className="k-stack">
          <div className="ica-title-row">
            <input className="k-input ica-title" aria-label="Title" value={draft.title} maxLength={200} disabled={!canEdit} autoFocus={!saved} placeholder={parent ? `Subtask of ${icarus.taskLabel(parent)}` : "Title"} onChange={(e) => set({ title: e.target.value })} />
            {saved && <span className="ica-title-num">{icarus.taskLabel(saved)}</span>}
          </div>
          <div className="ica-gap" />
          <Editor
            label="Description"
            value={draft.description}
            onChange={(description) => setDraft((d) => ({ ...d, description }))}
            ctx={ctx("description")}
            hint="Markdown is supported. Type @ to mention people, t for tasks, p for projects, # for issues."
            files={draft.files ?? []}
            onFiles={saved || me.roles.team ? (files) => set({ files }) : undefined}
            onOpenFile={saved ? (file) => void icarus.openFile(saved, file).catch((err) => data.run(async () => { throw err; })) : undefined}
            disabled={!canEdit}
          >
            {canEdit && (
              <>
                {saved && <Btn onClick={() => setDraft((d) => ({ ...d, description: saved.description }))} disabled={!descriptionChanged}>Cancel</Btn>}
                <Btn kind="primary" onClick={() => (saved ? void data.patchTask(saved, { description: draft.description }, `Saved ${icarus.taskLabel(saved)}.`) : void save())} disabled={!draft.title.trim() || (!!saved && !descriptionChanged)}>{saved ? "Update task" : "Create task"}</Btn>
              </>
            )}
          </Editor>

          {saved && (
            <>
              <p className="k-label">Activity</p>
              {comments.map((c) => (
                <section key={c._id} className="k-box ica-comment">
                  <header><b>{c.authorName}</b> commented on {shortDate(c.at.slice(0, 10))}</header>
                  <div className="ica-comment-body">
                    <Markdown text={c.body} ctx={ctx("comment")} />
                    {(c.files ?? []).length > 0 && (
                      <ul className="ica-files">
                        {c.files!.map((f) => <li key={f.url}><button type="button" className="k-link" onClick={() => void icarus.openFile(saved, f)}>📎 {f.name}</button></li>)}
                      </ul>
                    )}
                  </div>
                </section>
              ))}
              {comments.length === 0 && <p className="k-hint">No comments yet.</p>}
              {me.roles.team && (
                <Editor
                  label="Comment"
                  rows={4}
                  value={comment}
                  onChange={setComment}
                  ctx={ctx("comment")}
                  hint="Type @ to mention people, t for tasks, p for projects, # for GitHub issues."
                  files={commentFiles}
                  onFiles={setCommentFiles}
                >
                  <Btn kind="primary" disabled={!comment.trim() && commentFiles.length === 0} onClick={() => void data.run(async () => { await icarus.addComment(saved, comment, me, commentFiles); setComment(""); setCommentFiles([]); reloadSide(); })}>Comment</Btn>
                </Editor>
              )}
              <details className="ica-history"><summary>History</summary><HistoryList entries={history} /></details>
              {canEdit && !data.data.tasks.some((t) => t.parentId === saved._id) && <div><Btn kind="danger" small onClick={remove}>Delete this task</Btn></div>}
            </>
          )}
        </div>
        <TaskSide data={data} draft={draft} set={set} saved={saved} canEdit={canEdit} />
      </div>
    </Screen>
  );
}
