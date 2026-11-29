import { createHash } from "node:crypto";
import type {
  SourceReadAttempt,
  SourceReadFailureCode,
  SourceSamplingFile,
  SourceSamplingReport,
} from "~/features/diagram/source-sampling";
import { excerptSource } from "./source-excerpt";
import { getGitHubApiHeaders } from "../github-auth";
import type { GithubData, SourceBlob } from "./github";
import {
  MAX_REFERENCE_FILES,
  MAX_SOURCE_CHARACTERS,
  MAX_SOURCE_FILE_BYTES,
  MAX_SOURCE_FILES,
  isArchitectureSource,
  isManifestPath,
} from "./repository-context";
import { createReferenceResolver } from "./source-references";

interface SourceExcerpt {
  path: string;
  text: string;
  truncated: boolean;
}
export interface SourceContext {
  text: string;
  /** Files excerpted for the model. */
  paths: string[];
  /** Every file read in full: the excerpted ones and the reference-only ones. */
  readPaths?: string[];
  /** For each file read, the repository files it imports or names. */
  references?: Record<string, string[]>;
  unavailableCount: number;
  sampling: SourceSamplingReport;
}

// Parallel reads; the CDN serves public files without spending API quota.
const READ_CONCURRENCY = 6;
export const SOURCE_READ_BUDGET_MS = 12_000;
export const RAW_READ_TIMEOUT_MS = 1_500;
export const BLOB_READ_TIMEOUT_MS = 2_000;
const MAX_BLOB_FALLBACKS = 12;
// Ranked files read in the first round beside the excerpt picks; the rest of
// the reference budget follows what those files import.
const FIRST_ROUND_REFERENCE_FILES = 12;
// The index is carved out of the excerpt budget, so the prompt does not grow.
const MAX_SOURCE_INDEX_CHARACTERS = 9_000;
const MAX_REFERENCES_SHOWN = 16;
const MAX_CORE_MODULES = 16;
// Widely imported for their declarations, not their behavior.
const SUPPORTING_FILE =
  /(?:^|\/)(?:types?|index|mod|__init__|constants?|utils?|helpers?|errors?|[^/]*Error)\.[^/]+$|\.d\.ts$/i;

class SourceReadError extends Error {
  constructor(
    readonly code: SourceReadFailureCode,
    readonly httpStatus?: number,
  ) {
    super(code);
  }
}

function decodeSource(bytes: Buffer): string {
  if (bytes.includes(0)) throw new SourceReadError("BINARY_CONTENT");
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new SourceReadError("INVALID_UTF8");
  }
}

/** A file that mostly re-exports or declares other modules. */
function isReexportBarrel(text: string): boolean {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !/^(?:\/\/|#|\*|\/\*)/.test(line));
  if (!lines.length) return true;
  const declarations = lines.filter((line) =>
    /^(?:export\s+(?:\*|\{[^}]*\}|type\s+\{[^}]*\})\s+from\s|export\s+\*\s+as\s|(?:pub(?:\([^)]*\))?\s+)?(?:mod|use)\s|from\s+\.\S*\s+import\s)/.test(
      line,
    ),
  ).length;
  return declarations / lines.length >= 0.6;
}

type IndexEntry = {
  path: string;
  size?: number;
  status: "excerpt" | "read" | "not read";
  references?: string[];
};

function formatSize(size: number | undefined): string {
  if (size === undefined) return "";
  return size < 10_000
    ? `${Math.max(0.1, Math.round(size / 100) / 10)} KB, `
    : `${Math.round(size / 1000)} KB, `;
}

/**
 * A compact map of the files that matter most: which were excerpted, which
 * were read only for their references, and which exist but were not read. It
 * tells the model which core modules exist (so they are not dropped) and which
 * connections GitDiagram actually saw in the code (so edges can be cited).
 */
