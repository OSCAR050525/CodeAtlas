import {
  agentRequestSchema,
  type AgentEvent,
} from "~/features/codeatlas/agent";
import { boundedText } from "~/server/codeatlas/agent/repository";
import { runAgent, safeAgentError } from "~/server/codeatlas/agent/runtime";
import { isSameOriginRequest } from "~/server/http/same-origin";

export const runtime = "nodejs";
export async function POST(request: Request) {
  // This MVP spends server credentials and has no account system. It is
  // intentionally local-only; do not expose this listener as a public service.
  if (
    !["127.0.0.1", "localhost", "[::1]"].includes(
      new URL(request.url).hostname,
    ) ||
    !isSameOriginRequest(request)
  ) {
    return Response.json(
      { error: "Local same-origin requests only." },
      { status: 403 },
    );
  }
  let parsed;
  try {
    const body = await boundedText(new Response(request.body), 100_000);
    parsed = agentRequestSchema.safeParse(JSON.parse(body));
  } catch {
    return Response.json(
      { error: "Invalid or oversized request." },
      { status: 400 },
    );
  }
  if (!parsed.success)
    return Response.json({ error: "Invalid Agent request." }, { status: 400 });
  const abort = new AbortController();
  const signal = AbortSignal.any([
    request.signal,
    abort.signal,
    AbortSignal.timeout(120_000),
  ]);
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const emit = (event: AgentEvent) => {
        if (!signal.aborted)
          controller.enqueue(
            encoder.encode(`data: ${JSON.stringify(event)}\n\n`),
          );
      };
      void runAgent(parsed.data, emit, signal)
        .catch((error) =>
          emit({ type: "error", message: safeAgentError(error) }),
        )
        .finally(() => {
          try {
            controller.close();
          } catch {
            /* disconnected */
          }
        });
    },
    cancel() {
      abort.abort();
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
