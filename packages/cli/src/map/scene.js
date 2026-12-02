/**
 * The map's scene: what the viewer draws for each scope, computed from the
 * loaded world ({ id, name, source, nodes, entities, placeholders } of LoadWorld's answer). No imports, no
 * DOM and no three.js: MapFile inlines this module into the page, and the bun
 * tests import it. Types: scene.d.ts.
 *
 * A scope is the top level (the world, which has no node of its own) or one
 * dome. Its islands are its direct children, its entities flat slabs among them;
 * everything else in it sits at the outer edge: externals by externalType, nodes
 * and entities outside the dome, tbd holes and the dome's own ports as entries. An edge or hole whose user sits deeper is
 * drawn from the island that contains the user.
 *
 * `search` finds nodes, ports and holes across all scopes; `lightsFor` says
 * what stands for them in one scope.
 */

/** The top-level scope's name when the world has none: the map draws unchecked worlds too. */
const FALLBACK_WORLD_NAME = "World";

/** How an external is drawn, by externalType: callers come in from the left, the rest is used on the right. */
const EXTERNAL_LOOKS = {
  caller: { look: "village", side: -1 },
  api: { look: "bank", side: 1 },
  db: { look: "db", side: 1 },
};

/** Index the loaded world once: parents, children and first nodes per id, by position in `nodes`. */
export function mapScene(world) {
  const nodes = world.nodes;
  const byId = new Map();
  const latest = new Map();
  // The loader lists a parent before its children, so the parent is the latest node with that id so far.
  const parents = nodes.map((node, index) => {
    const parent = node.parent === null ? null : (latest.get(node.parent) ?? null);
    latest.set(node.id, index);
    return parent;
  });
  nodes.forEach((node, index) => {
    if (!byId.has(node.id)) byId.set(node.id, index);
  });
  const children = new Map([[null, []]]);
  nodes.forEach((_, index) => {
    children.set(index, []);
  });
  parents.forEach((parent, index) => {
    children.get(parent).push(index);
  });
  // Entities: each under the first node with its parent's id; their own children lists per scope.
  const entities = world.entities;
  const entityById = new Map();
  entities.forEach((entity, index) => {
    if (!entityById.has(entity.id)) entityById.set(entity.id, index);
  });
  const entityParents = entities.map((entity) => (entity.parent === null ? null : (byId.get(entity.parent) ?? null)));
  const entityChildren = new Map([[null, []]]);
  nodes.forEach((_, index) => {
    entityChildren.set(index, []);
  });
  entityParents.forEach((parent, index) => {
    entityChildren.get(parent).push(index);
  });
  const scene = { world, nodes, parents, children, byId, entities, entityById, entityParents, entityChildren };
  return { ...scene, complexity: complexityOf(scene) };
}

/** A node's deprecation note when it says something, else null: the map draws unchecked worlds too. */
function deprecationOf(node) {
  return typeof node.deprecated === "string" && node.deprecated.trim() !== "" ? node.deprecated.trim() : null;
}

/** The scores from which a node is mid and complex; below MID_FROM it is simple. */
const MID_FROM = 10;
const COMPLEX_FROM = 16;

/** A field that should be a list, as one: the map draws unchecked worlds too. */
const listOf = (value) => (Array.isArray(value) ? value : []);

/**
 * Each node's complexity, by position: an estimate from the spec alone, one formula for leaves and domes. The score
 * is what the node offers (its ports, those inherited from contracts it implements among them), what it uses outside
 * itself (each port once, and each tbd hole), what it must satisfy (its requirements, a contract's among them) and
 * the nodes inside it. A dome is thus judged as one component at its own level: an edge between two nodes inside it
 * does not count. An external has none (null): it is not ours to build.
 */
function complexityOf({ world, nodes, children, byId, entityById, entityParents }) {
  const inside = (index) => children.get(index).flatMap((child) => [child, ...inside(child)]);
  return nodes.map((node, index) => {
    if (node.external) return null;
    const members = [index, ...inside(index)];
    const within = new Set(members);
    const ids = new Set(members.map((member) => nodes[member].id));
    // An entity inside the node is part of it: using its data port is no use outside.
    const target = (id) => (byId.has(id) ? byId.get(id) : entityParents[entityById.get(id)]);
    const used = new Set();
    for (const member of members) {
      for (const edge of listOf(nodes[member].edges)) {
        if (edge.kind !== "uses" || within.has(target(edge.to))) continue;
        for (const port of listOf(edge.port)) used.add(`${edge.to} ${port}`);
      }
    }
    const contracts = listOf(node.edges)
      .filter((edge) => edge.kind === "implements")
      .map((edge) => nodes[byId.get(edge.to)])
      .filter((contract) => contract);
    const count = (field) =>
      listOf(node[field]).length + contracts.reduce((sum, contract) => sum + listOf(contract[field]).length, 0);
    const parts = {
      ports: count("ports"),
      uses: used.size,
      holes: listOf(world.placeholders).filter((hole) => listOf(hole.users).some((user) => ids.has(user))).length,
      requirements: count("requirements"),
      inside: members.length - 1,
    };
    const score = parts.ports + parts.uses + parts.holes + parts.requirements + parts.inside;
    return { level: score >= COMPLEX_FROM ? "complex" : score >= MID_FROM ? "mid" : "simple", score, parts };
  });
}

