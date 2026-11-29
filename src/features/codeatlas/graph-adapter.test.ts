import { describe, expect, it } from "vitest";
import {
  diagramGraphSchema,
  type DiagramGraph,
} from "~/features/diagram/graph";
import { getNeighborhood, graphToFlow, searchNodes } from "./graph-adapter";
import { mockGraph, mockSources } from "./mock-graph";

describe("CodeAtlas graph adapter", () => {
  it("uses dedicated view edges for loops while preserving original endpoints and normal edges", () => {
    const graph = {
      ...mockGraph,
      edges: [...mockGraph.edges, { ...mockGraph.edges[0]! }],
    };
    const { nodes, edges } = graphToFlow(graph, {
      moduleNodeGroups: { web_module: "web", checkout_page: "web" },
    });
    expect(edges).toHaveLength(graph.edges.length);
    const loops = edges.filter((e) => e.source === e.target);
    expect(loops).toHaveLength(2);
    expect(loops.map((e) => e.data?.view?.loopIndex)).toEqual([0, 1]);
    for (const edge of loops) {
      expect(edge).toMatchObject({
        type: "selfLoop",
        source: "group:web",
        target: "group:web",
        sourceHandle: "self-source",
        targetHandle: "self-target",
        data: graph.edges[0],
      });
    }
    expect(nodes.find((n) => n.id === "group:web")?.data.hasSelfLoops).toBe(
      true,
    );
    expect(edges.find((e) => e.data?.from === "cart_panel")?.type).toBe(
      "smoothstep",
    );
  });
  it("uses a schema-valid demo with enough modules, nodes and relationships", () => {
    expect(diagramGraphSchema.safeParse(mockGraph).success).toBe(true);
    expect(mockGraph.groups.length).toBeGreaterThanOrEqual(3);
    expect(mockGraph.nodes.length).toBeGreaterThanOrEqual(12);
    expect(mockGraph.edges.length).toBeGreaterThanOrEqual(15);
    expect(new Set(mockGraph.nodes.map((node) => node.type))).toEqual(
      new Set(["module", "file", "function"]),
    );
    for (const node of mockGraph.nodes) {
      expect(node.description).toBeTruthy();
      expect(node.path).toBeTruthy();
      if (node.type !== "module") expect(mockSources[node.path!]).toBeTruthy();
    }
    for (const edge of mockGraph.edges)
      expect(mockSources[edge.evidencePath!]).toBeTruthy();
  });

  it("retains every node identity and source field without mutating the input", () => {
    const graph: DiagramGraph = structuredClone(mockGraph);
    const before = structuredClone(graph);
    graph.nodes.forEach(Object.freeze);
    graph.edges.forEach(Object.freeze);
    const { nodes: allNodes } = graphToFlow(graph);
    const nodes = allNodes.filter((node) => node.type === "code");
    expect(nodes).toHaveLength(graph.nodes.length);
    graph.nodes.forEach((node, index) => {
      expect(nodes[index]?.id).toBe(node.id);
      expect(nodes[index]?.data).toMatchObject(node);
      expect(nodes[index]?.type).toBe("code");
      expect(nodes[index]?.position.x).toBeTypeOf("number");
    });
    nodes[0]!.position.x += 40;
    nodes[0]!.data.description = "View-only change";
    expect(graph).toEqual(before);
  });

  it("preserves directed endpoints, explanations, style and evidence paths", () => {
    const { edges } = graphToFlow(mockGraph);
    expect(edges).toHaveLength(mockGraph.edges.length);
    mockGraph.edges.forEach((edge, index) => {
      expect(edges[index]).toMatchObject({
        source: edge.from,
        target: edge.to,
        label: edge.label,
        data: edge,
      });
      expect(edges[index]?.style?.strokeDasharray).toBe(
        edge.style === "dashed" ? "5 5" : undefined,
      );
    });
  });

  it("supports older graphs with nullable paths and no edge evidence", () => {
    const graph: DiagramGraph = {
      groups: [],
      nodes: [
        {
          id: "a",
          label: "A",
          type: "database",
          description: null,
          groupId: null,
          path: null,
          shape: "database",
        },
      ],
      edges: [
        { from: "a", to: "a", label: null, description: null, style: null },
      ],
    };
    const { nodes: allNodes, edges } = graphToFlow(graph);
    const nodes = allNodes.filter((node) => node.type === "code");
    expect(nodes[0]?.data.path).toBeNull();
    expect(nodes[0]?.data.kind).toBe("component");
    expect(edges[0]?.data?.evidencePath).toBeUndefined();
    expect(Number.isFinite(nodes[0]!.position.x)).toBe(true);
  });

  it("keeps parallel edges unique and unrelated reordering stable", () => {
    const graph = {
      ...mockGraph,
      edges: [...mockGraph.edges, { ...mockGraph.edges[0]! }],
    };
    const original = graphToFlow(graph).edges;
    expect(new Set(original.map((edge) => edge.id)).size).toBe(original.length);
    const reversed = graphToFlow({
      ...mockGraph,
      edges: [...mockGraph.edges].reverse(),
    }).edges;
    expect(new Set(reversed.map((edge) => edge.id))).toEqual(
      new Set(original.slice(0, -1).map((edge) => edge.id)),
    );
  });

  it("rejects ambiguous node identities and dangling endpoints", () => {
    expect(() =>
      graphToFlow({
        ...mockGraph,
        nodes: [...mockGraph.nodes, mockGraph.nodes[0]!],
      }),
    ).toThrow("Duplicate node ID");
    expect(() =>
      graphToFlow({
        ...mockGraph,
        edges: [{ ...mockGraph.edges[0]!, to: "missing" }],
      }),
    ).toThrow("Unknown edge endpoint");
  });

  it("highlights only a selected node's direct neighbors, including both directions", () => {
    const { edges } = graphToFlow(mockGraph);
    const neighborhood = getNeighborhood(edges, {
      kind: "node",
      id: "create_order",
    });
    expect(neighborhood.nodeIds).toEqual(
      new Set([
        "create_order",
        "order_route",
        "order_service",
        "inventory",
        "save_order",
        "confirmation",
      ]),
    );
    expect(neighborhood.edgeIds.size).toBe(5);
    const selectedEdge = edges.find((edge) => edge.source === "submit_order")!;
    expect(
      getNeighborhood(edges, { kind: "edge", id: selectedEdge.id }).nodeIds,
    ).toEqual(new Set(["submit_order", "order_route"]));
    expect(getNeighborhood(edges, null).edgeIds.size).toBe(0);
  });

  it("searches labels, descriptions and source paths without case sensitivity", () => {
    expect(
      searchNodes(mockGraph.nodes, "  CREATEORDER  ").map((node) => node.id),
    ).toEqual(["create_order"]);
    expect(
      searchNodes(mockGraph.nodes, "src/data/inventory.ts").map(
        (node) => node.id,
      ),
    ).toEqual(["inventory"]);
    expect(
      searchNodes(mockGraph.nodes, "unavailable items").map((node) => node.id),
    ).toEqual(["inventory"]);
    expect(searchNodes(mockGraph.nodes, "")).toEqual([]);
    expect(searchNodes(mockGraph.nodes, "not-a-node")).toEqual([]);
  });
});
