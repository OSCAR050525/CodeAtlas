import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentPanel } from "./agent-panel";
import { demoRepository, mockGraph } from "~/features/codeatlas/mock-graph";
import type { AgentEvent } from "~/features/codeatlas/agent";
const props = {
  mode: "demo" as const,
  repository: { username: demoRepository.owner, repo: demoRepository.name },
  graph: mockGraph,
  selectedId: "submit_order",
  onSelect: vi.fn(),
};
const started: AgentEvent = {
  type: "started",
  conversation_id: "a".repeat(8) + "-1111-4111-8111-111111111111",
  provider: "deepseek",
  model: "deepseek-flash",
};
const complete: AgentEvent = {
  type: "completed",
  answer: "Demo fixture: rejects unsuccessful requests.",
  cost: null,
  usage_complete: false,
  evidence: [
    {
      id: "e1",
      filePath: "src/lib/submit-order.ts",
      startLine: 6,
      endLine: 6,
      snippet: 'if (!response.ok) throw new Error("Order failed");',
      source: "demo",
      commitSha: null,
      blobSha: null,
      url: null,
    },
  ],
};
function stream(events: AgentEvent[]) {
  return new Response(
    new ReadableStream({
      start(c) {
        for (const e of events)
          c.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(e)}\n\n`));
        c.close();
      },
    }),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function ask(text = "Explain submitOrder") {
  fireEvent.change(screen.getByLabelText("Ask about this codebase"), {
    target: { value: text },
  });
  fireEvent.click(screen.getByRole("button", { name: /^Ask Agent$/ }));
}
describe("Agent panel", () => {
  it("Stop invalidates late answers and allows a new question", async () => {
    let target: ReadableStreamDefaultController;
    const fetch = vi
      .fn()
      .mockImplementationOnce(
        async () =>
          new Response(
            new ReadableStream({
              start(c) {
                target = c;
              },
            }),
          ),
      )
      .mockImplementationOnce(async () =>
        stream([started, { ...complete, answer: "Fresh answer" }]),
      );
    vi.stubGlobal("fetch", fetch);
    render(<AgentPanel {...props} />);
    await ask();
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    fireEvent.click(screen.getByRole("button", { name: "Stop Agent" }));
    expect(fetch.mock.calls[0]![1].signal.aborted).toBe(true);
    target!.enqueue(
      new TextEncoder().encode(`data: ${JSON.stringify(complete)}\n\n`),
    );
    target!.close();
    await ask("A new question");
    expect(await screen.findByText("Fresh answer")).toBeInTheDocument();
    expect(screen.queryByText(complete.answer)).not.toBeInTheDocument();
  });
  it("shows tool trace and labelled actual evidence, follows up with server conversation ID", async () => {
    const fetch = vi.fn().mockImplementation(async () =>
      stream([
        started,
        { type: "tool_started", id: "t", name: "read_file" },
        {
          type: "tool_completed",
          id: "t",
          name: "read_file",
          summary: "Read 1 excerpt",
        },
        complete,
      ]),
    );
    vi.stubGlobal("fetch", fetch);
    render(<AgentPanel {...props} />);
    await ask();
    expect(await screen.findByText(complete.answer)).toBeInTheDocument();
    expect(
      screen.getByText("Demo fixture · src/lib/submit-order.ts:6–6"),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByText("Demo fixture · src/lib/submit-order.ts:6–6"),
    );
    expect(screen.getByText(/6 if/)).toBeInTheDocument();
    await ask("Where is error handling?");
    await waitFor(() => expect(fetch).toHaveBeenCalledTimes(2));
    const req = JSON.parse(fetch.mock.calls[1]![1].body as string);
    expect(req.conversation_id).toBe(started.conversation_id);
    expect(req.selected_id).toBe("submit_order");
    expect(fetch.mock.calls[0]![1]).toMatchObject({
      credentials: "omit",
      signal: expect.any(AbortSignal),
    });
  });
  it("new chat aborts old stream and ignores late completion", async () => {
    let target: ReadableStreamDefaultController;
    const fetch = vi.fn().mockImplementation(
      async () =>
        new Response(
          new ReadableStream({
            start(c) {
              target = c;
            },
          }),
        ),
    );
    vi.stubGlobal("fetch", fetch);
    render(<AgentPanel {...props} />);
    await ask();
    await waitFor(() => expect(fetch).toHaveBeenCalledOnce());
    const signal = fetch.mock.calls[0]![1].signal as AbortSignal;
    fireEvent.click(screen.getByRole("button", { name: "New chat" }));
    expect(signal.aborted).toBe(true);
    target!.enqueue(
      new TextEncoder().encode(`data: ${JSON.stringify(complete)}\n\n`),
    );
    target!.close();
    await waitFor(() =>
      expect(screen.queryByText(complete.answer)).not.toBeInTheDocument(),
    );
  });
  it("shows errors for HTTP, SSE error and early disconnect", async () => {
    const fetch = vi
      .fn()
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
      .mockResolvedValueOnce(
        stream([{ type: "error", message: "SOURCE_UNAVAILABLE" }]),
      )
      .mockResolvedValueOnce(stream([started]));
    vi.stubGlobal("fetch", fetch);
    render(<AgentPanel {...props} />);
    await ask();
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 500");
    await waitFor(() =>
      expect(
        screen.getByLabelText("Ask about this codebase"),
      ).not.toBeDisabled(),
    );
    await ask();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "SOURCE_UNAVAILABLE",
    );
    await waitFor(() =>
      expect(
        screen.getByLabelText("Ask about this codebase"),
      ).not.toBeDisabled(),
    );
    await ask();
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "before completion",
    );
  });
});