/** A complexity's parts in words, the empty ones left out: `1 port · 8 used ports · 17 requirements`. */
function partsInWords(parts) {
  const counted = (count, one, many) => (count === 0 ? null : `${count} ${count === 1 ? one : many}`);
  return [
    counted(parts.ports, "port", "ports"),
    counted(parts.uses, "used port", "used ports"),
    counted(parts.holes, "tbd hole", "tbd holes"),
    counted(parts.requirements, "requirement", "requirements"),
    counted(parts.inside, "node inside", "nodes inside"),
  ]
    .filter((part) => part)
    .join(" · ");
}

/** The direct child of `scope` that contains node `index` (itself included), or undefined if it lies outside. */
function childIn(scene, index, scope) {
  for (let current = index; current !== null; current = scene.parents[current]) {
    if (scene.parents[current] === scope) return current;
  }
  return undefined;
}

// Shapes: a mirror of src/shared/shapes.ts (Shapes R1, R2), which this module cannot import, as the page inlines it.
// A scene test holds the two to the same answers on the example world.

/** A port's fields that hold shapes, as shapes.ts's SHAPE_KEYS; `errors` holds a list of them. */
const SHAPE_KEYS = ["input", "output", "errors", "payload"];

/** A shape in words, its entities by name: `["one or more", { entity }]` → `one or more OrderLine` (shapeWords). */
export function shapeText(scene, shape) {
  if (typeof shape === "string") return shape;
  return listOf(shape)
    .map((part) => {
      if (typeof part === "string") return part;
      const id = String(part !== null && typeof part === "object" ? part.entity : undefined);
      return scene.entities[scene.entityById.get(id)]?.name ?? id;
    })
    .join(" ");
}

/** The entity ids a port's shapes name, each once, in order (entityIdsOfPort). */
export function entitiesNamedBy(port) {
  const shapes = SHAPE_KEYS.flatMap((key) => (key === "errors" ? listOf(port?.errors) : [port?.[key]]));
  const ids = [];
  for (const shape of shapes) {
    for (const part of listOf(shape)) {
      if (part && typeof part === "object" && typeof part.entity === "string" && !ids.includes(part.entity)) {
        ids.push(part.entity);
      }
    }
  }
  return ids;
}

/** The kind of a port a node declares or inherits from a contract it implements; unknown ports count as calls. */
function portKind(scene, index, name) {
  const node = scene.nodes[index];
  const own = (node.ports ?? []).find((port) => port.name === name);
  if (own) return own.kind;
  for (const edge of node.edges ?? []) {
    const contract = edge.kind === "implements" ? scene.nodes[scene.byId.get(edge.to)] : undefined;
    const inherited = (contract?.ports ?? []).find((port) => port.name === name);
    if (inherited) return inherited.kind;
  }
  return "call";
}

/** The top-level scope's name, which no node owns: the world's name (from defineWorld), else the fallback. */
function worldName(scene) {
  const name = scene.world.name;
  return typeof name === "string" && name.trim() !== "" ? name : FALLBACK_WORLD_NAME;
}

/** The breadcrumbs from the world to `scope`. */
function pathTo(scene, scope) {
  const path = [];
  for (let current = scope; current !== null; current = scene.parents[current]) {
    path.unshift({ scope: current, name: scene.nodes[current].name });
  }
  return [{ scope: null, name: worldName(scene) }, ...path];
}

/**
 * Everything one scope draws: items (islands and the outer edge), lanes, air
 * routes and pillars. `scope` is null for the top level, else a dome's index.
 * Item keys: `node:<index>` for nodes, `tbd:<index>` for holes, `entry` for a
 * dome's ports. Deterministic: the same world gives the same view.
 */
