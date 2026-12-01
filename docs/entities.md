# Entities: plan and spec

Status: proposal, nothing implemented. Spec changes are written here first; once agreed they move into the node
specs (`packages/world/nuhokai/world-format.ts`, `packages/cli/nuhokai/**`) and from there into code.

## Why

Today every shape crossing a port is prose (`Shape = string`): `input: "order id and requested quantity"`. That was
on purpose, and the prose half stays. What is missing is the **nouns**. The same `Order` shows up in a dozen ports
as a dozen slightly different strings, and nothing says:
- which data objects the system has, and what each one is for;
- which boundary an object belongs to;
- which ports pass which object, so an agent can find every port it breaks when it changes `Order`;
- that two ports really mean the same `Order`;
- which nodes work with an object directly, not only through another node's ports.

An **entity** is a component that is data: a declaration of a data object with its id, what and why, its code and
its fields as prose. It sits in the world tree like a node, as a child of a dome or of the world. Ports reference
entities in their shapes the way `uses` references ports: as typed references, so tsc catches a typo and
find-references lists every port that passes an `Order`. Every entity has one port, `data`: a node whose code works
with `Order` directly uses `Order.data`, so data access is an edge like any other dependency.

## Not a type system

Entities are not TypeScript types for the app and not a schema language. Fields stay prose, like shapes today; the
implementing agent derives the concrete type and reads the code at the entity's `source` where it exists. An entity
adds a name, a place in the tree and links, nothing that pretends to be a compiler for the app's data.

## The format

```ts
// nuhokai/orders.ts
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
}).edges({ uses: () => [Order.data, OrderLine.data, Stock.reserve] }); // it reads and writes orders itself

// A dome: the order lifecycle and the data it keeps. Order is private to it, but place and placed pass it,
// so whoever uses them may name Order too. Only OrderLifecycle, its sibling, can use Order.data.
export const Orders = node({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff1",
  what: "Orders: their lifecycle and their data.",
  why: "One boundary around everything that knows what an order is.",
  source: [],
  children: [Order, OrderLine, OrderLifecycle],
  ports: { place: OrderLifecycle.place, placed: OrderLifecycle.placed },
}).edges({});
```

### Entities are children

- An entity is listed in `children`, of a dome or of the world, like a node. There is no other field for it.
- A node with children is a dome, whatever its children are. Nothing about domes changes: a dome is a pure
  container, has no `uses` and no own ports, and its ports reference its children's, an entity child's `data` port
  included (see The data port).
- A dome may hold only entities: a data module with no ports, e.g. a bounded context's shared model.
- An entity is a leaf: it has no children and no edges, and its one port is `data`.
- An entity is never external and never abstract. Externals and contracts still have no children, so data that
  belongs to them sits next to them: `Charge` beside `Stripe` at the top level, a contract's entities beside the
  contract.
- Every rule about listing holds as for nodes: an entity is listed once (a second listing is an error there), and
  one exported but never listed is an orphan warning.
- A leaf that needs data of its own either becomes a dome (the leaf's behavior moves into a child node next to the
  entity), or has the entity as its sibling, where its siblings can see it too.

### `entity(…).fields(…)`

- **Step one** `entity({ id, what, why, source, deprecated? })` is generic and infers the handle's type from the
  literal id. **Step two** `.fields(() => ({ … }))` is not generic and returns the handle (`EntityRef<Id>`).
  `.fields(() => ({}))` is required, like `.edges({})`: a draft is not an entity, and using one fails tsc.
- `fields` is a function because entities reference each other in cycles (`Order.customer`, `Customer.orders`),
  also within one file. This is the same reasoning as `uses`, and it was verified with a prototype: in a single
  generic call the cycle fails tsc (TS7022, TS7023); split into two steps it compiles without annotations.
- Each field is a **shape**: prose, an entity, or a list of prose and entities read as one phrase
  (`["one or more", OrderLine]`).
- `what` and `why` are required and not blank, as on nodes. An entity is never external, so `why` has no exception.
- `source` works like a node's: where the entity's definition lives in code, empty until it does. It lies under
  the world's `source`, and its globs must match files.
- `deprecated` works like a node's: a note naming the replacement.
- Field names follow port-name rules: literal, not empty, not `__proto__`, not starting with `$`.

### The data port

Every entity has exactly one port, `data`, of its own kind `"data"`: `Order.data`, also `Order.ports.data`. It is
not authored; `entity()` gives every handle one.
- **Meaning.** `uses: () => [Order.data]` says this node's code works with `Order` directly: its definition, or its
  stored records. A shape naming `Order` says something else, that an Order value passes the port. The two are
  independent: a node can pass an `Order` it never stores, and store one it never passes.
