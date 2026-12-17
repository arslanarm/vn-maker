import type { Node } from "@xyflow/react";

/**
 * Rebuilt map nodes keep the sizes React Flow has already measured. A node handed over without
 * `measured` loses its handles until it is measured again, and an update that arrives in the middle
 * (a drag right after Undo) can drop that measurement for good, so its edges are never drawn.
 */
export function keepMeasured<T extends Node>(next: T[], current: T[]): T[] {
  const sizes = new Map(current.map((node) => [node.id, node.measured]));
  return next.map((node) => {
    const measured = sizes.get(node.id);
    return measured ? { ...node, measured } : node;
  });
}
