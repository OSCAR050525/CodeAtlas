import { MarkerType, type Edge, type Node } from "@xyflow/react";
import type {
  DiagramGraph,
  DiagramGraphEdge,
  DiagramGraphNode,
} from "~/features/diagram/graph";

import { graphColors, type CodeNodeKind } from "./graph-presentation";

import {
  projectGraphMap,
  type GraphMapOptions,
  type MapGroup,
  type GraphMap,
} from "./graph-map";
import { layoutGraphMap, mapLayoutDefaults } from "./graph-layout";

export { kindColors, type CodeNodeKind } from "./graph-presentation";
export type CodeNodeData = DiagramGraphNode & {
  kind: CodeNodeKind;
  groupLabel: string;
  group?: MapGroup;
  sourceNodeIds?: string[];
  classificationBasis?: string;
  hasSelfLoops?: boolean;
};
export type CodeFlowNode = Node<CodeNodeData, "code" | "moduleGroup">;
export type CodeFlowEdge = Edge<
  DiagramGraphEdge & { view?: { loopIndex: number } }
>;
export type GraphSelection =
  | { kind: "node"; id: string }
  | { kind: "edge"; id: string }
  | { kind: "group"; id: string }
  | null;

/** View-only layout and styling; the original GitDiagram graph is never mutated. */
export function graphToFlow(
  graph: DiagramGraph,
  options: GraphMapOptions = {},
): {
  nodes: CodeFlowNode[];
  edges: CodeFlowEdge[];
  map: GraphMap;
} {
  const map = projectGraphMap(graph, options);
  const layout = layoutGraphMap(map);
  const nodes: CodeFlowNode[] = map.groups.map((group) => ({
    id: group.viewId,
    type: "moduleGroup",
    position: {
      x: layout.groups[group.viewId]!.x,
      y: layout.groups[group.viewId]!.y,
    },
    style: {
      width: layout.groups[group.viewId]!.width,
      height: layout.groups[group.viewId]!.height,
    },
    width: layout.groups[group.viewId]!.width,
    height: layout.groups[group.viewId]!.height,
    data: {
      id: group.viewId,
      label: group.name,
      type: "module",
      description: group.description,
      groupId: group.sourceGroupId,
      path: null,
      shape: "box",
      kind: "module",
      groupLabel: group.name,
      group,
      sourceNodeIds: group.sourceModuleNodeIds,
    },
    dragHandle: ".module-drag-handle",
    ariaLabel: `Module: ${group.name}`,
  }));
  nodes.push(
    ...map.entities.map((entity): CodeFlowNode => ({
      id: entity.viewId,
      type: "code",
      parentId: entity.groupViewId,
      extent: "parent",
      position: { ...layout.entities[entity.viewId]! },
      width: mapLayoutDefaults.nodeWidth,
      height: mapLayoutDefaults.nodeHeight,
      data: {
        ...entity.originalNode,
        kind:
          entity.kind === "subsystem"
            ? "module"
            : entity.kind === "file" || entity.kind === "function"
              ? entity.kind
              : "component",
        groupLabel: map.groups.find((g) => g.viewId === entity.groupViewId)!
          .name,
        sourceNodeIds: entity.sourceNodeIds,
        classificationBasis: entity.classificationBasis,
      },
      ariaLabel: `${entity.originalType}: ${entity.label}`,
    })),
  );
  const loopCounts = new Map<string, number>();
  const edges = map.relationships.map((relationship): CodeFlowEdge => {
    const edge = relationship.originalEdge;
    const color = graphColors.edge;
    const isSelfLoop = relationship.source === relationship.target;
    const loopIndex = loopCounts.get(relationship.source) ?? 0;
    if (isSelfLoop) loopCounts.set(relationship.source, loopIndex + 1);
    return {
      id: relationship.id,
      source: relationship.source,
      target: relationship.target,
      type: isSelfLoop ? "selfLoop" : "smoothstep",
      sourceHandle: isSelfLoop ? "self-source" : undefined,
      targetHandle: isSelfLoop ? "self-target" : undefined,
      label: edge.label,
      data: {
        ...edge,
        ...(isSelfLoop ? { view: { loopIndex } } : {}),
      },
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 15, height: 15 },
      style: {
        stroke: color,
        strokeWidth: 1.3,
        strokeDasharray: edge.style === "dashed" ? "5 5" : undefined,
      },
      labelStyle: { fill: graphColors.text, fontSize: 11 },
      labelBgStyle: { fill: graphColors.surface, fillOpacity: 1 },
      labelBgPadding: [5, 3],
      interactionWidth: 22,
      ariaLabel: `${edge.from} ${edge.label ?? "relates to"} ${edge.to}`,
    };
  });
  for (const node of nodes)
    if (loopCounts.has(node.id)) node.data.hasSelfLoops = true;
  return { nodes, edges, map };
}

export function getNeighborhood(
  edges: CodeFlowEdge[],
  selection: GraphSelection,
  _nodes: CodeFlowNode[] = [],
) {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  if (!selection) return { nodeIds, edgeIds };
  if (selection.kind === "node" || selection.kind === "group")
    nodeIds.add(selection.id);
  // Group membership is a presentation hierarchy, not a relationship.
  // Explicit module aliases already resolve to group IDs in projected edges.
  const selectedIds = new Set(nodeIds);
  for (const edge of edges) {
    const connected =
      selection.kind !== "edge"
        ? selectedIds.has(edge.source) || selectedIds.has(edge.target)
        : edge.id === selection.id;
    if (connected) {
      nodeIds.add(edge.source);
      nodeIds.add(edge.target);
      edgeIds.add(edge.id);
    }
  }
  return { nodeIds, edgeIds };
}

export function searchNodes(nodes: DiagramGraphNode[], query: string) {
  const term = query.trim().toLowerCase();
  if (!term) return [];
  return nodes.filter((node) =>
    [node.label, node.path, node.type, node.description].some((value) =>
      value?.toLowerCase().includes(term),
    ),
  );
}