- **Kind.** A data port has no `input`, `output`, `errors` or `payload`: nobody calls it and nobody listens to it,
  so it is neither a `call` nor an `event`. Only entities have data ports; `kind: "data"` in a node's authored
  `ports` fails tsc.
- **Scope.** A `uses` edge to `Order.data` follows the `uses` scope rule unchanged: `Order` must be a sibling of
  the node or of one of its ancestors. Deprecation warnings on the edge work as for any port.
- **Making an entity public.** A dome exposes its child entity's data port like any child port:

  ```ts
  export const Orders = node({
    …,
    children: [Order, OrderLine, OrderLifecycle],
    ports: { place: OrderLifecycle.place, placed: OrderLifecycle.placed, orders: Order.data },
  }).edges({});

  export const Reporting = node({ … }).edges({ uses: () => [Orders.orders] }); // reads orders directly
  ```

  `Orders.orders` is a data port of the dome, delegating to `Order.data`. A dome port of kind `data` may only
  reference a direct entity child's data port, which tsc checks like every other dome port.
- **One port, not read and write.** Who may change an entity is not split into ports: no tool could verify the
  split, and the format authors nothing a tool cannot check. Who writes says the entity's `what`/`why`, and review
  holds the code to it.
- **No placeholder.** There is no `tbd.data`: data not designed yet is an entity with empty fields,
  `.fields(() => ({}))`.

### Shapes

```ts
type ShapeDef = string | EntityRef | readonly (string | EntityRef)[];
```

Every shape position accepts it: a call port's `input`, `output` and `errors[]`, an event port's `payload`, and an
entity's fields. A plain string means what it means today, so every existing world stays valid. A node, a port, a
draft or a look-alike object in a shape fails tsc.

### Identity and names

- An entity's id is a `NodeId`-form string and shares the world's id space with nodes: an entity and a node with
  the same id is check's duplicate-id error.
- Its display name is its export name and its path is its parent's path plus the name (`Shop/Orders/Order`), as for
  a node. Names are unique among siblings, nodes and entities together.

### Visibility

An entity is visible where its data port could be used. A node may name an entity in its port shapes if:
1. the node may use the entity's `data` port: the entity is its sibling or a sibling of one of its ancestors (the
   top level included), the same check as for any `uses` edge; or
2. a port the node uses (one of its `uses` edges) passes the entity: it is the entity's data port exposed by a dome,
   or a port whose shape names the entity, including a dome port, whose shape is its child port's, and an
   inherited port, whose shape is the contract's; or
3. a port the node inherits from a contract it implements names the entity in its shape.

Naming an entity in a shape never requires a `uses` edge to its data port.

An entity's fields follow the same rule, seen from the entity: `Order.customer` may name `Customer` only if
`Customer` is a sibling of `Order` or of one of its ancestors.

So an entity inside a dome is private to it. There is no export list: the dome exposes the entity's data port, or
a child port whose shape names it, and whoever uses that port may name the entity too. Data crosses a boundary only
through a port, the same way behavior does.

A node naming an entity it cannot see is check's error, like an out-of-scope `uses` edge (tsc cannot place it on
the offending element without the world tree):

```text
error: nuhokai/billing.ts:14: Billing: Billing.charge names Order, but Shop/Orders/Order is inside Shop/Orders; a node names only entities among its siblings and its ancestors' siblings, or ones passed by a port it uses
  fix: use a port of Orders that passes Order (expose Order.data, or one whose shape names it), or move Order up to Shop
```

### What is not in v1

- **Field references** (`Order.fields.total` as a typed reference). The handle exposes no fields; a field can be
  added later as a third step or on the handle without breaking the syntax above.
- **Inheritance or entity contracts.** An entity is not abstract and implements nothing.
- **Cardinality as data** (`1..n`). That stays prose: `["one or more", OrderLine]`.

## The node spec

The node spec stays the one source of truth for node fields and gains entities next to it.

