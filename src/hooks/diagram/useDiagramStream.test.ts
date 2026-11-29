import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { streamDiagramGeneration } from "~/features/diagram/api";
import { useCodeAtlasGeneration } from "~/hooks/codeatlas/useCodeAtlasGeneration";
import { useDiagramStream } from "~/hooks/diagram/useDiagramStream";

const { streamDiagramGenerationMock } = vi.hoisted(() => ({
  streamDiagramGenerationMock: vi.fn(),
}));

vi.mock("~/features/diagram/api", () => ({
  streamDiagramGeneration: streamDiagramGenerationMock,
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useDiagramStream", () => {
  it("retains sampling statistics from the SSE update through completion and clears a new run", async () => {
    const sampling = {
      candidateCount: 12,
      scheduledCount: 6,
      readSuccessCount: 0,
      excerptCount: 0,
      failedCount: 6,
      notAttemptedCount: 6,
      fallbackAttemptCount: 6,
      fallbackSuccessCount: 0,
      budgetExhausted: true,
    };
    let calls = 0;
    streamDiagramGenerationMock.mockImplementation(
      async (_params, handlers) => {
        if (++calls === 1) {
          await handlers.onMessage({
            status: "started",
            source_sampling: sampling,
          });
          await handlers.onMessage({
            status: "explanation_chunk",
            chunk: "docs only",
          });
          await handlers.onMessage({
            status: "complete",
            diagram: "",
            explanation: "done",
          });
        }
      },
    );
    const { result } = renderHook(() =>
      useDiagramStream({
        username: "owner",
        repo: "repo",
        onComplete: async () => undefined,
      }),
    );
    await act(async () => {
      await result.current.runGeneration();
    });
    expect(result.current.state.sourceSampling).toEqual(sampling);
    await act(async () => {
      await result.current.runGeneration();
    });
    expect(result.current.state.sourceSampling).toBeUndefined();
  });
  beforeEach(() => {
    streamDiagramGenerationMock.mockReset();
    streamDiagramGenerationMock.mockImplementation(
      async (_params, handlers) => {
        await handlers.onMessage({
          status: "started",
          source_file_count: 12,
          message: "starting",
          cost_summary: {
            kind: "estimate",
            approximate: true,
            amountUsd: 0.0123,
            display: "$0.0123 USD",
            pricingModel: "gpt-5.6-terra",
            usage: {
              inputTokens: 1000,
              outputTokens: 2000,
              totalTokens: 3000,
            },
          },
        });
        await handlers.onMessage({
          status: "explanation_chunk",
          chunk: "Repo details",
        });
        await handlers.onMessage({
          status: "complete",
          cost_summary: {
            kind: "actual",
            approximate: false,
            amountUsd: 0.009,
            display: "$0.0090 USD",
            pricingModel: "gpt-5.6-terra",
            usage: {
              inputTokens: 900,
              outputTokens: 1800,
              totalTokens: 2700,
            },
          },
          diagram: "flowchart TD\nA-->B",
          explanation: "done",
          graph: {
            groups: [],
            nodes: [
              {
                id: "a",
                label: "A",
                type: "component",
                description: null,
                groupId: null,
                path: null,
                shape: null,
              },
            ],
            edges: [],
          },
        });
      },
    );
  });

  it("updates state through stream lifecycle", async () => {
    const onComplete = vi.fn(async () => undefined);

    const { result } = renderHook(() =>
      useDiagramStream({
        username: "acme",
        repo: "demo",
        onComplete,
      }),
    );

    await act(async () => {
      await result.current.runGeneration();
    });

    expect(result.current.state.status).toBe("complete");
    expect(result.current.state.diagram).toContain("flowchart TD");
    expect(result.current.state.graph?.nodes).toHaveLength(1);
    expect(result.current.state.costSummary?.kind).toBe("actual");
    expect(result.current.state.sourceFileCount).toBe(12);
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(streamDiagramGenerationMock.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        username: "acme",
        repo: "demo",
        cancellationMode: "session",
        signal: expect.any(AbortSignal),
      }),
    );
    expect(streamDiagramGenerationMock.mock.calls[0]?.[0]).not.toHaveProperty(
      "apiKey",
    );
    expect(streamDiagramGenerationMock.mock.calls[0]?.[0]).not.toHaveProperty(
      "githubPat",
    );
  });

  it("keeps the current phase while recording keep-alives and source coverage", async () => {
    streamDiagramGenerationMock.mockImplementationOnce(
      async (_params, handlers) => {
        await handlers.onMessage({
          status: "explanation",
          source_file_count: 12,
        });
        handlers.onActivity();
      },
    );
    const { result } = renderHook(() =>
      useDiagramStream({
        username: "acme",
        repo: "demo",
        onComplete: vi.fn(async () => undefined),
      }),
    );
    await act(async () => {
      await result.current.runGeneration();
    });
    expect(result.current.state).toMatchObject({
      status: "explanation",
      sourceFileCount: 12,
      startedAt: expect.any(Number),
      lastActivityAt: expect.any(Number),
    });
    expect(result.current.state.explanation).toBeUndefined();
  });

  it("commits multiple explanation chunks at most once per frame", async () => {
    let frameCallback: FrameRequestCallback | null = null;
    const requestFrame = vi
      .spyOn(window, "requestAnimationFrame")
      .mockImplementation((callback) => {
        frameCallback = callback;
        return 42;
      });
    vi.spyOn(window, "cancelAnimationFrame").mockImplementation(
      () => undefined,
    );

    streamDiagramGenerationMock.mockImplementationOnce(
      async (_params, handlers) => {
        await handlers.onMessage({ status: "explanation_chunk", chunk: "A" });
        await handlers.onMessage({ status: "explanation_chunk", chunk: "B" });
        await handlers.onMessage({ status: "explanation_chunk", chunk: "C" });
      },
    );

    const { result } = renderHook(() =>
      useDiagramStream({
        username: "acme",
        repo: "demo",
        onComplete: vi.fn(async () => undefined),
      }),
    );

    await act(async () => {
      await result.current.runGeneration();
    });

    expect(requestFrame).toHaveBeenCalledTimes(1);
    expect(result.current.state.explanation).toBeUndefined();

    act(() => {
      frameCallback?.(0);
    });

    expect(result.current.state.explanation).toBe("ABC");
  });

  it("ignores messages from a generation superseded by a newer run", async () => {
    let releaseFirstRun!: () => void;
    const firstRunBlocked = new Promise<void>((resolve) => {
      releaseFirstRun = resolve;
    });
    let runCount = 0;

    streamDiagramGenerationMock.mockImplementation(
      async (_params, handlers) => {
        runCount += 1;
        const runNumber = runCount;
        if (runNumber === 1) {
          await firstRunBlocked;
        }
        await handlers.onMessage({
          status: "complete",
          diagram: `flowchart TD\nA-->${runNumber}`,
          explanation: `run ${runNumber}`,
        });
      },
    );

    const { result } = renderHook(() =>
      useDiagramStream({
        username: "acme",
        repo: "demo",
        onComplete: vi.fn(async () => undefined),
      }),
    );

    let firstRun!: Promise<unknown>;
    act(() => {
      firstRun = result.current.runGeneration();
    });
    await act(async () => {
      await result.current.runGeneration();
    });

    expect(result.current.state.diagram).toContain("A-->2");

    await act(async () => {
      releaseFirstRun();
      await firstRun;
    });

    expect(result.current.state.diagram).toContain("A-->2");
  });
});

