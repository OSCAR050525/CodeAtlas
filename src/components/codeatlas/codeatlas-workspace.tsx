"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useEdgesState, useNodesState } from "@xyflow/react";
import {
  graphToFlow,
  type GraphSelection,
} from "~/features/codeatlas/graph-adapter";
import {
  demoRepository,
  mockGraph,
  demoMapOptions,
} from "~/features/codeatlas/mock-graph";
import {
  diagramGraphSchema,
  type DiagramGraph,
} from "~/features/diagram/graph";
import type { ParsedGitHubRepo } from "~/features/diagram/github-url";
import { parseWorkspaceRepository } from "~/features/codeatlas/workspace-entry";
import { useCodeAtlasGeneration } from "~/hooks/codeatlas/useCodeAtlasGeneration";
import { CodeAtlasHeader } from "./codeatlas-header";
import { RepositorySidebar } from "./repository-sidebar";
import { NodeDetailPanel } from "./node-detail-panel";
import { AgentPanel } from "./agent-panel";
import agentStyles from "./agent-panel.module.css";
import type { CodeFlowInstance } from "./code-graph-canvas";
import {
  exploreFrom,
  getExplorationSubgraph,
  type GraphExploration,
} from "~/features/codeatlas/graph-exploration";
import styles from "./workspace.module.css";

const CodeGraphCanvas = dynamic(
  () => import("./code-graph-canvas").then((module) => module.CodeGraphCanvas),
  {
    ssr: false,
    loading: () => (
      <div className={styles.mapLoading}>Loading interactive map…</div>
    ),
  },
);

interface LoadedMap {
  graph: DiagramGraph;
  flow: ReturnType<typeof graphToFlow>;
  repository: ParsedGitHubRepo;
}

type GenerationRequest = { id: number; repository: ParsedGitHubRepo };
type LoadStatus = "idle" | "running" | "success" | "error" | "cancelled";

