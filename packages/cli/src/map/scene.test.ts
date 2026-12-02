import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadWorld } from "../load/load-world.ts";
import { entityIdsOfPort, shapeWords } from "../shared/shapes.ts";
import {
  conesOf,
  detailsOf,
  entitiesNamedBy,
  entityDetailsOf,
  freeAngle,
  landingOf,
  lightsFor,
  type MapWorld,
  mapScene,
  mountainLayout,
  type ScopeView,
  savedAngles,
  scopeView,
  search,
  shapeText,
} from "./scene.js";

const EXAMPLE = join(import.meta.dir, "../../../world/example");
const root = mkdtempSync(join(tmpdir(), "nuhokai-scene-test-"));

/** packages/world/example as a repo's world: imports @nuhokai/world; the compile-time-only file stays out. */
function exampleWorld(): string {
  mkdirSync(join(root, "nuhokai"));
  for (const file of readdirSync(EXAMPLE)) {
    if (file.endsWith(".test.ts") || file === "type-errors.ts") continue;
    const source = readFileSync(join(EXAMPLE, file), "utf8").replaceAll('"../src/index.ts"', '"@nuhokai/world"');
    writeFileSync(join(root, "nuhokai", file), source);
  }
  return root;
}

const loaded = await loadWorld(exampleWorld());
/** The example world as the map's data block holds it: each node as its NodeSpec, each entity as its EntitySpec. */
const world: MapWorld = {
  ...loaded,
  nodes: loaded.nodes.map((node) => node.spec),
  entities: loaded.entities.map((entity) => entity.spec),
};
const scene = mapScene(world);
const indexOf = (name: string) => world.nodes.findIndex((node) => node.name === name);

afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A view's items and connections by name, so expectations read like the map. */
function named(view: ScopeView) {
  const name = (key: string) => view.items.find((item) => item.key === key)?.name;
  return {
    items: Object.fromEntries(view.items.map((item) => [item.name, item])),
    lanes: view.lanes.map((lane) => [lane.kind, name(lane.from), name(lane.to), lane.ports]),
    air: view.air.map((route) => [name(route.from), name(route.to), route.ports]),
  };
}

const HOLE = "Tell a customer that their order changed; channel (mail, push) not decided yet.";
/** The hole's results row: its export name, then its description. */
const HOLE_LABEL = `tbd notifyCustomer: ${HOLE}`;

test("top level: Stock's Postgres lane and the notifyCustomer hole start at Shop", () => {
  const top = named(scopeView(scene, null));

  expect(top.lanes).toEqual([
    ["implements", "Shop", "AuditLog", []],
    ["uses", "Shop", "Postgres", ["query"]],
    ["hole", "Shop", HOLE, []],
  ]);
  expect(top.air).toEqual([]);
  expect(top.items.Postgres).toMatchObject({ kind: "external", look: "db", side: 1 });
  expect(top.items.AuditLog).toMatchObject({ kind: "island", abstract: true, complexity: "simple" });
  // Its parts: Orders, Stock, Order and OrderLine.
  expect(top.items.Shop).toMatchObject({ kind: "island", dome: true, parts: 4 });
  expect(top.items[HOLE]).toMatchObject({ kind: "hole", side: 1, portKind: "call" });
});

test("the top level is named after the world, as its view and first breadcrumb", () => {
  const top = scopeView(scene, null);

  expect(world.name).toBe("Shop");
  expect(top.name).toBe("Shop");
  expect(top.path).toEqual([{ scope: null, name: "Shop" }]);
});

test("a world without a name, or with a blank one, still calls its top level World", () => {
  const unnamed: MapWorld = {
    id: "w",
    nodes: [],
    entities: [],
    placeholders: [],
  };

  for (const loaded of [unnamed, { ...unnamed, name: "  " }]) {
    const top = scopeView(mapScene(loaded), null);
    expect(top.name).toBe("World");
    expect(top.path).toEqual([{ scope: null, name: "World" }]);
  }
});

test("inside Shop: the same lane and hole start at Stock, entries lead to their delegate, entities lie below", () => {
  const view = scopeView(scene, indexOf("Shop"));
  const shop = named(view);

  expect(view.path.map((crumb) => crumb.name)).toEqual(["Shop", "Shop"]);
  expect(view.items.filter((item) => item.kind === "island").map((item) => item.name)).toEqual(["Orders", "Stock"]);
  expect(shop.lanes).toEqual([
    ["data", "Orders", "Order", ["data"]],
    ["data", "Orders", "OrderLine", ["data"]],
    ["uses", "Orders", "Stock", ["reserve"]],
    ["implements", "Orders", "AuditLog", []],
    ["uses", "Stock", "Postgres", ["query"]],
    ["hole", "Orders", HOLE, []],
    ["hole", "Stock", HOLE, []],
    ["entry", "Shop ports", "Orders", ["placeOrder", "orderHistory"]],
    ["entry", "Shop ports", "Order", ["orders"]],
  ]);
  // Shop's entities: slabs on level 0, below Orders, which works with them.
  expect(view.items.filter((item) => item.kind === "entity").map((item) => [item.name, item.level])).toEqual([
    ["Order", 0],
    ["OrderLine", 0],
  ]);
  // Stock listens to Orders.cancelled: an air route from the publisher.
  expect(shop.air).toEqual([["Orders", "Stock", ["cancelled"]]]);
  expect(shop.items.AuditLog).toMatchObject({ kind: "outside", side: 1 });
  expect(shop.items.Postgres).toMatchObject({ kind: "external", look: "db" });
  expect(shop.items.Orders).toMatchObject({ level: 1 });
  expect(shop.items.Stock).toMatchObject({ level: 0 });
});

