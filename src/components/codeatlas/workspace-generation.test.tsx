import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StrictMode } from "react";
import { NodeChangeset } from "@xyflow/react";
import type { CodeGraphCanvas } from "./code-graph-canvas";
import { CodeAtlasWorkspace } from "./codeatlas-workspace";
import { mockGraph } from "~/features/codeatlas/mock-graph";
import type { DiagramGraph } from "~/features/diagram/graph";
import { resetLegacyCredentialMigrationForTests } from "~/features/credentials/api";

type CanvasProps = Parameters<typeof CodeGraphCanvas>[0];

// Keep the actual state hooks and generation/SSE client. Only the drawing
// surface is replaced, because jsdom cannot measure React Flow's canvas.
vi.mock("next/dynamic", () => ({
  default: () =>
    function Canvas({
      nodes,
      edges,
      selection,
      onSelection,
      exploration,
      onReturnGlobal,
      onNodesChange,
    }: CanvasProps) {
      return (
        <section data-testid="map">
          <span data-testid="node-count">
            {
              nodes.filter((node) => node.type === "code" && !node.hidden)
                .length
            }
          </span>
          <span data-testid="edge-count">
            {edges.filter((edge) => !edge.hidden).length}
          </span>
          <span data-testid="positions">
            {JSON.stringify(
              nodes.map(({ id, position }) => ({ id, position })),
            )}
          </span>
          {exploration && (
            <button onClick={onReturnGlobal}>Return to global map</button>
          )}
          <button
            onClick={() =>
              onNodesChange(
                new NodeChangeset([
                  {
                    id: "group:web",
                    type: "position",
                    position: { x: 123, y: 456 },
                  },
                ]),
              )
            }
          >
            Move module
          </button>
          <span data-testid="selection">{selection?.id ?? ""}</span>
          {nodes
            .filter((node) => !node.hidden)
            .map((node) => (
              <button
                key={node.id}
                onClick={() =>
                  onSelection({
                    kind: node.type === "moduleGroup" ? "group" : "node",
                    id: node.id,
                  })
                }
              >
                Canvas {node.data.label}
              </button>
            ))}
          {edges
            .filter((edge) => !edge.hidden)
            .map((edge) => (
              <button
                key={edge.id}
                onClick={() => onSelection({ kind: "edge", id: edge.id })}
              >
                Edge {edge.data?.label}
              </button>
            ))}
          <button onClick={() => onSelection(null)}>
            Clear canvas selection
          </button>
        </section>
      );
    },
}));

const realGraph: DiagramGraph = {
  groups: [{ id: "backend", label: "Real backend", description: null }],
  nodes: [
    {
      id: "real_core",
      label: "RealCore",
      type: "module",
      description: "Generated module description.",
      groupId: "backend",
      path: "src/server/order-service.ts",
      shape: "box",
    },
    {
      id: "real_file",
      label: "RealFile",
      type: "file",
      description: "Generated file description.",
      groupId: null,
      path: "src/real.ts",
      shape: "document",
    },
  ],
  edges: [
    {
      from: "real_core",
      to: "real_file",
      label: "imports",
      description: "Generated relationship description.",
      style: "solid",
      evidencePath: "src/evidence.ts",
    },
  ],
};

interface MockRequest {
  init: RequestInit;
  controller: ReadableStreamDefaultController<Uint8Array>;
}
let requests: MockRequest[];
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  requests = [];
  window.localStorage.clear();
  resetLegacyCredentialMigrationForTests();
  fetchMock = vi.fn((url: string, init: RequestInit) => {
    if (url !== "/api/generate/stream")
      throw new Error(`Unexpected API: ${url}`);
    return Promise.resolve(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            requests.push({ init, controller });
          },
          // Intentionally ignore abort here to simulate an uncooperative transport
          // delivering a buffered message after cancellation.
        }),
      ),
    );
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  resetLegacyCredentialMigrationForTests();
  vi.unstubAllGlobals();
});

async function generate(url = "https://github.com/acme/real", count = 1) {
  fireEvent.change(screen.getByRole("textbox", { name: "GitHub repository" }), {
    target: { value: url },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Generate/ }));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(count));
  return requests[count - 1]!;
}

async function emit(request: MockRequest, message: object, close = false) {
  await act(async () => {
    request.controller.enqueue(
      new TextEncoder().encode(`data: ${JSON.stringify(message)}\n\n`),
    );
    if (close) request.controller.close();
  });
}

