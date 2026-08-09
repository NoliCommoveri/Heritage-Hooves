import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../../src/db/migrations';
import { parseAllelePool } from '../../src/engines/founding/pool';
import { generateCandidate } from '../../src/engines/founding/generate';
import { TRAITS } from '../../src/engines/genetics/polygenic';
import { ROBUSTNESS_TRAITS, CONFORMATION_TRAITS, ABILITY_TRAITS } from '../../src/engines/conformation/traits';
import { parseIdealVector, type IdealVector } from '../../src/engines/showing/score';
import { TYPE_LOCUS_CODE, nearestRung, rungValue } from '../../src/engines/conformation/typeGene';
import { ABILITY_LOCUS_CODES } from '../../src/engines/ability/gene';
import { parseAbilityRanges, ratchetEligibleTraits, type AbilityRanges } from '../../src/engines/breeds/abilityRange';

/**
 * Pulls one breed's founding_allele_pool JSON straight out of migration SQL, so these tests
 * exercise the pool this codebase actually ships rather than a hand-copied duplicate that could
 * quietly drift from it. Reads 0146_breed_pools_disease_loci.sql, not 0051/0014/0024/0114 - that
 * migration (docs/fixes/breed-disease-panels.md) rewrites every breed's whole pool to add the seven
 * new disease loci, so it is the final, authoritative state, the same way a later UPDATE always
 * supersedes the INSERT it followed.
 */
function poolJsonForBreed(code: string): string {
  const migrationName = '0146_breed_pools_disease_loci.sql';
  const migration = MIGRATIONS.find((m) => m.name === migrationName);
  if (!migration) throw new Error(`migration ${migrationName} not found`);
  const pattern = new RegExp(`founding_allele_pool = '(\\{[^']*\\})' WHERE code = '${code}'`);
  const match = migration.sql.match(pattern);
  if (!match) throw new Error(`pool not found for breed ${code} in ${migrationName}`);
  return match[1];
}

const QH_POOL = parseAllelePool(poolJsonForBreed('QH'));
const FR_POOL = parseAllelePool(poolJsonForBreed('FR'));

/** Slice 0019: the Quarter Horse's real ideal_vector, pulled from its own migration the same way
 * poolJsonForBreed pulls a pool - exercises the vector this codebase actually ships. The base four
 * traits come from 0035; head_profile is patched in separately via json_set in 0111 (slice 0021
 * §3.3), so it's merged in here the same way test/genetics/consistency.test.ts merges it. */
function qhIdealVector(): IdealVector {
  const migrationName = '0035_seed_qh_ideal_vector.sql';
  const migration = MIGRATIONS.find((m) => m.name === migrationName);
  if (!migration) throw new Error(`migration ${migrationName} not found`);
  const match = migration.sql.match(/ideal_vector = '(\{[^']*\})'/);
  if (!match) throw new Error(`ideal_vector not found in ${migrationName}`);
  const ideal = parseIdealVector(match[1]);

  const headProfileMigrationName = '0111_breeds_head_profile_ideal.sql';
  const headProfileMigration = MIGRATIONS.find((m) => m.name === headProfileMigrationName);
  if (!headProfileMigration) throw new Error(`migration ${headProfileMigrationName} not found`);
  const headProfileMatch = headProfileMigration.sql.match(
    /json_set\(ideal_vector,\s*'\$\.traits\.head_profile',\s*json\('(\{[^']*\})'\)\)\s*WHERE code = 'QH'/
  );
  if (!headProfileMatch) throw new Error(`QH head_profile patch not found in ${headProfileMigrationName}`);
  ideal.head_profile = JSON.parse(headProfileMatch[1]) as { target: number; weight: number };

  return ideal;
}
const QH_IDEAL = qhIdealVector();

/** Slice 0029 §2.2/§2.6: the Quarter Horse's real ability_ranges, pulled from its own migration the
 * same way qhIdealVector pulls the conformation one - exercises the window this codebase actually
 * ships. Migration 0188's own comment names its ratchet-eligible top three as speed/trainability/
 * agility. */
