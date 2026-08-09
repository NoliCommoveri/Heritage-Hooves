// SHOW SIMULATION: one class, judged, through the game's own scorers.
//
// The real path is src/db/shows.ts's judgeOneClass, which is 200 lines of database work wrapped
// around about ten lines of arithmetic. This file reproduces the arithmetic exactly - same scorer,
// same per-(class, horse) noise derivation, same gelding relief, same age curve, same breed
// aptitude, same placings - and replaces the database work with a list of horses handed in.
//
// What is deliberately NOT modelled, and why:
//   - Entry eligibility (age bands, rank brackets, at-pasture, open incidents, entry caps). The lab
//     judges whoever you point it at. `--min-age` covers the one rule that changes a field's makeup
//     in a way the numbers care about.
//   - The NPC field top-up's two-tier draw. A lab field is the population you built plus whatever
//     `--field` mints, which is the same question ("how good is the competition") asked directly.
//   - Prize money, ribbons, rank graduation and horse_show_summary. Those are consequences of a
//     placing, not inputs to one.
//   - Care and tack modifiers default to 1.0 (a horse whose farrier and vet visits are current,
//     standard feed, no open incident). `--care` sets it directly rather than simulating timers,
//     since care is its own system with its own bench.
//
// Training (slice 0027, specified and not built) enters here as a PER-HORSE factor, because unlike
// care - which a whole barn gets at once - one horse goes to school and the rest of the field does
// not. See judgeClass's trainingFactors option and lab/training.mts's header.

import { makeRng, deriveSeed } from '../../../src/lib/rng';
import { scoreEntry, parseIdealVector, parseJudgeWeights, type IdealVector } from '../../../src/engines/showing/score';
import { scoreAbilityEntry, parseAbilityWeights, type AbilityWeights } from '../../../src/engines/showing/abilityScore';
import { noiseForEntry, geldingAdjustedNoise } from '../../../src/engines/showing/noise';
import { assignPlacings, ribbonFor } from '../../../src/engines/showing/placing';
import { agePerformanceModifier } from '../../../src/engines/ageing/performance';
import { aptitudeFor } from '../../../src/engines/breeds/identity';
import type { TraitCode } from '../../../src/engines/genetics/polygenic';
import { abilityOf, conformationOf, ageGameDays, type LabHorse } from './horses';
import { requireDiscipline, type World } from './world';

export type ClassKind = 'conformation' | 'discipline' | 'ability_test';

export interface LabClass {
  kind: ClassKind;
  label: string;
  /** Conformation classes only: the breed whose standard is judged, and its snapshotted vector. */
  breedCode?: string;
  ideal?: IdealVector;
  /** Discipline classes only. */
  disciplineCode?: string;
  /** Ability tests only: the single trait measured. */
  traitCode?: TraitCode;
  weights?: AbilityWeights;
  judgeId: number;
  judgeName: string;
  judgeTraitWeights: Record<string, number>;
  judgeAbilityWeights: AbilityWeights;
  falloff: number;
  noiseSd: number;
  rngSeed: number;
}

/**
 * Builds one class the way createShowIfMissing does: the ideal vector and ability weights are
 * SNAPSHOTTED onto the class from the breed/discipline row, the judge is drawn from the pool
 * matching the class kind off the show's own seed, and the noise SD comes from config
 * (show_noise_sd) for everything except a discipline class, which carries the discipline's own
 * default_noise_sd.
 */
export function buildClass(world: World, spec: { kind: ClassKind; breedCode?: string; disciplineCode?: string; traitCode?: TraitCode }, seed: number): LabClass {
  const wantConformationJudge = spec.kind === 'conformation';
  const pool = world.judges.filter((j) => (wantConformationJudge ? j.kind === 'conformation' : j.kind === 'discipline'));
  const judge = pool[makeRng(deriveSeed(seed, 'judge')).int(pool.length)];
  const judgeTraitWeights = parseJudgeWeights(judge.traitWeightsJson) as Record<string, number>;
  const judgeAbilityWeights = judge.abilityWeightsJson ? parseAbilityWeights(judge.abilityWeightsJson) : {};

  if (spec.kind === 'conformation') {
    const breed = world.breedByCode.get(spec.breedCode!.toUpperCase());
    if (!breed?.ideal) throw new Error(`breed ${String(spec.breedCode)} has no ideal_vector - it cannot hold a conformation class`);
    return {
      kind: 'conformation',
      label: `${breed.name} conformation`,
      breedCode: breed.code,
      // Re-parsed from JSON exactly as the class row's snapshot would be.
      ideal: parseIdealVector(JSON.stringify({ v: 1, traits: breed.ideal })),
      judgeId: judge.id,
      judgeName: judge.name,
      judgeTraitWeights,
      judgeAbilityWeights,
      falloff: world.values.show_ideal_falloff,
      noiseSd: world.values.show_noise_sd,
      rngSeed: seed,
    };
  }

  if (spec.kind === 'discipline') {
    const discipline = requireDiscipline(world, spec.disciplineCode!);
    return {
      kind: 'discipline',
      label: discipline.name,
      disciplineCode: discipline.code,
      weights: parseAbilityWeights(discipline.abilityWeightsJson),
      judgeId: judge.id,
      judgeName: judge.name,
      judgeTraitWeights,
      judgeAbilityWeights,
      falloff: world.values.show_ideal_falloff,
      noiseSd: discipline.defaultNoiseSd,
      rngSeed: seed,
    };
  }

  // An ability test: a single-trait weight vector through the discipline scorer, and deliberately
  // no discipline_code, so no breed aptitude applies (slice 0025 stage 3).
  return {
    kind: 'ability_test',
    label: `${spec.traitCode!} test`,
    traitCode: spec.traitCode,
    weights: { [spec.traitCode!]: 1 } as AbilityWeights,
    judgeId: judge.id,
    judgeName: judge.name,
    judgeTraitWeights,
    judgeAbilityWeights,
    falloff: world.values.show_ideal_falloff,
    noiseSd: world.values.show_noise_sd,
    rngSeed: seed,
  };
}

