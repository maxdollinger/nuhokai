import { mkdirSync, writeFileSync } from "node:fs";
import { nameInWorld, WORLD_EXAMPLE, WORLD_INDEX } from "../shared/world-path.ts";

/** The world entry point under the world id `id`: the loader's only entry, listing the one example node. */
export function worldIndexSource(id: string): string {
  return `import { defineWorld } from "@nuhokai/world";
import { Example, Greeting } from "./example.ts";

/** The world: the loader's only entry point, listing every top-level node and entity under the world's own id. */
export default defineWorld({
  id: "${id}",
  name: "TODO: the world's name",
  // The code the world covers, e.g. ["src/**"]; every node's source lies under it.
  source: [],
  children: [Example, Greeting],
});
`;
}

/** One node and one entity in their own file: an own port passing the entity, a typed hole and a uses edge to it. */
export const EXAMPLE_TEMPLATE = `import { entity, node, tbd } from "@nuhokai/world";

/**
 * A typed hole: a port that is not designed yet. Declare holes at module level
 * and export them, so find-references lists every dependent.
 */
export const later = tbd.call({ description: "Describe what this node has to do" });

/**
 * An entity: data, listed in children like a node. Its fields are prose and may
 * name other entities; ports name it in their shapes, and a node that works with
 * it directly uses its one port: uses: () => [Greeting.data].
 */
export const Greeting = entity({
  id: "01a17290-3f10-7c54-8e51-0b63d9f2a7c5",
  what: "What the example says to someone: the words, and who they are for.",
  why: "Only an example to copy from: replace it with the first real data object.",
  source: [],
}).fields(() => ({
  to: "the name greeted",
  text: "the words said",
}));

/**
 * The example node: copy its shape, then replace it with the first real node.
 * It shows the two steps, an own port and a lazy uses edge to the hole above.
 */
export const Example = node({
  id: "01a17290-3f10-7c54-8e51-0b63d9f2a7c4",
  what: "Greets whoever calls it by name.",
  why: "Only an example to copy from: replace it with the first real node.",
  source: [],
  ports: {
    greet: {
      kind: "call",
      purpose: "Say hello",
      input: "a name",
      output: Greeting,
    },
  },
}).edges({
  uses: () => [later],
});
`;

/** Lay down the authored example world inside an existing directory, under a fresh world id. */
export function writeExampleWorld(dir: string): string[] {
  mkdirSync(nameInWorld(dir), { recursive: true });
  writeFileSync(nameInWorld(dir, WORLD_INDEX), worldIndexSource(Bun.randomUUIDv7()));
  writeFileSync(nameInWorld(dir, WORLD_EXAMPLE), EXAMPLE_TEMPLATE);
  return [WORLD_INDEX, WORLD_EXAMPLE];
}