export function scopeView(scene, scope) {
  const items = new Map();
  const lanes = new Map();
  const air = new Map();

  /**
   * Viewer R19: an entity is a slab among the islands when the scope holds it, else the island holding it, else at the
   * outer edge.
   */
  const entityItem = (index) => {
    const parent = scene.entityParents[index];
    if (parent !== scope) {
      const child = parent === null ? undefined : childIn(scene, parent, scope);
      if (child !== undefined) return nodeItem(child, true);
    }
    const key = `entity:${index}`;
    if (items.has(key)) return key;
    const entity = scene.entities[index];
    if (parent === scope) {
      items.set(key, { key, kind: "entity", node: null, entity: index, name: entity.name, side: 0, level: 0 });
    } else {
      items.set(key, { key, kind: "outside", node: null, entity: index, name: entity.name, side: 1, ports: [] });
    }
    return key;
  };

  const nodeItem = (index, inside) => {
    const key = `node:${index}`;
    if (items.has(key)) return key;
    const node = scene.nodes[index];
    if (node.external) {
      const { look, side } = EXTERNAL_LOOKS[node.externalType] ?? EXTERNAL_LOOKS.api;
      items.set(key, { key, kind: "external", node: index, name: node.name, side, look, ports: [] });
    } else if (inside) {
      // A dome's parts: its nodes and its entities; a node holding only entities is a dome too.
      const parts = scene.children.get(index).length + scene.entityChildren.get(index).length;
      items.set(key, {
        key,
        kind: "island",
        node: index,
        name: node.name,
        side: 0,
        complexity: scene.complexity[index].level,
        abstract: node.abstract,
        dome: parts > 0,
        parts,
        group: node.group ?? null,
        level: 0,
      });
    } else {
      items.set(key, { key, kind: "outside", node: index, entity: null, name: node.name, side: 1, ports: [] });
    }
    return key;
  };

  /** The item a node is drawn as in this scope: its containing island, or itself at the outer edge. */
  const itemOf = (index) => {
    const child = childIn(scene, index, scope);
    return child === undefined ? nodeItem(index, false) : nodeItem(child, true);
  };

  /** An edge target: a node of the world, an entity, or an id nothing in the world has. */
  const targetOf = (id) => {
    const index = scene.byId.get(id);
    if (index !== undefined) return { key: itemOf(index), index };
    const entity = scene.entityById.get(id);
    if (entity !== undefined) return { key: entityItem(entity), index: undefined, entity };
    const key = `missing:${id}`;
    if (!items.has(key))
      items.set(key, { key, kind: "outside", node: null, entity: null, name: id, side: 1, ports: [] });
    return { key, index: undefined };
  };

  const addTo = (map, key, record, values, inner) => {
    const entry = map.get(key) ?? record;
    for (const value of values) if (!entry.ports.includes(value)) entry.ports.push(value);
    if (inner !== undefined && !entry.inner.includes(inner)) entry.inner.push(inner);
    map.set(key, entry);
  };
  const lane = (from, to, kind, ports, inner) =>
    addTo(lanes, `${kind}|${from}|${to}`, { from, to, kind, ports: [], inner: [] }, ports, inner);
  const route = (from, to, ports, inner) =>
    addTo(air, `${from}|${to}`, { from, to, ports: [], inner: [] }, ports, inner);
  /** The node inside an island that `index` sits in: the island's direct child holding it, none for the island itself. */
  const innerOf = (key, index) => {
    const item = items.get(key);
    return item.kind === "island" ? childIn(scene, index, item.node) : undefined;
  };
  const notePorts = (key, ports) => {
    const item = items.get(key);
    if (item.ports) for (const port of ports) if (!item.ports.includes(port)) item.ports.push(port);
  };

  for (const index of scene.children.get(scope)) nodeItem(index, true);
  for (const index of scene.entityChildren.get(scope)) entityItem(index);

  scene.nodes.forEach((node, index) => {
    if (childIn(scene, index, scope) === undefined) return;
    const from = itemOf(index);
    const inner = innerOf(from, index);
    for (const edge of node.edges ?? []) {
      const target = targetOf(edge.to);
      if (target.key === from) continue;
      if (edge.kind === "implements") {
        lane(from, target.key, "implements", [], inner);
        continue;
      }
      // A port of a node deeper inside the target island is named with its node.
      const deeper = target.index !== undefined && items.get(target.key).node !== target.index;
      const label = (port) => (deeper ? `${scene.nodes[target.index].name}.${port}` : port);
      // Viewer R19: an entity's one port, or a dome port exposing one, is a data lane: the node works with the data.
      if (target.entity !== undefined) {
        const name = scene.entities[target.entity].name;
        const shown = items.get(target.key).kind === "island" ? [`${name}.data`] : ["data"];
        lane(from, target.key, "data", shown, inner);
        notePorts(target.key, shown);
        continue;
      }
      const kindOf = (port) => (target.index === undefined ? "call" : portKind(scene, target.index, port));
      const calls = edge.port.filter((port) => kindOf(port) === "call").map(label);
      const events = edge.port.filter((port) => kindOf(port) === "event").map(label);
      const data = edge.port.filter((port) => kindOf(port) === "data").map(label);
      // Listening to an event is an air route from the publisher; an edge with both kinds is both.
      if (calls.length) lane(from, target.key, "uses", calls, inner);
      if (events.length) route(target.key, from, events, inner);
      if (data.length) lane(from, target.key, "data", data, inner);
      notePorts(target.key, [...calls, ...events, ...data]);
    }
  });

  scene.world.placeholders.forEach((placeholder, index) => {
    const users = [];
    for (const id of placeholder.users) {
      const user = scene.byId.get(id);
      if (user === undefined || childIn(scene, user, scope) === undefined) continue;
      const from = itemOf(user);
      const known = users.find((entry) => entry.from === from);
      if (known) known.inner.push(innerOf(from, user));
      else users.push({ from, inner: [innerOf(from, user)] });
    }
    if (!users.length) return;
    const key = `tbd:${index}`;
    items.set(key, {
      key,
      kind: "hole",
      node: null,
      name: placeholder.description,
      side: 1,
      portKind: placeholder.kind,
      codeName: placeholder.name ?? null,
      users: [...placeholder.users].sort(),
    });
    for (const { from, inner } of users) for (const index of inner) lane(from, key, "hole", [], index);
  });

  if (scope !== null) {
    const entries = (scene.nodes[scope].ports ?? []).filter((port) => port.delegate);
    if (entries.length) {
      const name = `${scene.nodes[scope].name} ports`;
      items.set("entry", { key: "entry", kind: "entry", node: null, name, side: -1, ports: [] });
      for (const port of entries) {
        const child = scene.children.get(scope).find((index) => scene.nodes[index].id === port.delegate.to);
        const entity = scene.entityChildren.get(scope).find((index) => scene.entities[index].id === port.delegate.to);
        if (child === undefined && entity === undefined) continue;
        notePorts("entry", [port.name]);
        lane("entry", child === undefined ? entityItem(entity) : nodeItem(child, true), "entry", [port.name]);
      }
    }
  }

  levelIslands(items, [...lanes.values()]);

  const pillars = new Map();
  for (const item of items.values()) {
    if (item.kind !== "island" || item.group === null) continue;
    const pillar = pillars.get(item.group) ?? { id: item.group, name: item.group, members: [] };
    pillar.members.push(item.key);
    pillars.set(item.group, pillar);
  }

  return {
    scope,
    name: scope === null ? worldName(scene) : scene.nodes[scope].name,
    path: pathTo(scene, scope),
    items: [...items.values()],
    lanes: [...lanes.values()],
    air: [...air.values()],
    pillars: [...pillars.values()],
  };
}

