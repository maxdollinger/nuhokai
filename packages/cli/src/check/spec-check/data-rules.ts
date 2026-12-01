import type { NodeSpec, Port, Shape } from "@nuhokai/world/node-spec";
import type { Listing, LoadedEntity, LoadedNode, LoadedWorld } from "../../load/load-world.ts";
import { deprecationOf, deprecationsOfUse } from "../../shared/deprecation.ts";
import { type Finding, locate, nodeError } from "../../shared/diagnostics.ts";
import { childrenOf, isAncestor } from "../../shared/node-path.ts";
import type { Ids } from "./ids.ts";

/** Where a node is listed: the file of the list, and how a message names that list. */
interface Place {
  readonly file: string;
  readonly line?: number;
  readonly name: string;
}

/**
 * The graph rules, from the loaded world alone (SpecCheck R1–R5, R9, R11–R14): ids, orphans, scope, names, what and
 * why, the rules tsc leaves to check, uses of deprecated nodes and entities, entities' visibility and field names.
 * Pure: reads nothing but the world; every violation is one finding.
 */
export function checkDataRules(
  world: LoadedWorld,
  ids: Ids,
  typeErrorFiles: ReadonlySet<string> = new Set(),
): Finding[] {
  const typeErrors = typeErrorFiles.size > 0;
  // SpecCheck R1 first: every other rule skips the nodes whose id is duplicated.
  const judged = world.nodes.filter((node) => !ids.duplicated.has(node.spec.id));
  const entities = world.entities.filter((entity) => !ids.duplicated.has(entity.spec.id));
  return [
    // DataRules R4 re-checks what tsc checks of defineWorld's name: after a type error in the world file it would
    // only repeat tsc; a name tsc cannot judge (a const typed string) still gets it after one elsewhere.
    ...(typeErrorFiles.has(world.definedIn) ? [] : worldName(world)),
    ...duplicateIds(world, ids),
    ...repeatedListings(world, ids),
    ...orphans(world),
    ...judged.flatMap((node) => scope(world, ids, node)),
    ...siblingNames(world, ids),
    // SpecCheck R5 re-checks tsc's rules for what tsc could not decide; after a type error it would only repeat tsc.
    ...(typeErrors ? [] : judged.flatMap((node) => formatRules(world, ids, node))),
    ...judged.flatMap((node) => whatAndWhy(node, typeErrors)),
    ...entities.flatMap((entity) => whatAndWhy(entity, typeErrors)),
    ...entities.flatMap(blankDeprecation),
    ...judged.flatMap((node) => deprecations(world, ids, node)),
    ...judged.flatMap((node) => contracts(world, ids, node, typeErrors)),
    ...judged.flatMap((node) => portShapes(world, ids, node)),
    ...entities.flatMap((entity) => fieldShapes(world, ids, entity)),
    ...entities.flatMap((entity) => fieldNames(entity, typeErrors)),
  ];
}

/** DataRules R4: a missing, non-string or blank world name is an error at the world, never a crash. */
function worldName(world: LoadedWorld): Finding[] {
  if (typeof world.name === "string" && world.name.trim() !== "") return [];
  return [
    {
      severity: "error",
      ...locate({ file: world.definedIn, line: world.line }),
      rule: typeof world.name === "string" ? "the world's name is blank" : "the world has no name",
      fix: 'give defineWorld a name, e.g. name: "Shop"',
    },
  ];
}

/** SpecCheck R1: one error per node that repeats an id already held by the world or an earlier node, naming the first holder. */
function duplicateIds(world: LoadedWorld, _ids: Ids): Finding[] {
  const first = new Map<string, string>([[world.id, `the world (${world.definedIn})`]]);
  const findings: Finding[] = [];
  for (const node of [...world.nodes, ...world.entities]) {
    const holder = first.get(node.spec.id);
    if (holder === undefined) {
      first.set(node.spec.id, `${node.path} (${node.file})`);
      continue;
    }
    findings.push(
      nodeError(node, `id "${node.spec.id}" is already the id of ${holder}`, "give one of them a fresh, unique id"),
    );
  }
  return findings;
}

