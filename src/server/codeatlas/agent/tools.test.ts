import { afterEach, describe, expect, it, vi } from "vitest";
import { createHash } from "node:crypto";
import {
  AgentRepository,
  safeSourcePath,
  assertPublicText,
} from "./repository";
import { AgentTools, agentTools } from "./tools";
import { mockGraph, mockSources } from "~/features/codeatlas/mock-graph";

const signal = () => AbortSignal.timeout(2000);
async function demo() {
  const repo = new AgentRepository("demo", "workspace", "atlas-commerce");
  await repo.initialize(signal());
  return new AgentTools(mockGraph, repo);
}
afterEach(() => vi.unstubAllGlobals());
describe("Agent repository access", () => {
  it.each([
    "../foo",
    "/etc/passwd",
    "C:/Users/file",
    "a\\..\\b",
    "a/%2e%2e/b",
    "src/.env",
    "src/.env.local",
    ".git/config",
    ".ssh/id_rsa",
    ".npmrc",
    ".aws/credentials",
    "a/credentials.json",
    "secret.txt",
    "a/key.pem",
    "a//b",
  ])("rejects %s", (p) =>
    expect(() => safeSourcePath(p)).toThrow("PATH_DENIED"),
  );
  it("rejects literal credentials in otherwise readable files", () => {
    expect(() =>
      assertPublicText('const api_key = "not-a-real-secret-value";'),
    ).toThrow("SENSITIVE_CONTENT");
    expect(() =>
      assertPublicText("const key = process.env.SERVICE_KEY;"),
    ).not.toThrow();
  });
  it("reads exact fixture lines and produces labelled, deterministic evidence", async () => {
    const tools = await demo();
    const first = await tools.execute(
      "read_file",
      { path: "src/lib/submit-order.ts", start_line: 2, end_line: 6 },
      signal(),
    );
    const e = first.evidence as {
      id: string;
      source: string;
      snippet: string;
      startLine: number;
      endLine: number;
      url: null;
    };
    expect(e).toMatchObject({
      source: "demo",
      startLine: 2,
      endLine: 6,
      url: null,
    });
    expect(e.snippet).toBe(
      mockSources["src/lib/submit-order.ts"]!.split("\n")
        .slice(1, 6)
        .join("\n"),
    );
    expect(
      (
        await tools.execute(
          "read_file",
          { path: "src/lib/submit-order.ts", start_line: 2, end_line: 6 },
          signal(),
        )
      ).evidence,
    ).toEqual(e);
    expect(
      await tools.execute(
        "read_file",
        { path: "src/lib/submit-order.ts" },
        signal(),
      ),
    ).toMatchObject({
      line_count: 8,
      truncated: false,
      has_more: false,
      next_start_line: null,
    });
  });
  it("rejects ranges, unknown paths and unexpected parameters", async () => {
    const t = await demo();
    await expect(
      t.execute("read_file", { path: "src/no.ts" }, signal()),
    ).rejects.toThrow("NOT_FOUND");
    await expect(
      t.execute(
        "read_file",
        { path: "src/lib/submit-order.ts", end_line: 500 },
        signal(),
      ),
    ).rejects.toThrow("RANGE_INVALID");
    await expect(
      t.execute(
        "read_file",
        { path: "src/lib/submit-order.ts", start_line: 999 },
        signal(),
      ),
    ).rejects.toThrow("RANGE_INVALID");
    await expect(
      t.execute("search_code", { query: "x", shell: "yes" }, signal()),
    ).rejects.toThrow("INVALID_ARGUMENT");
    await expect(
      t.execute("shell", { command: "x" }, signal()),
    ).rejects.toThrow("UNKNOWN_TOOL");
  });
  it("pins public commit, rejects symlinks/large/binary/hash mismatch and never sends auth", async () => {
    const text = "export const example = 1;\n";
    const sha = createHash("sha1")
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest("hex");
    const commit = "a".repeat(40);
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      if (String(url).includes("raw.githubusercontent")) {
        expect(String(url)).toContain(`/${commit}/src/a.ts`);
        return new Response(text);
      }
      if (String(url).includes("/git/trees/"))
        return Response.json({
          tree: [
            {
              type: "blob",
              mode: "100644",
              path: "src/a.ts",
              sha,
              size: text.length,
            },
            { type: "blob", mode: "120000", path: "symlink.ts", sha, size: 1 },
            { type: "blob", mode: "100644", path: ".env", sha, size: 4 },
            {
              type: "blob",
              mode: "100644",
              path: "big.ts",
              sha,
              size: 200_000,
            },
          ],
        });
      return Response.json(
        String(url).includes("/commits/")
          ? { sha: commit }
          : { private: false, default_branch: "main" },
      );
    });
    vi.stubGlobal("fetch", fetch);
    const repo = new AgentRepository("real", "owner", "repo", fetch);
    await repo.initialize(signal());
    expect(repo.files.has("symlink.ts")).toBe(false);
    expect(repo.files.has(".env")).toBe(false);
    expect((await repo.excerpt("src/a.ts", 1, 1, signal())).commitSha).toBe(
      commit,
    );
    await repo.read("src/a.ts", signal());
    expect(
      fetch.mock.calls.filter(([url]) =>
        String(url).includes("raw.githubusercontent"),
      ),
    ).toHaveLength(1);
    await expect(repo.read("big.ts", signal())).rejects.toThrow(
      "FILE_TOO_LARGE",
    );
    const other = new AgentRepository("real", "owner", "repo", fetch);
    await other.initialize(signal());
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("wrong blob")),
    );
    await expect(other.read("src/a.ts", signal())).rejects.toThrow("INTEGRITY");
  });
  it("does not accept a private repository via ambient server credentials", async () => {
    const fetch = vi.fn().mockResolvedValue(Response.json({ private: true }));
    const repo = new AgentRepository("real", "owner", "repo", fetch);
    await expect(repo.initialize(signal())).rejects.toThrow(
      "PUBLIC_REPOSITORY_REQUIRED",
    );
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("falls back once to immutable public Blob API, preserving integrity", async () => {
    const text = "export const fallback = true;\n";
    const sha = createHash("sha1")
      .update(`blob ${Buffer.byteLength(text)}\0${text}`)
      .digest("hex");
    const fetch = vi.fn(async (url: RequestInfo | URL, init?: RequestInit) => {
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      if (String(url).includes("raw.githubusercontent"))
        throw new TypeError("network failed");
      if (String(url).includes("/git/blobs/"))
        return Response.json({
          encoding: "base64",
          size: text.length,
          content: Buffer.from(text).toString("base64"),
        });
      if (String(url).includes("/git/trees/"))
        return Response.json({
          tree: [
            {
              type: "blob",
              mode: "100644",
              path: "src/a.ts",
              sha,
              size: text.length,
            },
          ],
        });
      return Response.json(
        String(url).includes("/commits/")
          ? { sha: "a".repeat(40) }
          : { private: false, default_branch: "main" },
      );
    });
    vi.stubGlobal("fetch", fetch);
    const repo = new AgentRepository("real", "owner", "repo", fetch);
    await repo.initialize(signal());
    expect(await repo.read("src/a.ts", signal())).toBe(text);
    expect(
      fetch.mock.calls.filter(([url]) => String(url).includes("/git/blobs/")),
    ).toHaveLength(1);
  });
});
describe("Agent read-only tools", () => {
  it("returns counts and raw node information", async () => {
    const t = await demo();
    expect(await t.execute("get_graph_overview", {}, signal())).toMatchObject({
      node_count: 15,
      edge_count: 20,
      module_count: 3,
    });
    expect(
      await t.execute("get_node_info", { node_id: "submit_order" }, signal()),
    ).toMatchObject({
      node: {
        id: "submit_order",
        type: "function",
        path: "src/lib/submit-order.ts",
      },
      module: { id: "web" },
    });
  });
  it("uses only explicit aliases and preserves original hierarchy, endpoints, evidence and directions", async () => {
    const t = await demo();
    const r = await t.execute(
      "get_neighbors",
      { node_id: "group:api" },
      signal(),
    );
    expect(r.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: "api_module",
          to: "order_route",
          label: "contains",
          direction: "outgoing",
          hierarchy: true,
          semantic_status: "unverified",
        }),
      ]),
    );
    const node = await t.execute(
      "get_neighbors",
      { node_id: "order_route" },
      signal(),
    );
    expect(node.relationships).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          from: "submit_order",
          to: "order_route",
          direction: "incoming",
        }),
      ]),
    );
  });
  it("search returns actual lines and explicitly bounded coverage, symbol is heuristic", async () => {
    const t = await demo();
    const r = await t.execute(
      "search_code",
      { query: "submitOrder", path_prefix: "src/lib", limit: 1 },
      signal(),
    );
    expect(r).toMatchObject({
      truncated: true,
      matches: [
        expect.objectContaining({
          filePath: "src/lib/submit-order.ts",
          startLine: 1,
          source: "demo",
        }),
      ],
      coverage: { complete: false, path_prefix: "src/lib" },
    });
    expect(
      (
        await t.execute(
          "find_symbol",
          {
            name: "submitOrder",
            path: "src/lib/submit-order.ts",
            kind: "function",
          },
          signal(),
        )
      ).method,
    ).toContain("NOT AST");
  });
  it("no matches are not presented as full-repository absence", async () => {
    const t = await demo();
    expect(
      await t.execute(
        "search_code",
        { query: "does_not_exist", path_prefix: "src/lib" },
        signal(),
      ),
    ).toMatchObject({
      matches: [],
      coverage: { scope: expect.stringContaining("bounded") },
    });
  });
  it("has only six registered function tools and JSON serializable schemas", () => {
    expect(agentTools).toHaveLength(6);
    expect(JSON.parse(JSON.stringify(agentTools))).toEqual(agentTools);
    expect(
      agentTools.every((t) => t.type === "function" && t.strict === false),
    ).toBe(true);
  });
  it("retains self loops and does not invent neighbors for disconnected nodes", async () => {
    const t = await demo();
    const graph = {
      ...mockGraph,
      edges: [
        {
          from: "submit_order",
          to: "submit_order",
          label: "related",
          description: null,
          style: null,
        },
      ],
    };
    const local = new AgentTools(graph, t.repository);
    expect(
      await local.execute(
        "get_neighbors",
        { node_id: "submit_order" },
        signal(),
      ),
    ).toMatchObject({
      relationships: [
        {
          from: "submit_order",
          to: "submit_order",
          direction: "self",
          semantic_status: "unverified",
        },
      ],
    });
    expect(
      await local.execute("get_neighbors", { node_id: "inventory" }, signal()),
    ).toMatchObject({ relationships: [], nodes: [] });
  });
});
