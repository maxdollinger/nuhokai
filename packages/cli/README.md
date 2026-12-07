# @nuhokai/cli

Owns the toolchain around `@nuhokai/world`: it loads a repo's `nuhokai/index.ts`, runs the global rules, runs tsc and
prints one diagnostics list. A repo that uses the CLI needs no TypeScript, Bun or `node_modules` of its own.

## Layout

```
src/
  bin.ts        argv, exit codes, command dispatch to cli/commands, listed at the top of main
  cli/          Cmd: each command's help text, argument parser and deferred call into its node, one file per command
  init/         write the skeleton atomically: scaffold, publish, example world, CLI-owned files
  load/         read nuhokai/ without running it (the reader) and answer the world: each node with its NodeSpec, place, path and file, plus tbd placeholders, listings and orphans
  map/          draw the loaded world into nuhokai/.generated/map.html: the program, the file, the viewer and its scene
  check/        check the world: tsc and the declarative rule, the spec rules on the loaded world, one diagnostics list
  tree/         print the node hierarchy, one line per node: the program and the lines
  review/       a node's review by the user's coding agent: its spec items and scope, the prompt, and the submission's check
  shared/       the names the CLI prints (a file's path, a node's hierarchy path, a suggested command), the files a
                source entry names, what sits at nuhokai/, the finding line, the error types and plain text, and the one
                client of the pinned type checker
  toolchain/    generated assets: @nuhokai/world declarations, three.js and the map's viewer
scripts/        build-time embedding of those assets
nuhokai/        this package described as nodes in its own format
```

Unit tests sit next to what they test (`*.test.ts`); there is no `test/` directory and no export exists solely for a
test. A leaf's port names are its functions' names (`findNode`, `summarize`), so a reader of the spec finds the code
and the reverse; a program's `run` port is `run<Program>` in code (`runTree`, `runReviewSubmission`), so each
command's entry point is distinct. `src/toolchain/world-types.gen.ts` is generated from `packages/world` and `src/toolchain/map-assets.gen.ts` from
the exactly pinned `three` dev dependency plus `src/map/viewer.html` and `src/map/scene.js`; both are checked in.
`bun run embed` regenerates them, `bun run build` embeds before bundling, and `bun test` fails if a committed asset is
stale. A test also type-checks a consumer world against the bundled declarations, so the `.d.ts` cannot drift from
`@nuhokai/world`.

## Commands

| Command   | Purpose                                                                                      |
| --------- | -------------------------------------------------------------------------------------------- |
| `check`   | load the world, run tsc and the global rules, exit 1 on any error (warnings pass)            |
| `init`    | write the world skeleton, the CLI-owned `tsconfig.json` and the `@nuhokai/world` types       |
| `map`     | draw the world into `nuhokai/.generated/map.html`, a self-contained 3D map                   |
| `review`  | print a prompt for a coding agent to review a leaf against its spec; `--submit` its findings |
| `tree`    | print the node hierarchy, one line per node: `path \| source \| what Why: why`               |
| `version` | print the CLI's version (also `--version`, `-V`); the usage shows it in its first line       |

`init` writes one folder, with everything the tool needs inside it:

```text
nuhokai/
  index.ts                  the world entry point, under the world's own id
  example.ts                one example node, to replace with the first real node
  <nodes>.ts                node files
  tsconfig.json             CLI-owned, committed
  .generated/world/         embedded @nuhokai/world .d.ts, committed and refreshed by `update`
  .generated/map.html       the map, written by `map`
```

Every command works in one project directory: the current directory, or the one given with `--path <dir>` (or
`--path=<dir>`, as in `nuhokai map --path packages/cli`). A `--path` without a value, given twice or naming no
directory exits 2 and runs nothing; `nuhokai map --path packages/cli --help` prints map's help. Before a command,
`help`, `--help` and `-h` print the usage; after one only `--help` and `-h` are help, so `nuhokai tree help`
starts from a node named `help`. Any other argument starting with `-` is an unknown option and an extra argument is named; both
exit 2 and run nothing. `--help` is enough to drive the CLI without this README: the usage states where failures go and
what each exit code means, and each command's help adds what its arguments are and the shape of every line it prints. Without a `nuhokai/`
there, `check`, `map`, `tree` and `review` fail with one line. Every printed path, on stdout and in errors, is named from the current
directory, so it opens as printed: `nuhokai/.generated/map.html` without `--path`,
`packages/cli/nuhokai/.generated/map.html` with `--path packages/cli`, and a load error names
`packages/cli/nuhokai/<file>:<line>`, without a column, as every finding line.

