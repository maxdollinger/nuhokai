import { CliError } from "./failure.ts";
import { suggestedCommand } from "./world-path.ts";

/**
 * A node as the hierarchy knows it, by position: its name, parent, children (nodes, then entities) and path.
 * LoadWorld's nodes are these.
 */
export interface HierarchyNode {
  readonly kind: "node";
  readonly index: number;
  readonly spec: { readonly name: string };
  readonly parent: number | null;
  readonly children: readonly number[];
  /** Its direct entity children's positions in the world's `entities`. */
  readonly entities: readonly number[];
  readonly path: string;
}

/** An entity as the hierarchy knows it, by position: its name, parent node and path. LoadWorld's entities are these. */
export interface HierarchyEntity {
  readonly kind: "entity";
  readonly index: number;
  readonly spec: { readonly name: string };
  readonly parent: number | null;
  readonly path: string;
}

/** A world's hierarchy: its nodes and entities by position, and the top level's positions of each. */
export interface Hierarchy<N extends HierarchyNode = HierarchyNode> {
  readonly nodes: readonly N[];
  readonly top: readonly number[];
  readonly entities: readonly HierarchyEntity[];
  readonly topEntities: readonly number[];
}

/** A node or an entity, by position in the world's `nodes` or `entities`: what a path names, what a uses edge reaches. */
export type ComponentRef = { readonly node: number } | { readonly entity: number };

/** What a path names (NodePath R6). */
export type Found = ComponentRef;

/**
 * Whether a node is a dome: it holds nodes or entities. The one answer to the format's rule that a node holding
 * anything, an entity included, is a dome.
 */
export function isDome(node: { readonly children: readonly number[]; readonly entities: readonly number[] }): boolean {
  return partsOf(node) > 0;
}

/** How many components a node holds directly: its nodes and its entities. */
export function partsOf(node: { readonly children: readonly number[]; readonly entities: readonly number[] }): number {
  return node.children.length + node.entities.length;
}

/** A component's path: its parent's path and its name joined with `/`, its name alone at the top level (NodePath R1). */
export function joinPath(parentPath: string | undefined, name: string): string {
  return parentPath === undefined ? name : `${parentPath}/${name}`;
}

/** One child in a path's walk: a node, which may hold more, or an entity, which holds nothing. */
interface Member {
  readonly name: string;
  readonly path: string;
  readonly node?: HierarchyNode;
  readonly entity?: number;
}

/** The direct children of a node, or the top level for null, in list order. */
export function childrenOf<N extends HierarchyNode>(world: Hierarchy<N>, parent: number | null): N[] {
  const positions = parent === null ? world.top : (world.nodes[parent]?.children ?? []);
  return positions.flatMap((index) => world.nodes[index] ?? []);
}

/** Whether `ancestor` contains `node`, at any depth. */
export function isAncestor(world: Hierarchy, ancestor: HierarchyNode, node: HierarchyNode): boolean {
  for (let at = node.parent; at !== null; at = world.nodes[at]?.parent ?? null) if (at === ancestor.index) return true;
  return false;
}

/**
 * Each node's hierarchy path, in the order given: the names from the top level down, joined with `/`
 * (`Check/SpecCheck`), a top-level node's path its name alone. Built from parents by position, never by id,
 * so duplicate ids cannot misplace a node; a parent comes before its children.
 */
export function nameNodes(nodes: readonly { readonly name: string; readonly parent: number | null }[]): string[] {
  const paths: string[] = [];
  for (const { name, parent } of nodes) paths.push(joinPath(parent === null ? undefined : paths[parent], name));
  return paths;
}

/** The children of a node, or the top level for null: its nodes in list order, then its entities, as Tree prints them. */
function membersOf(world: Hierarchy, parent: number | null): Member[] {
  const nodes = childrenOf(world, parent).map((node): Member => ({ name: node.spec.name, path: node.path, node }));
  const positions = parent === null ? world.topEntities : (world.nodes[parent]?.entities ?? []);
  const entities = positions.flatMap((index): Member[] => {
    const entity = world.entities[index];
    return entity ? [{ name: entity.spec.name, path: entity.path, entity: index }] : [];
  });
  return [...nodes, ...entities];
}

/**
 * The node a typed hierarchy path names, as findComponent finds it; a path naming an entity is one CliError saying
 * so, for the commands that take a node only.
 */
