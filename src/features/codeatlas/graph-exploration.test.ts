import { describe, expect, it } from "vitest";
import { getNeighborhood, graphToFlow } from "./graph-adapter";
import { exploreFrom, getExplorationSubgraph } from "./graph-exploration";
import { demoMapOptions, mockGraph } from "./mock-graph";
import type { DiagramGraph } from "~/features/diagram/graph";

const flow = () => graphToFlow(mockGraph, demoMapOptions);

describe("relationship exploration", () => {
  it("gets direct neighbors in both directions without traversing to a second hop", () => {
    const { edges } = flow();
    const result = getNeighborhood(edges, {
      kind: "node",
      id: "checkout_page",
    });
    expect(result.nodeIds).toEqual(
      new Set(["checkout_page", "group:web", "cart_panel", "submit_order"]),
    );
    expect(result.edgeIds.size).toBe(3);
    expect(result.nodeIds.has("order_route")).toBe(false);
  });

  it("retains hierarchy edges as reported hierarchy, without adding inferred dependencies", () => {
    const { edges } = flow();
    const result = getNeighborhood(edges, { kind: "group", id: "group:web" });
    expect(result.nodeIds).toEqual(
      new Set(["group:web", "checkout_page", "cart_panel", "cart_store"]),
    );
    expect(result.nodeIds.has("submit_order")).toBe(false);
    expect(
      edges
        .filter((edge) => result.edgeIds.has(edge.id))
        .map((edge) => edge.data?.label),
    ).toEqual(["contains", "contains", "contains"]);
  });

  it("does not treat all group children as neighbors when there is no explicit module alias", () => {
    const { edges, nodes } = graphToFlow(mockGraph);
    expect(
      getNeighborhood(edges, { kind: "group", id: "group:web" }, nodes),
    ).toEqual({
      nodeIds: new Set(["group:web"]),
      edgeIds: new Set(),
    });
  });

  it("handles isolated entities, null selection and empty groups", () => {
    expect(getNeighborhood([], { kind: "node", id: "alone" }).nodeIds).toEqual(
      new Set(["alone"]),
    );
    expect(getNeighborhood([], null).nodeIds.size).toBe(0);
    const result = getExplorationSubgraph([], [], {
      center: { kind: "group", id: "empty" },
      step: 1,
    });
    expect(result.edgeIds.size).toBe(0);
    expect(result.nodeIds).toEqual(new Set(["empty"]));
  });

  it("keeps self loops and parallel edges with their original records", () => {
    const graph: DiagramGraph = {
      ...mockGraph,
      edges: [
        { ...mockGraph.edges[0]!, to: "web_module" },
        { ...mockGraph.edges[0]!, to: "web_module" },
      ],
    };
    const { edges, nodes } = graphToFlow(graph, demoMapOptions);
    const result = getExplorationSubgraph(nodes, edges, {
      center: { kind: "group", id: "group:web" },
      step: 1,
    });
    expect(result.nodeIds).toEqual(new Set(["group:web"]));
    expect(result.edgeIds.size).toBe(2);
    expect(edges.every((edge) => edge.type === "selfLoop")).toBe(true);
    expect(edges.map((edge) => edge.data?.to)).toEqual([
      "web_module",
      "web_module",
    ]);
  });

  it("retains ancestor containers as context without counting them as direct neighbors", () => {
    const { nodes, edges } = flow();
    const result = getExplorationSubgraph(nodes, edges, {
      center: { kind: "node", id: "submit_order" },
      step: 1,
    });
    expect(result.nodeIds).toEqual(
      new Set(["submit_order", "checkout_page", "order_route"]),
    );
    expect(result.visibleNodeIds).toEqual(
      new Set([
        "submit_order",
        "checkout_page",
        "order_route",
        "group:web",
        "group:api",
      ]),
    );
    expect(result.visibleNodeIds.has("cart_store")).toBe(false);
  });

  it("preserves an outside selection without changing the exploration scope or center", () => {
    const { nodes, edges } = flow();
    const exploration = {
      center: { kind: "node" as const, id: "checkout_page" },
      step: 1,
    };
    const result = getExplorationSubgraph(nodes, edges, exploration, {
      kind: "node",
      id: "inventory",
    });
    expect(result.visibleNodeIds.has("inventory")).toBe(true);
    expect(result.visibleNodeIds.has("group:data")).toBe(true);
    expect(result.nodeIds.has("inventory")).toBe(false);
    expect(exploration.center.id).toBe("checkout_page");
  });

  it("advances only on explicit exploration across actual one-hop relations and restarts for unrelated selections", () => {
    const { edges } = flow();
    const first = exploreFrom(
      null,
      { kind: "node", id: "checkout_page" },
      edges,
    );
    const second = exploreFrom(
      first,
      { kind: "node", id: "submit_order" },
      edges,
    );
    const third = exploreFrom(
      second,
      { kind: "node", id: "order_route" },
      edges,
    );
    expect(first.step).toBe(1);
    expect(second.step).toBe(2);
    expect(third).toEqual({
      center: { kind: "node", id: "order_route" },
      step: 3,
    });
    expect(exploreFrom(third, third.center, edges)).toBe(third);
    expect(
      exploreFrom(third, { kind: "node", id: "inventory" }, edges).step,
    ).toBe(1);
  });

  it("does not mutate the source Graph, GraphMap, positions, edges or exploration", () => {
    const source = structuredClone(mockGraph);
    const { nodes, edges, map } = graphToFlow(source, demoMapOptions);
    const before = structuredClone({ source, nodes, edges, map });
    const exploration = {
      center: { kind: "node" as const, id: "submit_order" },
      step: 1,
    };
    getExplorationSubgraph(nodes, edges, exploration);
    exploreFrom(exploration, { kind: "node", id: "order_route" }, edges);
    expect({ source, nodes, edges, map }).toEqual(before);
    expect(exploration.step).toBe(1);
  });
});