`init` writes those four files and nothing else. `index.ts` carries a fresh world id, generated per run, so two
projects never share per-world state such as the map's saved layout; everything else is the same per CLI version. An
existing `nuhokai/` directory is left untouched: it prints one line and exits 0, so re-running is always safe. A file at that path is an error. The example node exists because
the format rejects an empty world, and it shows a port, a `tbd` port and a `uses` edge to copy from, beside one entity,
`Greeting`, which the port passes.

`check` loads the world once, then type-checks it with the CLI's pinned checker and `nuhokai/tsconfig.json` beside
the spec rules on the loaded world (unique ids, orphans, `uses` scope, sibling names, uses of deprecated nodes and entities, which entities a
port or field may name, the rules tsc leaves to `check`,
and every `source` entry against the project's files, a glob never listing through a symlink to a directory, as git does); the code check runs only when neither found an error, and finds nothing
yet. Every finding is one stdout line, `<severity>: <file>:<line>: <node>: <rule>; <fix>`, naming a node by its path
from the world; there is no column, the line is where an editor or agent jumps, and findings that would print the same
line (three tsc errors on one line) print it once, ending in ` (×3)`, while the summary counts each. A tsc error says what to change, not how tsc typed it: one about a rule the format spells out
(`Forbidden<"…">`) is that message alone (`a draft is not a node: call .edges(), also with {}`), any other names
types without their arguments (`'NodeShape'`) and a long object literal as `'{ … }'`, and tsc's advice to change the library or install types gives way to
the world's fix, since `nuhokai/tsconfig.json` is CLI-owned. World files must stay declarative: the loader rejects anything that is not data (calls other than the
format's functions among it), and the type check allows imports only from `@nuhokai/world` and other world files and
no cast but `as const`, no non-null assertion, `any` or `@ts-` directive, so nothing bypasses tsc's rules. It
exits 1 on any error and 0 otherwise; orphans, `uses` edges reaching a deprecated node (also through a dome port or an inherited port) and implementors of a deprecated contract are warnings. Its last stdout line sums up, `ok: 0 errors, 1 warning`
or `failed: 2 errors, 0 warnings`, so a clean check still prints one line saying it ran. A missing world is one stderr line; a world that fails to
load still gets every tsc finding, and the load error is one more finding among them on stdout, at its file and line (where a type-check finding
sits at that very position, one of the two: that finding when it says what to do, else the loader's)
(``error: nuhokai/b.ts:3: world files hold only imports, exports and declarations of data, not an if statement: `if (n) {}` ``),
so every reason the check failed is in one list in one format.

`map` loads the world as it reads, without running `check`, and writes `nuhokai/.generated/map.html`. The map is
one self-contained HTML file that opens offline, showing islands, domes, edges, entities and `tbd` placeholders, each island
coloured by its complexity in three steps (simple, mid, complex). The map estimates it from the spec alone: the ports a
node offers, the ports and `tbd` holes it uses outside itself, its requirements and the nodes inside it, so a dome is
judged as one component at its own level. Entities lie as flat slabs among the islands, below the nodes that use their
data port, with data lanes in their own colour; an entity's panel lists its fields, the nodes using it and the ports
passing it. A search box (`/` or Ctrl/⌘K) finds nodes, entities and ports by name (`stock reserve` names a port
with its node) and `tbd` placeholders by export name or description in every scope, lights them in the open scope and jumps to one
with Enter or a click. It never opens a browser. The map remembers moved islands per browser, under the world's id
and by node id, so a regenerated map keeps them and two projects' maps never share them.

Loading never runs a world file. The CLI's pinned checker parses `nuhokai/` and resolves every name to its
declaration, through imports, re-exports and aliases, and the format's calls are read as data, so import cycles never
matter and nothing is installed or executed. The loader is the one judge of whether a world file is data: every
statement and value in it, used or not, must be readable, and anything else (a call to another function, a value
imported from a package, a statement block in `uses`, a top-level statement) is one load error at its file and line. It needs no `nuhokai/tsconfig.json`: it opens a project of its own with exactly the world files.

`tree` prints the node hierarchy, one line per node: `path | source | what Why: why`, e.g.
`Check/ (5) | src/check/** | `nuhokai check`: reports every place … Why: So a person, agent or CI step …` Every line carries the node's full hierarchy path
(names joined by `/`, as `check` names nodes), so it still makes sense after `grep` and can be passed back as is:
`nuhokai tree Check -L 2` starts from Check and prints two levels below it. `-L`/`--level` defaults to 1, and `0` prints
everything; a dome cut off by the level shows `/ (<n>)` and its child count. Entities print among their siblings, after
the nodes, marked: `◆ Shop/Order | src/orders/order.ts | A customer's order.` Sources print from the current directory,
like every other path, and the whole what and why stay on the line (`Why:` is left out for an external without one). Like `map`, `tree` does not run `check`. A path that
names no node exits 2 with the closest match (``did you mean `nuhokai tree Check/SpecCheck`?``, a command to run as printed) or the `tree` command listing where it
went wrong.

`review` lets the user's own coding agent review one leaf's code against its spec, in two steps that keep no state
and call no model. `nuhokai review Tree/PrintTree` prints a prompt for the agent: the node's spec items, its files,
what it may use (an entity whose data port it uses with its fields), and the JSON to answer with. An entity is
reviewed on its own by its path, `nuhokai review Shop/Order`: its code against its what, why and fields. The agent pipes that JSON to `nuhokai review --submit`, which validates
it and prints each finding as `check` does, then the summary. A deprecated node stays reviewable: the prompt names its
note (its own, or that of a dome around it) and marks each deprecated dependency, and `--submit` adds one warning that
the reviewed node is deprecated. It exits 0 when the review passes (warnings allowed), 1
on an `against-spec` finding or when the world does not load, and 2 for an invalid submission, a node that cannot be
reviewed or a misused flag; `nuhokai review --help` has the details. It is a dev-loop tool, not a CI gate, since
nothing proves a review ran.

`init` exists so an editor's built-in TypeScript can resolve `@nuhokai/world` and use the
world's strict options without the repo installing TypeScript. The CLI does not ship a language server.

## Distribution

TypeScript on Bun: `bun build src/bin.ts --target=bun` for a runnable bundle, and `bun build --compile` for the
release binaries, built natively for three targets: macOS arm64, Linux x86_64 and Linux arm64 (macOS x86_64 can join
the matrix later). The checker (tsgo) ships as a matching per-platform sidecar from the repo's pinned TypeScript; it
reads worlds for every command and type-checks them for `check`. The `@nuhokai/world` `.d.ts` is embedded. Users need
no Node, Bun or TypeScript.

Each release archive, `nuhokai-v<version>-<target>.tar.gz`, holds:

```text
nuhokai-v<version>-<target>/
  nuhokai           the compiled CLI
  tsgo/             tsgo, its lib.*.d.ts and Microsoft's detached signature, LICENSE and NOTICE
  LICENSE
```

Only this package is versioned. To release, set `version` in `package.json`, merge, then push the matching tag (`git tag
v0.1.0 && git push origin v0.1.0`). `.github/workflows/release.yml` runs CI, fails if the tagged commit is not on `main`
or the tag is not `v<version>`, builds and smoke-tests each target on its own runner (`init`, `map` and a dangling ref
reported by the bundled tsgo, in an empty directory with no Node on the PATH), then attests their build provenance and
publishes a GitHub Release with the archives, `SHA256SUMS` and generated notes. Verify a download with `gh attestation
verify <archive> -R maxdollinger/nuhokai`. A tag with a `-` (`v0.2.0-rc.1`) publishes a pre-release.

## Development

```sh
bun run embed        # regenerate src/toolchain/world-types.gen.ts and map-assets.gen.ts
bun run build        # embed, then bundle dist/bin.js
bun run typecheck
bun test             # fails if an embedded asset is stale
bun scripts/package-release.ts                  # compile this machine's target into dist/release/
scripts/smoke-release.sh dist/release/<archive>   # the release's smoke test against that archive
```

## License

[Apache License 2.0](LICENSE).
