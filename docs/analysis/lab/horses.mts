// A horse in the lab, and the three things the lab does with one: MINT it (the founding path),
// BREED it (the conception path), and READ it (conformation, ability, colour).
//
// Every one of those calls the game's own engine. This file's job is only to be the thin database
// layer the engines expect - the part src/db/founding.ts, src/db/coverings.ts and src/db/shows.ts
// play in the real game - so that what the lab prints is what the deployed game would produce for
// the same horse. Where this file makes a choice the game would make differently, it says so in a
// comment beginning "LAB:".

import { makeRng, deriveSeed } from '../../../src/lib/rng';
import { generateCandidate } from '../../../src/engines/founding/generate';
import { combine } from '../../../src/engines/genetics/inheritance';
import { parseGenotype, serializeGenotype, sortAllelePair, type Genotype } from '../../../src/engines/genetics/genotype';
import { coefficientOfInbreeding, type PedigreeHorse } from '../../../src/engines/genetics/pedigree';
import { conformationValues, abilityValues, rollEnvironmentalNoise, serializeNoise, noiseFor, type RealizationConfig } from '../../../src/engines/conformation/model';
import { CONFORMATION_TRAITS, ABILITY_TRAITS } from '../../../src/engines/conformation/traits';
import { TYPE_LOCUS_CODE, rungForAllele, nearestRung, applyBaselineRatchet, applyCareRatchet, type TypeGenePairs } from '../../../src/engines/conformation/typeGene';
import {
  ABILITY_LOCUS_CODES,
  applyAbilityBaselineRatchet,
  applyAbilityCareRatchet,
  type AbilityLociPairs,
  type AbilityRatchetConfig,
} from '../../../src/engines/ability/gene';
import { conformationLabelFor, abilityLabelFor, CONFORMATION_LABEL_TEXT, type ConformationLabel, type ConformationLabelBands } from '../../../src/engines/conformation/labels';
import { traitScoreFor } from '../../../src/engines/showing/score';
import { expressPhenotype, type Phenotype } from '../../../src/engines/genetics/expression';
import type { TraitCode } from '../../../src/engines/genetics/polygenic';
import { bandConfig, type LabBreed, type World } from './world';

export type Sex = 'mare' | 'stallion' | 'gelding';

export interface LabHorse {
  id: number;
  name: string;
  breedCode: string;
  sex: Sex;
  bornGameDay: number;
  genotype: string;
  environmentalNoise: string;
  rngSeed: number;
  coi: number;
  generation: number;
  sireId: number | null;
  damId: number | null;
  /** 'player' or the name of an NPC-ish field stable. Only ever used to label output and to decide
   * whose horses a show simulation counts as "yours". */
  owner: string;
  /** Which trait each founding specialist landed on - null for a bred foal, which gets none. */
  specialists: { conformation: TraitCode | null; ability: TraitCode | null };
  /** Whether this foal's covering bought mare prenatal care. Null for founding stock. */
  prenatalCare: boolean | null;
}

// ---------------------------------------------------------------------------
// Config the engines want, assembled from the live values the world loaded
// ---------------------------------------------------------------------------

export function realizationConfig(world: World): RealizationConfig {
  return {
    conformation_maturity_years: world.values.conformation_maturity_years,
    conformation_realization_at_birth: world.values.conformation_realization_at_birth,
    inbreeding_depression_factor: world.values.inbreeding_depression_factor,
    conformation_modifier_step: world.values.conformation_modifier_step,
    ability_modifier_step: world.values.ability_modifier_step,
  };
}

export function labelBands(world: World): ConformationLabelBands {
  return {
    outstandingMin: world.values.conformation_label_outstanding_min,
    goodMin: world.values.conformation_label_good_min,
    acceptableMin: world.values.conformation_label_acceptable_min,
    weakMin: world.values.conformation_label_weak_min,
  };
}

function abilityRatchetConfig(world: World): AbilityRatchetConfig {
  return {
    worstRungs: world.values.ability_ratchet_worst_rungs,
    randomDraws: world.values.ability_ratchet_random_draws,
  };
}

// ---------------------------------------------------------------------------
// Minting - the founding path (src/db/founding.ts's openFoundingOffer)
// ---------------------------------------------------------------------------

