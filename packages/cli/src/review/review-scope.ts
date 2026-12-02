/** What a review of one node covers: both review programs derive it, so the prompt and the validation agree. */
import {
  type LoadedEntity,
  type LoadedNode,
  type LoadedWorld,
  loadWorld,
  type Placeholder,
} from "../load/load-world.ts";
import { deprecationOf } from "../shared/deprecation.ts";
import { CliError } from "../shared/failure.ts";
import { findComponent, isDome } from "../shared/node-path.ts";
import { ProjectFiles } from "../shared/project-files.ts";
import { invalidFrom, type Report } from "../shared/report.ts";
import { compareText, nameInProject, suggestedCommand } from "../shared/world-path.ts";
import { entityItems, list, type SpecItem, type Target, targets } from "./spec-items.ts";

/** The deprecation a reviewed node is under: the note, the node carrying it and where that node is written. */
export interface ScopeDeprecation {
  readonly note: string;
  /** The hierarchy path of the node carrying the note: the reviewed node, else the nearest dome around it. */
  readonly by: string;
  /** Whether the reviewed node carries the note itself, not a dome around it. */
  readonly own: boolean;
  /** That node's spec file, cwd-relative, and the line of its node() call when known. */
  readonly file: string;
  readonly line?: number;
}

/** What a review of one node or entity covers. */
export interface Scope {
  /** What is reviewed: a node, or an entity (R9); the prompt words each as what it is. */
  readonly kind: "node" | "entity";
  /** The node's or entity's hierarchy path. */
  readonly node: string;
  /** Its spec file, cwd-relative. */
  readonly specFile: string;
  readonly items: readonly SpecItem[];
  /** The reference examples cite, in the prompt and in what submit answers: the first requirement's, else what. */
  readonly example: string;
  /** Its files, cwd-relative, each once, sorted. */
  readonly files: readonly string[];
  /** The uses edges' targets, as SpecItems.targets gives them; none for an entity. */
  readonly uses: readonly Target[];
  /** The tbd placeholders the node uses: dependencies not designed yet, never reviewed against. */
  readonly drafts: readonly Placeholder[];
  /** The deprecation the node is under, its own or a dome's around it (R8); absent when it is under none. */
  readonly deprecated?: ScopeDeprecation;
}

/**
 * The files of a reviewed node's or entity's source, cwd-relative, each once, sorted: each entry as check expands it
 * (ProjectFiles.expand), however many entries name a file (R2). None listed is one CliError saying `why`, as R1 and
 * R9 say; a source matching no file one naming check. A source that is not a list, check's to report, is none here.
 */
function filesOfSource(root: string, path: string, source: unknown, why: string): string[] {
  const entries = (Array.isArray(source) ? source : []).filter((entry): entry is string => typeof entry === "string");
  if (entries.length === 0) throw new CliError(`${path} has no source to review: ${why}`);
  const project = new ProjectFiles(root);
  const named = entries.flatMap((entry) => project.expand(entry) ?? []);
  const files = [...new Set(named.map((file) => nameInProject(root, file)))].sort(compareText);
  if (files.length === 0) {
    throw new CliError(
      `${path}'s source matches no file; ${suggestedCommand("check", [], root)} names the entry to fix`,
    );
  }
  return files;
}

/** The deprecation a reviewed node or entity is under, as the scope holds it (R8); none when it is under none. */
function scopeDeprecation(
  world: LoadedWorld,
  subject: LoadedNode | LoadedEntity,
): { deprecated: ScopeDeprecation } | Record<never, never> {
  const deprecation = deprecationOf(world, subject);
  if (!deprecation) return {};
  const { by } = deprecation;
  return {
    deprecated: {
      note: deprecation.note,
      by: by.path,
      own: by === subject,
      file: by.file,
      ...(by.line === undefined ? {} : { line: by.line }),
    },
  };
}

/**
 * The scope of a review of the node at `position` in the world loaded from the project directory `root` (named from
 * the cwd): its spec items, its files, the nodes it may use, the drafts it uses (R2–R4) and the deprecation it is
 * under (R8). A node that is not reviewable is one CliError saying why (R1): a dome (holding nodes or entities), a
 * node without source, or one whose source matches no file.
 */
function scope(root: string, world: LoadedWorld, position: number): Scope {
  const node = world.nodes[position];
  if (node === undefined) throw new Error(`no node at position ${position}`);
  const { spec, path } = node;
  if (isDome(node)) {
    throw new CliError(
      `${path} is a dome, and a review covers one leaf; ${suggestedCommand("tree", [path], root)} lists its children`,
    );
  }
  const why = spec.external ? "it is external" : spec.abstract ? "it is a contract" : "it is not built yet";
  const files = filesOfSource(root, path, spec.source, `${why}; review a node whose source lists its code`);
  const items = list(world, position);
  return {
    kind: "node",
    node: path,
    specFile: node.file,
    items,
    example: items.find((item) => item.kind === "requirement")?.ref ?? "what",
    files,
    uses: targets(world, position),
    drafts: world.placeholders.filter((placeholder) => placeholder.users.includes(spec.id)),
    ...scopeDeprecation(world, node),
  };
}

/**
 * The scope of a review of the entity at `position` (R9): its what, why and fields as items, the files of its source,
 * no dependencies. An entity without source, or whose source matches no file, is one CliError saying why.
 */
function entityScope(root: string, world: LoadedWorld, position: number): Scope {
  const entity = world.entities[position];
  if (entity === undefined) throw new Error(`no entity at position ${position}`);
  const why = "it is not built yet; review an entity whose source lists its code";
  const files = filesOfSource(root, entity.path, entity.spec.source, why);
  const items = entityItems(world, position);
  return {
    kind: "entity",
    node: entity.path,
    specFile: entity.file,
    items,
    example: items.find((item) => item.kind === "field")?.ref ?? "what",
    files,
    uses: [],
    drafts: [],
    ...scopeDeprecation(world, entity),
  };
}

/**
 * Both programs' first steps (R6): load the world from the project directory `root` (named from the cwd), find the
 * node or entity at hierarchy path `node`, its scope. A path naming no node or a node that is not reviewable is the invalid
 * Report of its one line; no world or a load failure is thrown, for the program to report as failed.
 */
export async function scopeAt(root: string, node: string): Promise<Scope | Report> {
  const world = await loadWorld(root);
  try {
    const found = findComponent(world, node, root);
    if ("entity" in found) return entityScope(root, world, found.entity);
    return scope(root, world, found.node);
  } catch (error) {
    if (error instanceof CliError) return invalidFrom(error);
    throw error;
  }
}
