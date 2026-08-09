// Slice 0029 §2.1-§2.6, ratchet rule per "Addendum to Slice 0029 - the ratchet's allele-selection
// rule" (2026-08-08). See docs/slices/0029-ability-genetics.md §7 and the addendum's §5 for the
// numbered test list this file draws from.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_ABILITY_PAIR_SPECS,
  ABILITY_LOCUS_CODES,
  abilityAlleleBuckets,
  dealAbilityForBand,
  applyAbilitySpecialistUpgrade,
  applyAbilityBaselineRatchet,
  applyAbilityCareRatchet,
  type AbilityLociPair,
  type AbilityLociPairs,
  type AbilityRatchetConfig,
} from '../../src/engines/ability/gene';
import { abilityGeneticValue } from '../../src/engines/conformation/model';
import { rungForAllele, nearestRung, alleleForRung } from '../../src/engines/conformation/typeGene';
import { ABILITY_TRAITS } from '../../src/engines/conformation/traits';
import { makeRng } from '../../src/lib/rng';
import { combine } from '../../src/engines/genetics/inheritance';
import { GENOTYPE_VERSION, type Genotype, type AllelePair } from '../../src/engines/genetics/genotype';
import { parseAbilityRanges, type AbilityRanges, type AbilityWindow } from '../../src/engines/breeds/abilityRange';

const SEED_SQL = fs.readFileSync(path.join(process.cwd(), 'migrations', '0188_seed_breed_ability_ranges.sql'), 'utf8');

const RATCHET_CFG: AbilityRatchetConfig = { worstRungs: 1, randomDraws: 2 };

// A representative ten-rung window, matching every seeded breed's own height (§4).
const WINDOW: AbilityWindow = { floor: 18, ceiling: 58 };
const RANGES_ONE_TRAIT: AbilityRanges = { speed: WINDOW };

function genotypeFromPairs(pairs: AbilityLociPairs): Genotype {
  const mendelian: Record<string, AllelePair> = {};
  for (const trait of ABILITY_TRAITS) {
    const dealt = pairs[trait];
    if (!dealt) continue;
    const [l1, l2] = ABILITY_LOCUS_CODES[trait];
    mendelian[l1] = dealt.locus1;
    mendelian[l2] = dealt.locus2;
  }
  return { v: GENOTYPE_VERSION, mendelian, polygenic: {} };
}

function rungsOf(pair: AbilityLociPair): [number, number, number, number] {
  return [rungForAllele(pair.locus1[0]), rungForAllele(pair.locus1[1]), rungForAllele(pair.locus2[0]), rungForAllele(pair.locus2[1])];
}

function maxRung(pair: AbilityLociPair): number {
  return Math.max(...rungsOf(pair));
}

function minRung(pair: AbilityLociPair): number {
  return Math.min(...rungsOf(pair));
}

/** Multiset symmetric-difference size - robust to duplicate values, unlike a positional or
 * sorted-array compare. 0 means identical multisets; 2 means exactly one value was swapped for
 * another (one removed, one added). */
function multisetDiffCount(a: number[], b: number[]): number {
  const freq = new Map<number, number>();
  for (const x of a) freq.set(x, (freq.get(x) ?? 0) + 1);
  for (const x of b) freq.set(x, (freq.get(x) ?? 0) - 1);
  let diff = 0;
  for (const v of freq.values()) diff += Math.abs(v);
  return diff;
}

describe('abilityAlleleBuckets (§2.4)', () => {
  it('on a ten-rung window, is exactly four buckets: [0,2] [3,5] [6,8] [9,10]', () => {
    expect(abilityAlleleBuckets(10)).toEqual([
      [0, 2],
      [3, 5],
      [6, 8],
      [9, 10],
    ]);
  });
});

