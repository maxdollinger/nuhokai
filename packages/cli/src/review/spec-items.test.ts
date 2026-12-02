import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { writeCliFiles } from "../init/cli-files.ts";
import { type LoadedWorld, loadWorld } from "../load/load-world.ts";
import { entityItems, find, list, type SpecItem, targets } from "./spec-items.ts";
import { at, lineIn } from "./test-world.ts";

let shop: LoadedWorld;
let temp = "";

const SHOP = `import { node } from "@nuhokai/world";
export const Store = node({
  id: "store",
  what: "A place to keep things.",
  why: "So orders and stock are kept alike.",
  source: [],
  abstract: true,
  ports: { keep: { kind: "call", purpose: "Keep one thing" } },
  requirements: [{ id: "R1", text: "Keeps what it is given." }, { id: "R2", text: "Gives it back." }],
  testCases: [{ text: "Keep a box → it is kept.", demonstrates: ["R1"] }],
}).edges({});
export const Orders = node({
  id: "orders",
  what: "Owns orders.",
  why: "So orders have one owner.",
  source: ["src/orders.ts"],
  ports: { place: { kind: "event", purpose: "An order was placed", payload: "the order" } },
  requirements: [
    { id: "R1", text: "Places orders." },
    { id: "R2", text: "Never loses one." },
    { id: "C1", kind: "constraint", text: "No network." },
  ],
  testCases: [{ text: "Place one → placed.", demonstrates: ["R1"] }],
  decisions: [
    {
      decision: "Orders own their ids.",
      why: "One source of truth.",
      rejected: [{ option: "A shared id service", why: "One more hop." }],
    },
  ],
}).edges({ implements: () => [Store], uses: () => [Stock.reserve, Lost.run, Stock.count] });
export const Stock = node({
  id: "stock",
  what: "Counts stock.",
  external: true,
  source: [],
  ports: { reserve: { kind: "call", purpose: "Reserve" }, count: { kind: "call", purpose: "Count" } },
}).edges({});
export const Lost = node({
  id: "lost",
  what: "Listed nowhere.",
  why: "To be used, never listed.",
  source: [],
  ports: { run: { kind: "call", purpose: "Run" } },
}).edges({});
`;

beforeAll(async () => {
  temp = mkdtempSync(join(tmpdir(), "nuhokai-spec-items-"));
  mkdirSync(join(temp, "nuhokai"));
  writeFileSync(
    join(temp, "nuhokai/index.ts"),
    `import { defineWorld } from "@nuhokai/world";
import { Orders, Stock, Store } from "./shop.ts";
export default defineWorld({ id: "w", name: "w", source: [], children: [Store, Stock, Orders] });
`,
  );
  writeFileSync(join(temp, "nuhokai/shop.ts"), SHOP);
  writeCliFiles(temp);
  shop = await loadWorld(temp);
});

afterAll(() => {
  if (temp) rmSync(temp, { recursive: true, force: true });
});

test("R1: a node without a why, an external, has a what item and no why item", () => {
  const items = list(shop, at(shop, "Stock"));
  expect(items.map((item) => item.ref)).toEqual(["what", "ports.reserve", "ports.count"]);
});

test("R1, R2, R3, R6: items by reference in spec order, each at its line; details below their item; a contract's items prefixed by its name", () => {
  const items = list(shop, at(shop, "Orders"));
  expect(items.map((item) => item.ref)).toEqual([
    "what",
    "why",
    "ports.place",
    "requirements[R1]",
    "requirements[R2]",
    "requirements[C1]",
    "edges.uses[Stock]",
    "edges.uses[Lost]",
    "testCases[0]",
    "decisions[0]",
    "Store.ports.keep",
    "Store.requirements[R1]",
    "Store.requirements[R2]",
    "Store.testCases[0]",
  ]);
  const file = join(temp, "nuhokai/shop.ts");
  expect(find(items, "requirements[R1]")).toMatchObject({ kind: "requirement", file, line: lineIn(file, "Places") });
  // One item per target, its ports merged, at the edge's first item; an orphan by its export name, never dropped.
  expect(find(items, "edges.uses[Stock]")).toMatchObject({ text: "uses Stock: reserve, count", line: 31 });
  expect(find(items, "edges.uses[Lost]")).toMatchObject({ text: "uses Lost: run", line: 31 });
  expect(find(items, "ports.place")?.details).toEqual(["payload: the order"]);
  expect(find(items, "ports.place.payload")).toBeUndefined();
  expect(find(items, "decisions[0]")).toMatchObject({
    text: "Orders own their ids. Why: One source of truth.",
    details: ["rejected: A shared id service Why not: One more hop."],
  });
  expect(find(items, "decisions[0].rejected[0]")).toBeUndefined();
  expect(find(items, "Store.requirements[R1]")).toMatchObject({ file, line: 9, contract: "Store" });
  expect(find(items, "Store.testCases[0]")).toMatchObject({ line: 10, contract: "Store" });
  expect(find(items, "what")).toMatchObject({
    kind: "what",
    text: "Owns orders.",
    file,
    line: lineIn(file, "Owns orders."),
  });
  expect(find(items, "why")).toMatchObject({ kind: "why", text: "So orders have one owner.", file });
  expect(find(items, "Store.what")).toBeUndefined();
  expect(find(items, "Store.why")).toBeUndefined();
});