test("an edge listing a call and an event port is a lane and an air route; groups are pillars", () => {
  const leaf = (id: string, name: string, extra: object = {}) => ({
    schema: "nuhokai/node@1" as const,
    id,
    name,
    parent: null,
    external: false,
    abstract: false,
    what: name,
    why: name,
    source: [],
    ...extra,
  });
  const loaded: MapWorld = {
    id: "w",
    nodes: [
      leaf("a", "A", {
        group: "core",
        ports: [
          { name: "run", kind: "call", purpose: "run" },
          { name: "ran", kind: "event", purpose: "ran" },
        ],
      }),
      leaf("b", "B", { group: "core", edges: [{ kind: "uses", to: "a", port: ["run", "ran"] }] }),
      leaf("c", "C", { external: true, externalType: "caller", edges: [{ kind: "uses", to: "b", port: ["x"] }] }),
    ],
    entities: [],
    placeholders: [],
  };

  const view = scopeView(mapScene(loaded), null);
  const top = named(view);

  expect(top.lanes).toEqual([
    ["uses", "B", "A", ["run"]],
    ["uses", "C", "B", ["x"]],
  ]);
  expect(top.air).toEqual([["A", "B", ["ran"]]]);
  expect(top.items.C).toMatchObject({ kind: "external", look: "village", side: -1 });
  expect(view.pillars).toEqual([{ id: "core", name: "core", members: ["node:0", "node:1"] }]);
});

test("a call cycle between islands still gets finite levels", () => {
  const leaf = (id: string, to: string) => ({
    schema: "nuhokai/node@1" as const,
    id,
    name: id,
    parent: null,
    external: false,
    abstract: false,
    what: id,
    why: id,
    source: [],
    edges: [{ kind: "uses" as const, to, port: ["p"] }],
  });
  const view = scopeView(
    mapScene({
      id: "w",
      nodes: [leaf("a", "b"), leaf("b", "a")],
      entities: [],
      placeholders: [],
    }),
    null,
  );

  expect(view.items.map((item) => (item.kind === "island" ? item.level : null))).toEqual([1, 0]);
});

test("the click panel shows Orders' own NodeSpec fields only", () => {
  const orders = world.nodes[indexOf("Orders")];
  if (!orders) throw new Error("no Orders");
  const details = detailsOf(scene, indexOf("Orders"));

  expect(details).toEqual({
    name: "Orders",
    // Its data ports count: Order and OrderLine are siblings, outside it.
    complexity: { level: "simple", parts: "3 ports · 3 used ports · 1 tbd hole · 1 requirement" },
    deprecated: null,
    kind: null,
    what: orders.what,
    why: orders.why ?? null,
    sections: [
      {
        kind: "ports",
        label: "Ports",
        rows: [
          { name: "place", meta: "call · Place an order · passes OrderLine, Order" },
          { name: "cancelled", meta: "event · An order was cancelled · passes Order" },
        ],
      },
      { kind: "requirements", label: "Requirements", rows: [] },
      { kind: "source", label: "Source", rows: [] },
    ],
  });
  expect(detailsOf(scene, indexOf("Postgres"))).toMatchObject({ kind: "external db", complexity: null });
  expect(detailsOf(scene, indexOf("AuditLog")).sections[1]?.rows).toEqual([
    { name: "R1", meta: "Every change is listed with author and time." },
  ]);
});

test("an entity's panel: its fields, the nodes using its data port and the ports passing it", () => {
  const order = scene.entities.findIndex((entity) => entity.name === "Order");
  const spec = scene.entities[order];
  if (!spec) throw new Error("no Order");
  expect(entityDetailsOf(scene, order)).toEqual({
    name: "Order",
    complexity: null,
    deprecated: null,
    kind: "entity",
    what: spec.what,
    why: spec.why,
    sections: [
      {
        kind: "fields",
        label: "Fields",
        rows: [
          { name: "id", meta: "stable, assigned at placement" },
          { name: "buyer", meta: "Buyer" },
          { name: "lines", meta: "one or more OrderLine" },
          { name: "state", meta: "placed, cancelled or delivered" },
        ],
      },
      { kind: "users", label: "Used by", rows: [{ name: "Orders", meta: "uses its data port" }] },
      {
        kind: "passers",
        label: "Passed by",
        rows: [
          { name: "Orders › place", meta: "call · Place an order" },
          { name: "Orders › cancelled", meta: "event · An order was cancelled" },
        ],
      },
      { kind: "source", label: "Source", rows: [] },
    ],
  });
});