function qhAbilityRanges(): AbilityRanges {
  const migrationName = '0188_seed_breed_ability_ranges.sql';
  const migration = MIGRATIONS.find((m) => m.name === migrationName);
  if (!migration) throw new Error(`migration ${migrationName} not found`);
  const match = migration.sql.match(/ability_ranges = '([^']+)' WHERE code = 'QH';/);
  if (!match) throw new Error(`QH ability_ranges not found in ${migrationName}`);
  return parseAbilityRanges(match[1]);
}
const QH_ABILITY_RANGES = qhAbilityRanges();
const QH_ABILITY_ELIGIBLE = ratchetEligibleTraits(QH_ABILITY_RANGES);

/** Slice 0014 §6.3's golden bit strings for seed 777777, QH_POOL, abilityOneChance 0.5,
 * robustnessOneChance 0.5 - captured once, unrecoverable after the fact (see the describe block
 * below that first asserted them). Shared with slice 0019's own regression tests, which need the
 * same fixed point to prove a specialist overwrite disturbs no other trait's draw. */
const GOLDEN_BITS_777777: Record<string, string> = {
  neck_length: '10111001100000000010',
  shoulder_angle: '10011100001110001111',
  back_length: '10100011101000111000',
  hock_set: '11101001000001101100',
  stamina: '11010110010101010001',
  jump_scope: '10010110001101000101',
  speed: '00110100100110110101',
  trainability: '11111101101101000100',
  fertility: '10001111111011001101',
  agility: '01000010000001011100',
};

describe('generateCandidate - Hardy-Weinberg', () => {
  it('two independent draws at population frequency produce Hardy-Weinberg proportions', () => {
    // QH's E locus: E .55 / e .45 -> EE ~30%, Ee ~50%, ee ~20%.
    let ee = 0;
    let ee2 = 0; // heterozygous count
    let eeHomRecessive = 0;
    const n = 10000;
    for (let i = 0; i < n; i++) {
      const { genotype } = generateCandidate({ pool: QH_POOL, abilityOneChance: 0.5, robustnessOneChance: 0.5, ageMinGameDays: 1000, ageMaxGameDays: 1000, seed: i });
      const [a1, a2] = genotype.mendelian.E;
      if (a1 === 'E' && a2 === 'E') ee++;
      else if (a1 === 'e' && a2 === 'e') eeHomRecessive++;
      else ee2++;
    }
    expect(ee / n).toBeCloseTo(0.3, 1);
    expect(ee2 / n).toBeCloseTo(0.5, 1);
    expect(eeHomRecessive / n).toBeCloseTo(0.2, 1);
  });
});

describe('generateCandidate - Friesian pool', () => {
  it('every candidate is black or chestnut, never bay, cream-diluted or grey', () => {
    const n = 5000;
    let chestnutCount = 0;
    for (let i = 0; i < n; i++) {
      const { genotype } = generateCandidate({ pool: FR_POOL, abilityOneChance: 0.5, robustnessOneChance: 0.5, ageMinGameDays: 1000, ageMaxGameDays: 1000, seed: i });
      expect(genotype.mendelian.A).toEqual(['a', 'a']); // fixed - bay is impossible
      expect(genotype.mendelian.CR).toEqual(['cr', 'cr']); // fixed - no dilution
      expect(genotype.mendelian.G).toEqual(['g', 'g']); // fixed - no grey
      const [e1, e2] = genotype.mendelian.E;
      if (e1 === 'e' && e2 === 'e') chestnutCount++;
    }
    // e at 8% -> ee at roughly 0.64%, "one foal in 150" per slice 0005 §5.3.
    const rate = chestnutCount / n;
    expect(rate).toBeGreaterThan(0);
    expect(rate).toBeLessThan(0.02);
  });
});

