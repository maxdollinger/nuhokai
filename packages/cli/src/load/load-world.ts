/**
 * The world as plain data, read and never run: the CLI's pinned checker parses every world file and resolves each
 * name to its declaration, and the calls a world file may make (node, .edges, defineWorld, tbd.call, tbd.event,
 * inherited) are read as data. Nothing in a world file runs, so import cycles do not matter and the loader needs no
 * sandbox.
 *
 * It reads what TypeCheck R2 allows: literals, objects, arrays, spreads, string `+` and templates, `as const`,
 * consts, imports between world files, and arrow functions whose body is an expression or one `return`. Anything
 * else is a CliError at its file and line.
 */
import { type Dirent, existsSync, readdirSync, realpathSync, type Stats, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { Edge, EntitySpec, NodeSpec, Port, UsesEdge } from "@nuhokai/world/node-spec";
import type { SourceFile } from "typescript/unstable/ast";
import { checkerPath, withChecker } from "../shared/checker-client.ts";
import { errorLine, oneLine } from "../shared/failure.ts";
import { requireWorld } from "../shared/inspect.ts";
import { type ComponentRef, joinPath, nameNodes } from "../shared/node-path.ts";
import { SHAPE_KEYS } from "../shared/shapes.ts";
import { isInside, nameInWorld, WORLD_GENERATED_DIR, WORLD_INDEX } from "../shared/world-path.ts";
import {
  type At,
  DataPortV,
  EntityV,
  Fn,
  InheritedV,
  type Line,
  LoadError,
  NodeV,
  PlaceholderV,
  PortV,
  plain,
  positionIn,
  Reader,
  type Rec,
  type SourcePlaces,
  shape,
  type Val,
  valueInWords,
  WorldV,
} from "./reader.ts";

export { type Line, LoadError, type SourcePlaces };

/** A `tbd` placeholder: no edge, because it has no target; one per tbd object, with every node that uses it. */
export interface Placeholder {
  readonly kind: "call" | "event";
  readonly description: string;
  /** Its export name, picked as a node's is; absent if no world file exports it (an inline tbd). */
  readonly name?: string;
  /** Node ids, in the order the nodes first use it. */
  readonly users: string[];
}

/** One place a node or entity is listed: in a dome's children, or in the world's (`parent` null). */
export interface Listing {
  /** What is listed: a node or an entity. */
  readonly kind: "node" | "entity";
  /** Its id. */
  readonly node: string;
  readonly parent: string | null;
  /** The file the list was written in: its owner's node() or defineWorld call's. */
  readonly file: string;
  /** The line the item was written on in `file` (or the `...spread` that brought it in), when it is there. */
  readonly line?: number;
}

/** An exported node or entity the walk from the world never reaches. */
export interface Orphan {
  readonly kind: "node" | "entity";
  readonly id: string;
  readonly name: string;
  /** The defining file, else the first that exports it, named from the cwd. */
  readonly file: string;
  /** Its node() call's line, when that call is in `file`. */
  readonly line?: number;
}

/**
 * Where each spec item was written in the node's file (R15), by line: the what and the why, and one entry per port,
 * requirement, test case, decision and uses edge, in the NodeSpec's order (an edge at its first item); a spread-in
 * item at its `...spread`. An entry is undefined where the item was written in another file.
 */
export interface SpecPlaces {
  readonly what?: number;
  readonly why?: number;
  readonly ports: readonly (number | undefined)[];
  readonly requirements: readonly (number | undefined)[];
  readonly testCases: readonly (number | undefined)[];
  readonly decisions: readonly (number | undefined)[];
  readonly uses: readonly (number | undefined)[];
}

/**
 * A uses edge's target: a node or an entity (by its data port), by position in `nodes` or `entities`; null for one
 * the walk never reaches, an orphan (R14, R18).
 */
export type UseTarget = ComponentRef | null;

/** Where an entity's items were written in its file, by line: what, why and each field, in order. */
export interface EntityPlaces {
  readonly what?: number;
  readonly why?: number;
  readonly fields: readonly (number | undefined)[];
}

/** A reachable entity as loaded: its EntitySpec, where it sits in the hierarchy, and where it is defined (R16). */
export interface LoadedEntity {
  /** What it is, so code tells it from a node by this alone. */
  readonly kind: "entity";
  /** Its position in the world's `entities`. */
  readonly index: number;
  readonly spec: EntitySpec;
  /** Its parent's position in `nodes`, null at the top level. */
  readonly parent: number | null;
  /** Its hierarchy path from the world, `Shop/Orders/Order`, as a node's. */
  readonly path: string;
  /** Its defining file (R2), named from the cwd. */
  readonly file: string;
  /** The line of its entity() call; absent when the defining file is not the one holding the call. */
  readonly line?: number;
  /** Where its source and each entry were written in `file`, when it holds the call. */
  readonly source?: SourcePlaces;
  /** Where its what, why and fields were written in `file`, when it holds the call. */
  readonly places?: EntityPlaces;
}

/** A reachable node as loaded: its NodeSpec, where it sits in the hierarchy, and where it is defined. */
export interface LoadedNode {
  /** What it is, so code tells it from an entity by this alone. */
  readonly kind: "node";
  /** Its position in the world's `nodes`. */
  readonly index: number;
  readonly spec: NodeSpec;
  /** Its parent's position in `nodes`, null at the top level; unambiguous under duplicate ids. */
  readonly parent: number | null;
  /** Its direct node children's positions in `nodes`, in list order. */
  readonly children: readonly number[];
  /** Its direct entity children's positions in `entities`, in list order. */
  readonly entities: readonly number[];
  /**
   * Its uses edges' targets, in its edges' order: `uses[i]` is `spec.edges[i]`'s, as uses edges come first; a node,
   * an entity whose data port it uses, or null for one the walk never reaches, an orphan (R14).
   */
  readonly uses: readonly UseTarget[];
  /** Its implements edges' contracts by position, in its edges' order; null for one the walk never reaches (R14). */
  readonly contracts: readonly (number | null)[];
  /** Its hierarchy path from the world, `Check/SpecCheck`, as NodePath names it: how every command names a node. */
  readonly path: string;
  /** Its defining file (R2), named from the cwd. */
  readonly file: string;
  /** The line of its node() call; absent when the defining file is not the one holding the call. */
  readonly line?: number;
  /** Where its source and each entry were written in `file`, when it holds the call. */
  readonly source?: SourcePlaces;
  /** Where each spec item was written in `file`, when it holds the call (R15). */
  readonly places?: SpecPlaces;
}

/** The world as data: what `map` draws, `check` judges and `tree` prints. */
export interface LoadedWorld {
  /** The world's own id, as `defineWorld` holds it; per-world state is keyed by it. */
  readonly id: string;
  /** The world file, nuhokai/index.ts, named from the cwd: where findings about the world point. */
  readonly file: string;
  /**
   * The file holding the defineWorld call, named from the cwd: `file` itself, or a world file it re-exports the
   * world from. Findings about the world's own fields point here, at `line`.
   */
  readonly definedIn: string;
  /** The defineWorld call's line in `definedIn`. */
  readonly line?: number;
  /** Where the world's source was written in `definedIn`. */
  readonly sourcePlaces?: SourcePlaces;
  /** The world's name, as given; absent if it is no string. */
  readonly name?: string;
  /** The world's source, as given; absent if it is no list. */
  readonly source?: readonly unknown[];
  /** Depth-first from the world: a parent before its children, children in list order, each node once. */
  readonly nodes: readonly LoadedNode[];
  /** The top-level nodes' positions in `nodes`, in the world's list order. */
  readonly top: readonly number[];
  /** Depth-first from the world, as `nodes`: an entity after its parent, in list order, each once. */
  readonly entities: readonly LoadedEntity[];
  /** The top-level entities' positions in `entities`, in the world's list order. */
  readonly topEntities: readonly number[];
  /** Ordered by first use. */
  readonly placeholders: Placeholder[];
  /** Every listing in walk order, a repeat included: what `nodes` drops, check reports. */
  readonly listings: Listing[];
  /** In sorted file order, each once. */
  readonly orphans: Orphan[];
}

/**
 * Every world file, from the world folder with `/` separators, sorted: all `.ts` but `.generated/`, `.d.ts` and tests.
 * Symlinks are followed, but never into a directory already on the way down, so a symlink loop is walked once; a
 * link that cannot be resolved, or that leads outside the project directory and the world folder, is a load error
 * naming it.
 */
function worldFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, path: string, above: ReadonlySet<string>) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const name = path ? `${path}/${entry.name}` : entry.name;
      const at = join(dir, entry.name);
      let kind: Stats | Dirent | undefined = entry;
      if (entry.isSymbolicLink()) {
        try {
          kind = statSync(at, { throwIfNoEntry: false });
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          throw new LoadError(
            nameInWorld(root, name),
            undefined,
            `the symlink cannot be resolved (${String(code ?? errorLine(error))})`,
          );
        }
        // A world reads only what the project holds: a link out of it would pull any .ts on the machine into output.
        const real = kind ? realpathSync(at) : undefined;
        if (real !== undefined && !inside.some((boundary) => isInside(real, boundary))) {
          throw new LoadError(
            nameInWorld(root, name),
            undefined,
            "the symlink leads outside the project directory; a world reads only files inside it",
          );
        }
      }
      if (kind?.isDirectory()) {
        const real = realpathSync(at);
        if (name !== WORLD_GENERATED_DIR && !above.has(real)) walk(at, name, new Set([...above, real]));
      } else if (kind?.isFile() && name.endsWith(".ts") && !name.endsWith(".d.ts") && !name.endsWith(".test.ts")) {
        files.push(name);
      }
    }
  };
  const dir = nameInWorld(root);
  // nuhokai/ may itself be a symlink to a directory (Inspect): what lies under it is the world's too.
  const inside = [realpathSync(root), realpathSync(dir)];
  walk(dir, "", new Set([realpathSync(dir)]));
  return files.sort();
}

