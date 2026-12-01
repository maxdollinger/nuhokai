/**
 * Where a use of a node's port leads: the one walk check, review and deprecation share (PortPath R1). Pure. The map's
 * scene.js walks the other way, from an entity to the ports leading to it, and mirrors the same steps.
 */
import type { NodeSpec, Port } from "@nuhokai/world/node-spec";
import type { LoadedEntity, LoadedNode, LoadedWorld } from "../load/load-world.ts";

/** Where a port leads: the nodes it passes through, the entity it ends at, and the port record on the used node. */
export interface Lead {
  /** The used node, then each node a dome port's delegate or an inherited port leads to, in order. */
  readonly through: readonly LoadedNode[];
  /** The entity a data port ends at, down dome ports' delegates; absent for any other port. */
  readonly entity?: LoadedEntity;
  /** The port as the used node has it, its own or inherited from a contract; absent when it has none of that name. */
  readonly port?: Port;
}

/** The port named `name` a node declares itself, if any. */
function declared(spec: NodeSpec, name: string): Port | undefined {
  return (Array.isArray(spec.ports) ? spec.ports : []).find((port) => port?.name === name);
}

/** A node's port by name: its own, else one it inherits from a contract it implements. */
export function portOf(world: LoadedWorld, node: LoadedNode, name: string): Port | undefined {
  const own = declared(node.spec, name);
  if (own) return own;
  for (const contract of node.contracts) {
    const port = contract === null ? undefined : declared(world.nodes[contract]?.spec ?? ({} as NodeSpec), name);
    if (port) return port;
  }
  return undefined;
}

/**
 * Where a use of `port` of `node` leads (PortPath R1): the node, then down each dome port's delegate to the child that
 * handles it, or to the contract an inherited port comes from, until a node declares the port itself; a dome's data
 * port ends at its entity child. A port neither declared nor inherited ends at the node; a delegate cycle in an
 * unchecked world ends where it repeats.
 */
export function leadOf(world: LoadedWorld, node: LoadedNode, port: string): Lead {
  const through: LoadedNode[] = [];
  const seen = new Set<string>();
  let entity: LoadedEntity | undefined;
  let at: LoadedNode | undefined = node;
  let name = port;
  while (at) {
    const key = `${at.index} ${name}`;
    if (seen.has(key)) break;
    seen.add(key);
    through.push(at);
    const own = declared(at.spec, name);
    if (own?.delegate) {
      const { to, port: handled } = own.delegate;
      entity = at.entities.map((child) => world.entities[child]).find((child) => child?.spec.id === to);
      if (entity) break;
      at = at.children.map((child) => world.nodes[child]).find((child) => child?.spec.id === to);
      name = handled;
    } else if (own) {
      at = undefined;
    } else {
      at = at.contracts
        .map((contract) => (contract === null ? undefined : world.nodes[contract]))
        .find((contract) => contract && declared(contract.spec, name));
    }
  }
  const found = portOf(world, node, port);
  return { through, ...(entity ? { entity } : {}), ...(found ? { port: found } : {}) };
}