describe('generateCandidate - quality bands', () => {
  function meanPotential(abilityOneChance: number, n: number, seedOffset: number): number {
    let total = 0;
    for (let i = 0; i < n; i++) {
      const { genotype } = generateCandidate({
        pool: QH_POOL,
        abilityOneChance,
        robustnessOneChance: 0.5,
        ageMinGameDays: 1000,
        ageMaxGameDays: 1000,
        seed: seedOffset + i,
      });
      total += [...genotype.polygenic.speed].filter((c) => c === '1').length;
    }
    return total / n;
  }

  it('mean potential is strictly low < mid < high', () => {
    const n = 3000;
    const low = meanPotential(0.42, n, 1_000_000);
    const mid = meanPotential(0.5, n, 2_000_000);
    const high = meanPotential(0.58, n, 3_000_000);
    expect(low).toBeLessThan(mid);
    expect(mid).toBeLessThan(high);
  });

  it('the bands overlap: a low-band candidate can exceed the high-band mean', () => {
    // High-band mean is ~11.6 (Binomial(20, 0.58)). Over a few thousand low-band draws, at least
    // one should clear it - if not, the bands are separating tiers rather than shifting them.
    let sawOutlier = false;
    for (let i = 0; i < 4000; i++) {
      const { genotype } = generateCandidate({ pool: QH_POOL, abilityOneChance: 0.42, robustnessOneChance: 0.5, ageMinGameDays: 1000, ageMaxGameDays: 1000, seed: 5_000_000 + i });
      const potential = [...genotype.polygenic.speed].filter((c) => c === '1').length;
      if (potential > 11.6) {
        sawOutlier = true;
        break;
      }
    }
    expect(sawOutlier).toBe(true);
  });
});

describe('generateCandidate - determinism', () => {
  it('the same seed produces byte-identical candidates', () => {
    const a = generateCandidate({ pool: QH_POOL, abilityOneChance: 0.5, robustnessOneChance: 0.5, ageMinGameDays: 1440, ageMaxGameDays: 2880, seed: 424242 });
    const b = generateCandidate({ pool: QH_POOL, abilityOneChance: 0.5, robustnessOneChance: 0.5, ageMinGameDays: 1440, ageMaxGameDays: 2880, seed: 424242 });
    expect(a).toEqual(b);
  });

  it('age lands within the requested range', () => {
    for (let i = 0; i < 200; i++) {
      const { ageGameDays } = generateCandidate({ pool: QH_POOL, abilityOneChance: 0.5, robustnessOneChance: 0.5, ageMinGameDays: 1440, ageMaxGameDays: 2880, seed: i });
      expect(ageGameDays).toBeGreaterThanOrEqual(1440);
      expect(ageGameDays).toBeLessThanOrEqual(2880);
    }
  });
});

// Slice 0014 §2.8/§10 test 10: a raised quality band must not also make founding stock sounder -
// robustness draws at the fixed robustness_one_chance regardless of what abilityOneChance is set
// to. Slice 0028 §2.3/§2.5 changes what "quality band" drives for a CONFORMATION trait: its 20-bit
// polygenic block is now a flat, band-independent modifier too (CONFORMATION_MODIFIER_ONE_CHANCE),
// since conformation quality comes from the type-gene deal (qualityBand/breedIdealVector) instead -
// so this test now asserts three axes stay properly separated: robustness fixed, conformation's
// polygenic modifier flat, and ability (which still reads abilityOneChance) rides the band up.
describe('generateCandidate - robustness and conformation both ignore the quality band (slice 0028 §2.3/§2.5)', () => {
  it('robustness and conformation traits stay near 10/20 at a high abilityOneChance while ability rides the band up', () => {
    const n = 2000;
    let robustnessTotal = 0;
    let robustnessCount = 0;
    let conformationTotal = 0;
    let conformationCount = 0;
    let abilityTotal = 0;
    let abilityCount = 0;
    for (let i = 0; i < n; i++) {
      const { genotype } = generateCandidate({
        pool: QH_POOL,
        abilityOneChance: 0.9,
        robustnessOneChance: 0.5,
        ageMinGameDays: 1000,
        ageMaxGameDays: 1000,
        seed: 6_000_000 + i,
      });
      for (const trait of ROBUSTNESS_TRAITS) {
        robustnessTotal += [...genotype.polygenic[trait]].filter((c) => c === '1').length;
        robustnessCount++;
      }
      for (const trait of CONFORMATION_TRAITS) {
        conformationTotal += [...genotype.polygenic[trait]].filter((c) => c === '1').length;
        conformationCount++;
      }
      for (const trait of ABILITY_TRAITS) {
        abilityTotal += [...genotype.polygenic[trait]].filter((c) => c === '1').length;
        abilityCount++;
      }
    }
    const robustnessMean = robustnessTotal / robustnessCount;
    const conformationMean = conformationTotal / conformationCount;
    const abilityMean = abilityTotal / abilityCount;
    expect(robustnessMean).toBeGreaterThan(9);
    expect(robustnessMean).toBeLessThan(11);
    expect(conformationMean).toBeGreaterThan(9);
    expect(conformationMean).toBeLessThan(11);
    expect(abilityMean).toBeGreaterThan(17);
  });
});

