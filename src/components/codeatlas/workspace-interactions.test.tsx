import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { mockGraph } from "~/features/codeatlas/mock-graph";
import { graphToFlow } from "~/features/codeatlas/graph-adapter";
import { GraphSearch } from "./graph-search";
import { NodeDetailPanel } from "./node-detail-panel";
import { RepositorySidebar } from "./repository-sidebar";

afterEach(cleanup);

describe("CodeAtlas exploration", () => {
  it("locates a search result with the keyboard and clears the query", () => {
    const onSelect = vi.fn();
    render(<GraphSearch nodes={mockGraph.nodes} onSelect={onSelect} />);
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "createOrder" } });
    expect(screen.getByRole("option")).toHaveTextContent("createOrder()");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(onSelect).toHaveBeenCalledWith("create_order");
    expect(input).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveValue("");
  });

  it("opens explicitly labeled mock source and follows a related node", () => {
    const onSelect = vi.fn();
    render(
      <NodeDetailPanel
        graph={mockGraph}
        edges={graphToFlow(mockGraph).edges}
        selection={{ kind: "node", id: "create_order" }}
        onSelect={onSelect}
        onClose={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("heading", { name: "createOrder()" }),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "src/server/order-service.ts" }),
    );
    expect(
      screen.getByText("MOCK SOURCE · ILLUSTRATIVE ONLY"),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Mock source for src/server/order-service.ts"),
    ).toHaveTextContent("await saveOrder");
    fireEvent.click(screen.getByRole("button", { name: /saveOrder\(\)/ }));
    expect(onSelect).toHaveBeenCalledWith("save_order");
  });

  it("shows an edge's direction, explanation and evidence path", () => {
    const edges = graphToFlow(mockGraph).edges;
    const edge = edges.find((item) => item.source === "submit_order")!;
    render(
      <NodeDetailPanel
        graph={mockGraph}
        edges={edges}
        selection={{ kind: "edge", id: edge.id }}
        onSelect={vi.fn()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "calls" })).toBeInTheDocument();
    expect(screen.getByText(edge.data!.description!)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "src/lib/submit-order.ts" }),
    ).toBeInTheDocument();
    expect(screen.getByText("FROM")).toBeInTheDocument();
    expect(screen.getByText("TO")).toBeInTheDocument();
  });

  it("collapses navigation groups and selects a function", () => {
    const onSelect = vi.fn();
    render(
      <RepositorySidebar
        graph={mockGraph}
        selectedId={null}
        onSelect={onSelect}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "submitOrder()" }));
    expect(onSelect).toHaveBeenCalledWith("submit_order");
    fireEvent.click(screen.getByRole("button", { name: "Toggle Storefront" }));
    expect(
      screen.queryByRole("button", { name: "submitOrder()" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Toggle Storefront" }),
    ).toHaveAttribute("aria-expanded", "false");
  });
});
