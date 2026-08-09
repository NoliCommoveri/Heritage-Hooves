// The ability type genes: two Mendelian loci per ability trait, on the same 25-rung ladder
// conformation's type genes use, dealt from a breed's own window rather than a bidirectional target.
// Slice 0029 §2.1-§2.6, ratchet rule per "Addendum to Slice 0029 - the ratchet's allele-selection
// rule" (2026-08-08, supersedes §2.5's original worst-only wording). Pure, no database access
// (CLAUDE.md §5.1) - the ability counterpart of src/engines/conformation/typeGene.ts.
//
// Where this departs from conformation's type genes, and why (§2.1):
//   - Unidirectional (higher is better), not bidirectional - a breed's ability_ranges names a floor
//     and a ceiling, never a target.
//   - Two loci per trait, not one - with one locus, two homozygous parents produce zero-variance
//     foals and breeding becomes arithmetic. Two loci keeps a genuine positive-surprise foal
//     possible while still collapsing foal SD from ~11 points to ~3 (§2.1).
//   - Expression is the MEAN of all four alleles, not worse-of-pair - ability is invisible, so there
//     is no fault to see (conformationGeneticValue/model.ts is where the mean is actually taken;
//     this file only deals and ratchets the genotype).
//   - The ratchet aims at the breed's own CEILING, restricted to its top-three ratchet-eligible
//     traits (abilityRange.ts) - a breed's other two ability traits can never be improved by
//     breeding at all (§2.5's own "that is what makes a breed a breed here").

import type { Rng } from '../../lib/rng';
import { rungValue, alleleForRung, rungForAllele, nearestRung } from '../conformation/typeGene';
import { ABILITY_TRAITS } from '../conformation/traits';
import type { TraitCode } from '../genetics/polygenic';
import type { AllelePair } from '../genetics/genotype';
import type { AbilityRanges, AbilityWindow } from '../breeds/abilityRange';
import { ratchetEligibleTraits } from '../breeds/abilityRange';

/** slice 0029 §2.3: which two Mendelian loci (loci.ts) carry which ability trait's pair of genes,
 * canonical order [locus1, locus2]. */
export const ABILITY_LOCUS_CODES: Record<TraitCode, [string, string]> = {
  stamina: ['ST1', 'ST2'],
  jump_scope: ['JS1', 'JS2'],
  speed: ['SP1', 'SP2'],
  trainability: ['TR1', 'TR2'],
  agility: ['AG1', 'AG2'],
} as Record<TraitCode, [string, string]>;

/** §2.4: a pair-spec names FOUR bucket indices - one per allele across a trait's two loci - unlike
 * conformation's two. Order is [locus1.a, locus1.b, locus2.a, locus2.b]. */
export type AbilityPairSpec = [number, number, number, number];

/** §2.4's five pair-specs per band - the DEFAULT/seed shape (migration 0190 writes these into
 * config.values.quality_bands[band].ability_specs, the live tunable dealAbilityForBand actually
 * reads at call time). Kept here too, as the one place stated in code for the migration and its test
 * to read rather than re-type - the DEFAULT_PAIR_SPECS precedent (typeGene.ts). Identical for all
 * eight breeds by construction. */
export const DEFAULT_ABILITY_PAIR_SPECS: Record<'low' | 'mid' | 'high', AbilityPairSpec[]> = {
  low: [
    [0, 1, 1, 2],
    [1, 2, 2, 2],
    [2, 2, 3, 3],
    [2, 3, 3, 3],
    [3, 3, 3, 3],
  ],
  mid: [
    [0, 0, 0, 1],
    [0, 1, 1, 1],
    [1, 1, 2, 2],
    [1, 2, 2, 3],
    [2, 3, 3, 3],
  ],
  high: [
    [0, 0, 0, 0],
    [0, 0, 0, 1],
    [0, 0, 1, 1],
    [1, 1, 1, 2],
    [1, 2, 2, 3],
  ],
};

/** §2.4: buckets are three rungs each (not conformation's two - RUNGS_PER_BAND there), truncated at
 * the window's own height rather than a fixed REACH_RUNGS, since an ability window's height is a
 * property of the breed's data, not a structural constant. On the seeded ten-rung windows this
 * always yields four buckets: [0,2] [3,5] [6,8] [9,10] - matching §2.4's own worked example. */
export const ABILITY_RUNGS_PER_BAND = 3;

export function abilityAlleleBuckets(windowHeightRungs: number): [number, number][] {
  const buckets: [number, number][] = [];
  for (let lo = 0; lo <= windowHeightRungs; lo += ABILITY_RUNGS_PER_BAND) {
    buckets.push([lo, Math.min(windowHeightRungs, lo + ABILITY_RUNGS_PER_BAND - 1)]);
  }
  return buckets;
}

