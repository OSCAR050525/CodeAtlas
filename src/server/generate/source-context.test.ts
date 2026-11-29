import { createHash } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { GithubData } from "./github";
import {
  fetchSourceContext,
  formatSourceIndex,
  RAW_READ_TIMEOUT_MS,
  SOURCE_READ_BUDGET_MS,
} from "./source-context";
import {
  MAX_SOURCE_CHARACTERS,
  MAX_SOURCE_FILE_BYTES,
} from "./repository-context";
vi.mock("../github-auth", () => ({
  getGitHubApiHeaders: async ({ githubPat }: { githubPat?: string }) => ({
    Authorization: `Bearer ${githubPat ?? "public-server-token"}`,
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const source = "export const main = 1;";
const blobHash = (text: string) =>
  createHash("sha1")
    .update(`blob ${Buffer.byteLength(text)}\0`)
    .update(text)
    .digest("hex");
function repo(paths = ["src/main.ts"], text = source): GithubData {
  return {
    defaultBranch: "main",
    fileTree: paths.join("\n"),
    readme: "",
    isPrivate: false,
    stargazerCount: 0,
    pathTypes: new Map(paths.map((p) => [p, "blob"])),
    sourceBlobs: new Map(
      paths.map((p) => [
        p,
        { sha: blobHash(text), size: Buffer.byteLength(text) },
      ]),
    ),
  };
}
const body = (text: string) =>
  new Response(
    JSON.stringify({
      encoding: "base64",
      content: Buffer.from(text).toString("base64"),
      size: Buffer.byteLength(text),
    }),
  );

describe("bounded source ingestion", () => {
  it.each([false, true])(
    "reads the resolved commit instead of defaultBranch, with Blob fallback=%s",
    async (fallback) => {
      const commitSha = "a".repeat(40);
      const fetchMock = vi.fn(async (url: string) =>
        url.startsWith("https://raw.")
          ? new Response(fallback ? "changed branch contents" : source)
          : body(source),
      );
      vi.stubGlobal("fetch", fetchMock);
      const result = await fetchSourceContext({
        username: "owner",
        repo: "repo",
        githubData: { ...repo(), commitSha },
        selectedPaths: ["src/main.ts"],
      });
      expect(result.sampling.stats).toMatchObject({
        readSuccessCount: 1,
        excerptCount: 1,
        fallbackAttemptCount: fallback ? 1 : 0,
        fallbackSuccessCount: fallback ? 1 : 0,
      });
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
        `https://raw.githubusercontent.com/owner/repo/${commitSha}/src/main.ts`,
        ...(fallback
          ? [
              `https://api.github.com/repos/owner/repo/git/blobs/${blobHash(source)}`,
            ]
          : []),
      ]);
    },
  );

  it("fetches only verified blobs and never follows symlinks, arbitrary paths or redirects", async () => {
    const fetchMock = vi.fn(async (_input: string, _init: RequestInit) =>
      body("export const main = 1;"),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: { ...repo(), isPrivate: true },
      githubPat: "private-caller-token",
      selectedPaths: ["src/main.ts", "src/symlink.ts", ".env"],
    });
    expect(result.paths).toEqual(["src/main.ts"]);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      `https://api.github.com/repos/owner/repo/git/blobs/${blobHash(source)}`,
    );
    expect(fetchMock.mock.calls[0]?.[1]).toMatchObject({
      redirect: "manual",
      cache: "no-store",
      headers: { Authorization: "Bearer private-caller-token" },
    });
  });
  it("rejects private reads without caller authorization before any fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await expect(
      fetchSourceContext({
        username: "owner",
        repo: "repo",
        githubData: { ...repo(), isPrivate: true },
        selectedPaths: ["src/main.ts"],
      }),
    ).rejects.toThrow("GitHub token");
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("degrades unavailable or binary source to an explicit coverage limit", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValueOnce(new Response(null, { status: 403 }))
        .mockResolvedValueOnce(new Response("\0binary")),
    );
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(["a.ts", "b.ts"]),
      selectedPaths: ["a.ts", "b.ts"],
    });
    expect(result.paths).toEqual([]);
    expect(result.unavailableCount).toBe(2);
    expect(result.text).toContain("No source excerpts");
  });
  it("bounds total excerpts and rejects an oversized streamed response", async () => {
    const paths = Array.from({ length: 12 }, (_, i) => `src/file${i}.ts`);
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("source\n".repeat(12000))),
    );
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(paths, "source\n".repeat(12000)),
      selectedPaths: paths,
    });
    expect(result.paths).toHaveLength(12);
    expect(result.text.length).toBeLessThanOrEqual(MAX_SOURCE_CHARACTERS);
    expect(result.text).toContain("gaps omitted");
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("x".repeat(MAX_SOURCE_FILE_BYTES + 1))),
    );
    const oversized = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(),
      selectedPaths: ["src/main.ts"],
    });
    expect(oversized.paths).toEqual([]);
  });
  it("propagates caller cancellation instead of silently falling back", async () => {
    const controller = new AbortController();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        controller.abort(new Error("cancelled"));
        throw controller.signal.reason;
      }),
    );
    await expect(
      fetchSourceContext({
        username: "owner",
        repo: "repo",
        githubData: repo(),
        selectedPaths: ["src/main.ts"],
        signal: controller.signal,
      }),
    ).rejects.toThrow("cancelled");
  });
  it("reads public sources without sending caller or server credentials", async () => {
    const fetchMock = vi.fn(
      async (_input: string, _init: RequestInit) => new Response(source),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: { ...repo(), usedPublicFallback: true },
      selectedPaths: ["src/main.ts"],
      githubPat: "expired-token",
    });
    expect(result.paths).toEqual(["src/main.ts"]);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://raw.githubusercontent.com/owner/repo/main/src/main.ts",
    );
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toBeUndefined();
    expect(fetchMock.mock.calls[0]?.[1]?.redirect).toBe("manual");
  });
  it("rejects changed or malformed public content instead of mixing file versions", async () => {
    for (const bytes of [
      new TextEncoder().encode("different branch content"),
      new Uint8Array([0xc3, 0x28]),
    ]) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => new Response(bytes)),
      );
      const result = await fetchSourceContext({
        username: "owner",
        repo: "repo",
        githubData: repo(),
        selectedPaths: ["src/main.ts"],
      });
      expect(result.paths).toEqual([]);
      expect(result.unavailableCount).toBe(1);
    }
  });
  it("encodes branch and file names on public content URLs", async () => {
    const fetchMock = vi.fn(async () => new Response(source));
    vi.stubGlobal("fetch", fetchMock);
    const path = "src/a file.ts";
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: { ...repo([path]), defaultBranch: "release/v2" },
      selectedPaths: [path],
    });
    expect(result.paths).toEqual([path]);
    expect(fetchMock).toHaveBeenCalledWith(
      "https://raw.githubusercontent.com/owner/repo/release%2Fv2/src/a%20file.ts",
      expect.objectContaining({ redirect: "manual" }),
    );
  });
  it("recovers immutable source after a branch move without leaking credentials to the CDN", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith("https://raw.")
        ? new Response("new branch content")
        : body(source),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(),
      selectedPaths: ["src/main.ts"],
    });
    expect(result.paths).toEqual(["src/main.ts"]);
    expect(result.text).toContain(source);
    expect(result.text).not.toContain("new branch content");
    expect(fetchMock).toHaveBeenCalledWith(
      `https://api.github.com/repos/owner/repo/git/blobs/${blobHash(source)}`,
      expect.objectContaining({
        redirect: "manual",
        headers: { Authorization: "Bearer public-server-token" },
      }),
    );
  });
  it("bounds recovery to twelve immutable blob requests without losing candidates", async () => {
    const fetchMock = vi.fn(async (url: string) =>
      url.startsWith("https://raw.") ? new Response("changed") : body(source),
    );
    vi.stubGlobal("fetch", fetchMock);
    const paths = Array.from({ length: 14 }, (_, i) => `file${i}.ts`);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(paths),
      selectedPaths: paths.slice(0, 12),
      referencePaths: paths.slice(12),
    });
    expect(result.paths).toHaveLength(12);
    expect(result.unavailableCount).toBe(0);
    expect(
      fetchMock.mock.calls.filter(([url]) => url.startsWith("https://api."))
        .length,
    ).toBe(12);
    expect(result.sampling.stats).toMatchObject({
      candidateCount: 14,
      readSuccessCount: 12,
      failedCount: 2,
      fallbackAttemptCount: 12,
    });
  });
});

