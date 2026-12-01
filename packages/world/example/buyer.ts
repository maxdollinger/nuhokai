import { entity } from "../src/index.ts";

/** A top-level entity: every node may name it. */
export const Buyer = entity({
  id: "01a16dd2-bc20-732c-ae7b-02362b8baff4",
  what: "Someone who buys: how to reach them.",
  why: "Orders and notifications name the same buyer.",
  source: [],
}).fields(() => ({ id: "stable", email: "where notifications go" }));