export function CodeAtlasWorkspace({
  initialRepository,
}: {
  initialRepository?: ParsedGitHubRepo;
} = {}) {
  const demo = useMemo<LoadedMap>(
    () => ({
      graph: mockGraph,
      flow: graphToFlow(mockGraph, demoMapOptions),
      repository: { username: demoRepository.owner, repo: demoRepository.name },
    }),
    [],
  );
  const [mode, setMode] = useState<"demo" | "real">(
    initialRepository ? "real" : "demo",
  );
  const [realMap, setRealMap] = useState<LoadedMap | null>(null);
  const currentMap = mode === "demo" ? demo : realMap;
  const [nodes, setNodes, onNodesChange] = useNodesState(
    initialRepository ? [] : demo.flow.nodes,
  );
  const [edges, setEdges, onEdgesChange] = useEdgesState(
    initialRepository ? [] : demo.flow.edges,
  );
  const [selection, setSelection] = useState<GraphSelection>(null);
  const [exploration, setExploration] = useState<GraphExploration | null>(null);
  const [instance, setInstance] = useState<CodeFlowInstance | null>(null);
  const [mapVersion, setMapVersion] = useState(0);
  const [input, setInput] = useState(
    initialRepository
      ? `${initialRepository.username}/${initialRepository.repo}`
      : "",
  );
  const [inputError, setInputError] = useState("");
  const [request, setRequest] = useState<GenerationRequest | null>(null);
  const activeRequest = useRef(0);
  const [loadStatus, setLoadStatus] = useState<LoadStatus>("idle");
  const [loadError, setLoadError] = useState("");
  const [rightTab, setRightTab] = useState<"inspector" | "agent">("inspector");

  const loadMap = useCallback(
    (map: LoadedMap | null) => {
      // Initial values do not reinitialize React Flow when a Graph changes.
      setNodes(
        map?.flow.nodes.map((node) => ({
          ...node,
          position: { ...node.position },
        })) ?? [],
      );
      setEdges(map?.flow.edges.map((edge) => ({ ...edge })) ?? []);
      setSelection(null);
      setExploration(null);
      setMapVersion((version) => version + 1);
    },
    [setEdges, setNodes],
  );
  const onComplete = useCallback(
    async (
      result: Parameters<
        Parameters<typeof useCodeAtlasGeneration>[0]["onComplete"]
      >[0],
    ) => {
      if (!request || activeRequest.current !== request.id) return;
      if (!result.graph)
        throw new Error("Generation completed without a Graph.");
      const parsed = diagramGraphSchema.safeParse(result.graph);
      if (!parsed.success) {
        throw new Error("The generated Graph failed schema validation.");
      }
      // Conversion rejects duplicate IDs or unknown endpoints. Keep the old
      // map until both validation and conversion have succeeded.
      const next: LoadedMap = {
        graph: parsed.data,
        flow: graphToFlow(parsed.data),
        repository: request.repository,
      };
      setRealMap(next);
      setMode("real");
      loadMap(next);
    },
    [loadMap, request],
  );
  const generation = useCodeAtlasGeneration({
    username: request?.repository.username ?? "",
    repo: request?.repository.repo ?? "",
    onComplete,
  });
  const {
    runGeneration,
    cancelGeneration,
    setState: setGenerationState,
  } = generation;

  useEffect(() => {
    if (!request || activeRequest.current !== request.id) return;
    let current = true;
    void runGeneration()
      .then((outcome) => {
        if (!current || activeRequest.current !== request.id) return;
        setLoadStatus(
          outcome.status === "complete"
            ? "success"
            : outcome.status === "aborted"
              ? "cancelled"
              : "error",
        );
      })
      .catch((error: unknown) => {
        if (!current || activeRequest.current !== request.id) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Generation failed. Please retry.",
        );
        setLoadStatus("error");
      });
    return () => {
      current = false;
    };
  }, [request, runGeneration]);

  const submitRepository = () => {
    const repository = parseWorkspaceRepository(input);
    if (!repository) {
      setInputError("Enter a public GitHub URL or owner/repo.");
      return;
    }
    activeRequest.current += 1;
    cancelGeneration();
    setInputError("");
    setLoadError("");
    setLoadStatus("running");
    setRequest({ id: activeRequest.current, repository });
  };
  const switchMode = (nextMode: "demo" | "real") => {
    activeRequest.current += 1;
    cancelGeneration();
    setRequest(null);
    setGenerationState({ status: "idle" });
    setLoadStatus("idle");
    setLoadError("");
    setInputError("");
    setMode(nextMode);
    loadMap(nextMode === "demo" ? demo : realMap);
  };
  const onReady = useCallback(
    (flow: CodeFlowInstance) => setInstance(flow),
    [],
  );
  const focusNode = useCallback(
    (id: string) => {
      const viewId = currentMap?.flow.map.sourceNodeToViewIds[id]?.[0] ?? id;
      const isGroup = currentMap?.flow.map.groups.some(
        (group) => group.viewId === viewId,
      );
      setSelection(
        isGroup ? { kind: "group", id: viewId } : { kind: "node", id },
      );
      const node = instance?.getNode(viewId);
      if (node) {
        void instance?.setCenter(
          node.position.x +
            (node.parentId
              ? (instance?.getNode(node.parentId)?.position.x ?? 0)
              : 0) +
            (node.measured?.width ?? node.width ?? 256) / 2,
          node.position.y +
            (node.parentId
              ? (instance?.getNode(node.parentId)?.position.y ?? 0)
              : 0) +
            (node.measured?.height ?? node.height ?? 112) / 2,
          { zoom: 1.1, duration: 400 },
        );
      }
    },
    [instance, currentMap],
  );
  const fit = useCallback(() => {
    void instance?.fitView({ padding: "7%", maxZoom: 1, duration: 400 });
  }, [instance]);
  const clearSelection = () => {
    setSelection(null);
    setExploration(null);
  };
  const exploreSelection = () => {
    if (selection?.kind !== "node" && selection?.kind !== "group") return;
    setExploration((previous) => exploreFrom(previous, selection, edges));
  };
  const scope = useMemo(
    () =>
      exploration
        ? getExplorationSubgraph(nodes, edges, exploration, selection)
        : null,
    [nodes, edges, exploration, selection],
  );
  // Visibility is a derived view. Controlled positions and source data remain
  // intact while entering/leaving exploration.
  const visibleNodes = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        hidden: scope ? !scope.visibleNodeIds.has(node.id) : false,
      })),
    [nodes, scope],
  );
  const visibleEdges = useMemo(
    () =>
      edges.map((edge) => ({
        ...edge,
        hidden: scope ? !scope.visibleEdgeIds.has(edge.id) : false,
      })),
    [edges, scope],
  );
  const explorationLabel = exploration
    ? nodes.find((node) => node.id === exploration.center.id)?.data.label
    : undefined;

  return (
    <main className={styles.workspace}>
      <CodeAtlasHeader
        nodes={currentMap?.graph.nodes ?? []}
        repository={currentMap?.repository}
        mode={mode}
        onModeChange={switchMode}
        input={input}
        onInput={setInput}
        inputError={inputError}
        onGenerate={submitRepository}
        onCancel={() => {
          activeRequest.current += 1;
          cancelGeneration();
          setLoadStatus("cancelled");
        }}
        loadStatus={loadStatus}
        streamState={generation.state}
        loadError={loadError}
        generatingRepository={request?.repository}
        onSelect={focusNode}
        onFit={fit}
        onReset={() => loadMap(currentMap)}
      />
      <div className={styles.workspaceBody}>
        {currentMap ? (
          <RepositorySidebar
            key={`sidebar-${mode}-${mapVersion}`}
            graph={currentMap.graph}
            repository={mode === "real" ? currentMap.repository : undefined}
            selectedId={selection?.kind === "node" ? selection.id : null}
            selectedIds={
              selection?.kind === "group"
                ? (currentMap.flow.map.groups.find(
                    (group) => group.viewId === selection.id,
                  )?.sourceModuleNodeIds ?? [])
                : selection?.kind === "node"
                  ? [selection.id]
                  : []
            }
            onSelect={focusNode}
          />
        ) : (
          <aside className={styles.sidebar}>
            <p className={styles.emptyMap}>
              Generate a public repository to explore its architecture.
            </p>
          </aside>
        )}
        <CodeGraphCanvas
          nodes={visibleNodes}
          edges={visibleEdges}
          mapVersion={mapVersion}
          selection={selection}
          onSelection={(next) => (next ? setSelection(next) : clearSelection())}
          exploration={exploration}
          explorationLabel={explorationLabel}
          onReturnGlobal={clearSelection}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onReady={onReady}
        />
        <aside
          className={`${styles.details} ${rightTab === "agent" || selection ? styles.detailsOpen : ""}`}
        >
          <div className={agentStyles.tabs} aria-label="Workspace right panel">
            <button
              aria-pressed={rightTab === "inspector"}
              onClick={() => setRightTab("inspector")}
            >
              Inspector
            </button>
            <button
              aria-pressed={rightTab === "agent"}
              onClick={() => setRightTab("agent")}
            >
              Agent
            </button>
          </div>
          <div
            hidden={rightTab !== "inspector"}
            className={agentStyles.content}
          >
            {currentMap ? (
              <NodeDetailPanel
                key={`details-${mode}-${mapVersion}`}
                graph={currentMap.graph}
                map={currentMap.flow.map}
                edges={edges}
                repository={mode === "real" ? currentMap.repository : undefined}
                selection={selection}
                onSelect={focusNode}
                onClose={clearSelection}
                onExplore={exploreSelection}
                exploration={exploration}
                explorationLabel={explorationLabel}
              />
            ) : (
              <aside className={styles.details}>
                <p className={styles.emptyMap}>
                  No real Graph loaded. Demo data is available separately.
                </p>
              </aside>
            )}
          </div>
          <div hidden={rightTab !== "agent"} className={agentStyles.content}>
            <AgentPanel
              key={`${mode}-${currentMap?.repository.username ?? initialRepository?.username}-${currentMap?.repository.repo ?? initialRepository?.repo}-${JSON.stringify(currentMap?.graph ?? null)}`}
              mode={mode}
              repository={
                currentMap?.repository ??
                (mode === "real" ? initialRepository : undefined)
              }
              graph={currentMap?.graph ?? null}
              selectedId={
                selection?.kind === "edge" ? null : (selection?.id ?? null)
              }
              onSelect={focusNode}
            />
          </div>
        </aside>
      </div>
    </main>
  );
}
