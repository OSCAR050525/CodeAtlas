import {
  getNeighborhood,
  type CodeFlowNode,
  type CodeFlowEdge,
  type GraphSelection,
} from "./graph-adapter";

export type ExplorationCenter = Exclude<
  GraphSelection,
  { kind: "edge"; id: string } | null
>;
export interface GraphExploration {
  center: ExplorationCenter;
  /** Navigation steps along actual relations; not a transitive search radius. */
  step: number;
}

export function exploreFrom(
  previous: GraphExploration | null,
  center: ExplorationCenter,
  edges: CodeFlowEdge[],
): GraphExploration {
  if (previous?.center.id === center.id) return previous;
  const connected =
    previous && getNeighborhood(edges, previous.center).nodeIds.has(center.id);
  return { center, step: connected ? previous.step + 1 : 1 };
}

/** Ancestors preserve React Flow parenting but are never semantic neighbors. */
export function getExplorationSubgraph(
  nodes: CodeFlowNode[],
  edges: CodeFlowEdge[],
  exploration: GraphExploration,
  selection: GraphSelection = null,
) {
  const related = getNeighborhood(edges, exploration.center);
  const visibleNodeIds = new Set(related.nodeIds);
  // Selecting from Explorer/search may inspect an entity outside the local
  // scope. Reveal that selection without silently moving the exploration center.
  if (selection?.kind === "node" || selection?.kind === "group")
    visibleNodeIds.add(selection.id);
  if (selection?.kind === "edge") {
    const edge = edges.find((item) => item.id === selection.id);
    if (edge) {
      visibleNodeIds.add(edge.source);
      visibleNodeIds.add(edge.target);
    }
  }
  const byId = new Map(nodes.map((node) => [node.id, node]));
  for (const id of [...visibleNodeIds]) {
    let parentId = byId.get(id)?.parentId;
    const visited = new Set([id]);
    while (parentId && !visited.has(parentId)) {
      visited.add(parentId);
      visibleNodeIds.add(parentId);
      parentId = byId.get(parentId)?.parentId;
    }
  }
  return {
    ...related,
    visibleNodeIds,
    visibleEdgeIds: new Set([
      ...related.edgeIds,
      ...(selection?.kind === "edge" ? [selection.id] : []),
    ]),
  };
}
