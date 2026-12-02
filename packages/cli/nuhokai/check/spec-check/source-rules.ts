import { node } from "@nuhokai/world";
import { Diagnostics } from "../../diagnostics.ts";
import { Failure } from "../../failure.ts";
import { Path } from "../../path/path.ts";
import { ProjectFiles } from "../../project-files.ts";

/** The rules that read the filesystem: R6, R7, R10. */
export const SourceRules = node({
  id: "01a188c9-4a10-737f-97f6-8dfc24bc08b6",
  what: "Hold every source entry, a node's or an entity's, against the project's files: each exists, lies under the world's source, and each file has one owner among the nodes.",
  why: "The only spec rules that read the project's files, kept apart from the pure ones in DataRules.",
  source: ["src/check/spec-check/source-rules.ts"],
  requirements: [
    {
      id: "R1",
      text: "An entry's files are ProjectFiles.expand's, so check and review agree on a node's files; an entry outside the project directory is an error at it and matches nothing. One ProjectFiles per run, so every rule shares its directory reads.",
    },
    {
      id: "R3",
      text: "A missing source, or an entry that is no string, is an error at its node, entity or the world file, never a crash.",
    },
    {
      id: "R4",
      text: "A finding about one entry points at that entry, and one about a source that is no list at its source property, when written in the owner's file; an entry spread in from another file points at that `...spread`, else at its owner's node() or defineWorld call.",
    },
    {
      id: "R5",
      text: "An entity's source follows R1, R3 and R4 and SpecCheck R6 and R10, whatever the world's source is; it owns no files under SpecCheck R7 (SpecCheck R14).",
    },
  ],
  testCases: [
    {
      text: "An entity's missing and outside entries are errors at it; with a world source that is no list, its missing entry still is.",
      demonstrates: ["R5"],
    },
  ],
  ports: {
    check: {
      kind: "call",
      purpose: "Judge the source rules",
      input: "project directory, cwd-relative; the loaded world, as LoadWorld.load answers it",
      output: "findings as Diagnostics.format takes them",
    },
  },
}).edges({
  uses: () => [Path.isAncestor, ProjectFiles.expand, Diagnostics.locate, Failure.format],
});