test("entities: a node using a dome's data port draws a data lane to the dome, and counts in the entity's users", () => {
  const leaf = (id: string, name: string, extra: object = {}) => ({
    schema: "nuhokai/node@1" as const,
    ...{ id, name, parent: null, external: false, abstract: false, what: name, why: name, source: [] },
    ...extra,
  });
  const data: MapWorld = {
    id: "w",
    nodes: [
      leaf("d", "Data", { ports: [{ name: "rows", kind: "data", purpose: "r", delegate: { to: "e", port: "data" } }] }),
      leaf("r", "Report", { edges: [{ kind: "uses", to: "d", port: ["rows"] }] }),
      leaf("x", "Raw", { edges: [{ kind: "uses", to: "e", port: ["data"] }] }),
    ],
    entities: [{ id: "e", name: "Row", parent: "d", what: "a row", why: "w", source: [], fields: [] }],
    placeholders: [],
  };
  const top = scopeView(mapScene(data), null);
  expect(top.lanes.map((lane) => [lane.kind, lane.from, lane.to, lane.ports])).toEqual([
    ["data", "node:1", "node:0", ["rows"]],
    // An entity inside a dome is drawn as that dome here.
    ["data", "node:2", "node:0", ["Row.data"]],
  ]);
  const inside = scopeView(mapScene(data), 0);
  expect(inside.items.filter((item) => item.kind === "entity")).toEqual([
    { key: "entity:0", kind: "entity", node: null, entity: 0, name: "Row", side: 0, level: 0 },
  ]);
  // The dome's data port enters at its entity.
  expect(inside.lanes.map((lane) => [lane.kind, lane.from, lane.to, lane.ports])).toEqual([
    ["entry", "entry", "entity:0", ["rows"]],
  ]);
  expect(entityDetailsOf(mapScene(data), 0).sections[1]?.rows).toEqual([
    { name: "Report", meta: "via Data.rows" },
    { name: "Raw", meta: "uses its data port" },
  ]);
  expect(search(mapScene(data), "row")).toMatchObject([
    { kind: "entity", key: "entity:0", scope: 0 },
    { kind: "port" },
  ]);
});

test("the click panel shows a node without source, as a world file may hold one", () => {
  const orders = world.nodes[indexOf("Orders")];
  if (!orders) throw new Error("no Orders");
  const { source: _source, ...unsourced } = orders;
  const details = detailsOf(mapScene({ ...world, nodes: [unsourced as typeof orders] }), 0);

  expect(details.sections.at(-1)).toEqual({ kind: "source", label: "Source", rows: [] });
});

test("the click panel lists a node's source paths as written, for the viewer to cut and copy", () => {
  const orders = world.nodes[indexOf("Orders")];
  if (!orders) throw new Error("no Orders");
  const source = ["src/orders/deeply/nested/place-order.ts", "src/**/*.generated.ts"];
  const details = detailsOf(mapScene({ ...world, nodes: [{ ...orders, source }] }), 0);

  expect(details.sections.map((section) => section.kind)).toEqual(["ports", "requirements", "source"]);
  expect(details.sections.at(-1)).toEqual({ kind: "source", label: "Source", rows: source });
});

test("complexity is estimated from the spec: ports, uses outside itself, holes, requirements, nodes inside", () => {
  const spec = (id: string, extra: object = {}) => ({
    schema: "nuhokai/node@1" as const,
    id,
    name: id,
    parent: null,
    external: false,
    abstract: false,
    what: id,
    why: id,
    source: [],
    ...extra,
  });
  const ports = (...names: string[]) => names.map((name) => ({ name, kind: "call" as const, purpose: name }));
  const requirements = (count: number) => Array.from({ length: count }, (_, at) => ({ id: `R${at}`, text: "r" }));
  const uses = (to: string, ...port: string[]) => ({ kind: "uses" as const, to, port });
  const scene = mapScene({
    id: "w",
    nodes: [
      spec("store", { abstract: true, ports: ports("keep"), requirements: requirements(2) }),
      spec("ext", { external: true, ports: ports("call") }),
      spec("util", { ports: ports("a", "b") }),
      // A dome: one component at its own level. The edge from inner to peer stays inside it and does not count.
      spec("dome", { ports: ports("run"), requirements: requirements(1) }),
      spec("inner", {
        parent: "dome",
        ports: ports("run"),
        requirements: requirements(9),
        edges: [uses("peer", "x"), uses("util", "a"), uses("ext", "call"), { kind: "implements", to: "store" }],
      }),
      spec("peer", { parent: "dome", ports: ports("x"), edges: [uses("util", "a", "b")] }),
    ],
    entities: [],
    placeholders: [{ kind: "call", description: "later", name: "later", users: ["peer"] }] as never,
  });

  expect(scene.complexity).toEqual([
    { level: "simple", score: 3, parts: { ports: 1, uses: 0, holes: 0, requirements: 2, inside: 0 } },
    // An external has none: it is not ours to build.
    null,
    { level: "simple", score: 2, parts: { ports: 2, uses: 0, holes: 0, requirements: 0, inside: 0 } },
    // util.a is used by both nodes inside and counts once; the hole and the two nodes inside count.
    { level: "simple", score: 8, parts: { ports: 1, uses: 3, holes: 1, requirements: 1, inside: 2 } },
    // An implementor carries its contract's port and requirements; from 16 a node is complex.
    { level: "complex", score: 16, parts: { ports: 2, uses: 3, holes: 0, requirements: 11, inside: 0 } },
    { level: "simple", score: 4, parts: { ports: 1, uses: 2, holes: 1, requirements: 0, inside: 0 } },
  ]);
  const view = scopeView(scene, 3);
  expect(view.items.find((item) => item.name === "inner")).toMatchObject({ kind: "island", complexity: "complex" });
  expect(detailsOf(scene, 3).complexity).toEqual({
    level: "simple",
    parts: "1 port · 3 used ports · 1 tbd hole · 1 requirement · 2 nodes inside",
  });
});

