import { z } from "zod";
import type { FunctionTool } from "openai/resources/responses/responses";
import type { DiagramGraph } from "~/features/diagram/graph";
import type { CodeEvidence } from "~/features/codeatlas/agent";
import { projectGraphMap } from "~/features/codeatlas/graph-map";
import { demoMapOptions } from "~/features/codeatlas/mock-graph";
import { type AgentRepository, safeSourcePath, ToolError } from "./repository";

const id = z.string().min(1).max(100);
const path = z.string().min(1).max(512);
export const toolSchemas = {
  get_graph_overview: z.strictObject({}),
  get_node_info: z.strictObject({ node_id: id }),
  get_neighbors: z.strictObject({ node_id: id }),
  read_file: z.strictObject({
    path,
    start_line: z.number().int().min(1).max(100_000).optional(),
    end_line: z.number().int().min(1).max(100_000).optional(),
  }),
  search_code: z.strictObject({
    query: z.string().min(1).max(100),
    path_prefix: path.optional(),
    file_type: z
      .string()
      .regex(/^[a-z0-9]{1,10}$/i)
      .optional(),
    limit: z.number().int().min(1).max(10).optional(),
  }),
  find_symbol: z.strictObject({
    name: z.string().min(1).max(100),
    path: path.optional(),
    kind: z
      .enum(["function", "class", "interface", "variable", "method"])
      .optional(),
  }),
};
export type ToolName = keyof typeof toolSchemas;
const descriptions: Record<ToolName, string> = {
  get_graph_overview:
    "Read current architecture map counts, modules and descriptions. Map relationships are unverified, not a static call graph.",
  get_node_info:
    "Read a raw node or projected module group by ID, paths and direct relationship count.",
  get_neighbors:
    "Read direct original graph relationships and directions. Contains is hierarchy, not a call. No source verification implied.",
  read_file:
    "Read actual bounded source lines. Paths must exist in the current repository manifest. Returns server-created evidence IDs.",
  search_code:
    "Literal case-insensitive text search in at most 12 eligible files per call; partial repository coverage, not full-repository search. Path prefix narrows scope.",
  find_symbol:
    "Heuristic literal symbol-name search in bounded files. NOT AST definitions or reference resolution; kind is a hint only.",
};
export const agentTools: FunctionTool[] = Object.entries(toolSchemas).map(
  ([name, schema]) => ({
    type: "function",
    name,
    description: descriptions[name as ToolName],
    parameters: z.toJSONSchema(schema),
    strict: false,
  }),
);
export class AgentTools {
  readonly evidence = new Map<string, CodeEvidence>();
  private readonly map;
  constructor(
    readonly graph: DiagramGraph | null,
    readonly repository: AgentRepository,
  ) {
    this.map = graph
      ? projectGraphMap(graph, repository.mode === "demo" ? demoMapOptions : {})
      : null;
  }
  private nodeInfo(nodeId: string) {
    const node = this.graph?.nodes.find((n) => n.id === nodeId);
    const group = this.map?.groups.find((g) => g.viewId === nodeId);
    if (!node && !group) throw new ToolError("NODE_NOT_FOUND");
    const sourceIds = node ? [node.id] : group!.sourceModuleNodeIds;
    const relations = this.graph!.edges.filter(
      (e) => sourceIds.includes(e.from) || sourceIds.includes(e.to),
    );
    return {
      node: node ?? {
        id: group!.viewId,
        label: group!.name,
        type: "module",
        path: null,
        description: group!.description,
      },
      module: node
        ? (this.graph!.groups.find((g) => g.id === node.groupId) ?? null)
        : group,
      source_node_ids: sourceIds,
      relationship_count: relations.length,
      relations,
    };
  }
  async execute(
    name: string,
    args: unknown,
    signal: AbortSignal,
  ): Promise<Record<string, unknown>> {
    signal.throwIfAborted();
    if (!Object.hasOwn(toolSchemas, name)) throw new ToolError("UNKNOWN_TOOL");
    const parsed = toolSchemas[name as ToolName].safeParse(args);
    if (!parsed.success) throw new ToolError("INVALID_ARGUMENT");
    if (name === "get_graph_overview") {
      return {
        repository: `${this.repository.owner}/${this.repository.repo}`,
        commit_sha: this.repository.commit,
        node_count: this.graph?.nodes.length ?? 0,
        edge_count: this.graph?.edges.length ?? 0,
        module_count: this.graph?.groups.length ?? 0,
        modules: this.graph?.groups ?? [],
        nodes:
          this.graph?.nodes.map(({ id, label, type, groupId }) => ({
            id,
            label,
            type,
            groupId,
          })) ?? [],
        type_counts:
          this.graph?.nodes.reduce<Record<string, number>>(
            (counts, n) => ({ ...counts, [n.type]: (counts[n.type] ?? 0) + 1 }),
            {},
          ) ?? {},
        verification:
          "unverified architecture context; no layout-derived relationships",
      };
    }
    if (name === "get_node_info" || name === "get_neighbors") {
      const { node_id } = parsed.data as { node_id: string };
      const info = this.nodeInfo(node_id);
      if (name === "get_node_info") {
        return {
          node: info.node,
          module: info.module,
          source_node_ids: info.source_node_ids,
          relationship_count: info.relationship_count,
        };
      }
      const neighbors = new Set<string>();
      const relationships = info.relations.map((e) => {
        const incoming = info.source_node_ids.includes(e.to);
        const outgoing = info.source_node_ids.includes(e.from);
        neighbors.add(e.from);
        neighbors.add(e.to);
        return {
          ...e,
          direction:
            incoming && outgoing ? "self" : outgoing ? "outgoing" : "incoming",
          semantic_status: "unverified",
          hierarchy: e.label?.trim().toLowerCase() === "contains",
        };
      });
      return {
        relationships,
        nodes: this.graph!.nodes.filter((n) => neighbors.has(n.id)),
        note: "Only original graph relations; module membership does not imply a direct dependency.",
      };
    }
    if (name === "read_file") {
      const a = parsed.data as z.infer<typeof toolSchemas.read_file>;
      const evidence = await this.repository.excerpt(
        a.path,
        a.start_line ?? 1,
        a.end_line ?? (a.start_line ?? 1) + 79,
        signal,
      );
      this.remember(evidence);
      const lineCount = (await this.repository.read(a.path, signal)).split(
        /\r?\n/,
      ).length;
      return {
        evidence,
        line_count: lineCount,
        truncated:
          evidence.endLine <
          Math.min(lineCount, a.end_line ?? (a.start_line ?? 1) + 79),
        has_more: evidence.endLine < lineCount,
        next_start_line:
          evidence.endLine < lineCount ? evidence.endLine + 1 : null,
        note: "Bounded range, not necessarily full file.",
      };
    }
    const a = parsed.data as {
      query?: string;
      name?: string;
      path_prefix?: string;
      path?: string;
      file_type?: string;
      limit?: number;
      kind?: string;
    };
    if (a.path_prefix) safeSourcePath(a.path_prefix);
    if (a.path) safeSourcePath(a.path);
    const query = (a.query ?? a.name!).toLowerCase();
    // Prioritize graph paths without implying they are verified file entities.
    const priorities = new Set(
      this.graph?.nodes.map((n) => n.path).filter(Boolean),
    );
    const candidates = [...this.repository.files.keys()]
      .filter(
        (p) =>
          (!a.path || p === a.path) &&
          (!a.path_prefix ||
            p === a.path_prefix ||
            p.startsWith(`${a.path_prefix}/`)) &&
          (!a.file_type ||
            p.toLowerCase().endsWith(`.${a.file_type.toLowerCase()}`)) &&
          /\.(?:[cm]?[jt]sx?|py|rs|go|java|rb|php|c|cpp|h|cs|md|json|ya?ml|toml|css|html|vue|svelte)$/i.test(
            p,
          ),
      )
      .sort(
        (x, y) =>
          Number(priorities.has(y)) - Number(priorities.has(x)) ||
          x.localeCompare(y, "en"),
      );
    const matches: CodeEvidence[] = [];
    const failures: { path: string; code: string }[] = [];
    let scanned = 0;
    const max = a.limit ?? 5;
    for (const p of candidates.slice(0, 12)) {
      signal.throwIfAborted();
      try {
        const lines = (await this.repository.read(p, signal)).split(/\r?\n/);
        scanned++;
        for (let i = 0; i < lines.length && matches.length < max; i++) {
          if (!lines[i]!.toLowerCase().includes(query)) continue;
          const evidence = await this.repository.excerpt(
            p,
            Math.max(1, i),
            Math.min(lines.length, i + 3),
            signal,
          );
          matches.push(evidence);
          this.remember(evidence);
        }
      } catch (error) {
        signal.throwIfAborted();
        failures.push({
          path: p,
          code: error instanceof ToolError ? error.code : "SOURCE_UNAVAILABLE",
        });
      }
      if (matches.length >= max) break;
    }
    return {
      matches,
      coverage: {
        scope:
          "bounded eligible text files in current commit; excludes unsupported extensions and sensitive files",
        path_prefix: a.path_prefix ?? null,
        exact_path: a.path ?? null,
        file_type: a.file_type ?? null,
        candidate_files: candidates.length,
        scanned_files: scanned,
        tree_complete: this.repository.treeComplete,
        complete:
          this.repository.treeComplete &&
          scanned === candidates.length &&
          matches.length < max &&
          failures.length === 0,
      },
      truncated: matches.length >= max || scanned < candidates.length,
      failures,
      method:
        name === "find_symbol"
          ? "literal heuristic; NOT AST, definition or reference verification"
          : "literal text search",
      kind_hint: a.kind ?? null,
    };
  }
  private remember(e: CodeEvidence) {
    if (!this.evidence.has(e.id) && this.evidence.size >= 40)
      throw new ToolError("EVIDENCE_BUDGET");
    this.evidence.set(e.id, e);
  }
}
