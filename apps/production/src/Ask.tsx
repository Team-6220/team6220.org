// A small question that needs a typed answer before a step goes ahead: "Where did you put it?", "Why did the print fail?".
import { useState } from "react";
import { Btn } from "@team6220/ui";

export interface AskProps {
  title: string;
  label: string;
  /** Suggestions for the answer (places used before). */
  options?: string[];
  confirm: string;
  onCancel: () => void;
  onSubmit: (answer: string) => void;
}

export function Ask({ title, label, options = [], confirm, onCancel, onSubmit }: AskProps) {
  const [answer, setAnswer] = useState("");
  return (
    <div className="prod__ask" role="dialog" aria-modal="true" aria-label={title}>
      <form
        className="k-box prod__ask-box"
        onSubmit={(e) => {
          e.preventDefault();
          if (answer.trim()) onSubmit(answer.trim());
        }}
      >
        <h3 className="k-label">{title}</h3>
        <label className="k-field">
          {label}
          <input className="k-input" list="prod-ask-options" autoFocus value={answer} onChange={(e) => setAnswer(e.target.value)} />
          <datalist id="prod-ask-options">{options.map((o) => <option key={o} value={o} />)}</datalist>
        </label>
        <div className="prod__ask-actions">
          <Btn onClick={onCancel}>Never mind</Btn>
          <Btn kind="primary" type="submit" disabled={!answer.trim()}>{confirm}</Btn>
        </div>
      </form>
    </div>
  );
}