export interface MintOptions {
  world: World;
  breed: LabBreed;
  count: number;
  band: string;
  /** The lab's own batch seed. Each candidate's seed is derived from it, the way the real batch
   * derives each candidate's from the offer's. */
  seed: number;
  gameDay: number;
  owner?: string;
  /** Ages are drawn from founding_age_min/max_game_days unless overridden - the show barn mints
   * across a wider spread (slice 0026 stage 4), which `--age-min/--age-max` can reproduce. */
  ageMinGameDays?: number;
  ageMaxGameDays?: number;
  /** Starting id. The lab numbers horses from 1 upward within a population. */
  firstId: number;
  namePrefix?: string;
}

export function mintFounding(options: MintOptions): LabHorse[] {
  const { world, breed, band } = options;
  const cfg = bandConfig(world, band);
  const ageMin = options.ageMinGameDays ?? world.values.founding_age_min_game_days;
  const ageMax = options.ageMaxGameDays ?? world.values.founding_age_max_game_days;

  const out: LabHorse[] = [];
  for (let i = 0; i < options.count; i++) {
    const seed = deriveSeed(options.seed, `candidate_${String(i)}`);
    const candidate = generateCandidate({
      pool: breed.pool,
      abilityOneChance: cfg.ability_one_chance,
      typeGenePairSpecs: cfg.pairs,
      abilityPairSpecs: cfg.ability_specs,
      // Slice 0028 §2.6 / 0029 §2.6: round-robin ACROSS THE BATCH, never drawn per horse. A lab
      // population minted in one call is one batch, so the index is the position in it.
      roundRobinIndex: options.firstId - 1 + i,
      robustnessOneChance: world.values.robustness_one_chance,
      ageMinGameDays: ageMin,
      ageMaxGameDays: ageMax,
      seed,
      lethalTriggers: world.lethalTriggers,
      breedIdealVector: breed.ideal,
      breedAbilityRanges: breed.abilityRanges,
    });

    const sex = makeRng(deriveSeed(seed, 'sex')).pick(['mare', 'stallion'] as const);
    out.push({
      id: options.firstId + i,
      name: `${options.namePrefix ?? breed.code}-${String(options.firstId + i)}`,
      breedCode: breed.code,
      sex,
      bornGameDay: options.gameDay - candidate.ageGameDays,
      genotype: serializeGenotype(candidate.genotype),
      // Drawn with conformation_noise_sd for ALL traits, ability included - see
      // UNREAD_CONFIG_KEYS.ability_noise_sd in world.mts. This is the shipped behaviour, not a
      // simplification the lab is making.
      environmentalNoise: serializeNoise(rollEnvironmentalNoise(seed, world.values.conformation_noise_sd)),
      rngSeed: seed,
      coi: 0,
      generation: 0,
      sireId: null,
      damId: null,
      owner: options.owner ?? 'player',
      specialists: candidate.specialistTraits,
      prenatalCare: null,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Breeding - the conception path (src/db/coverings.ts's resolveOneCovering)
// ---------------------------------------------------------------------------

/** src/db/coverings.ts's applyPrenatalRatchet, which is private to that file. Copied here because
 * it is database glue rather than an engine - the two ratchet ENGINES it calls
 * (applyBaselineRatchet / applyCareRatchet) are the real ones, imported above. */
function applyConformationRatchet(genotype: Genotype, breed: LabBreed, careBought: boolean, rng: ReturnType<typeof makeRng>): void {
  if (!breed.ideal) return;
  const pairs: TypeGenePairs = {};
  for (const trait of CONFORMATION_TRAITS) {
    if (!breed.ideal[trait]) continue;
    pairs[trait] = genotype.mendelian[TYPE_LOCUS_CODE[trait]];
  }
  if (careBought) applyCareRatchet(pairs, breed.ideal, rng);
  else applyBaselineRatchet(pairs, breed.ideal, rng);
  for (const trait of CONFORMATION_TRAITS) {
    const pair = pairs[trait];
    if (!pair) continue;
    const locusCode = TYPE_LOCUS_CODE[trait];
    genotype.mendelian[locusCode] = sortAllelePair(locusCode, pair[0], pair[1]);
  }
}

/** src/db/coverings.ts's applyAbilityPrenatalRatchet, same arrangement as above. */
function applyAbilityRatchet(genotype: Genotype, breed: LabBreed, careBought: boolean, cfg: AbilityRatchetConfig, rng: ReturnType<typeof makeRng>): void {
  const pairs: AbilityLociPairs = {};
  for (const trait of ABILITY_TRAITS) {
    if (!breed.abilityRanges[trait]) continue;
    const [locus1Code, locus2Code] = ABILITY_LOCUS_CODES[trait];
    pairs[trait] = { locus1: genotype.mendelian[locus1Code], locus2: genotype.mendelian[locus2Code] };
  }
  if (careBought) applyAbilityCareRatchet(pairs, breed.abilityRanges, cfg, rng);
  else applyAbilityBaselineRatchet(pairs, breed.abilityRanges, cfg, rng);
  for (const trait of ABILITY_TRAITS) {
    const pair = pairs[trait];
    if (!pair) continue;
    const [locus1Code, locus2Code] = ABILITY_LOCUS_CODES[trait];
    genotype.mendelian[locus1Code] = sortAllelePair(locus1Code, pair.locus1[0], pair.locus1[1]);
    genotype.mendelian[locus2Code] = sortAllelePair(locus2Code, pair.locus2[0], pair.locus2[1]);
  }
}

export interface BreedOptions {
  world: World;
  sire: LabHorse;
  dam: LabHorse;
  /** The covering's own seed. Each foal derives its own from it, as the real pregnancy does. */
  seed: number;
  gameDay: number;
  foals?: number;
  prenatalCare?: boolean;
  firstId: number;
  population: LabHorse[];
  owner?: string;
}

/**
 * One covering's foals, genetics and all. Deliberately NOT a simulation of a breeding season: there
 * is no heat cycle, no conception roll, no gestation and no twin roll here (breeding-lab.mjs made
 * the same call, for the same reason - this is a bench for what a PAIRING produces, and a covering
 * that fails to catch produces nothing to look at). Everything that touches the foal's GENOTYPE is
 * the real path: combine(), then the conformation ratchet, then the ability ratchet, each off its
 * own derived stream, in the order src/db/coverings.ts runs them.
 *
 * LAB: a cross-breed pairing takes the DAM's breed rather than resolving foalComposition's
 * "once a cross, always a cross" rule. Same-breed pairings - what a lab population is - are
 * unaffected, and a cross's own standard is a market/registry question this tool does not model.
 */
export function breedFoals(options: BreedOptions): LabHorse[] {
  const { world, sire, dam } = options;
  const breed = world.breedByCode.get(dam.breedCode)!;
  const care = options.prenatalCare === true;
  const ratchetCfg = abilityRatchetConfig(world);

  const pedigree = new Map<number, PedigreeHorse>(options.population.map((h) => [h.id, { sireId: h.sireId, damId: h.damId, coi: h.coi }]));
  const coi = coefficientOfInbreeding(sire.id, dam.id, pedigree);

  const sireGenotype = parseGenotype(sire.genotype);
  const damGenotype = parseGenotype(dam.genotype);

  const out: LabHorse[] = [];
  for (let i = 0; i < (options.foals ?? 1); i++) {
    const foalSeed = deriveSeed(options.seed, `foal_${String(i)}`);
    const genotype = combine(sireGenotype, damGenotype, foalSeed);

    // Two independent streams off the foal's own seed, in this order - src/db/coverings.ts.
    applyConformationRatchet(genotype, breed, care, makeRng(deriveSeed(foalSeed, 'prenatal_ratchet')));
    applyAbilityRatchet(genotype, breed, care, ratchetCfg, makeRng(deriveSeed(foalSeed, 'ability_prenatal_ratchet')));

    const sex = makeRng(deriveSeed(foalSeed, 'sex')).pick(['mare', 'stallion'] as const);
    out.push({
      id: options.firstId + i,
      name: `${breed.code}-${String(options.firstId + i)}`,
      breedCode: breed.code,
      sex,
      bornGameDay: options.gameDay,
      genotype: serializeGenotype(genotype),
      environmentalNoise: serializeNoise(rollEnvironmentalNoise(foalSeed, world.values.conformation_noise_sd)),
      rngSeed: foalSeed,
      coi,
      generation: Math.max(sire.generation, dam.generation) + 1,
      sireId: sire.id,
      damId: dam.id,
      owner: options.owner ?? dam.owner,
      specialists: { conformation: null, ability: null },
      prenatalCare: care,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Reading a horse - what the horse page shows, and what is underneath it
// ---------------------------------------------------------------------------

export function ageGameDays(horse: LabHorse, gameDay: number): number {
  return gameDay - horse.bornGameDay;
}

export function ageYears(world: World, horse: LabHorse, gameDay: number): number {
  return ageGameDays(horse, gameDay) / world.values.game_days_per_year;
}

export interface ConformationRow {
  code: TraitCode;
  /** What the horse page shows - worse-of-pair + polygenic tie-breaker + birth noise. */
  expressed: number;
  target: number;
  /** The judge's own 0-100 per-trait score at that distance (traitScoreFor). */
  traitScore: number;
  label: ConformationLabel;
  labelText: string;
  /** Both type-gene alleles as rung distances from the breed's target - the truth under the word.
   * 0/0 is a horse homozygous exactly on standard. */
  alleleRungs: [number, number];
  distanceRungs: [number, number];
}

export function conformationOf(world: World, horse: LabHorse, options: { eligible?: boolean } = {}): ConformationRow[] {
  const breed = world.breedByCode.get(horse.breedCode)!;
  const genotype = parseGenotype(horse.genotype);
  const noise = noiseFor(horse.rngSeed, horse.environmentalNoise);
  const values = conformationValues(genotype, noise, realizationConfig(world), breed.ideal);
  const falloff = world.values.show_ideal_falloff;
  const bands = labelBands(world);
  // The horse page gates the WORD behind "has this horse started at least once" (slice 0022 §B3).
  // The lab shows it by default - every horse in a bench population is one you are inspecting, not
  // one you are being told about - and `--unshown` turns the gate back on.
  const eligible = options.eligible ?? true;

  return values.map((v) => {
    const target = breed.ideal![v.code]!.target;
    const pair = genotype.mendelian[TYPE_LOCUS_CODE[v.code]] ?? ['50', '50'];
    const targetRung = nearestRung(target);
    const alleleRungs: [number, number] = [rungForAllele(pair[0]), rungForAllele(pair[1])];
    return {
      code: v.code,
      expressed: v.expressed,
      target,
      traitScore: traitScoreFor(v.expressed, target, falloff),
      label: conformationLabelFor(v.expressed, target, falloff, bands, eligible),
      labelText: CONFORMATION_LABEL_TEXT[conformationLabelFor(v.expressed, target, falloff, bands, eligible)],
      alleleRungs,
      distanceRungs: [Math.abs(alleleRungs[0] - targetRung), Math.abs(alleleRungs[1] - targetRung)],
    };
  });
}

export interface AbilityRow {
  code: TraitCode;
  /** What a discipline class scores - mean of four alleles, clamped to the breed window, then aged. */
  expressed: number;
  /** Before the age curve: the genetic value the window clamps. */
  window: { floor: number; ceiling: number } | null;
  /** How far below the breed's own ceiling this horse sits, in points. */
  belowCeiling: number | null;
  label: ConformationLabel;
  labelText: string;
  /** All four alleles' rung values (two loci), the truth under the number. */
  alleleValues: number[];
  ratchetEligible: boolean;
}

export function abilityOf(world: World, horse: LabHorse, gameDay: number): AbilityRow[] {
  const breed = world.breedByCode.get(horse.breedCode)!;
  const genotype = parseGenotype(horse.genotype);
  const noise = noiseFor(horse.rngSeed, horse.environmentalNoise);
  const values = abilityValues(genotype, noise, ageYears(world, horse, gameDay), horse.coi, realizationConfig(world), breed.abilityRanges);
  const bands = labelBands(world);

  return values.map((v) => {
    const window = breed.abilityRanges[v.code] ?? null;
    const [locus1, locus2] = ABILITY_LOCUS_CODES[v.code];
    const p1 = genotype.mendelian[locus1] ?? ['50', '50'];
    const p2 = genotype.mendelian[locus2] ?? ['50', '50'];
    return {
      code: v.code,
      expressed: v.expressed,
      window,
      belowCeiling: window ? window.ceiling - v.expressed : null,
      label: abilityLabelFor(v.expressed, bands, true),
      labelText: CONFORMATION_LABEL_TEXT[abilityLabelFor(v.expressed, bands, true)],
      alleleValues: [Number(p1[0]), Number(p1[1]), Number(p2[0]), Number(p2[1])],
      ratchetEligible: breed.ratchetTraits.includes(v.code),
    };
  });
}

export function colourOf(world: World, horse: LabHorse, gameDay: number): Phenotype {
  return expressPhenotype(
    parseGenotype(horse.genotype),
    ageGameDays(horse, gameDay),
    world.values.game_days_per_year,
    deriveSeed(horse.rngSeed, 'pattern_expression'),
    world.values.pattern_penetrance
  );
}

/** The five conformation words plus the five ability words, as one flat map - what a summary table
 * counts. */
export function labelCountsOf(rows: { label: ConformationLabel }[]): Record<ConformationLabel, number> {
  const counts = { unknown: 0, poor: 0, weak: 0, acceptable: 0, good: 0, outstanding: 0 } as Record<ConformationLabel, number>;
  for (const row of rows) counts[row.label]++;
  return counts;
}
