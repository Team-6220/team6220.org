// The Markdown the task editor supports, drawn as React (text is never inserted as HTML): headings, bullets, numbered
// lists, quotes, **bold**, *italic*, `code`, [links](https://…), and checklists ("- [ ] item") whose items can become tasks.
// Mentions are links too: @username, t14 (task), p3 (project), #41 (GitHub issue).
import { Fragment, useState, type ReactNode } from "react";
import { icarus, type Person, type Project, type Task } from "@team6220/data";
import { taskHref } from "./shared";

export interface MarkdownContext {
  tasks: Task[];
  projects: Project[];
  people: Person[];
  /** Issues of that repository, for the "#" list. */
  issues?: { number: number; title: string }[];
  /** The GitHub repository "#41" points into (the task's issue, else its project's repository), or "". */
  repo: string;
  /** Ticks a checklist item: the line number in the text. Leave out for a read-only list. */
  onToggle?: (line: number) => void;
  /** Turns a checklist item into a task or a subtask. Leave out when the person can't. */
  onConvert?: (title: string, kind: "task" | "subtask") => Promise<void>;
}

const TOKENS = /\*\*(.+?)\*\*|\*(.+?)\*|`(.+?)`|\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)|(^|[^\w.#/-])(p\d+|t\d+(?:\.\d+)*)(?![\w])|(^|[^\w])@([\w.-]+)|(^|[^\w&])#(\d+)/g;

/** A project's colour, or the default teal. */
const colorOf = (project?: Project) => project?.color || icarus.DEFAULT_PROJECT_COLOR;

/** One line of text with its bold, italic, code, links and mentions. */
export function Inline({ text, ctx }: { text: string; ctx: MarkdownContext }): ReactNode {
  const out: ReactNode[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKENS)) {
    const start = m.index ?? 0;
    if (start > last) out.push(text.slice(last, start));
    const key = start;
    if (m[1] !== undefined) out.push(<b key={key}>{m[1]}</b>);
    else if (m[2] !== undefined) out.push(<i key={key}>{m[2]}</i>);
    else if (m[3] !== undefined) out.push(<code key={key} className="ica-code">{m[3]}</code>);
    else if (m[4] !== undefined) out.push(<a key={key} href={m[5]} target="_blank" rel="noreferrer">{m[4]}</a>);
    else if (m[7] !== undefined) {
      out.push(m[6]);
      const label = m[7];
      if (label[0] === "p") {
        const project = ctx.projects.find((p) => `p${p.number}` === label);
        out.push(project ? <a key={key} href={`/apps/icarus/projects?p=${encodeURIComponent(project._id)}`} style={{ color: colorOf(project) }}>{label}</a> : label);
      } else {
        const task = ctx.tasks.find((t) => icarus.taskLabel(t) === label);
        const project = task && ctx.projects.find((p) => p._id === task.projectId);
        out.push(task ? <a key={key} href={taskHref(task)} style={{ color: project ? colorOf(project) : "#ffa300" }}>{label}</a> : label);
      }
    } else if (m[9] !== undefined) {
      out.push(m[8]);
      const person = ctx.people.find((p) => (p.username || "").toLowerCase() === m[9].toLowerCase());
      // A person is shown by name, not by username.
      out.push(<span key={key} className={person ? "ica-mention" : undefined} title={person ? `@${person.username}` : undefined}>@{person ? person.name : m[9]}</span>);
    } else if (m[11] !== undefined) {
      out.push(m[10]);
      out.push(ctx.repo ? <a key={key} href={`https://github.com/${ctx.repo}/issues/${m[11]}`} target="_blank" rel="noreferrer">#{m[11]}</a> : `#${m[11]}`);
    }
    last = start + m[0].length;
  }
  if (last < text.length) out.push(text.slice(last));
  return <>{out}</>;
}

/** The text as the Preview and the comments show it. */
export function Markdown({ text, ctx }: { text: string; ctx: MarkdownContext }) {
  const [created, setCreated] = useState<string[]>([]);
  if (!text.trim()) return <p className="k-hint">Nothing to preview</p>;
  const lines = text.split("\n");
  // Lines between two ``` lines are a code block with a Copy button.
  const fenceEnd = (from: number) => { for (let i = from + 1; i < lines.length; i++) if (lines[i].trim().startsWith("```")) return i; return -1; };
  const skip = new Set<number>();
  return (
    <div className="ica-md">
      {lines.map((line, index) => {
        if (skip.has(index)) return <Fragment key={index} />;
        if (line.trim().startsWith("```")) {
          const end = fenceEnd(index);
          if (end > index) {
            for (let i = index + 1; i <= end; i++) skip.add(i);
            const code = lines.slice(index + 1, end).join("\n");
            return <CodeBlock key={index} code={code} />;
          }
        }
        let m: RegExpMatchArray | null;
        if ((m = line.match(/^- \[([ x])\] (.*)/))) {
          const title = m[2];
          const key = `${index}:${title}`;
          return (
            <div key={index} className="ica-check">
              <input type="checkbox" checked={m[1] === "x"} disabled={!ctx.onToggle} onChange={() => ctx.onToggle?.(index)} aria-label={title} />
              <span><Inline text={title} ctx={ctx} /></span>
              {ctx.onConvert && (
                <>
                  {(["task", "subtask"] as const).map((kind) => (
                    <button key={kind} type="button" className="ica-mini" disabled={created.includes(key)}
                      onClick={() => void ctx.onConvert!(title, kind).then(() => setCreated([...created, key]))}>
                      {created.includes(key) ? "Created" : `Convert to ${kind}`}
                    </button>
                  ))}
                </>
              )}
            </div>
          );
        }
        if ((m = line.match(/^(#{1,3}) (.*)/))) return <p key={index} className="ica-h" style={{ fontSize: 20 - m[1].length * 2 }}><Inline text={m[2]} ctx={ctx} /></p>;
        if ((m = line.match(/^(- |\* )(.*)/))) return <div key={index}>• <Inline text={m[2]} ctx={ctx} /></div>;
        if ((m = line.match(/^(\d+)\. (.*)/))) return <div key={index}>{m[1]}. <Inline text={m[2]} ctx={ctx} /></div>;
        if ((m = line.match(/^> (.*)/))) return <div key={index} className="ica-quote"><Inline text={m[1]} ctx={ctx} /></div>;
        return line.trim() ? <p key={index}><Inline text={line} ctx={ctx} /></p> : <Fragment key={index} />;
      })}
    </div>
  );
}

/** A code block that can be copied. */
function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="ica-codeblock">
      <button type="button" className="ica-mini" onClick={() => void navigator.clipboard?.writeText(code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? "Copied" : "Copy"}</button>
      <pre>{code}</pre>
    </div>
  );
}

/** Flips "- [ ]" and "- [x]" on one line. */
export function toggleCheck(text: string, line: number): string {
  return text.split("\n").map((l, i) => (i === line ? l.replace(/^- \[([ x])\]/, (_, c) => `- [${c === "x" ? " " : "x"}]`) : l)).join("\n");
}