```ts
/** Stable id, unique within the world, shared with node ids. */
export type EntityId = string;

/** A reference to an entity inside a shape. */
export interface EntityMention {
  entity: EntityId;
}

/**
 * Prose description of data crossing a boundary, optionally naming entities:
 * "order id and requested quantity", or ["one or more", { entity: "…" }].
 * Still deliberately not a type system.
 */
export type Shape = string | (string | EntityMention)[];

/**
 * An entity's one port: direct access to its definition or records. Never authored; every entity has exactly one,
 * named "data". A dome may expose a direct entity child's data port (delegate: { to: entity id, port: "data" }).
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

`NodeSpec` gains no field: the hierarchy is `parent`, on nodes and entities alike. A `uses` edge to an entity is a
plain `UsesEdge` with `to` the entity's id and `port: ["data"]`; ids are unique across nodes and entities, so `to`
stays unambiguous. `EntitySpec` lists no ports, as its one port is always the same. In the loaded spec, a lone entity
reference becomes the one-part list `[{ entity }]`, and a plain string stays a string. No version changes:
`NodeSpec` keeps `schema: "nuhokai/node@1"` and `Shape` is widened in place, and `EntitySpec` has no schema field.
The CLI's own readers of shapes (review's `portDetails`, the map) are updated in the same steps; every authored
world stays valid, as a plain string is still a shape.

## The CLI

### LoadWorld

- Reads `entity` and `.fields` as it reads `node` and `.edges` today, and entities in any `children` list. `fields`
  is read where it is written and never called.
- `LoadedWorld.entities: LoadedEntity[]`: `{ index, spec: EntitySpec, parent: position | null, path, file, line?,
  source?, places?: { what?, why?, fields[] } }`, in walk order. `LoadedNode` gains `entities: positions`, its
  entity children in list order, next to `children`, which stays nodes only; `LoadedWorld` gains `topEntities`.
  So every consumer that walks nodes today keeps working unchanged, and only the rules about siblings (names,
  visibility) and the views (tree, map) read both lists.
- A `uses` item `Order.data`, or a dome port referencing it, is read as any port reference. `LoadedNode.uses`
  entries become `{ node: position } | { entity: position } | null`, so a target's kind is never guessed from
  its id; the consumers of `uses` (scope, deprecations, the map's edges, review's targets) handle both.
- Every shape is resolved to `string | (string | { entity })[]`. A shape reference to an entity that is not
  reachable keeps its id and is listed for check, like a `uses` edge to an orphan.
- `listings` and `orphans` include entities, with a `kind: "node" | "entity"` field.
- Load errors as today: an entity draft without `.fields`, `fields` not a function of no parameters, or a shape
  holding a node or a tbd placeholder.

### Check (DataRules and SourceRules)

| Rule                                                                                                 | Severity |
| ---------------------------------------------------------------------------------------------------- | -------- |
| Entity id duplicates a node's, the world's or another entity's id                                    | error    |
| Entity listed twice, at the second listing                                                           | error    |
| Entity exported but not reachable from the world                                                     | warning  |
| A shape or field references an entity that is not reachable                                          | error    |
| Two siblings share a name, nodes and entities together                                               | error    |
| Blank or missing `what` or `why`                                                                     | error    |
| `source` outside the world's source, or a glob matching no files (existing SourceRules)              | error    |
| A port shape references a deprecated entity, unless the node is deprecated itself (with the note)    | warning  |
| A field name is reserved or empty (where tsc cannot see it, e.g. a widened string)                   | error    |
| A port shape or an entity field names an entity it cannot see (see Visibility), at the port or field | error    |
| A `uses` edge to an entity's data port out of scope (the existing scope rule)                        | error    |
| A `uses` edge to the data port of a deprecated entity, or a dome port exposing one (existing rule)   | warning  |

As today, check re-checks what tsc already checked only when tsc found no error, so no break is reported twice.

### Tree

Entities print among their siblings, after the nodes, marked as data, e.g. `◆ Order: A customer's order…`.

### Map

- **Phase 1:** entities are drawn in their dome like nodes, with their own shape (flat, not a tower) and no
  complexity colour. A `uses` edge to a data port is drawn like any edge, in its own style, so who touches the data
  shows at a glance. An entity's details panel shows what, why, fields, "used by" (every node using its data port)
  and "passed by" (every port naming it); a node's panel lists, per port, the entities its shapes name. Search
  finds entities.
- **Phase 2:** hovering an entity highlights every node whose ports pass it, so the data's spread is visible.

### Review

- An entity can be reviewed on its own (`nuhokai review Shop/Orders/Order`): its code at `source` against its what,
  why and fields.
- Reviewing a node includes every entity its ports' shapes name as a short reference (name, path, what), so the
  agent holds the code to the same nouns, and every entity whose data port it uses with its fields in full, as the
  code works with them directly. Code touching an entity's storage without a `uses` edge to its data port is a
  finding.
- Reviewing a dome reviews its entity children as it reviews its node children.

### Init

The example world gains one dome holding an entity and the node that uses its data port and passes it in a port,
so `init` shows the feature without extra docs.

## Plan

