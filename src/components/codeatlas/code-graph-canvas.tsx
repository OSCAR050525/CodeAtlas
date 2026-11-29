"use client";

import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  useNodesInitialized,
  useReactFlow,
  type ReactFlowInstance,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { Tags, MousePointer2, Map } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GraphExploration } from "~/features/codeatlas/graph-exploration";
import {
  getNeighborhood,
  type CodeFlowNode,
  type CodeFlowEdge,
  type GraphSelection,
} from "~/features/codeatlas/graph-adapter";
import {
  graphColors,
  kindColors,
  nodeKindStyle,
  nodePresentation,
  type CodeNodeKind,
} from "~/features/codeatlas/graph-presentation";
import { ModuleGroupNode } from "./module-group-node";
import { CodeGraphNode } from "./code-graph-node";
import { SelfLoopEdge } from "./self-loop-edge";
import styles from "./workspace.module.css";
import type { OnEdgesChange, OnNodesChange } from "@xyflow/react";

const nodeTypes = { code: CodeGraphNode, moduleGroup: ModuleGroupNode };
const edgeTypes = { selfLoop: SelfLoopEdge };
const fitViewOptions = { padding: "7%" as const, maxZoom: 1 };
export type CodeFlowInstance = ReactFlowInstance<CodeFlowNode, CodeFlowEdge>;

export function FitLoadedGraph({ mapVersion }: { mapVersion: number }) {
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow<CodeFlowNode, CodeFlowEdge>();
  const fittedVersion = useRef<number | null>(null);
  useEffect(() => {
    if (!initialized || fittedVersion.current === mapVersion) return;
    const frame = requestAnimationFrame(() => {
      fittedVersion.current = mapVersion;
      void fitView({ ...fitViewOptions, duration: 400 });
    });
    return () => cancelAnimationFrame(frame);
  }, [fitView, initialized, mapVersion]);
  return null;
}

export function CodeGraphCanvas({
  nodes,
  edges,
  selection,
  onSelection,
  onNodesChange,
  onEdgesChange,
  onReady,
  mapVersion,
  exploration,
  explorationLabel,
  onReturnGlobal,
}: {
  nodes: CodeFlowNode[];
  edges: CodeFlowEdge[];
  selection: GraphSelection;
  onSelection: (selection: GraphSelection) => void;
  onNodesChange: OnNodesChange<CodeFlowNode>;
  onEdgesChange: OnEdgesChange<CodeFlowEdge>;
  onReady: (instance: CodeFlowInstance) => void;
  mapVersion: number;
  exploration?: GraphExploration | null;
  explorationLabel?: string;
  onReturnGlobal?: () => void;
}) {
  const [showLabels, setShowLabels] = useState(false);
  const neighborhood = useMemo(
    () => getNeighborhood(edges, selection, nodes),
    [edges, selection, nodes],
  );
  const displayNodes = useMemo(
    () =>
      nodes.map((node) => ({
        ...node,
        selected:
          (selection?.kind === "node" || selection?.kind === "group") &&
          selection.id === node.id,
        className: [
          node.className,
          selection && !neighborhood.nodeIds.has(node.id)
            ? styles.quietGraphNode
            : undefined,
        ]
          .filter(Boolean)
          .join(" "),
        style: {
          ...node.style,
          opacity:
            selection && !neighborhood.nodeIds.has(node.id)
              ? node.type === "moduleGroup"
                ? 0.85
                : 0.65
              : 1,
        },
      })),
    [nodes, selection, neighborhood],
  );
  const displayEdges = useMemo(
    () =>
      edges.map((edge) => {
        const highlighted = !!selection && neighborhood.edgeIds.has(edge.id);
        const color = highlighted ? graphColors.focus : graphColors.edge;
        return {
          ...edge,
          selected: selection?.kind === "edge" && selection.id === edge.id,
          label: showLabels || highlighted ? edge.label : undefined,
          markerEnd:
            typeof edge.markerEnd === "object"
              ? { ...edge.markerEnd, color }
              : edge.markerEnd,
          style: {
            ...edge.style,
            stroke: color,
            opacity: selection && !highlighted ? 0.55 : 1,
            strokeWidth: highlighted ? 2.4 : 1.3,
          },
          zIndex: highlighted ? 2 : 0,
        };
      }),
    [edges, selection, neighborhood, showLabels],
  );

  return (
    <section className={styles.mapArea} aria-label="Interactive code map">
      <div className={styles.mapToolbar}>
        <div>
          <Map size={15} />
          <strong>Code map</strong>
          <span>/</span>
          <span>
            {exploration
              ? `${explorationLabel ?? exploration.center.id} · 1 hop · Step ${exploration.step}`
              : "Architecture overview"}
          </span>
        </div>
        {exploration && (
          <button type="button" onClick={onReturnGlobal}>
            Return to global map
          </button>
        )}
        <button
          type="button"
          onClick={() => setShowLabels((value) => !value)}
          aria-pressed={showLabels}
          title="Toggle relationship labels"
        >
          <Tags size={14} />
          <span>Relations</span>
        </button>
      </div>
      <div className={styles.canvas}>
        <ReactFlow<CodeFlowNode, CodeFlowEdge>
          id="codeatlas-map"
          nodes={displayNodes}
          edges={displayEdges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) =>
            onSelection({
              kind: node.type === "moduleGroup" ? "group" : "node",
              id: node.id,
            })
          }
          onEdgeClick={(_, edge) => onSelection({ kind: "edge", id: edge.id })}
          onPaneClick={() => onSelection(null)}
          onInit={onReady}
          nodesConnectable={false}
          edgesReconnectable={false}
          deleteKeyCode={null}
          fitView
          fitViewOptions={fitViewOptions}
          minZoom={0.2}
          maxZoom={1.8}
          forceColorMode="light"
        >
          <FitLoadedGraph mapVersion={mapVersion} />
          <Background
            variant={BackgroundVariant.Dots}
            gap={22}
            size={1}
            color={graphColors.grid}
          />
          <Controls
            showInteractive={false}
            position="bottom-left"
            fitViewOptions={fitViewOptions}
          />
          <MiniMap<CodeFlowNode>
            style={{ width: 132, height: 94 }}
            nodeColor={(node) => kindColors[node.data.kind]}
            nodeStrokeWidth={0}
            bgColor={graphColors.surface}
            maskColor={graphColors.minimapMask}
            pannable
            zoomable
          />
          <Panel position="top-left" className={styles.legend}>
            {(Object.keys(nodePresentation) as CodeNodeKind[]).map((kind) => (
              <span key={kind} style={nodeKindStyle(kind)}>
                <i className={styles.kindDot} />
                {nodePresentation[kind].label}
              </span>
            ))}
          </Panel>
        </ReactFlow>
      </div>
      <div className={styles.mapStatus}>
        <span>
          <span className={styles.statusDot} />
          {
            nodes.filter((node) => node.type === "code" && !node.hidden).length
          }{" "}
          entities
          <span>·</span>
          {
            nodes.filter((node) => node.type === "moduleGroup" && !node.hidden)
              .length
          }{" "}
          modules
          <span>·</span>
          {edges.filter((edge) => !edge.hidden).length} relations
        </span>
        <span>
          <MousePointer2 size={12} />
          Drag to explore · scroll to zoom
        </span>
      </div>
    </section>
  );
}
