import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentRepository } from "./repository";
import { AgentTools } from "./tools";

const pinned = "a".repeat(40);
const head = "b".repeat(40);
const text = "export function pinnedFunction() {\n  return 42;\n}\n";
const blob = createHash("sha1")
  .update(`blob ${Buffer.byteLength(text)}\0${text}`)
  .digest("hex");
const base = "https://api.github.com/repos/owner/repo";
const signal = () => AbortSignal.timeout(3000);

// All repository traffic is mocked; any attempt to read a different version fails.
function fixture(commit: string, rawStatus = 200, blobStatus = 200) {
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      expect(new Headers(init?.headers).has("authorization")).toBe(false);
      if (url === base)
        return Response.json({ private: false, default_branch: "main" });
      if (url === `${base}/commits/${commit === head ? "main" : pinned}`)
        return Response.json({ sha: commit });
      if (url === `${base}/git/trees/${commit}?recursive=1`)
        return Response.json({
          tree: [
            {
              path: "src/main.ts",
              type: "blob",
              mode: "100644",
              sha: blob,
              size: Buffer.byteLength(text),
            },
          ],
        });
      if (
        url ===
        `https://raw.githubusercontent.com/owner/repo/${commit}/src/main.ts`
      )
        return new Response(rawStatus === 200 ? text : "", {
          status: rawStatus,
        });
      if (url === `${base}/git/blobs/${blob}`)
        return Response.json(
          {
            encoding: "base64",
            size: Buffer.byteLength(text),
            content: Buffer.from(text).toString("base64"),
          },
          { status: blobStatus },
        );
      throw new Error(`Unexpected repository URL: ${url}`);
    },
  );
  vi.stubGlobal("fetch", fetcher);
  return fetcher;
}

afterEach(() => vi.unstubAllGlobals());

describe("immutable Agent repository reads", () => {
  it.each([
    ["read_file", { path: "src/main.ts", start_line: 1, end_line: 3 }],
    ["search_code", { query: "pinnedFunction", path_prefix: "src" }],
    ["find_symbol", { name: "pinnedFunction", path: "src/main.ts" }],
  ])("uses the supplied commit for %s and its evidence", async (name, args) => {
    const fetcher = fixture(pinned);
    const repository = new AgentRepository("real", "owner", "repo", fetcher);
    await repository.initialize(signal(), pinned);
    const tools = new AgentTools(null, repository);
    await tools.execute(name as string, args, signal());
    expect(repository.commit).toBe(pinned);
    expect(tools.evidence.size).toBe(1);
    for (const evidence of tools.evidence.values()) {
      expect(evidence).toMatchObject({
        filePath: "src/main.ts",
        commitSha: pinned,
        blobSha: blob,
        startLine: 1,
        endLine: 3,
        snippet: text.trimEnd(),
        source: "repository",
      });
      expect(evidence.url).toContain(`/blob/${pinned}/src/main.ts#L1-L3`);
    }
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      base,
      `${base}/commits/${pinned}`,
      `${base}/git/trees/${pinned}?recursive=1`,
      `https://raw.githubusercontent.com/owner/repo/${pinned}/src/main.ts`,
    ]);
  });

  it("uses the manifest Blob SHA after Raw fails, without a branch fallback", async () => {
    const fetcher = fixture(pinned, 503);
    const repository = new AgentRepository("real", "owner", "repo", fetcher);
    await repository.initialize(signal(), pinned);
    expect(
      await repository.excerpt("src/main.ts", 1, 3, signal()),
    ).toMatchObject({
      commitSha: pinned,
      blobSha: blob,
      snippet: text.trimEnd(),
    });
    expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
      base,
      `${base}/commits/${pinned}`,
      `${base}/git/trees/${pinned}?recursive=1`,
      `https://raw.githubusercontent.com/owner/repo/${pinned}/src/main.ts`,
      `${base}/git/blobs/${blob}`,
    ]);
  });

  it.each(["read_file", "search_code", "find_symbol"])(
    "%s does not fall back to HEAD when both content paths fail",
    async (name) => {
      const fetcher = fixture(pinned, 503, 404);
      const repository = new AgentRepository("real", "owner", "repo", fetcher);
      await repository.initialize(signal(), pinned);
      const tools = new AgentTools(null, repository);
      if (name === "read_file") {
        await expect(
          tools.execute(name, { path: "src/main.ts" }, signal()),
        ).rejects.toThrow("SOURCE_UNAVAILABLE_OR_INTEGRITY");
      } else {
        const result = await tools.execute(
          name,
          name === "search_code"
            ? { query: "pinnedFunction" }
            : { name: "pinnedFunction" },
          signal(),
        );
        expect(result).toMatchObject({
          matches: [],
          failures: [
            { path: "src/main.ts", code: "SOURCE_UNAVAILABLE_OR_INTEGRITY" },
          ],
        });
      }
      expect(tools.evidence.size).toBe(0);
      expect(fetcher.mock.calls).toHaveLength(5);
      expect(
        fetcher.mock.calls.some(([url]) => String(url).includes("/main/")),
      ).toBe(false);
      expect(
        fetcher.mock.calls.some(([url]) =>
          String(url).includes("/commits/main"),
        ),
      ).toBe(false);
    },
  );

  it("retains default-branch selection when no commit is supplied", async () => {
    const fetcher = fixture(head);
    const repository = new AgentRepository("real", "owner", "repo", fetcher);
    await repository.initialize(signal());
    expect(
      await repository.excerpt("src/main.ts", 1, 3, signal()),
    ).toMatchObject({ commitSha: head, blobSha: blob });
    expect(fetcher.mock.calls[1]![0]).toBe(`${base}/commits/main`);
  });

  it.each(["main", "abc123", "g".repeat(40)])(
    "rejects invalid pin %s before any fetch",
    async (commit) => {
      const fetcher = fixture(pinned);
      const repository = new AgentRepository("real", "owner", "repo", fetcher);
      await expect(repository.initialize(signal(), commit)).rejects.toThrow(
        "INVALID_COMMIT",
      );
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

  it.each([404, 200])(
    "does not read a tree for a missing/mismatched commit (HTTP %s)",
    async (status) => {
      const fetcher = vi.fn(async (url: RequestInfo | URL) =>
        String(url) === base
          ? Response.json({ private: false, default_branch: "main" })
          : Response.json({ sha: head }, { status }),
      );
      vi.stubGlobal("fetch", fetcher);
      const repository = new AgentRepository("real", "owner", "repo", fetcher);
      await expect(repository.initialize(signal(), pinned)).rejects.toThrow(
        status === 404 ? "COMMIT_NOT_FOUND" : "INVALID_COMMIT",
      );
      expect(repository.commit).toBeNull();
      expect(fetcher.mock.calls.map(([url]) => String(url))).toEqual([
        base,
        `${base}/commits/${pinned}`,
      ]);
    },
  );
});