/** The loader's own tsconfig, in the world folder but only in the checker's memory: never written, so never in the way. */
const LOADER_TSCONFIG = ".nuhokai-load.tsconfig.json";

/** What the loader's own project needs: the files parsed and their imports resolved, nothing type-checked. */
const READ_OPTIONS = {
  target: "ES2022",
  module: "ESNext",
  moduleResolution: "bundler",
  allowImportingTsExtensions: true,
  noEmit: true,
  noLib: true,
  types: [],
};

/**
 * Load the world at `root`, the project directory as named from the cwd: read every world file with the pinned
 * checker and nuhokai/tsconfig.json, and answer the world as its id, name, source, nodes (each with its
 * NodeSpec, place in the hierarchy and defining file), tbd placeholders, listings and orphans. Runs, writes and prompts nothing, and checks no rule. Every failure
 * is one CliError naming the file from the cwd. `checker` finds the checker, as for TypeCheck.
 */
export async function loadWorld(root: string, checker: () => string = checkerPath): Promise<LoadedWorld> {
  // No world, or something else at nuhokai/: the same error every command gives, naming init.
  requireWorld(root);
  const worldFile = nameInWorld(root, WORLD_INDEX);
  if (!existsSync(worldFile)) throw new LoadError(worldFile, undefined, "not found; it is the world's entry point");
  const paths = worldFiles(root).map((path) => nameInWorld(root, path));
  const names = new Map<string, string>();
  for (const name of paths) {
    names.set(resolve(name), name);
    names.set(realpathSync(name), name);
  }

  // The loader's own project: exactly the world files, no lib, whatever nuhokai/tsconfig.json says or whether it is
  // there. Reading needs only the files parsed and their names resolved; type-checking is TypeCheck's. The checker
  // reads its tsconfig from memory, so nothing is written, in the project or elsewhere, and nothing is left behind.
  const config = resolve(nameInWorld(root), LOADER_TSCONFIG);
  const virtual = new Map([
    [config, JSON.stringify({ compilerOptions: READ_OPTIONS, files: paths.map((name) => resolve(name)) })],
  ]);
  return withChecker({ root, config, name: nameInWorld(root), checker: checker(), virtual }, async (project) => {
    const program = project.program;
    const files = await Promise.all(
      paths.map(async (name): Promise<[string, SourceFile]> => {
        const file = (await program.getSourceFile(resolve(name))) ?? (await program.getSourceFile(realpathSync(name)));
        if (!file) throw new LoadError(name, undefined, "the type checker did not read it");
        return [name, file];
      }),
    );
    // A file that does not parse is a load error at its first syntax error.
    const syntax = await Promise.all(files.map(([, file]) => program.getSyntacticDiagnostics(file.fileName)));
    for (const [at, [name, file]] of files.entries()) {
      const first = syntax[at]?.[0];
      if (first) throw new LoadError(name, positionIn(file, first.pos), oneLine(first.text));
    }
    const reader = new Reader(project, names);
    await reader.prepare(files.map(([, file]) => file));
    for (const [, file] of files) await reader.readStatements(file);
    return worldOf(reader, files, worldFile);
  });
}

