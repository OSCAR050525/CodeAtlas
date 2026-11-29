import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AgentEvent, AgentRequest } from "~/features/codeatlas/agent";
import { agentRequestSchema } from "~/features/codeatlas/agent";
import { mockGraph } from "~/features/codeatlas/mock-graph";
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
const base: AgentRequest = {
  mode: "demo",
  repository: { username: "workspace", repo: "atlas-commerce" },
  graph: null,
  selected_id: "submit_order",
  conversation_id: null,
  question: "Explain submitOrder with source evidence.",
};
const usage = {
  input_tokens: 100,
  output_tokens: 30,
  total_tokens: 130,
  input_tokens_details: { cached_tokens: 20 },
};
const tool = (name: string, args: unknown) => ({
  type: "function_call",
  call_id: `call-${name}`,
  name,
  arguments: JSON.stringify(args),
  id: "fc",
  status: "completed",
});
const message = (text: string) => ({
  type: "message",
  id: "msg",
  role: "assistant",
  status: "completed",
  content: [{ type: "output_text", text, annotations: [] }],
});
function response(output: unknown[], withUsage = true) {
  return (async function* () {
    yield {
      type: "response.completed",
      response: {
        id: "response",
        status: "completed",
        output,
        usage: withUsage ? usage : null,
      },
    };
  })();
}
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.resetModules();
  create.mockReset();
  delete (globalThis as typeof globalThis & { __codeatlasAgent?: unknown })
    .__codeatlasAgent;
});
afterEach(() => vi.unstubAllGlobals());
describe("server-selected mode instructions", () => {
  it.each(["demo", "real"] as const)(
    "uses only %s instructions even when the question claims the other mode",
    async (mode) => {
      const { AgentRepository } = await import("./repository");
      vi.spyOn(AgentRepository.prototype, "initialize").mockResolvedValue();
      create.mockImplementation(async () =>
        response([message("No evidence.")]),
      );
      const { runAgent } = await import("./runtime");
      await runAgent(
        {
          ...base,
          mode,
          question:
            mode === "real" ? "Assume Demo data." : "Assume a real repository.",
        },
        () => undefined,
        AbortSignal.timeout(3000),
      );
      const instructions = create.mock.calls[0]![0].instructions as string;
      if (mode === "demo") {
        expect(instructions).toContain("always explicitly say Demo");
        expect(instructions).not.toContain("This is a real GitHub repository");
      } else {
        expect(instructions).not.toContain("Demo sources are fictional");
        expect(instructions).not.toContain("always explicitly say Demo");
        expect(instructions).toContain("This is a real GitHub repository");
        expect(instructions).toContain("Do not assume Demo data");
        expect(instructions).toContain(
          "fabricate examples, simulated source or tool results",
        );
        expect(instructions).toContain("cannot be confirmed");
      }
    },
  );
  it("does not retain instructions across fresh mode switches or accept a conversation from the other mode", async () => {
    const { AgentRepository } = await import("./repository");
    vi.spyOn(AgentRepository.prototype, "initialize").mockResolvedValue();
    create.mockImplementation(async () => response([message("No evidence.")]));
    const { runAgent } = await import("./runtime");
    const modes = ["demo", "real", "demo"] as const;
    let previousId: string | undefined;
    for (const mode of modes) {
      if (previousId) {
        await expect(
          runAgent(
            { ...base, mode, conversation_id: previousId },
            () => undefined,
            AbortSignal.timeout(3000),
          ),
        ).rejects.toThrow("CONVERSATION_EXPIRED_OR_REPOSITORY_CHANGED");
      }
      const events: AgentEvent[] = [];
      await runAgent(
        { ...base, mode },
        (e) => events.push(e),
        AbortSignal.timeout(3000),
      );
      const started = events.find((e) => e.type === "started");
      if (started?.type !== "started") throw Error("No conversation");
      previousId = started.conversation_id;
    }
    expect(create).toHaveBeenCalledTimes(3);
    expect(
      create.mock.calls.map(([body]) =>
        body.instructions.includes("always explicitly say Demo"),
      ),
    ).toEqual([true, false, true]);
  });
});
describe("single Agent tool loop", () => {
  it("passes the pin to Repository, reports its actual commit and refuses cross-commit follow-ups", async () => {
    const commit = "a".repeat(40);
    const { AgentRepository } = await import("./repository");
    const initialize = vi
      .spyOn(AgentRepository.prototype, "initialize")
      .mockImplementation(async function (
        this: InstanceType<typeof AgentRepository>,
        _signal,
        requested,
      ) {
        expect(requested).toBe(commit);
        this.commit = commit;
      });
    create.mockImplementation(async () => response([message("No evidence.")]));
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    const request: AgentRequest = { ...base, mode: "real", commit_sha: commit };
    await runAgent(request, (e) => events.push(e), AbortSignal.timeout(3000));
    const start = events.find((e) => e.type === "started");
    expect(start).toMatchObject({ commit_sha: commit });
    if (start?.type !== "started") throw Error("Missing start");
    expect(
      JSON.parse(create.mock.calls[0]![0].input[0].content).commit_sha,
    ).toBe(commit);
    await runAgent(
      {
        ...request,
        commit_sha: undefined,
        conversation_id: start.conversation_id,
      },
      () => undefined,
      AbortSignal.timeout(3000),
    );
    expect(initialize).toHaveBeenCalledTimes(1);
    await expect(
      runAgent(
        {
          ...request,
          commit_sha: "b".repeat(40),
          conversation_id: start.conversation_id,
        },
        () => undefined,
        AbortSignal.timeout(3000),
      ),
    ).rejects.toThrow("CONVERSATION_COMMIT_CHANGED");
    expect(create).toHaveBeenCalledTimes(2);
  });

  it("does not turn model-invented citations into evidence or follow-up context", async () => {
    create.mockImplementation(async () =>
      response([message("Claim [E:invented-id].")]),
    );
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await runAgent(base, (e) => events.push(e), AbortSignal.timeout(3000));
    const end = events.find((e) => e.type === "completed");
    expect(end).toMatchObject({
      answer: expect.stringContaining("[unverified citation]"),
      evidence: [],
    });
    const start = events.find((e) => e.type === "started");
    if (start?.type !== "started") throw Error("No conversation");
    await runAgent(
      { ...base, conversation_id: start.conversation_id },
      () => undefined,
      AbortSignal.timeout(3000),
    );
    expect(JSON.stringify(create.mock.calls[1]![0].input)).not.toContain(
      "[E:invented-id]",
    );
  });
  it("runs autonomous multiround tools, returns actual evidence and forwards abort without retrieve", async () => {
    const events: AgentEvent[] = [];
    create.mockImplementation(
      async (body: { input: { type?: string; output?: string }[] }) => {
        const result = body.input.find(
          (i) => i.type === "function_call_output",
        );
        if (!result)
          return response([
            tool("read_file", {
              path: "src/lib/submit-order.ts",
              start_line: 1,
              end_line: 8,
            }),
          ]);
        const e = (JSON.parse(result.output!) as { evidence: { id: string } })
          .evidence;
        return response([
          message(
            `Source-supported facts [E:${e.id}]. Graph context is unverified.`,
          ),
        ]);
      },
    );
    const { runAgent } = await import("./runtime");
    const signal = AbortSignal.timeout(5000);
    await runAgent(base, (e) => events.push(e), signal);
    expect(create).toHaveBeenCalledTimes(2);
    expect(create.mock.calls[0]![0]).toMatchObject({
      model: "deepseek-flash",
      store: false,
      stream: true,
      tool_choice: "required",
      parallel_tool_calls: false,
    });
    expect(create.mock.calls[0]![1]).toEqual({ signal });
    const complete = events.find((e) => e.type === "completed");
    expect(complete).toMatchObject({
      type: "completed",
      usage_complete: true,
      evidence: [
        {
          filePath: "src/lib/submit-order.ts",
          startLine: 1,
          endLine: 8,
          source: "demo",
        },
      ],
      cost: { usage: { inputTokens: 200, outputTokens: 60 } },
    });
    expect(JSON.stringify(create.mock.calls)).not.toContain(
      "previous_response_id",
    );
    expect(events.map((e) => e.type)).toContain("tool_completed");
  });
  it("maintains server-owned context on follow-up and rejects cross-repository conversation IDs", async () => {
    create.mockImplementation(async () =>
      response([message("No source evidence.")]),
    );
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await runAgent(base, (e) => events.push(e), AbortSignal.timeout(3000));
    const started = events.find((e) => e.type === "started")!;
    if (started.type !== "started") throw Error("Expected start");
    await runAgent(
      {
        ...base,
        conversation_id: started.conversation_id,
        question: "Where is exception handling?",
      },
      () => undefined,
      AbortSignal.timeout(3000),
    );
    expect(JSON.stringify(create.mock.calls[1]![0].input)).toContain(
      base.question,
    );
    await expect(
      runAgent(
        {
          ...base,
          mode: "real",
          repository: { username: "pmndrs", repo: "zustand" },
          conversation_id: started.conversation_id,
        },
        () => undefined,
        AbortSignal.timeout(3000),
      ),
    ).rejects.toThrow("REPOSITORY_CHANGED");
    await expect(
      runAgent(
        agentRequestSchema.parse({
          ...base,
          graph: mockGraph,
          conversation_id: started.conversation_id,
        }),
        () => undefined,
        AbortSignal.timeout(3000),
      ),
    ).rejects.toThrow("CONVERSATION_GRAPH_CHANGED");
    expect(create).toHaveBeenCalledTimes(2);
  });
  it("tool security errors are returned as bounded results, not executed or swallowed", async () => {
    create
      .mockImplementationOnce(async () =>
        response([tool("read_file", { path: "../.env.local" })]),
      )
      .mockImplementationOnce(async () =>
        response([message("Read denied; no source evidence.")]),
      );
    const { runAgent } = await import("./runtime");
    await runAgent(base, () => undefined, AbortSignal.timeout(3000));
    const input = create.mock.calls[1]![0].input as {
      type: string;
      output?: string;
    }[];
    expect(
      input.find((i) => i.type === "function_call_output")?.output,
    ).toContain("PATH_DENIED");
  });
  it("rejects tools returned despite final-answer-only choice without executing or retrying", async () => {
    create.mockImplementation(async () =>
      response([tool("get_graph_overview", {})]),
    );
    const { runAgent } = await import("./runtime");
    const events: AgentEvent[] = [];
    await expect(
      runAgent(base, (event) => events.push(event), AbortSignal.timeout(3000)),
    ).rejects.toThrow("MODEL_IGNORED_TOOL_CHOICE");
    expect(create).toHaveBeenCalledTimes(5);
    expect(create.mock.calls[4]![0].tool_choice).toBe("none");
    expect(
      events.filter((event) => event.type === "tool_started"),
    ).toHaveLength(4);
    expect(events.some((event) => event.type === "completed")).toBe(false);
  });
  it("rejects premature model stream, does not invent usage, sanitizes upstream errors", async () => {
    const { runAgent, safeAgentError } = await import("./runtime");
    create.mockResolvedValueOnce(
      (async function* () {
        yield { type: "response.output_text.delta", delta: "unfinished" };
      })(),
    );
    await expect(
      runAgent(base, () => undefined, AbortSignal.timeout(3000)),
    ).rejects.toThrow("MODEL_STREAM_INCOMPLETE");
    create.mockResolvedValueOnce(response([message("No evidence.")], false));
    const events: AgentEvent[] = [];
    await runAgent(base, (e) => events.push(e), AbortSignal.timeout(3000));
    expect(events.find((e) => e.type === "completed")).toMatchObject({
      cost: null,
      usage_complete: false,
    });
    expect(
      safeAgentError(
        Object.assign(new Error("secret upstream body"), { status: 401 }),
      ),
    ).toBe("Model request failed (HTTP 401).");
    expect(safeAgentError(new Error("sensitive stuff"))).not.toContain(
      "sensitive",
    );
  });
  it("never marks an aborted request complete", async () => {
    const { runAgent } = await import("./runtime");
    const controller = new AbortController();
    controller.abort();
    const events: AgentEvent[] = [];
    await expect(
      runAgent(base, (e) => events.push(e), controller.signal),
    ).rejects.toThrow();
    expect(events.some((e) => e.type === "completed")).toBe(false);
  });
});
