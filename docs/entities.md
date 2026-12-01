# Entities: plan and spec

Status: implemented. The spec lives in the node specs (`packages/world/nuhokai/world-format.ts`,
`packages/cli/nuhokai/**`); this page keeps the design and its decisions in one place.

## Why

Every shape crossing a port is prose today: `input: "order id and requested quantity"`. The same `Order` shows up
in many ports as slightly different strings, and nothing says which data objects exist, which boundary each belongs
to, which ports pass it, or which nodes work with it directly.

An **entity** is a component that is data: a declaration of a data object with its what, why, code and fields. It
sits in the world tree like a node. Ports name entities in their shapes as typed references, so tsc catches a typo
and find-references lists every port that passes an `Order`. Every entity has one port, `data`; a node that works
with `Order` directly uses `Order.data`, so data access is an edge like any other.

Fields stay prose. Entities are not a type system for the app: the implementing agent derives the concrete types
and reads the code at the entity's `source`.

## Example

```ts
// nuhokai/orders.ts (Customer and Stock are declared elsewhere)
import { entity, node } from "@nuhokai/world";

export const Order = entity({
  id: "01a2…",
  what: "A customer's order: lines, totals and where it stands from checkout to delivery.",
  why: "The one record of what was bought; payments and shipping refer to it, never copy it.",
  source: ["src/orders/order.ts"],
}).fields(() => ({
  id: "stable, assigned at placement",
  customer: Customer,
  lines: ["one or more", OrderLine],
  total: "gross, in the order's currency",
}));

export const OrderLine = entity({
  id: "01a2…",
  what: "One product and quantity in an order.",
  why: "So a line is priced and reserved on its own.",
  source: [],
}).fields(() => ({ order: Order, product: "product id", quantity: "positive integer" }));

export const OrderLifecycle = node({
  id: "01a2…",
  what: "Takes an order from checkout to delivery.",
  why: "So the order lifecycle has one owner.",
  source: ["src/orders/lifecycle/**"],
  ports: {
    place: { kind: "call", purpose: "Place an order", input: [Order, "without id and total"], output: Order },
    placed: { kind: "event", purpose: "An order was placed", payload: Order },
  },
}).edges({ uses: () => [Order.data, OrderLine.data, Stock.reserve] });

// A dome holding the lifecycle and its data. Outside it, Order is visible only through its ports:
// place and placed pass an Order, and orders exposes Order.data itself.
export const Orders = node({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff1",
  what: "Orders: their lifecycle and their data.",
  why: "One boundary around everything that knows what an order is.",
  source: [],
  children: [Order, OrderLine, OrderLifecycle],
  ports: { place: OrderLifecycle.place, placed: OrderLifecycle.placed, orders: Order.data },
}).edges({});

export const Reporting = node({ … }).edges({ uses: () => [Orders.orders] }); // reads orders directly
```

## The format

### `entity(…).fields(…)`

- **Step one**, `entity({ id, what, why, source, deprecated? })`, is generic and infers the literal id. **Step
  two**, `.fields(() => ({ … }))`, is not generic and returns the handle, `EntityRef<Id>`. It is required, also as
  `.fields(() => ({}))`: a draft is not an entity, and using one fails tsc.
- `fields` is a function so entities can reference each other in cycles, also within one file. A prototype
  confirmed it: in one generic call the cycle fails tsc (TS7022, TS7023); in two steps it compiles without
  annotations.
- `what` and `why` are required and not blank. `source` and `deprecated` work as on a node.
- Field names follow port-name rules: literal, not empty, not `__proto__`, not starting with `$`. Each field is a
  shape.

### Shapes

```ts
type ShapeDef = string | EntityRef | readonly (string | EntityRef)[];
```

Accepted in every shape position: a call port's `input`, `output` and `errors[]`, an event port's `payload`, and an
entity's fields. A list reads as one phrase: `["one or more", OrderLine]`. A plain string stays valid, so every
existing world still compiles. Anything other than an entity (a node, a port, a draft) in a shape fails tsc.