test("complexity has three steps: simple under 10, mid from 10, complex from 16; odd fields never crash", () => {
  const spec = (id: string, requirements: unknown) => ({
    schema: "nuhokai/node@1" as const,
    id,
    name: id,
    parent: null,
    external: false,
    abstract: false,
    what: id,
    why: id,
    source: [],
    requirements,
  });
  const many = (count: number) => Array.from({ length: count }, (_, at) => ({ id: `R${at}`, text: "r" }));
  const nodes = [spec("a", many(9)), spec("b", many(10)), spec("c", many(15)), spec("d", many(16)), spec("e", "odd")];
  const scene = mapScene({ id: "w", nodes: nodes as MapWorld["nodes"], entities: [], placeholders: [] });

  expect(scene.complexity.map((complexity) => complexity?.level)).toEqual([
    "simple",
    "mid",
    "mid",
    "complex",
    "simple",
  ]);
  expect(scene.complexity[4]?.score).toBe(0);
  const bare = mapScene({
    id: "w",
    nodes: [spec("f", undefined)] as MapWorld["nodes"],
    entities: [],
    placeholders: [],
  });
  expect(detailsOf(bare, 0).complexity).toEqual({ level: "simple", parts: "" });
});

test("the click panel shows a deprecation note, trimmed; a blank one says nothing", () => {
  const spec = (deprecated: string) => ({
    schema: "nuhokai/node@1" as const,
    id: deprecated,
    name: "old",
    parent: null,
    external: false,
    abstract: false,
    what: "p",
    why: "p",
    source: [],
    deprecated,
  });
  const scene = mapScene({ id: "w", nodes: [spec(" use New.run "), spec("  ")], entities: [], placeholders: [] });

  expect(detailsOf(scene, 0).deprecated).toBe("use New.run");
  expect(detailsOf(scene, 1).deprecated).toBeNull();
});

test("two holes sharing a description stay two, each with its sorted users", () => {
  const leaf = (id: string) => ({
    schema: "nuhokai/node@1" as const,
    id,
    name: id,
    parent: null,
    external: false,
    abstract: false,
    what: id,
    why: id,
    source: [],
  });
  const loaded: MapWorld = {
    id: "w",
    nodes: [leaf("a"), leaf("b"), leaf("c")],
    entities: [],
    placeholders: [
      { kind: "call", description: "notify", users: ["c", "a"] },
      { kind: "call", description: "notify", users: ["b"] },
    ],
  };

  const holes = scopeView(mapScene(loaded), null).items.filter((item) => item.kind === "hole");

  expect(holes.map((hole) => [hole.name, hole.kind === "hole" ? hole.users : []])).toEqual([
    ["notify", ["a", "c"]],
    ["notify", ["b"]],
  ]);
});

/** A leaf named by its id. */
const leaf = (id: string, parent: string | null = null) => ({
  schema: "nuhokai/node@1" as const,
  id,
  name: id,
  parent,
  external: false,
  abstract: false,
  what: id,
  why: id,
  source: [],
});

const labels = (query: string) => search(scene, query).map((hit) => hit.label);
const key = (name: string) => `node:${indexOf(name)}`;

test("search ranks exact, prefix, word starts, substring, subsequence; ties: nodes, entities, holes, ports, world order", () => {
  const or = search(scene, "or");
  expect(or.map((hit) => hit.label)).toEqual([
    "Orders",
    "Order",
    "OrderLine",
    "Shop › orderHistory",
    "Shop › orders",
    HOLE_LABEL,
    "Shop › placeOrder",
    "AuditLog › history",
  ]);
  expect(or.map((hit) => hit.tier)).toEqual([2, 2, 2, 2, 2, 3, 3, 4]);
  expect(or.map((hit) => hit.positions)).toEqual([
    [0, 1],
    [0, 1],
    [0, 1],
    [7, 8],
    [7, 8],
    [47, 48],
    [12, 13],
    [15, 16],
  ]);

  // All subsequences: spans 4 but Postgres's 6, so tightness beats Postgres being the first node.
  const ore = search(scene, "ore");
  expect(ore.map((hit) => hit.label)).toEqual([
    "Orders",
    "Order",
    "OrderLine",
    "Shop › placeOrder",
    "Shop › orderHistory",
    "Shop › orders",
    "Postgres",
  ]);
  expect(ore.map((hit) => hit.positions)).toEqual([
    [0, 1, 3],
    [0, 1, 3],
    [0, 1, 3],
    [12, 13, 15],
    [7, 8, 10],
    [7, 8, 10],
    [1, 5, 6],
  ]);
});

