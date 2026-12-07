// The edit forms' layout, as drawn in the design (S_inv_part_edit, S_inv_tool_edit): a heading with "Parts /" above it and Cancel and
// Save at the right, a column of cards, and a photo beside them.
import type { ReactNode } from "react";
import { Note } from "@team6220/ui";
import { Pencil } from "./icons";

export function FormHeader({ crumb, href, title, sub, cancelHref, save, saving }: { crumb: string; href: string; title: string; sub?: string; cancelHref: string; save: { label: string; disabled?: boolean; onClick: () => void }; saving?: boolean }) {
  return (
    <div className="inv-formhead">
      <div className="inv-crumb"><a href={href}>{crumb}</a> /</div>
      <div className="inv-formhead-row">
        <div><h1 className="inv-h">{title}</h1>{sub && <p className="inv-sub">{sub}</p>}</div>
        <a className="inv-btn" href={cancelHref}>Cancel</a>
        <button type="button" className="inv-btn is-primary" disabled={save.disabled || saving} onClick={save.onClick}>{save.label}</button>
      </div>
    </div>
  );
}

/** The form: left column of cards, photo on the right (when there is one). */
export function FormGrid({ error, main, side }: { error?: string; main: ReactNode; side?: ReactNode }) {
  return (
    <div className="inv-formpage">
      {error && <Note tone="bad">{error}</Note>}
      <div className={`inv-formgrid${side ? "" : " is-single"}`}>
        <div className="inv-formcol">{main}</div>
        {side && <div className="inv-formcol">{side}</div>}
      </div>
    </div>
  );
}

export const Card = ({ children, cols = 2 }: { children: ReactNode; cols?: 1 | 2 }) => (
  <div className="inv-card"><div className={`inv-fields cols-${cols}`}>{children}</div></div>
);

/** A label with its field and an optional note under it. */
export const FieldL = ({ label, hint, children }: { label: string; hint?: ReactNode; children: ReactNode }) => (
  <label className="inv-field">{label}{children}{hint && <span className="inv-fieldhint">{hint}</span>}</label>
);

export const Link = ({ children, onClick }: { children: ReactNode; onClick: () => void }) => <button type="button" className="inv-linkbtn" onClick={onClick}>{children}</button>;

export { Pencil };

/** The heading of a page that has a crumb ("Parts /") and buttons at the right. */
export function Head({ crumb, href, title, sub, children }: { crumb: string; href: string; title: string; sub?: string; children?: ReactNode }) {
  return (
    <div className="inv-formhead">
      <div className="inv-crumb"><a href={href}>{crumb}</a> /</div>
      <div className="inv-formhead-row"><div><h1 className="inv-h">{title}</h1>{sub && <p className="inv-sub">{sub}</p>}</div>{children}</div>
    </div>
  );
}
