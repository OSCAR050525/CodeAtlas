"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { GitHubIcon } from "~/components/icons/github-icon";
import {
  parseWorkspaceRepository,
  workspaceHref,
} from "~/features/codeatlas/workspace-entry";
import styles from "./landing.module.css";

export function RepositoryEntry() {
  const router = useRouter();
  const [input, setInput] = useState("");
  const [error, setError] = useState("");

  return (
    <form
      className={styles.repositoryEntry}
      onSubmit={(event) => {
        event.preventDefault();
        const repository = parseWorkspaceRepository(input);
        if (!repository) {
          setError("Enter a GitHub repository URL or owner/repo.");
          return;
        }
        setError("");
        router.push(workspaceHref(repository));
      }}
    >
      <label htmlFor="landing-repository">Start with a public repository</label>
      <div className={styles.inputRow}>
        <GitHubIcon width={18} height={18} aria-hidden="true" />
        <input
          id="landing-repository"
          name="repository"
          type="text"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder="https://github.com/owner/repo or owner/repo"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          aria-invalid={Boolean(error)}
          aria-describedby={
            error ? "landing-repository-error" : "landing-repository-hint"
          }
        />
        <button type="submit">
          Open workspace <ArrowRight size={16} aria-hidden="true" />
        </button>
      </div>
      {error && (
        <p id="landing-repository-error" role="alert" className={styles.error}>
          {error}
        </p>
      )}
      <p id="landing-repository-hint" className={styles.inputHint}>
        Review your repository in the workspace, then choose Generate.
      </p>
    </form>
  );
}
