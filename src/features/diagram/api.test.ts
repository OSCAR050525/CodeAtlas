import { afterEach, describe, expect, it, vi } from "vitest";

import { resetLegacyCredentialMigrationForTests } from "~/features/credentials/api";
import {
  DiagramStreamHttpError,
  getDiagramState,
  streamDiagramGeneration,
} from "~/features/diagram/api";

function streamResponse(chunks: Uint8Array[], status = 200) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
    {
      status,
      headers: { "Content-Type": "text/event-stream" },
    },
  );
}

afterEach(() => {
  resetLegacyCredentialMigrationForTests();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("getDiagramState", () => {
  it("reads diagram state through the bounded same-origin API", async () => {
    const state = {
      diagram: "flowchart TD\nA-->B",
      explanation: "Example",
      graph: null,
      latestSessionAudit: null,
      lastSuccessfulAt: "2026-07-13T12:00:00.000Z",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json(state, { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(getDiagramState("openai", "openai-node")).resolves.toEqual(
      state,
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/diagram-state", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      body: JSON.stringify({
        username: "openai",
        repo: "openai-node",
      }),
    });
  });

  it("waits for legacy credential migration before reading diagram state", async () => {
    window.localStorage.setItem("github_pat", "legacy-github");
    let acceptMigration!: (response: Response) => void;
    const state = {
      diagram: "flowchart TD\nA-->B",
      explanation: "Private example",
      graph: null,
      latestSessionAudit: null,
      lastSuccessfulAt: "2026-07-13T12:00:00.000Z",
    };
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (input === "/api/credentials") {
        return new Promise<Response>((resolve) => {
          acceptMigration = resolve;
        });
      }
      return Promise.resolve(Response.json(state));
    });
    vi.stubGlobal("fetch", fetchMock);

    const stateRequest = getDiagramState("private-owner", "private-repo");

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/credentials");

    acceptMigration(configuredCredentialResponse());
    await expect(stateRequest).resolves.toEqual(state);
    expect(fetchMock.mock.calls.map(([input]) => input)).toEqual([
      "/api/credentials",
      "/api/diagram-state",
    ]);
  });
});

