import {
  sourceEdgeKey,
  type GraphMap,
  type MapRelationship,
} from "./graph-map";

export const mapLayoutDefaults = {
  nodeWidth: 256,
  nodeHeight: 112,
  padding: 16,
  headerHeight: 80,
  nodeGap: 12,
  groupGap: 88,
};
type Point = { x: number; y: number };
export interface GroupPlacement extends Point {
  width: number;
  height: number;
}
export interface GraphMapLayout {
  groups: Record<string, GroupPlacement>;
  entities: Record<string, Point>;
  componentIds: string[][];
}

/** Deduplicate only layout weights; all source/view relation records survive. */
export function getModuleRelationshipWeights(
  map: GraphMap,
  relationships: readonly MapRelationship[] = map.relationships,
) {
  const owner = new Map<string, string>();
  const adjacency = new Map(
    map.groups.map((group) => [group.viewId, new Map<string, number>()]),
  );
  for (const group of map.groups) {
    owner.set(group.viewId, group.viewId);
    for (const id of group.entityIds) owner.set(id, group.viewId);
  }
  const seen = new Set<string>();
  for (const edge of relationships) {
    if (
      ["contains", "contained_by", "belongs_to"].includes(
        edge.originalEdge.label?.trim().toLowerCase() ?? "",
      )
    )
      continue;
    const a = owner.get(edge.source);
    const b = owner.get(edge.target);
    if (!a || !b || a === b) continue;
    const key = sourceEdgeKey(edge.originalEdge);
    if (seen.has(key)) continue;
    seen.add(key);
    adjacency.get(a)!.set(b, (adjacency.get(a)!.get(b) ?? 0) + 1);
    adjacency.get(b)!.set(a, (adjacency.get(b)!.get(a) ?? 0) + 1);
  }
  return adjacency;
}

/** Relations guide proximity only, never execution order. All slots are disjoint. */
export function layoutGraphMap(
  map: GraphMap,
  relationships: readonly MapRelationship[] = map.relationships,
  options: Partial<typeof mapLayoutDefaults> = {},
): GraphMapLayout {
  const config = { ...mapLayoutDefaults, ...options };
  if (
    Object.values(config).some(
      (value) => !Number.isFinite(value) || value < 0,
    ) ||
    config.nodeWidth === 0 ||
    config.nodeHeight === 0
  )
    throw new Error("Invalid map layout dimensions.");
  const groups: GraphMapLayout["groups"] = {};
  const entities: GraphMapLayout["entities"] = {};
  for (const group of map.groups) {
    groups[group.viewId] = {
      x: 0,
      y: 0,
      width: config.nodeWidth + config.padding * 2,
      height:
        config.headerHeight +
        config.padding +
        group.entityIds.length * config.nodeHeight +
        Math.max(0, group.entityIds.length - 1) * config.nodeGap,
    };
    group.entityIds.forEach((id, index) => {
      entities[id] = {
        x: config.padding,
        y: config.headerHeight + index * (config.nodeHeight + config.nodeGap),
      };
    });
  }
  const adjacency = getModuleRelationshipWeights(map, relationships);
  const degree = (id: string) =>
    [...adjacency.get(id)!.values()].reduce((sum, n) => sum + n, 0);
  const compare = (a: string, b: string) =>
    degree(b) - degree(a) || (a < b ? -1 : a > b ? 1 : 0);
  const remaining = new Set([...adjacency.keys()].sort(compare));
  const components: string[][] = [];
  while (remaining.size) {
    const seed = remaining.values().next().value!;
    const queue = [seed];
    remaining.delete(seed);
    for (let index = 0; index < queue.length; index++) {
      for (const next of [...adjacency.get(queue[index]!)!.keys()].sort(
        compare,
      )) {
        if (remaining.delete(next)) queue.push(next);
      }
    }
    components.push(queue);
  }
  const slotWidth =
    Math.max(0, ...Object.values(groups).map((g) => g.width)) + config.groupGap;
  const slotHeight =
    Math.max(0, ...Object.values(groups).map((g) => g.height)) +
    config.groupGap;
  const shelfColumns = Math.ceil(Math.sqrt(map.groups.length));
  let offsetX = 0;
  let offsetY = 0;
  let shelfHeight = 0;
  for (const component of components) {
    const placed = new Map<string, Point>();
    const occupied = new Set<string>();
    const slots = Math.ceil(Math.sqrt(component.length));
    if (offsetX > 0 && offsetX + slots > shelfColumns) {
      offsetX = 0;
      offsetY += shelfHeight;
      shelfHeight = 0;
    }
    for (const id of component) {
      const candidates: Array<Point & { score: number }> = [];
      for (let y = 0; y < slots; y++)
        for (let x = 0; x < slots; x++) {
          if (occupied.has(`${x},${y}`)) continue;
          let score = (x + y) * 0.01;
          for (const [other, weight] of adjacency.get(id)!) {
            const p = placed.get(other);
            if (p) score += weight * (Math.abs(p.x - x) + Math.abs(p.y - y));
          }
          candidates.push({ x, y, score });
        }
      candidates.sort((a, b) => a.score - b.score || a.y - b.y || a.x - b.x);
      const point = candidates[0]!;
      placed.set(id, point);
      occupied.add(`${point.x},${point.y}`);
      groups[id]!.x = (offsetX + point.x) * slotWidth;
      groups[id]!.y = (offsetY + point.y) * slotHeight;
    }
    offsetX += Math.max(...[...placed.values()].map((p) => p.x)) + 1;
    shelfHeight = Math.max(
      shelfHeight,
      Math.max(...[...placed.values()].map((p) => p.y)) + 1,
    );
  }
  return { groups, entities, componentIds: components };
}