/**
 * SpecCheck R1: a node listed in two places is one error at the repeated listing, naming both places by the list and
 * where in its file each listing is.
 */
function repeatedListings(world: LoadedWorld, ids: Ids): Finding[] {
  /** The list a listing is in, at the listing itself when the loader knows where it was written. */
  const place = (listing: Listing): Place => {
    const { parent } = listing;
    const dome =
      parent === null ? undefined : (ids.byId(parent) ?? world.nodes.find((node) => node.spec.id === parent));
    const list =
      parent === null ? "the world's children" : dome ? `${dome.path}'s children` : `the children of ${parent}`;
    const owner = locate(parent === null ? { file: world.definedIn, line: world.line } : (dome ?? listing));
    const where = listing.line === undefined ? owner : locate(listing);
    const shown = where.line === undefined ? where.file : `${where.file}:${where.line}`;
    return { ...where, name: `${list} (${shown})` };
  };
  const seen = new Map<string, Place>();
  const findings: Finding[] = [];
  for (const listing of world.listings) {
    // Distinct nodes sharing an id are SpecCheck R1's other half: each node is listed once, only a repeat is the same node.
    if (ids.duplicated.has(listing.node)) continue;
    const here = place(listing);
    const before = seen.get(listing.node);
    if (!before) {
      seen.set(listing.node, here);
      continue;
    }
    const node = ids.byId(listing.node) ?? ids.entityById(listing.node);
    findings.push({
      severity: "error",
      ...locate(here),
      ...(node ? { node: node.path } : {}),
      // The node part names a known node; an unknown one is named by its id in the rule.
      rule: `${node ? "" : `${listing.node} is `}listed twice: in ${before.name} and in ${here.name}`,
      fix: "keep one of the two listings",
    });
  }
  return findings;
}

/** SpecCheck R2: an exported node the world never reaches is a warning naming its file, and nothing else is judged of it. */
function orphans(world: LoadedWorld): Finding[] {
  return world.orphans.map((orphan) => ({
    severity: "warning",
    ...locate(orphan),
    node: orphan.name,
    rule: "exported but not reachable from the world",
    fix: `list it in a dome's children or in the world's (${world.definedIn}), or delete it`,
  }));
}

/** An unreachable node's name: its export name when it is an orphan, else its id. */
function orphanName(world: LoadedWorld, id: string): string {
  return world.orphans.find((orphan) => orphan.id === id)?.name ?? id;
}

/** A node's or entity's parent, or undefined at the top level. */
function parentOf(world: LoadedWorld, of: LoadedNode | LoadedEntity): LoadedNode | undefined {
  return of.parent === null ? undefined : world.nodes[of.parent];
}

/** How a message names a uses edge: `Orders uses Stock.reserve, Stock.release`. */
function usesEdge(node: LoadedNode, target: string, ports: readonly string[]): string {
  return `${node.spec.name} uses ${ports.map((port) => `${target}.${port}`).join(", ")}`;
}

/** SpecCheck R3: a uses edge targets a sibling or an ancestor's sibling, top level included; never a node inside one. */
function scope(world: LoadedWorld, ids: Ids, node: LoadedNode): Finding[] {
  const findings: Finding[] = [];
  const error = (rule: string, fix: string) => findings.push(nodeError(node, rule, fix));
  for (const edge of node.spec.edges ?? []) {
    if (edge.kind !== "uses" || ids.duplicated.has(edge.to)) continue;
    const entity = ids.entityById(edge.to);
    if (entity) {
      // SpecCheck R3 for an entity's data port: the entity is a sibling of the node or of an ancestor.
      if (inScope(world, node, entity)) continue;
      const parent = parentOf(world, entity);
      error(
        `${usesEdge(node, entity.spec.name, edge.port)}, but ${entity.path} is inside ${parent?.path ?? "another node"}; a node uses only its siblings and its ancestors' siblings`,
        `expose its data port through ${parent?.spec.name ?? "its parent"}'s ports and use that, or move ${entity.spec.name} up`,
      );
      continue;
    }
    const target = ids.byId(edge.to);
    if (!target) {
      const name = orphanName(world, edge.to);
      error(
        `${usesEdge(node, name, edge.port)}, but ${name} is not reachable from the world`,
        `list ${name} in the world or in a dome in scope, or drop the edge`,
      );
      continue;
    }
    if (inScope(world, node, target)) continue;
    const edgeName = usesEdge(node, target.spec.name, edge.port);
    if (target === node || isAncestor(world, target, node)) {
      error(
        `${edgeName}, ${target === node ? "its own port" : "a port of its own ancestor"}; a node uses only its siblings and its ancestors' siblings`,
        "use the port of a sibling instead, or drop the edge",
      );
      continue;
    }
    const parent = target.parent === null ? undefined : world.nodes[target.parent];
    error(
      `${edgeName}, but ${target.path} is inside ${parent?.path ?? "another node"}; a node uses only its siblings and its ancestors' siblings`,
      `expose the port through ${parent?.spec.name ?? "its parent"}'s ports and use that, or move ${node.spec.name} into ${parent?.spec.name ?? "that dome"}`,
    );
  }
  return findings;
}

