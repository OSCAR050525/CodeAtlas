import { describe, expect, it } from "vitest";
import {
  layoutGraphMap,
  mapLayoutDefaults,
  getModuleRelationshipWeights,
} from "./graph-layout";
import { projectGraphMap } from "./graph-map";
import { mockGraph, demoMapOptions } from "./mock-graph";
import type { DiagramGraph } from "~/features/diagram/graph";

function check(graph: DiagramGraph) {
  const map = projectGraphMap(graph);
  const before = structuredClone({ graph, map });
  const layout = layoutGraphMap(map);
  expect(layoutGraphMap(map)).toEqual(layout);
  expect({ graph, map }).toEqual(before);
  for (const group of map.groups) {
    const rect = layout.groups[group.viewId]!;
    for (const id of group.entityIds) {
      const p = layout.entities[id]!;
      expect(p.x).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeGreaterThanOrEqual(mapLayoutDefaults.headerHeight);
      expect(p.x + mapLayoutDefaults.nodeWidth).toBeLessThanOrEqual(rect.width);
      expect(p.y + mapLayoutDefaults.nodeHeight).toBeLessThanOrEqual(
        rect.height,
      );
    }
  }
  const boxes = Object.values(layout.groups);
  boxes.forEach((a, i) =>
    boxes.slice(i + 1).forEach((b) => {
      expect(
        a.x + a.width <= b.x ||
          b.x + b.width <= a.x ||
          a.y + a.height <= b.y ||
          b.y + b.height <= a.y,
      ).toBe(true);
    }),
  );
  return { layout, map };
}
describe("deterministic grouped layout", () => {
  it("lays out connected modules in two dimensions with no overlap", () => {
    const { layout } = check(mockGraph);
    expect(
      new Set(Object.values(layout.groups).map((g) => g.y)).size,
    ).toBeGreaterThan(1);
    expect(layout.componentIds).toHaveLength(1);
  });
  it("handles a single group and exact dimensions", () => {
    const graph = {
      ...mockGraph,
      groups: [mockGraph.groups[0]!],
      nodes: mockGraph.nodes.slice(0, 5),
      edges: [],
    };
    const { layout } = check(graph);
    expect(layout.groups["group:web"]?.width).toBe(288);
    expect(layout.groups["group:web"]?.height).toBe(80 + 16 + 5 * 112 + 4 * 12);
  });
  it("handles no relations as independent components", () => {
    expect(check({ ...mockGraph, edges: [] }).layout.componentIds).toHaveLength(
      3,
    );
  });
  it("keeps multiple connected components separate", () => {
    const graph = { ...mockGraph, edges: [mockGraph.edges[6]!] };
    expect(check(graph).layout.componentIds.map((c) => c.length)).toEqual([
      2, 1,
    ]);
  });
  it("handles a large module without losing or overflowing entities", () => {
    const graph = {
      ...mockGraph,
      nodes: mockGraph.nodes.map((n) => ({ ...n, groupId: "web" })),
      edges: [],
    };
    const { map } = check(graph);
    expect(map.groups[0]?.entityIds).toHaveLength(15);
  });
  it("handles an empty group and no Unassigned when unnecessary", () => {
    const graph = {
      ...mockGraph,
      groups: [
        ...mockGraph.groups,
        { id: "empty", label: "Empty", description: null },
      ],
    };
    const { layout } = check(graph);
    expect(layout.groups["group:empty"]?.height).toBe(96);
  });
  it("handles Unassigned and missing paths", () => {
    const graph = {
      ...mockGraph,
      nodes: mockGraph.nodes.map((n) => ({ ...n, groupId: null, path: null })),
    };
    expect(
      check(graph).map.groups.find((g) => g.isUnassigned)?.entityIds,
    ).toHaveLength(15);
  });
  it("excludes cross-group hierarchy edges from layout weights", () => {
    const map = projectGraphMap(mockGraph, demoMapOptions);
    const relationships = map.relationships.map((r) => ({
      ...r,
      originalEdge: { ...r.originalEdge, label: "contains" },
    }));
    expect(layoutGraphMap(map, relationships)).toEqual(layoutGraphMap(map, []));
  });
  it("aggregates repeated relations as proximity weights without editing the graph", () => {
    const map = projectGraphMap(mockGraph);
    const base = map.relationships.find(
      (r) => r.originalEdge.from === "submit_order",
    )!;
    const layout = layoutGraphMap(map, [base, base, base]);
    const a = layout.groups["group:web"]!;
    const b = layout.groups["group:api"]!;
    expect(a.y).toBe(b.y);
    expect(Math.abs(a.x - b.x)).toBe(376);
    expect(map.relationships).toHaveLength(20);
  });
  it("is stable for relationship ordering and accepts an empty presentation", () => {
    const map = projectGraphMap(mockGraph);
    expect(layoutGraphMap(map, [...map.relationships].reverse())).toEqual(
      layoutGraphMap(map),
    );
    expect(
      layoutGraphMap(projectGraphMap({ groups: [], nodes: [], edges: [] })),
    ).toEqual({ groups: {}, entities: {}, componentIds: [] });
  });
  it("places stronger linked groups closer than a weaker linked group", () => {
    const groups = ["a", "b", "c", "d"].map((id) => ({
      id,
      label: id,
      description: null,
    }));
    const nodes = groups.map((g) => ({
      ...mockGraph.nodes[0]!,
      id: g.id,
      groupId: g.id,
    }));
    const edges = [10, 5, 1].flatMap((count, index) =>
      Array.from({ length: count }, (_, relationIndex) => ({
        ...mockGraph.edges[0]!,
        from: "a",
        to: groups[index + 1]!.id,
        label: `related_${relationIndex}`,
      })),
    );
    const { layout } = check({ groups, nodes, edges });
    const a = layout.groups["group:a"]!;
    const distance = (id: string) => {
      const p = layout.groups[`group:${id}`]!;
      return Math.abs(p.x - a.x) + Math.abs(p.y - a.y);
    };
    expect(distance("b")).toBeLessThan(distance("d"));
  });
  it.each([
    ["different", false, 2],
    ["identical", true, 1],
  ] as const)(
    "counts two %s relation records correctly",
    (_, identical, expected) => {
      const base = mockGraph.edges.find((e) => e.from === "submit_order")!;
      const other = identical
        ? { ...base }
        : { ...base, description: "Another relationship record." };
      const graph = { ...mockGraph, edges: [base, other] };
      const map = projectGraphMap(graph);
      const weights = getModuleRelationshipWeights(map);
      expect(weights.get("group:web")?.get("group:api")).toBe(expected);
      expect(weights.get("group:api")?.get("group:web")).toBe(expected);
      expect(map.relationships).toHaveLength(2);
    },
  );
  it("deduplicates mixed repeated records only for weights, retaining every view edge", () => {
    const base = mockGraph.edges.find((e) => e.from === "submit_order")!;
    const other = { ...base, evidencePath: "src/other.ts" };
    const graph = {
      ...mockGraph,
      edges: [base, { ...base }, other, { ...other }, base],
    };
    const map = projectGraphMap(graph);
    expect(
      getModuleRelationshipWeights(map).get("group:web")?.get("group:api"),
    ).toBe(2);
    expect(map.relationships).toHaveLength(5);
    const unique = projectGraphMap({ ...graph, edges: [base, other] });
    expect(layoutGraphMap(map)).toEqual(layoutGraphMap(unique));
    expect(graph.edges).toHaveLength(5);
  });
});