/**
 * An island's level is the longest chain of calls it makes to other islands, its data lanes to entities in the scope
 * among them, so data lies below the nodes working with it; a cycle adds nothing.
 */
function levelIslands(items, lanes) {
  const calls = new Map();
  const ranked = (key) => items.get(key)?.kind === "island" || items.get(key)?.kind === "entity";
  for (const lane of lanes) {
    if ((lane.kind !== "uses" && lane.kind !== "data") || !ranked(lane.to)) continue;
    calls.set(lane.from, [...(calls.get(lane.from) ?? []), lane.to]);
  }
  const levels = new Map();
  const visiting = new Set();
  const level = (key) => {
    if (levels.has(key)) return levels.get(key);
    if (visiting.has(key)) return -1;
    visiting.add(key);
    const below = (calls.get(key) ?? []).map(level);
    visiting.delete(key);
    const value = below.length ? 1 + Math.max(...below) : 0;
    levels.set(key, value);
    return value;
  };
  for (const item of items.values()) if (ranked(item.key)) item.level = level(item.key);
}

/**
 * What the click panel shows for the node at `index`: its complexity with the parts it was estimated from, then its
 * NodeSpec fields only, the deprecation note, what, why, ports, requirements and source, in that order.
 */
export function detailsOf(scene, index) {
  const node = scene.nodes[index];
  const complexity = scene.complexity[index];
  const kind = node.external ? `external ${node.externalType ?? "api"}` : node.abstract ? "contract" : null;
  return {
    name: node.name,
    complexity: complexity && {
      level: complexity.level,
      parts: partsInWords(complexity.parts),
    },
    deprecated: deprecationOf(node),
    kind,
    what: node.what,
    why: node.why ?? null,
    sections: [
      {
        kind: "ports",
        label: "Ports",
        rows: (node.ports ?? []).map((port) => {
          const named = entitiesNamedBy(port).map((id) => scene.entities[scene.entityById.get(id)]?.name ?? id);
          return {
            name: port.name,
            meta: [
              port.kind,
              port.purpose,
              port.delegate ? `via ${port.delegate.port}` : null,
              named.length ? `passes ${named.join(", ")}` : null,
            ]
              .filter((part) => part)
              .join(" · "),
          };
        }),
      },
      {
        kind: "requirements",
        label: "Requirements",
        rows: (node.requirements ?? []).map((requirement) => ({
          name: requirement.kind === "constraint" ? `${requirement.id} (constraint)` : requirement.id,
          meta: requirement.text,
        })),
      },
      { kind: "source", label: "Source", rows: listOf(node.source) },
    ],
  };
}

/**
 * The ports that lead to the entity at `index`, as [node position, port name]: src/shared/port-path.ts's walk the
 * other way round (PortPath R1), from the entity up through each dome port delegating to it; a dome port exposing its data port, and
 * a dome port exposing that one, up to the top.
 */
