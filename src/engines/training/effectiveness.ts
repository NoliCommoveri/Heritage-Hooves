// Slice 0027 §2.5 (decision 6): the small per-programme effectiveness roll. Pure, no database
// access (CLAUDE.md §5.1), and seeded through the shared RNG (CLAUDE.md §5.2) rather than
// Math.random() - the roll is reproducible from training_programmes.rng_seed alone.

import { deriveSeed, makeRng } from '../../lib/rng';

/**
 * A uniform draw in [1 - spread, 1 + spread), derived from the programme's own stored seed via the
 * 'effectiveness' label (CLAUDE.md §5.2's "derive sub-seeds deterministically"). Called once, at
 * POST /horses/:id/train?action=start, and never re-rolled for that one enrolment (§2.5: "not an
 * average across its training history, and not fixed for the horse's lifetime" - it is fixed for
 * the life of THIS programme, and horse_training.effectiveness is overwritten with a fresh roll the
 * next time a programme in this track completes).
 */
export function rollEffectiveness(rngSeed: number, spread: number): number {
  const rng = makeRng(deriveSeed(rngSeed, 'effectiveness'));
  return 1 - spread + rng.next() * (2 * spread);
}