// Slice 0014 §6.3/§10 test 11: TRAITS is append-only precisely so appending never perturbs an
// earlier trait's draw sequence. These strings were captured from generateCandidate at the moment
// foot_robustness/joint_robustness/ligament_robustness were appended (seed 777777, the QH pool,
// abilityOneChance 0.5) - they cannot be recovered after the fact, so this is the one test that
// proves §6.3's reproducibility claim rather than asserting it in a comment.
describe('generateCandidate - appending robustness traits changed no earlier draw (slice 0014 §6.3)', () => {
  it("a fixed seed's earlier trait bit strings are unchanged by the traits appended after them", () => {
    const { genotype } = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1440,
      ageMaxGameDays: 2880,
      seed: 777777,
    });
    for (const [trait, bits] of Object.entries(GOLDEN_BITS_777777)) {
      expect(genotype.polygenic[trait], trait).toBe(bits);
    }
    // Sanity: the fixed strings above must actually be 20 characters (TRAIT_STRING_LENGTH) - a
    // typo here would otherwise pass by accident if the real value happened to start the same way.
    for (const trait of TRAITS.slice(0, 10)) {
      expect(genotype.polygenic[trait]?.length).toBe(20);
    }
  });
});

// Slice 0019 §10, updated for slice 0029: neither specialist writes to the polygenic block any
// more - the conformation specialist upgrades a Mendelian type-gene allele (typeGene.ts's
// applySpecialistUpgrade) and the ability specialist upgrades a Mendelian ability-gene allele
// (ability/gene.ts's applyAbilitySpecialistUpgrade), so seed 777777's golden bit strings (slice
// 0014 §6.3) must hold for EVERY trait, with no carve-out, regardless of which specialists fire.
describe('generateCandidate - specialists never touch the polygenic block (slice 0019 §7/§10, slice 0029 §2.6)', () => {
  it('every trait keeps its golden bits with both the conformation and ability specialist active', () => {
    const { genotype, specialistTraits } = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1440,
      ageMaxGameDays: 2880,
      seed: 777777,
      breedIdealVector: QH_IDEAL,
      breedAbilityRanges: QH_ABILITY_RANGES,
    });
    expect(specialistTraits.conformation).not.toBeNull();
    expect(specialistTraits.ability).not.toBeNull();
    for (const [trait, bits] of Object.entries(GOLDEN_BITS_777777)) {
      expect(genotype.polygenic[trait], trait).toBe(bits);
    }
  });

  it('a candidate with neither breedIdealVector nor breedAbilityRanges reproduces the golden bits exactly, unchanged', () => {
    const { genotype, specialistTraits } = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1440,
      ageMaxGameDays: 2880,
      seed: 777777,
    });
    expect(specialistTraits).toEqual({ conformation: null, ability: null });
    for (const [trait, bits] of Object.entries(GOLDEN_BITS_777777)) {
      expect(genotype.polygenic[trait], trait).toBe(bits);
    }
  });
});

