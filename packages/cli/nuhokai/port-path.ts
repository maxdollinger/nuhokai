import { node } from "@nuhokai/world";

/** Where a use of a port leads. Pure. */
export const PortPath = node({
  id: "01a233ce-e9eb-7603-90ca-98bebf75ad5e",
  what: "Own where a use of a node's port leads: down dome ports' delegates and to the contract an inherited port comes from, ending at the node declaring it or, for a data port, at its entity.",
  why: "Deprecation, check's visibility rule and review's dependencies all follow a port to what is behind it; one walk keeps them agreeing. The map's scene.js walks the same steps the other way. Pure: no I/O, never loads.",
  source: ["src/shared/port-path.ts"],
  ports: {
    leadOf: {
      kind: "call",
      purpose: "Tell where a use of a port leads",
      input: "the loaded world, the used node, the port's name",
      output:
        "{ through: the nodes in order, entity?: where a data port ends, port?: the port as the used node has it }",
      errors: [],
    },
    portOf: {
      kind: "call",
      purpose: "Find a node's port by name",
      input: "the loaded world, a node, a port's name",
      output: "its own port, else one inherited from a contract it implements, else none",
      errors: [],
    },
  },
  requirements: [
    {
      id: "R1",
      text: "leadOf: through starts at the used node, then follows a dome port's delegate to the child handling it, or an inherited port to its contract, until a node declares the port itself; a dome's data port ends at its entity child. A port neither declared nor inherited ends at the node; a delegate cycle in an unchecked world ends where it repeats.",
    },
    { id: "C1", kind: "constraint", text: "No filesystem access, load or printing." },
  ],
  testCases: [
    {
      text: "Box's run leads through Middle to deprecated Inner and keep to contract Store (Deprecation's case); a node using Model.greetings is led to Model/Greeting; Shop.orders leads to Order, which check lets its users name.",
      demonstrates: ["R1"],
    },
  ],
}).edges({});
