import { act, cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type * as ReactFlowModule from "@xyflow/react";
import { FitLoadedGraph } from "./code-graph-canvas";

const state = vi.hoisted(() => ({ initialized: false, fitView: vi.fn() }));
vi.mock("@xyflow/react", async (importOriginal) => ({
  ...(await importOriginal<typeof ReactFlowModule>()),
  useNodesInitialized: () => state.initialized,
  useReactFlow: () => ({ fitView: state.fitView }),
}));

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  state.initialized = false;
  state.fitView.mockReset();
});

it("fits each loaded map only after its nodes are initialized and a render frame has elapsed", () => {
  let frame: FrameRequestCallback | undefined;
  vi.spyOn(window, "requestAnimationFrame").mockImplementation((callback) => {
    frame = callback;
    return 1;
  });
  vi.spyOn(window, "cancelAnimationFrame").mockImplementation(() => undefined);
  const { rerender } = render(<FitLoadedGraph mapVersion={0} />);
  expect(frame).toBeUndefined();
  expect(state.fitView).not.toHaveBeenCalled();

  state.initialized = true;
  rerender(<FitLoadedGraph mapVersion={0} />);
  expect(state.fitView).not.toHaveBeenCalled();
  act(() => frame?.(0));
  expect(state.fitView).toHaveBeenCalledOnce();
  state.initialized = false;
  rerender(<FitLoadedGraph mapVersion={0} />);
  state.initialized = true;
  frame = undefined;
  rerender(<FitLoadedGraph mapVersion={0} />);
  expect(frame).toBeUndefined();
  expect(state.fitView).toHaveBeenCalledOnce();
  rerender(<FitLoadedGraph mapVersion={1} />);
  act(() => frame?.(1));
  expect(state.fitView).toHaveBeenCalledTimes(2);
});