it("cancels the active request and ignores late stream messages", async () => {
  let signal: AbortSignal | undefined;
  let send:
    | ((message: {
        status: string;
        chunk?: string;
        diagram?: string;
      }) => Promise<boolean>)
    | undefined;
  let finish!: () => void;
  streamDiagramGenerationMock.mockImplementation((params, handlers) => {
    signal = params.signal;
    send = handlers.onMessage;
    return new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const onComplete = vi.fn(async () => undefined);
  const { result } = renderHook(() =>
    useDiagramStream({ username: "acme", repo: "demo", onComplete }),
  );
  let pending!: Promise<unknown>;
  act(() => {
    pending = result.current.runGeneration();
  });
  await act(async () => {
    await send?.({ status: "explanation_chunk", chunk: "Repository analysis" });
    await send?.({ status: "graph_sent" });
  });
  act(() => result.current.cancelGeneration());
  expect(signal?.aborted).toBe(true);
  expect(result.current.state.errorCode).toBe("GENERATION_CANCELLED");
  expect(result.current.state.explanation).toBe("Repository analysis");
  let outcome: unknown;
  await act(async () => {
    await send?.({ status: "complete", diagram: "late" });
    finish();
    outcome = await pending;
  });
  expect(outcome).toEqual({ status: "aborted" });
  expect(result.current.state.errorCode).toBe("GENERATION_CANCELLED");
  expect(result.current.state.diagram).toBeUndefined();
  expect(onComplete).not.toHaveBeenCalled();
});

it("retains useful analysis when the server reports a failure", async () => {
  streamDiagramGenerationMock.mockImplementation(async (_params, handlers) => {
    await handlers.onMessage({
      status: "explanation_chunk",
      chunk: "Useful architecture analysis",
    });
    await handlers.onMessage({
      status: "error",
      error: "Connection failed",
      error_code: "STREAM_FAILED",
      failure_stage: "graph",
      used_own_key: false,
      repository_visibility: "public",
    });
  });
  const { result } = renderHook(() =>
    useDiagramStream({
      username: "acme",
      repo: "demo",
      onComplete: async () => undefined,
    }),
  );
  let outcome: unknown;
  await act(async () => {
    outcome = await result.current.runGeneration();
  });
  expect(outcome).toEqual({
    status: "error",
    errorCode: "STREAM_FAILED",
    failureStage: "graph",
    usedOwnKey: false,
    visibility: "public",
  });
  expect(result.current.state.status).toBe("error");
  expect(result.current.state.explanation).toBe("Useful architecture analysis");
});

it("replaces a cancelled attempt's buffered overview instead of joining two generations", async () => {
  streamDiagramGenerationMock.mockImplementation(async (_params, handlers) => {
    await handlers.onMessage({
      status: "explanation_chunk",
      chunk: "Abandoned draft",
    });
    await handlers.onMessage({
      status: "explanation",
      explanation: "",
      message: "Retrying a slow model request...",
    });
    await handlers.onMessage({
      status: "explanation_chunk",
      chunk: "Fresh overview",
    });
    await handlers.onMessage({ status: "graph" });
  });
  const { result } = renderHook(() =>
    useDiagramStream({ username: "acme", repo: "demo", onComplete: vi.fn() }),
  );
  await act(async () => {
    await result.current.runGeneration();
  });
  expect(result.current.state.explanation).toBe("Fresh overview");
});

type PendingGeneration = {
  params: Parameters<typeof streamDiagramGeneration>[0];
  handlers: Parameters<typeof streamDiagramGeneration>[1];
  finish: () => void;
};

function captureGenerations() {
  const generations: PendingGeneration[] = [];
  streamDiagramGenerationMock.mockImplementation(
    (
      params: PendingGeneration["params"],
      handlers: PendingGeneration["handlers"],
    ) =>
      new Promise<void>((resolve) => {
        generations.push({ params, handlers, finish: resolve });
      }),
  );
  return generations;
}

describe("request_abort generation lifecycle", () => {
  beforeEach(() => {
    streamDiagramGenerationMock.mockReset();
  });

  it("prepares CodeAtlas's request-only policy without starting generation on mount", async () => {
    const generations = captureGenerations();
    const onComplete = vi.fn(async () => undefined);
    const { result } = renderHook(() =>
      useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
    );
    expect(streamDiagramGenerationMock).not.toHaveBeenCalled();

    let pending!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      pending = result.current.runGeneration();
    });
    const [generation] = generations;
    expect(generation?.params).toMatchObject({
      username: "acme",
      repo: "demo",
      cancellationMode: "request_abort",
      signal: expect.any(AbortSignal),
    });

    await act(async () => {
      await generation!.handlers.onMessage({
        status: "complete",
        diagram: "flowchart TD\nA-->B",
      });
      generation!.finish();
      expect(await pending).toMatchObject({ status: "complete" });
    });
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("forwards an explicitly selected request_abort mode through the shared hook", async () => {
    const generations = captureGenerations();
    const { result } = renderHook(() =>
      useDiagramStream({
        username: "acme",
        repo: "demo",
        cancellationMode: "request_abort",
        onComplete: vi.fn(),
      }),
    );
    let pending!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      pending = result.current.runGeneration();
    });
    expect(generations[0]?.params.cancellationMode).toBe("request_abort");
    act(() => result.current.cancelGeneration());
    expect(generations[0]?.params.signal?.aborted).toBe(true);
    await act(async () => {
      generations[0]!.finish();
      expect(await pending).toEqual({ status: "aborted" });
    });
  });

  it("rejects late completion after cancellation and keeps the cancelled outcome", async () => {
    const generations = captureGenerations();
    const onComplete = vi.fn(async () => undefined);
    const { result } = renderHook(() =>
      useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
    );
    let pending!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      pending = result.current.runGeneration();
    });
    const generation = generations[0]!;

    act(() => result.current.cancelGeneration());
    expect(generation.params.signal?.aborted).toBe(true);
    await act(async () => {
      expect(
        await generation.handlers.onMessage({
          status: "complete",
          diagram: "late diagram",
        }),
      ).toBe(false);
      generation.handlers.onActivity?.();
      generation.finish();
      expect(await pending).toEqual({ status: "aborted" });
    });

    expect(result.current.state).toMatchObject({
      status: "error",
      errorCode: "GENERATION_CANCELLED",
    });
    expect(result.current.state.diagram).toBeUndefined();
    expect(result.current.state.lastActivityAt).toBeUndefined();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("keeps a new run active when a cancelled run completes late", async () => {
    const generations = captureGenerations();
    const onComplete = vi.fn(async () => undefined);
    const { result } = renderHook(() =>
      useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
    );
    let first!: ReturnType<typeof result.current.runGeneration>;
    let second!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      first = result.current.runGeneration();
    });
    act(() => {
      result.current.cancelGeneration();
      second = result.current.runGeneration();
    });
    const oldRun = generations[0]!;
    const newRun = generations[1]!;

    expect(oldRun.params.signal?.aborted).toBe(true);
    expect(newRun.params.signal?.aborted).toBe(false);
    await act(async () => {
      await oldRun.handlers.onMessage({
        status: "complete",
        diagram: "old diagram",
      });
      oldRun.finish();
      expect(await first).toEqual({ status: "aborted" });
    });
    expect(result.current.state.status).toBe("started");
    expect(document.documentElement).toHaveAttribute("data-generating");
    expect(onComplete).not.toHaveBeenCalled();

    await act(async () => {
      await newRun.handlers.onMessage({
        status: "complete",
        diagram: "new diagram",
      });
      newRun.finish();
      expect(await second).toMatchObject({ status: "complete" });
    });
    expect(result.current.state.diagram).toBe("new diagram");
    expect(onComplete).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ diagram: "new diagram" }),
    );
    expect(document.documentElement).not.toHaveAttribute("data-generating");
  });

  it("aborts a previous repository on rerender and ignores its results before the next run", async () => {
    const generations = captureGenerations();
    const onComplete = vi.fn(async () => undefined);
    const { result, rerender } = renderHook(
      ({ repo }) =>
        useCodeAtlasGeneration({ username: "acme", repo, onComplete }),
      { initialProps: { repo: "first" } },
    );
    let first!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      first = result.current.runGeneration();
    });
    const oldRun = generations[0]!;

    rerender({ repo: "second" });
    expect(oldRun.params.signal?.aborted).toBe(true);
    await act(async () => {
      expect(
        await oldRun.handlers.onMessage({
          status: "complete",
          diagram: "wrong repository",
        }),
      ).toBe(false);
    });
    expect(onComplete).not.toHaveBeenCalled();
    expect(result.current.state.diagram).toBeUndefined();

    let second!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      second = result.current.runGeneration();
    });
    expect(generations[1]?.params.repo).toBe("second");
    await act(async () => {
      await generations[1]!.handlers.onMessage({
        status: "complete",
        diagram: "second repository",
      });
      generations[1]!.finish();
      await second;
      await oldRun.handlers.onMessage({
        status: "complete",
        diagram: "late first repository",
      });
      oldRun.finish();
      expect(await first).toEqual({ status: "aborted" });
    });
    expect(result.current.state.diagram).toBe("second repository");
    expect(onComplete).toHaveBeenCalledOnce();
  });

  it("aborts on unmount and ignores late completion", async () => {
    const generations = captureGenerations();
    const onComplete = vi.fn();
    const { result, unmount } = renderHook(() =>
      useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
    );
    let pending!: ReturnType<typeof result.current.runGeneration>;
    act(() => {
      pending = result.current.runGeneration();
    });
    unmount();

    const generation = generations[0]!;
    expect(generation.params.signal?.aborted).toBe(true);
    expect(
      await generation.handlers.onMessage({
        status: "complete",
        diagram: "late",
      }),
    ).toBe(false);
    generation.finish();
    expect(await pending).toEqual({ status: "aborted" });
    expect(onComplete).not.toHaveBeenCalled();
  });

  it.each([
    "HTTP 400",
    "HTTP 500",
    "Generation stream ended before completion",
    "connection lost",
  ])(
    "propagates %s instead of reporting a successful or cancelled run",
    async (message) => {
      const failure = new Error(message);
      streamDiagramGenerationMock.mockRejectedValue(failure);
      const onComplete = vi.fn();
      const { result } = renderHook(() =>
        useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
      );

      await act(async () => {
        await expect(result.current.runGeneration()).rejects.toBe(failure);
      });
      expect(result.current.state.status).not.toBe("complete");
      expect(onComplete).not.toHaveBeenCalled();
    },
  );

  it("reports a terminal SSE error as an error outcome", async () => {
    streamDiagramGenerationMock.mockImplementation(
      async (_params, handlers) => {
        await handlers.onMessage({
          status: "error",
          error: "Model generation failed",
          error_code: "STREAM_FAILED",
        });
      },
    );
    const onComplete = vi.fn();
    const { result } = renderHook(() =>
      useCodeAtlasGeneration({ username: "acme", repo: "demo", onComplete }),
    );

    await act(async () => {
      expect(await result.current.runGeneration()).toMatchObject({
        status: "error",
        errorCode: "STREAM_FAILED",
      });
    });
    expect(result.current.state).toMatchObject({
      status: "error",
      error: "Model generation failed",
      errorCode: "STREAM_FAILED",
    });
    expect(onComplete).not.toHaveBeenCalled();
  });
});
