// A label's colour comes from its name, so "electrical" is the same colour on every task and on the Board.
import type { CSSProperties } from "react";

const PALETTE: [background: string, color: string][] = [
  ["#173a20", "#9be0a9"], // green
  ["#4a1714", "#f2b8b5"], // red
  ["#3d2d0b", "#ffd58a"], // amber
  ["#1d2350", "#b9c2ff"], // blue
  ["#2e1f4d", "#d4c2ff"], // purple
  ["#0f3a37", "#8ee6d8"], // teal
  ["#4a1736", "#f5b8dc"], // pink
];

export function labelColors(name: string): CSSProperties {
  const hash = [...name.toLowerCase()].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const [background, color] = PALETTE[hash % PALETTE.length];
  return { background, color };
}
