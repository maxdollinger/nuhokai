import { node } from "../src/index.ts";
import { AuditLog } from "./audit-log.ts";
import { notifyCustomer } from "./holes.ts";
import { Order, OrderLine } from "./order.ts";
import { Stock } from "./stock.ts";

export const Orders = node({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff1",
  what: "Takes an order from checkout to delivery and tells others when one is cancelled.",
  why: "So the order lifecycle has one owner. Reserves stock through Stock; does not know how stock is counted.",
  source: [],
  ports: {
    place: {
      kind: "call",
      purpose: "Place an order",
      input: ["cart lines of", OrderLine],
      output: Order,
      errors: ["out of stock"],
    },
    cancelled: { kind: "event", purpose: "An order was cancelled", payload: Order },
  },
  implements: () => [AuditLog],
}).edges({
  // Orders keeps orders itself: it works with Order and OrderLine directly through their data ports.
  uses: () => [Order.data, OrderLine.data, Stock.reserve, notifyCustomer],
});
