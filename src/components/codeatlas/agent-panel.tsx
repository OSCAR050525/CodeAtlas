"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentEvent, CodeEvidence } from "~/features/codeatlas/agent";
import type { DiagramGraph } from "~/features/diagram/graph";
import type { ParsedGitHubRepo } from "~/features/diagram/github-url";
import { readSSEStream } from "~/features/diagram/sse";
import styles from "./agent-panel.module.css";

interface Message {
  role: "user" | "assistant";
  text: string;
  evidence?: CodeEvidence[];
}
interface Trace {
  id: string;
  name: string;
  summary?: string;
  ok?: boolean;
}
export function AgentPanel({
  mode,
  repository,
  graph,
  selectedId,
  onSelect,
}: {
  mode: "demo" | "real";
  repository?: ParsedGitHubRepo;
  graph: DiagramGraph | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
}) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [traces, setTraces] = useState<Trace[]>([]);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [running, setRunning] = useState(false);
  const [provider, setProvider] = useState("");
  const [cost, setCost] = useState("");
  const conversation = useRef<string | null>(null);
  const controller = useRef<AbortController | null>(null);
  const requestId = useRef(0);
  const scope = JSON.stringify([
    mode,
    repository?.username,
    repository?.repo,
    graph,
  ]);
  const stopOnScopeChange = useCallback(() => {
    requestId.current++;
    controller.current?.abort();
  }, []);
  useEffect(() => stopOnScopeChange, [scope, stopOnScopeChange]);
  // The parent remounts this panel on repository/map changes. Selection alone
  // does not change conversation scope or abort an in-flight question.
  function clear() {
    requestId.current++;
    controller.current?.abort();
    conversation.current = null;
    setMessages([]);
    setQuestion("");
    setTraces([]);
    setError("");
    setStatus("");
    setRunning(false);
    setCost("");
    setProvider("");
  }
  async function send() {
    if (!repository || !question.trim() || running) return;
    const q = question.trim();
    const id = ++requestId.current;
    const abort = new AbortController();
    controller.current = abort;
    setRunning(true);
    setQuestion("");
    setError("");
    setCost("");
    setTraces([]);
    setMessages((prev) => [...prev, { role: "user", text: q }]);
    setStatus("Connecting to Agent");
    let completed = false;
    try {
      const response = await fetch("/api/codeatlas/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "omit",
        signal: abort.signal,
        body: JSON.stringify({
          mode,
          repository,
          graph,
          selected_id: selectedId,
          conversation_id: conversation.current,
          question: q,
        }),
      });
      if (!response.ok || !response.body)
        throw new Error(`Agent request failed (HTTP ${response.status}).`);
      await readSSEStream<AgentEvent>(response.body, (event) => {
        if (id !== requestId.current || abort.signal.aborted) return false;
        if (event.type === "started") {
          conversation.current = event.conversation_id;
          setProvider(`${event.provider} · ${event.model}`);
        }
        if (event.type === "thinking") setStatus(event.message);
        if (event.type === "tool_started")
          setTraces((prev) => [...prev, { id: event.id, name: event.name }]);
        if (event.type === "tool_completed")
          setTraces((prev) =>
            prev.map((t) =>
              t.id === event.id
                ? { ...t, summary: event.summary, ok: event.ok }
                : t,
            ),
          );
        if (event.type === "error") throw new Error(event.message);
        if (event.type === "completed") {
          completed = true;
          setMessages((prev) => [
            ...prev,
            { role: "assistant", text: event.answer, evidence: event.evidence },
          ]);
          setCost(
            event.usage_complete && event.cost
              ? `${event.cost.usage.inputTokens} input · ${event.cost.usage.outputTokens} output · ${event.cost.display} (project estimate)`
              : "Usage unavailable; cost unknown.",
          );
          setStatus("Completed");
          return false;
        }
      });
      if (!completed && id === requestId.current)
        throw new Error("Agent stream ended before completion.");
    } catch (e) {
      if (id === requestId.current) {
        setError(
          abort.signal.aborted
            ? "Cancelled. Provider may still charge for work already performed."
            : e instanceof Error
              ? e.message
              : "Agent failed.",
        );
        setStatus("");
      }
    } finally {
      if (id === requestId.current) setRunning(false);
    }
  }
  const selected = graph?.nodes.find((n) => n.id === selectedId);
  const selectedLabel =
    selected?.label ??
    graph?.groups.find((g) => `group:${g.id}` === selectedId)?.label ??
    selectedId;
  return (
    <section className={styles.panel} aria-label="CodeAtlas Agent">
      <div className={styles.heading}>
        <strong>Codebase Agent</strong>
        <button onClick={clear}>New chat</button>
      </div>
      <p className={styles.note}>
        {mode === "demo"
          ? "Demo · fictional source fixtures"
          : "Public repository · bounded source retrieval"}
        {!graph && " · No architecture graph loaded"}
      </p>
      <p className={styles.context}>
        Context: {selectedLabel ?? "Repository overview"}
      </p>
      {!repository && (
        <p>Select a repository or switch to Demo to ask a question.</p>
      )}
      <div className={styles.messages} aria-live="polite">
        {!messages.length && (
          <p className={styles.note}>
            Select a map node, then ask about its logic or relationships. Source
            excerpts are separate from unverified graph context.
          </p>
        )}
        {messages.map((m, i) => (
          <article key={i} className={styles.message}>
            <strong>{m.role === "user" ? "You" : "CodeAtlas"}</strong>
            <p>{m.text}</p>
            {m.evidence?.length ? (
              <div>
                <small>
                  Retrieved source · review evidence before relying on
                  conclusions
                </small>
                {m.evidence.map((e) => (
                  <details key={e.id} className={styles.evidence}>
                    <summary>
                      {e.source === "demo" ? "Demo fixture" : "Repository"} ·{" "}
                      {e.filePath}:{e.startLine}–{e.endLine}
                    </summary>
                    <small>
                      [E:{e.id}]{" "}
                      {e.commitSha && `· commit ${e.commitSha.slice(0, 7)}`}
                    </small>
                    <pre>
                      {e.snippet
                        .split("\n")
                        .map((line, j) => `${e.startLine + j}  ${line}`)
                        .join("\n")}
                    </pre>
                    {e.url && (
                      <a href={e.url} target="_blank" rel="noreferrer">
                        Open exact source lines on GitHub
                      </a>
                    )}
                    <button
                      onClick={() => {
                        const node = graph?.nodes.find(
                          (n) => n.path === e.filePath,
                        );
                        if (node) onSelect(node.id);
                      }}
                      disabled={
                        !graph?.nodes.some((n) => n.path === e.filePath)
                      }
                    >
                      Select related map node
                    </button>
                  </details>
                ))}
              </div>
            ) : null}
          </article>
        ))}
      </div>
      <ol className={styles.timeline} aria-label="Tool activity">
        {traces.map((t) => (
          <li key={t.id}>
            {t.summary ? (t.ok === false ? "×" : "✓") : "●"} {t.name}
            {t.summary && <small>{t.summary}</small>}
          </li>
        ))}
      </ol>
      {status && (
        <p role="status" className={styles.note}>
          {status}
        </p>
      )}
      {provider && <small>{provider}</small>}
      {cost && <small>{cost}</small>}
      {error && (
        <p role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send();
        }}
      >
        <label htmlFor="agent-question">Ask about this codebase</label>
        <textarea
          id="agent-question"
          maxLength={2000}
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="What does this function do?"
          disabled={running || !repository}
        />
        <div className={styles.actions}>
          <button
            type="submit"
            disabled={running || !repository || !question.trim()}
          >
            Ask Agent
          </button>
          {running && (
            <button
              type="button"
              onClick={() => {
                requestId.current++;
                controller.current?.abort();
                setRunning(false);
                setStatus("Cancelled");
                setError(
                  "Provider may still charge for work already performed.",
                );
              }}
            >
              Stop Agent
            </button>
          )}
        </div>
      </form>
    </section>
  );
}
