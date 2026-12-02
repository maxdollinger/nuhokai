/** The items of a node's spec a review cites, each by a stable reference. Pure. */
import type { Decision, Port, Requirement, TestCase } from "@nuhokai/world/node-spec";
import type { LoadedEntity, LoadedNode, LoadedWorld } from "../load/load-world.ts";
import { deprecationsOfUse } from "../shared/deprecation.ts";
import { oneLine } from "../shared/failure.ts";
import { leadOf } from "../shared/port-path.ts";
import { SHAPE_KEYS, shapeWords } from "../shared/shapes.ts";

/** What a spec item is, as the prompt names it. */
type SpecItemKind =
  | "what"
  | "why"
  | "port"
  | "field"
  | "requirement"
  | "constraint"
  | "uses edge"
  | "test case"
  | "decision";

/** One item of a node's spec: its reference, what it says, and where it is written. */
export interface SpecItem {
  /** How a review cites it, by id or name where the format gives one: `requirements[R2]`, `Store.ports.keep`. */
  readonly ref: string;
  readonly kind: SpecItemKind;
  /** What it says, as written. */
  readonly text: string;
  /** What it holds below it, one line each, cited by the item's own reference: a port's shapes, a decision's rejected options. */
  readonly details?: readonly string[];
  /** Its spec file, cwd-relative: the node's, an inherited item's its contract's. */
  readonly file: string;
  /** Its line in `file`, else its node's node() line; absent when neither is known. */
  readonly line?: number;
  /** The contract's path, for an item inherited from it. */
  readonly contract?: string;
  /** A requirement no test case demonstrates: the format calls it a gap (R4). */
  readonly untested?: true;
}

/** One uses edge's target as a review names it: the node, or none when the world never reaches it. */
export interface Target {
  /** How its item cites it: the target's name, its path when two targets share a name; an orphan's export name. */
  readonly name: string;
  /** The ports used there. */
  readonly ports: readonly string[];
  /** The target node, undefined when the world never reaches it (an orphan, R6) or it is an entity. */
  readonly node?: LoadedNode;
  /** The target entity, when the edge uses an entity's data port. */
  readonly entity?: LoadedEntity;
  /**
   * The entities the use works with directly (R9): the target entity's data port, or each data port of the target
   * node leading to an entity down a dome's ports (PortPath), with the port used and the entity's fields in words.
   */
  readonly data: readonly DataUse[];
  /**
   * The deprecations its use meets (R7): the target's own or its dome's, or a node a used port leads to; each by the
   * path of the node carrying the note. Absent when it meets none.
   */
  readonly deprecated?: readonly { readonly by: string; readonly note: string }[];
}

/** An entity a use works with directly: through which port, and its fields in one line (fieldsText). */
export interface DataUse {
  readonly port: string;
  readonly entity: LoadedEntity;
  readonly fields: string;
}

