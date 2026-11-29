import { z } from "zod";
import { diagramGraphSchema } from "~/features/diagram/graph";
import type { GenerationCostSummary } from "~/features/diagram/cost";
import { githubCommitShaSchema } from "~/features/diagram/github-commit";

const segment = z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/);
export const agentRequestSchema = z.strictObject({
  mode: z.enum(["demo", "real"]),
  commit_sha: githubCommitShaSchema.optional(),
  repository: z.strictObject({
    username: segment,
    repo: z.string().regex(/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,99}$/),
  }),
  graph: diagramGraphSchema.nullable(),
  selected_id: z.string().max(100).nullable(),
  conversation_id: z.string().uuid().nullable(),
  question: z.string().trim().min(1).max(2000),
});
export type AgentRequest = z.infer<typeof agentRequestSchema>;
export interface CodeEvidence {
  id: string;
  filePath: string;
  startLine: number;
  endLine: number;
  snippet: string;
  source: "repository" | "demo";
  commitSha: string | null;
  blobSha: string | null;
  url: string | null;
}
export type AgentEvent =
  | {
      type: "started";
      conversation_id: string;
      commit_sha?: string | null;
      provider: string;
      model: string;
    }
  | { type: "thinking"; message: string }
  | { type: "tool_started"; id: string; name: string }
  | {
      type: "tool_completed";
      id: string;
      name: string;
      summary: string;
      ok?: boolean;
    }
  | {
      type: "completed";
      answer: string;
      evidence: CodeEvidence[];
      cost: GenerationCostSummary | null;
      usage_complete: boolean;
    }
  | { type: "error"; message: string };
