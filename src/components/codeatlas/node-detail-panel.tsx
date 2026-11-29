"use client";

import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Braces,
  FileCode2,
  Layers3,
  X,
  ChevronRight,
  Code2,
  GitFork,
  Info,
} from "lucide-react";
import type { DiagramGraph } from "~/features/diagram/graph";
import type { ParsedGitHubRepo } from "~/features/diagram/github-url";
import { evidenceUrl } from "~/components/generation/connection-rows";
import {
  getNeighborhood,
  type CodeFlowEdge,
  type GraphSelection,
} from "~/features/codeatlas/graph-adapter";
import { mockSources } from "~/features/codeatlas/mock-graph";
import type { GraphMap } from "~/features/codeatlas/graph-map";
import type { GraphExploration } from "~/features/codeatlas/graph-exploration";
import {
  getNodeKind,
  nodeKindStyle,
} from "~/features/codeatlas/graph-presentation";
import styles from "./workspace.module.css";

function SourcePreview({
  path,
  repository,
}: {
  path: string;
  repository?: ParsedGitHubRepo;
}) {
  const [open, setOpen] = useState(false);
  if (repository) {
    const safePath =
      !/[\\\u0000-\u001f]/u.test(path) &&
      path.split("/").every((part) => part && part !== "." && part !== "..") &&
      !/^[a-z][a-z0-9+.-]*:/iu.test(path);
    const href = safePath
      ? evidenceUrl(`${repository.username}/${repository.repo}`, path)
      : null;
    return (
      <div className={styles.sourceSection}>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={styles.pathButton}
          >
            <FileCode2 size={15} />
            <span>{path}</span>
            <ArrowUpRight size={14} />
          </a>
        ) : (
          <p>{path}</p>
        )}
        <p className={styles.microCopy}>
          Source content is not loaded. GitHub links follow HEAD, not a fixed
          commit.
        </p>
      </div>
    );
  }
  const snippet = mockSources[path];
  return (
    <div className={styles.sourceSection}>
      <button
        type="button"
        className={styles.pathButton}
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
      >
        <FileCode2 size={15} />
        <span>{path}</span>
        <Code2 size={14} />
      </button>
      {open && (
        <div className={styles.sourcePreview}>
          <div>MOCK SOURCE · ILLUSTRATIVE ONLY</div>
          {snippet ? (
            <pre aria-label={`Mock source for ${path}`}>
              <code>{snippet}</code>
            </pre>
          ) : (
            <p>
              Directory entry. Select a file in this module to preview
              illustrative source.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function NodeDetailPanel({
  graph,
  map,
  repository,
  edges,
  selection,
  onSelect,
  onClose,
  onExplore,
  exploration,
  explorationLabel,
}: {
  graph: DiagramGraph;
  map?: GraphMap;
  repository?: ParsedGitHubRepo;
  edges: CodeFlowEdge[];
  selection: GraphSelection;
  onSelect: (id: string) => void;
  onClose: () => void;
  onExplore?: () => void;
  exploration?: GraphExploration | null;
  explorationLabel?: string;
}) {
  const group =
    selection?.kind === "group"
      ? map?.groups.find((item) => item.viewId === selection.id)
      : undefined;
  const node =
    selection?.kind === "node"
      ? graph.nodes.find((item) => item.id === selection.id)
      : undefined;
  const edge =
    selection?.kind === "edge"
      ? edges.find((item) => item.id === selection.id)
      : undefined;
  const incoming = node
    ? edges.filter((item) => item.data?.to === node.id)
    : [];
  const outgoing = node
    ? edges.filter((item) => item.data?.from === node.id)
    : [];
  const connections = [
    ...new Map(
      [...outgoing, ...incoming].map((relation) => [relation.id, relation]),
    ).values(),
  ];

  return (
    <aside
      className={`${styles.details} ${selection ? styles.detailsOpen : ""}`}
      aria-label="Selection details"
    >
      <div className={styles.panelHeading}>
        <span>{edge ? "RELATION DETAILS" : "NODE DETAILS"}</span>
        {selection && (
          <button type="button" aria-label="Close details" onClick={onClose}>
            <X size={15} />
          </button>
        )}
      </div>
      <div className={styles.detailsScroll} key={selection?.id ?? "empty"}>
        {exploration && (
          <section
            className={styles.explorationInfo}
            aria-label="Exploration context"
          >
            <strong>
              Exploration center: {explorationLabel ?? exploration.center.id}
            </strong>
            <span>1-hop neighborhood · Step {exploration.step}</span>
            <p>
              Steps count consecutive relationship traversals, not a verified
              call depth.
            </p>
            {(selection?.kind === "node" || selection?.kind === "group") &&
              !getNeighborhood(edges, exploration.center).nodeIds.has(
                selection.id,
              ) && (
                <p>
                  The selected item is outside this neighborhood. Explore it to
                  start a new trail.
                </p>
              )}
          </section>
        )}
        {(node || group) && onExplore && (
          <div className={styles.exploreAction}>
            <button
              type="button"
              className={styles.pathButton}
              onClick={onExplore}
            >
              <GitFork size={15} />
              <span>Explore related nodes</span>
              <ChevronRight size={14} />
            </button>
          </div>
        )}
        {group && (
          <>
            <div className={styles.detailIntro}>
              <span
                className={styles.typeBadge}
                style={nodeKindStyle("module")}
              >
                module
              </span>
              <h2>{group.name}</h2>
              <p>{group.description ?? "No description available."}</p>
            </div>
            <section className={styles.detailSection}>
              <h3>DIRECT RELATIONSHIPS</h3>
              {edges
                .filter(
                  (relation) =>
                    relation.source === group.viewId ||
                    relation.target === group.viewId,
                )
                .map((relation) => {
                  const id =
                    relation.source === group.viewId
                      ? relation.target
                      : relation.source;
                  const label =
                    map?.groups.find((item) => item.viewId === id)?.name ??
                    graph.nodes.find((item) => item.id === id)?.label ??
                    id;
                  return (
                    <button
                      type="button"
                      className={styles.connection}
                      key={relation.id}
                      onClick={() => onSelect(id)}
                    >
                      <span>
                        <strong>{label}</strong>
                        <small>
                          {relation.data?.label ?? "related"} · unverified
                        </small>
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  );
                })}
              {!edges.some(
                (relation) =>
                  relation.source === group.viewId ||
                  relation.target === group.viewId,
              ) && (
                <p>
                  No explicit relationships for this container. Group membership
                  alone is not a relationship.
                </p>
              )}
            </section>
            <section className={styles.detailSection}>
              <h3>GROUP MEMBERS · {group.entityIds.length}</h3>
              {group.entityIds.map((id) => (
                <button
                  type="button"
                  className={styles.connection}
                  key={id}
                  onClick={() => onSelect(id)}
                >
                  <span>
                    {graph.nodes.find((item) => item.id === id)?.label ?? id}
                  </span>
                  <ChevronRight size={14} />
                </button>
              ))}
              {group.entityIds.length === 0 && (
                <p>No architecture entities in this group.</p>
              )}
              <p className={styles.microCopy}>
                {group.isUnassigned
                  ? "These entities have no valid group assignment."
                  : `Source group: ${group.sourceGroupId}`}
              </p>
              {group.sourceModuleNodeIds.length > 0 && (
                <p className={styles.microCopy}>
                  Explicit module aliases:{" "}
                  {group.sourceModuleNodeIds.join(", ")}
                </p>
              )}
            </section>
          </>
        )}
        {!node && !edge && !group && (
          <div className={styles.emptyDetails}>
            <span className={styles.emptyIcon}>
              <GitFork size={28} strokeWidth={1.3} />
            </span>
            <h2>A map worth exploring</h2>
            <p>
              Select a node to understand its role, inspect its source and
              follow its connections.
            </p>
            <div className={styles.emptySteps}>
              <span>
                <Layers3 size={15} />
                Explore a module
              </span>
              <span>
                <FileCode2 size={15} />
                Inspect a file
              </span>
              <span>
                <Braces size={15} />
                Follow a function
              </span>
            </div>
            <div className={styles.detailNotice}>
              <Info size={14} />
              <span>
                {repository
                  ? "This is an AI-generated architecture overview. A cited path is not proof of an exact code relationship."
                  : "This workspace uses a fictional project. All relationships and source previews are Demo data."}
              </span>
            </div>
          </div>
        )}
        {node && (
          <>
            <div className={styles.detailIntro}>
              <span
                className={styles.typeBadge}
                data-kind={getNodeKind(node.type)}
                style={nodeKindStyle(getNodeKind(node.type))}
              >
                {node.type}
              </span>
              <h2>{node.label}</h2>
              <span className={styles.detailGroup}>
                {graph.groups.find((group) => group.id === node.groupId)
                  ?.label ?? "Ungrouped"}
              </span>
              <p>{node.description ?? "No description available."}</p>
            </div>
            <section className={styles.detailSection}>
              <h3>SOURCE ENTRY</h3>
              {node.path ? (
                <SourcePreview path={node.path} repository={repository} />
              ) : (
                <p>No source path attached.</p>
              )}
              <p className={styles.microCopy}>
                {repository
                  ? "Open the attached path on GitHub; no source preview is available here."
                  : "Click the path to open a simulated source preview."}
              </p>
            </section>
            <div className={styles.connectionStats}>
              <span>
                <ArrowDownLeft size={14} />
                <strong>{incoming.length}</strong>incoming
              </span>
              <span>
                <ArrowUpRight size={14} />
                <strong>{outgoing.length}</strong>outgoing
              </span>
            </div>
            <section className={styles.detailSection}>
              <h3>
                CONNECTIONS <span>{connections.length}</span>
              </h3>
              <p>
                Reported relationships are unverified. Contains describes
                hierarchy, not a call or dependency.
              </p>
              {connections.map((relation) => {
                const targetId =
                  relation.data?.from === node.id
                    ? (relation.data?.to ?? relation.target)
                    : (relation.data?.from ?? relation.source);
                const target = graph.nodes.find((item) => item.id === targetId);
                return (
                  <button
                    type="button"
                    className={styles.connection}
                    key={relation.id}
                    onClick={() => onSelect(targetId)}
                  >
                    <span className={styles.connectionDirection}>
                      {relation.data?.from === node.id ? (
                        <ArrowUpRight size={14} />
                      ) : (
                        <ArrowDownLeft size={14} />
                      )}
                    </span>
                    <span>
                      <strong>{target?.label ?? targetId}</strong>
                      <small>
                        {relation.data?.from === node.id ? "→" : "←"}{" "}
                        {relation.data?.label ?? "related"}
                      </small>
                    </span>
                    <ChevronRight size={13} />
                  </button>
                );
              })}
              {incoming.length + outgoing.length === 0 && (
                <p>No connected nodes.</p>
              )}
            </section>
          </>
        )}
        {edge && (
          <>
            <div className={styles.detailIntro}>
              <span className={styles.typeBadge}>relationship</span>
              <h2>{edge.data?.label ?? "Related to"}</h2>
              <p>
                {edge.data?.description ??
                  "No relationship description available."}
              </p>
            </div>
            <section className={styles.detailSection}>
              <h3>CONNECTED NODES</h3>
              {[
                edge.data?.from ?? edge.source,
                edge.data?.to ?? edge.target,
              ].map((id, index) => (
                <button
                  type="button"
                  className={styles.connection}
                  key={`${index}-${id}`}
                  onClick={() => onSelect(id)}
                >
                  <span>
                    <small>{index === 0 ? "FROM" : "TO"}</small>
                    <strong>
                      {graph.nodes.find((item) => item.id === id)?.label ?? id}
                    </strong>
                    <small>{id}</small>
                  </span>
                  <ChevronRight size={14} />
                </button>
              ))}
            </section>
            <section className={styles.detailSection}>
              <h3>RELATIONSHIP SOURCE</h3>
              <p>
                Unverified relationship. A path alone does not verify its
                semantics.
              </p>
              {edge.data?.evidencePath ? (
                <SourcePreview
                  path={edge.data.evidencePath}
                  repository={repository}
                />
              ) : (
                <p>No source path attached.</p>
              )}
              <p className={styles.microCopy}>
                {repository
                  ? "Evidence path reported by the generator; not independent verification of the relationship."
                  : "Demo relationship; not a verified code fact."}
              </p>
            </section>
          </>
        )}
      </div>
      <div className={styles.detailFooter}>
        <span className={styles.statusDot} />
        {repository ? "Generated Graph" : "Local preview"}
        <span>{repository ? "Browser session" : "Not persisted"}</span>
      </div>
    </aside>
  );
}
