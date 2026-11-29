import { createHash } from "node:crypto";
import { mockSources } from "~/features/codeatlas/mock-graph";
import type { CodeEvidence } from "~/features/codeatlas/agent";
import { readBlob, readPublicSource } from "~/server/generate/source-context";
import { githubCommitShaSchema } from "~/features/diagram/github-commit";

export class ToolError extends Error {
  constructor(public code: string) {
    super(code);
  }
}
export function safeSourcePath(path: string): string {
  if (
    !path ||
    path.length > 512 ||
    /[\\:%\u0000-\u001f\u007f]/u.test(path) ||
    path.split("/").some((p) => !p || p === "." || p === "..") ||
    /(?:^|\/)(?:\.env(?:[./]|$)|\.(?:git|ssh|aws|azure|kube)(?:\/|$)|\.(?:npmrc|netrc|pypirc|git-credentials)$|id_(?:rsa|ed25519)|credentials?(?:[./_-]|$)|secrets?(?:[./_-]|$))/i.test(
      path,
    ) ||
    /\.(?:pem|key|p12|pfx|keystore)$/i.test(path)
  )
    throw new ToolError("PATH_DENIED");
  return path;
}

// Literal credentials are rejected, rather than sending redacted but falsely
// attributed source snippets to the model. No local filesystem is accessed.
export function assertPublicText(text: string) {
  if (
    /-----BEGIN (?:[A-Z ]*PRIVATE KEY|OPENSSH PRIVATE KEY)-----|(?:sk-[a-zA-Z0-9_-]{16,}|gh[pousr]_[a-zA-Z0-9]{20,}|github_pat_[a-zA-Z0-9_]{20,}|AKIA[A-Z0-9]{16})/.test(
      text,
    ) ||
    /(?:api[_-]?key|access[_-]?token|password|secret)\s*[:=]\s*["'][^"'\r\n]{8,}["']/i.test(
      text,
    )
  )
    throw new ToolError("SENSITIVE_CONTENT");
}
export async function boundedText(
  response: Response,
  max: number,
): Promise<string> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new ToolError(
      response.status === 404
        ? "NOT_FOUND"
        : response.status === 403 || response.status === 429
          ? "UPSTREAM_RATE_LIMITED"
          : "UPSTREAM_UNAVAILABLE",
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new ToolError("EMPTY_RESPONSE");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > max) {
        await reader.cancel();
        throw new ToolError("FILE_TOO_LARGE");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder("utf-8", { fatal: true }).decode(
    Buffer.concat(chunks),
  );
}
type Entry = { sha: string; size: number };
export class AgentRepository {
  readonly files = new Map<string, Entry>();
  private readonly bodies = new Map<string, string>();
  private reads = 0;
  commit: string | null = null;
  treeComplete = true;
  constructor(
    readonly mode: "demo" | "real",
    readonly owner: string,
    readonly repo: string,
    private readonly fetcher: typeof fetch = fetch,
  ) {}
  async initialize(signal: AbortSignal, requestedCommitSha?: string) {
    if (
      requestedCommitSha !== undefined &&
      (!githubCommitShaSchema.safeParse(requestedCommitSha).success ||
        this.mode === "demo")
    )
      throw new ToolError("INVALID_COMMIT");
    if (this.mode === "demo") {
      for (const path of Object.keys(mockSources))
        this.files.set(path, {
          sha: "demo",
          size: Buffer.byteLength(mockSources[path]!),
        });
      return;
    }
    const base = `https://api.github.com/repos/${encodeURIComponent(this.owner)}/${encodeURIComponent(this.repo)}`;
    const json = async (url: string) =>
      JSON.parse(
        await boundedText(
          await this.fetcher(url, {
            signal,
            redirect: "error",
            cache: "no-store",
            headers: {
              Accept: "application/vnd.github+json",
              "User-Agent": "CodeAtlas",
            },
          }),
          4_000_000,
        ),
      ) as Record<string, unknown>;
    // Public-only, deliberately no ambient GitHub server token or cookie.
    const metadata = await json(base);
    if (metadata.private !== false)
      throw new ToolError("PUBLIC_REPOSITORY_REQUIRED");
    const commit = await json(
      `${base}/commits/${encodeURIComponent(requestedCommitSha?.toLowerCase() ?? String(metadata.default_branch))}`,
    ).catch((error: unknown) => {
      if (error instanceof ToolError && error.code === "NOT_FOUND")
        throw new ToolError("COMMIT_NOT_FOUND");
      throw error;
    });
    const resolved = githubCommitShaSchema.safeParse(commit.sha);
    if (
      !resolved.success ||
      (requestedCommitSha && resolved.data !== requestedCommitSha.toLowerCase())
    )
      throw new ToolError("INVALID_COMMIT");
    this.commit = resolved.data;
    const tree = await json(`${base}/git/trees/${this.commit}?recursive=1`);
    const entries = Array.isArray(tree.tree) ? tree.tree : [];
    this.treeComplete = !tree.truncated && entries.length <= 5000;
    for (const raw of entries.slice(0, 5000)) {
      const e = raw as Record<string, unknown>;
      if (
        e.type !== "blob" ||
        !["100644", "100755"].includes(String(e.mode)) ||
        typeof e.path !== "string" ||
        typeof e.sha !== "string" ||
        !/^[a-f0-9]{40}$/.test(e.sha) ||
        typeof e.size !== "number" ||
        e.size < 0
      )
        continue;
      try {
        safeSourcePath(e.path);
      } catch {
        continue;
      }
      this.files.set(e.path, { sha: e.sha, size: e.size });
    }
  }
  async read(path: string, signal: AbortSignal): Promise<string> {
    safeSourcePath(path);
    const entry = this.files.get(path);
    if (!entry) throw new ToolError("NOT_FOUND_OR_UNSUPPORTED_ENTRY");
    if (entry.size > 150_000) throw new ToolError("FILE_TOO_LARGE");
    const cached = this.bodies.get(path);
    if (cached !== undefined) return cached;
    if (++this.reads > 24) throw new ToolError("SOURCE_READ_BUDGET");
    let text: string;
    if (this.mode === "demo") text = mockSources[path]!;
    else {
      // Reuse GitDiagram's bounded UTF-8, binary and Git Blob integrity checks.
      let result;
      try {
        result = await readPublicSource({
          username: this.owner,
          repo: this.repo,
          branch: this.commit!,
          path,
          blob: entry,
          signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        });
      } catch {
        signal.throwIfAborted();
        result = null;
      }
      if (!result || result === "changed") {
        // One immutable Blob API fallback inside the tool's remaining budget.
        // Public-only, no ambient credentials and no redirects.
        try {
          result = await readBlob({
            username: this.owner,
            repo: this.repo,
            path,
            blob: entry,
            headers: {
              Accept: "application/vnd.github+json",
              "User-Agent": "CodeAtlas",
            },
            signal: AbortSignal.any([signal, AbortSignal.timeout(8000)]),
          });
        } catch {
          signal.throwIfAborted();
          throw new ToolError("SOURCE_UNAVAILABLE_OR_INTEGRITY");
        }
      }
      if (!result) throw new ToolError("SOURCE_UNAVAILABLE_OR_INTEGRITY");
      text = result.text;
    }
    assertPublicText(text);
    this.bodies.set(path, text);
    return text;
  }
  async excerpt(
    path: string,
    start: number,
    end: number,
    signal: AbortSignal,
  ): Promise<CodeEvidence> {
    if (end < start || end - start >= 120) throw new ToolError("RANGE_INVALID");
    const lines = (await this.read(path, signal)).split(/\r?\n/);
    if (start > lines.length) throw new ToolError("RANGE_INVALID");
    const selected: string[] = [];
    let chars = 0;
    for (const line of lines.slice(start - 1, Math.min(end, lines.length))) {
      if (chars + line.length + 1 > 6000) break;
      selected.push(line);
      chars += line.length + 1;
    }
    if (!selected.length) throw new ToolError("LINE_TOO_LONG");
    const actualEnd = start + selected.length - 1;
    const snippet = selected.join("\n");
    const id = createHash("sha256")
      .update(
        JSON.stringify([
          this.owner,
          this.repo,
          this.commit,
          path,
          start,
          actualEnd,
          snippet,
        ]),
      )
      .digest("hex")
      .slice(0, 24);
    return {
      id,
      filePath: path,
      startLine: start,
      endLine: actualEnd,
      snippet,
      source: this.mode === "demo" ? "demo" : "repository",
      commitSha: this.commit,
      blobSha: this.mode === "real" ? this.files.get(path)!.sha : null,
      url: this.commit
        ? `https://github.com/${this.owner}/${this.repo}/blob/${this.commit}/${path.split("/").map(encodeURIComponent).join("/")}#L${start}-L${actualEnd}`
        : null,
    };
  }
}
