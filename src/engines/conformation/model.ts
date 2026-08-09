// Potential -> genetic value -> realization -> expressed value. Slice 0006 §4. Pure, no database
// access (CLAUDE.md §5.1) - the caller reads the horse, calls these, and either stores the result
// (environmental noise, at birth) or renders it (everything else, on every read - §2.4).
//
// Naming debt, accepted deliberately (slice 0012 §7.1): this file also holds ability-trait
// expression (abilityValues, below), which its name and path (engines/conformation/) do not
// suggest - traits.ts:44's own comment anticipated exactly this ("a later slice displaying ability
// traits needs no new expression function, only this lookup"). A rename to engines/traits/model.ts
// would touch a dozen imports for no behavioural change, so it stays here. Flagged so the next
// session finds it stated rather than surprising.

import { makeRng, deriveSeed, type Rng } from '../../lib/rng';
import { potential, TRAITS, type TraitCode } from '../genetics/polygenic';
import { getMendelianPair, type Genotype } from '../genetics/genotype';
import { anchorFor, CONFORMATION_TRAITS, ABILITY_TRAITS } from './traits';
import { TYPE_LOCUS_CODE, shownValueFor, meanValueFor } from './typeGene';
import { ABILITY_LOCUS_CODES } from '../ability/gene';
import { windowFor, type AbilityRanges, type AbilityWindow } from '../breeds/abilityRange';
import type { IdealVector } from '../showing/score';

export type NoiseByTrait = Record<TraitCode, number>;

// Frozen for horses born before this slice (§2.5) - deliberately NOT read from config, so a legacy
// horse's numbers stay stable forever regardless of what conformation_noise_sd is retuned to later.
// This is the same value as that setting's starting default; that is a coincidence of tuning, not a
// dependency - never replace this with a read of the live config.
const LEGACY_NOISE_SD = 6;

function drawNoise(rng: Rng, sd: number): NoiseByTrait {
  const out = {} as NoiseByTrait;
  for (const trait of TRAITS) out[trait] = Math.round(rng.normal(0, sd));
  return out;
}

/** Rolled once at birth, from the horse's own seed, one draw per trait in TRAITS order (§4.2). The
 * caller stores the result on horses.environmental_noise via serializeNoise. */
export function rollEnvironmentalNoise(rngSeed: number, noiseSd: number): NoiseByTrait {
  return drawNoise(makeRng(deriveSeed(rngSeed, 'birth_noise')), noiseSd);
}

/** §2.5's fallback for a horse with no stored noise: the same draw, off the same seed and label, but
 * against the frozen LEGACY_NOISE_SD rather than the live config value. */
export function legacyEnvironmentalNoise(rngSeed: number): NoiseByTrait {
  return drawNoise(makeRng(deriveSeed(rngSeed, 'birth_noise')), LEGACY_NOISE_SD);
}

interface StoredNoise {
  v: number;
  noise: Partial<Record<TraitCode, number>>;
}

export function serializeNoise(noise: NoiseByTrait): string {
  return JSON.stringify({ v: 1, noise });
}

/** Reads horses.environmental_noise (§5.2), or derives the §2.5 legacy fallback when it's null -
 * the only two ways a horse's noise is ever obtained. */
export function noiseFor(rngSeed: number, storedJson: string | null): NoiseByTrait {
  if (storedJson === null) return legacyEnvironmentalNoise(rngSeed);
  const parsed = JSON.parse(storedJson) as StoredNoise;
  const out = {} as NoiseByTrait;
  for (const trait of TRAITS) out[trait] = parsed.noise[trait] ?? 0;
  return out;
}

function clamp1to99(raw: number): number {
  return Math.min(99, Math.max(1, Math.round(raw)));
}

/**
 * Slice 0029 §2.3: an ability trait's genetic value is the MEAN of all four alleles across its two
 * Mendelian loci (src/engines/ability/gene.ts's ABILITY_LOCUS_CODES), plus the demoted 20-bit
 * polygenic block as a small tie-breaker (exactly conformation's own modifier pattern -
 * conformationGeneticValue below), clamped to the horse's own breed's ability window. This replaces
 * the old `potential * 5 + noise` formula (geneticValue, removed - slice 0029 §5 step 7: "geneticValue
 * ... then has no callers left and should go").
 *
 * `window` is null for a breed with no ability_ranges at all, or no window for this particular trait
 * - "still generates, not judged" (§7 test 8): the raw value is still clamped to 1..99 but not to any
 * breed bound. Enforced HERE, at expression, on every read - not only once at generation time (§2.2).
 */
