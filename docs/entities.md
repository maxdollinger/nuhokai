# Entities: plan and spec

Status: proposal, nothing implemented. Spec changes are written here first; once agreed they move into the node
specs (`packages/world/nuhokai/world-format.ts`, `packages/cli/nuhokai/**`) and from there into code.

## Why

Today every shape crossing a port is prose (`Shape = string`): `input: "order id and requested quantity"`. That was
on purpose, and the prose half stays. What is missing is the **nouns**. The same `Order` shows up in a dozen ports
as a dozen slightly different strings, and nothing says:
- which data objects the system has, and what each one is for;
- who owns an object (the one node that is its source of truth);
- which ports pass which object, so an agent can find every port it breaks when it changes `Order`;
- that two ports really mean the same `Order`.

An **entity** is a declaration of a data object: its id, what and why, the node that owns it, and its fields as
prose. Ports reference entities in their shapes the way `uses` references ports: as typed references, so tsc
catches a typo and find-references lists every port that passes an `Order`.

## Not a type system

Entities are not TypeScript types for the app and not a schema language. Fields stay prose, like shapes today; the
implementing agent derives the concrete type and reads the code at the entity's `source` where it exists. An entity
adds a name, an owner and links, nothing that pretends to be a compiler for the app's data.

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

export const Orders = node({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff1",
  what: "Takes an order from checkout to delivery.",
  why: "So the order lifecycle has one owner.",
  source: ["src/orders/**"],
  entities: [Order, OrderLine],
  ports: {
    place: { kind: "call", purpose: "Place an order", input: [Order, "without id and total"], output: Order },
    placed: { kind: "event", purpose: "An order was placed", payload: Order },
  },
}).edges({ uses: () => [Stock.reserve] });
```

### `entity(…).fields(…)`

- **Step one** `entity({ id, what, why?, source, deprecated? })` is generic and infers the handle's type from the
  literal id. **Step two** `.fields(() => ({ … }))` is not generic and returns the handle (`EntityRef<Id>`).
  `.fields(() => ({}))` is required, like `.edges({})`: a draft is not an entity, and using one fails tsc.
- `fields` is a function because entities reference each other in cycles (`Order.customer`, `Customer.orders`),
  also within one file. This is the same reasoning as `uses`, and it was verified with a prototype: in a single
  generic call the cycle fails tsc (TS7022, TS7023); split into two steps it compiles without annotations.
- Each field is a **shape**: prose, an entity, or a list of prose and entities read as one phrase
  (`["one or more", OrderLine]`).
- `why` is required, as on nodes. It may be left out only on an entity owned by an external node: its reason is
  that it is not ours.
- `source` works like a node's: where the entity's definition lives in code, empty until it does. It lies under
  the world's `source`, and its globs must match files (the existing source rules).
- `deprecated` works like a node's: a note naming the replacement.
- Field names follow port-name rules: literal, not empty, not `__proto__`, not starting with `$`.

### Shapes

```ts
type ShapeDef = string | EntityRef | readonly (string | EntityRef)[];
```

Every shape position accepts it: a call port's `input`, `output` and `errors[]`, an event port's `payload`, and an
entity's fields. A plain string means what it means today, so every existing world stays valid. A node, a port, a
draft or a look-alike object in a shape fails tsc.

### Ownership: `entities` on a node

- `node({ …, entities: [Order, OrderLine] })` lists the entities the node owns: it is their source of truth, and
  the only node that creates or changes them. It is a plain list in step one, like `children`, because it only
  points at entities, never at nodes, so it can never form a type cycle.
- Any node may own entities: a leaf; a dome (the shared model of its children, e.g. a bounded context); an external
  (`Stripe` owns `Charge`); a contract (every implementor deals in the contract's entities).
- `defineWorld({ …, entities: [Money] })` lists entities no node owns, such as shared value objects.
- Every entity has exactly one owner. Listing it twice is an error at the second listing; an entity that is
  exported but listed nowhere is an orphan warning, like a node.

### Identity and names

- An entity's id is a `NodeId`-form string and shares the world's id space with nodes: an entity and a node with
  the same id is check's duplicate-id error.
- Its display name is its export name; its path is its owner's path plus the name (`Shop/Orders/Order`). Names are
  unique among one owner's entities. An entity may share a name with a node.

### Visibility

An entity is visible as its owner is for a `uses` edge, and also from inside: a dome's entities are visible to
everything within the dome. A node may name an entity, in its port shapes, if:
1. the entity is owned by the node itself, one of its ancestors, a sibling, or a sibling of an ancestor, or by the
   world (`defineWorld`'s `entities`); or
2. the entity is named in the shape of a port the node uses (one of its `uses` edges), including a dome port, whose
   shape is its child port's, and an inherited port, whose shape is the contract's; or
3. the entity is named in the shape of a port the node inherits from a contract it implements.

So an entity inside a dome is private to that dome. To make it public there is no export list: the dome exposes a
child port whose shape names it, and whoever uses that port may name the entity too. Data crosses a boundary only
through a port, the same way behavior does.

An entity's fields follow the same rule, seen from its owner: `Order.customer` may name `Customer` only if `Orders`
could name it. A world-level entity sees only world-level entities and those owned by top-level nodes.

A node naming an entity it cannot see is check's error, like an out-of-scope `uses` edge (tsc cannot place it on
the offending element without the world tree):

```text
error: nuhokai/billing.ts:14: Billing: Billing.charge names Order, but Order is owned by Shop/Orders, inside Shop; a node names only entities of itself, its ancestors, its siblings and its ancestors' siblings, or ones passed by a port it uses
  fix: use a port of Shop whose shape names Order and name it there, or move Order up to Shop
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

