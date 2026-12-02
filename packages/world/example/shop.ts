import { inherited, node } from "../src/index.ts";
import { AuditLog } from "./audit-log.ts";
import { Order, OrderLine } from "./order.ts";
import { Orders } from "./orders.ts";
import { Stock } from "./stock.ts";

/**
 * A dome: it has no behavior of its own, just two children and the ports they
 * expose. The child names in `children` are what `ports` references.
 */
export const Shop = node({
  id: "01a16dd2-bc14-752c-b0df-585621a330ab",
  what: "The shop backend: takes orders and manages stock for customers.",
  why: "One boundary around everything a customer interacts with.",
  source: [],
  children: [Orders, Stock, Order, OrderLine],
  ports: {
    placeOrder: Orders.place,
    orderHistory: inherited(Orders, AuditLog.history),
    // Order is private to Shop; exposing its data port makes it public.
    orders: Order.data,
  },
}).edges({});
