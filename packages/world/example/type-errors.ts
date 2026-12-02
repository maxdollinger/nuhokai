/**
 * Compile-time acceptance tests (the format's type rules, its dome rules, plus
 * the strictness the format relies on). Never imported or run: `tsc -p .` (the package's `typecheck`) proves that each marked line
 * fails, because an unused `@ts-expect-error` is itself an error. Each
 * directive sits on the line of the offending element.
 */
import { defineWorld, entity, inherited, type NodeDef, node, type PortsDef, tbd } from "../src/index.ts";
import { AuditLog, notifyCustomer, Orders, Postgres, Shop, Stock } from "./index.ts";

const base: Pick<NodeDef, "id" | "what" | "source"> & { readonly why: string } = {
  id: "01a16dd2-bc47-74bf-84dd-c156e496d92b",
  what: "Type test",
  why: "Type test",
  source: [],
};

const Cmd = node({
  ...base,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d92dd",
  ports: { run: { kind: "call", purpose: "Run" }, stopped: { kind: "event", purpose: "Stopped" } },
}).edges({});

const Other = node({
  ...base,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d92dc",
  ports: { run: { kind: "call", purpose: "Run" } },
}).edges({});

// ─── Criterion 2: dangling port references ───────────────────────────────

export const typoInPort = node(base).edges({
  // @ts-expect-error `reserv` is not a port of Stock
  uses: () => [Stock.reserv],
});

// A port that existed and was deleted: `Before` had `remove`, `After` no longer does.
const Before = node({
  ...base,
  ports: { add: { kind: "call", purpose: "Add" }, remove: { kind: "call", purpose: "Remove" } },
}).edges({});
const After = node({ ...base, ports: { add: { kind: "call", purpose: "Add" } } }).edges({});
export const usesKeptPort = node(base).edges({ uses: () => [Before.remove, After.add] });
export const usesDeletedPort = node(base).edges({
  // @ts-expect-error `remove` was deleted from After
  uses: () => [After.remove],
});

export const domeExposesDeletedPort = node({
  ...base,
  children: [After],
  ports: {
    // @ts-expect-error `remove` was deleted from After
    remove: After.remove,
  },
}).edges({});

// ─── Criterion 3: plain strings and forged references in edge positions ──

export const stringInUses = node(base).edges({
  // @ts-expect-error a string is not a PortRef
  uses: () => ["reserve"],
});

export const stringInImplements = node({
  ...base,
  // @ts-expect-error a string is not a NodeRef
  implements: () => ["audit-log"],
}).edges({});

export const forgedRef = node(base).edges({
  // @ts-expect-error look-alike objects lack the brand
  uses: () => [{ $ref: "port", kind: "call", node: Stock, name: "reserve" }],
});

export const spreadForgedPort = node(base).edges({
  // @ts-expect-error a spread drops the brand, so a renamed copy is not a port
  uses: () => [{ ...Stock.reserve, name: "x" }],
});

export const nodeInUses = node(base).edges({
  // @ts-expect-error uses lists ports, not nodes
  uses: () => [Stock],
});

export const edgesInStepOne = node({
  ...base,
  // @ts-expect-error references to other nodes go into .edges()
  uses: () => [Stock.reserve],
}).edges({});

export const parentListedInEdges = node(base).edges({
  // @ts-expect-error the hierarchy lives in children, not in .edges()
  parent: () => Shop,
});

export const delegateInEdges = node({ ...base, ports: { place: { kind: "call", purpose: "Place" } } }).edges({
  // @ts-expect-error delegate is gone: a dome port references a child port
  delegate: { place: () => Orders.place },
});

// ─── Domes: children ────────────────────────────────────────────────────

const Draft = node(base);

export const emptyChildren = node({
  ...base,
  // @ts-expect-error children must not be empty
  children: [],
}).edges({});

export const stringChild = node({
  ...base,
  children: [
    // @ts-expect-error a child is a node or entity reference, not a string: list its const, e.g. children: [Orders]
    "cmd",
  ],
}).edges({});

export const draftChild = node({
  ...base,
  children: [
    // @ts-expect-error a draft is not a node until .edges() is called
    Draft,
  ],
}).edges({});

export const portChild = node({
  ...base,
  children: [
    // @ts-expect-error a child is a node or an entity, not a port
    Cmd.run,
  ],
}).edges({});