/** One ability trait's dealt genotype: two loci, each an ordinary AllelePair. */
export interface AbilityLociPair {
  locus1: AllelePair;
  locus2: AllelePair;
}

export type AbilityLociPairs = Partial<Record<TraitCode, AbilityLociPair>>;

function windowRungs(window: AbilityWindow): { ceilingRung: number; floorRung: number; heightRungs: number } {
  const ceilingRung = nearestRung(window.ceiling);
  const floorRung = nearestRung(window.floor);
  return { ceilingRung, floorRung, heightRungs: ceilingRung - floorRung };
}

/** A rung drawn at bucketIdx's distance BELOW the ceiling (never above it, never below the floor -
 * unidirectional, so there is no two-sided pick the way conformation's rungAtBucketDistance has). */
function rungAtBucketBelowCeiling(ceilingRung: number, floorRung: number, bucketIdx: number, heightRungs: number, rng: Rng): number {
  const buckets = abilityAlleleBuckets(heightRungs);
  const [lo, hi] = buckets[Math.min(bucketIdx, buckets.length - 1)];
  const dist = lo + rng.int(hi - lo + 1);
  return Math.max(floorRung, ceilingRung - dist);
}

function pairFromRungs(a: number, b: number): AllelePair {
  return a <= b ? [alleleForRung(a), alleleForRung(b)] : [alleleForRung(b), alleleForRung(a)];
}

/**
 * §2.4/§2.5: deals a founding horse's five ability trait pairs (two loci each) from a band's fixed
 * profile of pair-specs (`pairSpecs` - read by the caller from live
 * config.values.quality_bands[band].ability_specs, or DEFAULT_ABILITY_PAIR_SPECS for a caller with
 * no config handy), shuffled across the five traits so every founding horse has the same SHAPE and
 * only which trait is which varies - the dealForBand precedent (typeGene.ts).
 *
 * A trait absent from `ranges` (the breed has no window for it, or no ability_ranges at all) is left
 * out of the result entirely - both loci fall back to the missing-locus rule (homozygous middle
 * rung, 50), exactly "still generates, not judged" (§7 test 8).
 */
export function dealAbilityForBand(pairSpecs: AbilityPairSpec[], ranges: AbilityRanges, rng: Rng): AbilityLociPairs {
  const out: AbilityLociPairs = {};
  const specs = rng.shuffle(pairSpecs.map((s) => [...s] as AbilityPairSpec));
  ABILITY_TRAITS.forEach((trait, i) => {
    const window = ranges[trait];
    if (!window) return;
    const { ceilingRung, floorRung, heightRungs } = windowRungs(window);
    const spec = specs[i];
    const rungs = spec.map((bucketIdx) => rungAtBucketBelowCeiling(ceilingRung, floorRung, bucketIdx, heightRungs, rng));
    out[trait] = {
      locus1: pairFromRungs(rungs[0], rungs[1]),
      locus2: pairFromRungs(rungs[2], rungs[3]),
    };
  });
  return out;
}

/**
 * §2.6: the founding ability specialist, an upgrade of the SINGLE allele (of the trait's four -
 * across both loci) already closest to the breed's ceiling, moved to sit exactly on it. Mirrors
 * conformation's applySpecialistUpgrade (which sets the closer-of-two allele exactly to target);
 * here the "target" is the ceiling itself, which is why an Arabian speed specialist tops out at
 * exactly 70 and a Quarter Horse one at exactly 94 (§2.6's own worked example). Coverage is
 * unconditional - always applied, never only when no allele already sits in the closest bucket -
 * which is what takes barn dead-ends to 0%, same as conformation's own version.
 *
 * Returns the trait upgraded, or null if that trait has no window in `ranges` or was never dealt a
 * pair (both loci absent from `pairs`).
 */
export function applyAbilitySpecialistUpgrade(pairs: AbilityLociPairs, ranges: AbilityRanges, assignedTrait: TraitCode): TraitCode | null {
  const window = ranges[assignedTrait];
  const dealt = pairs[assignedTrait];
  if (!window || !dealt) return null;

  const ceilingRung = nearestRung(window.ceiling);
  const rungs: [number, number, number, number] = [
    rungForAllele(dealt.locus1[0]),
    rungForAllele(dealt.locus1[1]),
    rungForAllele(dealt.locus2[0]),
    rungForAllele(dealt.locus2[1]),
  ];
  let closestIdx = 0;
  for (let i = 1; i < 4; i++) {
    if (Math.abs(ceilingRung - rungs[i]) < Math.abs(ceilingRung - rungs[closestIdx])) closestIdx = i;
  }
  rungs[closestIdx] = ceilingRung;

  pairs[assignedTrait] = {
    locus1: pairFromRungs(rungs[0], rungs[1]),
    locus2: pairFromRungs(rungs[2], rungs[3]),
  };
  return assignedTrait;
}