describe("streamDiagramGeneration", () => {
  it("reports keep-alive activity before any model text arrives", async () => {
    let controller!: ReadableStreamDefaultController<Uint8Array>;
    const stream = new ReadableStream<Uint8Array>({
      start(value) {
        controller = value;
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(stream)));
    const onActivity = vi.fn();
    const onMessage = vi.fn();
    const generation = streamDiagramGeneration(
      { username: "acme", repo: "demo" },
      { onActivity, onMessage },
    );
    controller.enqueue(new TextEncoder().encode(": keep-alive\n\n"));
    await vi.waitFor(() => expect(onActivity).toHaveBeenCalledOnce());
    expect(onMessage).not.toHaveBeenCalled();
    controller.enqueue(
      new TextEncoder().encode('data: {"status":"complete"}\n\n'),
    );
    controller.close();
    await generation;
    expect(onMessage).toHaveBeenCalledWith(
      expect.objectContaining({ status: "complete" }),
    );
  });
  it("waits for legacy credential migration before starting the stream", async () => {
    window.localStorage.setItem("openai_api_key", "legacy-openai");
    let acceptMigration!: (response: Response) => void;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (input === "/api/credentials") {
        return new Promise<Response>((resolve) => {
          acceptMigration = resolve;
        });
      }
      return Promise.resolve(
        streamResponse([
          new TextEncoder().encode('data: {"status":"complete"}\n\n'),
        ]),
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const generation = streamDiagramGeneration(
      { username: "private-owner", repo: "private-repo" },
      { onMessage: vi.fn() },
    );

    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    expect(fetchMock.mock.calls[0]?.[0]).toBe("/api/credentials");

    acceptMigration(configuredCredentialResponse());
    await expect(generation).resolves.toBeUndefined();
    expect(fetchMock.mock.calls.map(([input]) => input)).toEqual([
      "/api/credentials",
      "/api/generate/stream",
    ]);
  });

  it("preserves multibyte SSE data split across network chunks", async () => {
    const encoded = new TextEncoder().encode(
      'data: {"status":"complete","explanation":"diagram ✅"}\n\n',
    );
    const splitAt = encoded.indexOf(0xe2) + 1;
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse([encoded.slice(0, splitAt), encoded.slice(splitAt)]),
      );
    vi.stubGlobal("fetch", fetchMock);
    const messages: unknown[] = [];
    const abortController = new AbortController();

    await streamDiagramGeneration(
      {
        username: "openai",
        repo: "openai-node",
        signal: abortController.signal,
      },
      {
        onMessage(message) {
          messages.push(message);
        },
      },
    );

    expect(messages).toEqual([
      expect.objectContaining({
        status: "complete",
        explanation: "diagram ✅",
      }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/generate/stream",
      expect.objectContaining({ signal: abortController.signal }),
    );
    const streamBody = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body),
    ) as Record<string, unknown>;
    expect(streamBody).not.toHaveProperty("api_key");
    expect(streamBody).not.toHaveProperty("github_pat");
    expect(streamBody.session_id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(streamBody.cancel_token).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
  });

  it("sends a credential-free keepalive cancellation when the caller aborts", async () => {
    const abortController = new AbortController();
    const fetchMock = vi.fn(
      (url: string, init?: RequestInit): Promise<Response> => {
        if (url === "/api/generate/cancel") {
          return Promise.resolve(new Response(null, { status: 204 }));
        }

        return new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        });
      },
    );
    vi.stubGlobal("fetch", fetchMock);

    const generation = streamDiagramGeneration(
      {
        username: "openai",
        repo: "openai-node",
        signal: abortController.signal,
      },
      { onMessage: vi.fn() },
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    abortController.abort();
    await expect(generation).rejects.toThrow("Aborted");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    const streamBody = JSON.parse(
      String(fetchMock.mock.calls[0]?.[1]?.body),
    ) as { cancel_token: string; session_id: string };
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/generate/cancel");
    expect(fetchMock.mock.calls[1]?.[1]).toEqual(
      expect.objectContaining({
        method: "POST",
        keepalive: true,
        credentials: "omit",
        body: JSON.stringify({
          session_id: streamBody.session_id,
          cancel_token: streamBody.cancel_token,
        }),
      }),
    );
  });

  it("does not send cancellation when a terminal event closes the reader", async () => {
    const readerCancelled = vi.fn();
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('data: {"status":"complete"}\n\n'),
          );
        },
        cancel: readerCancelled,
      }),
      { status: 200 },
    );
    const fetchMock = vi.fn().mockResolvedValue(response);
    vi.stubGlobal("fetch", fetchMock);

    await streamDiagramGeneration(
      { username: "openai", repo: "openai-node" },
      { onMessage: () => false },
    );

    expect(readerCancelled).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("sends cancellation when a handler stops a non-terminal stream", async () => {
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('data: {"status":"started"}\n\n'),
          );
        },
      }),
      { status: 200 },
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await streamDiagramGeneration(
      { username: "openai", repo: "openai-node" },
      { onMessage: () => false },
    );

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/generate/cancel");
  });

  it("rejects a stream that closes without a terminal event", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        streamResponse([
          new TextEncoder().encode('data: {"status":"started"}\n\n'),
        ]),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      streamDiagramGeneration(
        { username: "openai", repo: "openai-node" },
        { onMessage: vi.fn() },
      ),
    ).rejects.toThrow("Generation stream ended before completion");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/generate/cancel");
  });

  it("sends cancellation when the response stream fails during a read", async () => {
    const response = new Response(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(
            new TextEncoder().encode('data: {"status":"started"}\n\n'),
          );
          controller.error(new Error("connection lost"));
        },
      }),
      { status: 200 },
    );
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(response)
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      streamDiagramGeneration(
        { username: "openai", repo: "openai-node" },
        { onMessage: vi.fn() },
      ),
    ).rejects.toThrow("connection lost");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toBe("/api/generate/cancel");
  });

  it("normalizes a Vercel WAF rate-limit response", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("rate limited", { status: 429 })),
    );

    await expect(
      streamDiagramGeneration(
        { username: "openai", repo: "openai-node" },
        { onMessage: vi.fn() },
      ),
    ).rejects.toThrow("Too many generation requests");
  });

  it("surfaces the server's own rate-limit explanation with status and code", async () => {
    const serverMessage =
      "Too many free generations from this network. Please try again in about 12 minutes or use your own API key.";
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json(
            { ok: false, error: serverMessage, error_code: "RATE_LIMITED" },
            { status: 429 },
          ),
        ),
    );

    const failure = streamDiagramGeneration(
      { username: "openai", repo: "openai-node" },
      { onMessage: vi.fn() },
    );

    await expect(failure).rejects.toBeInstanceOf(DiagramStreamHttpError);
    await expect(failure).rejects.toMatchObject({
      message: serverMessage,
      status: 429,
      errorCode: "RATE_LIMITED",
    });
  });

  it("surfaces non-429 pre-stream rejections verbatim", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json(
          {
            ok: false,
            error: "Generation session already exists. Please retry.",
            error_code: "SESSION_CONFLICT",
          },
          { status: 409 },
        ),
      ),
    );

    await expect(
      streamDiagramGeneration(
        { username: "openai", repo: "openai-node" },
        { onMessage: vi.fn() },
      ),
    ).rejects.toMatchObject({
      message: "Generation session already exists. Please retry.",
      status: 409,
      errorCode: "SESSION_CONFLICT",
    });
  });

  it("falls back to a generic message for unparseable pre-stream failures", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response("<html>outage</html>", { status: 503 }),
        ),
    );

    await expect(
      streamDiagramGeneration(
        { username: "openai", repo: "openai-node" },
        { onMessage: vi.fn() },
      ),
    ).rejects.toMatchObject({
      message: "Failed to start streaming",
      status: 503,
    });
  });
});