Each step is one PR, green on `bun test && bun run typecheck && bun run check`, specs updated before the code.
1. **Format types (`@nuhokai/world`).** `EntityBrand`, `EntityRef<Id>`, `EntityDraft<Id>`, `entity()`, `ShapeDef`
   in every shape position; `EntityRef` accepted in a dome's and the world's `children`. The `data` port on every
   entity handle (`DataPortRef`), accepted in `uses` and as a dome port of a direct entity child; `kind: "data"`
   rejected in authored ports. The existing "children are nodes" rule becomes "nodes or entities", still rejecting
   drafts, strings, ports and look-alikes. Forbidden messages for a node or port in a shape and for reserved field
   names. Every switch on a port's kind gains `data`. Update `node-spec.ts` (`EntitySpec`, `Shape`), `example/` with an entity
   dome and cycles, `example/type-errors.ts` with every misuse, `declarations.test.ts` with an entity cycle across
   two files, the package README, and `world-format.ts` (requirements, tests and the decisions below).
2. **Loader.** Read entities, fields, shapes, entity children and uses of data ports; `LoadedWorld.entities`,
   `uses` targets with their kind; load errors. Update
   `LoadWorld`'s spec and `load-world.test.ts`.
3. **Check.** The rules in the table above in DataRules and SourceRules, with their tests and specs. Keep check's
   declarative-file rule in step: `entity` and `.fields` are allowed calls.
4. **Tree and review.** Entities in the tree; entities in the review prompt and scope; reviewing an entity.
5. **Map, phase 1.** Entities drawn in their dome, their panel, search.
6. **Init and docs.** Example entity in `init`, the root README's example, the format README. Release as a minor
   version.
7. **Later.** Map phase 2 and field references.

## Decisions to record in `world-format.ts`

- **Entities are declared with `entity(static).fields(() => fields)`, two steps.** Why: entities reference each
  other in cycles; one generic call infers through them and fails tsc (TS7022, TS7023, confirmed with a
  prototype). It is the same split as `node`/`.edges`. Rejected: fields in one call (the cycle fails tsc);
  fields as a plain object in step two (mutual references in one file fail TS2448); relations separate from
  attributes (two lists for one thing, and a field is often both).
- **An entity is a component: it is listed in `children`, and a node holding one is a dome.** Why: a boundary is
  its children, data included; one tree means one rule for listing, orphans, paths, sibling names and scope, and
  no field or exception for ownership. Rejected: an `entities` field on nodes and the world (a second hierarchy
  with its own listing, orphan and scope rules); entities in `children` that leave a leaf a leaf (every rule about
  domes would have to ask what kind of child it has, and a leaf with children reads as a dome anyway); `owner:
  Orders` on the entity (its type would depend on a node that references it back in its ports).
- **Every entity has one port, `data`, of its own kind; using it means working with the entity directly.** Why:
  which nodes touch which data is a dependency like any other, so it becomes an edge with the `uses` scope rule,
  deprecation warnings and the map for free; and a dome makes an entity public by exposing that port, with no
  mechanism of its own. Rejected: the entity itself in `uses` (`uses: [Order]`; a dome could not expose it as a
  port, and every reader of `uses` would meet a second kind of item); a `call` port named `data` (nobody calls it,
  and input and output would mean nothing); separate `read` and `write` ports (no tool can verify the split; who
  writes stays prose and review's); authored data ports or several per entity (one fixed meaning is what makes
  the edge readable); `tbd.data` (an entity with empty fields already is the placeholder).
- **Fields and shapes stay prose, with entity references mixed in.** Why: the format describes the boundaries, the
  code holds the types. Rejected: typed fields (`"string" | "number"`, a schema language the agent must keep in
  step with the code); template strings with `${Order}` (tsc would accept any value there, because it stringifies
  everything).
- **Entities share the id space and the tree with nodes, but are not nodes.** Why: one rule for ids, paths and
  references in tools, but no ports, edges or children, so none of the node rules apply. Rejected: entities as
  nodes with a flag (every node rule would need an exception).
- **An entity is visible where its data port could be used; it goes public only through a port.** Why: data
  leaking across a boundary nobody decided on is the same problem as an undecided dependency, so it gets the same
  rule; a port is already the one way across a boundary, and a port naming an entity says exactly which data
  crosses. Rejected: no visibility rule (any node could name another dome's internals); an export list of entities
  on domes (a second way across a boundary, and an exported entity no port passes says nothing); visibility as tsc
  errors (needs the world tree, so it would land on `defineWorld`).
- **No version bump.** `node@1` is widened in place; entities have no schema field. Why: every authored world stays
  valid, and the only readers of the spec are this repo's CLI, updated in the same steps.
- **Variants of an entity stay prose.** "The order as placed" is `[Order, "as placed"]`, not a separate
  `PlacedOrder` entity or a derived-shape feature. Why: the format names the nouns; their exact shape per port is
  the code's.

## Settled questions

1. **Where entities live:** in `children`; a node holding one is a dome.
2. **Visibility:** as for nodes in `uses` scope; anything else only through a port the node uses.
3. **Using an entity:** through its one `data` port; a dome exposes it like any child port.
4. **Versioning:** none; see the node spec section.
5. **Variants:** prose.
