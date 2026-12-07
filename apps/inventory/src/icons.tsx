// The small pictures the design draws itself: the pencil on Edit buttons, a stand-in for an item with no photo, and a spool of wire
// coloured like the wire.
import type { ReactNode } from "react";

export const Pencil = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z" /></svg>
);

/** The design's square 44 px picture frame. */
export function Frame({ children, size = 44 }: { children: ReactNode; size?: number }) {
  return <span className="inv-frame" style={{ width: size, height: size }}>{children}</span>;
}

/** Shown where an item has no photo yet. */
export const NoPhoto = ({ size = 28 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 48 48" aria-hidden="true"><rect x="9" y="13" width="30" height="22" rx="3" fill="none" stroke="#5b5b66" strokeWidth="2" /><circle cx="19" cy="22" r="3" fill="#5b5b66" /><path d="M11 33l9-8 6 5 5-4 7 7" fill="none" stroke="#5b5b66" strokeWidth="2" strokeLinejoin="round" /></svg>
);

const COLORS: [RegExp, string][] = [
  [/black/i, "#5b5b66"], [/white/i, "#e8e8ee"], [/red/i, "#e5484d"], [/orange/i, "#ff8a1f"], [/yellow/i, "#f2c94c"], [/green/i, "#3fb950"],
  [/blue/i, "#4c8dff"], [/purple|violet/i, "#a371f7"], [/pink/i, "#ff7eb6"], [/brown/i, "#a0693b"], [/gr[ae]y|silver/i, "#9a9aa6"], [/gold/i, "#ffa300"],
];

/** The colours a wire's colour text names ("Yellow/green twisted" → yellow and green). */
export const wireColors = (text: string): string[] => {
  const found = [...text.matchAll(/[a-z]+/gi)].map((m) => COLORS.find(([re]) => re.test(m[0]))?.[1]).filter((c): c is string => !!c);
  return found.length ? [...new Set(found)] : ["#5b5b66"];
};

/** A spool of wire: the ring is the wire's colour (split into stripes for a two-colour wire). */
export function Spool({ color }: { color: string }) {
  const colors = wireColors(color);
  const ring = 2 * Math.PI * 10;
  return (
    <svg width="36" height="36" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="15" fill="#22222a" stroke="#c5c6cd" strokeWidth="2" />
      {colors.length === 1 ? (
        <circle cx="24" cy="24" r="10" fill="none" stroke={colors[0]} strokeWidth="5" />
      ) : (
        colors.map((c, i) => <circle key={c} cx="24" cy="24" r="10" fill="none" stroke={c} strokeWidth="5" strokeDasharray={`${ring / colors.length} ${ring}`} strokeDashoffset={-(ring / colors.length) * i} transform="rotate(-90 24 24)" />)
      )}
      <circle cx="24" cy="24" r="4" fill="#0b0b0e" stroke="#c5c6cd" strokeWidth="1.5" />
    </svg>
  );
}