test("R4: a requirement of the node's own no test case demonstrates is marked untested; a constraint or a contract's never is", () => {
  const items = list(shop, at(shop, "Orders"));
  expect(find(items, "requirements[R1]")?.untested).toBeUndefined();
  expect(find(items, "requirements[R2]")?.untested).toBe(true);
  expect(find(items, "requirements[C1]")).toMatchObject({ kind: "constraint" });
  expect(find(items, "requirements[C1]")?.untested).toBeUndefined();
  expect(find(items, "Store.requirements[R2]")?.untested).toBeUndefined();
});

test("R5: find is exact, case-sensitive, and takes a reference as the prompt prints it; the same node, the same items", () => {
  const listed = list(shop, at(shop, "Orders"));
  expect(find(listed, "Store.requirements[R1]")?.contract).toBe("Store");
  expect(find(listed, "requirements[r1]")).toBeUndefined();
  expect(list(shop, at(shop, "Orders"))).toEqual(listed);
  const items: SpecItem[] = [{ ref: "requirements[R  1]", kind: "requirement", text: "t", file: "nuhokai/a.ts" }];
  expect(find(items, "requirements[R 1]")?.ref).toBe("requirements[R  1]");
  expect(find(items, "requirements[R  1]")).toBeUndefined();
});

test("R7: a target whose use meets a deprecation carries it, by the node carrying the note; an orphan or a plain target none", async () => {
  const root = mkdtempSync(join(tmpdir(), "nuhokai-spec-items-"));
  try {
    mkdirSync(join(root, "nuhokai"));
    writeFileSync(
      join(root, "nuhokai/index.ts"),
      `import { defineWorld, node } from "@nuhokai/world";
export const Inner = node({ id: "inner", what: "i", why: "i", deprecated: " use Outer.run ", source: [], ports: { run: { kind: "call", purpose: "r" } } }).edges({});
export const Box = node({ id: "box", what: "b", why: "b", source: [], children: [Inner], ports: { run: Inner.run } }).edges({});
export const Plain = node({ id: "plain", what: "p", why: "p", source: [], ports: { go: { kind: "call", purpose: "g" } } }).edges({});
export const Lost = node({ id: "lost", what: "l", why: "l", deprecated: "gone", source: [], ports: { run: { kind: "call", purpose: "r" } } }).edges({});
export const User = node({ id: "user", what: "u", why: "u", source: [] }).edges({ uses: () => [Box.run, Plain.go, Lost.run] });
export default defineWorld({ id: "w", name: "w", source: [], children: [Box, Plain, User] });
`,
    );
    writeCliFiles(root);
    const world = await loadWorld(root);
    expect(targets(world, at(world, "User")).map(({ name, deprecated }) => ({ name, deprecated }))).toEqual([
      { name: "Box", deprecated: [{ by: "Box/Inner", note: "use Outer.run" }] },
      { name: "Plain", deprecated: undefined },
      { name: "Lost", deprecated: undefined },
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("R8: shapes name entities with their path and what; an entity's items are its what, why and fields", async () => {
  const dir = mkdtempSync(join(tmpdir(), "nuhokai-spec-items-entities-"));
  try {
    mkdirSync(join(dir, "nuhokai"));
    writeCliFiles(dir);
    writeFileSync(
      join(dir, "nuhokai/index.ts"),
      `import { defineWorld } from "@nuhokai/world";
import { Line, Order, Orders } from "./orders.ts";
export default defineWorld({ id: "w", name: "w", source: [], children: [Line, Order, Orders] });
`,
    );
    writeFileSync(
      join(dir, "nuhokai/orders.ts"),
      `import { entity, node } from "@nuhokai/world";
export const Line = entity({ id: "line", what: "One line.", why: "w", source: [] }).fields(() => ({}));
export const Order = entity({ id: "order", what: "An order.", why: "So it is one.", source: [] }).fields(() => ({
  lines: ["one or more", Line],
}));
export const Orders = node({ id: "orders", what: "o", why: "o", source: [], ports: { place: { kind: "call", purpose: "p", input: [Line, "s"], output: Order } } }).edges({});
`,
    );
    const world = await loadWorld(dir);
    const [, , place] = list(world, 0);
    expect(place?.details).toEqual(["input: Line (Line: One line.) s", "output: Order (Order: An order.)"]);
    expect(entityItems(world, 1).map((item) => [item.ref, item.kind, item.text, item.line])).toEqual([
      ["what", "what", "An order.", 3],
      ["why", "why", "So it is one.", 3],
      ["fields.lines", "field", "one or more Line (Line: One line.)", 4],
    ]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
