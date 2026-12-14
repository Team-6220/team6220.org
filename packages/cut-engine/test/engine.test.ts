import { describe, expect, it } from "vitest";
import { area, formatInches, leftovers, planLinear, planSheets, rect, stockSize } from "../src/index";

describe("cut rules", () => {
  it("adds the team's extra stock and rounds up to 1/8 inch", () => {
    expect(stockSize(10, 4, "handmade", 0.25)).toEqual({ w: 10.25, h: 4.25 });
    expect(stockSize(4, 10.1, "shapeoko", 0.125)).toEqual({ w: 11.125, h: 5 }); // thin stock: 1" extra
    expect(stockSize(10, 4, "shapeoko", 0.25)).toEqual({ w: 10.75, h: 4.75 }); // thick stock: 3/4" extra
  });

  it("writes inches the way the shop does", () => {
    expect(formatInches(12.5)).toBe('12 1/2"');
    expect(formatInches(0.375)).toBe('3/8"');
    expect(formatInches(7)).toBe('7"');
  });
});

describe("sheets", () => {
  it("keeps cuts together on one piece and leaves the big sheet whole when a small one is enough", () => {
    const plan = planSheets(
      [
        { id: "big", copy: 0, points: rect(0, 0, 48, 24) },
        { id: "offcut", copy: 0, points: rect(0, 0, 12, 12) },
      ],
      [
        { key: "a", name: "A", w: 5, h: 5 },
        { key: "b", name: "B", w: 5, h: 5 },
      ],
    );
    expect(plan.placed.map((p) => p.stock.id)).toEqual(["offcut", "offcut"]);
    expect(plan.unplaced).toEqual([]);
  });

  it("reports parts that fit nowhere", () => {
    const plan = planSheets([{ id: "s", copy: 0, points: rect(0, 0, 10, 10) }], [{ key: "x", name: "Too big", w: 12, h: 2 }]);
    expect(plan.unplaced.map((p) => p.name)).toEqual(["Too big"]);
  });

  it("leaves one usable leftover after cutting a corner, and drops slivers", () => {
    const left = leftovers(rect(0, 0, 24, 12), [rect(0, 0, 12, 12)]);
    expect(left).toHaveLength(1);
    expect(area(left[0])).toBeCloseTo(144, 0);
    expect(leftovers(rect(0, 0, 12, 12.5), [rect(0, 0, 12, 12)])).toEqual([]); // a 1/2" strip is a sliver
  });
});

describe("tube and shaft (1D)", () => {
  it("fits cuts into stock lengths, allowing for the saw blade", () => {
    const plan = planLinear(
      [{ id: "tube", length: 48, quantity: 2 }],
      [
        { key: "1", name: "Upright", length: 30 },
        { key: "2", name: "Upright", length: 30 },
        { key: "3", name: "Cross", length: 17.75 },
      ],
      { kerf: 0.125 },
    );
    expect(plan.bars).toHaveLength(2);
    expect(plan.bars[0].cuts.map((c) => [c.part.name, c.at])).toEqual([["Upright", 0], ["Cross", 30.125]]);
    // 48 - 30 - 1/8 - 17.75 - 1/8 = 0
    expect(plan.bars[0].leftover).toBe(0);
    expect(plan.bars[1].leftover).toBe(17.875);
    expect(plan).toMatchObject({ used: 96, parts: 77.75, unplaced: [] });
  });

  it("uses short offcuts before starting a full length", () => {
    const plan = planLinear(
      [
        { id: "full", length: 72, quantity: 1 },
        { id: "offcut", length: 14, quantity: 1 },
      ],
      [{ key: "1", name: "Spacer", length: 12 }],
    );
    expect(plan.bars.map((b) => b.stock.id)).toEqual(["offcut"]);
  });

  it("reports cuts longer than any stock", () => {
    const plan = planLinear([{ id: "t", length: 24, quantity: 3 }], [{ key: "1", name: "Too long", length: 30 }]);
    expect(plan.unplaced.map((p) => p.name)).toEqual(["Too long"]);
    expect(plan.bars).toEqual([]);
  });
});