/** What the exports say about a node or placeholder (R2): its name, and the file errors about it name. */
interface Named {
  readonly name: string;
  readonly file: string;
}

/** Each world file's exports, in sorted file order. */
type Modules = readonly (readonly [file: string, exports: readonly [string, Val][]])[];

/** What building the world needs at every step: the reader, the world file, and the export names of nodes, entities and placeholders. */
interface Context {
  readonly reader: Reader;
  /** The world file, nuhokai/index.ts, named from the cwd. */
  readonly worldFile: string;
  readonly nodeNames: ReadonlyMap<NodeV | EntityV, Named>;
  readonly placeholderNames: ReadonlyMap<PlaceholderV, Named>;
}

/** A node as the walk placed it, under its parent (null at the top level). */
interface Placed {
  readonly node: NodeV;
  readonly parent: NodeV | null;
}

/** An entity as the walk placed it, under its parent (null at the top level). */
interface PlacedEntity {
  readonly entity: EntityV;
  readonly parent: NodeV | null;
}

/** R2: each value `is` picks, named by the defining file's export, else the first export in sorted file order. */
function namesOf<T extends NodeV | EntityV | PlaceholderV>(
  modules: Modules,
  is: (value: Val) => value is T,
): Map<T, Named> {
  const named = new Map<T, Named>();
  for (const definersOnly of [true, false]) {
    for (const [file, exports] of modules) {
      for (const [exported, value] of exports) {
        if (exported === "default" || !is(value) || named.has(value)) continue;
        if (!definersOnly || file === value.at.file) named.set(value, { name: exported, file: value.at.file });
      }
    }
  }
  return named;
}

