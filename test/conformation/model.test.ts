import { describe, expect, it } from 'vitest';
import {
  realization,
  expressedValue,
  rollEnvironmentalNoise,
  legacyEnvironmentalNoise,
  noiseFor,
  serializeNoise,
  conformationValues,
  conformationGeneticValue,
  abilityGeneticValue,
  abilityValues,
  type RealizationConfig,
} from '../../src/engines/conformation/model';
import { anchorFor, ABILITY_TRAITS, CONFORMATION_TRAITS } from '../../src/engines/conformation/traits';
import type { Genotype } from '../../src/engines/genetics/genotype';
import { TRAITS } from '../../src/engines/genetics/polygenic';
import type { IdealVector } from '../../src/engines/showing/score';

const CONFIG: RealizationConfig = {
  conformation_maturity_years: 5,
  conformation_realization_at_birth: 0.55,
  inbreeding_depression_factor: 1.0,
  conformation_modifier_step: 0.1,
  ability_modifier_step: 0.1,
};

// A full five-trait ideal vector, target 50 (the ladder's own middle rung) on every trait - the
// missing-locus default (a hand-created or legacy genotype's type pair) then always reads as
// exactly on target, which is what most of these tests want.
const FULL_IDEAL: IdealVector = {
  neck_length: { target: 50, weight: 1 },
  shoulder_angle: { target: 50, weight: 1 },
  back_length: { target: 50, weight: 1 },
  hock_set: { target: 50, weight: 1 },
  head_profile: { target: 50, weight: 1 },
};

describe('expressedValue: golden values (worked example from slice 0006 §4.4)', () => {
  // The genetic value here is illustrative (68, matching §4.4's worked example) - this describe
  // block is about realization()/expressedValue()'s own mechanics, which are generic over how the
  // genetic value was computed. conformationGeneticValue/abilityGeneticValue are tested separately,
  // below.
  const gv = 68;

  it('newborn, partway and mature', () => {
    const anchor = anchorFor('neck_length');
    expect(anchor).toBe(50);

    expect(expressedValue(gv, realization(0, 0, CONFIG), anchor)).toBe(60);
    expect(expressedValue(gv, realization(2, 0, CONFIG), anchor)).toBe(63);
    expect(expressedValue(gv, realization(5, 0, CONFIG), anchor)).toBe(68);
  });

  // Slice 0006 §4.4's own prose claims this reads 66 - that arithmetic doesn't hold up: realization
  // at COI 0.25, inbreeding_depression_factor 1.0, is 1 * (1 - 0.25) = 0.75, so the expressed value
  // is round(50 + 18 * 0.75) = round(63.5) = 64, not 66. The formula in §4.3 is unambiguous and its
  // own three-row table (60/63/68) checks out exactly against it, so 64 - not the prose's 66 - is
  // what a faithful implementation of the written formula produces. Flagged in the build summary.
  it('a full-sibling mating (COI 0.25) reads 64 at maturity, per the formula in §4.3 (not the 66 the prose asserts)', () => {
    const anchor = anchorFor('neck_length');
    expect(expressedValue(gv, realization(5, 0.25, CONFIG), anchor)).toBe(64);
  });
});

describe('bidirectionality', () => {
  it('a low and a high genetic value sit symmetrically about 50 at every age', () => {
    const anchor = anchorFor('neck_length');

    // 2.5 is deliberately excluded: at that exact age this pair's realization lands both sides
    // precisely on a .5 boundary, and Math.round's round-half-up behaviour (not a bug in the
    // formula) rounds both away from 50 by the same direction rather than mirroring - a rounding
    // artifact of picking this exact test pair, not something the model needs to guard against.
    for (const ageYears of [0, 1, 3, 5, 10]) {
      const r = realization(ageYears, 0, CONFIG);
      const lowExpressed = expressedValue(30, r, anchor);
      const highExpressed = expressedValue(70, r, anchor);
      expect(lowExpressed - 50).toBe(-(highExpressed - 50));
    }
  });
});

describe('legacy fallback', () => {
  it('is stable across calls, and unaffected by conformation_noise_sd', () => {
    const seed = 424242;
    const a = legacyEnvironmentalNoise(seed);
    const b = legacyEnvironmentalNoise(seed);
    expect(a).toEqual(b);

    // noiseFor(null) must route through the legacy fallback regardless of what noiseSd the caller
    // would otherwise roll fresh horses with - this file draws its own fixed SD, never config's.
    const viaNoiseFor = noiseFor(seed, null);
    expect(viaNoiseFor).toEqual(a);
  });

  it('a null environmental_noise and a stored one are read differently', () => {
    const seed = 99;
    const rolled = rollEnvironmentalNoise(seed, 6);
    const stored = serializeNoise(rolled);
    expect(noiseFor(seed, stored)).toEqual(rolled);
  });
});