export interface AbilityRatchetConfig {
  /** config.values.ability_ratchet_worst_rungs (default 1): rungs the guaranteed worst-allele move
   * is worth. */
  worstRungs: number;
  /** config.values.ability_ratchet_random_draws (default 2): independent, with-replacement draws
   * from the non-worst three alleles (including best), each worth 1 rung. */
  randomDraws: number;
}

/**
 * The addendum's replacement rule for one trait's four alleles: the worst (lowest rung, i.e.
 * furthest below the ceiling - unidirectional, so "worst" needs no distance calculation the way
 * conformation's bidirectional trait does) always moves `worstRungs` toward the ceiling; then
 * `randomDraws` independent draws, each moving whichever of the OTHER three alleles it lands on
 * (with replacement - the same allele can be drawn more than once, concentrating that generation's
 * improvement on one locus rather than spreading it) by one more rung. A tie for worst is broken by
 * the same seeded rng, never Math.random() (CLAUDE.md §5.2). Every move is clamped to the ceiling -
 * never overshoots, regardless of how the rungs are distributed.
 */
function ratchetFourAlleles(alleleRungs: [number, number, number, number], ceilingRung: number, cfg: AbilityRatchetConfig, rng: Rng): [number, number, number, number] {
  const moves: [number, number, number, number] = [0, 0, 0, 0];
  const minVal = Math.min(...alleleRungs);
  const worstIndices = [0, 1, 2, 3].filter((i) => alleleRungs[i] === minVal);
  const worstIdx = worstIndices[rng.int(worstIndices.length)];
  moves[worstIdx] += cfg.worstRungs;

  const others = [0, 1, 2, 3].filter((i) => i !== worstIdx);
  for (let d = 0; d < cfg.randomDraws; d++) {
    const target = others[rng.int(others.length)];
    moves[target] += 1;
  }

  return alleleRungs.map((r, i) => Math.min(ceilingRung, r + moves[i])) as [number, number, number, number];
}

function ratchetOneTraitPairs(pairs: AbilityLociPairs, ranges: AbilityRanges, trait: TraitCode, cfg: AbilityRatchetConfig, rng: Rng): void {
  const window = ranges[trait];
  const dealt = pairs[trait];
  if (!window || !dealt) return;

  const ceilingRung = nearestRung(window.ceiling);
  const rungs: [number, number, number, number] = [
    rungForAllele(dealt.locus1[0]),
    rungForAllele(dealt.locus1[1]),
    rungForAllele(dealt.locus2[0]),
    rungForAllele(dealt.locus2[1]),
  ];
  const moved = ratchetFourAlleles(rungs, ceilingRung, cfg, rng);
  pairs[trait] = {
    locus1: pairFromRungs(moved[0], moved[1]),
    locus2: pairFromRungs(moved[2], moved[3]),
  };
}

/**
 * §2.5, no-care baseline: one of the breed's ratchet-eligible traits (abilityRange.ts's
 * ratchetEligibleTraits), chosen at random from the foal's own seeded rng, ratcheted once via
 * ratchetFourAlleles above. Returns the trait touched, or null when the breed has no ratchet-eligible
 * traits at all (a null/empty ability_ranges).
 */
export function applyAbilityBaselineRatchet(pairs: AbilityLociPairs, ranges: AbilityRanges, cfg: AbilityRatchetConfig, rng: Rng): TraitCode | null {
  const eligible = ratchetEligibleTraits(ranges);
  if (eligible.length === 0) return null;
  const chosen = eligible[rng.int(eligible.length)];
  ratchetOneTraitPairs(pairs, ranges, chosen, cfg, rng);
  return chosen;
}

/**
 * §2.5, mare prenatal care: ALL of the breed's ratchet-eligible traits (up to three), each ratcheted
 * independently via the same rule - replacing the baseline above, not stacking on it (the caller's
 * job, same as conformation's applyCareRatchet/applyBaselineRatchet split). Returns the traits
 * touched, in ratchetEligibleTraits' own order.
 */
export function applyAbilityCareRatchet(pairs: AbilityLociPairs, ranges: AbilityRanges, cfg: AbilityRatchetConfig, rng: Rng): TraitCode[] {
  const eligible = ratchetEligibleTraits(ranges);
  for (const trait of eligible) ratchetOneTraitPairs(pairs, ranges, trait, cfg, rng);
  return eligible;
}

// rungValue is re-exported for callers/tests that want to convert a seeded window's floor/ceiling
// into the same rung space this file works in without a second import from typeGene.ts.
export { rungValue };
