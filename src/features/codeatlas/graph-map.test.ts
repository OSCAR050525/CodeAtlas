import { describe, expect, it } from "vitest";
import { projectGraphMap, classifyMapEntity } from "./graph-map";
import { mockGraph, demoMapOptions } from "./mock-graph";
import type { DiagramGraph } from "~/features/diagram/graph";

describe("graph map projection", () => {
  it("retains a projected self-loop with distinct original endpoints and every source edge", () => {
    const graph = {
      groups: [mockGraph.groups[0]!],
      nodes: mockGraph.nodes.slice(0, 2),
      edges: [mockGraph.edges[0]!, { ...mockGraph.edges[0]! }],
    };
    const map = projectGraphMap(graph, {
      moduleNodeGroups: { web_module: "web", checkout_page: "web" },
    });
    expect(map.relationships).toHaveLength(2);
    expect(new Set(map.relationships.map((r) => r.id)).size).toBe(2);
    for (const relation of map.relationships) {
      expect(relation.source).toBe("group:web");
      expect(relation.target).toBe("group:web");
      expect(relation.originalEdge).toEqual(graph.edges[0]);
      expect(relation.originalEdge.from).not.toBe(relation.originalEdge.to);
      expect(map.sourceEdgeToViewIds[relation.id]).toEqual([relation.id]);
    }
    expect(map.sourceNodeToViewIds.checkout_page).toEqual(["group:web"]);
    expect(map.sourceNodes.checkout_page).toEqual(graph.nodes[1]);
  });
  it("maps every group and preserves original nodes without implicit aliases", () => {
    const map = projectGraphMap(mockGraph);
    expect(map.groups).toHaveLength(3);
    expect(map.entities).toHaveLength(15);
    expect(map.entities.map((entity) => entity.viewId)).toEqual(
      mockGraph.nodes.map((node) => node.id),
    );
    map.entities.forEach((entity) =>
      expect(entity.originalNode).toEqual(
        mockGraph.nodes.find((node) => node.id === entity.viewId),
      ),
    );
  });
  it("folds only explicitly configured Demo module aliases and retains every edge", () => {
    const map = projectGraphMap(mockGraph, demoMapOptions);
    expect(map.entities).toHaveLength(12);
    expect(map.sourceNodeToViewIds.web_module).toEqual(["group:web"]);
    expect(map.groups[0]?.sourceModuleNodeIds).toEqual(["web_module"]);
    expect(map.relationships).toHaveLength(mockGraph.edges.length);
    map.relationships.forEach((edge, index) => {
      expect(edge.originalEdge).toEqual(mockGraph.edges[index]);
      expect(map.sourceEdgeToViewIds[edge.id]).toEqual([edge.id]);
    });
    expect(map.relationships[0]?.source).toBe("group:web");
  });
  it("does not merge same names or shared paths in Real graphs", () => {
    const graph = structuredClone(mockGraph);
    graph.nodes[1]!.label = graph.groups[0]!.label;
    graph.nodes[1]!.path = graph.nodes[0]!.path;
    expect(projectGraphMap(graph).entities).toHaveLength(15);
  });
  it("assigns null and invalid group IDs to one nonempty Unassigned container", () => {
    const graph = structuredClone(mockGraph);
    graph.nodes[0]!.groupId = null;
    graph.nodes[1]!.groupId = "missing";
    const map = projectGraphMap(graph);
    const group = map.groups.find((item) => item.isUnassigned)!;
    expect(group.entityIds).toEqual(["web_module", "checkout_page"]);
    expect(group.sourceGroupId).toBeNull();
    expect(graph.nodes[1]!.groupId).toBe("missing");
  });
  it("does not create an empty Unassigned container", () => {
    expect(
      projectGraphMap(mockGraph).groups.some((group) => group.isUnassigned),
    ).toBe(false);
  });
  it("does not collide with a real group named unassigned", () => {
    const graph = {
      ...mockGraph,
      groups: [{ id: "unassigned", label: "Own group", description: null }],
      nodes: [
        { ...mockGraph.nodes[0]!, groupId: "unassigned" },
        { ...mockGraph.nodes[1]!, groupId: null },
      ],
      edges: [],
    };
    const map = projectGraphMap(graph);
    expect(new Set(map.groups.map((g) => g.viewId)).size).toBe(2);
    expect(map.groups.find((g) => g.isUnassigned)?.viewId).toBe(
      "group:__unassigned",
    );
  });
  it("does not infer file identity from a path suffix and preserves folded source records", () => {
    const graph = structuredClone(mockGraph);
    graph.nodes[1]!.type = "custom type";
    const map = projectGraphMap(graph, demoMapOptions);
    expect(map.entities.find((e) => e.viewId === "checkout_page")?.kind).toBe(
      "unknown",
    );
    expect(map.sourceNodes.web_module).toEqual(graph.nodes[0]);
  });
  it.each([
    ["file", "file", "declared_type"],
    ["function", "function", "declared_type"],
    ["component", "component", "declared_type"],
    ["subsystem", "subsystem", "declared_type"],
    ["external", "external", "declared_type"],
    ["custom", "unknown", "unresolved"],
  ])("classifies %s without using file extensions", (type, kind, basis) => {
    expect(classifyMapEntity(type)).toEqual({
      kind,
      classificationBasis: basis,
    });
  });
  it("retains functions without inventing file ownership", () => {
    const entity = projectGraphMap(mockGraph).entities.find(
      (item) => item.viewId === "create_order",
    )!;
    expect(entity.kind).toBe("function");
    expect(entity.sourceNodeIds).toEqual(["create_order"]);
    expect(entity).not.toHaveProperty("ownerFileId");
  });
  it("retains empty groups and never mutates inputs", () => {
    const graph: DiagramGraph = structuredClone(mockGraph);
    graph.groups.push({ id: "empty", label: "Empty", description: null });
    const before = structuredClone(graph);
    const map = projectGraphMap(graph, demoMapOptions);
    expect(map.groups.at(-1)?.entityIds).toEqual([]);
    map.entities[0]!.originalNode.label = "View-only";
    expect(graph).toEqual(before);
  });
  it("rejects duplicate IDs, invalid explicit aliases and dangling edges", () => {
    expect(() =>
      projectGraphMap({
        ...mockGraph,
        nodes: [...mockGraph.nodes, mockGraph.nodes[0]!],
      }),
    ).toThrow("Duplicate node");
    expect(() =>
      projectGraphMap(mockGraph, { moduleNodeGroups: { web_module: "data" } }),
    ).toThrow("Invalid module alias");
    expect(() =>
      projectGraphMap({
        ...mockGraph,
        edges: [{ ...mockGraph.edges[0]!, to: "missing" }],
      }),
    ).toThrow("Unknown edge");
  });
});