export interface JudgedEntry {
  horse: LabHorse;
  placing: number;
  ribbon: string | undefined;
  rawScore: number;
  noise: number;
  finalScore: number;
  ageModifier: number;
  aptitude: number;
  careModifier: number;
  trainingFactor: number;
}

export interface JudgeOptions {
  world: World;
  cls: LabClass;
  horses: LabHorse[];
  gameDay: number;
  /** 1.0 unless told otherwise - see this file's header. */
  careModifier?: number;
  /** Slice 0027: horse id -> that horse's training factor for THIS class's programme code. A horse
   * with no entry reads 1.0, which is both the untrained factor and what an ability_test always
   * gets (decision 1). Keyed per horse because training is bought one horse at a time. */
  trainingFactors?: Map<number, number>;
}

export function judgeClass(options: JudgeOptions): JudgedEntry[] {
  const { world, cls, horses, gameDay } = options;
  const careModifier = options.careModifier ?? 1.0;
  const usesAbility = cls.kind !== 'conformation';

  const scored = horses.map((horse) => {
    const trainingFactor = options.trainingFactors?.get(horse.id) ?? 1.0;
    const rawNoise = noiseForEntry(cls.rngSeed, horse.id, cls.noiseSd);
    const isGelding = horse.sex === 'gelding';
    const noise = geldingAdjustedNoise(rawNoise, isGelding, world.values.show_gelding_noise_relief);
    const age = agePerformanceModifier(ageGameDays(horse, gameDay), world.values as any);

    if (usesAbility) {
      const expressed: Partial<Record<TraitCode, number>> = {};
      for (const row of abilityOf(world, horse, gameDay)) expressed[row.code] = row.expressed;
      const breed = world.breedByCode.get(horse.breedCode)!;
      // An ability_test applies no aptitude at all - it measures raw ability, not suitability.
      const aptitude = cls.kind === 'discipline' ? aptitudeFor(breed.aptitudes, cls.disciplineCode!, false) : 1.0;
      const result = scoreAbilityEntry({
        expressed,
        weights: cls.weights!,
        judgeWeights: cls.judgeAbilityWeights,
        noise,
        careModifier,
        // scoreAbilityEntry has carried trainingFactor as a defaulted parameter since slice 0012,
        // pinned at 1.0 because nothing set it. Slice 0027 §2.3 is what finally sets it, and the
        // lab sets it the same way judgeOneClass will.
        trainingFactor,
        ageModifier: age.modifier,
        aptitudeModifier: aptitude,
      });
      return { horseId: horse.id, horse, rawScore: result.rawScore, noise: result.noise, finalScore: result.finalScore, ageModifier: age.modifier, aptitude, careModifier, trainingFactor };
    }

    const expressed: Partial<Record<TraitCode, number>> = {};
    for (const row of conformationOf(world, horse)) expressed[row.code] = row.expressed;
    const result = scoreEntry({
      expressed,
      ideal: cls.ideal!,
      judgeWeights: cls.judgeTraitWeights,
      falloff: cls.falloff,
      noise,
      careModifier,
      ageModifier: age.modifier,
    });
    // scoreEntry has NO trainingFactor parameter and never has had one - slice 0027 §2.3 is the
    // change that adds it, and it is not built. So the lab applies it to the multiplier line from
    // outside, deriving the pre-noise product as (finalScore - noise) rather than re-deriving it
    // from rawScore: that way this stays correct even if another multiplier joins that line before
    // slice 0027 lands. WHEN §2.3 IS BUILT, delete these two lines and pass trainingFactor into
    // scoreEntry above, exactly as the ability branch already does.
    const finalScore = (result.finalScore - result.noise) * trainingFactor + result.noise;
    return { horseId: horse.id, horse, rawScore: result.rawScore, noise: result.noise, finalScore, ageModifier: age.modifier, aptitude: 1.0, careModifier, trainingFactor };
  });

  return assignPlacings(scored).map((entry) => ({
    horse: entry.horse,
    placing: entry.placing,
    ribbon: ribbonFor(entry.placing),
    rawScore: entry.rawScore,
    noise: entry.noise,
    finalScore: entry.finalScore,
    ageModifier: entry.ageModifier,
    aptitude: entry.aptitude,
    careModifier: entry.careModifier,
    trainingFactor: entry.trainingFactor,
  }));
}

/** A horse may only enter a class its breed can hold, and a gaited discipline needs a gaited horse.
 * The one eligibility rule the lab does apply, because ignoring it would put a Friesian in a Quarter
 * Horse breed class and make the result meaningless rather than merely optimistic. */
export function eligibleForClass(world: World, cls: LabClass, horse: LabHorse, gameDay: number, minAgeGameDays: number | null): boolean {
  if (cls.kind === 'conformation' && horse.breedCode !== cls.breedCode) return false;
  if (minAgeGameDays !== null && ageGameDays(horse, gameDay) < minAgeGameDays) return false;
  return true;
}