export const forgedChild = node({
  ...base,
  children: [
    // @ts-expect-error a spread drops the brand, so a look-alike is no node
    { ...Cmd },
  ],
}).edges({});

export const externalChild = node({
  ...base,
  children: [
    Cmd,
    // @ts-expect-error external nodes are top level only
    Postgres,
  ],
}).edges({});

declare const unknownFlag: boolean;
const MaybeExternal = node({ ...base, external: unknownFlag }).edges({});
export const maybeExternalChild = node({
  ...base,
  children: [
    // @ts-expect-error MaybeExternal may be external
    MaybeExternal,
  ],
}).edges({});

// ─── Domes: flag rules ───────────────────────────────────────────────────

export const externalDome = node({
  ...base,
  external: true,
  // @ts-expect-error external nodes cannot have children: they are top level only
  children: [Cmd],
}).edges({});

export const abstractDome = node({
  ...base,
  abstract: true,
  // @ts-expect-error abstract nodes cannot have children
  children: [Cmd],
}).edges({});

export const maybeExternalDome = node({
  ...base,
  external: unknownFlag,
  // @ts-expect-error MaybeExternal may be external, so it cannot have children
  children: [Cmd],
}).edges({});

export const maybeAbstractDome = node({
  ...base,
  abstract: unknownFlag,
  // @ts-expect-error MaybeAbstract may be abstract, so it cannot have children
  children: [Cmd],
}).edges({});

export const domeWithExternalType = node({
  ...base,
  children: [Cmd],
  // @ts-expect-error a dome is never external, so externalType is for external nodes only
  externalType: "db",
}).edges({});

export const domeUses = node({ ...base, children: [Cmd] }).edges({
  // @ts-expect-error a dome has no behavior of its own: put uses in one of its children
  uses: () => [Stock.reserve],
});

export const domeWithPortsFunction = node({
  ...base,
  children: [Cmd],
  // @ts-expect-error a dome's ports are a record of its children's ports, not a function
  ports: () => ({ run: Cmd.run }),
}).edges({});

export const leafWithPortsFunction = node({
  ...base,
  // @ts-expect-error a leaf's ports are a record, not a function
  ports: () => ({ run: Stock.reserve }),
}).edges({});

// ─── Domes: ports reference direct child ports ──────────────────────────

export const portOfNonChild = node({
  ...base,
  children: [Cmd],
  ports: {
    // @ts-expect-error Other is not one of this dome's direct children
    run: Other.run,
  },
}).edges({});

const Inner = node({
  ...base,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d92de",
  children: [Cmd],
  ports: { run: Cmd.run },
}).edges({});
export const grandchildPort = node({
  ...base,
  children: [Inner],
  ports: {
    // @ts-expect-error Cmd is a grandchild, not a direct child
    run: Cmd.run,
  },
}).edges({});

export const placeholderAsDomePort = node({
  ...base,
  children: [Stock],
  ports: {
    // @ts-expect-error a placeholder is not a child's port
    notify: notifyCustomer,
  },
}).edges({});

export const emptyDomePortName = node({
  ...base,
  children: [Cmd],
  ports: {
    // @ts-expect-error port names must not be empty
    "": Cmd.run,
  },
}).edges({});

export const reservedDomePortName = node({
  ...base,
  children: [Cmd],
  ports: {
    // @ts-expect-error `ports` is reserved for the handle's port namespace
    ports: Cmd.run,
  },
}).edges({});

const wideDomePorts: Record<string, typeof Cmd.run> = { run: Cmd.run };
export const wideDomePortRecord = node({
  ...base,
  children: [Cmd],
  // @ts-expect-error port names must be known statically
  ports: wideDomePorts,
}).edges({});

// Valid: a dome without public ports is still a container.
export const silentDome = node({ ...base, children: [Cmd] }).edges({});

// Valid: child ports under their own or a new name; nested domes compose.
const App = node({
  ...base,
  children: [Cmd],
  ports: { run: Cmd.run, stopped: Cmd.stopped },
}).edges({});
export const composedDome = node({
  ...base,
  children: [App],
  ports: { run: App.run },
}).edges({});

// ─── Inherited ports ─────────────────────────────────────────────────────

export const usesInheritedPort = node(base).edges({ uses: () => [inherited(Orders, AuditLog.history)] });

