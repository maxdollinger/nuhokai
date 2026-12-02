import { node } from "@nuhokai/world";
import { Deprecation } from "../../deprecation.ts";
import { Diagnostics } from "../../diagnostics.ts";
import { Path } from "../../path/path.ts";
import { PortPath } from "../../port-path.ts";
import { Shapes } from "../../shapes.ts";

/** The rules on the loaded world alone: R1–R5, R9, R11–R14. */
export const DataRules = node({
  id: "01a188c9-4a04-759d-858c-dfb823667aa4",
  what: "Judge the world's tree and edges from the loaded data alone: ids, orphans, scope, names, what and why, rules tsc leaves to check, uses of deprecated nodes and entities, which entities a node may name.",
  why: "The rules that need nothing but the loaded world, kept apart from those that read the filesystem so they stay pure.",
  source: ["src/check/spec-check/data-rules.ts"],
  requirements: [
    { id: "R1", text: "Pure: reads only the loaded world, no filesystem." },
    {
      id: "R2",
      text: "A finding's location is the offending node's entry in LoadWorld's files; one about a listing points at the file of the list it is in, one about a use of a deprecated node at the uses edge where LoadWorld knows its line.",
    },
    {
      id: "R3",
      text: "A finding about the world itself points at its defineWorld call's line in the file holding it (LoadWorld's definedIn: index.ts, or a world file it re-exports the world from).",
    },
    {
      id: "R4",
      text: "A missing, non-string or blank world name is an error, never a crash. It re-checks what tsc checks of defineWorld's name, so after a type error in the file holding defineWorld it is left out; a name tsc cannot judge (a const typed string) is still reported beside a type error elsewhere.",
    },
  ],
  ports: {
    check: {
      kind: "call",
      purpose: "Judge the graph rules",
      input: "the loaded world, as LoadWorld.load answers it",
      output: "findings as Diagnostics.format takes them",
    },
  },
}).edges({
  uses: () => [
    Diagnostics.locate,
    Diagnostics.nodeError,
    Diagnostics.nodeWarning,
    Path.childrenOf,
    Path.isAncestor,
    Path.isDome,
    Deprecation.deprecationOf,
    Deprecation.deprecationsOfUse,
    PortPath.leadOf,
    Shapes.entityIdsIn,
    Shapes.entityIdsOfPort,
  ],
});
