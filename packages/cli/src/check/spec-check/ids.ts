import type { LoadedEntity, LoadedNode, LoadedWorld } from "../../load/load-world.ts";

/**
 * The loaded world's ids as the rules see them: which are duplicated, and the node or entity behind each unique one.
 * Nodes and entities share one id space.
 */
export interface Ids {
  /**
   * Ids held by more than one reachable node or entity, or by the world and one of them: SpecCheck R1's, every other
   * rule skips them.
   */
  readonly duplicated: ReadonlySet<string>;
  /** The node holding a unique id; undefined for a duplicated or unknown one, or an entity's. */
  byId(id: string): LoadedNode | undefined;
  /** The entity holding a unique id; undefined for a duplicated or unknown one, or a node's. */
  entityById(id: string): LoadedEntity | undefined;
}

/** The ids of a loaded world, the world's own counted. */
export function idsOf(world: LoadedWorld): Ids {
  const counts = new Map<string, number>([[world.id, 1]]);
  for (const { spec } of [...world.nodes, ...world.entities]) counts.set(spec.id, (counts.get(spec.id) ?? 0) + 1);
  const duplicated = new Set([...counts].filter(([, count]) => count > 1).map(([id]) => id));
  const unique = new Map(
    world.nodes.filter((node) => !duplicated.has(node.spec.id)).map((node) => [node.spec.id, node]),
  );
  const entities = new Map(
    world.entities.filter((entity) => !duplicated.has(entity.spec.id)).map((entity) => [entity.spec.id, entity]),
  );
  return { duplicated, byId: (id) => unique.get(id), entityById: (id) => entities.get(id) };
}
