import { node } from "@nuhokai/world";
import { Failure } from "../failure.ts";
import { Path } from "../path/path.ts";

/** The tree's text: which nodes, and one line each. Pure. */
export const TreeLines = node({
  id: "01a19cc8-5dbe-71db-9018-c63790688e29",
  what: "Own the tree's text: pick the nodes below a start down to a level and write one line per node, path | source | what.",
  why: "Keeps the format in one place apart from loading. Pure: never loads, finds a typed path or prints.",
  source: ["src/tree/tree-lines.ts", "src/tree/tree-lines.test.ts"],
  ports: {
    render: {
      kind: "call",
      purpose: "Write the tree's lines",
      input:
        "the loaded world, project directory (cwd-relative), start: a node's position or none (the top level), level: whole number, 0 = unlimited",
      output: "lines, one per node, in walk order",
      errors: [],
    },
  },
  requirements: [
    {
      id: "R1",
      text: "Line = path | source | what Why: why, joined by ' | '; ' Why: why' left out when the node has none. path is the node's hierarchy path, as LoadWorld holds it (Path.nameNodes); nothing else on the line: no header, world line, indentation, padding or colour.",
    },
    {
      id: "R2",
      text: "source: the node's entries in authored order, joined by ', ', each named cwd-relative by Path.nameInProject (packages/cli/src/bin.ts under --path packages/cli, an absolute entry as it is); a node without source prints (none).",
    },
    {
      id: "R3",
      text: "what and why: both whole. In every field each run of whitespace or control characters (newlines, escape sequences) is one space, trimmed: one node is always one line, and nothing in a world file reaches the terminal as a control code.",
    },
    {
      id: "R4",
      text: "No start: the top-level nodes and their descendants down to level, a top-level node counting as 1. A start: the start itself first, then its descendants down to level below it. level 0: every descendant. Walk order, parent before children (LoadWorld R3).",
    },
    {
      id: "R5",
      text: "A printed dome whose children are not printed is collapsed: its path followed by '/ (<n>)', n its direct children, e.g. 'Check/ (5) | src/check/** | Ensure the specs follow the rules.'. A start that is a leaf prints one line.",
    },
    { id: "R6", text: "Same world, directory, start and level → the same lines." },
    {
      id: "R7",
      text: "Entities print as nodes do, among their siblings after the nodes, their path marked '◆ ' ('◆ Shop/Order | src/orders/order.ts | A customer's order.'); a collapsed dome's n counts its nodes and entities. A start naming an entity prints its one line.",
    },
    { id: "C1", kind: "constraint", text: "No filesystem access, load or printing." },
  ],
  testCases: [
    {
      text: "Shop holding Order, Buyer at the top level: level 1 → Shop/ (3) and ◆ Buyer after the top-level nodes; from Shop, level 0 → its nodes, then ◆ Shop/Order.",
      demonstrates: ["R7"],
    },
    {
      text: "Example world, no start, level 1 → Postgres, AuditLog, Shop/ (2), each with its source, what and why (Postgres, external, without Why:); level 0 → also Shop/Orders and Shop/Stock, Shop not collapsed.",
      demonstrates: ["R1", "R4", "R5"],
    },
    {
      text: "Example world, start Shop, level 1 → Shop, Shop/Orders, Shop/Stock; start Shop/Orders → one line.",
      demonstrates: ["R4", "R5"],
    },
    {
      text: "Directory packages/app, a node with source [src/a.ts, src/b/**] → packages/app/src/a.ts, packages/app/src/b/**; the cwd → src/a.ts, src/b/**; source [] → (none).",
      demonstrates: ["R2"],
    },
    {
      text: "A what with a newline and double spaces → one line, single spaces; rendering twice → identical lines.",
      demonstrates: ["R3", "R6"],
    },
  ],
  decisions: [
    {
      decision:
        "No escaping beyond R3: names are export identifiers and sources are paths, and what and why come last, so a bar inside them stays theirs.",
      why: "Lines stay readable as written; splitting on the first two ' | ' recovers the fields. An unexported node named by an id holding ' | ', or a glob with a comma ({a,b}), reads ambiguous; rare, and the line is still one line.",
      rejected: [
        { option: "JSON or TSV output", why: "Harder to read and grep for people; agents read the plain line fine." },
      ],
    },
  ],
}).edges({ uses: () => [Path.nameInProject, Path.childrenOf, Path.partsOf, Failure.format] });
