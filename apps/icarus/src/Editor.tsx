// The Markdown editor used for a task's description and for comments (design: S_ica_task). Write and Preview tabs, a
// toolbar, list handling on Enter and Tab, a popup for @people, t-tasks, p-projects and #GitHub-issues, and attached files.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { icarus, type FileLink } from "@team6220/data";
import { Markdown, type MarkdownContext } from "./Markdown";

interface Props {
  value: string;
  onChange: (value: string) => void;
  ctx: MarkdownContext;
  rows?: number;
  hint: string;
  /** Files attached so far, and how to change them. Leave both out for an editor with no "Attach files". */
  files?: FileLink[];
  onFiles?: (files: FileLink[]) => void;
  /** Makes a file's name a button that opens (downloads) it. */
  onOpenFile?: (file: FileLink) => void;
  /** Buttons under the editor (Cancel, Update task, Comment…). */
  children?: ReactNode;
  disabled?: boolean;
  label: string;
}

interface Suggestion {
  group: string;
  /** What shows in the list. */
  label: string;
  /** What replaces the typed word. */
  insert: string;
}

const TOOLS: [title: string, label: string, run: "line" | "wrap" | "link", a: string, b?: string][] = [
  ["Heading", "H", "line", "### "],
  ["Bold", "B", "wrap", "**", "**"],
  ["Italic", "I", "wrap", "*", "*"],
  ["Quote", "❝", "line", "> "],
  ["Code", "‹/›", "wrap", "`", "`"],
  ["Link", "🔗", "wrap", "[", "](https://)"],
  ["Bulleted list", "• List", "line", "- "],
  ["Numbered list", "1. List", "line", "1. "],
  ["Checklist", "☑ Checklist", "line", "- [ ] "],
];

/** What the typed word at the cursor could become: "t1" -> tasks, "p" -> projects, "#4" -> issues, "@ad" -> people. */
function suggestionsFor(word: string, ctx: MarkdownContext, subteams: string[]): Suggestion[] {
  const token = word.toLowerCase();
  const kind = token[0];
  const query = token.slice(1);
  if (kind === "t")
    return ctx.tasks.filter((t) => icarus.taskLabel(t).startsWith(token) || t.title.toLowerCase().includes(query)).slice(0, 8)
      .map((t) => ({ group: "Tasks", label: `${icarus.taskLabel(t)} ${t.title}`, insert: icarus.taskLabel(t) }));
  if (kind === "p")
    return ctx.projects.filter((p) => `p${p.number}`.startsWith(token) || p.name.toLowerCase().includes(query)).slice(0, 8)
      .map((p) => ({ group: "Projects", label: `p${p.number} ${p.name}`, insert: `p${p.number}` }));
  if (kind === "#") {
    if (!ctx.repo) return [{ group: "GitHub issues", label: "Link a GitHub repository to this task's season or project to list its issues", insert: "#" }];
    return (ctx.issues ?? []).filter((i) => String(i.number).startsWith(query) || i.title.toLowerCase().includes(query)).slice(0, 8)
      .map((i) => ({ group: "GitHub issues", label: `#${i.number} ${i.title}`, insert: `#${i.number}` }));
  }
  if (kind === "@")
    return [
      ...ctx.people.filter((p) => p.name.toLowerCase().includes(query) || (p.username ?? "").includes(query)).slice(0, 6).map((p) => ({ group: "People", label: p.name, insert: `@${p.username || p.name.replace(/\s+/g, "").toLowerCase()}` })),
      ...subteams.filter((s) => s.toLowerCase().includes(query)).map((s) => ({ group: "Subteams", label: s, insert: `@${s}` })),
    ];
  return [];
}

