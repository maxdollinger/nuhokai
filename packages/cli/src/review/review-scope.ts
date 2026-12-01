/** What a review of one node covers: both review programs derive it, so the prompt and the validation agree. */
import { type LoadedWorld, loadWorld, type Placeholder } from "../load/load-world.ts";
import { deprecationOf } from "../shared/deprecation.ts";
import { CliError } from "../shared/failure.ts";
import { findNode } from "../shared/node-path.ts";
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

/** What a review of one node covers. */
export interface Scope {
  /** The node's hierarchy path. */
  readonly node: string;
  /** Its spec file, cwd-relative. */
  readonly specFile: string;
  readonly items: readonly SpecItem[];
  /** The reference examples cite, in the prompt and in what submit answers: the first requirement's, else what. */
  readonly example: string;
  /** Its files, cwd-relative, each once, sorted. */
  readonly files: readonly string[];
  /** The uses edges' targets, as SpecItems.targets gives them. */
  readonly uses: readonly Target[];
  /** The tbd placeholders the node uses: dependencies not designed yet, never reviewed against. */
  readonly drafts: readonly Placeholder[];
  /** The deprecation the node is under, its own or a dome's around it (R8); absent when it is under none. */
  readonly deprecated?: ScopeDeprecation;
  /** The loaded world, for wording entities in the prompt; absent for an entity's review, which uses none. */
  readonly world?: LoadedWorld;
}

/**
 * The scope of a review of the node at `position` in the world loaded from the project directory `root` (named from
 * the cwd): its spec items, its files, the nodes it may use, the drafts it uses (R2–R4) and the deprecation it is
 * under (R8). A node that is not
 * reviewable is one CliError saying why (R1): a dome, a node without source, or one whose source matches no file.
 */
function scope(root: string, world: LoadedWorld, position: number): Scope {
  const node = world.nodes[position];
  if (node === undefined) throw new Error(`no node at position ${position}`);
  const { spec, path } = node;
  // Entity children make a dome too.
  if (node.children.length > 0 || node.entities.length > 0) {
    throw new CliError(
      `${path} is a dome, and a review covers one leaf; ${suggestedCommand("tree", [path], root)} lists its children`,
    );
  }
  // A source that is not a list, check's to report, is no source here.
  const source: unknown[] = Array.isArray(spec.source) ? spec.source : [];
  const entries = source.filter((entry) => typeof entry === "string");
  if (entries.length === 0) {
    const why = spec.external ? "it is external" : spec.abstract ? "it is a contract" : "it is not built yet";
    throw new CliError(`${path} has no source to review: ${why}; review a node whose source lists its code`);
  }
  // Each entry as check expands it (ProjectFiles.expand), each file once, however many entries name it.
  const project = new ProjectFiles(root);
  const named = entries.flatMap((entry) => project.expand(entry) ?? []);
  const files = [...new Set(named.map((file) => nameInProject(root, file)))].sort(compareText);
  if (files.length === 0) {
    const check = suggestedCommand("check", [], root);
    throw new CliError(`${path}'s source matches no file; ${check} names the entry to fix`);
  }
  const items = list(world, position);
  const deprecation = deprecationOf(world, node);
  return {
    node: path,
    specFile: node.file,
    items,
    example: items.find((item) => item.kind === "requirement")?.ref ?? "what",
    files,
    uses: targets(world, position),
    drafts: world.placeholders.filter((placeholder) => placeholder.users.includes(spec.id)),
    ...(deprecation
      ? {
          deprecated: {
            note: deprecation.note,
            by: deprecation.by.path,
            own: deprecation.by === node,
            file: deprecation.by.file,
            ...(deprecation.by.line === undefined ? {} : { line: deprecation.by.line }),
          },
        }
      : {}),
  };
}

/**
 * The scope of a review of the entity at `position` (R9): its what, why and fields as items, the files of its source,
 * no dependencies. An entity without source, or whose source matches no file, is one CliError saying why.
 */
function entityScope(root: string, world: LoadedWorld, position: number): Scope {
  const entity = world.entities[position];
  if (entity === undefined) throw new Error(`no entity at position ${position}`);
  const { spec, path } = entity;
  const source: unknown[] = Array.isArray(spec.source) ? spec.source : [];
  const entries = source.filter((entry) => typeof entry === "string");
  if (entries.length === 0) {
    throw new CliError(
      `${path} has no source to review: it is not built yet; review an entity whose source lists its code`,
    );
  }
  const project = new ProjectFiles(root);
  const named = entries.flatMap((entry) => project.expand(entry) ?? []);
  const files = [...new Set(named.map((file) => nameInProject(root, file)))].sort(compareText);
  if (files.length === 0) {
    const check = suggestedCommand("check", [], root);
    throw new CliError(`${path}'s source matches no file; ${check} names the entry to fix`);
  }
  const items = entityItems(world, position);
  const deprecation = deprecationOf(world, entity);
  return {
    node: path,
    specFile: entity.file,
    items,
    example: items.find((item) => item.kind === "field")?.ref ?? "what",
    files,
    uses: [],
    drafts: [],
    ...(deprecation
      ? {
          deprecated: {
            note: deprecation.note,
            by: deprecation.by.path,
            own: deprecation.by === entity,
            file: deprecation.by.file,
            ...(deprecation.by.line === undefined ? {} : { line: deprecation.by.line }),
          },
        }
      : {}),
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
    // An entity is found by its exact path; anything else is a node's, with findNode's help on a miss.
    const exact = node.endsWith("/") ? node.slice(0, -1) : node;
    const entity = world.entities.findIndex((at) => at.path === exact);
    if (entity !== -1) return entityScope(root, world, entity);
    return { ...scope(root, world, findNode(world, node, root)), world };
  } catch (error) {
    if (error instanceof CliError) return invalidFrom(error);
    throw error;
  }
}
