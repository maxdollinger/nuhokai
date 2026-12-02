import { node } from "@nuhokai/world";

/** Shapes as the loaded world holds them: the entities they name, and their words. Pure. */
export const Shapes = node({
  id: "01a233ce-e9e3-7658-b389-3f38722a24c1",
  what: "Own what a shape says: the port fields holding shapes, the entities a shape or a port names, and a shape in words with each entity worded by the caller.",
  why: "Load, check and review read shapes alike, so they agree on what a port passes; the map's scene.js mirrors it, as the page cannot import. Pure: no I/O, never loads.",
  source: ["src/shared/shapes.ts"],
  ports: {
    shapeKeys: {
      kind: "call",
      purpose: "Name the port fields that hold shapes",
      output: "input, output, errors (a list of shapes), payload",
      errors: [],
    },
    shapesOf: {
      kind: "call",
      purpose: "List a port's shapes",
      input: "a port, as the loaded world holds it",
      output: "its shapes in shapeKeys order, each error its own",
      errors: [],
    },
    entityIdsIn: {
      kind: "call",
      purpose: "Tell which entities a shape names",
      input: "a shape, as the loaded world holds it",
      output: "entity ids, each once, in order",
      errors: [],
    },
    entityIdsOfPort: {
      kind: "call",
      purpose: "Tell which entities a port's shapes name",
      input: "a port",
      output: "entity ids, each once, in order",
      errors: [],
    },
    shapeWords: {
      kind: "call",
      purpose: "Word a shape",
      input: "a shape; how to word an entity id",
      output: "the prose and the worded entities, joined by single spaces",
      errors: [],
    },
  },
  requirements: [
    {
      id: "R1",
      text: "entityIdsIn: the ids of { entity } parts of a list, each once, in order; a string or anything that is no list names none. entityIdsOfPort: those of input, output, each error and payload, each once.",
    },
    {
      id: "R2",
      text: "shapeWords: a string as written; a list's parts joined by single spaces, prose as written and each entity as the caller words its id; anything else the empty string.",
    },
    {
      id: "R3",
      text: "scene.js's shapeText and entitiesNamedBy give the same answers as shapeWords and entityIdsOfPort, on every port and field of the example world.",
    },
    { id: "C1", kind: "constraint", text: "No filesystem access, load or printing." },
  ],
  testCases: [
    {
      text: "Example world: every port's and field's entities and words, from scene.js and from Shapes, are equal; Orders.place's input is 'cart lines of OrderLine'.",
      demonstrates: ["R1", "R2", "R3"],
    },
  ],
}).edges({});
