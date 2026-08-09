// Pool + quality band + seed -> one founding candidate's genotype and age. Pure, no database
// access (CLAUDE.md §5.1). Slice 0005 §3.

import { makeRng, deriveSeed, type Rng } from '../../lib/rng';
import { LOCI, type Locus } from '../genetics/loci';
import { sortAllelePair, GENOTYPE_VERSION, type Genotype, type AllelePair } from '../genetics/genotype';
import { TRAITS, LOCI_PER_TRAIT, type TraitCode } from '../genetics/polygenic';
import { ROBUSTNESS_TRAITS, CONFORMATION_TRAITS, ABILITY_TRAITS } from '../conformation/traits';
import type { IdealVector } from '../showing/score';
import { dealForBand, applySpecialistUpgrade, DEFAULT_PAIR_SPECS, TYPE_LOCUS_CODE } from '../conformation/typeGene';
import { ABILITY_LOCUS_CODES, dealAbilityForBand, applyAbilitySpecialistUpgrade, DEFAULT_ABILITY_PAIR_SPECS, type AbilityPairSpec } from '../ability/gene';
import { ratchetEligibleTraits, type AbilityRanges } from '../breeds/abilityRange';
import type { AllelePool } from './pool';

const TRAIT_STRING_LENGTH = LOCI_PER_TRAIT * 2;

/**
 * Draws one allele at population frequency. Walks locus.alleles (the locus's own canonical order)
 * rather than Object.keys(freqs), so the draw does not depend on the order a pool's JSON object
 * happened to be written in - only on LOCI's own fixed order, per CLAUDE.md §11's slice-0002 entry.
 */
function drawAllele(locus: Locus, freqs: Record<string, number>, rng: Rng): string {
  const r = rng.next();
  let cumulative = 0;
  for (const allele of locus.alleles) {
    cumulative += freqs[allele] ?? 0;
    if (r < cumulative) return allele;
  }
  // Floating-point edge case: r landed on or past the running total (e.g. frequencies summing to
  // 0.9999999...). Fall back to the last allele in canonical order with a nonzero frequency.
  for (let i = locus.alleles.length - 1; i >= 0; i--) {
    if ((freqs[locus.alleles[i]] ?? 0) > 0) return locus.alleles[i];
  }
  throw new Error(`no alleles with nonzero frequency at locus ${locus.code}`);
}

/** One lethal condition's (locus, mutant allele) pair - slice 0010 §4.3's clamp. This function is
 * pure and must not know what GBED is: the caller derives this list from the conditions table's
 * severity_class = 'lethal' rows. */
export interface LethalTrigger {
  locus: string;
  mutant: string;
}