/** The file errors about a node or entity name (R2); the world file for the world itself. */
function fileOf(context: Context, node: NodeV | EntityV | null): string {
  return node ? (context.nodeNames.get(node)?.file ?? node.at.file) : context.worldFile;
}

/** A node's or entity's name: its export name (R2), else its id. */
function nodeName(context: Context, node: NodeV | EntityV): string {
  return context.nodeNames.get(node)?.name ?? node.id;
}

/**
 * R6: index.ts's default export, which must be a world with a string id and a list of children; an error about the id
 * or children is at that property, in the file defineWorld is written in.
 */
function worldIn(
  reader: Reader,
  modules: Modules,
  worldFile: string,
): { at: At; def: Rec; id: string; children: readonly Val[] } {
  const world = modules.find(([file]) => file === worldFile)?.[1].find(([exported]) => exported === "default")?.[1];
  if (!(world instanceof WorldV)) {
    throw new LoadError(
      worldFile,
      undefined,
      'the default export is not a world; export default defineWorld({ id: "...", name: "...", source: [...], children: [...] })',
    );
  }
  if (typeof world.def.id !== "string") {
    const at = reader.propertyAt(world.def, "id") ?? world.at;
    throw new LoadError(
      at.file,
      at,
      "the world's id is not a string; keep the id init gave it, or give it a fresh UUID",
    );
  }
  if (!Array.isArray(world.def.children)) {
    const at = reader.propertyAt(world.def, "children") ?? world.at;
    throw new LoadError(at.file, at, "the world's children is not a list of nodes and entities: children: [A, B]");
  }
  return { at: world.at, def: world.def, id: world.def.id, children: world.def.children };
}

/** A node's or entity's load error, at its node() or entity() call. */
function failAt(context: Context, node: NodeV | EntityV, rule: string): LoadError {
  return new LoadError(node.at.file, node.at, `${nodeName(context, node)}${rule}`);
}

/** R3, R7: depth-first from the world's children, a parent before its children, list order; every listing kept. */
async function walk(
  context: Context,
  world: { at: At; def: Rec; children: readonly Val[] },
): Promise<{ placed: Placed[]; placedEntities: PlacedEntity[]; listings: Listing[] }> {
  const { reader } = context;
  const placed: Placed[] = [];
  const placedEntities: PlacedEntity[] = [];
  const listings: Listing[] = [];
  const seen = new Set<NodeV | EntityV>();
  const place = async (children: readonly Val[], parent: NodeV | null): Promise<void> => {
    for (const [position, child] of children.entries()) {
      // The item in the list owner's file (or the spread that brought it in); else the owner's call.
      const listedAt = parent ? parent.at : world.at;
      const at = reader.itemIn(children, position, listedAt.file);
      if (!(child instanceof NodeV) && !(child instanceof EntityV)) {
        const owner = parent ? `${nodeName(context, parent)}'s children` : "the world's children";
        const what = `${owner} list a value that is not a node: item ${position + 1} is ${valueInWords(child)}; list nodes made by node(...).edges(...) and entities made by entity(...).fields(...), e.g. children: [A, B]`;
        const where = at ?? listedAt;
        // tsc reports a bad item at the `children:` property when the item came in through a spread.
        const property = reader.propertyAt(parent ? parent.def : world.def, "children");
        throw new LoadError(where.file, where, what, property?.file === where.file ? [property] : []);
      }
      listings.push({
        kind: child instanceof EntityV ? "entity" : "node",
        node: child.id,
        parent: parent ? parent.id : null,
        file: listedAt.file,
        ...(at ? { line: at.line } : {}),
      });
      if (seen.has(child)) continue;
      seen.add(child);
      if (child instanceof EntityV) {
        placedEntities.push({ entity: child, parent });
        continue;
      }
      placed.push({ node: child, parent });
      await place(context.reader.childrenOf(child), child);
    }
  };
  await place(world.children, null);
  return { placed, placedEntities, listings };
}

