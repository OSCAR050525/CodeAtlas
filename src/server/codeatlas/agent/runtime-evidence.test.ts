import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { ModuleKind, transpileModule } from "typescript";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AgentEvent,
  AgentRequest,
  CodeEvidence,
} from "~/features/codeatlas/agent";

const { create } = vi.hoisted(() => ({ create: vi.fn() }));
vi.mock("~/server/generate/openai", () => ({
  createAgentClient: () => ({ responses: { create } }),
}));
vi.mock("~/server/generate/model-config", () => ({
  getProvider: () => "deepseek",
  getModel: () => "deepseek-flash",
}));

// Existing, source-reviewed evaluation fixtures. No model or network is used.
// These tests verify instructions and evidence plumbing, NOT LLM answer quality.
const reference = JSON.parse(
  readFileSync(
    new URL(
      "../../../../docs/evaluation/source-reference.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as {
  commit: string;
  files: { path: string; text: string; blob_sha: string }[];
};
const dataset = JSON.parse(
  readFileSync(
    new URL(
      "../../../../docs/evaluation/benchmark-dataset.json",
      import.meta.url,
    ),
    "utf8",
  ),
) as { questions: { id: string; question: string }[] };
const cases = [
  {
    id: "Z01",
    files: ["src/index.ts", "src/vanilla.ts", "src/react.ts"],
    decisive: ["export *", "setState", "Object.assign(useBoundStore, api)"],
    rule: "API's input requirements",
  },
  {
    id: "Z05",
    files: ["src/vanilla.ts"],
    decisive: ["listeners.forEach"],
    rule: "language semantics from explicit source behavior",
  },
  {
    id: "Z14",
    files: ["src/react.ts", "src/vanilla.ts"],
    decisive: ["Object.assign(useBoundStore, api)", "listeners.forEach"],
    rule: "not merely a related file or import",
  },
  {
    id: "Z15",
    files: ["src/react/shallow.ts", "src/vanilla/shallow.ts"],
    decisive: ["shallow(prev.current, next)", "Object.is(valueA, valueB)"],
    rule: "first calls, null/undefined inputs",
  },
  {
    id: "Z17",
    files: ["src/middleware/immer.ts", "src/vanilla.ts"],
    decisive: [
      "produce(updater as any)",
      "(partial as (state: TState) => TState)(state)",
    ],
    rule: "function/recipe wrapping from execution",
  },
  {
    id: "Z23",
    files: ["src/vanilla.ts", "src/react.ts"],
    decisive: [],
    rule: "zero-match search supports only its reported coverage",
  },
];

beforeEach(() => {
  vi.resetModules();
  create.mockReset();
  delete (globalThis as typeof globalThis & { __codeatlasAgent?: unknown })
    .__codeatlasAgent;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      const base = "https://api.github.com/repos/pmndrs/zustand";
      if (String(url) === base)
        return Response.json({ private: false, default_branch: "main" });
      if (String(url) === `${base}/commits/main`)
        return Response.json({ sha: reference.commit });
      if (String(url) === `${base}/git/trees/${reference.commit}?recursive=1`)
        return Response.json({
          tree: reference.files.map((f) => ({
            type: "blob",
            mode: "100644",
            path: f.path,
            sha: f.blob_sha,
            size: Buffer.byteLength(f.text),
          })),
        });
      const raw = `https://raw.githubusercontent.com/pmndrs/zustand/${reference.commit}/`;
      if (String(url).startsWith(raw)) {
        const path = decodeURIComponent(String(url).slice(raw.length));
        const file = reference.files.find((f) => f.path === path);
        if (file) return new Response(file.text);
      }
      throw new Error("Unexpected mocked URL; no external network is allowed");
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

// Execute only the retained, reviewed upstream fixtures with explicit imports.
// This checks the regression ground truth, not a generated answer.
function loadFrozenSource(path: string, imports: Record<string, unknown> = {}) {
  const file = reference.files.find((f) => f.path === path);
  if (!file) throw Error(`Missing frozen source ${path}`);
  const { outputText } = transpileModule(file.text, {
    compilerOptions: { module: ModuleKind.CommonJS, esModuleInterop: true },
  });
  const exports: Record<string, unknown> = {};
  runInNewContext(
    outputText,
    {
      exports,
      require: (name: string) => {
        if (!Object.hasOwn(imports, name))
          throw Error(`Unprovided fixture import ${name}`);
        return imports[name];
      },
    },
    { timeout: 1000 },
  );
  return exports;
}
type FrozenStore = {
  getState(): { count: number };
  setState(updater: unknown): void;
  subscribe(listener: () => void): () => void;
};
type FrozenVanilla = { createStore(initializer: unknown): FrozenStore };

describe("source-reviewed semantic ground truth (not model evaluation)", () => {
  it.each(["Z01", "Z14"])(
    "%s: the bound hook exposes setState despite useStore's readonly input",
    () => {
      const vanilla = loadFrozenSource("src/vanilla.ts") as FrozenVanilla;
      const react = loadFrozenSource("src/react.ts", {
        react: {},
        "./vanilla.ts": vanilla,
      }) as { create(initializer: unknown): FrozenStore };
      const bound = react.create(() => ({ count: 0 }));
      expect(typeof bound).toBe("function");
      expect(typeof bound.setState).toBe("function");
      bound.setState({ count: 1 });
      expect(bound.getState().count).toBe(1);
    },
  );
  it("Z05: a listener added during notification can be visited in the same Set traversal", () => {
    const { createStore } = loadFrozenSource("src/vanilla.ts") as FrozenVanilla;
    const store = createStore(() => ({ count: 0 }));
    const visited: string[] = [];
    store.subscribe(() => {
      visited.push("first");
      store.subscribe(() => visited.push("added"));
    });
    store.setState({ count: 1 });
    expect(visited).toEqual(["first", "added"]);
  });
  it("Z15: first undefined takes the equal branch; Set uses its entries comparison", () => {
    const vanilla = loadFrozenSource("src/vanilla/shallow.ts") as {
      shallow(a: unknown, b: unknown): boolean;
    };
    let writes = 0;
    let previous: unknown;
    const ref = {
      get current() {
        return previous;
      },
      set current(value: unknown) {
        writes++;
        previous = value;
      },
    };
    const react = loadFrozenSource("src/react/shallow.ts", {
      react: { useRef: () => ref },
      "../vanilla/shallow.ts": vanilla,
    }) as { useShallow(selector: () => unknown): (state: unknown) => unknown };
    expect(react.useShallow(() => undefined)({})).toBeUndefined();
    expect(writes).toBe(0);
    expect(react.useShallow(() => null)({})).toBeNull();
    expect(writes).toBe(1);
    expect(vanilla.shallow(new Set([1, 2]), new Set([2, 1]))).toBe(true);
  });
  it("Z17: the middleware passes a wrapped updater to vanilla, which evaluates it before notifying", () => {
    const { createStore } = loadFrozenSource("src/vanilla.ts") as FrozenVanilla;
    const trace: string[] = [];
    const wrapped = vi.fn((state: { count: number }) => {
      trace.push("evaluate");
      return { count: state.count + 1 };
    });
    // Stub only the external produce boundary; do not emulate Immer internals.
    const produce = vi.fn(() => {
      trace.push("wrap");
      return wrapped;
    });
    const { immer } = loadFrozenSource("src/middleware/immer.ts", {
      immer: { produce },
    }) as { immer(initializer: unknown): unknown };
    const store = createStore(immer(() => ({ count: 0 })));
    store.subscribe(() => trace.push("notify"));
    const recipe = () => undefined;
    store.setState(recipe);
    expect(produce).toHaveBeenCalledExactlyOnceWith(recipe);
    expect(wrapped).toHaveBeenCalledExactlyOnceWith({ count: 0 });
    expect(trace).toEqual(["wrap", "evaluate", "notify"]);
    expect(store.getState().count).toBe(1);
  });
});

describe("frozen Z01/Z05/Z14/Z15/Z17/Z23 instruction and evidence regressions", () => {
  it.each(cases)(
    "$id supplies decisive source and the relevant evidence rule",
    async (testCase) => {
      const question = dataset.questions.find((q) => q.id === testCase.id);
      if (!question) throw Error(`Missing original question ${testCase.id}`);
      const request: AgentRequest = {
        mode: "real",
        repository: { username: "pmndrs", repo: "zustand" },
        graph: null,
        selected_id: null,
        conversation_id: null,
        question: question.question,
      };
      let step = 0;
      create.mockImplementation(
        async (body: {
          instructions: string;
          input: { type?: string; output?: string }[];
        }) => {
          expect(body.instructions).toContain(testCase.rule);
          expect(body.instructions).toContain("read only the missing context");
          expect(body.instructions).toContain("reuse sufficient evidence");
          expect(body.instructions).toContain(
            "registered in this conversation",
          );
          expect(body.instructions).toContain(
            "Graph context and inference are not source-verified facts",
          );
          expect(body.instructions).toContain(
            "This is a real GitHub repository",
          );
          expect(body.instructions).not.toContain("always explicitly say Demo");
          const path = testCase.files[step++];
          let output: unknown[];
          if (path) {
            output = [
              {
                type: "function_call",
                id: `fc-${step}`,
                call_id: `call-${step}`,
                name: testCase.id === "Z23" ? "search_code" : "read_file",
                arguments: JSON.stringify(
                  testCase.id === "Z23"
                    ? { query: "encryptStateWithAES256", path_prefix: path }
                    : { path, start_line: 1, end_line: 120 },
                ),
              },
            ];
          } else {
            const results = body.input
              .filter((i) => i.type === "function_call_output")
              .map(
                (i) =>
                  JSON.parse(i.output!) as {
                    evidence?: CodeEvidence;
                    matches?: CodeEvidence[];
                    coverage?: {
                      path_prefix: string;
                      complete: boolean;
                      scanned_files: number;
                    };
                  },
              );
            expect(results).toHaveLength(testCase.files.length);
            if (testCase.id === "Z23") {
              expect(results.map((r) => r.matches)).toEqual([[], []]);
              expect(results.map((r) => r.coverage)).toEqual(
                testCase.files.map((path) =>
                  expect.objectContaining({
                    path_prefix: path,
                    complete: true,
                    scanned_files: 1,
                  }),
                ),
              );
            } else {
              for (const [index, result] of results.entries()) {
                const evidence = result.evidence!;
                expect(evidence.snippet).toContain(testCase.decisive[index]);
                const file = reference.files.find(
                  (f) => f.path === evidence.filePath,
                )!;
                expect(evidence.snippet).toBe(
                  file.text.split("\n").slice(0, evidence.endLine).join("\n"),
                );
                expect(evidence.commitSha).toBe(reference.commit);
                expect(evidence.source).toBe("repository");
                const blob = createHash("sha1")
                  .update(`blob ${Buffer.byteLength(file.text)}\0${file.text}`)
                  .digest("hex");
                expect(evidence.blobSha).toBe(blob);
              }
            }
            // Deliberately neutral mock text: not a benchmark/model correctness score.
            const text =
              testCase.id === "Z23"
                ? "No match in src/vanilla.ts and src/react.ts; no whole-repository claim."
                : results.map((r) => `[E:${r.evidence!.id}]`).join(" ");
            output = [
              {
                type: "message",
                id: "msg",
                role: "assistant",
                status: "completed",
                content: [{ type: "output_text", text, annotations: [] }],
              },
            ];
          }
          return (async function* () {
            yield {
              type: "response.completed",
              response: {
                id: "response",
                status: "completed",
                output,
                usage: null,
              },
            };
          })();
        },
      );
      const { runAgent } = await import("./runtime");
      const events: AgentEvent[] = [];
      await runAgent(request, (e) => events.push(e), AbortSignal.timeout(5000));
      expect(create).toHaveBeenCalledTimes(testCase.files.length + 1);
      const complete = events.find((e) => e.type === "completed");
      if (complete?.type !== "completed") throw Error("Missing final response");
      expect(complete.answer).not.toContain("[unverified citation]");
      expect(complete.evidence.map((e) => e.filePath)).toEqual(
        testCase.id === "Z23" ? [] : testCase.files,
      );
      expect(events.filter((e) => e.type === "tool_completed")).toHaveLength(
        testCase.files.length,
      );
      expect(
        events.filter((e) => e.type === "tool_completed").every((e) => e.ok),
      ).toBe(true);
    },
  );
});
