import type { Line, LoadedEntity, LoadedNode, LoadedWorld, SourcePlaces } from "../../load/load-world.ts";
import { type Finding, locate } from "../../shared/diagnostics.ts";
import { inWords } from "../../shared/failure.ts";
import { isAncestor } from "../../shared/node-path.ts";
import { ProjectFiles } from "../../shared/project-files.ts";
import type { Ids } from "./ids.ts";

/** A node, an entity or the world, as a source's owner: where its findings point and how they name it. */
interface Owner {
  readonly node?: LoadedNode | LoadedEntity;
  readonly file: string;
  readonly line?: number;
  readonly label: string;
  /** Where its source and each entry were written: a finding about one points there, else at the owner. */
  readonly source?: SourcePlaces;
}

/** One string entry of a source, with where it was written when known. */
interface Entry {
  readonly text: string;
  readonly at?: Line;
}

/**
 * The source rules (SpecCheck R6, R7, R10): every entry exists, every node's files lie under the world's source, and
 * each file has one owner, nesting aside. Reads the project directory `root`, named from the cwd; every glob shares one
 * set of directory reads.
 */
export function checkSourceRules(root: string, world: LoadedWorld, ids: Ids): Finding[] {
  const project = new ProjectFiles(root);
  const findings: Finding[] = [];
  const error = (owner: Owner, rule: string, fix: string, where?: Line) =>
    findings.push({
      severity: "error",
      ...locate({ file: owner.file, line: (where ?? owner).line }),
      ...(owner.node ? { node: owner.node.path } : {}),
      rule,
      fix,
    });

  /** SourceRules R3: the entries of a source that is a list, strings only; anything else is an error, never a crash. */
  const entriesOf = (owner: Owner, source: unknown): Entry[] | undefined => {
    if (!Array.isArray(source)) {
      const fix = 'make it a list of paths or globs, e.g. ["src/**"]';
      error(owner, `${owner.label}'s source is not a list`, fix, owner.source?.at);
      return undefined;
    }
    const entries: Entry[] = [];
    for (const [index, entry] of source.entries()) {
      const at = owner.source?.entries[index];
      if (typeof entry === "string") entries.push(at ? { text: entry, at } : { text: entry });
      else {
        const rule = `${owner.label}'s source lists ${inWords(entry)}, which is not a string`;
        error(owner, rule, "list paths or globs", at);
      }
    }
    return entries;
  };

  /**
   * One entry's files, as ProjectFiles.expand finds them (SourceRules R1), for the world and a node alike: one outside
   * the project directory is an error and matches nothing (SpecCheck R10), one matching no file an error (SpecCheck R6).
   */
  const filesOf = (owner: Owner, entry: string, where?: Line): readonly string[] => {
    const named = `${owner.node ? "" : "the world's "}source entry "${entry}"`;
    const files = project.expand(entry);
    if (files === undefined) {
      const why = `lies outside the project directory${owner.node ? ", so outside the world's source" : ""}`;
      const fix = owner.node
        ? "list only paths inside the world's source"
        : "list only paths inside the project directory, or run check with --path at the directory holding the code";
      error(owner, `${named} ${why}`, fix, where);
      return [];
    }
    if (!files.length) error(owner, `${named} matches no file`, "fix the path or glob, or drop the entry", where);
    return files;
  };

  // The world's source (SpecCheck R10, R6).
  const worldOwner: Owner = {
    ...locate({ file: world.definedIn, line: world.line }),
    label: "the world",
    ...(world.sourcePlaces ? { source: world.sourcePlaces } : {}),
  };
  const worldEntries = entriesOf(worldOwner, world.source);
  const covered = worldEntries && new Set(worldEntries.flatMap(({ text, at }) => filesOf(worldOwner, text, at)));

  // Each node's and entity's source (SpecCheck R6, R10); the files a node matches feed the ownership rule (SpecCheck
  // R7). An entity owns no files (SpecCheck R14): its definition often lies in the source of the node working with it.
  const owners = new Map<string, LoadedNode[]>();
  for (const component of [...world.nodes, ...world.entities]) {
    if (ids.duplicated.has(component.spec.id)) continue;
    const owner: Owner = {
      node: component,
      ...locate(component),
      label: component.spec.name,
      ...(component.source ? { source: component.source } : {}),
    };
    const entries = entriesOf(owner, (component.spec as { source?: unknown }).source);
    for (const { text: entry, at: where } of entries ?? []) {
      const files = filesOf(owner, entry, where);
      const uncovered = covered && files.find((file) => !covered.has(file));
      if (uncovered !== undefined) {
        error(
          owner,
          `source entry "${entry}" matches ${uncovered}, which is not under the world's source`,
          `narrow the entry to the world's source, or add the file to the world's source in ${world.definedIn}`,
          where,
        );
      }
      if (component.kind !== "node") continue;
      for (const file of files) {
        const claimed = owners.get(file) ?? [];
        if (!claimed.includes(component)) claimed.push(component);
        owners.set(file, claimed);
      }
    }
  }

  // SpecCheck R7: one owner per file, unless one owner is the other's ancestor.
  for (const [file, claimed] of owners) {
    for (const [index, node] of claimed.entries()) {
      for (const other of claimed.slice(0, index)) {
        if (isAncestor(world, other, node) || isAncestor(world, node, other)) continue;
        const [first, second] = other.index < node.index ? [other, node] : [node, other];
        error(
          { node: second, ...locate(second), label: second.spec.name },
          `${file} is in the source of both ${first.path} (${first.file}) and ${second.path}`,
          "keep the file in one node's source, or move the shared code into a node of its own",
        );
      }
    }
  }
  return findings;
}
