// A breed's ability floor/ceiling window - breeds.ability_ranges, the unidirectional counterpart to
// breeds.ideal_vector. Slice 0029 §2.2/§2.5. Pure, no database access (CLAUDE.md §5.1) - the caller
// reads the breed row and hands the JSON here.
//
// Replaces breeds.ability_bias (migrations 0141/0142, zeroed by migration 0192) entirely - a
// probability nudge and a hard bound are two answers to the same question, and the bound is the
// better one (§2.2).

import { ABILITY_TRAITS } from '../conformation/traits';
import type { TraitCode } from '../genetics/polygenic';
import { TYPE_GENE_RUNG_BASE, TYPE_GENE_RUNG_STEP } from '../genetics/loci';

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

/**
 * /admin/breeds' ability_ranges editor (§9, "no admin editor... not yet built") is a raw JSON
 * textarea, the CLAUDE.md §13 "a JSON blob edited directly is sufficient" precedent - there is no
 * form-field editor for breeds.ideal_vector either. This is that textarea's server-side check
 * before the operator's edit is allowed to reach the database: well-formed JSON, every named
 * trait's floor and ceiling on the rung ladder (§2.2, value ≡ TYPE_GENE_RUNG_BASE mod
 * TYPE_GENE_RUNG_STEP), and floor strictly less than ceiling. Returns the parsed windows so the
 * caller does not have to parse twice.
 */
export function validateAbilityRangesJson(json: string): { ok: true; ranges: AbilityRanges } | { ok: false; error: string } {
  let parsed: StoredAbilityRanges;
  try {
    parsed = JSON.parse(json) as StoredAbilityRanges;
  } catch {
    return { ok: false, error: 'not valid JSON' };
  }
  if (typeof parsed !== 'object' || parsed === null || typeof parsed.traits !== 'object' || parsed.traits === null) {
    return { ok: false, error: 'must be an object with a "traits" object' };
  }
  const ranges: AbilityRanges = {};
  for (const trait of ABILITY_TRAITS) {
    const w = parsed.traits[trait];
    if (w === undefined) continue;
    if (typeof w.floor !== 'number' || typeof w.ceiling !== 'number') {
      return { ok: false, error: `${trait}: floor and ceiling must both be numbers` };
    }
    if ((w.floor - TYPE_GENE_RUNG_BASE) % TYPE_GENE_RUNG_STEP !== 0 || (w.ceiling - TYPE_GENE_RUNG_BASE) % TYPE_GENE_RUNG_STEP !== 0) {
      return { ok: false, error: `${trait}: floor and ceiling must both sit on the rung ladder (2, 6, 10, ... 98)` };
    }
    if (w.floor >= w.ceiling) {
      return { ok: false, error: `${trait}: floor must be strictly less than ceiling` };
    }
    ranges[trait] = { floor: w.floor, ceiling: w.ceiling };
  }
  return { ok: true, ranges };
}
