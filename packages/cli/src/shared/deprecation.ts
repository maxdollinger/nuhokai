/** Which deprecation a node, or a use of its ports, is under: the one answer check and review give. Pure. */
import type { LoadedEntity, LoadedNode, LoadedWorld } from "../load/load-world.ts";
import { leadOf } from "./port-path.ts";

/** A deprecation: the note, and the node or entity that carries it. */
export interface Deprecation {
  /** The note, trimmed: why, and what to use instead. */
  readonly note: string;
  /** The node or entity carrying it. */
  readonly by: LoadedNode | LoadedEntity;
}

/** A deprecation a use of a node meets, with the ports used there that lead to it. */
export interface UseDeprecation extends Deprecation {
  readonly ports: readonly string[];
}

/**
 * The deprecation a node or entity is under (R1): its own note, else that of the nearest dome around it; undefined
 * when neither it nor a dome around it has one. A note that is not a string, or blank, says nothing.
 */
export function deprecationOf(world: LoadedWorld, node: LoadedNode | LoadedEntity): Deprecation | undefined {
  const own: unknown = node.spec.deprecated;
  if (typeof own === "string" && own.trim() !== "") return { note: own.trim(), by: node };
  for (let at = node.parent === null ? undefined : world.nodes[node.parent]; at; ) {
    const note: unknown = at.spec.deprecated;
    if (typeof note === "string" && note.trim() !== "") return { note: note.trim(), by: at };
    at = at.parent === null ? undefined : world.nodes[at.parent];
  }
  return undefined;
}

/**
 * The deprecations a use of `ports` of `target` meets (R2): per port, the first deprecation along the nodes it leads
 * through, so a dome port delegating to a deprecated child or entity, or an inherited port of a deprecated contract,
 * meets that one's; an entity's data port meets the entity's. One entry per node or entity carrying a note, with the
 * ports leading to it, in the ports' order.
 */
export function deprecationsOfUse(
  world: LoadedWorld,
  target: LoadedNode | LoadedEntity,
  ports: readonly string[],
): UseDeprecation[] {
  const met = new Map<LoadedNode | LoadedEntity, UseDeprecation & { ports: string[] }>();
  for (const port of ports) {
    // A port leads through nodes (PortPath), a data port on to its entity; an entity's own data port is the entity.
    const lead = target.kind === "entity" ? undefined : leadOf(world, target, port);
    const along = lead ? [...lead.through, ...(lead.entity ? [lead.entity] : [])] : [target];
    const deprecation = along.map((node) => deprecationOf(world, node)).find((found) => found !== undefined);
    if (!deprecation) continue;
    const entry = met.get(deprecation.by) ?? { ...deprecation, ports: [] };
    entry.ports.push(port);
    met.set(deprecation.by, entry);
  }
  return [...met.values()];
}
