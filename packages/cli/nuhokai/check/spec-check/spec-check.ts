import { node } from "@nuhokai/world";
import { ApplyRules } from "./apply-rules.ts";
import { DataRules } from "./data-rules.ts";
import { SourceRules } from "./source-rules.ts";

/** The spec check. Inside: ApplyRules (program), DataRules, SourceRules. */
export const SpecCheck = node({
  id: "01a18319-8a01-7669-8f66-8435e312227e",
  what: "Judge the loaded world against the spec rules tsc cannot check alone and report each break with its fix.",
  why: "Prove the world is a valid spec, so the code can be checked against it.",
  source: ["src/check/spec-check/**"],
  requirements: [
    {
      id: "R1",
      text: "Every id is unique in the world, across nodes and entities, the world's own id included. A node or entity listed in two places is a violation at the second listing, naming both places with their file:line, the node in the node part only. Every other rule skips nodes whose id is duplicated.",
    },
    {
      id: "R2",
      text: "Judges only nodes and entities reachable from the world. An exported node or entity that is not is a warning at its node() or entity() call, never an error.",
    },
    {
      id: "R3",
      text: "A uses edge targets a port of a sibling or of an ancestor's sibling, the top level included, never a node inside one; an entity's data port likewise. Any other target is a violation naming the edge.",
    },
    {
      id: "R4",
      text: "Node and entity names are unique among siblings, nodes and entities together, the top level included. A node's name in diagnostics is its path from the world, Check/SpecCheck. A clash is a violation naming both files.",
    },
    {
      id: "R5",
      text: "Rules tsc leaves to check (non-literal ids and flags, per packages/world/README.md) hold in the loaded world; each break is a violation. Left out after a TypeCheck error: tsc has then reported what they would, and they would say it twice.",
    },
    {
      id: "R6",
      text: "Every source entry, relative to the project directory, matches at least one file; one matching nothing is a violation naming the node and the entry.",
    },
    {
      id: "R7",
      text: "A file matched by the source of two nodes is a violation naming both and the file, unless one is the other's ancestor.",
    },
    { id: "R8", text: "Every violation states its fix, listing alternatives when there is a choice." },
    {
      id: "R9",
      text: "A uses edge meeting a deprecation (Deprecation.deprecationsOfUse: the target's own note or a dome's around it, a deprecated child a dome port delegates to, or the deprecated contract of an inherited port) is a warning at the edge, naming the ports leading there, the node carrying the note and the note; implementing a deprecated contract is a warning at the node. Never an error; none when the node is under a deprecation itself. A blank deprecated is an error.",
    },
    {
      id: "R10",
      text: "Every file a node's source matches is matched by the world's source; the world's entries stay inside the project directory and follow R6. Else an error naming the node or the world, and the entry.",
    },
    {
      id: "R11",
      text: "Every implements target is reachable; else an error naming the edge. That it is abstract is tsc's, re-checked by R5.",
    },
    {
      id: "R12",
      text: "Every node says what it does and, unless external, why it exists: a blank what or why is an error, an external's why too. A missing what, or a missing why on a node that is not external, is tsc's, re-checked by R5. Every entity says both, never blank.",
    },
    {
      id: "R13",
      text: "A node names an entity in a port shape only if the entity is in its uses scope (a sibling of it or of an ancestor), or a port it uses passes it (an entity's in-scope data port, a dome port exposing one, or a port whose shape names it) or it inherits one from a contract that does; an entity's fields name only entities in the entity's own scope. Naming an entity the world does not reach, or one out of sight, is an error at the port or field; naming a deprecated one is a warning there (R9's rules on who is warned).",
    },
    {
      id: "R14",
      text: "An entity's field names are not empty and not __proto__, an error at the field; one starting with $ is tsc's, re-checked like R5. An entity's source follows R6 and R10, but owns no files under R7: its definition often lies in the source of the node working with it.",
    },
  ],
  testCases: [
    {
      text: "Shop holds Order and Keeper: Outside using Order.data or naming Order in a shape → two errors; through Shop.orders or Shop.place, whose shape names Order → none.",
      demonstrates: ["R3", "R13"],
    },
    {
      text: "An entity's field naming an entity inside another dome, or one the world does not reach → errors at the field; the unreached entity a warning.",
      demonstrates: ["R2", "R13"],
    },
    {
      text: "An entity with a node's id, blank what and why, fields named '' and __proto__, and a node and an entity named alike under one dome → errors.",
      demonstrates: ["R1", "R4", "R12", "R14"],
    },
    {
      text: "A deprecated entity: a use of a dome port exposing it and a shape naming it → warnings; an entity's missing and outside source entries → errors.",
      demonstrates: ["R9", "R14"],
    },
    {
      text: "what: '  ' → error at the node; why: '' on an external → error; an external without why → none; a node whose external flag is a const typed boolean false, without why → error.",
      demonstrates: ["R12"],
    },
    {
      text: "A node listed in the world and in a dome → one error naming nuhokai/index.ts and the dome's file.",
      demonstrates: ["R1"],
    },
    {
      text: "An exported node missing from index.ts → one warning at its file and line, exit 0; its own broken edges go unreported.",
      demonstrates: ["R2"],
    },
    {
      text: "A leaf using a port of a sibling's child → error naming the edge; the same port exposed by the sibling passes.",
      demonstrates: ["R3"],
    },
    {
      text: "Two children of one dome named Store → error naming both files; Store under two domes passes as Orders/Store and Stock/Store.",
      demonstrates: ["R4"],
    },
    {
      text: "Two requirements whose ids come from one variable, equal at load → error naming the node.",
      demonstrates: ["R5"],
    },
    {
      text: "source ['src/gone/**'] → error naming the node and the entry; under --path app it resolves in app/, not the cwd.",
      demonstrates: ["R6"],
    },
    {
      text: "Two siblings claiming src/shared.ts → error naming both and the file; a dome's src/map/** over its child's src/map/draw-map.ts passes.",
      demonstrates: ["R7"],
    },
    {
      text: "An out-of-scope uses edge → its fix lists both ways out: expose the port through the parent, or move the node.",
      demonstrates: ["R3", "R8"],
    },
    {
      text: "Orders uses Stock.reserve, Stock deprecated with 'use Warehouse.reserve' → one warning at the edge's line carrying the note, exit 0; Orders deprecated too → none; deprecated: '  ' → error. Shelf implements deprecated Store → a warning at Shelf; User uses inherited(Shelf, Store.keep) and Box.run delegating to deprecated Inner → one warning each, naming Store and Box/Inner.",
      demonstrates: ["R9"],
    },
    {
      text: "World source ['src/**'], a node claiming scripts/x.ts → error naming the node and the entry; world source ['../shared/**'] → error naming the world.",
      demonstrates: ["R10"],
    },
    {
      text: "Orders implements a contract listed nowhere → error naming the edge; implementing a non-abstract node → error.",
      demonstrates: ["R11"],
    },
    {
      text: "A child copy-pasted with its parent's id → one R1 error; no scope, name or ownership findings for that id.",
      demonstrates: ["R1"],
    },
  ],
  decisions: [
    {
      decision: "One owner per file, nesting aside.",
      why: "CodeCheck attributes code to one node; shared code is its own node.",
      rejected: [{ option: "Siblings share files", why: "Couples past ports." }],
    },
    {
      decision: "Rule groups by what they read, wired by ApplyRules's uses edges.",
      why: "A new group needs a new input, which is rare; the wiring stays visible without a contract.",
      rejected: [
        { option: "A Rule contract and a RuleEngine", why: "Two nodes for a set of groups that hardly grows." },
      ],
    },
    {
      decision: "A file may belong to no node; a node's source must exist (R6).",
      why: "Generated and glue files need no owner; a source entry pointing nowhere is a broken spec.",
    },
    {
      decision: "No FormatRules: TypeCheck forbids casts and @ts- directives, so tsc's rules hold.",
      why: "Re-implementing every tsc rule on data would be SpecCheck's largest part and drift with the format.",
      rejected: [{ option: "FormatRules re-checks every tsc rule", why: "A second copy of the rules." }],
    },
  ],
  children: [ApplyRules, DataRules, SourceRules],
  ports: { run: ApplyRules.run },
}).edges({});