/** A value as a list, empty when it is none: an unchecked world may hold anything. */
function listOf<T>(value: unknown): readonly T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** A value as text, empty when it is none. */
function textOf(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * How a shape names an entity in the prompt (R8): its name, then its path and what in brackets, `OrderLine
 * (Shop/OrderLine: One product and its quantity.)`; one the world never reaches by its id.
 */
function entityWords(world: LoadedWorld): (id: string) => string {
  const byId = new Map(world.entities.map((entity) => [entity.spec.id, entity]));
  return (id) => {
    const entity = byId.get(id);
    return entity ? `${entity.spec.name} (${entity.path}: ${textOf(entity.spec.what)})` : id;
  };
}

/** A shape in words, its entities as entityWords names them (R8). */
export function shapeText(world: LoadedWorld, shape: unknown): string {
  return shapeWords(shape, entityWords(world));
}

/** An entity's fields in one line (R9): `id: stable; buyer: Buyer (Buyer: …)`. */
export function fieldsText(world: LoadedWorld, fields: unknown): string {
  const words = entityWords(world);
  return listOf<{ name?: unknown; shape?: unknown }>(fields)
    .map((field) => `${String(field?.name)}: ${shapeWords(field?.shape, words)}`)
    .join("; ");
}

/** A port's fields a review holds code to, one line each below the port (R1), its shapes in words (R8). */
function portDetails(world: LoadedWorld, port: Port): string[] {
  const fields = port as unknown as Partial<Record<string, unknown>>;
  const words = entityWords(world);
  const details: string[] = [];
  for (const key of SHAPE_KEYS) {
    if (key === "errors") {
      for (const error of listOf<unknown>(fields.errors)) details.push(`error: ${shapeWords(error, words)}`);
    } else if (typeof fields[key] === "string" || Array.isArray(fields[key])) {
      details.push(`${key}: ${shapeWords(fields[key], words)}`);
    }
  }
  if (typeof fields.transport === "string") details.push(`transport: ${fields.transport}`);
  return details;
}

/**
 * The uses edges of the node at `position`, in its edges' order, each with the name its item cites (R1, R6): the
 * target's name, its path when two targets share a name, and an unreachable target's export name (else its id). A
 * target whose use meets a deprecation carries it (R7).
 */
export function targets(world: LoadedWorld, position: number): Target[] {
  const node = world.nodes[position];
  if (node === undefined) return [];
  // Uses edges come first in the spec's edges, so the i-th target is the i-th edge's.
  const edges = listOf<{ to?: unknown; port?: unknown }>(node.spec.edges);
  const found = node.uses.map((to, at): Target => {
    const target = to !== null && "node" in to ? world.nodes[to.node] : undefined;
    const entity = to !== null && "entity" in to ? world.entities[to.entity] : undefined;
    const id = textOf(edges[at]?.to);
    const name = (target ?? entity)?.spec.name ?? world.orphans.find((orphan) => orphan.id === id)?.name ?? id;
    const ports = listOf<string>(edges[at]?.port);
    const used = target ?? entity;
    const deprecated = used ? deprecationsOfUse(world, used, ports) : [];
    // R9: what it works with directly: the entity's own data port, else each port leading to an entity.
    const reached = entity
      ? [{ port: "data", entity }]
      : target
        ? ports.flatMap((port) => {
            const lead = leadOf(world, target, port).entity;
            return lead ? [{ port, entity: lead }] : [];
          })
        : [];
    const data = reached.map((use) => ({ ...use, fields: fieldsText(world, use.entity.spec.fields) }));
    return {
      name,
      ports,
      ...(target ? { node: target } : {}),
      ...(entity ? { entity } : {}),
      data,
      ...(deprecated.length > 0 ? { deprecated: deprecated.map(({ by, note }) => ({ by: by.path, note })) } : {}),
    };
  });
  // A name two targets share would cite either: those go by their path.
  return found.map((target) => {
    const known = target.node ?? target.entity;
    return known && found.filter((other) => other.name === target.name).length > 1
      ? { ...target, name: known.path }
      : target;
  });
}

/**
 * One node's own items, each reference prefixed by `prefix` (a contract's name and a dot for inherited ones): ports,
 * requirements and test cases always, and with `own` its what and why, uses edges and decisions.
 */
function itemsOf(world: LoadedWorld, node: LoadedNode, own: boolean, prefix: string): SpecItem[] {
  const { spec, places } = node;
  const items: SpecItem[] = [];
  type Extra = { details?: readonly string[]; untested?: boolean };
  const add = (ref: string, kind: SpecItemKind, text: string, line: number | undefined, extra: Extra = {}) => {
    const at = line ?? node.line;
    items.push({
      ref: `${prefix}${ref}`,
      kind,
      text,
      ...(extra.details?.length ? { details: extra.details } : {}),
      file: node.file,
      ...(at === undefined ? {} : { line: at }),
      ...(prefix ? { contract: node.path } : {}),
      ...(extra.untested ? { untested: true as const } : {}),
    });
  };
  if (own) {
    add("what", "what", textOf(spec.what), places?.what);
    if (spec.why !== undefined) add("why", "why", textOf(spec.why), places?.why);
  }
  for (const [index, port] of listOf<Port>(spec.ports).entries()) {
    const text = `${textOf(port.kind)} port: ${textOf(port.purpose)}`;
    add(`ports.${port.name}`, "port", text, places?.ports[index], { details: portDetails(world, port) });
  }
  const testCases = listOf<TestCase>(spec.testCases);
  const demonstrated = new Set(testCases.flatMap((testCase) => listOf<string>(testCase?.demonstrates)));
  for (const [index, requirement] of listOf<Requirement>(spec.requirements).entries()) {
    const id = textOf(requirement?.id);
    const constraint = requirement?.kind === "constraint";
    const kind = constraint ? "constraint" : "requirement";
    // Only the node's own: an implementor's test cases demonstrate its own ids, never its contracts' (R4).
    const untested = own && !constraint && !demonstrated.has(id);
    add(`requirements[${id}]`, kind, textOf(requirement?.text), places?.requirements[index], { untested });
  }
  if (own) {
    for (const [index, { name, ports }] of targets(world, node.index).entries()) {
      add(`edges.uses[${name}]`, "uses edge", `uses ${name}: ${ports.join(", ")}`, places?.uses[index]);
    }
  }
  for (const [index, testCase] of testCases.entries()) {
    const demonstrates = listOf<string>(testCase?.demonstrates);
    const shows = demonstrates.length > 0 ? ` (demonstrates ${demonstrates.join(", ")})` : "";
    add(`testCases[${index}]`, "test case", `${textOf(testCase?.text)}${shows}`, places?.testCases[index]);
  }
  if (own) {
    for (const [index, decision] of listOf<Decision>(spec.decisions).entries()) {
      const rejected = listOf<{ option?: unknown; why?: unknown }>(decision?.rejected).map(
        (option) => `rejected: ${textOf(option?.option)} Why not: ${textOf(option?.why)}`,
      );
      const text = `${textOf(decision?.decision)} Why: ${textOf(decision?.why)}`;
      add(`decisions[${index}]`, "decision", text, places?.decisions[index], { details: rejected });
    }
  }
  return items;
}

/**
 * Every item of the spec of the node at `position`, in spec order, the node's own first: its what and why, ports (their
 * shapes, errors and transport below each), requirements, uses edges, test cases and decisions (their rejected
 * options below each) (R1). Then each contract's ports, requirements and test cases, prefixed by the contract's name
 * (R2); a contract the walk never reached adds nothing. Each carries its spec file and line (R3); a requirement no
 * test case demonstrates is marked untested (R4), a uses edge to an orphan cited by its name (R6).
 */
export function list(world: LoadedWorld, position: number): SpecItem[] {
  const node = world.nodes[position];
  if (node === undefined) return [];
  const items = itemsOf(world, node, true, "");
  for (const contract of node.contracts) {
    const inherited = contract === null ? undefined : world.nodes[contract];
    if (inherited) items.push(...itemsOf(world, inherited, false, `${inherited.spec.name}.`));
  }
  return items;
}

/**
 * Every item of the spec of the entity at `position` (R8): its what and why, then its fields, each a shape as
 * shapeText words it, cited as `fields.<name>`. Each carries its spec file and line.
 */
export function entityItems(world: LoadedWorld, position: number): SpecItem[] {
  const entity = world.entities[position];
  if (entity === undefined) return [];
  const { spec, places } = entity;
  const item = (ref: string, kind: SpecItemKind, text: string, line: number | undefined): SpecItem => {
    const at = line ?? entity.line;
    return { ref, kind, text, file: entity.file, ...(at === undefined ? {} : { line: at }) };
  };
  return [
    item("what", "what", textOf(spec.what), places?.what),
    item("why", "why", textOf(spec.why), places?.why),
    ...listOf<{ name?: unknown; shape?: unknown }>(spec.fields).map((field, index) =>
      item(`fields.${textOf(field?.name)}`, "field", shapeText(world, field?.shape), places?.fields[index]),
    ),
  ];
}

/**
 * The item a reference names as the prompt prints it (Failure's oneLine), exactly and case-sensitive (R5); undefined
 * when none does.
 */
export function find(items: readonly SpecItem[], ref: string): SpecItem | undefined {
  return items.find((item) => oneLine(item.ref) === ref);
}

/** Whether uses edges work with an entity directly (R9): the prompt then says what that allows. */
export function usesData(uses: readonly Target[]): boolean {
  return uses.some((target) => target.data.length > 0);
}