/** A lazy part of a node or entity, read; a failure is a load error about its file, as the loader words it. */
async function lazily<T>(context: Context, node: NodeV | EntityV, field: string, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof LoadError && error.line !== undefined) throw error;
    throw failAt(context, node, `.${field}: ${error instanceof LoadError ? error.rule : errorLine(error)}`);
  }
}

/** A node's uses or implements list, read from either step: an edge may sit in node() or in .edges(). */
async function edgeList(context: Context, node: NodeV, edge: "uses" | "implements"): Promise<readonly Val[]> {
  const fn = { ...node.def, ...node.edges }[edge];
  if (fn === undefined) return [];
  const read = () => (fn instanceof Fn ? context.reader.edgeValue(fn) : Promise.resolve(fn));
  const list = await lazily(context, node, edge, read);
  if (!Array.isArray(list)) {
    const example = edge === "uses" ? "uses: () => [A.run]" : "implements: () => [Contract]";
    throw failAt(context, node, `.${edge} does not return a list; return one, e.g. ${example}`);
  }
  return list;
}

/** A node's edges of one kind as read, each with its target. */
interface ReadEdges<E extends Edge, T = NodeV> {
  readonly edges: E[];
  readonly targets: T[];
}

/** A node's uses edges as read, with the list they were read from and each edge's first item in it (R15). */
interface ReadUses extends ReadEdges<UsesEdge, NodeV | EntityV> {
  readonly list: readonly Val[];
  readonly items: number[];
}

/** A node's uses edges, one per target with its ports in first-use order; a tbd it uses joins its placeholder (R4). */
async function usesOf(context: Context, node: NodeV, placeholders: Map<PlaceholderV, Placeholder>): Promise<ReadUses> {
  const ports = new Map<NodeV | EntityV, { port: string[]; item: number }>();
  const list = await edgeList(context, node, "uses");
  for (const [item, ref] of list.entries()) {
    if (ref instanceof PlaceholderV) {
      let placeholder = placeholders.get(ref);
      if (!placeholder) {
        const name = context.placeholderNames.get(ref)?.name;
        // An unchecked world may give no description; the map and check still get a string.
        const description = typeof ref.description === "string" ? ref.description : "";
        placeholder = { kind: ref.kind, description, ...(name && { name }), users: [] };
        placeholders.set(ref, placeholder);
      }
      if (!placeholder.users.includes(node.id)) placeholder.users.push(node.id);
      continue;
    }
    // R18: an entity's data port: the edge goes to the entity, its port data.
    if (ref instanceof DataPortV) {
      const used = ports.get(ref.entity) ?? { port: [], item };
      if (!used.port.includes("data")) used.port.push("data");
      ports.set(ref.entity, used);
      continue;
    }
    // An inherited port is the implementor's: the edge goes to it, under the contract's port name.
    const target = ref instanceof PortV ? ref.node : ref instanceof InheritedV ? ref.node : undefined;
    const port = ref instanceof PortV ? ref : ref instanceof InheritedV ? ref.port : undefined;
    const owns =
      ref instanceof PortV && target instanceof NodeV
        ? Object.hasOwn(await lazily(context, target, "ports", () => context.reader.portsOf(target)), ref.name)
        : port instanceof PortV;
    if (!(target instanceof NodeV) || !(port instanceof PortV) || !owns) {
      throw failAt(
        context,
        node,
        ".uses lists a value that is not a port reference; list other nodes' ports and entities' data ports, e.g. uses: () => [A.run, Order.data]",
      );
    }
    const used = ports.get(target) ?? { port: [], item };
    if (!used.port.includes(port.name)) used.port.push(port.name);
    ports.set(target, used);
  }
  return {
    edges: [...ports].map(([target, { port }]) => ({ kind: "uses", to: target.id, port })),
    targets: [...ports.keys()],
    list,
    items: [...ports.values()].map(({ item }) => item),
  };
}

