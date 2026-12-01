import type { EntitySpec, NodeSpec } from "@nuhokai/world/node-spec";
import type { LoadedNode, LoadedWorld } from "../load/load-world.ts";
import { oneLine } from "../shared/failure.ts";
import { childrenOf } from "../shared/node-path.ts";
import { nameInProject } from "../shared/world-path.ts";

/** What a node without source prints in the source field. */
const NO_SOURCE = "(none)";
/** What marks an entity's path: data, not a node. */
const ENTITY = "◆ ";

/**
 * The tree's lines, one per node in walk order: `path | source | what Why: why`, the why left out when there is none. Without a start, the top-level nodes
 * and their descendants down to `level` (a top-level node counting as 1); with one, the start itself, then its
 * descendants down to `level` below it. `level` 0 prints every descendant. A printed dome whose children are not
 * printed shows `/ (<n>)` after its path, n counting its nodes and entities. Entities print among their siblings, after
 * the nodes, their path marked `◆ `. Sources are named from the cwd through the project directory `root`.
 */
export function renderTree(world: LoadedWorld, root: string, start: number | null, level: number): string[] {
  const lines: string[] = [];
  const entities = (positions: readonly number[]) => {
    for (const position of positions) {
      const entity = world.entities[position];
      if (entity) lines.push(line(root, entity.spec, `${ENTITY}${entity.path}`));
    }
  };
  const visit = (node: LoadedNode | undefined, depth: number) => {
    if (!node) return;
    const open = level === 0 || depth < level;
    const inside = node.children.length + node.entities.length;
    const collapsed = inside > 0 && !open;
    lines.push(line(root, node.spec, `${node.path}${collapsed ? `/ (${inside})` : ""}`));
    if (!open) return;
    for (const child of childrenOf(world, node.index)) visit(child, depth + 1);
    entities(node.entities);
  };
  if (start === null) {
    for (const top of childrenOf(world, null)) visit(top, 1);
    entities(world.topEntities);
  } else visit(world.nodes[start], 0);
  return lines;
}

/** The tree of the entity at `position`: its one line, as renderTree prints it among its siblings. */
export function renderEntity(world: LoadedWorld, root: string, position: number): string[] {
  const entity = world.entities[position];
  return entity ? [line(root, entity.spec, `${ENTITY}${entity.path}`)] : [];
}

/** One node's line, each field on one line; an unchecked world's odd fields print as best they can, never crash. */
function line(root: string, spec: NodeSpec | EntitySpec, path: string): string {
  const entries = Array.isArray(spec?.source) ? spec.source.filter((entry) => typeof entry === "string") : [];
  const source = entries.length > 0 ? entries.map((entry) => nameInProject(root, entry)).join(", ") : NO_SOURCE;
  const what = typeof spec?.what === "string" ? spec.what : "";
  const why = typeof spec?.why === "string" && spec.why.trim() !== "" ? ` Why: ${spec.why}` : "";
  return [path, source, `${what}${why}`].map(oneLine).join(" | ");
}