### Entities in the tree

- An entity is listed in `children`, of a dome or of the world, like a node. A node with children is a dome,
  whatever its children are; nothing about domes changes.
- An entity is a leaf: no children, no edges, never external or abstract. Externals and contracts have no
  children, so their data sits next to them (`Charge` beside `Stripe`).
- An entity shares the rules nodes have for ids (unique across nodes and entities), listing (once; unlisted means
  orphan), names (unique among siblings, nodes and entities together) and paths (`Shop/Orders/Order`).
- A leaf that needs data of its own becomes a dome: its behavior moves into a child node next to the entity.

### The data port

- Every entity has exactly one port, `data`, of kind `"data"`: `Order.data`, also `Order.ports.data`. It is never
  authored, and `kind: "data"` in a node's own `ports` fails tsc.
- `uses: () => [Order.data]` means the node's code works with `Order` directly: its definition or its records. A
  shape naming `Order` only means an Order value passes the port, and needs no edge.
- A data port has no `input`, `output`, `errors` or `payload`.
- A dome exposes a direct entity child's data port like any child port: `ports: { orders: Order.data }`.

### Visibility

A node may name an entity in a port shape if:
1. the entity is in its `uses` scope: a sibling of the node or of one of its ancestors; or
2. a port the node uses or inherits passes the entity: its shape names it, or it is the entity's data port exposed
   by a dome.

An entity's fields follow rule 1, seen from the entity. So an entity inside a dome is private to it, and it goes
public only through a port. A `uses` edge to a data port follows the existing scope rule.

A violation is check's error, as tsc cannot place it without the world tree:

```text
error: nuhokai/billing.ts:14: Billing: Billing.charge names Order, but Shop/Orders/Order is inside Shop/Orders; a node names only entities among its siblings and its ancestors' siblings, or ones passed by a port it uses
  fix: use a port of Orders that passes Order, or move Order up to Shop
```

### Not in v1

Field references (`Order.fields.total`), entity contracts or inheritance, and cardinality as data (it stays prose).

## The node spec

```ts
/** Stable id, unique within the world across nodes and entities. */
export type EntityId = string;

/** Prose about data crossing a boundary, optionally naming entities. Still not a type system. */
export type Shape = string | (string | { entity: EntityId })[];

/**
 * An entity's one port, named "data": direct access to its definition or records. Never authored; the loader sets
 * its purpose to the entity's `what`. A dome port of this kind delegates to { to: entity id, port: "data" }.
 */
export interface DataPort extends PortBase {
  kind: "data";
}

export type Port = CallPort | EventPort | DataPort;

export interface EntitySpec {
  id: EntityId;
  name: string;
  /** Containing node, or null for top level, as a node's. */
  parent: NodeId | null;
  what: string;
  why: string;
  source: string[];
  fields: { name: string; shape: Shape }[];
  deprecated?: string;
}
```

`NodeSpec` itself gains no field. A `uses` edge to an entity is a plain `UsesEdge` with `to` the entity's id and
`port: ["data"]`. The loader turns a lone entity reference in a shape into `[{ entity }]`; a plain string stays a
string. No version bump: `node@1` is widened in place, and `EntitySpec` has no schema field.

## The CLI

**LoadWorld**
- Reads `entity`, `.fields` and entity children as it reads nodes; `fields` is never called.
- `LoadedWorld.entities: LoadedEntity[]` (`{ index, spec, parent, path, file, line?, source?, places? }`), plus
  `LoadedNode.entities` and `LoadedWorld.topEntities` as positions. `LoadedNode.children` stays nodes only, so code
  that walks nodes keeps working.
- `LoadedNode.uses` entries become `{ node: position } | { entity: position } | null`.
- `listings` and `orphans` carry `kind: "node" | "entity"`.
- New load errors: a draft without `.fields`, a `fields` that is not a function without parameters, a shape holding
  a node or a tbd placeholder.