export function abilityGeneticValue(genotype: Genotype, trait: TraitCode, noise: number, window: AbilityWindow | null, modifierStep: number): number {
  const [locus1Code, locus2Code] = ABILITY_LOCUS_CODES[trait];
  const p1 = getMendelianPair(genotype, locus1Code);
  const p2 = getMendelianPair(genotype, locus2Code);
  const mean = (Number(p1[0]) + Number(p1[1]) + Number(p2[0]) + Number(p2[1])) / 4;
  const modifier = (potential(genotype, trait) - 10) * modifierStep;
  const clamped = clamp1to99(mean + modifier + noise);
  if (!window) return clamped;
  return Math.min(window.ceiling, Math.max(window.floor, clamped));
}

/**
 * Slice 0028 §2.3: a conformation trait's expressed value reads the horse's own type-gene pair
 * (loci.ts's NL/SA/BL/HS/HP, one per trait) rather than the old anchor-50 polygenic potential -
 * `expressed = worseAllele(pair, target) + (alleleCount - 10) * modifierStep + noise`. The 20-bit
 * polygenic block (`potential`, unchanged in shape and RNG draw order - slice 0028 §2.3/rule 5) is
 * demoted to a small +/-1.0 tie-breaker, no longer the whole story.
 *
 * `target` is read from the horse's own breed's LIVE ideal_vector, never the ideal_vector
 * snapshotted onto a show_classes row (§2.3's "which standard?") - judging (scoreEntry,
 * src/engines/showing/score.ts) measures distance against the class's own snapshot separately; this
 * is what the horse SHOWS, not what it is scored against, and the two are deliberately different
 * reads of breeds.ideal_vector that will disagree the moment either one is retuned.
 *
 * `useMean` is §2.8's one exception: an NPC stable's own opinion of a horse it has (fictionally)
 * conformation-panel-tested reads the mean of both alleles rather than the worse-of-pair a look
 * alone tells you - the same information a tested player has. Defaults to false (the shown value)
 * everywhere else; npcBreeding.ts's expressedFor is the only caller that ever passes true.
 */
export function conformationGeneticValue(genotype: Genotype, trait: TraitCode, noise: number, target: number, modifierStep: number, useMean = false): number {
  const pair = getMendelianPair(genotype, TYPE_LOCUS_CODE[trait]);
  const shown = useMean ? meanValueFor(pair) : shownValueFor(pair, target);
  const modifier = (potential(genotype, trait) - 10) * modifierStep;
  return clamp1to99(shown + modifier + noise);
}

export interface RealizationConfig {
  conformation_maturity_years: number;
  conformation_realization_at_birth: number;
  inbreeding_depression_factor: number;
  /** Slice 0028 §2.3/rule 6. Ability-only now (conformation no longer calls realization() at all -
   * see conformationValues below), but kept on this one shared interface rather than split, since
   * abilityValues is the only remaining caller of realization() and this interface is its config. */
  conformation_modifier_step: number;
  /** Slice 0029 §2.3: the ability counterpart of conformation_modifier_step above, for
   * abilityGeneticValue's own polygenic tie-breaker. A separate key (not the same one reused) - the
   * two traits' modifier weights are retuned independently, same reasoning as ability_noise_sd being
   * split off conformation_noise_sd (migration 0179). */
  ability_modifier_step: number;
}

/** §4.3. Slice 0027 §2.4: the trainingFactor/careFactor parameters slice 0006 carried here, unset
 * since the day they were written, are gone for good - not merely left at their defaults. Wiring
 * training in here would raise abilityValues' output, which judgeOneClass bands straight into the
 * permanent horse_ability_words (decision 1's side door), and it would walk expressedValue back out
 * through slice 0029's breed-window clamp (a trainingFactor > 1 defeats the clamp abilityGeneticValue
 * already applied - §2.4's own "the bound would just stop being a bound"). Training multiplies in
 * judgeOneClass's scorer call instead, exactly where slice 0029 §3 puts show noise: after the clamp,
 * at scoring, never here. Do not add either parameter back - test 16 reads this signature off disk
 * and fails if it grows a fourth argument. */
export function realization(ageYears: number, coi: number, config: RealizationConfig): number {
  const atBirth = config.conformation_realization_at_birth;
  const base = Math.min(1, atBirth + (1 - atBirth) * (ageYears / config.conformation_maturity_years));
  return base * (1 - coi * config.inbreeding_depression_factor);
}

/** §4.4. anchor is 50 for a bidirectional trait, 0 for a unidirectional one (anchorFor, traits.ts). */
export function expressedValue(geneticVal: number, realizationVal: number, anchor: number): number {
  return Math.round(anchor + (geneticVal - anchor) * realizationVal);
}

