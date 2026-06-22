// Pure reference-check for exercise removal safety (spec §7.1). Removing a device
// exercise still referenced by any block (seed or device) should warn and list the
// affected blocks; the reference then becomes a clearly-marked "missing" placeholder
// in the block editor rather than silently breaking the run.

import type { Block } from "../domain/types.ts";

/**
 * Every block (any source) that references `exerciseId` in at least one item.
 * Each block appears at most once even if it references the exercise repeatedly.
 * Order follows the input list.
 */
export function blocksReferencing(exerciseId: string, blocks: readonly Block[]): Block[] {
  return blocks.filter((block) => block.items.some((item) => item.exerciseId === exerciseId));
}