export function findNode(world: Hierarchy, typed: string, root: string): number {
  const found = findComponent(world, typed, root);
  if ("entity" in found) throw new CliError(`'${typed}' is an entity, not a node; name a node`);
  return found.node;
}

/**
 * NodePath R3, R6: the node or entity a typed hierarchy path names: exact and case-sensitive, one segment at a time from the top
 * level, a dome's nodes and entities alike; one trailing `/` allowed, as Tree prints a collapsed dome. Otherwise one
 * CliError naming the command for the closest match among nodes and entities (the rest of the path corrected as far as
 * it goes), or the command listing the deepest node found; an entity holds nothing, so a path going on below one is a
 * CliError saying so; two siblings sharing a segment's name are one CliError naming nuhokai check. Commands in a
 * message carry `--path <root>` unless `root` is the cwd, so they run as printed.
 */
export function findComponent(world: Hierarchy, typed: string, root: string): Found {
  const command = (name: string, ...args: string[]) => suggestedCommand(name, args, root);
  const path = typed.endsWith("/") ? typed.slice(0, -1) : typed;
  const segments = path.split("/");
  if (path === "" || segments.some((segment) => segment === "")) {
    throw new CliError(
      `no node '${typed}'; a node path is names joined by single /, as ${command("tree")} prints them`,
    );
  }
  let parent: HierarchyNode | undefined;
  for (const [depth, segment] of segments.entries()) {
    const siblings = membersOf(world, parent?.index ?? null);
    const matches = siblings.filter((member) => member.name === segment);
    if (matches.length > 1) {
      const here = segments.slice(0, depth + 1).join("/");
      throw new CliError(`'${here}' names ${matches.length} siblings; ${command("check")} reports the clash`);
    }
    const [match] = matches;
    if (match?.entity !== undefined) {
      if (depth === segments.length - 1) return { entity: match.entity };
      throw new CliError(`no node '${typed}': ${match.path} is an entity, which holds nothing`);
    }
    if (match?.node !== undefined) {
      parent = match.node;
      continue;
    }
    if ([...world.nodes, ...world.entities].some((known) => known.path === path)) {
      throw new CliError(`no node '${typed}': a name on it holds /, which a node path cannot address; rename the node`);
    }
    const names = (members: readonly Member[]) => members.map((member) => member.name);
    const closest = closestName(segment, names(siblings));
    if (closest === undefined) {
      const list =
        parent === undefined
          ? `${command("tree")} lists the top level`
          : `${command("tree", parent.path)} lists its children`;
      throw new CliError(`no node '${typed}'; ${list}`);
    }
    // Correct the rest of the path too, as far as each segment has an equal or close name.
    let corrected = parent === undefined ? closest : `${parent.path}/${closest}`;
    let at = siblings.find((member) => member.name === closest);
    for (const next of segments.slice(depth + 1)) {
      const below = at?.node === undefined ? [] : membersOf(world, at.node.index);
      const name = names(below).includes(next) ? next : closestName(next, names(below));
      if (name === undefined) break;
      corrected = `${corrected}/${name}`;
      at = below.find((member) => member.name === name);
    }
    throw new CliError(`no node '${typed}'; did you mean ${command("tree", corrected)}?`);
  }
  // segments is never empty, so the loop chose a node.
  return { node: (parent as HierarchyNode).index };
}

/**
 * The name closest to a segment that matched nothing: one equal ignoring case, else the smallest edit distance
 * (ignoring case) up to a third of the segment's length; ties in walk order. Undefined when none is close.
 */
function closestName(segment: string, names: readonly string[]): string | undefined {
  const wanted = segment.toLowerCase();
  const sameCase = names.find((name) => name.toLowerCase() === wanted);
  if (sameCase !== undefined) return sameCase;
  const limit = Math.floor(segment.length / 3);
  let best: { name: string; distance: number } | undefined;
  for (const name of names) {
    const distance = editDistance(wanted, name.toLowerCase());
    if (distance <= limit && (best === undefined || distance < best.distance)) best = { name, distance };
  }
  return best?.name;
}

/** Levenshtein distance: insertions, deletions and substitutions, one each. */
function editDistance(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = (previous[j - 1] ?? 0) + (a[i - 1] === b[j - 1] ? 0 : 1);
      current.push(Math.min((previous[j] ?? 0) + 1, (current[j - 1] ?? 0) + 1, substitution));
    }
    previous = current;
  }
  return previous[b.length] ?? 0;
}