/** A node's implements edges, one per contract listed. */
async function implementsOf(context: Context, node: NodeV): Promise<ReadEdges<Edge>> {
  const list = await edgeList(context, node, "implements");
  const targets = list.map((contract) => {
    if (!(contract instanceof NodeV)) {
      throw failAt(
        context,
        node,
        ".implements lists a value that is not a node; list abstract nodes, e.g. implements: () => [Contract]",
      );
    }
    return contract;
  });
  return { edges: targets.map((contract) => ({ kind: "implements", to: contract.id })), targets };
}

/** A node's NodeSpec with its edges as read: their targets and where each was written. */
interface ReadNode {
  readonly spec: NodeSpec;
  readonly uses: ReadUses;
  readonly implements: ReadEdges<Edge>;
}

/** A placed node's NodeSpec (R2): its fields as plain data, its ports resolved, then its uses and implements edges. */
async function specOf(
  context: Context,
  { node, parent }: Placed,
  placeholders: Map<PlaceholderV, Placeholder>,
): Promise<ReadNode> {
  const {
    id,
    external,
    abstract,
    ports: _ports,
    children: _children,
    implements: _implements,
    uses: _uses,
    ...rest
  } = { ...node.def, ...node.edges };
  const fields = plain(context.reader, rest, node.at, nodeName(context, node)) as Record<string, unknown>;
  const spec = {
    schema: "nuhokai/node@1",
    id,
    name: nodeName(context, node),
    parent: parent ? parent.id : null,
    external: external ?? false,
    abstract: abstract ?? false,
    ...(fields as Omit<NodeSpec, "schema" | "id" | "name" | "parent" | "external" | "abstract">),
  } as NodeSpec;
  if (node.def.ports !== undefined) {
    const ports = await lazily(context, node, "ports", () => context.reader.portsOf(node));
    spec.ports = Object.entries(ports).map(
      ([name, port]) =>
        ({
          name,
          ...(portData(context.reader, port, node.at, `${nodeName(context, node)}.ports.${name}`) as object),
        }) as Port,
    );
  }
  const uses = await usesOf(context, node, placeholders);
  const contracts = await implementsOf(context, node);
  const edges = [...uses.edges, ...contracts.edges];
  if (edges.length) spec.edges = edges;
  return { spec, uses, implements: contracts };
}

/**
 * R17: a port definition as plain data, its shapes (Shapes.SHAPE_KEYS: input, output, each error, payload) read as the
 * node spec's `Shape`. An errors field that is no list is left to plain, which keeps it as written for check.
 */
function portData(reader: Reader, port: Rec, where: At, path: string): unknown {
  const at = (key: string) => reader.propertyAt(port, key) ?? where;
  const rest: Record<string, Val> = { ...port };
  const shapes: Record<string, unknown> = {};
  for (const key of SHAPE_KEYS) {
    const value = port[key];
    if (value === undefined || (key === "errors" && !Array.isArray(value))) continue;
    shapes[key] =
      Array.isArray(value) && key === "errors"
        ? value.map((error, index) =>
            shape(reader, error, reader.itemAt(value, index) ?? at(key), `${path}.${key}[${index}]`),
          )
        : shape(reader, value, at(key), `${path}.${key}`);
    delete rest[key];
  }
  return { ...(plain(reader, rest, where, path) as object), ...shapes };
}

/** R16, R17: an entity's EntitySpec: its static fields as plain data, its fields read as shapes. */
async function entitySpecOf(context: Context, { entity, parent }: PlacedEntity): Promise<EntitySpec> {
  const name = nodeName(context, entity);
  const { id, ...rest } = entity.def;
  const fields = await lazily(context, entity, "fields", () => context.reader.fieldsOf(entity));
  if (fields === undefined) {
    throw failAt(context, entity, '.fields does not return an object; return one, e.g. .fields(() => ({ id: "..." }))');
  }
  return {
    id,
    name,
    parent: parent ? parent.id : null,
    ...(plain(context.reader, rest, entity.at, name) as Omit<EntitySpec, "id" | "name" | "parent" | "fields">),
    fields: Object.entries(fields).map(([field, value]) => ({
      name: field,
      shape: shape(
        context.reader,
        value,
        context.reader.propertyAt(fields, field) ?? entity.at,
        `${name}.fields.${field}`,
      ),
    })),
  } as EntitySpec;
}

