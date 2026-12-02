import type { EntityDef, EntityDraft, EntityId } from "./types.ts";

/**
 * Declares an entity: a component that is data. Export the result; the export name is the entity's display name.
 * List it in the `children` of a dome or of the world, like a node; a node holding one is a dome.
 *
 * ```ts
 * export const Order = entity({
 *   id: "01a16dd2-bc14-752c-b0df-585621a330ad",
 *   what: "A customer's order: lines, totals and where it stands.",
 *   why: "The one record of what was bought; others refer to it, never copy it.",
 *   source: ["src/orders/order.ts"],
 * }).fields(() => ({
 *   customer: Customer,
 *   lines: ["one or more", OrderLine],
 *   total: "gross, in the order's currency",
 * }));
 * ```
 *
 * Ports name it in their shapes (`input: [Order, "without id"]`); a node that works with it directly uses its one
 * port, `uses: () => [Order.data]`. Declared only: world files are read by tools, never run. `entity` takes the
 * static fields and infers the handle's type; `.fields()` takes the fields lazily and is not generic, so entities may
 * reference each other in cycles without annotations.
 */
export declare function entity<const Id extends EntityId = EntityId>(def: EntityDef<Id>): EntityDraft<Id>;
