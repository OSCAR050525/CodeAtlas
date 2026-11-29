import type {
  DiagramGraph,
  DiagramGraphEdge,
  DiagramGraphNode,
} from "~/features/diagram/graph";

export type MapEntityKind =
  "file" | "function" | "component" | "subsystem" | "external" | "unknown";
export type ClassificationBasis = "declared_type" | "path_hint" | "unresolved";
export interface MapEntity {
  viewId: string;
  sourceNodeIds: string[];
  kind: MapEntityKind;
  classificationBasis: ClassificationBasis;
  label: string;
  path: string | null;
  description: string | null;
  groupViewId: string;
  originalType: string;
  originalNode: DiagramGraphNode;
}
export interface MapGroup {
  viewId: string;
  sourceGroupId: string | null;
  name: string;
  description: string | null;
  entityIds: string[];
  sourceModuleNodeIds: string[];
  isUnassigned: boolean;
}
export interface MapRelationship {
  id: string;
  source: string;
  target: string;
  originalEdge: DiagramGraphEdge;
}
export interface GraphMap {
  sourceNodes: Record<string, DiagramGraphNode>;
  groups: MapGroup[];
  entities: MapEntity[];
  relationships: MapRelationship[];
  sourceNodeToViewIds: Record<string, string[]>;
  sourceEdgeToViewIds: Record<string, string[]>;
}
export interface GraphMapOptions {
  /** Explicit, fixture-owned aliases only; never inferred from names or paths. */
  moduleNodeGroups?: Readonly<Record<string, string>>;
}

/** Identity of the original relation record, excluding its occurrence ordinal. */
export function sourceEdgeKey(edge: DiagramGraphEdge): string {
  return JSON.stringify([
    edge.from,
    edge.to,
    edge.label,
    edge.description,
    edge.style,
    edge.evidencePath ?? null,
  ]);
}

export function classifyMapEntity(type: string): {
  kind: MapEntityKind;
  classificationBasis: ClassificationBasis;
} {
  const normalized = type.trim().toLowerCase();
  const kind: MapEntityKind =
    normalized === "file"
      ? "file"
      : normalized === "function" || normalized === "method"
        ? "function"
        : ["module", "subsystem", "service", "directory", "package"].includes(
              normalized,
            )
          ? "subsystem"
          : ["external", "actor", "external service"].includes(normalized)
            ? "external"
            : normalized === "component"
              ? "component"
              : "unknown";
  return {
    kind,
    classificationBasis: kind === "unknown" ? "unresolved" : "declared_type",
  };
}

/** Lossless source records plus view-only aliases. Does not mutate the Graph. */
export function projectGraphMap(
  graph: DiagramGraph,
  options: GraphMapOptions = {},
): GraphMap {
  const groups: MapGroup[] = graph.groups.map((group) => ({
    viewId: `group:${group.id}`,
    sourceGroupId: group.id,
    name: group.label,
    description: group.description,
    entityIds: [],
    sourceModuleNodeIds: [],
    isUnassigned: false,
  }));
  const groupLookup = new Map(
    groups.map((group) => [group.sourceGroupId, group]),
  );
  if (groupLookup.size !== groups.length)
    throw new Error("Duplicate group ID.");
  const sourceNodeToViewIds: Record<string, string[]> = {};
  const entities: MapEntity[] = [];
  const ids = new Set<string>();
  for (const node of graph.nodes) {
    if (ids.has(node.id)) throw new Error(`Duplicate node ID: ${node.id}`);
    ids.add(node.id);
    let group = node.groupId ? groupLookup.get(node.groupId) : undefined;
    const aliases = options.moduleNodeGroups;
    const alias =
      aliases && Object.hasOwn(aliases, node.id) ? aliases[node.id] : undefined;
    if (alias !== undefined) {
      if (!group || group.sourceGroupId !== alias)
        throw new Error(`Invalid module alias: ${node.id}`);
      group.sourceModuleNodeIds.push(node.id);
      sourceNodeToViewIds[node.id] = [group.viewId];
      continue;
    }
    if (!group) {
      group = groupLookup.get(null);
      if (!group) {
        group = {
          viewId: "group:__unassigned",
          sourceGroupId: null,
          name: "Unassigned",
          description: "Architecture entities without a valid group.",
          entityIds: [],
          sourceModuleNodeIds: [],
          isUnassigned: true,
        };
        groupLookup.set(null, group);
        groups.push(group);
      }
    }
    group.entityIds.push(node.id);
    sourceNodeToViewIds[node.id] = [node.id];
    entities.push({
      viewId: node.id,
      sourceNodeIds: [node.id],
      ...classifyMapEntity(node.type),
      label: node.label,
      path: node.path,
      description: node.description,
      groupViewId: group.viewId,
      originalType: node.type,
      originalNode: { ...node },
    });
  }
  const occurrences = new Map<string, number>();
  const sourceEdgeToViewIds: Record<string, string[]> = {};
  const relationships = graph.edges.map((edge): MapRelationship => {
    if (!ids.has(edge.from) || !ids.has(edge.to))
      throw new Error(`Unknown edge endpoint: ${edge.from} → ${edge.to}`);
    const identity = sourceEdgeKey(edge);
    const occurrence = occurrences.get(identity) ?? 0;
    occurrences.set(identity, occurrence + 1);
    const id = `edge:${encodeURIComponent(identity)}:${occurrence}`;
    sourceEdgeToViewIds[id] = [id];
    return {
      id,
      source: sourceNodeToViewIds[edge.from]![0]!,
      target: sourceNodeToViewIds[edge.to]![0]!,
      originalEdge: { ...edge },
    };
  });
  return {
    sourceNodes: Object.fromEntries(
      graph.nodes.map((node) => [node.id, { ...node }]),
    ),
    groups,
    entities,
    relationships,
    sourceNodeToViewIds,
    sourceEdgeToViewIds,
  };
}