export function formatSourceIndex(
  entries: IndexEntry[],
  budget = MAX_SOURCE_INDEX_CHARACTERS,
  core: string[] = [],
): string {
  if (!entries.length) return "";
  const header = [
    "SOURCE INDEX (computed by GitDiagram from the repository files, not written by a model)",
    'Each line: path (size, how it was used) -> repository files it imports or names anywhere in its full text, including parts not excerpted below. "excerpt": excerpted below. "read": read in full, not excerpted. "not read": never opened, so its contents and connections are unknown. Lists miss dynamic, HTTP, event and configuration wiring.',
    ...(core.length
      ? [
          `CORE MODULES (the largest and most used files; give each a node, alone or as part of its subsystem's node): ${core.join(", ")}`,
        ]
      : []),
  ].join("\n");
  const footer = "END SOURCE INDEX";
  const lines: Array<{ path: string; line: string }> = [];
  let characters = header.length + footer.length + 2;
  for (const entry of entries) {
    let line = `${entry.path} (${formatSize(entry.size)}${entry.status})`;
    if (entry.references) {
      const shown = entry.references.slice(0, MAX_REFERENCES_SHOWN);
      const more = entry.references.length - shown.length;
      line += shown.length
        ? ` -> ${shown.join(", ")}${more > 0 ? `, +${more} more` : ""}`
        : " -> none found";
    }
    if (characters + line.length + 1 > budget) continue;
    lines.push({ path: entry.path, line });
    characters += line.length + 1;
  }
  lines.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  return [header, ...lines.map((entry) => entry.line), footer].join("\n");
}

// Source reads never follow a redirect: `redirect: "manual"` hands a 3xx back
// as a response that is not `ok`, which every read treats as "no file".
// (`redirect: "error"` meant the same on Node, but Cloudflare Workers rejects
// that option with a TypeError: every diagram made there read no source files
// at all until this was changed.)
async function readBoundedBytes(
  response: Response,
  limit: number,
): Promise<Buffer> {
  if (!response.ok) {
    await response.body?.cancel();
    throw new SourceReadError("HTTP_ERROR", response.status);
  }
  if (!response.body) throw new SourceReadError("EMPTY_BODY");
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      size += chunk.value.byteLength;
      if (size > limit) {
        await reader.cancel();
        throw new SourceReadError("FILE_TOO_LARGE");
      }
      chunks.push(chunk.value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks);
}

function matchesBlob(bytes: Buffer, sha: string): boolean {
  return (
    createHash(sha.length === 64 ? "sha256" : "sha1")
      .update(`blob ${bytes.length}\0`)
      .update(bytes)
      .digest("hex") === sha
  );
}

export async function readBlob(params: {
  username: string;
  repo: string;
  path: string;
  blob: SourceBlob;
  headers: HeadersInit;
  signal: AbortSignal;
}): Promise<SourceExcerpt | null> {
  const response = await fetch(
    `https://api.github.com/repos/${encodeURIComponent(params.username)}/${encodeURIComponent(params.repo)}/git/blobs/${params.blob.sha}`,
    {
      headers: params.headers,
      signal: params.signal,
      cache: "no-store",
      redirect: "manual",
    },
  );
  const bytes = await readBoundedBytes(response, MAX_SOURCE_FILE_BYTES * 2);
  let data: {
    encoding?: string;
    content?: string;
    size?: number;
  };
  try {
    data = JSON.parse(bytes.toString("utf8"));
    if (!data || typeof data !== "object") throw new Error();
  } catch {
    throw new SourceReadError("INVALID_BLOB");
  }
  if (
    data.encoding !== "base64" ||
    typeof data.content !== "string" ||
    (data.size ?? 0) > MAX_SOURCE_FILE_BYTES
  )
    throw new SourceReadError("INVALID_BLOB");
  const sourceBytes = Buffer.from(data.content, "base64");
  if (sourceBytes.length > MAX_SOURCE_FILE_BYTES)
    throw new SourceReadError("FILE_TOO_LARGE");
  if (!matchesBlob(sourceBytes, params.blob.sha))
    throw new SourceReadError("HASH_MISMATCH");
  const text = decodeSource(sourceBytes);
  return { path: params.path, text, truncated: false };
}

// Public content delivery avoids spending REST quota on each source file.
// Verify the Git blob hash so a branch move cannot mix tree and file versions.
// No credentials are sent to this host; private repositories stay on the API.
export async function readPublicSource(params: {
  username: string;
  repo: string;
  branch: string;
  path: string;
  blob: SourceBlob;
  signal: AbortSignal;
}): Promise<SourceExcerpt | "changed" | null> {
  const url = `https://raw.githubusercontent.com/${encodeURIComponent(params.username)}/${encodeURIComponent(params.repo)}/${encodeURIComponent(params.branch)}/${params.path.split("/").map(encodeURIComponent).join("/")}`;
  const response = await fetch(url, {
    signal: params.signal,
    cache: "no-store",
    redirect: "manual",
  });
  const bytes = await readBoundedBytes(response, MAX_SOURCE_FILE_BYTES);
  if (bytes.includes(0)) throw new SourceReadError("BINARY_CONTENT");
  if (!matchesBlob(bytes, params.blob.sha)) return "changed";
  return {
    path: params.path,
    text: decodeSource(bytes),
    truncated: false,
  };
}