describe('full siblings differ', () => {
  it('two foals from the same pairing with different seeds get different genetic values', () => {
    // No mendelian entries (missing-locus rule -> homozygous 50 at both ability loci), heterozygous
    // polygenic tie-breaker - only noise varies, which is enough to separate the eight seeds.
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: { stamina: '1'.repeat(10) + '0'.repeat(10) } };
    const values: number[] = [];
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const noise = rollEnvironmentalNoise(seed, 6);
      values.push(abilityGeneticValue(genotype, 'stamina', noise.stamina, null, 0.1));
    }
    expect(new Set(values).size).toBeGreaterThan(1);
  });
});

// Slice 0028 §2.3/§2.4.
describe('conformationValues', () => {
  it('only ever returns the five conformation traits, never ability or hidden', () => {
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: {} };
    const noise = rollEnvironmentalNoise(1, 0.5);
    const values = conformationValues(genotype, noise, CONFIG, FULL_IDEAL);
    expect(values.map((v) => v.code)).toEqual(['neck_length', 'shoulder_angle', 'back_length', 'hock_set', 'head_profile']);
  });

  it('returns nothing at all for a breed with no ideal_vector - "still generates, not judged"', () => {
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: {} };
    const noise = rollEnvironmentalNoise(1, 0.5);
    expect(conformationValues(genotype, noise, CONFIG, null)).toEqual([]);
  });

  it('skips a trait absent from a partial ideal vector, rather than judging it against a fabricated 50', () => {
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: {} };
    const noise = rollEnvironmentalNoise(1, 0.5);
    const partial: IdealVector = { neck_length: { target: 50, weight: 1 } };
    const values = conformationValues(genotype, noise, CONFIG, partial);
    expect(values.map((v) => v.code)).toEqual(['neck_length']);
  });

  it('a hand-created/legacy genotype (missing type locus) reads exactly on target - the middle rung', () => {
    // No mendelian.NL/SA/BL/HS/HP entries at all -> getMendelianPair's missing-locus rule reads
    // ["50","50"], and with target 50 that is dead on. With zero noise and a 50/50 polygenic split
    // (potential 10) the modifier is also exactly 0.
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: { neck_length: '1'.repeat(10) + '0'.repeat(10) } };
    const zeroNoise = rollEnvironmentalNoise(1, 0);
    const values = conformationValues(genotype, zeroNoise, CONFIG, FULL_IDEAL);
    const neckLength = values.find((v) => v.code === 'neck_length')!;
    expect(neckLength.expressed).toBe(50);
  });

  it('matureExpressed always equals expressed - conformation is not realized by age (§2.4)', () => {
    const genotype: Genotype = { v: 1, mendelian: { NL: ['30', '70'] }, polygenic: {} };
    const noise = rollEnvironmentalNoise(5, 0.5);
    const values = conformationValues(genotype, noise, CONFIG, FULL_IDEAL);
    for (const v of values) expect(v.matureExpressed).toBe(v.expressed);
  });

  it('draws one noise value per trait in TRAITS order, reproducibly from the same seed', () => {
    const a = rollEnvironmentalNoise(777, 6);
    const b = rollEnvironmentalNoise(777, 6);
    expect(a).toEqual(b);
    expect(Object.keys(a)).toEqual([...TRAITS]);
  });
});

describe('conformationGeneticValue (slice 0028 §2.3)', () => {
  it('shows the allele FURTHER from target, not the closer one (faults dominant)', () => {
    // Target 50, pair 46/58: 46 is 4 off, 58 is 8 off - 58 is worse and must show.
    const genotype: Genotype = { v: 1, mendelian: { NL: ['46', '58'] }, polygenic: {} };
    const value = conformationGeneticValue(genotype, 'neck_length', 0, 50, 0.1);
    // modifier at potential 0 (no polygenic entry -> missing-trait rule reads all zeros) is
    // (0 - 10) * 0.1 = -1, so 58 - 1 = 57.
    expect(value).toBe(57);
  });

  it('a homozygous-at-target pair reads exactly on target regardless of the modifier direction', () => {
    const genotype: Genotype = { v: 1, mendelian: { NL: ['50', '50'] }, polygenic: { neck_length: '1'.repeat(10) + '0'.repeat(10) } };
    // potential 10 -> modifier (10-10)*0.1 = 0.
    const value = conformationGeneticValue(genotype, 'neck_length', 0, 50, 0.1);
    expect(value).toBe(50);
  });

  it('the polygenic modifier is bounded to +/-1.0 at modifierStep 0.1 (potential 0..20)', () => {
    const worst: Genotype = { v: 1, mendelian: { NL: ['50', '50'] }, polygenic: { neck_length: '0'.repeat(20) } };
    const best: Genotype = { v: 1, mendelian: { NL: ['50', '50'] }, polygenic: { neck_length: '1'.repeat(20) } };
    expect(conformationGeneticValue(worst, 'neck_length', 0, 50, 0.1)).toBe(49);
    expect(conformationGeneticValue(best, 'neck_length', 0, 50, 0.1)).toBe(51);
  });
});

// Slice 0012 §11 item 2/3.
describe('ABILITY_TRAITS', () => {
  it('is exactly stamina, jump_scope, speed, trainability, agility, in TRAITS order', () => {
    expect(ABILITY_TRAITS).toEqual(['stamina', 'jump_scope', 'speed', 'trainability', 'agility']);
  });

  it('is disjoint from CONFORMATION_TRAITS', () => {
    for (const t of ABILITY_TRAITS) expect(CONFORMATION_TRAITS).not.toContain(t);
  });
});

