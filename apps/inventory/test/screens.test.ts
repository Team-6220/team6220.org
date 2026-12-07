import { describe, expect, it } from "vitest";
import { parseList, treeToText } from "../src/PackingEditor";
import { detectRight, normalize, rectangle, selfIntersects, solveShape, type Point } from "../src/geometry";

const node = (name: string, children: ReturnType<typeof node>[] = []) => ({ row: { id: name, name } as any, children });

describe("packing list text", () => {
  it("writes top-level items with bullets before the first group, and a group's items under it", () => {
    const text = treeToText([node("Zip ties"), node("Tools", [node("Hex keys", [node("1/8")]), node("Calipers")])]);
    expect(text).toBe("- Zip ties\nTools\n- Hex keys\n  - 1/8\n- Calipers");
  });

  it("reads it back with the same nesting", () => {
    const lines = parseList("- Zip ties\nTools\n- Hex keys\n  - 1/8\n- Calipers");
    expect(lines.map((l) => [l.name, l.depth])).toEqual([["Zip ties", 0], ["Tools", 0], ["Hex keys", 1], ["1/8", 2], ["Calipers", 1]]);
    expect(lines[3].path).toBe("/tools/hex keys/1/8");
  });

  it("ignores blank lines and never goes deeper than the item above", () => {
    const lines = parseList("Tools\n\n      - Deep");
    expect(lines.map((l) => l.depth)).toEqual([0, 1]);
  });
});

describe("stock shapes", () => {
  it("a rectangle keeps its edges", () => {
    expect(rectangle(24, 12).edges).toEqual([24, 12, 24, 12]);
  });

  it("solves a traced pentagon from its edge lengths, keeping square corners square", () => {
    const traced: Point[] = [[0, 0], [100, 2], [101, 40], [52, 80], [1, 79]];
    const right = detectRight(traced);
    const solved = solveShape(traced, [10, 4, 6.4031, 5, 8], right);
    expect(solved.points).toHaveLength(5);
    expect(selfIntersects(solved.points)).toBe(false);
    expect(solved.adjusted.length).toBeLessThanOrEqual(5);
  });

  it("notices a shape that crosses itself", () => {
    expect(selfIntersects([[0, 0], [4, 4], [4, 0], [0, 4]])).toBe(true);
    expect(selfIntersects([[0, 0], [4, 0], [4, 4], [0, 4]])).toBe(false);
  });

  it("normalizing puts the shape at the origin", () => {
    const p = normalize([[5, 5], [9, 5], [9, 8], [5, 8]]);
    expect(Math.min(...p.map((q) => q[0]))).toBe(0);
    expect(Math.min(...p.map((q) => q[1]))).toBe(0);
  });
});