export interface ConformationValue {
  code: TraitCode;
  /** The value at this horse's current age - and, since slice 0028 §2.4, at every OTHER age too.
   * ageYears/coi are no longer inputs to this number at all (see conformationValues below); the
   * parameter stays on this file's other functions only because abilityValues still needs it. */
  expressed: number;
  /** Slice 0028 §2.4: identical to `expressed`, always - conformation is no longer realized by age,
   * so there is nothing left for "will mature to" to say that isn't already said. Kept as a field
   * (rather than removed) only so render/horses.ts's existing ConformationDisplayRow shape does not
   * need a second change; the horse page's "will mature to" line itself is dropped. */
  matureExpressed: number;
}

/**
 * Slice 0028 §2.4: "conformation is not realized by age at all" - a horse's conformation is §2.3's
 * formula at every age, from birth, which is what makes §2.3's fault-dominant guarantee actually
 * true for a foal and not just a mature horse. There is deliberately no ageYears/coi parameter here
 * any more (unlike abilityValues, which still needs both) - do not add one back in and wire it into
 * realization(); slice 0028 §4 rule 2 is explicit that both of the obvious ways to do that are
 * defects. Every call site that used to pass an age/coi pair here simply drops them.
 *
 * `ideal` is the horse's own breed's live ideal_vector (parseIdealVector'd by the caller), never the
 * class snapshot. A trait absent from `ideal` - the breed has no target for it, or has no
 * ideal_vector at all - is skipped rather than shown against a fabricated anchor of 50, which is
 * exactly the breed-blind defect (§1) this slice exists to close; such a horse is "not judged" (§7
 * test 11) and now correctly shows nothing for that trait either.
 */
export function conformationValues(
  genotype: Genotype,
  noise: NoiseByTrait,
  config: RealizationConfig,
  ideal: IdealVector | null,
  useMean = false
): ConformationValue[] {
  if (!ideal) return [];
  return CONFORMATION_TRAITS.filter((trait) => ideal[trait] !== undefined).map((trait) => {
    const target = ideal[trait]!.target;
    const expressed = conformationGeneticValue(genotype, trait, noise[trait], target, config.conformation_modifier_step, useMean);
    return { code: trait, expressed, matureExpressed: expressed };
  });
}

export interface AbilityValue {
  code: TraitCode;
  /** The value right now, at this horse's current age and COI. No matureExpressed here (unlike
   * ConformationValue) - ability values are never displayed (§2.3), only scored, so there is
   * nothing that needs a "will mature to" figure. */
  expressed: number;
}

/** Slice 0012 §7.1, formula replaced by slice 0029 §2.3: the five ability values a discipline scorer
 * reads, computed through abilityGeneticValue -> realization -> expressedValue, with anchorFor's 0
 * for a higher_better trait doing the real work: expressed = geneticValue x realization, so a young
 * horse is straightforwardly worse rather than pulled toward a midpoint the way a bidirectional
 * conformation trait is. Never asked for CONFORMATION_TRAITS or fertility - see ABILITY_TRAITS.
 *
 * `ranges` is the horse's own breed's live ability_ranges, already parsed by the caller
 * (abilityRange.ts's parseAbilityRanges) - never the class snapshot, same "which standard?" answer
 * conformationValues gives for ideal_vector (§2.3's own "the horse's own breed's LIVE ideal_vector,
 * never... the class row"). A breed with no ability_ranges parses to {}, which windowFor reads as
 * "no window for any trait" - every trait then computes unclamped, "still generates, not judged". */
export function abilityValues(
  genotype: Genotype,
  noise: NoiseByTrait,
  ageYears: number,
  coi: number,
  config: RealizationConfig,
  ranges: AbilityRanges
): AbilityValue[] {
  const realizationVal = realization(ageYears, coi, config);
  return ABILITY_TRAITS.map((trait) => {
    const gv = abilityGeneticValue(genotype, trait, noise[trait], windowFor(ranges, trait), config.ability_modifier_step);
    return { code: trait, expressed: expressedValue(gv, realizationVal, anchorFor(trait)) };
  });
}

export interface ConformationDisplayRow {
  code: TraitCode;
  name: string;
  lowLabel: string;
  highLabel: string;
  expressed: number;
  matureExpressed: number;
}

interface TraitInfoLike {
  code: string;
  name: string;
  low_label: string | null;
  high_label: string | null;
}

/** Zips computed values with the display metadata a render function needs (name, the two extreme
 * labels) - takes plain data in and returns plain data out, so it stays a pure function even though
 * the caller's `traitInfo` usually came from the quantitative_traits table. */
export function conformationDisplayRows(values: ConformationValue[], traitInfo: TraitInfoLike[]): ConformationDisplayRow[] {
  return values.map((v) => {
    const info = traitInfo.find((t) => t.code === v.code);
    return {
      code: v.code,
      name: info?.name ?? v.code,
      lowLabel: info?.low_label ?? '',
      highLabel: info?.high_label ?? '',
      expressed: v.expressed,
      matureExpressed: v.matureExpressed,
    };
  });
}
