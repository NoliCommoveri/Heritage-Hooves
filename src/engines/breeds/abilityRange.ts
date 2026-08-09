// A breed's ability floor/ceiling window - breeds.ability_ranges, the unidirectional counterpart to
// breeds.ideal_vector. Slice 0029 §2.2/§2.5. Pure, no database access (CLAUDE.md §5.1) - the caller
// reads the breed row and hands the JSON here.
//
// Replaces breeds.ability_bias (migrations 0141/0142, zeroed by migration 0192) entirely - a
// probability nudge and a hard bound are two answers to the same question, and the bound is the
// better one (§2.2).

import { ABILITY_TRAITS } from '../conformation/traits';
import type { TraitCode } from '../genetics/polygenic';

export interface AbilityWindow {
  floor: number;
  ceiling: number;
}

/** Only ever populated for ability traits - a Partial because a breed with no ability_ranges at all
 * is represented as breeds.ability_ranges being null, not as an empty object (the same convention
 * IdealVector uses for conformation). */
export type AbilityRanges = Partial<Record<TraitCode, AbilityWindow>>;

interface StoredAbilityRanges {
  v: number;
  traits: Record<string, { floor: number; ceiling: number }>;
}

/**
 * Reads breeds.ability_ranges. Null (no window decided for this breed) returns {} - every consumer
 * must treat that as "no clamp, no ratchet-eligible traits, generation proceeds unclamped", exactly
 * the "still generates, not judged" fallback slice 0028 §7 test 11 established for conformation (§7
 * test 8 here). Filters to ABILITY_TRAITS and to entries actually shaped like a window, the same
 * defensive parse parseAbilityBias uses - a bad key in an operator-edited JSON blob should not break
 * horse generation.
 */
export function parseAbilityRanges(json: string | null): AbilityRanges {
  if (json === null) return {};
  const parsed = JSON.parse(json) as StoredAbilityRanges;
  const out: AbilityRanges = {};
  for (const trait of ABILITY_TRAITS) {
    const w = parsed.traits[trait];
    if (w && typeof w.floor === 'number' && typeof w.ceiling === 'number') {
      out[trait] = { floor: w.floor, ceiling: w.ceiling };
    }
  }
  return out;
}

/** One trait's window, or null if this breed has none (no ability_ranges at all, or this trait
 * missing from it - a breed can in principle have a window for some traits and not others, even
 * though every seeded breed today has all five). */
export function windowFor(ranges: AbilityRanges, trait: TraitCode): AbilityWindow | null {
  return ranges[trait] ?? null;
}

/**
 * §2.5: the breed's own top three traits by ceiling, tie-broken by ABILITY_TRAITS' own order -
 * stable and RNG-free, since this defines what a breed can ever improve at, forever. A per-horse
 * draw would let two horses of one breed have different ratchet-eligible traits, which the operator
 * explicitly ruled out (§2.5: "That tie-break must be stable and RNG-free").
 *
 * Returns fewer than three only when the breed has fewer than three traits in its window at all (a
 * breed with a null or partial ability_ranges) - never pads or invents a trait with no window.
 */
export function ratchetEligibleTraits(ranges: AbilityRanges): TraitCode[] {
  const present = ABILITY_TRAITS.filter((t) => ranges[t] !== undefined);
  const sorted = [...present].sort((a, b) => {
    const diff = ranges[b]!.ceiling - ranges[a]!.ceiling;
    if (diff !== 0) return diff;
    return ABILITY_TRAITS.indexOf(a) - ABILITY_TRAITS.indexOf(b);
  });
  return sorted.slice(0, 3);
}
