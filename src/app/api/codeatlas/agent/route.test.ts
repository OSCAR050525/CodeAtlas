import { beforeEach, describe, expect, it, vi } from "vitest";
const { run } = vi.hoisted(() => ({ run: vi.fn() }));
vi.mock("~/server/codeatlas/agent/runtime", () => ({
  runAgent: run,
  safeAgentError: () => "Safe failure",
}));
import { POST } from "./route";
const body = {
  mode: "demo",
  repository: { username: "workspace", repo: "atlas-commerce" },
  graph: null,
  selected_id: null,
  conversation_id: null,
  question: "What does checkout do?",
};
function request(
  data: unknown = body,
  origin = "http://127.0.0.1:3000",
  url = "http://127.0.0.1:3000/api/codeatlas/agent",
) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify(data),
  });
}
beforeEach(() => run.mockReset());
describe("local Agent SSE admission", () => {
  it("passes a validated commit pin to Runtime and rejects malformed pins", async () => {
    run.mockResolvedValue(undefined);
    const commit = "ab".repeat(20);
    await (
      await POST(
        request({ ...body, mode: "real", commit_sha: commit.toUpperCase() }),
      )
    ).text();
    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ commit_sha: commit, mode: "real" }),
      expect.any(Function),
      expect.any(AbortSignal),
    );
    run.mockClear();
    expect((await POST(request({ ...body, commit_sha: "main" }))).status).toBe(
      400,
    );
    expect(run).not.toHaveBeenCalled();
  });

  it("rejects cross-origin and public-host requests before spending model credits", async () => {
    expect((await POST(request(body, "https://evil.example"))).status).toBe(
      403,
    );
    expect(
      (
        await POST(
          request(
            body,
            "https://public.example",
            "https://public.example/api/codeatlas/agent",
          ),
        )
      ).status,
    ).toBe(403);
    expect(run).not.toHaveBeenCalled();
  });
  it("validates body limits, graph schema and disallows credentials/history injection", async () => {
    for (const data of [
      { ...body, api_key: "not-a-key" },
      { ...body, history: [] },
      { ...body, question: "a".repeat(100_001) },
      { ...body, graph: { nodes: [] } },
    ]) {
      expect((await POST(request(data))).status).toBe(400);
    }
    expect(run).not.toHaveBeenCalled();
  });
  it("streams completed/error and passes a cancellation signal", async () => {
    run.mockImplementationOnce(async (_body, emit) =>
      emit({
        type: "completed",
        answer: "Demo",
        evidence: [],
        cost: null,
        usage_complete: false,
      }),
    );
    const res = await POST(request());
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(await res.text()).toContain('"type":"completed"');
    expect(run.mock.calls[0]![2]).toBeInstanceOf(AbortSignal);
    run.mockRejectedValueOnce(new Error("do not leak"));
    expect(await (await POST(request())).text()).toContain("Safe failure");
  });
});
