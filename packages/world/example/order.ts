import { entity } from "../src/index.ts";
import { Buyer } from "./buyer.ts";

/** Entities: data in the tree. Order and OrderLine reference each other in one file, without annotations. */
export const Order = entity({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff2",
  what: "A customer's order: its lines and where it stands from checkout to delivery.",
  why: "The one record of what was bought; stock and notifications refer to it, never copy it.",
  source: [],
}).fields(() => ({
  id: "stable, assigned at placement",
  buyer: Buyer,
  lines: ["one or more", OrderLine],
  state: "placed, cancelled or delivered",
}));

export const OrderLine = entity({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff3",
  what: "One product and its quantity in an order.",
  why: "So each line is reserved on its own.",
  source: [],
}).fields(() => ({ order: Order, product: "product id", quantity: "positive integer" }));