export async function fetchSourceContext(params: {
  username: string;
  repo: string;
  githubData: GithubData;
  selectedPaths: string[];
  /** Read in full only for the source index's reference lists. */
  referencePaths?: string[];
  /** Listed in the source index by name and size, never read. */
  listedPaths?: string[];
  githubPat?: string;
  signal?: AbortSignal;
}): Promise<SourceContext> {
  params.signal?.throwIfAborted();
  if (params.githubData.isPrivate && !params.githubPat?.trim())
    throw new Error(
      "A GitHub token is required to analyze a private repository.",
    );
  const excerptTarget = [...new Set(params.selectedPaths)]
    .filter(isArchitectureSource)
    .slice(0, MAX_SOURCE_FILES);
  // The ranked reading list: the files picked for excerpts, then the next
  // ranked ones. Callers that pass no reference paths read only their picks.
  const ranked = [...excerptTarget];
  const rankedSet = new Set(ranked);
  for (const path of params.referencePaths ?? []) {
    if (ranked.length >= MAX_SOURCE_FILES + MAX_REFERENCE_FILES) break;
    if (!isArchitectureSource(path) || rankedSet.has(path)) continue;
    ranked.push(path);
    rankedSet.add(path);
  }
  const readBudget = params.referencePaths
    ? MAX_SOURCE_FILES + MAX_REFERENCE_FILES
    : ranked.length;
  // Reserve one Blob window before scheduling another Raw request. The shared
  // deadline is independent of caller cancellation and is never extended.
  const deadlineController = new AbortController();
  const expiresAt = performance.now() + SOURCE_READ_BUDGET_MS;
  const deadlineTimer = setTimeout(
    () => deadlineController.abort(),
    SOURCE_READ_BUDGET_MS,
  );
  const deadline = deadlineController.signal;
  const signal = params.signal
    ? AbortSignal.any([params.signal, deadline])
    : deadline;
  const texts = new Map<string, string>();
  const files = new Map<string, SourceSamplingFile>();
  const addCandidate = (path: string) => {
    if (!files.has(path))
      files.set(path, {
        path,
        outcome: "not_attempted",
        attempts: [],
        elapsedMs: 0,
        fallbackOutcome: "not_needed",
        notAttemptedReason: "read_limit",
      });
  };
  ranked.forEach(addCandidate);
  let fallbackAttemptCount = 0;
  let fallbackSuccessCount = 0;
  let fallbackThrottled = false;
  let budgetExhausted = false;
  const remainingMs = () => Math.max(0, expiresAt - performance.now());
  // Enforce cancellation even when a mocked/uncooperative transport ignores it.
  const abortable = <T>(operation: Promise<T>, attemptSignal: AbortSignal) =>
    new Promise<T>((resolve, reject) => {
      const abort = () => {
        attemptSignal.removeEventListener("abort", abort);
        reject(attemptSignal.reason);
      };
      attemptSignal.addEventListener("abort", abort, { once: true });
      if (attemptSignal.aborted) abort();
      operation
        .then(resolve, reject)
        .finally(() => attemptSignal.removeEventListener("abort", abort));
    });
  const attempt = async (
    file: SourceSamplingFile,
    stage: "raw" | "blob",
    timeoutMs: number,
    run: (signal: AbortSignal) => Promise<SourceExcerpt | "changed" | null>,
  ) => {
    const started = performance.now();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const attemptSignal = AbortSignal.any([signal, controller.signal]);
    const record: SourceReadAttempt = {
      stage,
      outcome: "failed",
      elapsedMs: 0,
    };
    file.attempts.push(record);
    try {
      const result = await abortable(run(attemptSignal), attemptSignal);
      params.signal?.throwIfAborted();
      attemptSignal.throwIfAborted();
      if (result === "changed") throw new SourceReadError("HASH_MISMATCH");
      if (!result) throw new SourceReadError("EMPTY_BODY");
      record.outcome = "success";
      return result;
    } catch (error) {
      params.signal?.throwIfAborted();
      record.errorCode =
        deadline.aborted || remainingMs() <= 0
          ? "BUDGET_EXHAUSTED"
          : controller.signal.aborted
            ? "REQUEST_TIMEOUT"
            : error instanceof SourceReadError
              ? error.code
              : "NETWORK_ERROR";
      if (error instanceof SourceReadError)
        record.httpStatus = error.httpStatus;
      const cause = (error as { cause?: { code?: unknown } } | null)?.cause;
      if (
        typeof cause?.code === "string" &&
        [
          "ENOTFOUND",
          "EAI_AGAIN",
          "ECONNRESET",
          "ECONNREFUSED",
          "ETIMEDOUT",
          "UND_ERR_CONNECT_TIMEOUT",
          "CERT_HAS_EXPIRED",
          "UNABLE_TO_VERIFY_LEAF_SIGNATURE",
        ].includes(cause.code)
      )
        record.networkCode = cause.code;
      return null;
    } finally {
      record.elapsedMs = Math.round(performance.now() - started);
      clearTimeout(timer);
    }
  };
  const blobRead = async (
    path: string,
    blob: SourceBlob,
    attemptSignal: AbortSignal,
  ) => {
    const headers = await getGitHubApiHeaders({
      githubPat: params.githubData.usedPublicFallback
        ? undefined
        : params.githubPat,
    });
    attemptSignal.throwIfAborted();
    return readBlob({
      ...params,
      path,
      blob,
      signal: attemptSignal,
      headers,
    });
  };
  const readAll = async (paths: string[]) => {
    let next = 0;
    await Promise.all(
      Array.from({ length: READ_CONCURRENCY }, async () => {
        while (next < paths.length) {
          params.signal?.throwIfAborted();
          if (signal.aborted || remainingMs() <= BLOB_READ_TIMEOUT_MS) {
            budgetExhausted = true;
            break;
          }
          const path = paths[next++]!;
          addCandidate(path);
          const file = files.get(path)!;
          // Dependency following must not re-read failed/successful candidates.
          if (file.outcome !== "not_attempted" || file.attempts.length)
            continue;
          const blob = params.githubData.sourceBlobs?.get(path);
          if (
            !blob ||
            blob.size > MAX_SOURCE_FILE_BYTES ||
            !/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(blob.sha)
          ) {
            file.notAttemptedReason = !blob
              ? "missing_blob"
              : blob.size > MAX_SOURCE_FILE_BYTES
                ? "file_too_large"
                : "invalid_blob";
            continue;
          }
          const started = performance.now();
          delete file.notAttemptedReason;
          file.outcome = "failed";
          let source = params.githubData.isPrivate
            ? await attempt(file, "blob", BLOB_READ_TIMEOUT_MS, (s) =>
                blobRead(path, blob, s),
              )
            : await attempt(
                file,
                "raw",
                Math.min(
                  RAW_READ_TIMEOUT_MS,
                  remainingMs() - BLOB_READ_TIMEOUT_MS,
                ),
                (s) =>
                  readPublicSource({
                    ...params,
                    branch:
                      params.githubData.commitSha ??
                      params.githubData.defaultBranch,
                    path,
                    blob,
                    signal: s,
                  }),
              );
          params.signal?.throwIfAborted();
          if (!source && !params.githubData.isPrivate) {
            if (signal.aborted || remainingMs() <= 0) {
              file.fallbackOutcome = "budget_exhausted";
              budgetExhausted = true;
            } else if (
              fallbackThrottled ||
              fallbackAttemptCount >= MAX_BLOB_FALLBACKS
            ) {
              file.fallbackOutcome = "limit_reached";
            } else {
              fallbackAttemptCount++;
              source = await attempt(
                file,
                "blob",
                Math.min(BLOB_READ_TIMEOUT_MS, remainingMs()),
                (s) => blobRead(path, blob, s),
              );
              file.fallbackOutcome = source ? "succeeded" : "failed";
              if (source) fallbackSuccessCount++;
              // Do not fan out further API calls after access/throttle denial.
              const status = file.attempts.at(-1)?.httpStatus;
              if (status === 401 || status === 403 || status === 429)
                fallbackThrottled = true;
            }
          }
          params.signal?.throwIfAborted();
          if (source) {
            texts.set(path, source.text);
            file.outcome = "read";
          }
          file.elapsedMs = Math.round(performance.now() - started);
        }
      }),
    );
  };
  const resolveReferences = createReferenceResolver(
    params.githubData.pathTypes,
  );
  const references: Record<string, string[]> = {};
  const indexReferences = () => {
    for (const [path, text] of texts)
      references[path] ??= resolveReferences(path, text);
  };
  // First the excerpt picks and the best-ranked others; then the files what
  // was read depends on most, which name-based ranking cannot know about.
  const firstRound = ranked.slice(
    0,
    Math.min(readBudget, MAX_SOURCE_FILES + FIRST_ROUND_REFERENCE_FILES),
  );
  // Clear the shared timer on cancellation as well as normal completion.
  try {
    await readAll(firstRound);
    params.signal?.throwIfAborted();
    indexReferences();
  } catch (error) {
    clearTimeout(deadlineTimer);
    throw error;
  }
  const position = new Map(ranked.map((path, index) => [path, index]));
  const dependedOn = new Map<string, number>();
  for (const list of Object.values(references))
    for (const path of list)
      if (
        !texts.has(path) &&
        params.githubData.pathTypes.get(path) === "blob" &&
        isArchitectureSource(path)
      )
        dependedOn.set(path, (dependedOn.get(path) ?? 0) + 1);
  const followed = [...dependedOn]
    .sort(
      ([a, aCount], [b, bCount]) =>
        bCount - aCount ||
        (position.get(a) ?? Infinity) - (position.get(b) ?? Infinity) ||
        (a < b ? -1 : a > b ? 1 : 0),
    )
    .map(([path]) => path);
  const secondRound = [
    ...new Set([...followed, ...ranked.slice(firstRound.length)]),
  ]
    .filter((path) => !firstRound.includes(path))
    .slice(0, Math.max(0, readBudget - firstRound.length));
  secondRound.forEach(addCandidate);
  try {
    if (secondRound.length && !signal.aborted) {
      await readAll(secondRound);
      params.signal?.throwIfAborted();
      indexReferences();
    }
  } finally {
    clearTimeout(deadlineTimer);
  }
  budgetExhausted ||= deadline.aborted;
  if (budgetExhausted)
    for (const path of [...firstRound, ...secondRound]) {
      const file = files.get(path)!;
      if (file.notAttemptedReason === "read_limit")
        file.notAttemptedReason = "budget_exhausted";
    }
  const readOrder = [...firstRound, ...secondRound].filter((path) =>
    texts.has(path),
  );
  const readSet = new Set(readOrder);
  // Excerpt the files the others connect through. A file that neither uses
  // nor is used by anything read (a stray script) gives up its excerpt,
  // unless nothing read is connected at all (a language without resolvable
  // references) or it is the manifest.
  const usedBy = new Map<string, number>();
  for (const path of readOrder)
    for (const target of references[path] ?? [])
      if (readSet.has(target) && target !== path)
        usedBy.set(target, (usedBy.get(target) ?? 0) + 1);
  const degree = (path: string) =>
    Math.min(8, usedBy.get(path) ?? 0) * 4 +
    Math.min(8, references[path]?.length ?? 0);
  const connected = readOrder.some((path) => degree(path) > 0);
  // Name-based rank still matters, but a file many others use outranks one
  // picked for its name (a crawled file ranks last by name).
  const priority = (path: string) =>
    -0.4 * (position.get(path) ?? ranked.length) +
    degree(path) -
    (connected && !degree(path) && !isManifestPath(path) ? 15 : 0);
  const excerptSet = new Set(
    [...readOrder]
      .sort((a, b) => priority(b) - priority(a))
      .slice(0, excerptTarget.length),
  );
  const available: SourceExcerpt[] = readOrder
    .filter((path) => excerptSet.has(path))
    .map((path) => ({ path, text: texts.get(path)!, truncated: false }));
  const size = (path: string) => params.githubData.sourceBlobs?.get(path)?.size;
  // A short checklist of core modules: files others use, or large ones,
  // excluding strays and the manifest. A model given only "cover the main
  // modules" drops small but real ones (a proxy's URL canonicalizer).
  const usedUnread = new Map<string, number>();
  for (const path of readOrder)
    for (const target of references[path] ?? [])
      if (
        !readSet.has(target) &&
        params.githubData.pathTypes.get(target) === "blob" &&
        isArchitectureSource(target)
      )
        usedUnread.set(target, (usedUnread.get(target) ?? 0) + 1);
  const coreScore = (path: string) =>
    3 *
      Math.min(
        4,
        (readSet.has(path) ? usedBy.get(path) : usedUnread.get(path)) ?? 0,
      ) +
    Math.min(6, Math.log2(1 + (size(path) ?? 0) / 1000));
  const core = [...readOrder, ...usedUnread.keys()]
    .filter(
      (path) =>
        !isManifestPath(path) &&
        !SUPPORTING_FILE.test(path) &&
        !(texts.has(path) && isReexportBarrel(texts.get(path)!)) &&
        !(connected && readSet.has(path) && !degree(path)),
    )
    .map((path) => ({ path, score: coreScore(path) }))
    .filter((entry) => entry.score >= 3)
    .sort(
      (a, b) =>
        b.score - a.score || (a.path < b.path ? -1 : a.path > b.path ? 1 : 0),
    )
    .slice(0, MAX_CORE_MODULES)
    .map((entry) => entry.path)
    .sort();
  const index = formatSourceIndex(
    [
      ...readOrder.map((path) => ({
        path,
        size: size(path),
        status: excerptSet.has(path) ? ("excerpt" as const) : ("read" as const),
        references: references[path],
      })),
      // Unread files that read ones depend on are core modules too.
      ...[
        ...new Set([
          ...ranked,
          ...followed,
          ...readOrder.flatMap((path) => references[path] ?? []),
          ...(params.listedPaths ?? []),
        ]),
      ]
        .filter(
          (path) =>
            !readSet.has(path) &&
            params.githubData.pathTypes.get(path) === "blob" &&
            isArchitectureSource(path),
        )
        .map((path) => ({
          path,
          size: size(path),
          status: "not read" as const,
        })),
    ],
    MAX_SOURCE_INDEX_CHARACTERS,
    core,
  );
  // Fair excerpts preserve coverage of every selected subsystem, not just the
  // first long file. Clearly mark omitted bodies; absence never proves no edge.
  const limits = available.map(() => 0);
  let remaining = MAX_SOURCE_CHARACTERS - 4000 - index.length;
  let pending = available.map((_, index) => index);
  while (pending.length && remaining > 0) {
    const share = Math.floor(remaining / pending.length);
    if (!share) break;
    const next: number[] = [];
    for (const index of pending) {
      const allocation = Math.min(
        share,
        Math.min(available[index]!.text.length, 10_000) - limits[index]!,
      );
      limits[index]! += allocation;
      remaining -= allocation;
      if (limits[index]! < Math.min(available[index]!.text.length, 10_000))
        next.push(index);
    }
    pending = next;
  }
  const excerpts = available.map((entry, index) => {
    const limit = limits[index]!;
    const truncated = entry.text.length > limit;
    const text = excerptSource(entry.text, limit);
    return `FILE ${JSON.stringify(entry.path)}${truncated ? " (partial excerpt)" : ""}\n${text}\nEND FILE`;
  });
  const body = excerpts.length
    ? excerpts.join("\n\n")
    : "No source excerpts available. Use documented relationships only.";
  return {
    text: (index ? `${index}\n\n${body}` : body).slice(
      0,
      MAX_SOURCE_CHARACTERS,
    ),
    paths: available.map((entry) => entry.path),
    readPaths: readOrder,
    references: Object.fromEntries(
      readOrder.map((path) => [path, references[path] ?? []]),
    ),
    unavailableCount: excerptTarget.length - available.length,
    sampling: {
      stats: {
        candidateCount: files.size,
        scheduledCount: [...files.values()].filter((f) => f.attempts.length)
          .length,
        readSuccessCount: texts.size,
        excerptCount: available.length,
        failedCount: [...files.values()].filter((f) => f.outcome === "failed")
          .length,
        notAttemptedCount: [...files.values()].filter(
          (f) => f.outcome === "not_attempted",
        ).length,
        fallbackAttemptCount,
        fallbackSuccessCount,
        budgetExhausted,
      },
      files: [...files.values()],
    },
  };
}
