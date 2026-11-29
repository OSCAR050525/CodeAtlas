import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { zodTextFormat } from "openai/helpers/zod";

const { modelFetch } = vi.hoisted(() => ({
  modelFetch: vi.fn<typeof fetch>(),
}));

// Exercise the installed SDK's HTTP serialization, SSE reader and Zod parser.
// Every HTTP request is intercepted here; no provider network calls are made.
vi.mock("~/server/model-fetch", () => ({
  modelFetchOption: () => ({ fetch: modelFetch }),
  relayedModelFetchOption: () => ({ fetch: modelFetch }),
}));

import { diagramGraphSchema } from "~/features/diagram/graph";
import { normalizeGenerationError, UpstreamProviderError } from "./errors";
import { getGenerationProvider, getModel } from "./model-config";
import { estimateGenerationCost } from "./cost-estimate";
import { createFinalGenerationCostSummary } from "./final-cost";
import { createCostSummary } from "./pricing";
import {
  generateStructuredOutput,
  streamCompletion,
  type ReasoningEffort,
} from "./openai";

const graph = {
  groups: [{ id: "core", label: "Core", description: null }],
  nodes: [
    {
      id: "api",
      label: "API",
      type: "file",
      description: "Accepts requests.",
      groupId: "core",
      path: "src/api.ts",
      shape: "box",
    },
    {
      id: "store",
      label: "Store",
      type: "file",
      description: "Stores results.",
      groupId: "core",
      path: "src/store.ts",
      shape: "database",
    },
  ],
  edges: [
    {
      from: "api",
      to: "store",
      label: "writes",
      description: null,
      style: "solid",
      evidencePath: "src/api.ts",
    },
  ],
};

const usage = {
  input_tokens: 100,
  input_tokens_details: { cached_tokens: 40 },
  output_tokens: 50,
  output_tokens_details: { reasoning_tokens: 20 },
  total_tokens: 150,
};

function responseBody(text = JSON.stringify(graph)) {
  return {
    id: "resp_mock",
    object: "response",
    status: "completed",
    model: "deepseek-flash",
    output: [
      {
        id: "msg_mock",
        type: "message",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", text, annotations: [] }],
      },
    ],
    usage,
  };
}

