import { node } from "@nuhokai/world";

/**
 * This package, described in its own format (a smoke test).
 * Top level in `nuhokai/index.ts` for now; it moves under the Nuhokai node once the repo's own world exists.
 */
export const WorldFormat = node({
  id: "01a16dd5-888a-77a4-9c88-e7d5bb03a016",
  what: "A repo's world as TS files with typed-reference edges: tsc catches dangling references, the IDE navigates the graph.",
  why: "So the specs are checked and navigated with the tools already in the editor. Types only, never run; reading, rules, checks and writing are the CLI's.",
  source: ["src/**"],
  ports: {
    declareNode: {
      kind: "call",
      purpose: "Declare a leaf or dome: children in step one, uses in .edges()",
      input: "node-spec fields; a leaf's ports by name, or a dome's children list and its record of their ports",
      output: "typed handle exposing own ports",
    },
    defineWorld: {
      kind: "call",
      purpose: "Declare the world, the outermost container; the loader's only entry point",
      input: "world id, name, optional description, source, top-level nodes",
      output: "the world, typed",
    },
    declareEntity: {
      kind: "call",
      purpose: "Declare an entity, a component that is data: static fields in entity(), lazy fields in .fields()",
      input: "entity-spec fields: id, what, why, source, deprecated; then its fields, each a shape",
      output: "typed entity handle exposing its one port, data",
    },
    referenceInherited: {
      kind: "call",
      purpose: "Reference a port inherited from an implemented contract",
      input: "implementor, contract's port",
      output: "inherited port reference",
    },
    declareCallHole: {
      kind: "call",
      purpose: "Placeholder for a call port not designed yet",
      input: "description",
      output: "unresolved port reference",
    },
    declareEventHole: {
      kind: "call",
      purpose: "Placeholder for an event port not designed yet",
      input: "description",
      output: "unresolved port reference",
    },
  },
  requirements: [
    { id: "R1", text: "A reference to a missing port fails tsc." },
    { id: "R2", text: "A plain string in an edge position fails tsc." },
    {
      id: "R3",
      text: "A dome that is external or abstract, or exposes a non-child's port, fails tsc.",
    },
    { id: "R4", text: "Placeholders fit wherever port references do, and stay distinguishable by type." },
    { id: "R5", text: "Files of a world may import each other in cycles." },
    { id: "R6", text: "Reference cycles between nodes need no type annotations." },
    { id: "R7", text: "An implementor's inherited port is referenceable only if it implements the contract (tsc)." },
    { id: "R8", text: "A node with children is a dome: pure container, behavior = its children." },
    {
      id: "R9",
      text: "A rule tsc can pin on the offending element fails there with a readable Forbidden message; global rules are check's.",
    },
    {
      id: "R10",
      text: "A world has a required authored id in node-id form (any string, not format-checked), carried by the world object.",
    },
    {
      id: "R11",
      text: "A world has a required, non-blank name, an optional description and a source like a node's; it is the outermost container, so every node's source lies under it (check's).",
    },
    {
      id: "R12",
      text: "A dome lists its children, children: [A, B], and exposes their ports by reference, ports: { run: A.run }; a wrong child or port fails tsc on that entry.",
    },
    {
      id: "R13",
      text: "A node says what it does in what and why it exists in why. A node without what, or one whose external flag is literal false without why, fails tsc; an external may leave why out. Blank ones, and a why missing where the flag is not literal, are check's. Ports keep purpose.",
    },
    {
      id: "R14",
      text: "An entity is declared with entity(static).fields(() => fields) and listed in children, of a dome or of the world, like a node; a node holding one is a dome. Entities reference each other in cycles, also within one file, without annotations.",
    },
    {
      id: "R15",
      text: "Shapes (input, output, errors, payload, entity fields) are prose, an entity, or a list of both; a node, port, draft or look-alike in a shape fails tsc.",
    },
    {
      id: "R16",
      text: "Every entity has one port, data, of kind data: accepted in uses and, for a direct entity child, in a dome's ports; never authored on a node, and the entity itself is not a port reference.",
    },
    {
      id: "C1",
      kind: "constraint",
      text: "Types only: no runtime code and no dependencies; world files are read by tools, never run.",
    },
    { id: "C2", kind: "constraint", text: "Node fields are derived from the node-spec types, never redeclared." },
  ],
  testCases: [
    { text: "Typos and deleted ports in uses and a dome's port mapping fail typecheck.", demonstrates: ["R1"] },
    {
      text: "Strings in uses, implements, children and a dome's port mapping fail typecheck.",
      demonstrates: ["R2"],
    },
    {
      text: "An external, abstract or not statically known dome, or a port of a non-child, fails typecheck.",
      demonstrates: ["R3"],
    },
    {
      text: "Two nodes share one placeholder; its $ref is 'unresolved', a real port's 'port'.",
      demonstrates: ["R4"],
    },
    { text: "Every source file transpiles to nothing but the index's re-exports.", demonstrates: ["C1"] },
    {
      text: "The example's Orders <-> Stock and Shop <-> Orders cycles compile without annotations.",
      demonstrates: ["R5", "R6"],
    },
    {
      text: "inherited(Orders, AuditLog.history) compiles; with a node not implementing AuditLog it fails typecheck.",
      demonstrates: ["R7"],
    },
    {
      text: "The CLI reads the example world: each exported node once, under its parent.",
      demonstrates: ["R8"],
    },
    {
      text: "An external child, a port of a non-child, empty children and externalType on a dome fail typecheck in node(); an abstract child compiles.",
      demonstrates: ["R3", "R9"],
    },
    {
      text: "children: [Cmd, Postgres] fails on Postgres; ports: { run: Other.run } fails on run; children: [Orders, Stock] with ports: { placeOrder: Orders.place } compiles.",
      demonstrates: ["R3", "R12"],
    },
    {
      text: "Port clashes with inherited or other contracts' ports, duplicate requirement ids, unknown demonstrates ids and blank tbd descriptions fail typecheck on the offending element.",
      demonstrates: ["R9"],
    },
    { text: "defineWorld without an id fails typecheck; a world keeps its id.", demonstrates: ["R10"] },
    {
      text: "Basket and Buyer reference each other in one file, and Order and Line across two files of the emitted .d.ts, without annotations; a dome lists them as children; an entity draft as a child fails typecheck.",
      demonstrates: ["R14"],
    },
    {
      text: "A shape naming entities compiles; a node, a data port or an entity draft in a shape fails typecheck.",
      demonstrates: ["R15"],
    },
    {
      text: "uses: () => [Basket.data] and a dome port baskets: Basket.data compile; kind: 'data' in a node's ports, Basket in uses and a non-child's data port in a dome fail typecheck.",
      demonstrates: ["R16"],
    },
    {
      text: "A node without why fails typecheck; the same node external compiles; a node without what fails typecheck.",
      demonstrates: ["R13"],
    },
    {
      text: "defineWorld without a name, with a blank name or without source fails typecheck; the world keeps both.",
      demonstrates: ["R11"],
    },
  ],
  decisions: [
    {
      decision: "Node id: an authored string (see below). Display name: the export name.",
      why: "Ids must survive renames and moves; the export name is unique per file and is what references use.",
      rejected: [
        { option: "A slug equal to the file name", why: "Renaming or moving a node breaks every stored reference." },
        { option: "Ids derived from the file path", why: "Moving a file changes the node's identity." },
        { option: "An authored name field", why: "Duplicates the export name and drifts from it." },
      ],
    },
    {
      decision: "Names are unique among siblings; tools show a node by its path from the world (Check/SpecCheck).",
      why: "The path says where a node sits, and names stay short: a child competes only with its siblings.",
      rejected: [{ option: "Unique across the world", why: "Large worlds force long, prefixed names." }],
    },
    {
      decision: "The world is the outermost container: it has a name and a source.",
      why: "Tools need a title; a world's source bounds its code, so nothing a node claims lies outside it.",
    },
    {
      decision: "A contract may be a dome's child.",
      why: "Contracts can be as specific as one dome's interior; forcing them to the top level misplaces them.",
      rejected: [{ option: "Abstract children forbidden", why: "No reason beyond 'abstract nodes have no children'." }],
    },
    {
      decision:
        "A node with children is a dome, with no behavior of its own. node() alone holds the hierarchy: children is the list of direct children, and a dome's ports reference theirs (`ports: { run: Cmd.run }`), which replaces the node spec's delegate. The world file lists only the top-level nodes; node files never import it.",
      why: "A boundary is its children: an Init calling its pieces as siblings is code in a node costume. Children inside the node make the dome's behavior exactly its interior and let tsc check every exposed port belongs to a direct child. Child references point only down: no type cycle.",
      rejected: [
        {
          option: "The child declares its parent as a lazy node reference",
          why: "The hierarchy is scattered across node files, visible only to a loader; tsc cannot check delegate targets against children.",
        },
        {
          option: "One world file holding the hierarchy via relation({ parent, children }), delegate in the parent",
          why: "Splits one boundary across two files; a parent could declare behavior next to its children.",
        },
        {
          option: "A dome declares its own ports and delegates by name",
          why: "Port definitions can drift from the child port; referencing it copies kind and shapes.",
        },
        {
          option:
            "Children as a record with local names, ports as a function of them (ports: (c) => ({ run: c.cmd.ports.run }))",
          why: "Names invented only for the function; with nothing running, ports can reference the children directly.",
        },
        {
          option: "Nested tuples for the whole tree (children: [Postgres, [Shop, [Orders, Stock]]])",
          why: "Positions make the structure unreadable; each dome lists only its direct children.",
        },
        {
          option: "Folder structure decides the parent",
          why: "Folders are convention; moving files must not change the model.",
        },
        {
          option: "Checking uses scope in tsc",
          why: "Uses in the handle's type bring back TS7022; check checks scope against the world tree.",
        },
      ],
    },
    {
      decision:
        "World files are read, never run: the package is types only (node, defineWorld, inherited and tbd are declared), and tools read them with the TypeScript checker.",
      why: "The format exists for tsc and the editor; running it added import-cycle failures (a dome read its children while a cycle had not defined them yet), lazy functions everywhere, a runtime re-checking what tsc checks, and code running on map or tree.",
      rejected: [
        {
          option: "Run the files and make children lazy, resolved on first use",
          why: "Stand-ins, getters and a deferred check for every dome; a contract or child read while ports run still broke on a cycle.",
        },
        {
          option: "Run the files, the CLI's loader importing index.ts first",
          why: "Fixes only the order the loader picks; a barrel or any file importing a child ahead of its dome still fails.",
        },
      ],
    },
    {
      decision: "uses and implements stay functions; children and dome ports are plain.",
      why: "Two nodes in one file may use each other, and a plain list would reference the later one before its declaration (TS2448); a function body is checked later. Children only point down, so a dome can always follow them.",
      rejected: [
        {
          option: "Plain lists for uses too",
          why: "Mutual uses in one file fail tsc (TS2448).",
        },
      ],
    },
    {
      decision:
        "Two steps: node(static fields, incl. implements and children) is generic, infers the handle's type; .edges(uses) is not generic, returns the handle.",
      why: "Functions for uses allow cycles in one file. The handle's type depends on step one only, so TS never infers a node's type through another node: cycles need no annotations, edge errors land on the offending element.",
      rejected: [
        {
          option: "One generic node call with the edges, a return-type annotation per reference cycle",
          why: "TS cannot infer through a cycle (TS7022); easy to forget; nodes using each other always hit it.",
        },
        { option: "Loosely typed edges needing no annotation", why: "Strings and external children would pass tsc." },
        {
          option: "node()'s draft usable as a node, .edges() optional",
          why: "The method would take a port name; draft plus node = two handles for one node.",
        },
      ],
    },
    {
      decision:
        "Ports: a record keyed by name. Handles expose own ports only; inherited ports via inherited(Node, Contract.port).",
      why: "A record makes Node.port resolve to its declaring key: go-to-definition and find-references work. Handle properties for inherited ports would need implements evaluated at definition; inherited() checks against the contracts in the handle's type instead.",
      rejected: [
        { option: "The node-spec port array", why: "Handle property access would not link to the declaration." },
        {
          option: "The contract's port (AuditLog.history) for an implementor's port",
          why: "The node spec tells depending on a contract from depending on an implementation.",
        },
      ],
    },
    {
      decision: "References branded by type-only classes with a #private member; the loader resolves by declaration.",
      why: "No string, look-alike literal or spread of a real reference ({ ...Stock.reserve, name: 'x' }) has the member; nothing exists at runtime.",
      rejected: [
        {
          option: "unique symbol phantom brands",
          why: "Spreads copy symbol-keyed properties: forged references passed tsc.",
        },
        { option: "Resolving references by id and name", why: "A forged object cast past the types would resolve." },
      ],
    },
    {
      decision: "Node types live here as plain type-only TypeScript: no TypeBox schemas, no JSON reader or writer.",
      why: "The TS files are the format, so nothing reads node JSON; the shipped .d.ts must be self-contained.",
      rejected: [
        {
          option: "Importing the types from @nuhokai/shared/spec",
          why: "It also holds TypeBox schemas: the .d.ts would need node_modules.",
        },
      ],
    },
    {
      decision:
        "A rule goes into tsc only if its error lands on the offending element with a readable Forbidden message. Global rules (duplicate ids, orphans, uses scope, names unique among siblings) are check's. check keeps world files declarative (no cast but as const, no any or @ts- directive), so the tsc rules hold, and re-checks only what tsc leaves to it (non-literal ids and flags). The loader only reads and reports what it cannot read as data.",
      why: "check prints one list, so each message must point at its culprit; an error placeable only on defineWorld helps no one.",
      rejected: [
        {
          option: "Every rule in tsc",
          why: "Global rules would point at defineWorld; uses scope would need uses in the types (TS7022).",
        },
        {
          option: "Rules as tuples intersected with the authored arrays, also when satisfied",
          why: "TS compares the arrays method by method: 200-node world 2.2s instead of 0.6s (measured with the since-dropped uuidv7 check).",
        },
      ],
    },
    {
      decision:
        "An id is any authored string (NodeId), unique in the world, not necessarily uuidv7; tsc does not check its format.",
      why: "It only has to survive renames and moves, which any authored string does; uuidv7 is unsettled, and validating it was about half of all instantiations.",
      rejected: [
        {
          option: "Validating uuidv7 in tsc (length, hex, version, variant)",
          why: "Commits an undecided format, ~half the check time; uniqueness, which matters, is check's anyway.",
        },
      ],
    },
    {
      decision: "A world has its own authored id, in node-id form.",
      why: "Tools keep per-world state apart by it, e.g. the map's saved layout, since all file:// pages share one storage; it survives renames and moves like a node's.",
      rejected: [
        {
          option: "Key per-world state by the project directory's path",
          why: "Not part of the world, changes on a move, puts the path into generated bytes.",
        },
        {
          option: "Key it by a node id",
          why: "Node ids are unique only within a world; init scaffolds the same example id into every project.",
        },
      ],
    },
    {
      decision:
        "A node is described by two fields: what (what it does) and why (why it exists). why is required unless the node is external. A port keeps one purpose field.",
      why: "A reader needs both before opening a node's ports or code, and one prose field drifted to only one of them in this repo's own worlds. Two fields make a missing half visible to tsc and check, and let tools show each where it helps: the tree line, the map, a review finding citing one of them. An external is not built by us, which is its reason; a port's job is its what alone.",
      rejected: [
        {
          option: "One purpose field covering why and what",
          why: "Nothing notices when one half is missing; it was, in many of this repo's own nodes.",
        },
        { option: "why optional on every node", why: "The boundary's reason is what gets left out first." },
        { option: "what and why on ports too", why: "A port's reason is its node's; the split adds only noise." },
      ],
    },
    {
      decision:
        "No status field: whether a node has code is read from source. The one lifecycle field is the optional deprecated note.",
      why: "A hand-set status is a claim no tool can verify, and it drifted in this repo's own worlds. That a node should gain no more dependents cannot be read from anything, so it is authored, and check warns about every uses edge to it.",
      rejected: [
        {
          option: "status: planned, building, built or deprecated on every node",
          why: "Unclear for externals, contracts, domes and a built node with one new requirement; it mixed build progress with deprecation.",
        },
        {
          option: "A tsc error on a uses edge to a deprecated node",
          why: "tsc has no warnings, and an error would break every existing dependent the day a node is deprecated.",
        },
      ],
    },
    {
      decision: "Entities are declared in two steps: entity(static fields) is generic, .fields(() => fields) is not.",
      why: "Entities reference each other in cycles; one generic call infers through them and fails tsc (TS7022). It is the same split as node and .edges().",
      rejected: [
        { option: "Fields in the one entity() call", why: "A cycle of entities fails tsc (TS7022, TS7023)." },
        {
          option: "Fields as a plain object in step two",
          why: "Two entities referencing each other in one file fail TS2448.",
        },
      ],
    },
    {
      decision: "An entity is a child: listed in children like a node, and a node holding one is a dome.",
      why: "A boundary is its children, data included; one tree gives one set of rules for ids, listing, orphans, paths, names and scope.",
      rejected: [
        { option: "An entities field on nodes and the world", why: "A second hierarchy with its own rules." },
        {
          option: "A leaf staying a leaf with entity children",
          why: "Every dome rule would have to ask what kind of child it has.",
        },
        {
          option: "owner: Orders on the entity",
          why: "A type cycle: the owner's ports reference the entity back.",
        },
      ],
    },
    {
      decision: "Every entity has one port, data, of its own kind; using it means working with the entity directly.",
      why: "Which node touches which data is a dependency, so it gets the uses scope rule, deprecation warnings and the map for free, and a dome publishes an entity by exposing the port.",
      rejected: [
        { option: "The entity itself in uses", why: "A dome could not expose it as a port." },
        { option: "A call port named data", why: "Nobody calls it; input and output would mean nothing." },
        {
          option: "Separate read and write ports",
          why: "No tool can verify the split; who writes stays in what and why, and review holds the code to it.",
        },
        { option: "tbd.data", why: "An entity with empty fields already is the placeholder." },
      ],
    },
    {
      decision:
        "A node names an entity in a shape only if the entity is in its uses scope, or a port it uses or inherits passes it (check's rule).",
      why: "Data leaking across an undecided boundary is the same problem as an undecided dependency; a port is already the one way across a boundary.",
      rejected: [
        { option: "No visibility rule", why: "Any node could name another dome's internals." },
        { option: "An export list of entities on domes", why: "A second way across a boundary." },
        { option: "Visibility in tsc", why: "It needs the world tree, so errors would land on defineWorld." },
      ],
    },
    {
      decision:
        "Fields and shapes stay prose, with entity references mixed in; variants of an entity are prose too ([Order, 'as placed']).",
      why: "The format describes boundaries; the code holds the types.",
      rejected: [
        { option: "Typed fields", why: "A schema language the agent must keep in step with the code." },
        { option: "Template strings interpolating an entity", why: "tsc accepts any value in a template." },
      ],
    },
  ],
}).edges({});
