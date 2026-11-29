"use client";

import { useState } from "react";
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  GitBranch,
  Braces,
  Layers3,
  Box,
} from "lucide-react";
import type { DiagramGraph } from "~/features/diagram/graph";
import type { ParsedGitHubRepo } from "~/features/diagram/github-url";
import { demoRepository } from "~/features/codeatlas/mock-graph";
import {
  getNodeKind,
  nodeKindStyle,
} from "~/features/codeatlas/graph-presentation";
import styles from "./workspace.module.css";

const typeIcons = {
  module: Layers3,
  file: FileCode2,
  function: Braces,
  component: Box,
};

export function RepositorySidebar({
  graph,
  repository,
  selectedId,
  selectedIds = selectedId ? [selectedId] : [],
  onSelect,
}: {
  graph: DiagramGraph;
  repository?: ParsedGitHubRepo;
  selectedId: string | null;
  selectedIds?: readonly string[];
  onSelect: (id: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const ungrouped = graph.nodes.filter(
    (node) => !graph.groups.some((group) => group.id === node.groupId),
  );
  const groups = ungrouped.length
    ? [...graph.groups, { id: "__ungrouped", label: "Ungrouped" }]
    : graph.groups;
  return (
    <aside className={styles.sidebar} aria-label="Repository explorer">
      <div className={styles.panelHeading}>
        <span>EXPLORER</span>
        <Layers3 size={15} />
      </div>
      <div className={styles.repositoryCard}>
        <div>
          <FolderOpen size={17} />
          <strong>
            {repository
              ? `${repository.username}/${repository.repo}`
              : demoRepository.name}
          </strong>
        </div>
        <span>
          <GitBranch size={12} />
          {repository ? "generated architecture" : "demo fixture"}
          <span className={styles.localPill}>
            {repository ? "REAL" : "LOCAL"}
          </span>
        </span>
      </div>
      <div className={styles.tree}>
        {groups.map((group) => {
          const closed = collapsed.has(group.id);
          const nodes =
            group.id === "__ungrouped"
              ? ungrouped
              : graph.nodes.filter((node) => node.groupId === group.id);
          return (
            <section key={group.id} className={styles.treeGroup}>
              <button
                type="button"
                className={styles.groupToggle}
                aria-expanded={!closed}
                aria-label={`Toggle ${group.label}`}
                onClick={() =>
                  setCollapsed((previous) => {
                    const next = new Set(previous);
                    if (next.has(group.id)) next.delete(group.id);
                    else next.add(group.id);
                    return next;
                  })
                }
              >
                {closed ? (
                  <ChevronRight size={13} />
                ) : (
                  <ChevronDown size={13} />
                )}
                <Folder size={15} />
                <span>{group.label}</span>
                <small>{nodes.length}</small>
              </button>
              {!closed && (
                <div className={styles.treeChildren}>
                  {nodes.map((node) => {
                    const kind = getNodeKind(node.type);
                    const Icon = typeIcons[kind];
                    return (
                      <button
                        type="button"
                        key={node.id}
                        className={`${styles.treeNode} ${selectedIds.includes(node.id) ? styles.treeNodeSelected : ""}`}
                        aria-pressed={selectedIds.includes(node.id)}
                        title={node.path ?? node.label}
                        onClick={() => onSelect(node.id)}
                        style={nodeKindStyle(kind)}
                        data-kind={kind}
                      >
                        <Icon size={14} className={styles.kindIcon} />
                        <span>{node.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
      <div className={styles.sidebarFoot}>
        <span className={styles.eyebrow}>WORKSPACE OVERVIEW</span>
        <div>
          <span>
            {graph.groups.length}
            <small>modules</small>
          </span>
          <span>
            {graph.nodes.length}
            <small>nodes</small>
          </span>
          <span>
            {graph.edges.length}
            <small>relations</small>
          </span>
        </div>
        <p>
          {repository
            ? "Generated architecture overview. Source contents are not loaded; this map is held in this browser session."
            : "Sample data only. No repository was analyzed for this Demo."}
        </p>
      </div>
    </aside>
  );
}