/**
 * Whether `target` is a sibling of `node` or of one of its ancestors, never the node or an ancestor itself; `node`
 * may be an entity, seen from its place in the tree, and `target` an entity, in scope as a node there would be.
 */
function inScope(world: LoadedWorld, node: LoadedNode | LoadedEntity, target: LoadedNode | LoadedEntity): boolean {
  for (let at: LoadedNode | LoadedEntity | undefined = node; at; at = parentOf(world, at)) {
    if (at === target) return false;
    if (target.parent === at.parent) return true;
  }
  return false;
}

/** SpecCheck R4: names are unique among siblings, the top level included; a clash names both files. */
function siblingNames(world: LoadedWorld, ids: Ids): Finding[] {
  const findings: Finding[] = [];
  const parents = [null, ...world.nodes.map((node) => node.index)];
  for (const parent of parents) {
    const named = new Map<string, LoadedNode | LoadedEntity>();
    const entities = (parent === null ? world.topEntities : (world.nodes[parent]?.entities ?? [])).flatMap(
      (index) => world.entities[index] ?? [],
    );
    for (const child of [...childrenOf(world, parent), ...entities]) {
      if (ids.duplicated.has(child.spec.id)) continue;
      const first = named.get(child.spec.name);
      if (!first) {
        named.set(child.spec.name, child);
        continue;
      }
      findings.push(
        nodeError(
          child,
          `${child.path} is the name of two siblings, in ${first.file} and ${child.file}`,
          "rename one of the two exports, or move one of them into another dome",
        ),
      );
    }
  }
  return findings;
}