describe('dealAbilityForBand (§2.4/§7 test 3)', () => {
  it('deals only the traits present in ranges - a missing trait is left out entirely (§7 test 8)', () => {
    const rng = makeRng(1);
    const dealt = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.mid, RANGES_ONE_TRAIT, rng);
    expect(Object.keys(dealt)).toEqual(['speed']);
  });

  it('an empty ranges deals nothing at all', () => {
    const rng = makeRng(1);
    expect(dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.mid, {}, rng)).toEqual({});
  });

  it('no dealt allele, over 10,000 draws across every band, ever falls outside its own window (§7 test 3)', () => {
    for (const band of ['low', 'mid', 'high'] as const) {
      for (let seed = 1; seed <= 10000; seed++) {
        const rng = makeRng(seed * 7 + 1);
        const dealt = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS[band], RANGES_ONE_TRAIT, rng);
        const pair = dealt.speed!;
        expect(minRung(pair)).toBeGreaterThanOrEqual(nearestRung(WINDOW.floor));
        expect(maxRung(pair)).toBeLessThanOrEqual(nearestRung(WINDOW.ceiling));
      }
    }
  });

  it('a high-band deal sits closer to the ceiling on average than a low-band deal', () => {
    let highSum = 0;
    let lowSum = 0;
    const n = 1000;
    for (let seed = 1; seed <= n; seed++) {
      const high = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.high, RANGES_ONE_TRAIT, makeRng(seed * 3 + 1));
      const low = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, RANGES_ONE_TRAIT, makeRng(seed * 3 + 2));
      highSum += abilityGeneticValue(genotypeFromPairs(high), 'speed', 0, WINDOW, 0);
      lowSum += abilityGeneticValue(genotypeFromPairs(low), 'speed', 0, WINDOW, 0);
    }
    expect(highSum / n).toBeGreaterThan(lowSum / n + 10);
  });
});

describe('the band guarantee across all eight seeded breeds (§7 test 6)', () => {
  const codes = ['QH', 'AR', 'TB', 'GW', 'FR', 'PF', 'IC', 'NOK'];

  it('a high-band horse\'s mean expressed value on its best trait exceeds a low-band horse\'s by at least 10 points, for every breed', () => {
    for (const code of codes) {
      const re = new RegExp(`ability_ranges = '([^']+)' WHERE code = '${code}';`);
      const match = re.exec(SEED_SQL);
      const ranges = parseAbilityRanges(match![1]);

      const n = 300;
      let highSum = 0;
      let lowSum = 0;
      for (let seed = 1; seed <= n; seed++) {
        const highPairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.high, ranges, makeRng(seed * 11 + 1));
        const lowPairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, ranges, makeRng(seed * 11 + 2));
        const highGenotype = genotypeFromPairs(highPairs);
        const lowGenotype = genotypeFromPairs(lowPairs);
        const highBest = Math.max(...ABILITY_TRAITS.map((t) => abilityGeneticValue(highGenotype, t, 0, ranges[t] ?? null, 0)));
        const lowBest = Math.max(...ABILITY_TRAITS.map((t) => abilityGeneticValue(lowGenotype, t, 0, ranges[t] ?? null, 0)));
        highSum += highBest;
        lowSum += lowBest;
      }
      expect(highSum / n, `${code}: high ${String(highSum / n)} vs low ${String(lowSum / n)}`).toBeGreaterThan(lowSum / n + 10);
    }
  });
});

describe('applyAbilitySpecialistUpgrade (§2.6/§7 test 10)', () => {
  it('an Arabian speed specialist never exceeds its window ceiling (70)', () => {
    const arabianSpeed: AbilityRanges = { speed: { floor: 30, ceiling: 70 } };
    for (let seed = 1; seed <= 200; seed++) {
      const pairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, arabianSpeed, makeRng(seed));
      applyAbilitySpecialistUpgrade(pairs, arabianSpeed, 'speed');
      expect(maxRung(pairs.speed!)).toBeLessThanOrEqual(nearestRung(70));
      // At least one allele lands exactly on the ceiling - the upgrade actually moved something.
      expect(maxRung(pairs.speed!)).toBe(nearestRung(70));
    }
  });

  it('returns null for a trait with no window, or one that was never dealt', () => {
    expect(applyAbilitySpecialistUpgrade({}, {}, 'speed')).toBeNull();
    expect(applyAbilitySpecialistUpgrade({}, RANGES_ONE_TRAIT, 'speed')).toBeNull();
  });

  it('moves only ONE allele of the four - the multiset of rung values changes by at most one swap', () => {
    for (let seed = 1; seed <= 50; seed++) {
      const pairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, RANGES_ONE_TRAIT, makeRng(seed));
      const before = rungsOf(pairs.speed!);
      applyAbilitySpecialistUpgrade(pairs, RANGES_ONE_TRAIT, 'speed');
      const after = rungsOf(pairs.speed!);
      // 0 if the closest allele was already exactly at the ceiling (no-op); 2 if one value was
      // swapped for the ceiling value (one removed, one added) - never more.
      expect(multisetDiffCount(before, after)).toBeLessThanOrEqual(2);
    }
  });
});