export const domeExposesInheritedPort = node({
  ...base,
  children: [Orders],
  ports: { history: inherited(Orders, AuditLog.history) },
}).edges({});

export const inheritedFromUnimplemented = node(base).edges({
  // @ts-expect-error Stock does not implement AuditLog
  uses: () => [inherited(Stock, AuditLog.history)],
});

export const inheritedOwnPort = node(base).edges({
  // @ts-expect-error Stock is not a contract that Orders implements
  uses: () => [inherited(Orders, Stock.reserve)],
});

// ─── Contracts: port names ───────────────────────────────────────────────

export const ownPortClashesWithInherited = node({
  ...base,
  ports: {
    // @ts-expect-error `history` is inherited from AuditLog
    history: { kind: "call", purpose: "Own history" },
  },
  implements: () => [AuditLog],
}).edges({});

const OtherAudit = node({
  ...base,
  abstract: true,
  ports: { history: { kind: "call", purpose: "Another history" } },
}).edges({});
export const contractsShareAPort = node({
  ...base,
  // @ts-expect-error AuditLog already declares `history`
  implements: () => [AuditLog, OtherAudit],
}).edges({});

export const contractListedTwice = node({
  ...base,
  // @ts-expect-error AuditLog is already listed
  implements: () => [AuditLog, AuditLog],
}).edges({});

// ─── Requirements ────────────────────────────────────────────────────────

export const duplicateRequirementId = node({
  ...base,
  requirements: [
    { id: "R1", text: "First." },
    // @ts-expect-error requirement ids are unique within the node
    { id: "R1", text: "Second." },
  ],
}).edges({});

export const demonstratesUnknownId = node({
  ...base,
  requirements: [{ id: "R1", text: "Only one." }],
  testCases: [
    { text: "Demonstrates R1.", demonstrates: ["R1"] },
    // @ts-expect-error there is no R2
    { text: "Demonstrates R2.", demonstrates: ["R2"] },
  ],
}).edges({});

// A non-literal id is left to check, and does not make a literal one a duplicate.
declare const requirementId: string;
export const wideRequirementId = node({
  ...base,
  requirements: [
    { id: requirementId, text: "First." },
    { id: "R1", text: "Second." },
  ],
}).edges({});

// Until the node spec decides otherwise, only own requirement ids: AuditLog's R1 does not count for its implementor.
export const demonstratesContractId = node({
  ...base,
  implements: () => [AuditLog],
  testCases: [
    // @ts-expect-error R1 is AuditLog's requirement, not this node's
    { text: "Lists every change.", demonstrates: ["R1"] },
  ],
}).edges({});

// ─── Port names ──────────────────────────────────────────────────────────

const widePorts: PortsDef = { add: { kind: "call", purpose: "Add" } };
export const widePortRecord = node({
  ...base,
  // @ts-expect-error port names must be known statically, or any `Node.typo` would compile
  ports: widePorts,
}).edges({});

export const reservedPortName = node({
  ...base,
  // @ts-expect-error `$`-names are reserved for handle properties
  ports: { $def: { kind: "call", purpose: "Clash" } },
}).edges({});

export const portsNamespaceName = node({
  ...base,
  // @ts-expect-error `ports` is reserved for the handle's port namespace
  ports: { ports: { kind: "call", purpose: "Clash" } },
}).edges({});

export const emptyPortName = node({
  ...base,
  // @ts-expect-error port names must not be empty
  ports: { "": { kind: "call", purpose: "Empty" } },
}).edges({});

export const protoPortName = node({
  ...base,
  // @ts-expect-error a literal `__proto__` key sets the prototype at runtime instead of declaring a port
  ports: { __proto__: { kind: "call", purpose: "Proto" } },
}).edges({});

// ─── Flag rules (node spec) ──────────────────────────────────────────────

export const abstractWithUses = node({ ...base, abstract: true }).edges({
  // @ts-expect-error abstract nodes have no uses edges
  uses: () => [Stock.reserve],
});

export const abstractImplements = node({
  ...base,
  abstract: true,
  // @ts-expect-error abstract nodes implement no other node
  implements: () => [AuditLog],
}).edges({});

export const externalTypeOnInternal = node({
  ...base,
  // @ts-expect-error externalType is for external nodes only
  externalType: "db",
}).edges({});