/** SpecCheck R5: the node-spec rules tsc only checks on literal ids and flags, held against the loaded values. */
function formatRules(world: LoadedWorld, _ids: Ids, node: LoadedNode): Finding[] {
  const spec = node.spec;
  const findings: Finding[] = [];
  const error = (rule: string, fix: string) => findings.push(nodeError(node, rule, fix));
  // Entity children make a dome too.
  const isDome = childrenOf(world, node.index).length > 0 || node.entities.length > 0;
  const usesSomething =
    (spec.edges ?? []).some((edge) => edge.kind === "uses") ||
    world.placeholders.some((placeholder) => placeholder.users.includes(spec.id));
  const implementsSomething = (spec.edges ?? []).some((edge) => edge.kind === "implements");
  if (spec.abstract && usesSomething)
    error("an abstract node has uses edges", "drop its uses, or make it not abstract");
  if (spec.abstract && implementsSomething) {
    error("an abstract node implements a contract", "drop its implements, or make it not abstract");
  }
  if (spec.abstract && isDome) error("an abstract node has children", "move its children out, or make it not abstract");
  if (spec.external && isDome) error("an external node has children", "move its children out, or make it not external");
  if (spec.external && node.parent !== null) {
    error("an external node is not at the top level", "list it in the world's children, or make it not external");
  }
  if (spec.externalType !== undefined && !spec.external) {
    error("externalType is set on a node that is not external", "drop externalType, or make the node external");
  }
  if (isDome && !spec.abstract && usesSomething) {
    error("a dome has uses edges; its behavior is its children", "move the uses to the child that needs them");
  }
  /** A field that must be a list of objects, as [position, object]; anything else is an error, never a crash. */
  const objects = (field: "requirements" | "testCases"): [number, Record<string, unknown>][] => {
    const value: unknown = spec[field];
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      error(`${field} is not a list`, `make ${field} a list of objects, or drop it`);
      return [];
    }
    return [...value.entries()].flatMap(([index, item]): [number, Record<string, unknown>][] => {
      if (typeof item === "object" && item !== null && !Array.isArray(item)) return [[index, item]];
      error(`${field}[${index}] is not an object`, `make it an object, or drop it from ${field}`);
      return [];
    });
  };
  const ids = objects("requirements").map(([, requirement]) => requirement.id);
  for (const [index, id] of ids.entries()) {
    if (ids.indexOf(id) !== index) {
      error(`requirement id "${String(id)}" is used twice`, "give each requirement its own id");
    }
  }
  for (const [index, testCase] of objects("testCases")) {
    const demonstrates = testCase.demonstrates ?? [];
    if (!Array.isArray(demonstrates)) {
      error(`test case ${index}'s demonstrates is not a list`, "make it a list of requirement ids, or drop it");
      continue;
    }
    for (const id of demonstrates) {
      if (!ids.includes(id)) {
        error(
          `test case ${index} demonstrates "${String(id)}", which is not one of its requirement ids`,
          `name one of ${ids.length ? ids.map((known) => `"${String(known)}"`).join(", ") : "its requirements (it has none)"}, or drop "${String(id)}"`,
        );
      }
    }
  }
  return findings;
}

/**
 * SpecCheck R11: every implements target is reachable. SpecCheck R5, unless TypeCheck found an error: implements lists
 * each contract once, each is abstract; no own port shares an inherited port's name, no two contracts a port name.
 */
function contracts(world: LoadedWorld, ids: Ids, node: LoadedNode, typeErrors: boolean): Finding[] {
  const findings: Finding[] = [];
  const error = (rule: string, fix: string) => findings.push(nodeError(node, rule, fix));
  const targets = (node.spec.edges ?? []).filter((edge) => edge.kind === "implements").map((edge) => edge.to);
  const inherited = new Map<string, string>();
  for (const [index, to] of targets.entries()) {
    if (ids.duplicated.has(to)) continue;
    const contract = ids.byId(to);
    const name = contract?.spec.name ?? orphanName(world, to);
    if (targets.indexOf(to) !== index) {
      if (!typeErrors) error(`${node.spec.name} implements ${name} twice`, `list ${name} once in implements`);
      continue;
    }
    // SpecCheck R11: the target is a reachable contract.
    if (!contract) {
      error(
        `${node.spec.name} implements ${name}, which is not reachable from the world`,
        `list ${name} in the world or a dome, or drop it from implements`,
      );
      continue;
    }
    // From here on SpecCheck R5: tsc's contract rules, held against the loaded values.
    if (typeErrors) continue;
    if (!contract.spec.abstract) {
      error(
        `${node.spec.name} implements ${contract.path}, which is not abstract`,
        `make ${contract.spec.name} abstract, implement an abstract node instead, or drop it from implements`,
      );
      continue;
    }
    for (const port of portNames(contract.spec)) {
      const other = inherited.get(port);
      if (other !== undefined) {
        error(
          `${other} and ${contract.spec.name} both declare a port named ${port}`,
          `rename the port in one contract, or implement only one of them`,
        );
      } else inherited.set(port, contract.spec.name);
    }
  }
  for (const port of typeErrors ? [] : portNames(node.spec)) {
    const contract = inherited.get(port);
    if (contract !== undefined) {
      error(`own port ${port} has the name of a port inherited from ${contract}`, `rename the own port ${port}`);
    }
  }
  return findings;
}

function portNames(spec: NodeSpec): string[] {
  return (spec.ports ?? []).map((port) => port.name);
}

/**
 * SpecCheck R12: a blank what or why is an error, an external's why too. A missing what, or a missing why on a node
 * that is not external, is tsc's; re-checked like R5, so left out after a type error.
 */