test("search: case-insensitive, word starts on camelCase, holes stop at substring", () => {
  expect(search(scene, "STOCK")).toMatchObject([{ label: "Stock", tier: 1, positions: [0, 1, 2, 3, 4] }]);
  expect(search(scene, "al")).toMatchObject([{ label: "AuditLog", tier: 3, positions: [0, 5] }]);
  // The hole holds h, i, s, t in order ("that", "their", "push", "not"), but holes are never subsequences.
  expect(search(scene, "hist")).toMatchObject([
    { label: "AuditLog › history", tier: 2, positions: [11, 12, 13, 14] },
    { label: "Shop › orderHistory", tier: 3, positions: [12, 13, 14, 15] },
  ]);
});

test("search: a hole matches its export name as a node does, its description word starts only as one run", () => {
  // The name: notify·Customer's word starts, its prefix, a subsequence.
  expect(search(scene, "cust")).toMatchObject([{ kind: "hole", tier: 3, positions: [10, 11, 12, 13] }]);
  expect(search(scene, "notify")).toMatchObject([{ kind: "hole", tier: 2, positions: [4, 5, 6, 7, 8, 9] }]);
  expect(search(scene, "ncu")).toMatchObject([{ kind: "hole", tier: 3, positions: [4, 10, 11] }]);
  // The description: "a customer" starts words; "hang" is inside one.
  expect(search(scene, "a cust")).toMatchObject([{ kind: "hole", tier: 3, positions: [25, 26, 27, 28, 29, 30] }]);
  expect(search(scene, "hang")).toMatchObject([{ kind: "hole", tier: 4, positions: [54, 55, 56, 57] }]);
  // Word starts across words ("order … push", "Tell … order") are no match for a hole: substring only.
  expect(search(scene, "op").map((hit) => hit.label)).toEqual(["Shop"]);
  const to = search(scene, "to");
  expect(to.map((hit) => hit.label)).toEqual(["Stock", HOLE_LABEL, "AuditLog › history", "Shop › orderHistory"]);
  expect(to.map((hit) => hit.tier)).toEqual([4, 4, 4, 4]);
});

test("search: subsequences from 3 characters; a blank query finds nothing", () => {
  expect(labels("pg")).toEqual([]);
  expect(search(scene, "pgs")).toMatchObject([{ label: "Postgres", tier: 5, positions: [0, 4, 7] }]);
  expect(search(scene, "")).toEqual([]);
  expect(search(scene, "   ")).toEqual([]);
});

test("a hit lands in its home scope: a node's parent, a port's node, a hole once where all its users are", () => {
  const shop = indexOf("Shop");
  expect(search(scene, "stock")).toEqual([
    {
      kind: "node",
      label: "Stock",
      positions: [0, 1, 2, 3, 4],
      tier: 1,
      scope: shop,
      path: [
        { scope: null, name: "Shop" },
        { scope: shop, name: "Shop" },
      ],
      key: key("Stock"),
      node: indexOf("Stock"),
      entity: null,
      port: null,
    },
  ]);
  // A dome lands where it is drawn, not inside itself.
  expect(search(scene, "shop")).toMatchObject([
    { kind: "node", scope: null, key: key("Shop"), path: [{ scope: null, name: "Shop" }] },
  ]);
  expect(search(scene, "reserve")).toMatchObject([
    { kind: "port", label: "Stock › reserve", scope: shop, key: key("Stock"), node: indexOf("Stock"), port: "reserve" },
  ]);
  // Drawn on top and inside Shop, found once: in Shop, where Orders and Stock are islands.
  expect(search(scene, "customer")).toEqual([
    {
      kind: "hole",
      label: HOLE_LABEL,
      positions: [10, 11, 12, 13, 14, 15, 16, 17],
      tier: 3,
      scope: shop,
      path: [
        { scope: null, name: "Shop" },
        { scope: shop, name: "Shop" },
      ],
      key: "tbd:0",
      node: null,
      entity: null,
      port: null,
    },
  ]);
});

test("search: a separator names a port after its node; both match, at the worse tier", () => {
  for (const query of ["stock.reserve", "Stock reserve", "Stock › reserve", "stock/reserve", "stock . reserve"]) {
    expect(search(scene, query)).toMatchObject([
      { kind: "port", label: "Stock › reserve", tier: 1, positions: [0, 1, 2, 3, 4, 8, 9, 10, 11, 12, 13, 14] },
    ]);
  }
  // `place` alone finds Orders › place and Shop › placeOrder; the node narrows it.
  expect(labels("shop place")).toEqual(["Shop › placeOrder"]);
  expect(labels("orders place")).toEqual(["Orders › place"]);
  // The worse tier ranks: Orders (prefix) › place (exact) before Shop (substring) › placeOrder (prefix).
  const oPlace = search(scene, "o place");
  expect(oPlace.map((hit) => [hit.label, hit.tier])).toEqual([
    ["Orders › place", 2],
    ["Shop › placeOrder", 4],
  ]);
  expect(oPlace.map((hit) => hit.positions)).toEqual([
    [0, 9, 10, 11, 12, 13],
    [2, 7, 8, 9, 10, 11],
  ]);
  // AuditLog › history drops out: its node is not Shop.
  expect(search(scene, "shop history")).toMatchObject([
    { label: "Shop › orderHistory", tier: 3, positions: [0, 1, 2, 3, 12, 13, 14, 15, 16, 17, 18] },
  ]);
  // Names typed with spaces still match as a whole; a blank side names no port.
  expect(search(scene, "audit log")).toMatchObject([
    { label: "AuditLog", tier: 3, positions: [0, 1, 2, 3, 4, 5, 6, 7] },
  ]);
  expect(search(scene, "stock.")).toMatchObject([{ kind: "node", label: "Stock", tier: 3 }]);
});