export interface EntitySpec {
  id: EntityId;
  name: string;
  /** The owning node, or null when the world lists it. */
  owner: NodeId | null;
  what: string;
  why?: string;
  source: string[];
  fields: { name: string; shape: Shape }[];
  deprecated?: string;
}

// NodeSpec gains:
/** The entities this node owns, by id, in list order. */
entities?: EntityId[];
```

In the loaded spec, a lone entity reference becomes the one-part list `[{ entity }]`, and a plain string stays a
string. No version changes: `NodeSpec` keeps `schema: "nuhokai/node@1"` and `Shape` is widened in place, and
`EntitySpec` has no schema field. The CLI's own readers of shapes (review's `portDetails`, the map) are updated in
the same steps; every authored world stays valid, as a plain string is still a shape.

## The CLI

### LoadWorld

- Reads `entity`, `.fields` and the new `entities` lists as it reads `node` and `.edges` today. `fields` is read
  where it is written and never called.
- `LoadedWorld.entities: LoadedEntity[]`: `{ index, spec: EntitySpec, owner: position | null, path, file, line?,
  source?, places?: { what?, why?, fields[] } }`, in walk order (after its owner's node, in list order).
- Every shape is resolved to `string | (string | { entity })[]`. A shape reference to an entity that is not
  reachable keeps its id and is listed for check, like a `uses` edge to an orphan.
- `listings` and `orphans` include entities, with a `kind: "node" | "entity"` field.
- Load errors as today: an entity draft without `.fields`, `fields` not a function of no parameters, or a shape
  holding a node or a tbd placeholder.

### Check (DataRules and SourceRules)

| Rule                                                                                                 | Severity |
| ---------------------------------------------------------------------------------------------------- | -------- |
| Entity id duplicates a node's, the world's or another entity's id                                    | error    |
| Entity listed twice (in two owners, or twice in one), at the second listing                          | error    |
| Entity exported but not reachable from the world                                                     | warning  |
| A shape or field references an entity that is not reachable                                          | error    |
| Two entities of one owner share a name                                                               | error    |
| Blank `what` or `why`; missing `why` on an entity whose owner is not external                        | error    |
| `source` outside the world's source, or a glob matching no files (existing SourceRules)              | error    |
| A port shape references a deprecated entity, unless the node is deprecated itself (with the note)    | warning  |
| A field name is reserved or empty (where tsc cannot see it, e.g. a widened string)                   | error    |
| A port shape or an entity field names an entity it cannot see (see Visibility), at the port or field | error    |

As today, check re-checks what tsc already checked only when tsc found no error, so no break is reported twice.

### Tree

Owned entities print under their owner, after its ports, marked as data, e.g. `◆ Order: A customer's order…`.
World-level entities print under the world.

### Map

- **Phase 1 (cheap):** the details panel of a node lists the entities it owns and, per port, the entities its
  shapes name. Clicking an entity opens its own panel with what, why, fields, owner and "passed by" (every port
  naming it). Search finds entities.
- **Phase 2:** an entity drawn as a small marker on its owner's tower; hovering highlights every node whose ports
  pass it, so the data's spread is visible.

### Review

