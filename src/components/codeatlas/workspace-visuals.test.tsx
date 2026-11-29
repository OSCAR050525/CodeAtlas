import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import type * as FlowModule from "@xyflow/react";
import {
  graphToFlow,
  type CodeFlowEdge,
  type CodeFlowNode,
} from "~/features/codeatlas/graph-adapter";
import {
  getNodeKind,
  graphColors,
  nodePresentation,
} from "~/features/codeatlas/graph-presentation";
import { mockGraph } from "~/features/codeatlas/mock-graph";
import type { DiagramGraph } from "~/features/diagram/graph";
import { CodeGraphCanvas } from "./code-graph-canvas";
import { CodeGraphNode } from "./code-graph-node";
import { NodeDetailPanel } from "./node-detail-panel";
import { RepositorySidebar } from "./repository-sidebar";

const observed = vi.hoisted(() => ({
  flow: vi.fn(),
  background: vi.fn(),
  minimap: vi.fn(),
  controls: vi.fn(),
}));

vi.mock("@xyflow/react", async (original) => ({
  ...(await original<typeof FlowModule>()),
  ReactFlow: (props: { children: ReactNode }) => {
    observed.flow(props);
    return <div>{props.children}</div>;
  },
  Background: (props: unknown) => {
    observed.background(props);
    return null;
  },
  MiniMap: (props: unknown) => {
    observed.minimap(props);
    return null;
  },
  Controls: (props: unknown) => {
    observed.controls(props);
    return null;
  },
  Panel: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Handle: () => <span />,
  useNodesInitialized: () => false,
  useReactFlow: () => ({ fitView: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("CodeAtlas light presentation", () => {
  it.each([
    ["module", "module"],
    ["Order Service", "component"],
    ["file", "file"],
    ["Function", "function"],
    ["method", "function"],
    ["database", "component"],
    ["custom type", "component"],
  ] as const)(
    "classifies %s consistently without modifying the original type",
    (type, kind) => {
      expect(getNodeKind(type)).toBe(kind);
    },
  );

  it.each(["module", "file", "function", "component"] as const)(
    "uses the same %s palette in the node, Explorer and Inspector",
    (kind) => {
      const type =
        kind === "component"
          ? "database"
          : kind === "module"
            ? "service"
            : kind;
      const graph: DiagramGraph = {
        groups: [],
        nodes: [
          {
            id: "subject",
            label: "A".repeat(72),
            type,
            path: `src/${"long/".repeat(30)}file.ts`,
            description: null,
            groupId: null,
            shape: null,
          },
        ],
        edges: [],
      };
      const node = graphToFlow(graph).nodes.find(
        (node) => node.type === "code",
      )!;
      const { container } = render(
        <>
          <CodeGraphNode
            {...node}
            selected={false}
            dragging={false}
            draggable
            selectable
            deletable={false}
            isConnectable={false}
            zIndex={0}
            positionAbsoluteX={0}
            positionAbsoluteY={0}
          />
          <RepositorySidebar
            graph={graph}
            selectedId="subject"
            onSelect={vi.fn()}
          />
          <NodeDetailPanel
            graph={graph}
            edges={[]}
            repository={{ username: "owner", repo: "repo" }}
            selection={{ kind: "node", id: "subject" }}
            onSelect={vi.fn()}
            onClose={vi.fn()}
          />
        </>,
      );
      const presentations = container.querySelectorAll(`[data-kind="${kind}"]`);
      expect(presentations).toHaveLength(3);
      for (const element of presentations) {
        expect(
          (element as HTMLElement).style.getPropertyValue("--atlas-kind-color"),
        ).toBe(nodePresentation[kind].color);
        expect(
          (element as HTMLElement).style.getPropertyValue("--atlas-kind-bg"),
        ).toBe(nodePresentation[kind].background);
      }
      expect(
        screen.getByRole("heading", { name: graph.nodes[0]!.label }),
      ).toBeVisible();
      expect(screen.getByText("No description available.")).toBeVisible();
      expect(screen.getByRole("link")).toHaveAttribute(
        "href",
        expect.stringContaining("/blob/HEAD/src/"),
      );
      expect(container.textContent).not.toContain("MOCK SOURCE");
      expect(node.data.type).toBe(type);
      expect(node.position).toEqual({ x: 16, y: 80 });
    },
  );

  it("keeps unrelated text readable while highlighting one-hop edges and their arrows", () => {
    const flow = graphToFlow(mockGraph);
    const select = vi.fn();
    render(
      <CodeGraphCanvas
        {...flow}
        mapVersion={0}
        selection={{ kind: "node", id: "create_order" }}
        onSelection={select}
        onNodesChange={vi.fn()}
        onEdgesChange={vi.fn()}
        onReady={vi.fn()}
      />,
    );
    const props = observed.flow.mock.calls.at(-1)![0] as {
      nodes: CodeFlowNode[];
      edges: CodeFlowEdge[];
      forceColorMode: string;
      onNodeClick: (event: unknown, node: CodeFlowNode) => void;
      onEdgeClick: (event: unknown, edge: CodeFlowEdge) => void;
      onPaneClick: () => void;
    };
    expect(props.forceColorMode).toBe("light");
    expect(props.nodes.map((node) => node.id)).toEqual(
      flow.nodes.map((node) => node.id),
    );
    expect(props.edges.map((edge) => edge.id)).toEqual(
      flow.edges.map((edge) => edge.id),
    );
    expect(
      props.nodes.find((node) => node.id === "create_order")?.style?.opacity,
    ).toBe(1);
    expect(
      props.nodes.find((node) => node.id === "checkout_page")?.style?.opacity,
    ).toBe(0.65);
    expect(
      props.nodes.every((node) => Number(node.style?.opacity) >= 0.65),
    ).toBe(true);
    expect(props.nodes.map((node) => node.position)).toEqual(
      flow.nodes.map((node) => node.position),
    );
    for (const edge of props.edges) {
      const related =
        edge.source === "create_order" || edge.target === "create_order";
      const color = related ? graphColors.focus : graphColors.edge;
      expect(edge.style?.stroke).toBe(color);
      expect(edge.markerEnd).toMatchObject({ color });
      expect(edge.label).toBe(related ? edge.data?.label : undefined);
      expect(edge.data).toEqual(
        flow.edges.find((item) => item.id === edge.id)?.data,
      );
    }
    expect(observed.background).toHaveBeenCalledWith(
      expect.objectContaining({ color: graphColors.grid }),
    );
    const minimap = observed.minimap.mock.calls.at(-1)![0] as {
      bgColor: string;
      maskColor: string;
      nodeColor: (node: CodeFlowNode) => string;
    };
    expect(minimap.bgColor).toBe(graphColors.surface);
    expect(minimap.maskColor).toBe(graphColors.minimapMask);
    for (const node of flow.nodes)
      expect(minimap.nodeColor(node)).toBe(
        nodePresentation[node.data.kind].color,
      );
    expect(observed.controls).toHaveBeenCalledWith(
      expect.objectContaining({
        showInteractive: false,
        position: "bottom-left",
      }),
    );
    expect(screen.getByText("Component")).toBeVisible();
    props.onNodeClick(null, flow.nodes[0]!);
    props.onEdgeClick(null, flow.edges[0]!);
    props.onPaneClick();
    expect(select.mock.calls).toEqual([
      [{ kind: "group", id: flow.nodes[0]!.id }],
      [{ kind: "edge", id: flow.edges[0]!.id }],
      [null],
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Relations" }));
    const labeled = observed.flow.mock.calls.at(-1)![0] as {
      edges: CodeFlowEdge[];
    };
    expect(labeled.edges.map((edge) => edge.label)).toEqual(
      flow.edges.map((edge) => edge.label),
    );
  });

  it("styles arrows and labels for light backgrounds without changing relation facts", () => {
    const { edges } = graphToFlow(mockGraph);
    edges.forEach((edge, index) => {
      expect(edge.markerEnd).toMatchObject({ color: graphColors.edge });
      expect(edge.style?.stroke).toBe(graphColors.edge);
      expect(edge.labelStyle).toMatchObject({ fill: graphColors.text });
      expect(edge.labelBgStyle).toMatchObject({
        fill: graphColors.surface,
        fillOpacity: 1,
      });
      expect(edge.data).toEqual(mockGraph.edges[index]);
      expect(edge.style?.strokeDasharray).toBe(
        mockGraph.edges[index]!.style === "dashed" ? "5 5" : undefined,
      );
    });
  });
});