test("a hole's home is the deepest scope holding all its users", () => {
  const nested = mapScene({
    id: "w",
    nodes: [leaf("a"), leaf("b"), leaf("c", "b")],
    entities: [],
    placeholders: [
      { kind: "call", description: "notify", users: ["c", "a"] },
      { kind: "call", description: "log", users: ["c"] },
    ],
  });

  // Unnamed (inline) holes: their description alone.
  expect(search(nested, "notify")).toMatchObject([{ kind: "hole", label: "tbd: notify", scope: null, key: "tbd:0" }]);
  expect(search(nested, "log")).toMatchObject([
    {
      kind: "hole",
      scope: 1,
      key: "tbd:1",
      path: [
        { scope: null, name: "World" },
        { scope: 1, name: "b" },
      ],
    },
  ]);
  expect(lightsFor(nested, scopeView(nested, 1), search(nested, "notify"))).toEqual([{ key: "tbd:0", inside: 0 }]);
});

test("a query lights what stands for each hit in the open scope", () => {
  const top = scopeView(scene, null);
  const shop = scopeView(scene, indexOf("Shop"));
  const lights = (view: ScopeView, query: string) => lightsFor(scene, view, search(scene, query)).map((l) => l.key);

  // A nested hit lights its dome; a port its node's stand-in; each item once, in hit order.
  expect(lights(top, "stock")).toEqual([key("Shop")]);
  expect(lights(top, "reserve")).toEqual([key("Shop")]);
  expect(lights(top, "customer")).toEqual(["tbd:0"]);
  expect(lights(top, "or")).toEqual([key("Shop"), "tbd:0", key("AuditLog")]);

  expect(lights(shop, "stock")).toEqual([key("Stock")]);
  expect(lights(shop, "audit")).toEqual([key("AuditLog")]); // its outside proxy
  expect(lights(shop, "postgres")).toEqual([key("Postgres")]); // an external
  // The open dome is not drawn in itself: it and its ports light the entry.
  expect(lights(shop, "shop")).toEqual(["entry"]);
  expect(lights(shop, "placeorder")).toEqual(["entry"]);
  // Shop's own entities are drawn in it, so they light themselves.
  expect(lights(shop, "or")).toEqual([key("Orders"), "entity:0", "entity:1", "entry", "tbd:0", key("AuditLog")]);
});

test("a lit dome counts the hits inside it; an item lit for itself or its own ports counts none", () => {
  const top = scopeView(scene, null);
  const shop = scopeView(scene, indexOf("Shop"));
  // `or`: Orders, Order and OrderLine inside Shop; Shop › orderHistory, orders and placeOrder are Shop's own.
  expect(lightsFor(scene, top, search(scene, "or"))).toEqual([
    { key: key("Shop"), inside: 3 },
    { key: "tbd:0", inside: 0 },
    { key: key("AuditLog"), inside: 0 },
  ]);
  expect(lightsFor(scene, shop, search(scene, "or"))).toContainEqual({ key: "entry", inside: 0 });
  // Stock's port reserve, inside Shop.
  expect(lightsFor(scene, top, search(scene, "reserve"))).toEqual([{ key: key("Shop"), inside: 1 }]);
});

test("subsequence hits light nothing while a hit matches better", () => {
  const top = scopeView(scene, null);
  const shop = scopeView(scene, indexOf("Shop"));
  // `dit`: AuditLog (substring), Shop › orderHistory (a subsequence, d·i·t).
  const dit = search(scene, "dit");
  expect(dit.map((hit) => [hit.label, hit.tier])).toEqual([
    ["AuditLog", 4],
    ["Shop › orderHistory", 5],
  ]);
  const keys = (view: ScopeView, hits: ReturnType<typeof search>) => lightsFor(scene, view, hits).map((l) => l.key);
  expect(keys(top, dit)).toEqual([key("AuditLog")]); // not Shop
  expect(keys(shop, dit)).toEqual([key("AuditLog")]); // not the entry
  // Only subsequences: they light.
  expect(keys(top, search(scene, "ore"))).toEqual([key("Shop"), key("Postgres")]);
  expect(keys(shop, search(scene, "stock.reserve"))).toEqual([key("Stock")]);
});

test("subsequence hits light when no better hit lights anything in the open scope", () => {
  const nested = mapScene({
    id: "w",
    nodes: [leaf("A"), leaf("Directive", "A"), leaf("dec")],
    entities: [],
    placeholders: [],
  });
  const hits = search(nested, "dec");
  expect(hits.map((hit) => [hit.label, hit.tier])).toEqual([
    ["dec", 1],
    ["Directive", 5],
  ]);
  // On top, dec lights and A stays dark; inside A, dec is not drawn, so its subsequence hit lights.
  expect(lightsFor(nested, scopeView(nested, null), hits)).toEqual([{ key: "node:2", inside: 0 }]);
  expect(lightsFor(nested, scopeView(nested, 0), hits)).toEqual([{ key: "node:1", inside: 0 }]);
});