describe('abilityGeneticValue (slice 0029 §2.3)', () => {
  it('is the mean of all four alleles across both loci, plus the polygenic tie-breaker', () => {
    // locus1 = [10,30], locus2 = [50,70] -> mean = (10+30+50+70)/4 = 40. potential 10 -> modifier 0.
    const genotype: Genotype = { v: 1, mendelian: { ST1: ['10', '30'], ST2: ['50', '70'] }, polygenic: { stamina: '1'.repeat(10) + '0'.repeat(10) } };
    expect(abilityGeneticValue(genotype, 'stamina', 0, null, 0.1)).toBe(40);
  });

  it('a missing-locus genotype reads all four alleles as the ladder middle rung, 50', () => {
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: { stamina: '1'.repeat(10) + '0'.repeat(10) } };
    expect(abilityGeneticValue(genotype, 'stamina', 0, null, 0.1)).toBe(50);
  });

  it('clamps to 1..99 with no window', () => {
    const low: Genotype = { v: 1, mendelian: { ST1: ['2', '2'], ST2: ['2', '2'] }, polygenic: { stamina: '0'.repeat(20) } };
    const high: Genotype = { v: 1, mendelian: { ST1: ['98', '98'], ST2: ['98', '98'] }, polygenic: { stamina: '1'.repeat(20) } };
    expect(abilityGeneticValue(low, 'stamina', -500, null, 0.1)).toBe(1);
    expect(abilityGeneticValue(high, 'stamina', 500, null, 0.1)).toBe(99);
  });

  it('clamps to the breed window when given one, even though the raw value would clear it (§2.2)', () => {
    const genotype: Genotype = { v: 1, mendelian: { ST1: ['98', '98'], ST2: ['98', '98'] }, polygenic: {} };
    expect(abilityGeneticValue(genotype, 'stamina', 0, { floor: 18, ceiling: 58 }, 0.1)).toBe(58);
    expect(abilityGeneticValue(genotype, 'stamina', -500, { floor: 18, ceiling: 58 }, 0.1)).toBe(18);
  });
});

describe('abilityValues', () => {
  it('returns exactly the five ability traits, fertility excluded', () => {
    const genotype: Genotype = { v: 1, mendelian: {}, polygenic: {} };
    const noise = rollEnvironmentalNoise(1, 6);
    const values = abilityValues(genotype, noise, 5, 0, CONFIG, {});
    expect(values.map((v) => v.code)).toEqual([...ABILITY_TRAITS]);
  });

  it('anchors at 0, so a horse at half realization expresses half its genetic value, not something pulled toward 50', () => {
    // Homozygous 70 at both agility loci, potential 10 (modifier 0) -> genetic value exactly 70.
    const genotype: Genotype = {
      v: 1,
      mendelian: { AG1: ['70', '70'], AG2: ['70', '70'] },
      polygenic: { agility: '1'.repeat(10) + '0'.repeat(10) },
    };
    const zeroNoise = {
      neck_length: 0,
      shoulder_angle: 0,
      back_length: 0,
      hock_set: 0,
      stamina: 0,
      jump_scope: 0,
      speed: 0,
      trainability: 0,
      fertility: 0,
      agility: 0,
      foot_robustness: 0,
      joint_robustness: 0,
      ligament_robustness: 0,
      head_profile: 0,
    };
    const gv = abilityGeneticValue(genotype, 'agility', 0, null, 0.1);
    expect(gv).toBe(70);

    // realization 0.5 at some age/COI combination - construct one directly via the formula rather
    // than hunting for an age that lands exactly on it.
    const halfConfig: RealizationConfig = {
      conformation_maturity_years: 10,
      conformation_realization_at_birth: 0,
      inbreeding_depression_factor: 0,
      conformation_modifier_step: 0.1,
      ability_modifier_step: 0.1,
    };
    const values = abilityValues(genotype, zeroNoise, 5, 0, halfConfig, {}); // realization = 0 + (1-0)*(5/10) = 0.5
    const agilityRow = values.find((v) => v.code === 'agility')!;
    expect(agilityRow.expressed).toBe(Math.round(gv * 0.5));
    expect(agilityRow.expressed).not.toBe(Math.round(50 + (gv - 50) * 0.5)); // the bidirectional formula would give a different number
  });

  it('clamps to the horse\'s own breed window when one is passed', () => {
    const genotype: Genotype = { v: 1, mendelian: { SP1: ['98', '98'], SP2: ['98', '98'] }, polygenic: {} };
    const zeroNoise = rollEnvironmentalNoise(1, 0);
    const mature: RealizationConfig = { ...CONFIG, conformation_realization_at_birth: 1.0 };
    const values = abilityValues(genotype, zeroNoise, 10, 0, mature, { speed: { floor: 30, ceiling: 70 } });
    const speedRow = values.find((v) => v.code === 'speed')!;
    expect(speedRow.expressed).toBeLessThanOrEqual(70);
  });
});