export const implementsConcrete = node({
  ...base,
  // @ts-expect-error only abstract nodes can be implemented
  implements: () => [Orders],
}).edges({});

// ─── Further strictness ──────────────────────────────────────────────────

// @ts-expect-error a tbd needs a description
export const tbdWithoutDescription = tbd.call({});

// @ts-expect-error a tbd description must not be empty
export const tbdEmptyDescription = tbd.event({ description: "" });

// @ts-expect-error a tbd description must not be whitespace only
export const tbdBlankDescription = tbd.call({ description: " \n\t " });

// @ts-expect-error vertical tab and form feed are whitespace too
export const tbdControlWhitespace = tbd.call({ description: "\v\f" });

// @ts-expect-error every character String.prototype.trim() removes counts, e.g. no-break space and BOM
export const tbdUnicodeWhitespace = tbd.event({ description: "\u00a0\ufeff\u3000" });

// ─── Worlds ──────────────────────────────────────────────────────────────

export const emptyWorld = defineWorld({
  id: "w",
  name: "w",
  source: [],
  // @ts-expect-error children must not be empty
  children: [],
});

export const stringInWorld = defineWorld({
  id: "w",
  name: "w",
  source: [],
  children: [
    // @ts-expect-error a child is a node or entity reference, not a string: list its const, e.g. children: [Orders]
    "shop",
  ],
});

export const relationInWorld = defineWorld({
  id: "w",
  name: "w",
  source: [],
  children: [
    // @ts-expect-error relation() is gone: a node lists its children itself
    { $ref: "relation", parent: Shop, children: [Orders] },
  ],
});

export const draftInWorld = defineWorld({
  id: "w",
  name: "w",
  source: [],
  children: [
    // @ts-expect-error a draft is not a node until .edges() is called
    Draft,
  ],
});

export const portInWorld = defineWorld({
  id: "w",
  name: "w",
  source: [],
  children: [
    // @ts-expect-error a child is a node or an entity, not a port
    Orders.place,
  ],
});

// @ts-expect-error a world needs an id
export const worldWithoutId = defineWorld({ name: "w", source: [], children: [Postgres] });

// @ts-expect-error a world needs a name
export const worldWithoutName = defineWorld({ id: "w", source: [], children: [Postgres] });

export const blankNameWorld = defineWorld({
  id: "w",
  // @ts-expect-error name must not be empty or whitespace: give the world a name, e.g. Shop
  name: " \t",
  source: [],
  children: [Postgres],
});

// @ts-expect-error a world needs a source
export const worldWithoutSource = defineWorld({ id: "w", name: "w", children: [Postgres] });

export const validWorld = defineWorld({ id: "w", name: "w", source: [], children: [Postgres, AuditLog, Shop] });
export const reusedWorld = defineWorld({ id: "w", name: "w", source: [], children: validWorld.children });
const mixed = [Postgres, composedDome];
export const mixedWorld = defineWorld({ id: "w", name: "w", source: [], children: mixed });

// ─── Lifecycle: no status, an optional deprecation note ──────────────────

const Deprecated = node({
  ...base,
  deprecated: "use Other.run",
  ports: { run: { kind: "call", purpose: "Run" } },
}).edges({});
// A deprecated node is still a node: using it compiles, and `check` warns about the edge.
export const usesDeprecated = node(base).edges({ uses: () => [Deprecated.run] });

export const deprecatedWithoutNote = node({
  ...base,
  // @ts-expect-error deprecated is a note saying what to use instead, not a flag
  deprecated: true,
}).edges({});

export const authoredStatus = node({
  ...base,
  // @ts-expect-error there is no status field: whether a node has code is read from source
  status: "built",
}).edges({});

// ─── what and why ────────────────────────────────────────────────────────

const { why: _why, ...withoutWhy } = base;

// @ts-expect-error a node that is not external needs a why
export const missingWhy = node({ ...withoutWhy, id: "01a16dd2-bc47-74bf-84dd-c156e496d9f1" }).edges({});

export const externalWithoutWhy = node({
  ...withoutWhy,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d9f2",
  external: true,
}).edges({});

// @ts-expect-error every node needs a what
export const missingWhat = node({ id: "01a16dd2-bc47-74bf-84dd-c156e496d9f3", why: "Type test", source: [] }).edges({});

// ─── Entities ────────────────────────────────────────────────────────────