test("a node found by its name's start ranks with its own port that matches better, after exact nodes", () => {
  const loadPort = { name: "load", kind: "call" as const, purpose: "p", input: "i", output: "o" };
  const ranked = mapScene({
    id: "w",
    nodes: [
      { ...leaf("Loader"), ports: [loadPort] },
      { ...leaf("LoadWorld"), ports: [loadPort] },
      { ...leaf("Reload"), ports: [loadPort] },
      leaf("load"),
    ],
    entities: [],
    placeholders: [],
  });
  const load = search(ranked, "load");
  expect(load.map((hit) => [hit.label, hit.tier])).toEqual([
    ["load", 1], // an exact node stays first
    ["Loader", 2],
    ["LoadWorld", 2],
    ["Loader › load", 1],
    ["LoadWorld › load", 1],
    ["Reload › load", 1],
    ["Reload", 4], // a substring: not promoted
  ]);
});

test("a double-click lands on the node an item stands for, centred in its own dome, the item's ports marked", () => {
  const shop = indexOf("Shop");
  const inShop = scopeView(scene, shop);
  const top = [{ scope: null, name: "Shop" }];
  const land = (key: string) => landingOf(scene, inShop, key);
  expect(land(key("Postgres"))).toEqual({
    scope: null,
    path: top,
    key: key("Postgres"),
    node: indexOf("Postgres"),
    ports: ["query"],
  });
  expect(land(key("AuditLog"))).toEqual({
    scope: null,
    path: top,
    key: key("AuditLog"),
    node: indexOf("AuditLog"),
    ports: [],
  });
  expect(land("entry")).toEqual({
    scope: null,
    path: top,
    key: key("Shop"),
    node: shop,
    ports: ["placeOrder", "orderHistory", "orders"],
  });
  expect(land(key("Stock"))).toMatchObject({ scope: shop, key: key("Stock"), ports: [] });
  expect(land("tbd:0")).toBeNull();
  expect(land("nothing")).toBeNull();
});

/** A world of top-level leaves, each using the ids listed for it (implements for ids starting with `!`). */
function leaves(uses: Record<string, string[]>): MapWorld {
  return {
    id: "w",
    nodes: Object.entries(uses).map(([id, to]) => ({
      schema: "nuhokai/node@1" as const,
      id,
      name: id,
      parent: null,
      external: false,
      abstract: false,
      what: id,
      why: id,
      source: [],
      edges: to.map((target) =>
        target.startsWith("!")
          ? { kind: "implements" as const, to: target.slice(1) }
          : { kind: "uses" as const, to: target, port: ["p"] },
      ),
    })),
    entities: [],
    placeholders: [],
  };
}

test("a lane from inside a dome starts at the node inside it that uses the port; the dome's own edge at none", () => {
  const top = scopeView(scene, null);
  const lane = (kind: string, to: string) =>
    top.lanes.find((l) => l.kind === kind && top.items.find((item) => item.key === l.to)?.name === to);

  expect(lane("uses", "Postgres")?.inner).toEqual([indexOf("Stock")]);
  const implementors = lane("implements", "AuditLog")?.inner ?? [];
  expect(implementors.length).toBeGreaterThan(0);
  for (const index of implementors) expect(scene.parents[index]).toBe(indexOf("Shop"));
});

test("cones: one graph of calls, holes, entries and events, each item at its nearest hop; implements is none", () => {
  const view = scopeView(mapScene(leaves({ a: ["b"], b: ["c"], c: [], d: ["b", "!c"] })), null);
  const cones = conesOf(view);
  const at = (name: string) => cones.get(view.items.find((item) => item.name === name)?.key ?? "");
  const named = (map: ReadonlyMap<string, number> | undefined) =>
    Object.fromEntries([...(map ?? [])].map(([key, hops]) => [view.items.find((i) => i.key === key)?.name, hops]));

  expect(named(at("b")?.down)).toEqual({ c: 1 });
  expect(named(at("b")?.up)).toEqual({ a: 1, d: 1 });
  expect(named(at("a")?.down)).toEqual({ b: 1, c: 2 });
  expect(named(at("c")?.up)).toEqual({ b: 1, a: 2, d: 2 });
  expect(at("c")?.usedBy).toEqual({ all: 3, direct: 1 });
});

test("cones: an event's listener depends on its publisher; holes and entries are no nodes in the counts", () => {
  const top = scopeView(scene, null);
  const cones = conesOf(top);
  const shop = cones.get(top.items.find((item) => item.name === "Shop")?.key ?? "");
  // Shop uses Postgres and needs the notifyCustomer hole: both in its cone, only Postgres a node
  expect(shop?.down.size).toBe(2);
  expect(shop?.dependsOn).toEqual({ all: 1, direct: 1 });

  const inShop = scopeView(scene, indexOf("Shop"));
  // Stock listens to Orders' cancelled event
  const listens = inShop.air.find((route) => route.ports.includes("cancelled"));
  expect(
    conesOf(inShop)
      .get(listens?.to ?? "")
      ?.down.get(listens?.from ?? ""),
  ).toBe(1);
  const entry = conesOf(inShop).get("entry");
  expect(entry?.dependsOn.all).toBeLessThan(entry?.down.size ?? 0);
});