describe('the ratchet (addendum §2): worst allele always +1, plus 2 random with-replacement draws among the other three', () => {
  it('baseline touches exactly one of the breed\'s ratchet-eligible traits', () => {
    const ranges: AbilityRanges = {
      stamina: WINDOW,
      jump_scope: WINDOW,
      speed: WINDOW,
      trainability: WINDOW,
      agility: WINDOW,
    };
    const pairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, ranges, makeRng(1));
    const chosen = applyAbilityBaselineRatchet(pairs, ranges, RATCHET_CFG, makeRng(2));
    expect(chosen).not.toBeNull();
    expect(['stamina', 'jump_scope', 'speed', 'trainability', 'agility']).toContain(chosen);
  });

  it('care ratchets all three eligible traits, baseline ratchets one - the same foal seed picks the same baseline trait every time (§7 test 9)', () => {
    const ranges: AbilityRanges = {
      stamina: WINDOW,
      jump_scope: WINDOW,
      speed: WINDOW,
      trainability: WINDOW,
      agility: WINDOW,
    };
    for (let seed = 1; seed <= 30; seed++) {
      const pairsA = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, ranges, makeRng(seed));
      const pairsB = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, ranges, makeRng(seed));
      const chosenA = applyAbilityBaselineRatchet(pairsA, ranges, RATCHET_CFG, makeRng(seed + 1000));
      const chosenB = applyAbilityBaselineRatchet(pairsB, ranges, RATCHET_CFG, makeRng(seed + 1000));
      expect(chosenA).toBe(chosenB);
      expect(pairsA).toEqual(pairsB);

      const carePairs = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.low, ranges, makeRng(seed));
      const careChosen = applyAbilityCareRatchet(carePairs, ranges, RATCHET_CFG, makeRng(seed + 2000));
      expect(careChosen).toHaveLength(3);
      expect(new Set(careChosen).size).toBe(3);
    }
  });

  it("the addendum's own worked example: worst always moves, and total rungs moved is worstRungs + randomDraws when nothing clamps", () => {
    // Four alleles far from the ceiling (window height 40, floor 18/ceiling 58 -> 10 rungs) so a
    // 3-rung total ratchet event can never clamp: 16/24/28/42 (rungs 4/6/7/10 wait - use values well
    // inside the window with room above them).
    const pairs: AbilityLociPairs = { speed: { locus1: ['22', '26'], locus2: ['30', '34'] } }; // rungs 5,6,7,8 - ceiling rung is 14 (58)
    const before: [number, number, number, number] = [
      rungForAllele(pairs.speed!.locus1[0]),
      rungForAllele(pairs.speed!.locus1[1]),
      rungForAllele(pairs.speed!.locus2[0]),
      rungForAllele(pairs.speed!.locus2[1]),
    ];
    applyAbilityBaselineRatchet(pairs, RANGES_ONE_TRAIT, RATCHET_CFG, makeRng(7));
    const after: [number, number, number, number] = [
      rungForAllele(pairs.speed!.locus1[0]),
      rungForAllele(pairs.speed!.locus1[1]),
      rungForAllele(pairs.speed!.locus2[0]),
      rungForAllele(pairs.speed!.locus2[1]),
    ];
    const totalMoved = after.reduce((sum, r, i) => sum + (r - before[i]), 0);
    expect(totalMoved).toBe(RATCHET_CFG.worstRungs + RATCHET_CFG.randomDraws);
    // The worst (lowest) of the four originals must have moved at least worstRungs.
    const worstIdx = before.indexOf(Math.min(...before));
    expect(after[worstIdx] - before[worstIdx]).toBeGreaterThanOrEqual(RATCHET_CFG.worstRungs);
  });

  it('never overshoots the ceiling - not even when three of four alleles already sit at it (§7 test 5, the addendum\'s named case)', () => {
    const ceilingRung = nearestRung(WINDOW.ceiling);
    const ceilingAllele = alleleForRung(nearestRung(WINDOW.ceiling));
    for (let seed = 1; seed <= 200; seed++) {
      const pairs: AbilityLociPairs = {
        speed: { locus1: [ceilingAllele, ceilingAllele], locus2: [ceilingAllele, '18'] }, // three at ceiling, one at floor (the "worst")
      };
      applyAbilityBaselineRatchet(pairs, RANGES_ONE_TRAIT, RATCHET_CFG, makeRng(seed));
      expect(maxRung(pairs.speed!)).toBeLessThanOrEqual(ceilingRung);
      expect(minRung(pairs.speed!)).toBeGreaterThanOrEqual(nearestRung(WINDOW.floor));
    }
  });

  it('a foal already all-at-ceiling is left completely unchanged by the ratchet', () => {
    const ceilingRung = nearestRung(WINDOW.ceiling);
    const ceilingAllele = alleleForRung(ceilingRung);
    const pairs: AbilityLociPairs = { speed: { locus1: [ceilingAllele, ceilingAllele], locus2: [ceilingAllele, ceilingAllele] } };
    const before = JSON.parse(JSON.stringify(pairs)) as AbilityLociPairs;
    applyAbilityBaselineRatchet(pairs, RANGES_ONE_TRAIT, RATCHET_CFG, makeRng(99));
    expect(pairs).toEqual(before);
  });
});