describe("keeping a part's direction", () => {
  it("places a part that is as wide as the piece is tall sideways only when rotation is allowed", async () => {
    const { planSheets, rect } = await import("../src/index");
    const stock = { id: "s", copy: 0, points: rect(0, 0, 12, 24) };
    const part = { key: "a", name: "Long", w: 20, h: 10 };
    expect(planSheets([stock], [part]).placed).toHaveLength(1);
    expect(planSheets([stock], [{ ...part, rotate: false }]).unplaced).toHaveLength(1);
  });
});

describe("DXF size", () => {
  it("finds the box around lines, polylines and circles", async () => {
    const { dxfSize } = await import("../src/index");
    const dxf = ["0", "SECTION", "2", "ENTITIES", "0", "LINE", "10", "0", "20", "0", "11", "8", "21", "0", "0", "CIRCLE", "10", "4", "20", "3", "40", "2", "0", "LWPOLYLINE", "10", "0", "20", "0", "10", "8", "20", "5", "0", "ENDSEC", "0", "EOF"].join("\n");
    expect(dxfSize(dxf)).toEqual({ w: 8, h: 5, count: 3 });
    expect(dxfSize("0\nEOF")).toBeNull();
  });
});

describe("the design's optimizer, ported", () => {
  it("nests rectangles on a sheet with every cut numbered, and reports what did not fit", async () => {
    const { nestSheets, rectPart } = await import("../src/index");
    const result = nestSheets([rectPart(24, 11, 3), rectPart(18, 14, 4)], [{ w: 48, h: 36, q: 2 }], { kerf: 0.125, rotate: true, interlock: false })!;
    expect(result.r.left).toHaveLength(0);
    expect(result.r.sheets.length).toBeGreaterThanOrEqual(1);
    expect(result.r.sheets.reduce((n, s) => n + s.placed.length, 0)).toBe(7);
    expect(result.r.sheets[0].cuts.length).toBeGreaterThan(0);
    // Nothing is larger than its sheet.
    for (const s of result.r.sheets) for (const p of s.placed) expect(p.x + p.w).toBeLessThanOrEqual(s.w + 1e-6);
    const tooBig = nestSheets([rectPart(60, 60, 1)], [{ w: 48, h: 36, q: 1 }], { kerf: 0.125, rotate: true, interlock: false })!;
    expect(tooBig.r.left).toHaveLength(1);
  });

  it("packs an L next to another L when interlocking is on, and uses no more sheet than without", async () => {
    const { nestSheets, partFromPolys, parseDXF } = await import("../src/index");
    const L = [[0, 0], [16, 0], [16, 6], [6, 6], [6, 14], [0, 14], [0, 0]] as [number, number][];
    const part = () => ({ ...partFromPolys("L", [L], 1)!, q: 4 });
    const plain = nestSheets([part()], [{ w: 48, h: 24, q: 3 }], { kerf: 0.125, rotate: true, interlock: false })!;
    const locked = nestSheets([part()], [{ w: 48, h: 24, q: 3 }], { kerf: 0.125, rotate: true, interlock: true })!;
    expect(locked.r.left).toHaveLength(0);
    expect(locked.r.area).toBeLessThanOrEqual(plain.r.area);
    const dxf = ["0", "SECTION", "2", "ENTITIES", "0", "CIRCLE", "10", "5", "20", "5", "40", "5", "0", "ENDSEC", "0", "EOF"].join("\n");
    expect(parseDXF(dxf)[0].length).toBeGreaterThan(30);
  });

  it("cuts bars longest first and calls a long enough leftover reusable", async () => {
    const { optimizeBars } = await import("../src/index");
    const r = optimizeBars([{ n: "Part 1", l: 24, q: 4 }, { n: "Part 2", l: 36, q: 2 }], [{ l: 47, q: 0 }], 0.125, 12)!;
    expect(r.placed).toBe(6);
    expect(r.unplaced).toHaveLength(0);
    expect(r.bars.length).toBe(6); // 24 + 24 does not fit in 47, so each 24 has a bar; so does each 36
    expect(r.bars.every((b) => b.segs.length > 0)).toBe(true);
    expect(optimizeBars([{ n: "Long", l: 100, q: 1 }], [{ l: 47, q: 1 }], 0.125, 12)!.unplaced).toHaveLength(1);
    expect(optimizeBars([], [{ l: 47, q: 1 }], 0, 0)).toBeNull();
  });
});