async function complete(
  request: MockRequest,
  graph: unknown = realGraph,
  extra = {},
) {
  await emit(request, {
    status: "complete",
    graph,
    diagram: "flowchart TD\nA-->B",
    ...extra,
  });
}

function expectDemoMap() {
  expect(screen.getByTestId("node-count")).toHaveTextContent(
    String(mockGraph.nodes.length - 3),
  );
  expect(screen.getByTestId("edge-count")).toHaveTextContent(
    String(mockGraph.edges.length),
  );
  expect(screen.getByRole("button", { name: "Demo" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
}

describe("CodeAtlas repository generation", () => {
  it("explores successive neighbors separately from selection and returns without resetting positions", () => {
    render(<CodeAtlasWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Move module" }));
    const positions = screen.getByTestId("positions").textContent;
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas CheckoutPage" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Explore related nodes" }),
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Exploration center: CheckoutPage",
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Step 1",
    );
    expect(screen.getByTestId("node-count")).toHaveTextContent("3");
    expect(screen.getByTestId("edge-count")).toHaveTextContent("3");
    expect(screen.queryByText("Canvas inventory.ts")).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas submitOrder()" }),
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Exploration center: CheckoutPage",
    );
    expect(
      within(screen.getByLabelText("Repository explorer")).getByRole("button", {
        name: "submitOrder()",
      }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "Explore related nodes" }),
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Exploration center: submitOrder()",
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Step 2",
    );
    expect(
      screen.getByRole("button", { name: "Canvas orders/route.ts" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Return to global map" }),
    );
    expectDemoMap();
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    expect(screen.getByTestId("positions").textContent).toBe(positions);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("keeps exploration center when selecting outside the scope and clears it on pane/Inspector close", () => {
    render(<CodeAtlasWorkspace />);
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas CheckoutPage" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Explore related nodes" }),
    );
    fireEvent.click(
      within(screen.getByLabelText("Repository explorer")).getByRole("button", {
        name: "inventory.ts",
      }),
    );
    expect(
      screen.getByRole("button", { name: "Canvas inventory.ts" }),
    ).toBeVisible();
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "CheckoutPage",
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "selected item is outside this neighborhood",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Explore related nodes" }),
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "inventory.ts",
    );
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "Step 1",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Clear canvas selection" }),
    );
    expectDemoMap();
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas CheckoutPage" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Explore related nodes" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expectDemoMap();
    expect(
      screen.queryByRole("button", { name: "Return to global map" }),
    ).not.toBeInTheDocument();
  });

  it("clears local exploration on reset and Demo/Real switches, including a mocked real Graph", async () => {
    render(<CodeAtlasWorkspace />);
    const explore = (name: string) => {
      fireEvent.click(screen.getByRole("button", { name: `Canvas ${name}` }));
      fireEvent.click(
        screen.getByRole("button", { name: "Explore related nodes" }),
      );
    };
    explore("Application API");
    fireEvent.click(
      screen.getByRole("button", { name: "Reset node positions" }),
    );
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
    explore("CheckoutPage");
    fireEvent.click(screen.getByRole("button", { name: "Real" }));
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
    await complete(await generate());
    await screen.findByText("Graph ready");
    explore("RealCore");
    expect(screen.getByLabelText("Exploration context")).toHaveTextContent(
      "RealCore",
    );
    expect(screen.getByTestId("node-count")).toHaveTextContent("2");
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    expectDemoMap();
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Real" }));
    expect(
      screen.getByRole("button", { name: "Canvas RealCore" }),
    ).toBeVisible();
    expect(
      screen.queryByLabelText("Exploration context"),
    ).not.toBeInTheDocument();
  });

  it("prefills a Landing repository in Real mode without generating on mount or replay", async () => {
    render(
      <StrictMode>
        <CodeAtlasWorkspace
          initialRepository={{ username: "acme", repo: "real" }}
        />
      </StrictMode>,
    );
    expect(
      screen.getByRole("textbox", { name: "GitHub repository" }),
    ).toHaveValue("acme/real");
    expect(screen.getByRole("button", { name: "Real" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("node-count")).toHaveTextContent("0");
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Generate" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());
    expect(JSON.parse(String(requests[0]!.init.body))).toEqual({
      username: "acme",
      repo: "real",
    });
    await complete(requests[0]!);
    await screen.findByText("Graph ready");
    expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("aborts an old workspace entry and rejects its late result when the route repository changes", async () => {
    const { rerender } = render(
      <CodeAtlasWorkspace
        key="acme/first"
        initialRepository={{ username: "acme", repo: "first" }}
      />,
    );
    const first = await generate("acme/first");
    rerender(
      <CodeAtlasWorkspace
        key="acme/second"
        initialRepository={{ username: "acme", repo: "second" }}
      />,
    );
    expect(first.init.signal?.aborted).toBe(true);
    expect(
      screen.getByRole("textbox", { name: "GitHub repository" }),
    ).toHaveValue("acme/second");
    expect(screen.getByTestId("node-count")).toHaveTextContent("0");
    expect(fetchMock).toHaveBeenCalledOnce();
    await complete(first);
    expect(screen.queryByText("Graph ready")).not.toBeInTheDocument();
    expect(screen.getByTestId("node-count")).toHaveTextContent("0");
    await complete(await generate("acme/second", 2));
    await screen.findByText("Graph ready");
    expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
  });

  it.each(["https://github.com/acme/real", "acme/real"])(
    "uses the original SSE API for %s without cancellation credentials",
    async (url) => {
      render(<CodeAtlasWorkspace />);
      const request = await generate(url);
      expect(JSON.parse(String(request.init.body))).toEqual({
        username: "acme",
        repo: "real",
      });
      expect(request.init.signal).toBeInstanceOf(AbortSignal);
      await complete(request);
      await screen.findByText("Graph ready");
      expect(fetchMock).toHaveBeenCalledOnce();
    },
  );

  it.each(["not a repo", "https://example.com/acme/repo", "acme/.."])(
    "does not request generation for invalid input %s",
    (url) => {
      render(<CodeAtlasWorkspace />);
      fireEvent.change(
        screen.getByRole("textbox", { name: "GitHub repository" }),
        { target: { value: url } },
      );
      fireEvent.click(screen.getByRole("button", { name: "Generate" }));
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Enter a public GitHub URL or owner/repo",
      );
      expect(fetchMock).not.toHaveBeenCalled();
      expectDemoMap();
    },
  );

  it("publishes only the validated final Graph and synchronizes canvas, search, sidebar and details", async () => {
    render(<CodeAtlasWorkspace />);
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas createOrder()" }),
    );
    const request = await generate();
    await emit(request, { status: "graph", graph: realGraph });
    expectDemoMap();
    expect(screen.getByTestId("selection")).toHaveTextContent("create_order");
    await complete(request);
    await screen.findByText("Graph ready");

    expect(screen.getByTestId("node-count")).toHaveTextContent("2");
    expect(screen.getByTestId("edge-count")).toHaveTextContent("1");
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    expect(screen.queryByText("Canvas createOrder()")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Real" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(
      within(screen.getByLabelText("Repository explorer")).getByText(
        "acme/real",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "RealFile" }),
    ).toBeInTheDocument();
    fireEvent.change(screen.getByRole("combobox", { name: "Search nodes" }), {
      target: { value: "RealCore" },
    });
    fireEvent.keyDown(screen.getByRole("combobox"), { key: "Enter" });
    const details = screen.getByLabelText("Selection details");
    expect(
      within(details).getByRole("heading", { name: "RealCore" }),
    ).toBeInTheDocument();
    expect(
      within(details).getByText("Generated module description."),
    ).toBeInTheDocument();
    expect(within(details).getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/acme/real/blob/HEAD/src/server/order-service.ts",
    );
    expect(
      screen.queryByText("MOCK SOURCE · ILLUSTRATIVE ONLY"),
    ).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Mock source/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edge imports" }));
    expect(
      within(details).getByText("Generated relationship description."),
    ).toBeInTheDocument();
    expect(within(details).getByRole("link")).toHaveTextContent(
      "src/evidence.ts",
    );
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([
    ["missing Graph", undefined, "without a Graph"],
    [
      "invalid Schema",
      { groups: [], nodes: [], edges: [] },
      "schema validation",
    ],
    [
      "invalid endpoints",
      { ...realGraph, edges: [{ ...realGraph.edges[0], to: "missing" }] },
      "Unknown edge endpoint",
    ],
    [
      "duplicate IDs",
      { ...realGraph, nodes: [realGraph.nodes[0], realGraph.nodes[0]] },
      "Duplicate node ID",
    ],
  ])("keeps the old map on %s", async (_name, graph, error) => {
    render(<CodeAtlasWorkspace />);
    const request = await generate();
    await emit(request, { status: "complete", graph });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(String(error)),
    );
    expectDemoMap();
    expect(screen.queryByText("Graph ready")).not.toBeInTheDocument();
  });

  it.each([400, 500])(
    "shows HTTP %i errors while preserving Demo",
    async (status) => {
      fetchMock.mockResolvedValueOnce(
        Response.json({ error: `HTTP failure ${status}` }, { status }),
      );
      render(<CodeAtlasWorkspace />);
      await generate();
      await waitFor(() =>
        expect(screen.getByRole("alert")).toHaveTextContent(
          `HTTP failure ${status}`,
        ),
      );
      expectDemoMap();
    },
  );

  it("shows SSE errors and premature EOF without publishing candidate Graphs", async () => {
    render(<CodeAtlasWorkspace />);
    const first = await generate();
    await emit(first, {
      status: "error",
      error: "Model unavailable",
      error_code: "STREAM_FAILED",
    });
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent("Model unavailable"),
    );
    expectDemoMap();
    const second = await generate("acme/real", 2);
    await emit(second, { status: "graph", graph: realGraph }, true);
    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        "stream ended before completion",
      ),
    );
    expectDemoMap();
  });

  it("cancels the request and rejects a late successful completion", async () => {
    render(<CodeAtlasWorkspace />);
    const request = await generate();
    fireEvent.click(screen.getByRole("button", { name: "Cancel generation" }));
    expect(request.init.signal?.aborted).toBe(true);
    await complete(request);
    expect(screen.getByText("Generation cancelled")).toBeInTheDocument();
    expect(screen.queryByText("Graph ready")).not.toBeInTheDocument();
    expectDemoMap();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each(["acme/second", "acme/real"])(
    "ignores a superseded request when generating %s",
    async (nextRepository) => {
      render(<CodeAtlasWorkspace />);
      const first = await generate();
      const second = await generate(nextRepository, 2);
      expect(first.init.signal?.aborted).toBe(true);
      await complete(second);
      await screen.findByText("Graph ready");
      await complete(first, {
        ...realGraph,
        nodes: [{ ...realGraph.nodes[0], label: "Stale result" }],
      });
      expect(screen.queryByText("Canvas Stale result")).not.toBeInTheDocument();
      expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
      expect(
        within(screen.getByLabelText("Repository explorer")).getByText(
          nextRepository,
        ),
      ).toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(2);
    },
  );

  it.each([0, 1])(
    "keeps a prior real map and labels the new request's coverage when regeneration fails (%i read)",
    async (readSuccessCount) => {
      render(<CodeAtlasWorkspace />);
      await complete(await generate());
      await screen.findByText("Graph ready");
      fireEvent.click(screen.getByRole("button", { name: "Canvas RealCore" }));
      const request = await generate("acme/bad", 2);
      await emit(request, {
        status: "started",
        source_sampling: {
          candidateCount: 2,
          scheduledCount: 2,
          readSuccessCount,
          excerptCount: readSuccessCount,
          failedCount: 2 - readSuccessCount,
          notAttemptedCount: 0,
          fallbackAttemptCount: 0,
          fallbackSuccessCount: 0,
          budgetExhausted: false,
        },
      });
      await complete(request, { nodes: [] });
      await screen.findByRole("alert");
      expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
      expect(screen.getByTestId("selection")).toHaveTextContent("real_core");
      expect(
        within(screen.getByLabelText("Repository explorer")).getByText(
          "acme/real",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent(
        /for this generation request \(acme\/bad\)/,
      );
      expect(screen.getByRole("note")).not.toHaveTextContent(
        "This architecture map",
      );
    },
  );

  it("separates Demo and Real maps and clears selections when switching", async () => {
    render(<CodeAtlasWorkspace />);
    fireEvent.click(screen.getByRole("button", { name: "Real" }));
    expect(screen.getByTestId("node-count")).toHaveTextContent("0");
    expect(screen.getByTestId("edge-count")).toHaveTextContent("0");
    expect(screen.queryByText("Canvas createOrder()")).not.toBeInTheDocument();
    await complete(await generate());
    await screen.findByText("Graph ready");
    fireEvent.click(screen.getByRole("button", { name: "Canvas RealCore" }));
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    expectDemoMap();
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    expect(screen.getByText("Ready")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Real" }));
    expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
    expect(screen.queryByText("Canvas createOrder()")).not.toBeInTheDocument();
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
  });

  it("cancels pending generation when switching to Demo", async () => {
    render(<CodeAtlasWorkspace />);
    const request = await generate();
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    await complete(request);
    expect(request.init.signal?.aborted).toBe(true);
    expectDemoMap();
    expect(screen.queryByText("Graph ready")).not.toBeInTheDocument();
  });

  it("shows persistence_warning as a warning alongside a successful Graph", async () => {
    render(<CodeAtlasWorkspace />);
    await complete(await generate(), realGraph, {
      persistence_warning: "Could not cache this diagram.",
    });
    await screen.findByText("Graph ready");
    expect(screen.getByRole("note")).toHaveTextContent(
      "Could not cache this diagram.",
    );
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Canvas RealCore")).toBeInTheDocument();
  });

  it("keeps zero-source and persistence warnings separate across SSE completion and Demo switching", async () => {
    render(<CodeAtlasWorkspace />);
    const request = await generate();
    await emit(request, {
      status: "started",
      source_file_count: 0,
      source_sampling: {
        candidateCount: 12,
        scheduledCount: 6,
        readSuccessCount: 0,
        excerptCount: 0,
        failedCount: 6,
        notAttemptedCount: 6,
        fallbackAttemptCount: 6,
        fallbackSuccessCount: 0,
        budgetExhausted: true,
      },
    });
    expect(
      await screen.findByText(/No source files could be read/),
    ).toBeVisible();
    await complete(request, realGraph, {
      persistence_warning: "Could not cache this diagram.",
    });
    await screen.findByText("Graph ready");
    expect(screen.getByText(/No source files could be read/)).toHaveTextContent(
      "relationships have not been verified against source excerpts",
    );
    expect(screen.getAllByRole("note")).toHaveLength(2);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    expect(
      screen.queryByText(/No source files could be read/),
    ).not.toBeInTheDocument();
    expectDemoMap();
  });

  it.each([
    {
      readSuccessCount: 1,
      excerptCount: 1,
      failedCount: 1,
      notAttemptedCount: 0,
      warning: true,
    },
    {
      readSuccessCount: 2,
      excerptCount: 1,
      failedCount: 0,
      notAttemptedCount: 0,
      warning: false,
    },
  ])(
    "shows only incomplete coverage warnings ($readSuccessCount read)",
    async (sample) => {
      render(<CodeAtlasWorkspace />);
      await complete(await generate(), realGraph, {
        source_sampling: {
          candidateCount: 2,
          scheduledCount: 2,
          ...sample,
          fallbackAttemptCount: 0,
          fallbackSuccessCount: 0,
          budgetExhausted: false,
        },
      });
      await screen.findByText("Graph ready");
      expect(!!screen.queryByText(/Limited source coverage/)).toBe(
        sample.warning,
      );
    },
  );

  it("synchronizes explicit module aliases, entity selection and clearing across panels", () => {
    render(<CodeAtlasWorkspace />);
    const explorer = within(screen.getByLabelText("Repository explorer"));
    const alias = explorer.getByRole("button", {
      name: "Application API",
    });
    fireEvent.click(alias);
    expect(alias).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("selection")).toHaveTextContent("group:api");
    expect(
      screen.getByRole("heading", { name: "Application API" }),
    ).toBeVisible();
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas CheckoutPage" }),
    );
    expect(alias).toHaveAttribute("aria-pressed", "false");
    expect(
      explorer.getByRole("button", { name: "CheckoutPage" }),
    ).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(
      screen.getByRole("button", { name: "Clear canvas selection" }),
    );
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    expect(explorer.queryAllByRole("button", { pressed: true })).toHaveLength(
      0,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Canvas Application API" }),
    );
    expect(alias).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "Close details" }));
    expect(alias).toHaveAttribute("aria-pressed", "false");
  });

  it("clears folded module highlights on reset and Demo/Real switches", () => {
    render(<CodeAtlasWorkspace />);
    const chooseAlias = () =>
      fireEvent.click(
        within(screen.getByLabelText("Repository explorer")).getByRole(
          "button",
          { name: "Application API" },
        ),
      );
    chooseAlias();
    fireEvent.click(
      screen.getByRole("button", { name: "Reset node positions" }),
    );
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    expect(
      within(screen.getByLabelText("Repository explorer")).queryAllByRole(
        "button",
        { pressed: true },
      ),
    ).toHaveLength(0);
    chooseAlias();
    fireEvent.click(screen.getByRole("button", { name: "Real" }));
    expect(screen.getByTestId("selection")).toBeEmptyDOMElement();
    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    expect(
      within(screen.getByLabelText("Repository explorer")).queryAllByRole(
        "button",
        { pressed: true },
      ),
    ).toHaveLength(0);
  });
});