function whatAndWhy(node: LoadedNode | LoadedEntity, typeErrors: boolean): Finding[] {
  const findings: Finding[] = [];
  const what: unknown = node.spec.what;
  const why: unknown = node.spec.why;
  // An entity is never external: its why has no exception. Its findings name it an entity, with data examples.
  const entity = !("external" in node.spec);
  const external = !entity && (node.spec as NodeSpec).external;
  const noun = entity ? "entity" : "node";
  const whatExample = entity ? "A customer's order: its lines and totals." : "Counts what is on the shelf.";
  const whyExample = entity ? "The one record of what was bought." : "So Orders never oversells.";
  const blank = (value: unknown) => typeof value === "string" && value.trim() === "";
  if (blank(what)) {
    findings.push(
      nodeError(node, "what is blank", `say what the ${noun} ${entity ? "is" : "does"}, e.g. what: "${whatExample}"`),
    );
  } else if (what === undefined && !typeErrors) {
    findings.push(
      nodeError(node, `the ${noun} has no what`, `say what it ${entity ? "is" : "does"}, e.g. what: "${whatExample}"`),
    );
  }
  if (blank(why)) {
    findings.push(
      nodeError(
        node,
        "why is blank",
        external
          ? "say why the node is part of the world, or drop the field"
          : `say why the ${noun} exists, e.g. why: "${whyExample}"`,
      ),
    );
  } else if (why === undefined && !external && !typeErrors) {
    findings.push(
      nodeError(
        node,
        `the ${noun} has no why`,
        entity
          ? `say why it exists, e.g. why: "${whyExample}"`
          : `say why it exists, e.g. why: "${whyExample}", or make it external`,
      ),
    );
  }
  return findings;
}

/** SpecCheck R9: a blank deprecated note is an error, on a node or an entity alike; one that is no string is tsc's. */
function blankDeprecation(node: LoadedNode | LoadedEntity): Finding[] {
  const note: unknown = node.spec.deprecated;
  if (typeof note !== "string" || note.trim() !== "") return [];
  return [
    nodeError(
      node,
      "deprecated is blank",
      'say what to use instead, e.g. deprecated: "use Stock.reserve", or drop the field',
    ),
  ];
}

/**
 * SpecCheck R9: a uses edge meeting a deprecation is a warning at the edge, with the note: the target's own or its
 * dome's, a deprecated child a dome port delegates to, or a deprecated contract an inherited port comes from (one per
 * node carrying a note, naming the ports that lead to it). Implementing a deprecated contract is a warning at the node.
 * None when the node is under a deprecation itself. A blank note is an error; one that is not a string is tsc's.
 */
function deprecations(world: LoadedWorld, ids: Ids, node: LoadedNode): Finding[] {
  const findings: Finding[] = blankDeprecation(node);
  // A deprecated node, or one in a deprecated dome, is on its way out with what it uses.
  if (deprecationOf(world, node)) return findings;
  const warn = (line: number | undefined, rule: string, fix: string) =>
    findings.push({ severity: "warning", ...locate({ file: node.file, line }), node: node.path, rule, fix });
  for (const [index, edge] of (node.spec.edges ?? []).entries()) {
    const target = ids.byId(edge.to) ?? (edge.kind === "uses" ? ids.entityById(edge.to) : undefined);
    if (!target) continue;
    if (edge.kind === "implements") {
      if (!("children" in target)) continue;
      const deprecation = deprecationOf(world, target);
      if (deprecation) {
        warn(
          node.line,
          `${node.spec.name} implements ${target.spec.name}, but ${deprecation.by.path} is deprecated: ${deprecation.note}`,
          "implement what the note names instead, or drop it from implements",
        );
      }
      continue;
    }
    for (const deprecation of deprecationsOfUse(world, target, edge.port)) {
      warn(
        node.places?.uses[index] ?? node.line,
        `${usesEdge(node, target.spec.name, deprecation.ports)}, but ${deprecation.by.path} is deprecated: ${deprecation.note}`,
        "use what the note names instead, or drop the edge",
      );
    }
  }
  return findings;
}

