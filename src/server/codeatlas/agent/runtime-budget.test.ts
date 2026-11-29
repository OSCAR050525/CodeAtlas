import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentEvent,
  AgentRequest,
  CodeEvidence,
} from "~/features/codeatlas/agent";
import type * as ModelConfig from "~/server/generate/model-config";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("~/server/generate/openai", () => ({
  createAgentClient: () => ({ responses: { create } }),
}));
vi.mock("~/server/generate/model-config", async (importOriginal) => ({
  ...(await importOriginal<typeof ModelConfig>()),
  getProvider: () => "deepseek",
  getModel: () => "deepseek-flash",
}));

interface InputItem {
  type?: string;
  call_id?: string;
  output?: string;
}
interface ModelBody {
  instructions: string;
  tool_choice: string;
  input: InputItem[];
}
interface ToolResult {
  evidence?: CodeEvidence;
  error?: { code: string };
}
const request: AgentRequest = {
  mode: "demo",
  repository: { username: "workspace", repo: "atlas-commerce" },
  graph: null,
  selected_id: "submit_order",
  conversation_id: null,
  question: "Explain the available source and state any evidence gaps.",
};
const readArgs = {
  path: "src/lib/submit-order.ts",
  start_line: 1,
  end_line: 8,
};
const call = (id: string, name = "get_graph_overview", args: unknown = {}) => ({
  type: "function_call",
  id: `fc-${id}`,
  call_id: id,
  name,
  arguments: JSON.stringify(args),
  status: "completed",
});
const message = (text: string) => ({
  type: "message",
  id: "answer",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text, annotations: [] }],
});
function response(output: unknown[]) {
  return (async function* () {
    yield {
      type: "response.completed",
      response: {
        status: "completed",
        output,
        usage: {
          input_tokens: 100,
          input_tokens_details: { cached_tokens: 20 },
          output_tokens: 30,
          total_tokens: 130,
        },
      },
    };
  })();
}
const outputs = (body: ModelBody) =>
  body.input
    .filter((item) => item.type === "function_call_output")
    .map((item) => ({
      call_id: item.call_id,
      result: JSON.parse(item.output!) as ToolResult,
    }));
function assertPaired(body: ModelBody, ids: string[]) {
  const calls = body.input.filter((item) => item.type === "function_call");
  expect(calls.map((item) => item.call_id)).toEqual(ids);
  expect(outputs(body).map((item) => item.call_id)).toEqual(ids);
  for (const id of ids) {
    const callIndex = body.input.findIndex(
      (item) => item.type === "function_call" && item.call_id === id,
    );
    const outputIndex = body.input.findIndex(
      (item) => item.type === "function_call_output" && item.call_id === id,
    );
    expect(outputIndex).toBeGreaterThan(callIndex);
  }
}

beforeEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
  create.mockReset();
  delete (globalThis as typeof globalThis & { __codeatlasAgent?: unknown })
    .__codeatlasAgent;
  // All repository access uses local Demo fixtures. Any network attempt fails.
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Unexpected network request");
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe("Agent budget finalization", () => {
  it("answers after eight executions with retained source, citations, usage and follow-up context", async () => {
    const events: AgentEvent[] = [];
    let evidence: CodeEvidence;
    create
      .mockResolvedValueOnce(
        response([
          ...Array.from({ length: 7 }, (_, i) => call(`overview-${i}`)),
          call("source", "read_file", readArgs),
        ]),
      )
      .mockImplementationOnce(async (body: ModelBody) => {
        expect(body.tool_choice).toBe("none");
        expect(body.instructions).toContain("Retrieval is now closed");
        assertPaired(body, [
          ...Array.from({ length: 7 }, (_, i) => `overview-${i}`),
          "source",
        ]);
        evidence = outputs(body).at(-1)!.result.evidence!;
        expect(evidence.snippet).toContain("submitOrder");
        return response([
          message(
            `Demo source supports this limited answer [E:${evidence.id}].`,
          ),
        ]);
      })
      .mockImplementationOnce(async (body: ModelBody) => {
        expect(outputs(body).at(-1)!.result.evidence).toEqual(evidence);
        expect(outputs(body)).toHaveLength(8);
        return response([message(`Same Demo evidence [E:${evidence.id}].`)]);
      });
    const { runAgent } = await import("./runtime");
    const signal = AbortSignal.timeout(3000);
    await runAgent(request, (event) => events.push(event), signal);
    expect(
      events.filter((event) => event.type === "tool_started"),
    ).toHaveLength(8);
    expect(
      events.filter((event) => event.type === "tool_completed"),
    ).toHaveLength(8);
    expect(events.find((event) => event.type === "completed")).toMatchObject({
      evidence: [expect.objectContaining({ filePath: readArgs.path })],
      usage_complete: true,
      cost: { usage: { inputTokens: 200, outputTokens: 60 } },
    });
    expect(create.mock.calls[1]![1]).toEqual({ signal });
    const started = events.find((event) => event.type === "started");
    if (started?.type !== "started") throw Error("Missing conversation");
    const followUp: AgentEvent[] = [];
    await runAgent(
      {
        ...request,
        question: "Summarize that evidence.",
        conversation_id: started.conversation_id,
      },
      (event) => followUp.push(event),
      signal,
    );
    expect(followUp.find((event) => event.type === "completed")).toMatchObject({
      evidence: [expect.objectContaining({ filePath: readArgs.path })],
      answer: expect.not.stringContaining("[unverified citation]"),
    });
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("pairs excess batch calls with explicit denials without executing or counting them as tools", async () => {
    const { AgentTools } = await import("./tools");
    const execute = vi.spyOn(AgentTools.prototype, "execute");
    const ids = Array.from({ length: 10 }, (_, i) => `batch-${i}`);
    create
      .mockResolvedValueOnce(response(ids.map((id) => call(id))))
      .mockImplementationOnce(async (body: ModelBody) => {
        assertPaired(body, ids);
        expect(body.tool_choice).toBe("none");
        expect(
          outputs(body)
            .slice(0, 8)
            .every(({ result }) => !result.error),
        ).toBe(true);
        expect(
          outputs(body)
            .slice(8)
            .map(({ result }) => result.error?.code),
        ).toEqual(["TOOL_CALL_BUDGET", "TOOL_CALL_BUDGET"]);
        return response([
          message(
            "Only graph context was obtained; source behavior cannot be confirmed.",
          ),
        ]);
      });
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await runAgent(
      request,
      (event) => events.push(event),
      AbortSignal.timeout(3000),
    );
    expect(execute).toHaveBeenCalledTimes(8);
    expect(
      events.filter((event) => event.type === "tool_completed"),
    ).toHaveLength(8);
    expect(events.some((event) => event.type === "completed")).toBe(true);
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("reports one remaining execution and allows necessary missing source before closing retrieval", async () => {
    create
      .mockResolvedValueOnce(
        response(Array.from({ length: 7 }, (_, i) => call(`first-${i}`))),
      )
      .mockImplementationOnce(async (body: ModelBody) => {
        expect(body.tool_choice).toBe("auto");
        expect(body.instructions).toContain(
          "Remaining budget: 1 tool executions",
        );
        expect(body.instructions).toContain("Reuse available results");
        return response([call("last", "read_file", readArgs)]);
      })
      .mockImplementationOnce(async (body: ModelBody) => {
        expect(body.tool_choice).toBe("none");
        const evidence = outputs(body).at(-1)!.result.evidence!;
        return response([message(`Demo source [E:${evidence.id}].`)]);
      });
    const { runAgent } = await import("./runtime");
    await runAgent(request, () => undefined, AbortSignal.timeout(3000));
    expect(create).toHaveBeenCalledTimes(3);
  });

  it("stops repeated reads after four retrieval rounds and reserves the fifth request for answering", async () => {
    create.mockImplementation(async (body: ModelBody) => {
      const previous = outputs(body);
      if (body.tool_choice === "none") {
        assertPaired(body, ["read-0", "read-1", "read-2", "read-3"]);
        expect(
          previous.every(
            ({ result }) =>
              result.evidence?.id === previous[0]!.result.evidence!.id,
          ),
        ).toBe(true);
        return response([
          message(
            `Only the obtained Demo excerpt is confirmed [E:${previous[0]!.result.evidence!.id}].`,
          ),
        ]);
      }
      assertPaired(
        body,
        Array.from({ length: previous.length }, (_, i) => `read-${i}`),
      );
      return response([call(`read-${previous.length}`, "read_file", readArgs)]);
    });
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await runAgent(
      request,
      (event) => events.push(event),
      AbortSignal.timeout(3000),
    );
    expect(create).toHaveBeenCalledTimes(5);
    expect(
      events.filter((event) => event.type === "tool_started"),
    ).toHaveLength(4);
    expect(events.find((event) => event.type === "completed")).toMatchObject({
      evidence: [expect.objectContaining({ filePath: readArgs.path })],
    });
  });

  it("keeps partial evidence and tool errors visible to the final answer instead of masking failures", async () => {
    create
      .mockResolvedValueOnce(
        response([
          call("available", "read_file", readArgs),
          ...Array.from({ length: 7 }, (_, i) =>
            call(`denied-${i}`, "read_file", { path: "../secret.ts" }),
          ),
        ]),
      )
      .mockImplementationOnce(async (body: ModelBody) => {
        const results = outputs(body);
        expect(
          results.slice(1).map(({ result }) => result.error?.code),
        ).toEqual(Array(7).fill("PATH_DENIED"));
        expect(body.instructions).toContain("failed or unexecuted requests");
        expect(body.instructions).toContain("what cannot be confirmed");
        return response([
          message(
            `Only this Demo excerpt is supported [E:${results[0]!.result.evidence!.id}]. Other files were denied and cannot be confirmed.`,
          ),
        ]);
      });
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await runAgent(
      request,
      (event) => events.push(event),
      AbortSignal.timeout(3000),
    );
    expect(
      events.filter((event) => event.type === "tool_completed" && !event.ok),
    ).toHaveLength(7);
    expect(events.find((event) => event.type === "completed")).toMatchObject({
      evidence: [expect.objectContaining({ filePath: readArgs.path })],
      answer: expect.stringContaining("cannot be confirmed"),
    });
  });

  it.each(["graph-only", "failed"] as const)(
    "allows an honest limited answer with no evidence when tools are %s",
    async (kind) => {
      create
        .mockResolvedValueOnce(
          response(
            Array.from({ length: 8 }, (_, i) =>
              kind === "failed"
                ? call(`call-${i}`, "read_file", { path: "../secret.ts" })
                : call(`call-${i}`),
            ),
          ),
        )
        .mockImplementationOnce(async (body: ModelBody) => {
          expect(body.tool_choice).toBe("none");
          expect(outputs(body).every(({ result }) => !result.evidence)).toBe(
            true,
          );
          return response([
            message(
              "No source was obtained. I cannot confirm the requested source behavior.",
            ),
          ]);
        });
      const { runAgent } = await import("./runtime");
      const events: AgentEvent[] = [];
      await runAgent(
        request,
        (event) => events.push(event),
        AbortSignal.timeout(3000),
      );
      expect(events.find((event) => event.type === "completed")).toMatchObject({
        evidence: [],
        answer: expect.stringContaining("No source evidence was obtained"),
      });
      expect(events.find((event) => event.type === "completed")).toMatchObject({
        answer: expect.not.stringContaining("[E:"),
      });
    },
  );

  it("preserves protocol order across multiple batches up to the final model round", async () => {
    create.mockImplementation(async (body: ModelBody) => {
      const count = outputs(body).length;
      assertPaired(
        body,
        Array.from({ length: count }, (_, i) => `call-${i}`),
      );
      const protocol = body.input
        .filter(
          (item) =>
            item.type === "function_call" ||
            item.type === "function_call_output",
        )
        .map((item) => `${item.type}:${item.call_id}`);
      expect(protocol).toEqual(
        Array.from({ length: count / 2 }, (_, batch) => [
          `function_call:call-${batch * 2}`,
          `function_call:call-${batch * 2 + 1}`,
          `function_call_output:call-${batch * 2}`,
          `function_call_output:call-${batch * 2 + 1}`,
        ]).flat(),
      );
      if (body.tool_choice === "none")
        return response([
          message("Only unverified graph context is available."),
        ]);
      return response([call(`call-${count}`), call(`call-${count + 1}`)]);
    });
    const { runAgent } = await import("./runtime");
    await runAgent(request, () => undefined, AbortSignal.timeout(3000));
    expect(create).toHaveBeenCalledTimes(5);
  });

  it.each(["response.incomplete", "response.failed", "http401"] as const)(
    "does not disguise %s during finalization as a successful or cancelled answer",
    async (failure) => {
      create
        .mockResolvedValueOnce(
          response(Array.from({ length: 8 }, (_, i) => call(`call-${i}`))),
        )
        .mockImplementationOnce(async () => {
          if (failure === "http401")
            throw Object.assign(new Error("private upstream detail"), {
              status: 401,
            });
          return (async function* () {
            yield { type: failure };
          })();
        });
      const { runAgent, safeAgentError } = await import("./runtime");
      const events: AgentEvent[] = [];
      const error = await runAgent(
        request,
        (event) => events.push(event),
        AbortSignal.timeout(3000),
      ).catch((error: unknown) => error);
      expect(safeAgentError(error)).toBe(
        failure === "http401"
          ? "Model request failed (HTTP 401)."
          : "MODEL_RESPONSE_FAILED_OR_INCOMPLETE",
      );
      expect(events.some((event) => event.type === "completed")).toBe(false);
      expect(create).toHaveBeenCalledTimes(2);
    },
  );

  it("does not accept a late final response after user cancellation and releases session capacity", async () => {
    const controller = new AbortController();
    create
      .mockResolvedValueOnce(
        response(Array.from({ length: 8 }, (_, i) => call(`call-${i}`))),
      )
      .mockImplementationOnce(
        async (_body: ModelBody, options: { signal: AbortSignal }) => {
          expect(options.signal).toBe(controller.signal);
          return (async function* () {
            controller.abort();
            yield* response([message("Late answer must not be accepted.")]);
          })();
        },
      );
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await expect(
      runAgent(request, (event) => events.push(event), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(events.some((event) => event.type === "completed")).toBe(false);
    expect(create).toHaveBeenCalledTimes(2);
    expect(
      (
        globalThis as typeof globalThis & {
          __codeatlasAgent?: { active: number };
        }
      ).__codeatlasAgent?.active,
    ).toBe(0);
  });

  it("propagates cancellation during a tool rather than converting it into a budget result", async () => {
    const controller = new AbortController();
    const { AgentTools } = await import("./tools");
    vi.spyOn(AgentTools.prototype, "execute").mockImplementation(
      async (_name, _args, signal) => {
        controller.abort();
        signal.throwIfAborted();
        return {};
      },
    );
    create.mockResolvedValueOnce(
      response([call("interrupted", "read_file", readArgs)]),
    );
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await expect(
      runAgent(request, (event) => events.push(event), controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(
      events.some(
        (event) =>
          event.type === "completed" || event.type === "tool_completed",
      ),
    ).toBe(false);
    expect(create).toHaveBeenCalledTimes(1);
  });
});