**Check** (DataRules and SourceRules); as today, nothing tsc already reported is repeated.

| Rule                                                                                                   | Severity |
| ------------------------------------------------------------------------------------------------------ | -------- |
| Duplicate ids, entity listed twice, sibling names clash (the existing rules, entities included)        | error    |
| Entity exported but not reachable from the world                                                       | warning  |
| A shape or field names an entity that is not reachable, or one it cannot see (Visibility)              | error    |
| Blank or missing `what` or `why`; reserved or empty field name tsc could not see                       | error    |
| `source` outside the world's, or a glob matching no files (the existing SourceRules); it owns no files | error    |
| A port shape or a `uses` edge reaches a deprecated entity (the existing deprecation rule)              | warning  |

**Tree:** entities print among their siblings, after the nodes, their path marked as data:
`◆ Shop/Order | src/orders/order.ts | A customer's order…`; a collapsed dome counts them as children.

**Map:** entities drawn in their dome as flat markers, not towers; data edges in their own style. An entity's panel
shows what, why, fields, the nodes using its data port and the ports passing it. Search finds entities.

**Review:** an entity can be reviewed on its own, its code against its fields. A node's review lists the entities
its shapes name, and gives the full fields of those whose data port it uses; code touching an entity's storage
without that edge is a finding.

**Init:** the example world gets a dome with an entity and a node that uses and passes it.

## Plan

One PR per step, each green on `bun test && bun run typecheck && bun run check`, the specs updated first.
1. **Format types.** `entity()`, `EntityRef`, `ShapeDef` in every shape position, entities in `children`, the data
   port in `uses` and in dome ports, `data` in every switch on a port's kind. `node-spec.ts`, `example/`,
   `type-errors.ts`, `declarations.test.ts` (an entity cycle across two files), the package README and
   `world-format.ts` with the decisions below. Main risk: the dome port types must accept an entity child's data
   port.
2. **Loader.**
3. **Check.** `entity` and `.fields` join the allowed calls in world files.
4. **Tree and review.**
5. **Map.**
6. **Init and READMEs**, then a minor release.

## Decisions for `world-format.ts`

- **Two steps, `entity(static).fields(() => fields)`.** Why: entities reference each other in cycles, and one
  generic call fails tsc on them (TS7022). Rejected: fields in one call; fields as a plain object (mutual
  references in one file fail TS2448).
- **An entity is a child; a node holding one is a dome.** Why: a boundary is its children, data included, and one
  tree gives one set of rules for ids, listing, orphans, paths, names and scope. Rejected: an `entities` field (a
  second hierarchy with its own rules); a leaf staying a leaf with entity children (every dome rule would ask what
  kind of child it has); `owner: Orders` on the entity (a type cycle through the owner's ports).
- **One `data` port per entity, of its own kind.** Why: which node touches which data is a dependency, so it gets
  the `uses` scope rule, deprecation warnings and the map for free, and a dome publishes an entity by exposing the
  port. Rejected: `uses: [Order]` (a dome could not expose it); a `call` port (nobody calls it); `read` and `write`
  ports (no tool can verify the split; who writes stays in `what`/`why` and review); `tbd.data` (an entity with
  empty fields is the placeholder).
- **Visibility follows the `uses` scope; an entity goes public only through a port.** Why: data leaking across an
  undecided boundary is the same problem as an undecided dependency. Rejected: no rule; an export list on domes (a
  second way across a boundary); tsc errors (they would land on `defineWorld`).
- **Fields and shapes stay prose, with entity references.** Why: the format describes boundaries, the code holds
  the types. Variants stay prose too: `[Order, "as placed"]`. Rejected: typed fields (a schema language to keep in
  step with the code); template strings with `${Order}` (tsc accepts any value there).
- **No version bump.** Why: every authored world stays valid, and the CLI, the spec's only reader, changes with it.