// ─── Entities ────────────────────────────────────────────────────────────

/** The entity ids a shape names, each once, in order; an unchecked world may hold anything. */
function namedIn(shape: unknown): string[] {
  const ids: string[] = [];
  for (const part of Array.isArray(shape) ? shape : []) {
    const id: unknown = part !== null && typeof part === "object" ? (part as { entity?: unknown }).entity : undefined;
    if (typeof id === "string" && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** The entity ids a port's shapes name: input, output, each error, payload. */
function namedByPort(port: Port | undefined): string[] {
  if (!port) return [];
  const fields = port as unknown as Record<string, unknown>;
  const errors = Array.isArray(fields.errors) ? fields.errors : [];
  return [...new Set([fields.input, fields.output, ...errors, fields.payload].flatMap(namedIn))];
}

/** A node's port by name: its own, else one it inherits from a contract it implements. */
function portOf(world: LoadedWorld, node: LoadedNode, name: string): Port | undefined {
  const declares = (spec: NodeSpec) => (Array.isArray(spec.ports) ? spec.ports : []).find((p) => p?.name === name);
  const own = declares(node.spec);
  if (own) return own;
  for (const contract of node.contracts) {
    const inherited = contract === null ? undefined : world.nodes[contract];
    const port = inherited && declares(inherited.spec);
    if (port) return port;
  }
  return undefined;
}

/**
 * The entity ids a use of `port` of `node` passes: those its shapes name, and for a data port the entity it leads
 * to, down a dome port's delegate. A delegate cycle in an unchecked world ends where it repeats.
 */
function passedBy(world: LoadedWorld, node: LoadedNode, port: string, seen = new Set<string>()): string[] {
  const key = `${node.index} ${port}`;
  if (seen.has(key)) return [];
  seen.add(key);
  const found = portOf(world, node, port);
  const passed = namedByPort(found);
  if (found?.kind === "data" && found.delegate) {
    const { to, port: handled } = found.delegate;
    const entity = node.entities.map((child) => world.entities[child]).find((child) => child?.spec.id === to);
    if (entity) passed.push(entity.spec.id);
    const child = node.children.map((index) => world.nodes[index]).find((at) => at?.spec.id === to);
    if (child) passed.push(...passedBy(world, child, handled, seen));
  }
  return passed;
}

/**
 * SpecCheck R13: the entities a node may name in its port shapes besides those in its scope: those passed by the
 * ports it uses (a data port's entity among them) and by the ports it inherits from contracts it implements.
 */
function passedTo(world: LoadedWorld, ids: Ids, node: LoadedNode): Set<string> {
  const passed = new Set<string>();
  for (const edge of node.spec.edges ?? []) {
    if (edge.kind === "uses") {
      // An entity's data port passes it only from within scope; out of scope, the edge is R3's error.
      const entity = ids.entityById(edge.to);
      if (entity && inScope(world, node, entity)) passed.add(entity.spec.id);
      const target = ids.byId(edge.to);
      for (const port of target ? edge.port : [])
        for (const id of passedBy(world, target as LoadedNode, port)) passed.add(id);
    } else {
      const contract = ids.byId(edge.to);
      for (const port of contract?.spec.ports ?? []) for (const id of namedByPort(port)) passed.add(id);
    }
  }
  return passed;
}

/** How a message names where an entity is: `Shop/Orders/Order, inside Shop/Orders`, or at the top level. */
function entityPlace(world: LoadedWorld, entity: LoadedEntity): string {
  const parent = parentOf(world, entity);
  return parent ? `${entity.path} is inside ${parent.path}` : `${entity.path} is at the top level`;
}

/**
 * SpecCheck R13, R2, R9 for a node's port shapes: each entity named is reachable and visible to the node (in its uses
 * scope, or passed by a port it uses or inherits); naming a deprecated one is a warning, unless the node is under a
 * deprecation itself. At the port. A dome port's shapes are its child's, judged there.
 */
function portShapes(world: LoadedWorld, ids: Ids, node: LoadedNode): Finding[] {
  const findings: Finding[] = [];
  const ports = Array.isArray(node.spec.ports) ? node.spec.ports : [];
  let passed: Set<string> | undefined;
  for (const [index, port] of ports.entries()) {
    if (!port || port.delegate) continue;
    const at = { file: node.file, line: node.places?.ports[index] ?? node.line };
    const name = `${node.spec.name}.${port.name}`;
    for (const id of namedByPort(port)) {
      if (ids.duplicated.has(id)) continue;
      const entity = ids.entityById(id);
      if (!entity) {
        const orphan = orphanName(world, id);
        findings.push({
          severity: "error",
          ...locate(at),
          node: node.path,
          rule: `${name} names ${orphan}, which is not reachable from the world`,
          fix: `list ${orphan} in the world or in a dome in scope, or name another entity`,
        });
        continue;
      }
      passed ??= passedTo(world, ids, node);
      if (!inScope(world, node, entity) && !passed.has(id)) {
        const parent = parentOf(world, entity);
        findings.push({
          severity: "error",
          ...locate(at),
          node: node.path,
          rule: `${name} names ${entity.spec.name}, but ${entityPlace(world, entity)}; a node names only entities among its siblings and its ancestors' siblings, or ones passed by a port it uses`,
          fix: `use a port of ${parent?.spec.name ?? "its parent"} that passes ${entity.spec.name}, or move ${entity.spec.name} up`,
        });
        continue;
      }
      const deprecation = deprecationOf(world, entity);
      if (deprecation && !deprecationOf(world, node)) {
        findings.push({
          severity: "warning",
          ...locate(at),
          node: node.path,
          rule: `${name} names ${entity.spec.name}, but ${deprecation.by.path} is deprecated: ${deprecation.note}`,
          fix: "name what the note names instead",
        });
      }
    }
  }
  return findings;
}

/** SpecCheck R13 for an entity's fields: each entity named is reachable and in the entity's own scope. At the field. */
function fieldShapes(world: LoadedWorld, ids: Ids, entity: LoadedEntity): Finding[] {
  const findings: Finding[] = [];
  const fields = Array.isArray(entity.spec.fields) ? entity.spec.fields : [];
  for (const [index, field] of fields.entries()) {
    const at = { file: entity.file, line: entity.places?.fields[index] ?? entity.line };
    const name = `${entity.spec.name}.${String(field?.name)}`;
    for (const id of namedIn(field?.shape as Shape)) {
      if (ids.duplicated.has(id)) continue;
      const other = ids.entityById(id);
      if (!other) {
        const orphan = orphanName(world, id);
        findings.push(
          nodeError(
            { ...entity, ...locate(at) },
            `${name} names ${orphan}, which is not reachable from the world`,
            `list ${orphan} in the world or in a dome in scope, or name another entity`,
          ),
        );
      } else if (other !== entity && !inScope(world, entity, other)) {
        findings.push(
          nodeError(
            { ...entity, ...locate(at) },
            `${name} names ${other.spec.name}, but ${entityPlace(world, other)}; an entity names only entities among its siblings and its ancestors' siblings`,
            `move ${other.spec.name} up to where both can see it, or describe the field in prose`,
          ),
        );
      }
    }
  }
  return findings;
}

/**
 * SpecCheck R14: field names are not empty and not `__proto__`; one starting with `$` is tsc's, re-checked like R5,
 * so left out after a type error.
 */
function fieldNames(entity: LoadedEntity, typeErrors: boolean): Finding[] {
  const findings: Finding[] = [];
  const fields = Array.isArray(entity.spec.fields) ? entity.spec.fields : [];
  for (const [index, field] of fields.entries()) {
    const name = String(field?.name);
    const reason =
      name.trim() === ""
        ? "is empty"
        : name === "__proto__"
          ? "is __proto__, which sets the prototype instead of naming a field"
          : name.startsWith("$") && !typeErrors
            ? "starts with $, which is reserved"
            : undefined;
    if (!reason) continue;
    const at = { file: entity.file, line: entity.places?.fields[index] ?? entity.line };
    findings.push(nodeError({ ...entity, ...locate(at) }, `field name "${name}" ${reason}`, "rename the field"));
  }
  return findings;
}