export function Editor({ value, onChange, ctx, rows = 10, hint, files, onFiles, onOpenFile, children, disabled, label }: Props) {
  const [tab, setTab] = useState<"write" | "preview">("write");
  const [word, setWord] = useState("");
  const [armed, setArmed] = useState(false);
  const [popTop, setPopTop] = useState(120);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const area = useRef<HTMLTextAreaElement>(null);
  const subteams = [...new Set(ctx.people.flatMap((p) => p.subteams))].sort();

  // A lone "t" or "p" is probably just a word, so the popup waits a moment before offering tasks or projects.
  useEffect(() => {
    if (!/^[tp]$/i.test(word)) return setArmed(true);
    setArmed(false);
    const timer = setTimeout(() => setArmed(true), 700);
    return () => clearTimeout(timer);
  }, [word]);
  const suggestions = word && armed && tab === "write" ? suggestionsFor(word, ctx, subteams) : [];

  /** Puts the new text in and the cursor where `from`..`to` say, after React has drawn it. */
  function put(next: string, from: number, to = from) {
    onChange(next);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(from, to); });
  }
  function wrap(a: string, b = "") {
    const t = area.current!;
    const { selectionStart: s, selectionEnd: e, value: v } = t;
    put(v.slice(0, s) + a + v.slice(s, e) + b + v.slice(e), s + a.length, e + a.length);
  }
  function line(prefix: string) {
    const t = area.current!;
    const s = t.selectionStart, v = t.value;
    const i = v.lastIndexOf("\n", s - 1) + 1;
    put(v.slice(0, i) + prefix + v.slice(i), s + prefix.length);
  }

  function track() {
    const t = area.current!;
    const before = t.value.slice(0, t.selectionStart).match(/(^|\s)([tp]\d*|[#@][\w-]*)$/);
    setWord(before?.[2] ?? "");
    // The list opens just under the line being typed.
    const line = t.value.slice(0, t.selectionStart).split("\n").length;
    setPopTop(Math.min(t.offsetTop + t.clientHeight, t.offsetTop + 12 + line * 21 - t.scrollTop));
  }
  function pick(s: Suggestion) {
    const t = area.current!;
    const p = t.selectionStart;
    const head = t.value.slice(0, p).replace(/([tp]\d*|[#@][\w-]*)$/, s.insert + " ");
    setWord("");
    put(head + t.value.slice(p), head.length);
  }

  /** Enter continues a list, an empty item ends it; Tab and Shift+Tab indent and outdent an item. */
  function keys(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Escape") return setWord("");
    if (event.key !== "Tab" && event.key !== "Enter") return;
    const t = event.currentTarget;
    const { value: v, selectionStart: s } = t;
    const start = v.lastIndexOf("\n", s - 1) + 1;
    let end = v.indexOf("\n", s);
    if (end < 0) end = v.length;
    const current = v.slice(start, end);
    const item = /^\s*(- \[[ x]\] |- |\* |\d+\. )/;
    if (event.key === "Tab") {
      if (!item.test(current)) return;
      event.preventDefault();
      if (!event.shiftKey) return put(v.slice(0, start) + "  " + current + v.slice(end), s + 2);
      const lead = current.match(/^ {1,2}/);
      if (lead) put(v.slice(0, start) + current.slice(lead[0].length) + v.slice(end), Math.max(start, s - lead[0].length));
      return;
    }
    const m = v.slice(start, s).match(/^(\s*)(- \[[ x]\] |- |\* |\d+\. )/);
    if (!m) return;
    event.preventDefault();
    if (v.slice(start, s) === m[0]) return put(v.slice(0, start) + v.slice(s), start); // an empty item ends the list
    const next = m[1] + (/\d/.test(m[2]) ? `${parseInt(m[2], 10) + 1}. ` : m[2].replace("[x]", "[ ]"));
    put(v.slice(0, s) + "\n" + next + v.slice(s), s + 1 + next.length);
  }

  async function attach(list: FileList | null) {
    if (!list?.length || !onFiles) return;
    setUploading(true);
    setError("");
    try {
      const added: FileLink[] = [];
      for (const file of Array.from(list)) added.push(await icarus.uploadFile(file));
      onFiles([...(files ?? []), ...added]);
    } catch (err) {
      setError(err instanceof Error ? err.message : "We couldn't upload that.");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="ica-editor-wrap">
      <div className="k-box ica-editor">
        <div className="ica-editor-bar">
          {(["write", "preview"] as const).map((id) => (
            <button key={id} type="button" className="ica-editor-tab" aria-pressed={tab === id} onClick={() => setTab(id)}>{id === "write" ? "Write" : "Preview"}</button>
          ))}
          <span className="ica-tools">
            {TOOLS.map(([title, text, run, a, b]) => (
              <button key={title} type="button" title={title} aria-label={title} disabled={disabled || tab !== "write"} onClick={() => (run === "line" ? line(a) : wrap(a, b))}>{title === "Bold" ? <b>{text}</b> : title === "Italic" ? <i>{text}</i> : text}</button>
            ))}
          </span>
        </div>
        {tab === "write" ? (
          <textarea
            ref={area as RefObject<HTMLTextAreaElement>}
            aria-label={label}
            rows={rows}
            value={value}
            disabled={disabled}
            onChange={(e) => { onChange(e.target.value); requestAnimationFrame(track); }}
            onKeyDown={keys}
            onKeyUp={(e) => { if (e.key.startsWith("Arrow")) track(); }}
            onClick={track}
            onBlur={() => setTimeout(() => setWord(""), 150)}
          />
        ) : (
          <div className="ica-preview"><Markdown text={value} ctx={ctx} /></div>
        )}
        {suggestions.length > 0 && (
          <div className="ica-suggest" role="listbox" style={{ top: popTop }}>
            {suggestions.map((s, i) => (
              <div key={s.group + s.insert}>
                {suggestions[i - 1]?.group !== s.group && <div className="ica-suggest-group">{s.group}</div>}
                <button type="button" role="option" onMouseDown={(e) => { e.preventDefault(); pick(s); }}>{s.label}</button>
              </div>
            ))}
          </div>
        )}
        {files && files.length > 0 && (
          <ul className="ica-files">
            {files.map((f) => (
              <li key={f.url}>
                {onOpenFile ? <button type="button" className="k-link" onClick={() => onOpenFile(f)}>📎 {f.name}</button> : <>📎 {f.name}</>}
                {onFiles && !disabled && <button type="button" aria-label={`Remove ${f.name}`} onClick={() => onFiles(files.filter((x) => x.url !== f.url))}>×</button>}
              </li>
            ))}
          </ul>
        )}
        <div className="ica-editor-foot">
          <span>{error || hint}</span>
          {onFiles && !disabled && (
            <label className="ica-attach">
              {uploading ? "Uploading…" : "📎 Attach files"}
              <input type="file" multiple hidden disabled={uploading} onChange={(e) => { void attach(e.target.files); e.target.value = ""; }} />
            </label>
          )}
        </div>
      </div>
      {children && <div className="ica-editor-actions">{children}</div>}
    </div>
  );
}
