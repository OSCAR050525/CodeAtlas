import Link from "next/link";
import { Blocks, Scan, RotateCcw } from "lucide-react";
import type { DiagramGraphNode } from "~/features/diagram/graph";
import type { ParsedGitHubRepo } from "~/features/diagram/github-url";
import type { DiagramStreamState } from "~/features/diagram/types";
import { GraphSearch } from "./graph-search";
import styles from "./workspace.module.css";

export function CodeAtlasHeader({
  nodes,
  repository,
  mode,
  onModeChange,
  input,
  onInput,
  inputError,
  onGenerate,
  onCancel,
  loadStatus,
  streamState,
  loadError,
  generatingRepository,
  onSelect,
  onFit,
  onReset,
}: {
  nodes: DiagramGraphNode[];
  repository?: ParsedGitHubRepo;
  mode: "demo" | "real";
  onModeChange: (mode: "demo" | "real") => void;
  input: string;
  onInput: (value: string) => void;
  inputError: string;
  onGenerate: () => void;
  onCancel: () => void;
  loadStatus: "idle" | "running" | "success" | "error" | "cancelled";
  streamState: DiagramStreamState;
  loadError: string;
  generatingRepository?: ParsedGitHubRepo;
  onSelect: (id: string) => void;
  onFit: () => void;
  onReset: () => void;
}) {
  const busy = loadStatus === "running";
  const sampling =
    mode === "real" || busy
      ? (streamState.sourceSampling ??
        streamState.latestSessionAudit?.sourceSampling?.stats)
      : undefined;
  const failed = loadStatus === "error";
  const label = busy
    ? stageLabel(streamState)
    : loadStatus === "success"
      ? "Graph ready"
      : loadStatus === "cancelled"
        ? "Generation cancelled"
        : failed
          ? "Generation failed"
          : "Ready";
  return (
    <header className={styles.headerShell}>
      <div className={styles.header}>
        <Link href="/" className={styles.brand} aria-label="CodeAtlas home">
          <span className={styles.brandIcon}>
            <Blocks size={21} />
          </span>
          <span>
            CodeAtlas<small>CODEBASE EXPLORER</small>
          </span>
        </Link>
        <span className={styles.headerDivider} />
        <span className={styles.projectName}>
          {repository
            ? `${repository.username}/${repository.repo}`
            : "No repository loaded"}
        </span>
        <GraphSearch
          key={`${mode}:${repository?.username}/${repository?.repo}`}
          nodes={nodes}
          onSelect={onSelect}
        />
        <div className={styles.headerActions}>
          <div
            className={styles.modeSwitch}
            role="group"
            aria-label="Map data source"
          >
            <button
              type="button"
              aria-pressed={mode === "demo"}
              onClick={() => onModeChange("demo")}
            >
              Demo
            </button>
            <button
              type="button"
              aria-pressed={mode === "real"}
              onClick={() => onModeChange("real")}
            >
              Real
            </button>
          </div>
          <span className={styles.demoBadge}>
            {mode === "demo" ? "DEMO" : "REAL"}
          </span>
          <button
            type="button"
            className={styles.iconButton}
            onClick={onReset}
            title="Reset node positions"
            aria-label="Reset node positions"
          >
            <RotateCcw size={16} />
          </button>
          <button type="button" className={styles.fitButton} onClick={onFit}>
            <Scan size={15} />
            Fit view
          </button>
        </div>
      </div>
      <div className={styles.generationBar}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onGenerate();
          }}
          className={styles.repositoryForm}
        >
          <input
            aria-label="GitHub repository"
            placeholder="https://github.com/owner/repo or owner/repo"
            value={input}
            onChange={(event) => onInput(event.target.value)}
            aria-invalid={Boolean(inputError)}
            aria-describedby={inputError ? "repository-input-error" : undefined}
          />
          <button type="submit" className={styles.fitButton}>
            {busy ? "Generate another" : "Generate"}
          </button>
          {busy && (
            <button
              type="button"
              className={styles.fitButton}
              onClick={onCancel}
            >
              Cancel generation
            </button>
          )}
        </form>
        <div role="status" className={styles.generationStatus}>
          {label}
          {busy && generatingRepository
            ? ` · ${generatingRepository.username}/${generatingRepository.repo}`
            : ""}
        </div>
      </div>
      {inputError && (
        <p
          id="repository-input-error"
          role="alert"
          className={styles.generationError}
        >
          {inputError}
        </p>
      )}
      {failed && (
        <p role="alert" className={styles.generationError}>
          {loadError || streamState.error || "Generation failed. Please retry."}{" "}
          The current map is unchanged.
        </p>
      )}
      {loadStatus === "success" && streamState.persistenceWarning && (
        <p className={styles.persistenceWarning} role="note">
          {streamState.persistenceWarning} The Graph is available in this
          session; a refresh may require regeneration.
        </p>
      )}
      {sampling &&
        (sampling.readSuccessCount === 0 ? (
          <p className={styles.persistenceWarning} role="note">
            No source files could be read for this generation request
            {generatingRepository &&
              ` (${generatingRepository.username}/${generatingRepository.repo})`}
            . Its analysis relies primarily on repository structure and
            documentation; relationships have not been verified against source
            excerpts.
          </p>
        ) : sampling.failedCount > 0 || sampling.notAttemptedCount > 0 ? (
          <p className={styles.persistenceWarning} role="note">
            Limited source coverage for this generation request
            {generatingRepository &&
              ` (${generatingRepository.username}/${generatingRepository.repo})`}
            : {sampling.readSuccessCount} of {sampling.candidateCount}{" "}
            candidates read; {sampling.excerptCount} excerpted. Some files were
            unavailable or not attempted.
          </p>
        ) : null)}
    </header>
  );
}

function stageLabel(state: DiagramStreamState): string {
  switch (state.status) {
    case "started":
      return state.message ?? "Reading repository";
    case "explanation_sent":
    case "explanation":
    case "explanation_chunk":
      return "Analyzing repository";
    case "graph_sent":
    case "graph":
    case "graph_retry":
    case "graph_validating":
      return "Generating Graph";
    case "diagram_compiling":
      return "Compiling architecture diagram";
    case "complete":
      return "Validating final Graph";
    case "error":
      return "Generation failed";
    default:
      return "Starting generation";
  }
}