export interface GenerateCandidateInput {
  pool: AllelePool;
  /** Slice 0028 §2.5/§2.8, migration 0178 (renamed from polygenicOneChance): the quality band's own
   * ABILITY allele chance only now - config.values.quality_bands[band].ability_one_chance.
   * Conformation traits' 20-bit polygenic block (the §2.3 modifier/tie-breaker) no longer reads a
   * band-weighted chance at all; it always draws at CONFORMATION_MODIFIER_ONE_CHANCE below, because
   * conformation quality is now driven entirely by the type-gene deal (qualityBand +
   * breedIdealVector), not by this number. Splitting this was forced, not cosmetic: the single old
   * number was also the ability allele frequency breeds.ability_bias used to offset (slice 0024,
   * retired by slice 0029 §2.2 - ability_bias is zeroed and no longer read anywhere) - moving it for
   * conformation's sake would have silently undone that. This chance now only feeds the demoted
   * 20-bit polygenic tie-breaker (model.ts's abilityGeneticValue), never the real ability value -
   * that comes entirely from the Mendelian deal below. */
  abilityOneChance: number;
  /** Slice 0028 §2.5: the quality band's own pair-specs to deal the five type-gene pairs from -
   * config.values.quality_bands[band].pairs (or typeGene.ts's DEFAULT_PAIR_SPECS[band] for a caller
   * with no config handy). Resolved by the caller, not here - this file stays pure/no-config-access
   * (CLAUDE.md §5.1) - and read regardless of whether breedIdealVector is present; dealForBand itself
   * deals nothing when there is no ideal vector to deal against. Optional (defaults to
   * DEFAULT_PAIR_SPECS.low) so a test exercising an unrelated system (disease loci, robustness,
   * general reproducibility) doesn't have to name a band it isn't testing; every real minting path
   * (founding.ts, npc.ts, consignment.ts) passes its own resolved band explicitly. */
  typeGenePairSpecs?: [number, number][];
  /** Slice 0028 §2.6, also slice 0029 §2.6: this candidate's 0-based position in its own founding
   * batch, cycled independently modulo the number of conformation traits dealt (to pick the
   * round-robin conformation specialist) and modulo the breed's own ratchet-eligible ability trait
   * count (to pick the round-robin ability specialist) - "must be assigned round-robin across a
   * founding batch, not drawn per horse" (§2.6's own heading), true for both specialists off the
   * same index. Optional, defaults to 0, for the same reason typeGenePairSpecs is optional above. */
  roundRobinIndex?: number;
  /** Slice 0014 §2.8: the fixed chance for ROBUSTNESS_TRAITS, regardless of quality band - so a
   * top-band founding horse is not automatically sound as well as beautiful. Required, not optional
   * with a default: an optional field would silently fall back to the band the day a second caller
   * is added, which is exactly the failure this exists to prevent. */
  robustnessOneChance: number;
  ageMinGameDays: number;
  ageMaxGameDays: number;
  /** The candidate's own rng_seed (import_candidates.rng_seed), minted by the caller. */
  seed: number;
  /** Slice 0010 §4.3: a founding or import candidate must never be generated homozygous-affected
   * for a lethal condition, since such a horse would have died as a foal and cannot exist as an
   * adult in a batch. Defaults to none, for callers that predate this (there are none left, but the
   * signature stays optional so a future non-founding caller of this same function isn't forced to
   * supply an empty array). */
  lethalTriggers?: LethalTrigger[];
  /** Slice 0019 Part A, now also slice 0028 §2.5/§2.6's own input: the breed's ideal vector, already
   * parsed by the caller from breeds.ideal_vector. Undefined or null means this breed has no
   * standard - dealForBand deals nothing (every type locus falls back to the missing-locus rule,
   * homozygous middle rung) and there is no conformation specialist either; "still generates, not
   * judged" (§7 test 11). */
  breedIdealVector?: IdealVector | null;
  /** Slice 0029 §2.4/§2.6: the breed's own ability_ranges, already parsed by the caller from
   * breeds.ability_ranges (src/engines/breeds/abilityRange.ts's parseAbilityRanges). Undefined or
   * empty means this breed has no ability window at all - dealAbilityForBand deals nothing (every
   * ability locus falls back to the missing-locus rule, homozygous middle rung) and there is no
   * ability specialist either; "still generates, not judged" (§7 test 8). Replaces slice 0019's
   * eligibleAbilityTraits/abilitySpecialistPotential entirely - the specialist's target trait and
   * ceiling both come from this now, not from a discipline's weights or a flat potential. */
  breedAbilityRanges?: AbilityRanges;
  /** Slice 0029 §2.4: the quality band's own ability pair-specs to deal the ten ability loci from -
   * config.values.quality_bands[band].ability_specs (or ability/gene.ts's
   * DEFAULT_ABILITY_PAIR_SPECS[band] for a caller with no config handy, e.g. a test). Resolved by
   * the caller, not here (CLAUDE.md §5.1) - the typeGenePairSpecs precedent above. */
  abilityPairSpecs?: AbilityPairSpec[];
}

export interface GeneratedCandidate {
  genotype: Genotype;
  ageGameDays: number;
  /** Slice 0019 §10, conformation half redefined by slice 0028 §2.6: which trait (if any) was
   * upgraded as this candidate's specialist on each side - null when that side was skipped (no
   * ideal vector / no eligible ability trait). Exists so determinism and "only one trait moved" are
   * both directly testable rather than inferred by re-deriving expected potentials from the
   * genotype. The conformation side is now an UPGRADE of an already-dealt type-gene allele
   * (typeGene.ts's applySpecialistUpgrade), not an overwritten polygenic block. */
  specialistTraits: {
    conformation: TraitCode | null;
    ability: TraitCode | null;
  };
}

/** Slice 0028 §2.3/§2.5: the flat chance each of a conformation trait's 20 polygenic bits is a '1',
 * used for every band alike - conformation quality no longer comes from this draw at all (it comes
 * from the type-gene deal below), so there is nothing left for a band to weight here. 0.5 keeps the
 * modifier's own distribution centred and symmetric, matching docs/analysis/breeding-lab.mjs's
 * `--engine proposed` bench exactly. */
const CONFORMATION_MODIFIER_ONE_CHANCE = 0.5;

