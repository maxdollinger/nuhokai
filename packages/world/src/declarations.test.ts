import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// What the CLI will ship is a `.d.ts` of this package. This proves that
// declarations emit from `src`, that they are self-contained (no non-relative
// imports), and that a world type-checked against them alone still
// gets the brand, flag, id, child and cycle behaviour (declaration emit erases the types
// of `#private` members, which must not weaken the brands).

const tsc = join(import.meta.dir, "../../../node_modules/.bin/tsc");
const base = join(import.meta.dir, "../tsconfig.json");

function run(project: string) {
  const result = Bun.spawnSync([tsc, "-p", project, "--pretty", "false"]);
  return { code: result.exitCode, output: `${result.stdout}${result.stderr}` };
}

const consumer = {
  "a.ts": `
import { entity, inherited, node } from "../dts/index.ts";
import { B, C, Contract, Line } from "./b.ts";
// An entity cycle across files: Order names Line in b.ts, which names Order back.
export const Order = entity({ id: "01a16dd2-bc70-7000-8000-000000000010", what: "o", why: "o", source: [] }).fields(() => ({ lines: ["one or more", Line] }));
export const Data = node({
  id: "01a16dd2-bc70-7000-8000-000000000012", what: "d", why: "d", source: [],
  children: [Order, Line],
  ports: { orders: Order.data },
}).edges({});
export const U = node({
  id: "01a16dd2-bc70-7000-8000-000000000013", what: "u", why: "u", source: [],
  ports: { p: { kind: "call", purpose: "p", input: [Order, "x"], output: Line } },
}).edges({ uses: () => [Order.data, Data.orders] });
// @ts-expect-error an entity draft is not an entity
export const V = node({ id: "01a16dd2-bc70-7000-8000-000000000014", what: "v", why: "v", source: [], children: [entity({ id: "x", what: "x", why: "x", source: [] })] }).edges({});
// @ts-expect-error a node is not a shape
export const W = node({ id: "01a16dd2-bc70-7000-8000-000000000015", what: "w", why: "w", source: [], ports: { p: { kind: "event", purpose: "p", payload: B } } }).edges({});
export const A = node({
  id: "01a16dd2-bc70-7000-8000-000000000001", what: "a", why: "a", source: [],
  ports: { x: { kind: "call", purpose: "x" } },
  implements: () => [Contract],
}).edges({ uses: () => [B.y] });
// Children are in step one and import b.ts, which imports this file: no annotation needed.
export const Parent = node({
  id: "01a16dd2-bc70-7000-8000-00000000000a", what: "p", why: "p", source: [],
  children: [C],
  ports: { z: C.z },
}).edges({});
// @ts-expect-error typo
export const T = node({ id: "01a16dd2-bc70-7000-8000-000000000002", what: "t", why: "t", source: [] }).edges({ uses: () => [B.yy] });
// @ts-expect-error spread drops the brand
export const F = node({ id: "01a16dd2-bc70-7000-8000-000000000004", what: "f", why: "f", source: [] }).edges({ uses: () => [{ ...B.y, name: "z" }] });
export const I = node({ id: "01a16dd2-bc70-7000-8000-000000000005", what: "i", why: "i", source: [] }).edges({ uses: () => [inherited(A, Contract.c)] });
// @ts-expect-error B does not implement Contract
export const J = node({ id: "01a16dd2-bc70-7000-8000-000000000006", what: "j", why: "j", source: [] }).edges({ uses: () => [inherited(B, Contract.c)] });
`,
  "b.ts": `
import { entity, node } from "../dts/index.ts";
import { A, Order } from "./a.ts";
export const Line = entity({ id: "01a16dd2-bc70-7000-8000-000000000011", what: "l", why: "l", source: [] }).fields(() => ({ order: Order }));
export const Contract = node({ id: "01a16dd2-bc70-7000-8000-000000000007", abstract: true, what: "c", why: "c", source: [], ports: { c: { kind: "call", purpose: "c" } } }).edges({});
export const Ext = node({ id: "01a16dd2-bc70-7000-8000-000000000008", external: true, what: "e", why: "e", source: [] }).edges({});
export const B = node({ id: "01a16dd2-bc70-7000-8000-000000000009", what: "b", why: "b", source: [], ports: { y: { kind: "call", purpose: "y" } } }).edges({ uses: () => [A.x] });
export const C = node({ id: "01a16dd2-bc70-7000-8000-00000000000b", what: "c", why: "c", source: [], ports: { z: { kind: "call", purpose: "z" } } }).edges({});
`,
  "index.ts": `
import { defineWorld, node } from "../dts/index.ts";
import { A, Parent } from "./a.ts";
import { B, C, Contract, Ext } from "./b.ts";
export default defineWorld({ id: "01a16dd2-bc70-7000-8000-00000000000e", name: "w", source: [], children: [A, B, Contract, Ext, Parent] });
// @ts-expect-error a world needs an id
export const N = defineWorld({ name: "n", source: [], children: [A] });
// @ts-expect-error external child
export const Q = node({ id: "01a16dd2-bc70-7000-8000-00000000000c", what: "q", why: "q", source: [], children: [C, Ext] }).edges({});
// @ts-expect-error C is not a direct child
export const R = node({ id: "01a16dd2-bc70-7000-8000-00000000000d", what: "r", why: "r", source: [], children: [B], ports: { z: C.z } }).edges({});
// @ts-expect-error a string is not a node
export const S = defineWorld({ id: "s", name: "s", source: [], children: ["a"] });
`,
};

test("declarations emit self-contained and keep the brands", () => {
  const dir = mkdtempSync(join(tmpdir(), "world-dts-"));
  try {
    const emit = join(dir, "emit.json");
    writeFileSync(
      emit,
      JSON.stringify({
        extends: base,
        compilerOptions: {
          noEmit: false,
          declaration: true,
          emitDeclarationOnly: true,
          noEmitOnError: true,
          outDir: join(dir, "dts"),
          rootDir: import.meta.dir,
          types: [],
        },
        include: [],
        files: [join(import.meta.dir, "index.ts")],
      }),
    );
    expect(run(emit)).toEqual({ code: 0, output: "" });

    const files = readdirSync(join(dir, "dts"));
    expect(files).toContain("index.d.ts");
    const imports = files.flatMap((file) =>
      [...readFileSync(join(dir, "dts", file), "utf8").matchAll(/(?:from|import\()\s*"([^"]+)"/g)].map((m) => m[1]),
    );
    expect([...new Set(imports.filter((path) => !path?.startsWith("./")))]).toEqual([]);

    mkdirSync(join(dir, "consumer"));
    for (const [name, text] of Object.entries(consumer)) writeFileSync(join(dir, "consumer", name), text);
    const check = join(dir, "check.json");
    writeFileSync(
      check,
      JSON.stringify({
        extends: base,
        compilerOptions: { types: [] },
        include: [join(dir, "consumer")],
      }),
    );
    expect(run(check)).toEqual({ code: 0, output: "" });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