/** Where an entity's what, why and fields were written in `file`, by line. */
async function entityPlaces(context: Context, entity: EntityV, file: string): Promise<EntityPlaces> {
  const { reader } = context;
  const fields = (await reader.fieldsOf(entity)) ?? {};
  return {
    ...whatWhyPlaces(reader, entity.def, file),
    fields: Object.keys(fields).map((field) => lineIn(file, reader.propertyAt(fields, field))),
  };
}

/** A place's line when it was written in `file`, else undefined: what every place of a spec item is. */
function lineIn(file: string, at: At | undefined): number | undefined {
  return at?.file === file ? at.line : undefined;
}

/** Where a node's or entity's what and why were written in `file`, each left out when written elsewhere (R15, R16). */
function whatWhyPlaces(reader: Reader, def: Rec, file: string): { what?: number; why?: number } {
  const what = lineIn(file, reader.propertyAt(def, "what"));
  const why = lineIn(file, reader.propertyAt(def, "why"));
  return { ...(what === undefined ? {} : { what }), ...(why === undefined ? {} : { why }) };
}

/**
 * R16: the placed entities as loaded, in walk order, each under its parent's position (null at the top level) with its
 * path as a node's (NodePath), its EntitySpec, file, and where its items were written when that file holds its call;
 * with each node's entity children and the top-level entities as positions.
 */
async function placeEntities(
  context: Context,
  placedEntities: readonly PlacedEntity[],
  position: ReadonlyMap<NodeV, number>,
  paths: readonly string[],
): Promise<{ entities: LoadedEntity[]; topEntities: number[]; entityChildren: number[][] }> {
  const { reader } = context;
  const topEntities: number[] = [];
  const entityChildren = paths.map((): number[] => []);
  const entities: LoadedEntity[] = [];
  for (const [at, entry] of placedEntities.entries()) {
    const parent = entry.parent === null ? null : (position.get(entry.parent) ?? null);
    (parent === null ? topEntities : (entityChildren[parent] ?? [])).push(at);
    const file = fileOf(context, entry.entity);
    entities.push({
      kind: "entity",
      index: at,
      spec: await entitySpecOf(context, entry),
      parent,
      path: joinPath(parent === null ? undefined : paths[parent], nodeName(context, entry.entity)),
      file,
      ...(entry.entity.at.file === file
        ? {
            line: entry.entity.at.line,
            source: reader.sourcePlaces(entry.entity.def, "source", file),
            places: await entityPlaces(context, entry.entity, file),
          }
        : {}),
    });
  }
  return { entities, topEntities, entityChildren };
}

/** R15: where each of a node's spec items was written in `file`, by line, in the NodeSpec's order. */
function specPlaces(reader: Reader, { spec, uses }: ReadNode, def: Rec, file: string): SpecPlaces {
  const line = (at: At | undefined) => lineIn(file, at);
  const items = (key: string) => {
    const list = def[key];
    return Array.isArray(list) ? list.map((_item, index) => line(reader.itemIn(list, index, file))) : [];
  };
  const ports = def.ports;
  return {
    ...whatWhyPlaces(reader, def, file),
    ports: (spec.ports ?? []).map((port) =>
      ports !== null && typeof ports === "object" && !Array.isArray(ports)
        ? line(reader.propertyAt(ports as Rec, port.name))
        : undefined,
    ),
    requirements: items("requirements"),
    testCases: items("testCases"),
    decisions: items("decisions"),
    uses: uses.items.map((item) => line(reader.itemIn(uses.list, item, file))),
  };
}

/** R8: exported but never reached, in sorted file order, each once; nodes and entities alike. */
function orphansOf(context: Context, modules: Modules, reached: ReadonlySet<NodeV | EntityV>): Orphan[] {
  const orphans: Orphan[] = [];
  const orphaned = new Set<NodeV | EntityV>();
  for (const [, exports] of modules) {
    for (const [, value] of exports) {
      if (!(value instanceof NodeV || value instanceof EntityV) || reached.has(value) || orphaned.has(value)) continue;
      orphaned.add(value);
      const file = fileOf(context, value);
      orphans.push({
        kind: value instanceof EntityV ? "entity" : "node",
        id: value.id,
        name: nodeName(context, value),
        file,
        ...(value.at.file === file ? { line: value.at.line } : {}),
      });
    }
  }
  return orphans;
}

