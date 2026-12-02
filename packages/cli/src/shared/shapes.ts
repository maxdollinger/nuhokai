/**
 * Shapes as the loaded world holds them (the node spec's `Shape`): which entities a shape or a port names, and a
 * shape in words. The one answer load, check and review share; the map's scene.js mirrors it, as it cannot import.
 * Pure. An unchecked world may hold anything in a shape: what is no shape names nothing and has no words.
 */
import type { Port } from "@nuhokai/world/node-spec";

/** A port's fields that hold shapes; `errors` holds a list of them. */
export const SHAPE_KEYS = ["input", "output", "errors", "payload"] as const;

/** The entity ids a shape names, each once, in order (Shapes R1). */
export function entityIdsIn(shape: unknown): string[] {
  const ids: string[] = [];
  for (const part of Array.isArray(shape) ? shape : []) {
    const id: unknown = part !== null && typeof part === "object" ? (part as { entity?: unknown }).entity : undefined;
    if (typeof id === "string" && !ids.includes(id)) ids.push(id);
  }
  return ids;
}

/** The shapes of a port, in SHAPE_KEYS order, each error its own; none for a port that is none. */
export function shapesOf(port: Port | undefined): unknown[] {
  if (!port) return [];
  const fields = port as unknown as Record<string, unknown>;
  return SHAPE_KEYS.flatMap((key) =>
    key === "errors" ? (Array.isArray(fields.errors) ? fields.errors : []) : [fields[key]],
  );
}

/** The entity ids a port's shapes name, each once, in order (Shapes R1). */
export function entityIdsOfPort(port: Port | undefined): string[] {
  return [...new Set(shapesOf(port).flatMap(entityIdsIn))];
}

/**
 * A shape in words (Shapes R2): prose as written, each entity as `wordFor` words its id, parts joined by single
 * spaces: `["one or more", { entity }]` → `one or more OrderLine`. What is no shape is the empty string.
 */
export function shapeWords(shape: unknown, wordFor: (id: string) => string): string {
  if (typeof shape === "string") return shape;
  return (Array.isArray(shape) ? shape : [])
    .map((part: unknown) => {
      if (typeof part === "string") return part;
      const id: unknown = part !== null && typeof part === "object" ? (part as { entity?: unknown }).entity : undefined;
      return wordFor(String(id));
    })
    .join(" ");
}
