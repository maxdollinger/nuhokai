import { node } from "../src/index.ts";
import { notifyCustomer } from "./holes.ts";
import { OrderLine } from "./order.ts";
import { Orders } from "./orders.ts";
import { Postgres } from "./postgres.ts";

export const Stock = node({
  id: "01a16dd2-bc2d-708e-89cb-3a9da2e0550d",
  what: "Counts what is on the shelf and holds stock for placed orders.",
  why: "So Orders never oversells. Knows nothing of prices or orders themselves.",
  source: [],
  ports: {
    reserve: {
      kind: "call",
      purpose: "Reserve items for an order",
      input: ["order id and its", OrderLine, "list"],
      errors: ["short"],
    },
  },
}).edges({
  // Orders and Stock use each other (A <-> B cycle); no annotation needed.
  uses: () => [Orders.cancelled, Postgres.query, notifyCustomer],
});
