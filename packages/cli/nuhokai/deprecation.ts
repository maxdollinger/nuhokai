import { node } from "@nuhokai/world";
import { PortPath } from "./port-path.ts";

/** Which deprecation a node or entity, or a use of a port, is under. Pure. */
export const Deprecation = node({
  id: "01a1e9a9-e493-7690-a860-002bd868ce48",
  what: "Own the one answer to 'is this deprecated': for a node or an entity, and for a use of a port, following it where PortPath leads: a dome port to the child or entity behind it, an inherited port to its contract.",
  why: "Shared by check and review so they agree; judges nothing itself, so each says what a deprecation means for it. Pure: no I/O, never loads.",
  source: ["src/shared/deprecation.ts", "src/shared/deprecation.test.ts"],
  ports: {
    deprecationOf: {
      kind: "call",
      purpose: "Tell which deprecation a node or entity is under",
      input: "the loaded world, a node or an entity",
      output: "{ note: trimmed, by: the node or entity carrying it }, or none",
      errors: [],
    },
    deprecationsOfUse: {
      kind: "call",
      purpose: "Tell which deprecations a use of a node's or entity's ports meets",
      input: "the loaded world, the used node or entity, the ports used",
      output: "{ note, by, ports: those leading to it }[], one per node or entity carrying a note, in the ports' order",
      errors: [],
    },
  },
  requirements: [
    {
      id: "R1",
      text: "deprecationOf: a node or entity is under its own deprecated note, else under that of the nearest dome around it; under none when neither has one. A note that is not a string, or blank, says nothing; the note is answered trimmed.",
    },
    {
      id: "R2",
      text: "deprecationsOfUse: per used port, the first deprecation (R1) along where the port leads (PortPath.leadOf): the used node, then down each dome port's delegate to the child that handles it, or to the contract an inherited port comes from, until a node declares the port itself; a dome's data port ends at its entity. An entity's own data port meets the entity's. Ports meeting the same note are one entry. A port that leads nowhere, or a delegate cycle in an unchecked world, ends where it is.",
    },
    { id: "C1", kind: "constraint", text: "No filesystem access, load or printing." },
  ],
  testCases: [
    {
      text: "Row, deprecated 'use Line', inside Model: a use of Model.rows, the dome port exposing Row's data port, and a port shape naming Row meet Row's own note (SpecCheck's R9 case).",
      demonstrates: ["R1", "R2"],
    },
    {
      text: "Shop deprecated ' use Store ' around Orders around Lines (whose own note is blank) → Lines is under 'use Store' by Shop; Stock is under none.",
      demonstrates: ["R1"],
    },
    {
      text: "Box exposes run (Middle.run, which delegates to deprecated Inner), go (Kept) and keep (inherited from deprecated Store via Shelf): uses go, run, keep → Inner's note for run, Store's for keep; go and an unknown port → none; Inner's own run and stop → one entry naming both.",
      demonstrates: ["R2"],
    },
  ],
  decisions: [
    {
      decision: "A use is followed to the node that declares the port.",
      why: "A dome port and an inherited port are only names for another node's port: the edge is to the dome or the implementor, but the code behind it is the deprecated node's.",
      rejected: [
        {
          option: "Only the target's own note",
          why: "Deprecating a contract or a dome's child then warned almost nobody.",
        },
      ],
    },
  ],
}).edges({ uses: () => [PortPath.leadOf] });