describe('breeding integration: Mendelian inheritance respects the window end to end (§7 test 4)', () => {
  function genotypeAllAt(rungAllele: string): Genotype {
    return {
      v: GENOTYPE_VERSION,
      mendelian: { ST1: [rungAllele, rungAllele], ST2: [rungAllele, rungAllele] },
      polygenic: { stamina: '1'.repeat(20) }, // max positive modifier - the hardest case to stay clamped against
    };
  }

  it('a foal bred from two parents homozygous at the ceiling never exceeds the ceiling', () => {
    const window: AbilityWindow = { floor: 18, ceiling: 58 };
    const ceilingAllele = alleleForRung(nearestRung(58));
    const sire = genotypeAllAt(ceilingAllele);
    const dam = genotypeAllAt(ceilingAllele);
    for (let seed = 1; seed <= 100; seed++) {
      const foal = combine(sire, dam, seed);
      const value = abilityGeneticValue(foal, 'stamina', 500, window, 0.1); // extreme positive noise on top
      expect(value).toBeLessThanOrEqual(58);
    }
  });

  it('a foal bred from two parents homozygous at the floor never falls below the floor', () => {
    const window: AbilityWindow = { floor: 18, ceiling: 58 };
    const floorAllele = alleleForRung(nearestRung(18));
    const sire: Genotype = { v: GENOTYPE_VERSION, mendelian: { ST1: [floorAllele, floorAllele], ST2: [floorAllele, floorAllele] }, polygenic: { stamina: '0'.repeat(20) } };
    const dam: Genotype = { v: GENOTYPE_VERSION, mendelian: { ST1: [floorAllele, floorAllele], ST2: [floorAllele, floorAllele] }, polygenic: { stamina: '0'.repeat(20) } };
    for (let seed = 1; seed <= 100; seed++) {
      const foal = combine(sire, dam, seed);
      const value = abilityGeneticValue(foal, 'stamina', -500, window, 0.1); // extreme negative noise on top
      expect(value).toBeGreaterThanOrEqual(18);
    }
  });
});

describe('cross-breed clamp (§2.2, §7 test 7)', () => {
  it("a horse carrying high-window alleles is clamped to a NARROWER window when read against it - the registry breed decides, not the alleles' own origin", () => {
    // Alleles near 94 (a Thoroughbred speed specialist's territory) read against the Arabian speed
    // window (30-70) instead - the "laundering" loophole §2.2 closes.
    const genotype: Genotype = { v: GENOTYPE_VERSION, mendelian: { SP1: ['94', '94'], SP2: ['94', '94'] }, polygenic: {} };
    const arabianSpeedWindow: AbilityWindow = { floor: 30, ceiling: 70 };
    expect(abilityGeneticValue(genotype, 'speed', 0, arabianSpeedWindow, 0.1)).toBe(70);
  });
});

describe('null ability_ranges: still generates, not judged (§7 test 8)', () => {
  it('deals nothing and expresses unclamped (1..99) when the breed has no window at all', () => {
    const dealt = dealAbilityForBand(DEFAULT_ABILITY_PAIR_SPECS.high, {}, makeRng(1));
    expect(dealt).toEqual({});
    const genotype = genotypeFromPairs(dealt);
    // Missing-locus rule -> homozygous 50 at both loci -> mean 50. No polygenic entry either ->
    // missing-trait rule reads potential 0 -> modifier (0-10)*0.1 = -1 -> 49. No window, so nothing
    // clamps it beyond the ordinary 1..99 bound.
    expect(abilityGeneticValue(genotype, 'speed', 0, null, 0.1)).toBe(49);
    expect(abilityGeneticValue(genotype, 'speed', 500, null, 0.1)).toBe(99);
    expect(abilityGeneticValue(genotype, 'speed', -500, null, 0.1)).toBe(1);
  });

  it('the baseline and care ratchets do nothing for a breed with no eligible traits', () => {
    const pairs: AbilityLociPairs = {};
    expect(applyAbilityBaselineRatchet(pairs, {}, RATCHET_CFG, makeRng(1))).toBeNull();
    expect(applyAbilityCareRatchet(pairs, {}, RATCHET_CFG, makeRng(1))).toEqual([]);
  });
});
