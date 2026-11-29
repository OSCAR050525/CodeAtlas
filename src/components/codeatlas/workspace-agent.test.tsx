import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { CodeAtlasWorkspace } from "./codeatlas-workspace";

vi.mock("next/dynamic", () => ({
  default: () => () => <div>Map drawing surface</div>,
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
it("keeps Inspector/node context and clears Agent conversation when switching Demo/Real", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(c) {
            c.enqueue(
              new TextEncoder().encode(
                `data: ${JSON.stringify({ type: "completed", answer: "Demo-only answer", evidence: [], cost: null, usage_complete: false })}\n\n`,
              ),
            );
            c.close();
          },
        }),
      ),
    ),
  );
  render(<CodeAtlasWorkspace />);
  const explorer = within(screen.getByLabelText("Repository explorer"));
  fireEvent.click(explorer.getByRole("button", { name: "Application API" }));
  fireEvent.click(screen.getByRole("button", { name: "Agent" }));
  expect(screen.getByText("Context: Application API")).toBeInTheDocument();
  fireEvent.click(explorer.getByRole("button", { name: "submitOrder()" }));
  expect(screen.getByText("Context: submitOrder()")).toBeInTheDocument();
  fireEvent.change(screen.getByLabelText("Ask about this codebase"), {
    target: { value: "Explain this" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask Agent" }));
  expect(await screen.findByText("Demo-only answer")).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Real" }));
  expect(screen.queryByText("Demo-only answer")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Ask Agent" })).toBeDisabled();
  fireEvent.click(screen.getByRole("button", { name: "Demo" }));
  expect(screen.queryByText("Demo-only answer")).not.toBeInTheDocument();
  expect(screen.getByText("Context: Repository overview")).toBeInTheDocument();
});