const entityBase = { what: "Type test", why: "Type test", source: [] } as const;

// Two entities referencing each other in one file, the later one first: no annotation needed.
export const Basket = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9e1" }).fields(() => ({
  owner: Buyer,
  lines: ["one or more products", Buyer],
  total: "gross",
}));
export const Buyer = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9e2" }).fields(() => ({
  basket: Basket,
}));
export const Empty = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9e3" }).fields(() => ({}));

// Shapes name entities; a node using an entity's data port works with it directly.
export const Checkout = node({
  ...base,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d9e4",
  ports: {
    pay: { kind: "call", purpose: "Pay", input: [Basket, "and a card"], output: "receipt", errors: [Buyer, "x"] },
    paid: { kind: "event", purpose: "Paid", payload: Basket },
  },
}).edges({ uses: () => [Basket.data, Buyer.ports.data] });

// A dome holds entities like nodes, and exposes an entity child's data port.
export const Baskets = node({
  ...base,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d9e5",
  children: [Basket, Buyer, Checkout],
  ports: { pay: Checkout.pay, baskets: Basket.data },
}).edges({});
export const usesExposedData = node(base).edges({ uses: () => [Baskets.baskets, Baskets.pay] });
// A dome of entities only.
export const Model = node({ ...base, children: [Empty] }).edges({});
export const worldWithEntity = defineWorld({ id: "w", name: "w", source: [], children: [Baskets, Model, Empty] });

// @ts-expect-error an entity needs a why
export const entityWithoutWhy = entity({
  id: "01a16dd2-bc47-74bf-84dd-c156e496d9e6",
  what: "x",
  source: [],
}).fields(() => ({}));

export const entityFlag = entity({
  ...entityBase,
  id: "01a16dd2-bc47-74bf-84dd-c156e496d9e7",
  // @ts-expect-error an entity is never external
  external: true,
}).fields(() => ({}));

export const dollarField = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9e8" }).fields(() => ({
  // @ts-expect-error `$`-names are reserved
  $x: "x",
}));

export const nodeInField = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9e9" }).fields(() => ({
  // @ts-expect-error a field is a shape: prose and entities, not nodes
  x: Stock,
}));

export const portInShape = node({
  ...base,
  ports: {
    // @ts-expect-error a shape names entities, not ports
    p: { kind: "call", purpose: "p", input: [Basket.data] },
  },
}).edges({});

export const nodeInShape = node({
  ...base,
  ports: {
    // @ts-expect-error a shape names entities, not nodes
    p: { kind: "event", purpose: "p", payload: Stock },
  },
}).edges({});

export const draftInShape = node({
  ...base,
  ports: {
    // @ts-expect-error an entity draft is not an entity
    p: { kind: "event", purpose: "p", payload: entity({ ...entityBase, id: "d" }) },
  },
}).edges({});

export const authoredDataPort = node({
  ...base,
  ports: {
    // @ts-expect-error data ports are an entity's own, never authored
    d: { kind: "data", purpose: "d" },
  },
}).edges({});

export const entityDraftChild = node({
  ...base,
  children: [
    // @ts-expect-error an entity draft is not an entity until .fields() is called
    entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9ea" }),
  ],
}).edges({});

export const dataPortChild = node({
  ...base,
  children: [
    // @ts-expect-error a child is a node or an entity, not a port
    Basket.data,
  ],
}).edges({});

export const foreignDataPort = node({
  ...base,
  children: [Empty],
  ports: {
    // @ts-expect-error Basket is not one of this dome's direct children
    b: Basket.data,
  },
}).edges({});

export const entityInUses = node(base).edges({
  // @ts-expect-error uses lists ports: an entity's port is `data`
  uses: () => [Basket],
});

export const entityHasNoEdges = entity({ ...entityBase, id: "01a16dd2-bc47-74bf-84dd-c156e496d9eb" })
  // @ts-expect-error an entity has fields, not edges
  .edges({});

// @ts-expect-error an entity is not a contract
export const implementsEntity = node({ ...base, implements: () => [Basket] }).edges({});

export const forgedEntity = node({
  ...base,
  ports: {
    // @ts-expect-error look-alike objects lack the brand
    p: { kind: "event", purpose: "p", payload: { $ref: "entity", data: Basket.data, ports: Basket.ports } },
  },
}).edges({});