describe("source sampling reliability and accounting", () => {
  const run = (paths = ["src/main.ts"], signal?: AbortSignal) =>
    fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repo(paths),
      selectedPaths: paths.slice(0, 12),
      ...(paths.length > 12 ? { referencePaths: paths.slice(12) } : {}),
      signal,
    });
  const checkCounts = (result: Awaited<ReturnType<typeof run>>) => {
    const s = result.sampling.stats;
    expect(s.candidateCount).toBe(s.scheduledCount + s.notAttemptedCount);
    expect(s.scheduledCount).toBe(s.readSuccessCount + s.failedCount);
    expect(s.excerptCount).toBe(result.paths.length);
    expect(s.readSuccessCount).toBe(result.readPaths?.length);
    expect(s.fallbackSuccessCount).toBeLessThanOrEqual(s.fallbackAttemptCount);
  };
  const hang = (_url: string, init: RequestInit) =>
    new Promise<Response>((_, reject) =>
      init.signal!.addEventListener(
        "abort",
        () => reject(init.signal!.reason),
        {
          once: true,
        },
      ),
    );
  it("counts direct Raw success separately from excerpts and HTTP attempts", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(source)),
    );
    const result = await run(
      Array.from({ length: 15 }, (_, i) => `src/${i}.ts`),
    );
    expect(result.sampling.stats).toMatchObject({
      candidateCount: 15,
      scheduledCount: 15,
      readSuccessCount: 15,
      excerptCount: 12,
      failedCount: 0,
      notAttemptedCount: 0,
      fallbackAttemptCount: 0,
    });
    checkCounts(result);
  });
  it.each([403, 404, 429, 500])(
    "recovers Raw HTTP %i once through a verified immutable Blob",
    async (status) => {
      const fetchMock = vi.fn(async (url: string) =>
        url.includes("raw.githubusercontent.com")
          ? new Response(null, { status })
          : body(source),
      );
      vi.stubGlobal("fetch", fetchMock);
      const result = await run();
      expect(result.paths).toEqual(["src/main.ts"]);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(result.sampling.files[0]).toMatchObject({
        outcome: "read",
        fallbackOutcome: "succeeded",
        attempts: [
          {
            stage: "raw",
            outcome: "failed",
            errorCode: "HTTP_ERROR",
            httpStatus: status,
          },
          { stage: "blob", outcome: "success" },
        ],
      });
      checkCounts(result);
    },
  );
  it("recovers a transport error without leaking arbitrary error text", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url.includes("raw."))
          throw new Error("secret-token-do-not-record", {
            cause: { code: "ENOTFOUND" },
          });
        return body(source);
      }),
    );
    const result = await run();
    expect(result.sampling.files[0]?.attempts[0]).toMatchObject({
      errorCode: "NETWORK_ERROR",
      networkCode: "ENOTFOUND",
    });
    expect(JSON.stringify(result.sampling)).not.toContain("secret-token");
    checkCounts(result);
  });
  it("times out one Raw request and reserves time for Blob recovery", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const fetchMock = vi.fn((url: string, init: RequestInit) =>
      url.includes("raw.") ? hang(url, init) : Promise.resolve(body(source)),
    );
    vi.stubGlobal("fetch", fetchMock);
    const pending = run();
    await vi.advanceTimersByTimeAsync(RAW_READ_TIMEOUT_MS - 1);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    const result = await pending;
    expect(result.sampling.stats.fallbackSuccessCount).toBe(1);
    expect(result.sampling.files[0]?.attempts[0]).toMatchObject({
      errorCode: "REQUEST_TIMEOUT",
      elapsedMs: RAW_READ_TIMEOUT_MS,
    });
    expect(vi.getTimerCount()).toBe(0);
    checkCounts(result);
  });
  it("keeps Hash checking after a changed Raw response and after Blob fallback", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("raw.") ? new Response("changed") : body("also changed"),
      ),
    );
    const result = await run();
    expect(result.sampling.stats.readSuccessCount).toBe(0);
    expect(result.sampling.files[0]?.attempts.map((a) => a.errorCode)).toEqual([
      "HASH_MISMATCH",
      "HASH_MISMATCH",
    ]);
    checkCounts(result);
  });
  it("records Blob failure and stops fan-out on API access/throttle denial", async () => {
    const fetchMock = vi.fn(
      async (url: string) =>
        new Response(null, { status: url.includes("raw.") ? 404 : 429 }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const result = await run(
      Array.from({ length: 20 }, (_, i) => `src/${i}.ts`),
    );
    expect(result.sampling.stats.fallbackAttemptCount).toBeLessThanOrEqual(6);
    expect(
      result.sampling.files.some((f) => f.fallbackOutcome === "limit_reached"),
    ).toBe(true);
    expect(result.sampling.stats.failedCount).toBe(20);
    checkCounts(result);
  });
  it.each([
    { bytes: Buffer.from([0, 1, 2]), code: "BINARY_CONTENT" },
    { bytes: Buffer.from([0xc3, 0x28]), code: "INVALID_UTF8" },
  ])(
    "never accepts unsafe $code content from Raw or Blob",
    async ({ bytes, code }) => {
      const data = repo();
      const sha = createHash("sha1")
        .update(`blob ${bytes.length}\0`)
        .update(bytes)
        .digest("hex");
      data.sourceBlobs = new Map([
        ["src/main.ts", { sha, size: bytes.length }],
      ]);
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) =>
          url.includes("raw.")
            ? new Response(bytes)
            : new Response(
                JSON.stringify({
                  encoding: "base64",
                  content: bytes.toString("base64"),
                  size: bytes.length,
                }),
              ),
        ),
      );
      const result = await fetchSourceContext({
        username: "owner",
        repo: "repo",
        githubData: data,
        selectedPaths: ["src/main.ts"],
      });
      expect(result.paths).toEqual([]);
      expect(
        result.sampling.files[0]?.attempts.every((a) => a.errorCode === code),
      ).toBe(true);
      checkCounts(result);
    },
  );
  it("preserves the shared budget and marks unstarted files not_attempted", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    vi.stubGlobal("fetch", vi.fn(hang));
    const pending = run(Array.from({ length: 40 }, (_, i) => `src/${i}.ts`));
    await vi.advanceTimersByTimeAsync(SOURCE_READ_BUDGET_MS);
    const result = await pending;
    const s = result.sampling.stats;
    expect(s.budgetExhausted).toBe(true);
    expect(s.notAttemptedCount).toBeGreaterThan(0);
    expect(s.readSuccessCount).toBe(0);
    expect(s.fallbackAttemptCount).toBeLessThanOrEqual(12);
    expect(
      result.sampling.files
        .filter((f) => f.outcome === "not_attempted")
        .every(
          (f) =>
            f.attempts.length === 0 &&
            f.notAttemptedReason === "budget_exhausted",
        ),
    ).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    checkCounts(result);
  });
  it("immediately propagates caller cancellation and never falls back", async () => {
    const controller = new AbortController();
    const fetchMock = vi.fn(hang);
    vi.stubGlobal("fetch", fetchMock);
    const pending = run(undefined, controller.signal);
    const check = expect(pending).rejects.toThrow("user cancelled");
    controller.abort(new Error("user cancelled"));
    await check;
    expect(fetchMock).toHaveBeenCalledOnce();
  });
  it("keeps displaced candidates read_limit when scheduled files exhaust the time budget", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "performance"] });
    const ranked = Array.from({ length: 40 }, (_, i) => `src/ranked${i}.ts`);
    const followed = Array.from(
      { length: 16 },
      (_, i) => `src/dependency${i}.ts`,
    );
    const entry = followed
      .map((_, i) => `import "./dependency${i}";`)
      .join("\n");
    const data = repo([...ranked, ...followed]);
    data.sourceBlobs = new Map(data.sourceBlobs).set(ranked[0]!, {
      sha: blobHash(entry),
      size: Buffer.byteLength(entry),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn((url: string, init: RequestInit) =>
        url.endsWith("/ranked0.ts")
          ? Promise.resolve(new Response(entry))
          : hang(url, init),
      ),
    );
    const pending = fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: data,
      selectedPaths: ranked.slice(0, 12),
      referencePaths: ranked.slice(12),
    });
    await vi.advanceTimersByTimeAsync(SOURCE_READ_BUDGET_MS);
    const result = await pending;
    expect(result.sampling.stats.budgetExhausted).toBe(true);
    // The 16 discovered dependencies take the second round's 16 slots.
    for (const path of ranked.slice(24))
      expect(
        result.sampling.files.find((file) => file.path === path),
      ).toMatchObject({
        outcome: "not_attempted",
        attempts: [],
        notAttemptedReason: "read_limit",
      });
    for (const path of followed)
      expect(
        result.sampling.files.find((file) => file.path === path),
      ).toMatchObject({
        outcome: "not_attempted",
        attempts: [],
        notAttemptedReason: "budget_exhausted",
      });
    expect(result.sampling.stats.candidateCount).toBe(56);
    checkCounts(result);
    expect(vi.getTimerCount()).toBe(0);
  });
  it("closes counts for mixed success, failure and missing metadata", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.includes("/good.ts")
          ? new Response(source)
          : new Response(null, { status: 404 }),
      ),
    );
    const data = repo(["good.ts", "bad.ts", "missing.ts"]);
    data.sourceBlobs = new Map(
      [...data.sourceBlobs!].filter(([p]) => p !== "missing.ts"),
    );
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: data,
      selectedPaths: ["good.ts", "bad.ts", "missing.ts"],
    });
    expect(result.sampling.stats).toMatchObject({
      candidateCount: 3,
      scheduledCount: 2,
      readSuccessCount: 1,
      excerptCount: 1,
      failedCount: 1,
      notAttemptedCount: 1,
    });
    expect(result.sampling.files[2]?.notAttemptedReason).toBe("missing_blob");
    checkCounts(result);
  });
});