/** The LoadedWorld from the read files (LoadWorld R2–R10). */
async function worldOf(
  reader: Reader,
  sources: readonly [string, SourceFile][],
  worldFile: string,
): Promise<LoadedWorld> {
  const modules: [string, [string, Val][]][] = [];
  for (const [name, file] of sources) modules.push([name, await reader.exportsOf(file)]);
  const context: Context = {
    reader,
    worldFile,
    nodeNames: namesOf(
      modules,
      (value): value is NodeV | EntityV => value instanceof NodeV || value instanceof EntityV,
    ),
    placeholderNames: namesOf(modules, (value): value is PlaceholderV => value instanceof PlaceholderV),
  };
  const world = worldIn(reader, modules, worldFile);
  const { placed, placedEntities, listings } = await walk(context, world);

  // R10: parents by position, so duplicate ids cannot misplace a node; children and paths from them.
  const position = new Map(placed.map(({ node }, at) => [node, at]));
  const parents = placed.map(({ parent }) => (parent === null ? null : (position.get(parent) ?? null)));
  const paths = nameNodes(
    placed.map(({ node }, at) => ({ name: nodeName(context, node), parent: parents[at] ?? null })),
  );
  const top: number[] = [];
  const children = placed.map((): number[] => []);
  parents.forEach((parent, at) => {
    (parent === null ? top : (children[parent] ?? [])).push(at);
  });

  // R16: entities under their parent node, after it in walk order; paths as a node's.
  const entityPosition = new Map(placedEntities.map(({ entity }, at) => [entity, at]));
  const { entities, topEntities, entityChildren } = await placeEntities(context, placedEntities, position, paths);

  const placeholders = new Map<PlaceholderV, Placeholder>();
  const nodes: LoadedNode[] = [];
  // R14: edge targets by reference, as parents are, so a duplicate id never points elsewhere.
  const positionOf = (target: NodeV) => position.get(target) ?? null;
  const useTarget = (target: NodeV | EntityV): UseTarget => {
    if (target instanceof EntityV) {
      const at = entityPosition.get(target);
      return at === undefined ? null : { entity: at };
    }
    const at = position.get(target);
    return at === undefined ? null : { node: at };
  };
  for (const [at, entry] of placed.entries()) {
    // R9: the defining file, and the node() call's place and where its source was written, when that file holds it.
    const file = fileOf(context, entry.node);
    const read = await specOf(context, entry, placeholders);
    nodes.push({
      kind: "node",
      index: at,
      spec: read.spec,
      parent: parents[at] ?? null,
      children: children[at] ?? [],
      entities: entityChildren[at] ?? [],
      uses: read.uses.targets.map(useTarget),
      contracts: read.implements.targets.map(positionOf),
      path: paths[at] ?? "",
      file,
      ...(entry.node.at.file === file
        ? {
            line: entry.node.at.line,
            source: reader.sourcePlaces(entry.node.def, "source", file),
            places: specPlaces(reader, read, entry.node.def, file),
          }
        : {}),
    });
  }

  // Every node is read whole, also an orphan: its edges, and a dome's ports with their check, so a broken node is a
  // load error whether or not the world lists it.
  const reached = new Set<NodeV | EntityV>([...position.keys(), ...entityPosition.keys()]);
  for (const node of reader.nodes()) {
    if (reached.has(node)) continue;
    await edgeList(context, node, "uses");
    await edgeList(context, node, "implements");
    if (node.def.ports !== undefined) await lazily(context, node, "ports", () => reader.portsOf(node));
  }
  for (const entity of reader.entities()) {
    if (!reached.has(entity)) await entitySpecOf(context, { entity, parent: null });
  }

  return {
    id: world.id,
    ...(typeof world.def.name === "string" ? { name: world.def.name } : {}),
    ...(Array.isArray(world.def.source)
      ? { source: plain(reader, world.def.source, world.at, "the world's source") as unknown[] }
      : {}),
    file: worldFile,
    definedIn: world.at.file,
    line: world.at.line,
    sourcePlaces: reader.sourcePlaces(world.def, "source", world.at.file),
    nodes,
    top,
    entities,
    topEntities,
    placeholders: [...placeholders.values()],
    listings,
    orphans: orphansOf(context, modules, reached),
  };
}