describe("streamDiagramGeneration with request_abort cancellation", () => {
  const repository = {
    username: "acme",
    repo: "demo",
    cancellationMode: "request_abort",
  } as const;

  it("omits cancellation credentials without generating UUIDs and preserves the signal", async () => {
    const randomUUID = vi.spyOn(globalThis.crypto, "randomUUID");
    const abortController = new AbortController();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse([
          new TextEncoder().encode('data: {"status":"complete"}\n\n'),
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onMessage = vi.fn(() => false);

    await streamDiagramGeneration(
      { ...repository, signal: abortController.signal },
      { onMessage },
    );

    expect(randomUUID).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledExactlyOnceWith(
      "/api/generate/stream",
      expect.objectContaining({
        credentials: "same-origin",
        signal: abortController.signal,
        body: JSON.stringify({ username: "acme", repo: "demo" }),
      }),
    );
    expect(abortController.signal.aborted).toBe(false);
    expect(onMessage).toHaveBeenCalledWith({ status: "complete" });
  });

  it("aborts the fetch without sending a separate cancellation request", async () => {
    const abortController = new AbortController();
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            "abort",
            () => reject(new DOMException("Aborted", "AbortError")),
            { once: true },
          );
        }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onMessage = vi.fn();
    const generation = streamDiagramGeneration(
      { ...repository, signal: abortController.signal },
      { onMessage },
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledOnce());

    abortController.abort();

    await expect(generation).rejects.toMatchObject({ name: "AbortError" });
    expect(abortController.signal.aborted).toBe(true);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBe(abortController.signal);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onMessage).not.toHaveBeenCalled();
  });

  it("propagates an abort while the SSE response is being read", async () => {
    const abortController = new AbortController();
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
      Promise.resolve(
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              init?.signal?.addEventListener(
                "abort",
                () =>
                  controller.error(new DOMException("Aborted", "AbortError")),
                { once: true },
              );
              controller.enqueue(
                new TextEncoder().encode('data: {"status":"started"}\n\n'),
              );
            },
          }),
        ),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onMessage = vi.fn();
    const generation = streamDiagramGeneration(
      { ...repository, signal: abortController.signal },
      { onMessage },
    );
    await vi.waitFor(() =>
      expect(onMessage).toHaveBeenCalledWith({ status: "started" }),
    );

    abortController.abort();

    await expect(generation).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onMessage).toHaveBeenCalledOnce();
  });

  it("cancels the reader when a handler stops early without notifying /cancel", async () => {
    const readerCancelled = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(
              new TextEncoder().encode('data: {"status":"started"}\n\n'),
            );
          },
          cancel: readerCancelled,
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await streamDiagramGeneration(repository, { onMessage: () => false });

    expect(readerCancelled).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it.each([400, 500])("preserves HTTP %i failures", async (status) => {
    const fetchMock = vi.fn().mockResolvedValue(
      Response.json(
        {
          error: `Generation rejected (${status})`,
          error_code: "STREAM_FAILED",
        },
        { status },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const onMessage = vi.fn();

    await expect(
      streamDiagramGeneration(repository, { onMessage }),
    ).rejects.toMatchObject({
      name: "DiagramStreamHttpError",
      message: `Generation rejected (${status})`,
      status,
      errorCode: "STREAM_FAILED",
    });
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(onMessage).not.toHaveBeenCalled();
  });

  it("forwards a terminal SSE error without sending /cancel", async () => {
    const error = {
      status: "error",
      error: "Graph validation failed",
      error_code: "GRAPH_INVALID",
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse([
          new TextEncoder().encode(`data: ${JSON.stringify(error)}\n\n`),
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);
    const onMessage = vi.fn(() => false);

    await streamDiagramGeneration(repository, { onMessage });

    expect(onMessage).toHaveBeenCalledExactlyOnceWith(error);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("rejects a premature SSE EOF without sending /cancel", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        streamResponse([
          new TextEncoder().encode('data: {"status":"started"}\n\n'),
        ]),
      );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      streamDiagramGeneration(repository, { onMessage: vi.fn() }),
    ).rejects.toThrow("Generation stream ended before completion");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("preserves response read errors without sending /cancel", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.error(new Error("connection lost"));
          },
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      streamDiagramGeneration(repository, { onMessage: vi.fn() }),
    ).rejects.toThrow("connection lost");
    expect(fetchMock).toHaveBeenCalledOnce();
  });
});

function configuredCredentialResponse(): Response {
  return Response.json({
    ok: true,
    credentials: {
      openaiApiKeyConfigured: true,
      githubPatConfigured: true,
    },
  });
}
