import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type * as FlowModule from "@xyflow/react";
import { graphToFlow } from "~/features/codeatlas/graph-adapter";
import { demoMapOptions, mockGraph } from "~/features/codeatlas/mock-graph";
import { ModuleGroupNode } from "./module-group-node";
import { NodeDetailPanel } from "./node-detail-panel";

vi.mock("@xyflow/react", async (original) => ({
  ...(await original<typeof FlowModule>()),
  Handle: () => null,
}));
afterEach(cleanup);

it("renders a distinct module header and its real entity count", () => {
  const flow = graphToFlow(mockGraph, demoMapOptions);
  const node = flow.nodes.find((n) => n.id === "group:web")!;
  render(
    <ModuleGroupNode
      {...node}
      dragging={false}
      draggable
      selectable
      deletable={false}
      selected={false}
      isConnectable={false}
      zIndex={0}
      positionAbsoluteX={0}
      positionAbsoluteY={0}
    />,
  );
  expect(screen.getByText("Storefront")).toBeVisible();
  expect(screen.getByText("4")).toBeVisible();
  expect(screen.getByText("User experience and checkout.")).toBeVisible();
});

it("shows group metadata and follows original member IDs from the Inspector", () => {
  const flow = graphToFlow(mockGraph, demoMapOptions);
  const select = vi.fn();
  render(
    <NodeDetailPanel
      graph={mockGraph}
      map={flow.map}
      edges={flow.edges}
      selection={{ kind: "group", id: "group:web" }}
      onSelect={select}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByRole("heading", { name: "Storefront" })).toBeVisible();
  expect(screen.getByText(/Source group: web/)).toBeVisible();
  expect(screen.getByText(/web_module/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "CheckoutPage" }));
  expect(select).toHaveBeenCalledWith("checkout_page");
});

it("supports Unassigned and nullable descriptions without invented source content", () => {
  const graph = {
    ...mockGraph,
    nodes: [
      { ...mockGraph.nodes[0]!, type: "component", groupId: null, path: null },
    ],
    edges: [],
  };
  const flow = graphToFlow(graph);
  const node = flow.nodes.find((n) => n.id === "group:__unassigned")!;
  render(
    <ModuleGroupNode
      {...node}
      dragging={false}
      draggable
      selectable
      deletable={false}
      selected={false}
      isConnectable={false}
      zIndex={0}
      positionAbsoluteX={0}
      positionAbsoluteY={0}
    />,
  );
  expect(screen.getByText("Unassigned")).toBeVisible();
  expect(screen.getByText("1")).toBeVisible();
  expect(flow.nodes.find((n) => n.type === "code")?.data.type).toBe(
    "component",
  );
});

it("keeps folded edge endpoints inspectable using original node identities", () => {
  const flow = graphToFlow(mockGraph, demoMapOptions);
  render(
    <NodeDetailPanel
      graph={mockGraph}
      map={flow.map}
      edges={flow.edges}
      selection={{ kind: "edge", id: flow.edges[0]!.id }}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("button", { name: /FROM\s*Storefront/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: /TO\s*CheckoutPage/ }),
  ).toBeVisible();
});

it("inspects a projected self-loop using its distinct original endpoints and evidence", () => {
  const graph = {
    groups: [mockGraph.groups[0]!],
    nodes: mockGraph.nodes.slice(0, 2),
    edges: [mockGraph.edges[0]!],
  };
  const flow = graphToFlow(graph, {
    moduleNodeGroups: { web_module: "web", checkout_page: "web" },
  });
  render(
    <NodeDetailPanel
      graph={graph}
      map={flow.map}
      edges={flow.edges}
      selection={{ kind: "edge", id: flow.edges[0]!.id }}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getByRole("button", { name: /FROM\s*Storefront/ }),
  ).toBeVisible();
  expect(
    screen.getByRole("button", { name: /TO\s*CheckoutPage/ }),
  ).toBeVisible();
  expect(screen.getByText(mockGraph.edges[0]!.description!)).toBeVisible();
  expect(
    screen.getByRole("button", { name: "src/app/checkout/page.tsx" }),
  ).toBeVisible();
});

it("lists an original self-loop once in node connections without losing incoming/outgoing counts", () => {
  const graph = {
    groups: mockGraph.groups,
    nodes: [mockGraph.nodes[1]!],
    edges: [
      { ...mockGraph.edges[0]!, from: "checkout_page", to: "checkout_page" },
    ],
  };
  const flow = graphToFlow(graph);
  render(
    <NodeDetailPanel
      graph={graph}
      map={flow.map}
      edges={flow.edges}
      selection={{ kind: "node", id: "checkout_page" }}
      onSelect={vi.fn()}
      onClose={vi.fn()}
    />,
  );
  expect(
    screen.getAllByRole("button", { name: /CheckoutPage.*contains/ }),
  ).toHaveLength(1);
  expect(screen.getByRole("heading", { name: "CONNECTIONS 1" })).toBeVisible();
});