The review prompt includes, for the reviewed node:
- every entity it owns, with what, why and fields, and the entity's `source` in the review scope;
- every entity its ports' shapes name, as a short reference (name, owner, what) in the context it reads.

A finding may cite an entity field, like a port. Reviewing an entity on its own (`nuhokai review Orders/Order`)
reviews its owner with the entity in focus.

### Init

The example world gains one entity owned by the example node and used in one port shape, so `init` shows the
feature without extra docs.

## Plan

Each step is one PR, green on `bun test && bun run typecheck && bun run check`, specs updated before the code.
1. **Format types (`@nuhokai/world`).** `EntityBrand`, `EntityRef<Id>`, `EntityDraft<Id>`, `entity()`, `ShapeDef`
   in every shape position, `entities` on `node()` and `defineWorld()`. Forbidden messages for a node, port, draft
   or string in `entities`, for a node or port in a shape, and for reserved field names. A missing `why` is
   check's, not tsc's: the entity's type cannot see its owner. Update `node-spec.ts` (`EntitySpec`, `Shape`, `NodeSpec.entities`), `example/` with entities and
   cycles, `example/type-errors.ts` with every misuse, `declarations.test.ts` with an entity cycle across two
   files, the package README, and `world-format.ts` (requirements, tests and the decisions below).
2. **Loader.** Read entities, fields, shapes and ownership; `LoadedWorld.entities`; load errors. Update
   `LoadWorld`'s spec and `load-world.test.ts`.
3. **Check.** The rules in the table above in DataRules and SourceRules, with their tests and specs. Keep check's
   declarative-file rule in step: `entity` and `.fields` are allowed calls.
4. **Tree and review.** Owned entities in the tree; entities in the review prompt and scope.
5. **Map, phase 1.** Entities in the details panel and search; an entity panel.
6. **Init and docs.** Example entity in `init`, the root README's example, the format README. Release as a minor
   version.
7. **Later.** Map phase 2 and field references.

## Decisions to record in `world-format.ts`

- **Entities are declared with `entity(static).fields(() => fields)`, two steps.** Why: entities reference each
  other in cycles; one generic call infers through them and fails tsc (TS7022, TS7023, confirmed with a
  prototype). It is the same split as `node`/`.edges`. Rejected: fields in one call (the cycle fails tsc);
  fields as a plain object in step two (mutual references in one file fail TS2448); relations separate from
  attributes (two lists for one thing, and a field is often both).
- **A node owns entities through an `entities` list; the entity does not name its owner.** Why: it points down
  like `children`, so tsc can check it without a type cycle, and a node's spec shows what data it is responsible
  for. Rejected: `owner: Orders` on the entity (the entity's type would depend on a node that references it back
  in its ports); no owner at all (losing the main question entities answer: whose data is this?).
- **Fields and shapes stay prose, with entity references mixed in.** Why: the format describes the boundaries, the
  code holds the types. Rejected: typed fields (`"string" | "number"`, a schema language the agent must keep in
  step with the code); template strings with `${Order}` (tsc would accept any value there, because it stringifies
  everything).
- **Entities share the id space with nodes and are not nodes.** Why: one rule for ids and one form for references
  in tools, but no ports, edges or children, so none of the node rules apply. Rejected: entities as nodes with a
  flag (every node rule would need an exception).
- **An entity is visible as its owner is in uses scope, and to everything inside its owner; it goes public only
  through a port.** Why: data leaking across a boundary nobody decided on is the same problem as an undecided
  dependency, so it gets the same rule; a port is already the one way across a boundary, and a port naming an
  entity says exactly which data crosses. Rejected: no visibility rule (any node could name another dome's
  internals); an `exports` list of entities on domes (a second way across a boundary, and an exported entity no
  port passes says nothing); visibility as tsc errors (needs the world tree, so it would land on `defineWorld`).
- **No version bump.** `node@1` is widened in place; entities have no schema field. Why: every authored world stays
  valid, and the only readers of the spec are this repo's CLI, updated in the same steps.
- **Variants of an entity stay prose.** "The order as placed" is `[Order, "as placed"]`, not a separate
  `PlacedOrder` entity or a derived-shape feature. Why: the format names the nouns; their exact shape per port is
  the code's.

## Settled questions

1. **Visibility:** as for nodes: owned by the node itself, its ancestors, its siblings or its ancestors' siblings;
   anything else only through a port the node uses. See Visibility.
2. **Versioning:** none; see the node spec section.
3. **Variants:** prose.