function sse(events: Array<{ type: string; [key: string]: unknown }>) {
  return new Response(
    events
      .map(
        (event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`,
      )
      .join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}

function completedStream(responseUsage: unknown = usage) {
  return sse([
    {
      type: "response.created",
      response: {
        id: "resp_mock",
        usage: { input_tokens: 999, output_tokens: 999 },
      },
    },
    { type: "response.output_text.delta", delta: "Repository " },
    { type: "response.output_text.delta", delta: "overview." },
    {
      type: "response.completed",
      response: { id: "resp_mock", status: "completed", usage: responseUsage },
    },
  ]);
}

async function consume(stream: AsyncGenerator<string, void, void>) {
  const parts: string[] = [];
  for await (const part of stream) parts.push(part);
  return parts.join("");
}

async function sentRequest(index = 0) {
  const [input, init] = modelFetch.mock.calls[index]!;
  const request = new Request(input, init);
  return {
    request,
    body: (await request.json()) as Record<string, unknown>,
  };
}

const params = {
  provider: "deepseek" as const,
  model: "deepseek-flash",
  systemPrompt: "Explain the repository using source evidence.",
  userPrompt: "src/api.ts\nsrc/store.ts",
};

beforeEach(() => {
  modelFetch.mockReset();
  vi.stubEnv("DEEPSEEK_API_KEY", "fake-deepseek-server-key");
  vi.stubEnv("OPENAI_API_KEY", "fake-openai-server-key");
  vi.stubEnv("OPENAI_BASE_URL", "https://api.openai.com/v1");
  vi.stubEnv("OPENAI_ORG_ID", "fake-openai-organization");
  vi.stubEnv("OPENAI_PROJECT_ID", "fake-openai-project");
});

afterEach(() => vi.unstubAllEnvs());

describe("DeepSeek credentials and HTTP boundary", () => {
  it.each(["deepseek-flash", "deepseek-v4-pro"])(
    "uses the dedicated server key and official model %s",
    async (model) => {
      modelFetch.mockResolvedValueOnce(completedStream());
      const result = await streamCompletion({
        ...params,
        model,
        apiKey: "fake-visitor-openai-key",
        textVerbosity: "low",
        reasoningEffort: "low",
        clientRequestId: "mock-session:explanation",
      });
      expect(await consume(result.stream)).toBe("Repository overview.");
      const { request, body } = await sentRequest();
      expect(request.url).toBe("https://api.deepseek.com/responses");
      expect(request.method).toBe("POST");
      expect(request.headers.get("authorization")).toBe(
        "Bearer fake-deepseek-server-key",
      );
      expect(request.headers.has("openai-organization")).toBe(false);
      expect(request.headers.has("openai-project")).toBe(false);
      expect(request.headers.has("x-client-request-id")).toBe(false);
      expect(body).toEqual({
        model,
        stream: true,
        input: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: params.userPrompt },
        ],
        reasoning: { effort: "low" },
      });
      expect(modelFetch).toHaveBeenCalledOnce();
    },
  );

  it("does not fall back to a supplied OpenAI key when DeepSeek's key is missing", async () => {
    vi.stubEnv("DEEPSEEK_API_KEY", " ");
    await expect(
      streamCompletion({ ...params, apiKey: "fake-visitor-openai-key" }),
    ).rejects.toThrow("Missing DeepSeek API key. Set DEEPSEEK_API_KEY.");
    expect(modelFetch).not.toHaveBeenCalled();
  });

  it("routes an existing OpenAI credential to the OpenAI endpoint", async () => {
    vi.stubEnv("AI_PROVIDER", "deepseek");
    vi.stubEnv("OPENAI_MODEL", "gpt-6-luna");
    const apiKey = "fake-visitor-openai-key";
    const provider = getGenerationProvider({ apiKey });
    modelFetch.mockResolvedValueOnce(completedStream());
    const result = await streamCompletion({
      ...params,
      provider,
      model: getModel(provider),
      apiKey,
    });
    await consume(result.stream);
    const { request, body } = await sentRequest();
    expect(provider).toBe("openai");
    expect(request.url).toBe("https://api.openai.com/v1/responses");
    expect(request.headers.get("authorization")).toBe(`Bearer ${apiKey}`);
    expect(body.model).toBe("gpt-6-luna");
  });

  it("rejects unsupported model IDs before either SDK request path sends HTTP", async () => {
    const invalid = { ...params, model: "deepseek-v4-flash" };
    await expect(streamCompletion(invalid)).rejects.toThrow(
      "Invalid DeepSeek model",
    );
    await expect(
      generateStructuredOutput({
        ...invalid,
        schema: diagramGraphSchema,
        schemaName: "diagram_graph",
      }),
    ).rejects.toThrow("Invalid DeepSeek model");
    expect(modelFetch).not.toHaveBeenCalled();
  });
});

describe("DeepSeek reasoning and structured output", () => {
  it.each([
    ["none", "none"],
    ["minimal", "low"],
    ["low", "low"],
    ["medium", "high"],
    ["high", "high"],
    ["xhigh", "high"],
    ["max", "max"],
  ] as const)("maps streaming effort %s to %s", async (input, expected) => {
    modelFetch.mockResolvedValueOnce(completedStream());
    const result = await streamCompletion({
      ...params,
      reasoningEffort: input,
    });
    await consume(result.stream);
    expect((await sentRequest()).body.reasoning).toEqual({ effort: expected });
  });

  it("serializes the complete Graph schema and parses it with the installed SDK", async () => {
    modelFetch.mockResolvedValueOnce(Response.json(responseBody()));
    const result = await generateStructuredOutput({
      ...params,
      reasoningEffort: "medium",
      textVerbosity: "low",
      schema: diagramGraphSchema,
      schemaName: "diagram_graph",
    });
    expect(result.output).toEqual(diagramGraphSchema.parse(graph));
    expect(result.usage).toEqual({
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      cachedInputTokens: 40,
      reasoningTokens: 20,
    });
    const { request, body } = await sentRequest();
    expect(request.url).toBe("https://api.deepseek.com/responses");
    expect(body.reasoning).toEqual({ effort: "high" });
    expect(body.text).toEqual({
      format: JSON.parse(
        JSON.stringify(zodTextFormat(diagramGraphSchema, "diagram_graph")),
      ),
    });
    // This proves SDK serialization, not live DeepSeek strict-schema support.
    expect(body.text).toMatchObject({
      format: {
        type: "json_schema",
        name: "diagram_graph",
        strict: true,
        schema: {
          additionalProperties: false,
          required: ["groups", "nodes", "edges"],
          properties: { nodes: { maxItems: 34 }, edges: { maxItems: 48 } },
        },
      },
    });
    for (const field of [
      "service_tier",
      "previous_response_id",
      "store",
      "temperature",
      "top_p",
    ]) {
      expect(body).not.toHaveProperty(field);
    }
  });

  it("retains local Zod constraints when the provider returns invalid Graph JSON", async () => {
    modelFetch.mockResolvedValueOnce(
      Response.json(
        responseBody(
          JSON.stringify({
            ...graph,
            nodes: [{ ...graph.nodes[0], id: "INVALID-ID" }],
          }),
        ),
      ),
    );
    await expect(
      generateStructuredOutput({
        ...params,
        schema: diagramGraphSchema,
        schemaName: "diagram_graph",
      }),
    ).rejects.toBeInstanceOf(UpstreamProviderError);
  });

  it("serializes the same schema for streaming structured output", async () => {
    modelFetch.mockResolvedValueOnce(completedStream());
    const result = await streamCompletion({
      ...params,
      reasoningEffort: "medium",
      outputSchema: diagramGraphSchema,
    });
    await consume(result.stream);
    expect((await sentRequest()).body).toMatchObject({
      reasoning: { effort: "high" },
      text: {
        format: JSON.parse(
          JSON.stringify(
            zodTextFormat(diagramGraphSchema, "repository_architecture"),
          ),
        ),
      },
    });
  });

  it.each([
    {
      status: "failed",
      error: { message: "Mock structured response failed." },
      incomplete_details: null,
      expected: "Mock structured response failed.",
    },
    {
      status: "incomplete",
      error: null,
      incomplete_details: { reason: "max_output_tokens" },
      expected: "DeepSeek response incomplete: max_output_tokens.",
    },
  ])(
    "preserves a $status structured response's failure reason",
    async (failure) => {
      modelFetch.mockResolvedValueOnce(
        Response.json({
          ...responseBody(),
          status: failure.status,
          error: failure.error,
          incomplete_details: failure.incomplete_details,
        }),
      );
      await expect(
        generateStructuredOutput({
          ...params,
          schema: diagramGraphSchema,
          schemaName: "diagram_graph",
        }),
      ).rejects.toThrow(failure.expected);
    },
  );
});

describe("DeepSeek terminal streaming events and missing usage", () => {
  it("uses completed-event usage rather than an earlier event's usage", async () => {
    modelFetch.mockResolvedValueOnce(completedStream());
    const result = await streamCompletion(params);
    expect(await consume(result.stream)).toBe("Repository overview.");
    await expect(result.usagePromise).resolves.toEqual({
      inputTokens: 100,
      outputTokens: 50,
      totalTokens: 150,
      cachedInputTokens: 40,
      reasoningTokens: 20,
    });
  });

  it.each([null, {}, { input_tokens: 10 }])(
    "returns missing usage without issuing a retrieve request: %j",
    async (responseUsage) => {
      modelFetch.mockResolvedValueOnce(completedStream(responseUsage));
      const result = await streamCompletion(params);
      expect(await consume(result.stream)).toBe("Repository overview.");
      await expect(result.usagePromise).resolves.toBeNull();
      expect(modelFetch).toHaveBeenCalledOnce();
    },
  );

  it("keeps missing non-streaming usage null", async () => {
    modelFetch.mockResolvedValueOnce(
      Response.json({ ...responseBody(), usage: null }),
    );
    const result = await generateStructuredOutput({
      ...params,
      schema: diagramGraphSchema,
      schemaName: "diagram_graph",
    });
    expect(result.usage).toBeNull();
    expect(modelFetch).toHaveBeenCalledOnce();
  });

  it.each([
    {
      type: "response.failed",
      response: { error: { message: "Mock provider failed." } },
      expected: "Mock provider failed.",
    },
    {
      type: "response.incomplete",
      response: { incomplete_details: { reason: "max_output_tokens" } },
      expected: "DeepSeek response incomplete: max_output_tokens.",
    },
  ])(
    "rejects $type after partial output and preserves the reason",
    async (event) => {
      modelFetch.mockResolvedValueOnce(
        sse([
          { type: "response.output_text.delta", delta: "partial" },
          { type: event.type, response: event.response },
        ]),
      );
      const result = await streamCompletion(params);
      await expect(consume(result.stream)).rejects.toThrow(event.expected);
      await expect(result.usagePromise).resolves.toBeNull();
    },
  );

  it("rejects an early stream end instead of treating partial text as success", async () => {
    modelFetch.mockResolvedValueOnce(
      sse([{ type: "response.output_text.delta", delta: "partial" }]),
    );
    const result = await streamCompletion(params);
    await expect(consume(result.stream)).rejects.toThrow(
      "before response.completed",
    );
    await expect(result.usagePromise).resolves.toBeNull();
  });
});

describe("DeepSeek aborts and HTTP errors", () => {
  for (const structured of [false, true]) {
    const label = structured ? "structured" : "streaming";
    const invoke = (signal?: AbortSignal) =>
      structured
        ? generateStructuredOutput({
            ...params,
            signal,
            schema: diagramGraphSchema,
            schemaName: "diagram_graph",
          })
        : streamCompletion({ ...params, signal });

    it(`forwards aborts to the ${label} HTTP request`, async () => {
      let observedSignal: AbortSignal | undefined;
      modelFetch.mockImplementation((input, init) => {
        observedSignal = new Request(input, init).signal;
        return new Promise<Response>((_resolve, reject) => {
          observedSignal!.addEventListener(
            "abort",
            () => reject(observedSignal!.reason),
            { once: true },
          );
        });
      });
      const controller = new AbortController();
      const rejection = expect(
        invoke(controller.signal),
      ).rejects.toBeInstanceOf(UpstreamProviderError);
      await vi.waitFor(() => expect(modelFetch).toHaveBeenCalledOnce());
      controller.abort(new DOMException("Mock cancellation.", "AbortError"));
      await rejection;
      expect(observedSignal?.aborted).toBe(true);
      expect(modelFetch).toHaveBeenCalledOnce();
    });

    it.each([400, 401, 402, 429, 500, 503])(
      `preserves HTTP %i as the ${label} upstream error cause without retries`,
      async (status) => {
        modelFetch.mockResolvedValueOnce(
          Response.json(
            {
              error: {
                message: "Mock provider error.",
                type: "mock_error",
                code: "mock_code",
              },
            },
            { status },
          ),
        );
        const error = await invoke().catch((error: unknown) => error);
        expect(error).toBeInstanceOf(UpstreamProviderError);
        expect((error as Error).cause).toMatchObject({ status });
        const normalized = normalizeGenerationError({
          provider: "deepseek",
          message: (error as Error).message,
          error,
        });
        expect(normalized.errorCode).toBe("STREAM_FAILED");
        expect(normalized.message).not.toContain("Mock provider error");
        expect(modelFetch).toHaveBeenCalledOnce();
      },
    );
  }
});

describe("DeepSeek generation cost accounting", () => {
  const estimateParams = {
    provider: "deepseek" as const,
    model: "deepseek-flash",
    fileTree: "src/api.ts\nsrc/store.ts",
    readme: "# Demo",
    username: "acme",
    repo: "demo",
  };

  it("keeps complete measured stages conservatively priced after final aggregation", async () => {
    const estimate = await estimateGenerationCost(estimateParams);
    const stage = createCostSummary({
      kind: "actual",
      model: params.model,
      approximate: false,
      usage: { inputTokens: 100, outputTokens: 50, totalTokens: 150 },
    });
    const final = createFinalGenerationCostSummary({
      model: params.model,
      estimate,
      actualUsages: [stage.usage],
      hasCompleteMeasuredUsage: true,
      graphAttemptCount: 1,
      stageUsages: [
        {
          stage: "explanation",
          model: params.model,
          costSummary: stage,
          createdAt: "2026-11-21T00:00:00Z",
        },
      ],
    });
    expect(final.amountUsd).toBe(stage.amountUsd);
    expect(final.usage.totalTokens).toBe(150);
    expect(final.approximate).toBe(true);
    expect(final.display).toContain("conservative estimate");
    expect(final.note).toContain("not an exact bill");
    expect(modelFetch).not.toHaveBeenCalled();
  });

  it("falls back to a nonzero labeled estimate when completed usage is absent", async () => {
    modelFetch.mockResolvedValueOnce(completedStream(null));
    const streamed = await streamCompletion(params);
    await consume(streamed.stream);
    const measured = await streamed.usagePromise;
    expect(measured).toBeNull();
    const estimate = await estimateGenerationCost(estimateParams);
    const final = createFinalGenerationCostSummary({
      model: params.model,
      estimate,
      actualUsages: [],
      hasCompleteMeasuredUsage: false,
      graphAttemptCount: 1,
    });
    expect(final.kind).toBe("estimate");
    expect(final.approximate).toBe(true);
    expect(final.usage.totalTokens).toBeGreaterThan(0);
    expect(final.note).toContain("Provider usage was unavailable");
    expect(final.note).toContain("Conservative estimate");
    expect(final.display).toContain("conservative estimate");
    expect(modelFetch).toHaveBeenCalledOnce();
  });
});

describe("original provider HTTP regression", () => {
  it.each([
    [
      "openai",
      "gpt-6-luna",
      "https://api.openai.com/v1/responses",
      "OPENAI_API_KEY",
    ],
    [
      "openrouter",
      "openai/gpt-5.6-terra",
      "https://openrouter.ai/api/v1/responses",
      "OPENROUTER_API_KEY",
    ],
    [
      "meta",
      "muse-ember-1.0",
      "https://api.meta.ai/v1/responses",
      "META_API_KEY",
    ],
  ] as const)(
    "keeps %s's endpoint, key and reasoning unchanged",
    async (provider, model, url, keyEnv) => {
      vi.stubEnv(keyEnv, "fake-original-provider-key");
      modelFetch.mockResolvedValueOnce(completedStream());
      const result = await streamCompletion({
        ...params,
        provider,
        model,
        reasoningEffort: "medium" as ReasoningEffort,
      });
      await consume(result.stream);
      const { request, body } = await sentRequest();
      expect(request.url).toBe(url);
      expect(request.headers.get("authorization")).toBe(
        "Bearer fake-original-provider-key",
      );
      expect(body.reasoning).toEqual({ effort: "medium" });
    },
  );

  it.each([
    ["openai", "gpt-6-luna"],
    ["openrouter", "openai/gpt-5.6-terra"],
    ["meta", "muse-ember-1.0"],
  ] as const)(
    "preserves the usage retrieval fallback for %s",
    async (provider, model) => {
      vi.stubEnv("OPENROUTER_API_KEY", "fake-router-key");
      vi.stubEnv("META_API_KEY", "fake-meta-key");
      modelFetch.mockResolvedValueOnce(completedStream(null));
      modelFetch.mockResolvedValueOnce(Response.json(responseBody()));
      const result = await streamCompletion({ ...params, provider, model });
      await consume(result.stream);
      await expect(result.usagePromise).resolves.toMatchObject({
        totalTokens: 150,
      });
      expect(modelFetch).toHaveBeenCalledTimes(2);
      const [input, init] = modelFetch.mock.calls[1]!;
      const retrieval = new Request(input, init);
      expect(retrieval.method).toBe("GET");
      expect(retrieval.url).toContain("/responses/resp_mock");
    },
  );
});
