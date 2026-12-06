// A button that opens a short list of choices (Export ▾, + New ▾), as in the design.
export function Menu({ label, items, onPick, primary }: { label: string; items: [label: string, value: string][]; onPick: (value: string) => void; primary?: boolean }) {
  return (
    <details className="ica-menu" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) e.currentTarget.open = false; }}>
      <summary className={`k-btn ${primary ? "k-btn--primary" : "k-btn--quiet"}`}>{label}</summary>
      <div role="menu" className="ica-menu-list">
        {items.map(([text, value]) => (
          <button key={value} type="button" role="menuitem" onClick={(e) => { (e.currentTarget.closest("details") as HTMLDetailsElement).open = false; onPick(value); }}>{text}</button>
        ))}
      </div>
    </details>
  );
}

/** "+ New ▾": a task, or (for Leads) a project. Both open their own screen, ready to fill in. */
export function NewMenu({ canProject }: { canProject: boolean }) {
  return (
    <Menu
      label="+ New ▾"
      primary
      items={[["Task", "task"], ...(canProject ? [["Project", "project"] as [string, string]] : [])]}
      onPick={(kind) => { location.href = kind === "task" ? "/apps/icarus/task?new=1" : "/apps/icarus/projects?new=1"; }}
    />
  );
}