function dataPortsOf(scene, index) {
  const leads = [];
  // Each step is an [id, port] pair a dome port may delegate to; one seen before ends the walk, so a delegate cycle
  // in an unchecked world (two nodes sharing an id) never loops.
  const seen = new Set();
  let front = [[scene.entities[index].id, "data"]];
  while (front.length) {
    const next = [];
    for (const [id, name] of front) {
      const key = `${id}\u0000${name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      scene.nodes.forEach((node, at) => {
        for (const port of listOf(node.ports)) {
          if (port.delegate?.to !== id || port.delegate.port !== name) continue;
          leads.push([at, port.name]);
          next.push([node.id, port.name]);
        }
      });
    }
    front = next;
  }
  return leads;
}

/**
 * Viewer R19: what the click panel shows for the entity at `index`: its deprecation note, what, why, fields, the nodes that use
 * its data port (directly or through a dome port exposing it), the ports whose shapes name it, and its source.
 */
export function entityDetailsOf(scene, index) {
  const entity = scene.entities[index];
  const leads = dataPortsOf(scene, index);
  const users = [];
  scene.nodes.forEach((node) => {
    for (const edge of listOf(node.edges)) {
      if (edge.kind !== "uses") continue;
      const ports = listOf(edge.port);
      const direct = edge.to === entity.id && ports.includes("data");
      const via = leads.find(([at, port]) => scene.nodes[at].id === edge.to && ports.includes(port));
      if (direct) users.push({ name: node.name, meta: "uses its data port" });
      else if (via) users.push({ name: node.name, meta: `via ${scene.nodes[via[0]].name}.${via[1]}` });
    }
  });
  const passers = [];
  scene.nodes.forEach((node) => {
    for (const port of listOf(node.ports)) {
      if (port.delegate || !entitiesNamedBy(port).includes(entity.id)) continue;
      passers.push({
        name: `${node.name} › ${port.name}`,
        meta: [port.kind, port.purpose].filter((p) => p).join(" · "),
      });
    }
  });
  return {
    name: entity.name,
    complexity: null,
    deprecated: deprecationOf(entity),
    kind: "entity",
    what: entity.what,
    why: entity.why ?? null,
    sections: [
      {
        kind: "fields",
        label: "Fields",
        rows: listOf(entity.fields).map((field) => ({ name: field.name, meta: shapeText(scene, field.shape) })),
      },
      { kind: "users", label: "Used by", rows: users },
      { kind: "passers", label: "Passed by", rows: passers },
      { kind: "source", label: "Source", rows: listOf(entity.source) },
    ],
  };
}

/** Ties in search: nodes, then nodes ranked up with their port, entities, holes, ports. */
const KIND_ORDER = { node: 0, promoted: 1, entity: 2, hole: 3, port: 4 };
/** Subsequence matches need this many query characters: shorter ones match nearly anything. */
const SUBSEQUENCE_FROM = 3;
const WORD_CHAR = /[\p{L}\p{N}]/u;
const UPPER = /\p{Lu}/u;
const LOWER_OR_DIGIT = /[\p{Ll}\p{N}]/u;
/** A port named after its node: `stock reserve`, `stock.reserve`, `Stock › reserve`, `stock/reserve`; the node's part and the port's around the last separators. */
const OWNER_AND_PORT = /^(.+?)[\s.›/]+([^\s.›/]+)$/u;

/** The query as matchText takes it: folded, and its letters and digits alone for word starts and subsequences. */
const queryOf = (full) => ({ full, compact: full.replace(/[^\p{L}\p{N}]/gu, "") });
/** `match` with its positions `by` characters further right, as in a label behind a prefix; null stays null. */
const shifted = (match, by) => match && { ...match, positions: match.positions.map((at) => at + by) };

/** `length` indexes from `from` on. */
const range = (from, length) => Array.from({ length }, (_, i) => from + i);

/** Lower case, one UTF-16 unit per unit, so an index into it is an index into `text`. */
function fold(text) {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const lower = text[i].toLowerCase();
    out += lower.length === 1 ? lower : text[i];
  }
  return out;
}

/** Where words start: the first letter or digit after anything else, and a capital after a small letter or digit (camelCase). */
function wordStarts(text) {
  const starts = [];
  for (let i = 0; i < text.length; i++) {
    if (!WORD_CHAR.test(text[i])) continue;
    if (i === 0 || !WORD_CHAR.test(text[i - 1]) || (UPPER.test(text[i]) && LOWER_OR_DIGIT.test(text[i - 1]))) {
      starts.push(i);
    }
  }
  return starts;
}

/**
 * `q` from character `qi` on as prefixes of words in order, from word `from` on (words may be skipped): the matched
 * indexes, or null. `failed` remembers dead ends, so a long description stays quick.
 */
function wordMatch(low, starts, q, qi, from, failed) {
  if (qi === q.length) return [];
  const key = qi * (starts.length + 1) + from;
  if (failed.has(key)) return null;
  for (let w = from; w < starts.length; w++) {
    let n = 0;
    while (qi + n < q.length && low[starts[w] + n] === q[qi + n]) n++;
    for (; n > 0; n--) {
      let next = w + 1;
      while (next < starts.length && starts[next] < starts[w] + n) next++;
      const rest = wordMatch(low, starts, q, qi + n, next, failed);
      if (rest) return [...range(starts[w], n), ...rest];
    }
  }
  failed.add(key);
  return null;
}

/** The tightest run holding `q`'s characters in order, scored by its span; null if there is none. */
function subsequence(low, q) {
  let best = null;
  for (let start = low.indexOf(q[0]); start !== -1; start = low.indexOf(q[0], start + 1)) {
    const positions = [start];
    for (let i = start + 1; i < low.length && positions.length < q.length; i++) {
      if (low[i] === q[positions.length]) positions.push(i);
    }
    if (positions.length < q.length) break; // no later start finishes either
    const span = positions[positions.length - 1] - start + 1;
    if (!best || span < best.score) best = { tier: 5, score: span, positions };
  }
  return best;
}

/**
 * How `text` matches the query at its best tier: { tier, score, positions } or null. A `sentence` (a hole's
 * description) matches word starts only as one run from a single word start, and never as a subsequence: its words
 * are many, so skipping some would match almost any query.
 */
function matchText(text, query, sentence) {
  const low = fold(text);
  const { full, compact } = query;
  if (low === full) return { tier: 1, score: 0, positions: range(0, full.length) };
  if (low.startsWith(full)) return { tier: 2, score: 0, positions: range(0, full.length) };
  if (sentence) {
    const start = wordStarts(text).find((at) => low.startsWith(full, at));
    if (start !== undefined) return { tier: 3, score: 0, positions: range(start, full.length) };
  } else {
    const words = compact ? wordMatch(low, wordStarts(text), compact, 0, 0, new Set()) : null;
    if (words) return { tier: 3, score: 0, positions: words };
  }
  const at = low.indexOf(full);
  if (at !== -1) return { tier: 4, score: 0, positions: range(at, full.length) };
  return !sentence && compact.length >= SUBSEQUENCE_FROM ? subsequence(low, compact) : null;
}

/** A hole's home: the deepest scope holding every user, so each is drawn there as an island or inside one; undefined if no user resolves. */
function holeHome(scene, placeholder) {
  let home;
  for (const id of placeholder.users) {
    const user = scene.byId.get(id);
    if (user === undefined) continue;
    const chain = pathTo(scene, scene.parents[user]).map((crumb) => crumb.scope);
    if (!home) home = chain;
    else {
      let n = 0;
      while (n < home.length && n < chain.length && home[n] === chain[n]) n++;
      home = home.slice(0, n);
    }
  }
  return home?.[home.length - 1];
}

/**
 * Every node and port matching `query` by name and every tbd hole by its description, across all scopes, best
 * first: by tier (exact, prefix, word starts, substring, subsequence), a subsequence by its span, then nodes, holes,
 * ports, each in world order. Case-insensitive; holes match word starts only as one run and stop at substring;
 * subsequences need 3 characters. A query with a separator also names a port after its node: the part before the
 * last separator matches the node's name, the rest the port's, ranked by the worse tier. A blank query matches
 * nothing. A hole also matches by its export name, as a node does. A node found by its name's start (prefix, word
 * starts) ranks with its own port that matches better, after the nodes matching that well themselves. Each hit lands in
 * its home scope as `key`.
 */
export function search(scene, query) {
  const full = fold(query.trim());
  if (full === "") return [];
  const q = queryOf(full);
  const parts = full.match(OWNER_AND_PORT);
  const ownerQ = parts && queryOf(parts[1]);
  const portQ = parts && queryOf(parts[2]);
  const found = [];
  const add = (kind, label, match, scope, key, node, port, entity = null) => {
    if (!match) return;
    found.push({
      rank: match.tier,
      score: match.score,
      order: KIND_ORDER[kind],
      hit: {
        kind,
        label,
        positions: match.positions,
        tier: match.tier,
        scope,
        path: pathTo(scene, scope),
        key,
        node,
        entity,
        port,
      },
    });
  };
  scene.nodes.forEach((node, index) => {
    add("node", node.name, matchText(node.name, q, false), scene.parents[index], `node:${index}`, index, null);
  });
  scene.entities.forEach((entity, index) => {
    const scope = scene.entityParents[index];
    add("entity", entity.name, matchText(entity.name, q, false), scope, `entity:${index}`, null, null, index);
  });
  scene.world.placeholders.forEach((placeholder, index) => {
    const home = holeHome(scene, placeholder);
    if (home === undefined) return;
    // `tbd notifyCustomer: Tell a customer…`: its export name as a node's, its description as a sentence; the better one.
    const prefix = placeholder.name ? `tbd ${placeholder.name}: ` : "tbd: ";
    const byName = placeholder.name ? shifted(matchText(placeholder.name, q, false), "tbd ".length) : null;
    const byText = shifted(matchText(placeholder.description, q, true), prefix.length);
    const match = !byText || (byName && byName.tier <= byText.tier) ? byName : byText;
    add("hole", prefix + placeholder.description, match, home, `tbd:${index}`, null, null);
  });
  scene.nodes.forEach((node, index) => {
    const prefix = `${node.name} › `;
    // `stock reserve`: the node's name before the last separator, the port's after; as good as the worse of the two.
    const owner = ownerQ && matchText(node.name, ownerQ, false);
    for (const port of node.ports ?? []) {
      const plain = shifted(matchText(port.name, q, false), prefix.length);
      const named = owner && shifted(matchText(port.name, portQ, false), prefix.length);
      const both = named && {
        tier: Math.max(owner.tier, named.tier),
        score: owner.score + named.score,
        positions: [...owner.positions, ...named.positions],
      };
      const match = both && (!plain || both.tier <= plain.tier) ? both : plain;
      add("port", prefix + port.name, match, scene.parents[index], `node:${index}`, index, port.name);
    }
  });
  // `load`: LoadWorld (prefix) before LoadWorld › load (exact). A node found by its name's start ranks with its best
  // port, after nodes as good themselves: both land on it, and the node is what the name was typed for.
  const nodes = new Map(found.filter((entry) => entry.hit.kind === "node").map((entry) => [entry.hit.node, entry]));
  for (const entry of found) {
    const node = entry.hit.kind === "port" && nodes.get(entry.hit.node);
    if (node && node.hit.tier <= 3 && entry.rank < node.rank)
      Object.assign(node, { rank: entry.rank, score: entry.score, order: KIND_ORDER.promoted });
  }
  // Stable: equal rank, score and order keep world order.
  return found.sort((a, b) => a.rank - b.rank || a.score - b.score || a.order - b.order).map((entry) => entry.hit);
}

/**
 * Where a double-click on an item of `view` lands: the node it stands for (the entry: the open dome) in that node's
 * home scope, its parent, with the ports the item shows. Null for what is no node: a hole, an id missing from the
 * world. An island lands where it is; the page opens a dome island instead.
 */
export function landingOf(scene, view, key) {
  const item = view.items.find((entry) => entry.key === key);
  if (!item) return null;
  const node = item.kind === "entry" ? view.scope : item.node;
  if (node === null) return null;
  const scope = scene.parents[node];
  return { scope, path: pathTo(scene, scope), key: `node:${node}`, node, ports: [...(item.ports ?? [])] };
}

/**
 * What stands for each hit in `view`: its own item if drawn there (an island, external or outside proxy), else the
 * island containing it; the open dome and its ports: the entry; a port's node stands for the port; a hole only where
 * it is drawn. One light per item, in hit order, with how many hits from inside it stands for. Subsequence hits light
 * nothing while a better hit lights something here: next to real hits, loose ones would light half the map.
 */
export function lightsFor(scene, view, hits) {
  const drawn = new Set(view.items.map((item) => item.key));
  const standIn = (hit) => {
    if (drawn.has(hit.key)) return hit.key;
    // An entity not drawn here stands in the island holding its parent.
    const node = hit.entity === null ? hit.node : scene.entityParents[hit.entity];
    if (node === null) return undefined;
    const child = childIn(scene, node, view.scope);
    if (child !== undefined) return `node:${child}`;
    // The open dome is not drawn in itself; its ports stand at the edge as the entry.
    return hit.node === view.scope && drawn.has("entry") ? "entry" : undefined;
  };
  const light = (some) => {
    const lights = new Map();
    for (const hit of some) {
      const key = standIn(hit);
      if (key === undefined) continue;
      const entry = lights.get(key) ?? { key, inside: 0 };
      if (key !== hit.key && key !== "entry") entry.inside++;
      lights.set(key, entry);
    }
    return [...lights.values()];
  };
  const better = light(hits.filter((hit) => hit.tier < 5));
  return better.length ? better : light(hits);
}

/**
 * The view's one dependency graph, both ways, with the number of hops: `down` what an item depends on, `up` what
 * depends on it. A call, a tbd hole and an entry into a dome are dependencies, and so is an event: its listener depends
 * on its publisher. A contract it implements is not. Breadth first, so an item reached two ways counts once at its
 * nearest hop. `dependsOn` and `usedBy` count nodes only, all hops and direct: tbd holes and the dome's entry are in
 * the graph but are not nodes.
 */
export function conesOf(view) {
  const out = new Map();
  const into = new Map();
  const link = (from, to) => {
    out.set(from, [...(out.get(from) ?? []), to]);
    into.set(to, [...(into.get(to) ?? []), from]);
  };
  for (const lane of view.lanes) if (lane.kind !== "implements") link(lane.from, lane.to);
  for (const route of view.air) link(route.to, route.from);
  const isNode = new Map(view.items.map((item) => [item.key, item.kind !== "hole" && item.kind !== "entry"]));
  const count = (hops) => {
    let all = 0;
    let direct = 0;
    for (const [key, hop] of hops) {
      if (!isNode.get(key)) continue;
      all++;
      if (hop === 1) direct++;
    }
    return { all, direct };
  };
  const reach = (start, next) => {
    const hops = new Map();
    let front = [start];
    for (let hop = 1; front.length; hop++) {
      const following = [];
      for (const key of front) {
        for (const other of next.get(key) ?? []) {
          if (other === start || hops.has(other)) continue;
          hops.set(other, hop);
          following.push(other);
        }
      }
      front = following;
    }
    return hops;
  };
  const cones = new Map();
  for (const item of view.items) {
    const down = reach(item.key, out);
    const up = reach(item.key, into);
    cones.set(item.key, { down, up, dependsOn: count(down), usedBy: count(up) });
  }
  return cones;
}

const TAU = Math.PI * 2;
/** An angle in [-π, π). */
const wrapAngle = (angle) => angle - TAU * Math.floor((angle + Math.PI) / TAU);

/**
 * The angle nearest `want` on a ring of radius `r` where a footprint of radius `foot` touches none of `others`
 * ({ angle, foot } on the same ring) with `gap` to spare; null when the ring has no room left. On a ring of radius 0
 * (one node in the middle) every angle is the same spot.
 */
export function freeAngle(want, r, foot, others, gap = 0.5) {
  if (r <= 0) return others.length ? null : wrapAngle(want);
  // how far round the ring another footprint keeps this one; past the ring's diameter it keeps it off the whole ring
  const half = (other) => {
    const chord = (foot + other.foot + gap) / r;
    return chord > 2 ? Number.POSITIVE_INFINITY : 2 * Math.asin(chord / 2);
  };
  const clear = (angle) => others.every((other) => Math.abs(wrapAngle(angle - other.angle)) >= half(other) - 1e-9);
  const sides = others.filter((other) => Number.isFinite(half(other)));
  const candidates = [want, ...sides.flatMap((other) => [other.angle + half(other), other.angle - half(other)])];
  let best = null;
  for (const angle of candidates) {
    if (!clear(angle)) continue;
    const distance = Math.abs(wrapAngle(angle - want));
    if (best === null || distance < best.distance) best = { angle: wrapAngle(angle), distance };
  }
  return best === null ? null : best.angle;
}

/**
 * Saved positions as angles: `{ ang }` as saved. Anything else is dropped, positions saved before the level rings
 * among them: only the islands someone moved were saved, so the centre they were placed round is not known.
 */
export function savedAngles(saved) {
  const angles = new Map();
  for (const [key, p] of Object.entries(saved)) if (p && Number.isFinite(p.ang)) angles.set(key, wrapAngle(p.ang));
  return angles;
}

/** The gap the Mountain keeps between two footprints, on a ring and between rings; dragging keeps it too. */
export const RING_GAP = 0.5;

/**
 * The Mountain layout of a view's islands: one ring per level, the highest level innermost (alone in the middle when it
 * holds one island), level 0 outermost. `foot` gives each island's footprint radius; `fixed` the angles the user moved
 * islands to. Each ring is as far out as needed for its footprints to clear the next ring in and each other by `gap`.
 * Islands keep their fixed angle as near as they can, the rest are spread evenly in the order of the angles of the
 * islands they share lanes with further in (by `seed` where they share none); no two footprints on a ring ever touch:
 * a fixed angle taken already moves to the nearest free one, and a ring with no room left grows until all fit.
 * Deterministic: the same view, seeds and fixed angles give the same layout.
 */
export function mountainLayout(view, { foot, seed, fixed = new Map(), gap = RING_GAP, step = 3.7 }) {
  const islands = view.items.filter((item) => item.kind === "island" || item.kind === "entity");
  const maxLevel = islands.reduce((max, item) => Math.max(max, item.level), 0);
  const neighbours = new Map();
  for (const lane of view.lanes) {
    neighbours.set(lane.from, [...(neighbours.get(lane.from) ?? []), lane.to]);
    neighbours.set(lane.to, [...(neighbours.get(lane.to) ?? []), lane.from]);
  }
  const rings = [];
  const angles = new Map();
  let inner = null;
  for (let level = maxLevel; level >= 0; level--) {
    const on = islands.filter((item) => item.level === level);
    const widest = on.reduce((max, item) => Math.max(max, foot(item.key)), 0);
    let r = 0;
    if (inner !== null) r = inner.r + Math.max(step, inner.widest + widest + gap);
    // neighbours on the ring stand one even step apart: their chord must clear the two widest footprints
    if (on.length > 1) r = Math.max(r, (2 * widest + gap) / (2 * Math.sin(Math.PI / on.length)));
    // the angle each island leans toward: the mean direction of what it shares lanes with that is placed already
    const want = on.map((item) => {
      let x = 0;
      let z = 0;
      for (const other of neighbours.get(item.key) ?? []) {
        const angle = angles.get(other);
        if (angle === undefined || other === item.key) continue;
        x += Math.cos(angle);
        z += Math.sin(angle);
      }
      const angle = Math.hypot(x, z) > 1e-6 ? Math.atan2(z, x) : (seed(item.key) % 6283) / 1000;
      return { item, angle };
    });
    want.sort((a, b) => a.angle - b.angle || (a.item.key < b.item.key ? -1 : 1));
    // spread evenly in that order, turned to sit as close to the wanted angles as possible
    const even = TAU / on.length;
    let sx = 0;
    let sz = 0;
    want.forEach((w, i) => {
      sx += Math.cos(w.angle - i * even);
      sz += Math.sin(w.angle - i * even);
    });
    const turn = Math.atan2(sz, sx);
    // the fixed islands first, each where it was or the nearest free angle, then the rest at their even spots
    const order = [...want.filter((w) => fixed.has(w.item.key)), ...want.filter((w) => !fixed.has(w.item.key))];
    const targets = new Map(want.map((w, i) => [w.item.key, fixed.get(w.item.key) ?? turn + i * even]));
    const place = (radius) => {
      const placed = [];
      for (const w of order) {
        const angle = freeAngle(targets.get(w.item.key), radius, foot(w.item.key), placed, gap);
        if (angle === null) return null;
        placed.push({ key: w.item.key, angle, foot: foot(w.item.key) });
      }
      return placed;
    };
    let placed = place(r);
    while (placed === null) {
      r = Math.max(r * 1.15, r + widest, r + gap);
      placed = place(r);
    }
    rings[level] = r;
    for (const p of placed) angles.set(p.key, p.angle);
    inner = { r, widest };
  }
  const positions = new Map();
  for (const item of islands) {
    const r = rings[item.level];
    const angle = angles.get(item.key);
    positions.set(item.key, { angle, r, x: Math.cos(angle) * r, z: Math.sin(angle) * r });
  }
  const outer = islands.reduce((max, item) => Math.max(max, rings[item.level] + foot(item.key)), 0);
  return { rings, positions, outer };
}