test("freeAngle: the wanted angle when clear, else the nearest clear one, null on a full ring", () => {
  expect(freeAngle(1, 5, 1, [])).toBeCloseTo(1);
  const blocked = freeAngle(0, 5, 1, [{ angle: 0.1, foot: 1 }]) ?? Number.NaN;
  // two footprints of 1 with 0.5 between them stand 2.5 apart: a chord of 2.5 on a ring of 5
  expect(blocked).toBeCloseTo(0.1 - 2 * Math.asin(0.25));
  expect(freeAngle(0, 1, 1, [{ angle: Math.PI, foot: 1 }])).toBeNull();
  expect(freeAngle(2, 0, 1, [])).toBeCloseTo(2);
  expect(freeAngle(2, 0, 1, [{ angle: 0, foot: 1 }])).toBeNull();
});

test("saved positions: angles as saved; positions from before the rings and junk are dropped", () => {
  const angles = savedAngles({ a: { ang: 7 }, b: { x: 3, z: 1 }, e: "junk" });

  expect(angles.get("a")).toBeCloseTo(7 - 2 * Math.PI);
  expect([...angles.keys()]).toEqual(["a"]);
});

test("Mountain layout: one ring per level, the top alone in the middle, no footprints touching, fixed angles kept", () => {
  // e uses d uses c uses b uses a; f, g, h, i, j also use a (level 1 with b)
  const view = scopeView(
    mapScene(leaves({ a: [], b: ["a"], c: ["b"], d: ["c"], e: ["d"], f: ["a"], g: ["a"], h: ["a"], i: ["a"] })),
    null,
  );
  const key = (name: string) => view.items.find((item) => item.name === name)?.key ?? "";
  const options = { foot: () => 1.2, seed: (k: string) => k.length * 7 };
  const layout = mountainLayout(view, options);
  const spot = (name: string) => layout.positions.get(key(name));

  expect(spot("e")).toMatchObject({ r: 0, x: 0, z: 0 });
  expect(layout.rings[4]).toBe(0);
  for (let level = 3; level >= 0; level--) expect(layout.rings[level]).toBeGreaterThan(layout.rings[level + 1] ?? 0);
  expect(spot("b")?.r).toBe(layout.rings[1]);
  const spots = [...layout.positions.values()];
  for (const p of spots)
    for (const q of spots)
      if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(2.4 + 0.5 - 1e-6);
  expect(mountainLayout(view, options)).toEqual(layout);

  // f saved onto b's spot, g and h saved onto one angle: each keeps it or the nearest free one, none touch
  const moved = mountainLayout(view, {
    ...options,
    fixed: new Map([
      [key("f"), spot("b")?.angle ?? 0],
      [key("g"), 1],
      [key("h"), 1],
    ]),
  });
  expect(moved.positions.get(key("f"))?.angle).toBeCloseTo(spot("b")?.angle ?? 0);
  const ring = [...moved.positions.values()].filter((p) => p.r === moved.rings[1]);
  for (const p of ring)
    for (const q of ring) if (p !== q) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThanOrEqual(2.9 - 1e-6);
});

test("entities: a delegate cycle in an unchecked world ends the walk to an entity's users", () => {
  const node = (id: string, name: string, parent: string | null, ports: object[] = []) => ({
    schema: "nuhokai/node@1" as const,
    ...{ id, name, parent, external: false, abstract: false, what: name, why: name, source: [], ports },
  });
  const data = {
    id: "w",
    nodes: [
      // Two nodes share id "a": a's orders leads to p's orders, which leads back to a's.
      node("a", "Outer", null, [{ name: "orders", kind: "data", purpose: "o", delegate: { to: "p", port: "orders" } }]),
      node("p", "P", "a", [{ name: "orders", kind: "data", purpose: "o", delegate: { to: "a", port: "orders" } }]),
      node("a", "A", "p", [{ name: "orders", kind: "data", purpose: "o", delegate: { to: "e", port: "data" } }]),
    ],
    entities: [{ id: "e", name: "E", parent: "a", what: "e", why: "e", source: [], fields: [] }],
    placeholders: [],
  } as unknown as MapWorld;
  expect(entityDetailsOf(mapScene(data), 0).name).toBe("E");
});

test("scene.js's shape helpers mirror shared/shapes.ts: the same answers on every port and field of the example", () => {
  const name = (id: string) => world.entities.find((entity) => entity.id === id)?.name ?? id;
  for (const node of world.nodes) {
    for (const port of node.ports ?? []) {
      expect(entitiesNamedBy(port), `${node.name}.${port.name}`).toEqual(entityIdsOfPort(port));
      const shapes = [port.kind === "call" ? port.input : undefined, port.kind === "event" ? port.payload : undefined];
      for (const shape of shapes) expect(shapeText(scene, shape)).toBe(shapeWords(shape, name));
    }
  }
  for (const entity of world.entities) {
    for (const field of entity.fields) expect(shapeText(scene, field.shape)).toBe(shapeWords(field.shape, name));
  }
});