describe('generateCandidate - Part A conformation specialist (slice 0019 §3)', () => {
  it('is deterministic: same seed picks the same trait and the same bits', () => {
    const params = {
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 42,
      breedIdealVector: QH_IDEAL,
    };
    const a = generateCandidate(params);
    const b = generateCandidate(params);
    expect(a).toEqual(b);
    expect(a.specialistTraits.conformation).not.toBeNull();
  });

  it('lands the specialist trait exactly on its breed target rung, for every trait in the ideal vector (slice 0028 §2.6)', () => {
    // §2.6: the specialist is now an UPGRADE of an already-dealt type-gene allele to the breed's
    // exact target rung - not the old polygenic-block overwrite this test used to check.
    for (const trait of CONFORMATION_TRAITS) {
      let picked = 0;
      for (let seed = 0; seed < 20 && picked < 4; seed++) {
        // roundRobinIndex cycles deterministically - sweep it explicitly rather than hunting for a
        // seed that happens to land on this trait, since the trait assignment no longer depends on
        // the seed at all (§2.6: assigned round-robin, not drawn per horse).
        const index = CONFORMATION_TRAITS.indexOf(trait);
        const { genotype, specialistTraits } = generateCandidate({
          pool: QH_POOL,
          abilityOneChance: 0.5,
          robustnessOneChance: 0.5,
          ageMinGameDays: 1000,
          ageMaxGameDays: 1000,
          seed,
          roundRobinIndex: index,
          breedIdealVector: QH_IDEAL,
        });
        expect(specialistTraits.conformation).toBe(trait);
        picked++;
        // QH_IDEAL is read straight from migration 0035's raw pre-ladder seed (this file's own
        // qhIdealVector comment), which is never itself snapped onto a rung the way migration 0177
        // snaps the live breeds.ideal_vector - so the target this test compares against has to go
        // through the same nearestRung/rungValue round-trip the engine itself applies.
        const target = rungValue(nearestRung(QH_IDEAL[trait]!.target));
        const [a, b] = genotype.mendelian[TYPE_LOCUS_CODE[trait]];
        expect([Number(a), Number(b)]).toContain(target);
      }
      expect(picked, `expected to see ${trait} chosen at least once`).toBeGreaterThan(0);
    }
  });

  it('no ideal vector (seven of the eight breeds today) skips Part A entirely - the common path, not an edge case', () => {
    const withNull = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 999,
      breedIdealVector: null,
    });
    const withUndefined = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 999,
    });
    expect(withNull.specialistTraits.conformation).toBeNull();
    expect(withNull).toEqual(withUndefined);
  });
});

describe('generateCandidate - the ability specialist (slice 0029 §2.4/§2.6)', () => {
  it('is deterministic: same seed and roundRobinIndex pick the same trait and the same upgrade', () => {
    const params = {
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 42,
      breedAbilityRanges: QH_ABILITY_RANGES,
    };
    const a = generateCandidate(params);
    const b = generateCandidate(params);
    expect(a).toEqual(b);
    expect(a.specialistTraits.ability).not.toBeNull();
  });

  it("round-robins across the breed's own top-three ratchet-eligible traits, in ratchetEligibleTraits order - never stamina or jump_scope for the Quarter Horse", () => {
    expect(QH_ABILITY_ELIGIBLE).toEqual(['speed', 'agility', 'trainability']);
    for (let i = 0; i < 9; i++) {
      const { specialistTraits } = generateCandidate({
        pool: QH_POOL,
        abilityOneChance: 0.5,
        robustnessOneChance: 0.5,
        ageMinGameDays: 1000,
        ageMaxGameDays: 1000,
        seed: 1,
        roundRobinIndex: i,
        breedAbilityRanges: QH_ABILITY_RANGES,
      });
      expect(specialistTraits.ability).toBe(QH_ABILITY_ELIGIBLE[i % QH_ABILITY_ELIGIBLE.length]);
    }
  });

  it('lands the specialist allele exactly on the breed ceiling, for every ratchet-eligible trait', () => {
    for (const trait of QH_ABILITY_ELIGIBLE) {
      const index = QH_ABILITY_ELIGIBLE.indexOf(trait);
      const ceiling = QH_ABILITY_RANGES[trait]!.ceiling;
      const [locus1Code, locus2Code] = ABILITY_LOCUS_CODES[trait];
      for (let seed = 0; seed < 30; seed++) {
        const { genotype, specialistTraits } = generateCandidate({
          pool: QH_POOL,
          abilityOneChance: 0.5,
          robustnessOneChance: 0.5,
          ageMinGameDays: 1000,
          ageMaxGameDays: 1000,
          seed,
          roundRobinIndex: index,
          breedAbilityRanges: QH_ABILITY_RANGES,
        });
        expect(specialistTraits.ability).toBe(trait);
        const values = [...genotype.mendelian[locus1Code], ...genotype.mendelian[locus2Code]].map(Number);
        expect(Math.max(...values)).toBe(ceiling);
      }
    }
  });

  it('a breed with no ability_ranges skips the specialist entirely - the common path for a breed still undecided', () => {
    const withEmpty = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 999,
      breedAbilityRanges: {},
    });
    const withUndefined = generateCandidate({
      pool: QH_POOL,
      abilityOneChance: 0.5,
      robustnessOneChance: 0.5,
      ageMinGameDays: 1000,
      ageMaxGameDays: 1000,
      seed: 999,
    });
    expect(withEmpty.specialistTraits.ability).toBeNull();
    expect(withEmpty).toEqual(withUndefined);
  });
});