describe("source index", () => {
  function repoWith(files: Record<string, string>): GithubData {
    const paths = Object.keys(files);
    return {
      defaultBranch: "main",
      fileTree: paths.join("\n"),
      readme: "",
      isPrivate: false,
      stargazerCount: 0,
      pathTypes: new Map(paths.map((path) => [path, "blob"])),
      sourceBlobs: new Map(
        paths.map((path) => [
          path,
          {
            sha: blobHash(files[path]!),
            size: Buffer.byteLength(files[path]!),
          },
        ]),
      ),
    };
  }
  function serve(files: Record<string, string>) {
    const fetchMock = vi.fn(async (url: string) => {
      const path = decodeURIComponent(
        url.replace("https://raw.githubusercontent.com/owner/repo/main/", ""),
      );
      return path in files
        ? new Response(files[path])
        : new Response(null, { status: 404 });
    });
    vi.stubGlobal("fetch", fetchMock);
    return fetchMock;
  }

  it("lists what each file read imports, what was read without an excerpt, and what was never opened", async () => {
    const files = {
      "src/main.ts": 'import { run } from "./engine";\nrun();',
      "src/engine.ts":
        'import { save } from "./store";\nexport const run = () => save();',
      "src/store.ts": "export const save = () => 1;",
      "src/unused.ts": "export const x = 1;",
    };
    const fetchMock = serve(files);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repoWith(files),
      selectedPaths: ["src/main.ts"],
      referencePaths: ["src/unused.ts"],
      listedPaths: ["src/later.ts"],
    });
    // src/engine.ts was never ranked: it was read because src/main.ts
    // imports it. One hop only: src/store.ts is listed, not read.
    expect(result.readPaths).toEqual([
      "src/main.ts",
      "src/unused.ts",
      "src/engine.ts",
    ]);
    expect(result.references).toEqual({
      "src/main.ts": ["src/engine.ts"],
      "src/unused.ts": [],
      "src/engine.ts": ["src/store.ts"],
    });
    // One excerpt slot: the file something else uses wins it.
    expect(result.paths).toEqual(["src/engine.ts"]);
    expect(result.text.startsWith("SOURCE INDEX")).toBe(true);
    expect(result.text).toContain("END SOURCE INDEX");
    expect(result.text).toContain(
      "src/main.ts (0.1 KB, read) -> src/engine.ts",
    );
    expect(result.text).toContain(
      "src/engine.ts (0.1 KB, excerpt) -> src/store.ts",
    );
    expect(result.text).toContain('FILE "src/engine.ts"');
    expect(result.text).toContain("src/unused.ts (0.1 KB, read) -> none found");
    expect(result.text).toContain("src/store.ts (0.1 KB, not read)");
    // Listed paths must exist in the tree.
    expect(result.text).not.toContain("src/later.ts");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("excerpts the files others connect through before a stray script", async () => {
    const files = {
      "tools/script/Program.cs": "class Script { }",
      "Program.cs":
        "var bridge = new TelegramBridge(); var s = new SessionStore();",
      "TelegramBridge.cs": "class TelegramBridge { SessionStore store; }",
      "SessionStore.cs": "class SessionStore { }",
    };
    serve(files);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repoWith(files),
      selectedPaths: ["tools/script/Program.cs", "Program.cs"],
      referencePaths: ["TelegramBridge.cs", "SessionStore.cs"],
    });
    expect(result.paths).toHaveLength(2);
    expect(result.paths).not.toContain("tools/script/Program.cs");
    expect(result.text).toContain(
      "tools/script/Program.cs (0.1 KB, read) -> none found",
    );
  });

  it("reads only the chosen files when a caller asks for no references", async () => {
    const files = {
      "src/main.ts": 'import "./engine";',
      "src/engine.ts": "export {};",
    };
    const fetchMock = serve(files);
    const result = await fetchSourceContext({
      username: "owner",
      repo: "repo",
      githubData: repoWith(files),
      selectedPaths: ["src/main.ts"],
    });
    expect(result.readPaths).toEqual(["src/main.ts"]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("keeps the index within its budget, sorted by path", () => {
    const index = formatSourceIndex(
      Array.from({ length: 400 }, (_, number) => ({
        path: `src/module_${String(number).padStart(3, "0")}.ts`,
        size: 1200,
        status: "read" as const,
        references: ["src/a.ts", "src/b.ts"],
      })),
      2_000,
    );
    expect(index.length).toBeLessThanOrEqual(2_000);
    const lines = index.split("\n").slice(2, -1);
    expect(lines.length).toBeGreaterThan(3);
    expect([...lines].sort()).toEqual(lines);
    expect(formatSourceIndex([])).toBe("");
  });
});
