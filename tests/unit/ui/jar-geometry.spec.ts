import { describe, expect, it } from "vitest";
import {
  buildJarTokens,
  computeVisualScale,
  fawnYPosition,
  jarKindForEmblem,
  levelY,
  selectJarMarks,
  tokenShapeForEmblem,
} from "../../../src/client/ui/components/jar-geometry";

describe("jar-geometry", () => {
  it("maps header emblems cleanly to jar silhouettes and token shapes", () => {
    expect(jarKindForEmblem("antler_star")).toBe("cloche");
    expect(jarKindForEmblem("star")).toBe("apoth");
    expect(jarKindForEmblem("heart")).toBe("preserve");
    expect(jarKindForEmblem("leaf")).toBe("leaf");

    expect(tokenShapeForEmblem("heart")).toBe("heart");
    expect(tokenShapeForEmblem("antler_star")).toBe("star");
    expect(tokenShapeForEmblem("star")).toBe("star");
    expect(tokenShapeForEmblem("leaf")).toBe("star");
  });

  it("renders deterministic tokens capped per jar kind", () => {
    const a = buildJarTokens("cloche", 45, 7, "star");
    const b = buildJarTokens("cloche", 45, 7, "star");
    expect(a).toHaveLength(45);
    expect(a).toEqual(b);

    expect(buildJarTokens("apoth", 0, 7, "star")).toEqual([]);
    expect(buildJarTokens("cloche", 500, 7, "star").length).toBe(65);
    expect(buildJarTokens("apoth", 500, 7, "star").length).toBe(85);
  });

  it("scales large balances proportionately with reward milestones", () => {
    const marks = [{ cost: 100 }, { cost: 200 }];
    expect(computeVisualScale("apoth", 40, [{ cost: 20 }, { cost: 60 }])).toBe(1);

    const scale = computeVisualScale("apoth", 150, marks);
    expect(scale).toBeCloseTo(85 / 200, 4);
    expect(levelY("apoth", 200 * scale)).toBeLessThan(levelY("apoth", 100 * scale));
  });

  it("picks up to 3 non-overlapping marks prioritizing the pinned goal", () => {
    const rewards = [
      { id: "r1", title: "Coffee", cost: 10, active: true },
      { id: "r2", title: "Pick dinner", cost: 20, active: true },
      { id: "r3", title: "Sleep in", cost: 40, active: true },
      { id: "r4", title: "Movie night", cost: 60, active: true },
      { id: "r5", title: "Paused", cost: 30, active: false },
    ];
    const marks = selectJarMarks(rewards, 45, "r3", "cloche");
    expect(marks.length).toBeLessThanOrEqual(3);
    expect(marks.some((m) => m.id === "r3")).toBe(true);
    expect(marks.every((m) => m.id !== "r5")).toBe(true);
    const coffee = marks.find((m) => m.id === "r1");
    if (coffee !== undefined) {
      expect(coffee.hit).toBe(true);
    }
  });

  it("raises the BJD fawn smoothly as balance climbs while staying inside the cloche", () => {
    const emptyY = fawnYPosition("cloche", 0);
    const halfY = fawnYPosition("cloche", 30);
    const fullY = fawnYPosition("cloche", 65);

    expect(halfY).toBeLessThan(emptyY);
    expect(fullY).toBeLessThanOrEqual(halfY);
    expect(fullY).toBeGreaterThanOrEqual(58);
  });
});