/** The five conformation type loci plus the ten ability loci, as a lookup set - see the "founding
 * pool missing locus" skip above and pool.ts's own POOL_EXEMPT_LOCI (the same exemption, restated
 * because pool.ts's caller and this one are different code paths that both iterate LOCI directly).
 *
 * Slice 0029 §2.4: the ten ability loci (ST1..AG2) are skipped here too, for the same reason - they
 * are never drawn from the population-frequency pool. They're dealt below, from the breed's own
 * ability_ranges (dealAbilityForBand), exactly as the five conformation loci are dealt from the
 * breed's ideal_vector - a breed with no ability_ranges leaves every ability locus unset, which the
 * missing-locus rule reads as homozygous wildtype (50, the ladder's own middle rung). */
const TYPE_GENE_LOCUS_CODES = new Set([...Object.values(TYPE_LOCUS_CODE), ...Object.values(ABILITY_LOCUS_CODES).flat()]);

/**
 * Two independent draws per locus at population frequency (Hardy-Weinberg) - a founding horse is a
 * random sample from a gene pool, not a designed animal (slice 0005 §3.2). Every allele of every
 * polygenic trait is drawn independently at polygenicOneChance (§3.3). Age is uniform in the given
 * range (§3.4).
 */
export function generateCandidate(input: GenerateCandidateInput): GeneratedCandidate {
  const mendelianRng = makeRng(deriveSeed(input.seed, 'pool_mendelian'));
  const mendelian: Record<string, AllelePair> = {};
  for (const locus of LOCI) {
    // Slice 0028 §2.5/§5 step 6: the five type-gene loci are never drawn from a population-frequency
    // pool at all - they're dealt below, from the breed's ideal_vector. Skipping them here keeps the
    // rest of this loop's draw COUNT and RNG stream unchanged from before this slice (rule 5).
    if (TYPE_GENE_LOCUS_CODES.has(locus.code)) continue;
    const freqs = input.pool[locus.code];
    if (!freqs) throw new Error(`founding pool missing locus ${locus.code}`);
    const a1 = drawAllele(locus, freqs, mendelianRng);
    const a2 = drawAllele(locus, freqs, mendelianRng);
    mendelian[locus.code] = sortAllelePair(locus.code, a1, a2);
  }

  // The lethal clamp (slice 0010 §4.3): after drawing, replace one mutant allele with the wild
  // type wherever a lethal condition would otherwise read homozygous-affected. Deterministic - it
  // reads only the pair just drawn above - draws no extra RNG, and does not perturb any downstream
  // stream (a re-draw would have, since it would make the number of draws depend on their outcome).
  // Biases carrier frequency upward by a small amount; that is the trade this makes on purpose.
  for (const lethal of input.lethalTriggers ?? []) {
    const pair = mendelian[lethal.locus];
    if (!pair || pair[0] !== lethal.mutant || pair[1] !== lethal.mutant) continue;
    const locus = LOCI.find((l) => l.code === lethal.locus);
    if (!locus) throw new Error(`generateCandidate: unknown lethal locus ${lethal.locus}`);
    mendelian[lethal.locus] = sortAllelePair(lethal.locus, locus.wildType, lethal.mutant);
  }

  // pool_polygenic is deliberately not founder_polygenic (slice 0005 §8) - that label belongs to
  // the admin form's flat 50/50 draw (polygenic.ts's generateFounderPolygenic); this one is
  // band-weighted, and the two must never share a label or a horse's genetics stop being
  // reconstructible from its seed alone.
  //
  // Slice 0029 §2.2: breeds.ability_bias is retired (zeroed, no longer read anywhere) - an ability
  // trait's 20-bit block now draws at the band's own flat abilityOneChance, same shape as
  // conformation's flat CONFORMATION_MODIFIER_ONE_CHANCE. This block is only ever the demoted
  // tie-breaker (model.ts's abilityGeneticValue) - the real ability value comes from the Mendelian
  // deal below. The loop always consumes exactly TRAIT_STRING_LENGTH values per trait regardless of
  // chance, which is what keeps every later stream (age, the type-gene deal) at the same position
  // it has always been.
  const polygenicRng = makeRng(deriveSeed(input.seed, 'pool_polygenic'));
  const polygenic: Record<string, string> = {};
  for (const trait of TRAITS) {
    const chance = ROBUSTNESS_TRAITS.includes(trait)
      ? input.robustnessOneChance
      : CONFORMATION_TRAITS.includes(trait)
        ? CONFORMATION_MODIFIER_ONE_CHANCE
        : input.abilityOneChance;
    let bits = '';
    for (let i = 0; i < TRAIT_STRING_LENGTH; i++) {
      bits += polygenicRng.next() < chance ? '1' : '0';
    }
    polygenic[trait] = bits;
  }

  // Slice 0028 §2.5/§2.6: the five type-gene pairs, dealt from their own fresh stream (never before
  // used - the polygenic loop above is untouched in draw count, per rule 5, so every stream after it
  // still lands in the same place for the same seed). A null/undefined breedIdealVector deals
  // nothing; every locus left unset falls back to the missing-locus rule (homozygous middle rung).
  const typeRng = makeRng(deriveSeed(input.seed, 'pool_type'));
  const idealVector = input.breedIdealVector ?? null;
  const typePairs = dealForBand(input.typeGenePairSpecs ?? DEFAULT_PAIR_SPECS.low, idealVector, typeRng);

  // §2.6: the specialist is an upgrade of an allele the deal already granted, assigned round-robin
  // across the founding batch (roundRobinIndex), never drawn per horse - deterministic, no RNG of
  // its own. Scoped to traits the deal actually dealt (i.e. present in the breed's ideal vector).
  let conformationSpecialist: TraitCode | null = null;
  const dealtTraits = CONFORMATION_TRAITS.filter((t) => typePairs[t] !== undefined);
  if (dealtTraits.length > 0) {
    const assignedTrait = dealtTraits[(input.roundRobinIndex ?? 0) % dealtTraits.length];
    conformationSpecialist = applySpecialistUpgrade(typePairs, idealVector, assignedTrait);
  }

  for (const trait of CONFORMATION_TRAITS) {
    const pair = typePairs[trait];
    if (!pair) continue;
    const locusCode = TYPE_LOCUS_CODE[trait];
    mendelian[locusCode] = sortAllelePair(locusCode, pair[0], pair[1]);
  }

  // Slice 0029 §2.4/§2.6: the ten ability loci, dealt from their own fresh stream (never before
  // used - both the polygenic loop and the type-gene deal above are untouched in draw count, so
  // this stream always lands in the same place for the same seed regardless of whether a breed has
  // an ability window at all). A null/undefined breedAbilityRanges deals nothing; every locus left
  // unset falls back to the missing-locus rule (homozygous middle rung).
  const abilityRng = makeRng(deriveSeed(input.seed, 'pool_ability'));
  const abilityRanges = input.breedAbilityRanges ?? {};
  const abilityPairs = dealAbilityForBand(input.abilityPairSpecs ?? DEFAULT_ABILITY_PAIR_SPECS.low, abilityRanges, abilityRng);

  // §2.6: the ability specialist, an upgrade of an allele the deal already granted - round-robin
  // across the breed's own top-three ratchet-eligible traits (abilityRange.ts's
  // ratchetEligibleTraits, stable and RNG-free), never all five and never drawn per horse. Shares
  // roundRobinIndex with the conformation specialist above but cycles its own, independent list -
  // the two specialists can land on different traits for the same candidate.
  let abilitySpecialist: TraitCode | null = null;
  const eligibleAbilityTraits = ratchetEligibleTraits(abilityRanges);
  if (eligibleAbilityTraits.length > 0) {
    const assignedAbilityTrait = eligibleAbilityTraits[(input.roundRobinIndex ?? 0) % eligibleAbilityTraits.length];
    abilitySpecialist = applyAbilitySpecialistUpgrade(abilityPairs, abilityRanges, assignedAbilityTrait);
  }

  for (const trait of ABILITY_TRAITS) {
    const pair = abilityPairs[trait];
    if (!pair) continue;
    const [locus1Code, locus2Code] = ABILITY_LOCUS_CODES[trait];
    mendelian[locus1Code] = sortAllelePair(locus1Code, pair.locus1[0], pair.locus1[1]);
    mendelian[locus2Code] = sortAllelePair(locus2Code, pair.locus2[0], pair.locus2[1]);
  }

  const ageRng = makeRng(deriveSeed(input.seed, 'founding_age'));
  const ageSpan = input.ageMaxGameDays - input.ageMinGameDays;
  const ageGameDays = input.ageMinGameDays + (ageSpan > 0 ? ageRng.int(ageSpan + 1) : 0);

  return {
    genotype: { v: GENOTYPE_VERSION, mendelian, polygenic },
    ageGameDays,
    specialistTraits: { conformation: conformationSpecialist, ability: abilitySpecialist },
  };
}
