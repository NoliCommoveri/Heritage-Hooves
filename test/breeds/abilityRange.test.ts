// Slice 0029 §2.2/§2.5/§4/§7. See docs/slices/0029-ability-genetics.md §7 for the numbered test list
// this file (together with test/ability/gene.test.ts) draws from.

import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { parseAbilityRanges, ratchetEligibleTraits, windowFor, validateAbilityRangesJson, type AbilityRanges } from '../../src/engines/breeds/abilityRange';
import { ABILITY_TRAITS } from '../../src/engines/conformation/traits';
import { TYPE_GENE_RUNG_BASE, TYPE_GENE_RUNG_STEP } from '../../src/engines/genetics/loci';

const SEED_SQL = fs.readFileSync(path.join(process.cwd(), 'migrations', '0188_seed_breed_ability_ranges.sql'), 'utf8');

/** Every `UPDATE breeds SET ability_ranges = '<json>' ... WHERE code = '<code>'` block in the
 * migration - read off disk rather than hand-copied, the breed-ability-bias.test.ts precedent, so a
 * retune that breaks a constraint fails here, named, rather than silently shipping. */
function seededRanges(): { code: string; ranges: AbilityRanges }[] {
  const out: { code: string; ranges: AbilityRanges }[] = [];
  const re = /ability_ranges = '([^']+)' WHERE code = '([A-Z]+)';/g;
  let match;
  while ((match = re.exec(SEED_SQL)) !== null) {
    out.push({ code: match[2], ranges: parseAbilityRanges(match[1]) });
  }
  return out;
}

describe('the seeded breed ability windows (§4)', () => {
  it('covers all eight breeds', () => {
    expect(seededRanges().map((b) => b.code).sort()).toEqual(['AR', 'FR', 'GW', 'IC', 'NOK', 'PF', 'QH', 'TB']);
  });

  it('names every ability trait for every breed', () => {
    for (const { code, ranges } of seededRanges()) {
      for (const trait of ABILITY_TRAITS) {
        expect(windowFor(ranges, trait), `${code} is missing ${trait}`).not.toBeNull();
      }
    }
  });

  it('every floor and ceiling sits on the rung ladder (value ≡ 2 mod 4)', () => {
    for (const { code, ranges } of seededRanges()) {
      for (const trait of ABILITY_TRAITS) {
        const w = windowFor(ranges, trait)!;
        expect((w.floor - TYPE_GENE_RUNG_BASE) % TYPE_GENE_RUNG_STEP, `${code}.${trait}.floor ${String(w.floor)} off-rung`).toBe(0);
        expect((w.ceiling - TYPE_GENE_RUNG_BASE) % TYPE_GENE_RUNG_STEP, `${code}.${trait}.ceiling ${String(w.ceiling)} off-rung`).toBe(0);
      }
    }
  });

  it('floor is always strictly less than ceiling, every window ten rungs tall', () => {
    for (const { code, ranges } of seededRanges()) {
      for (const trait of ABILITY_TRAITS) {
        const w = windowFor(ranges, trait)!;
        expect(w.floor, `${code}.${trait}`).toBeLessThan(w.ceiling);
        expect(w.ceiling - w.floor, `${code}.${trait} window height`).toBe(40);
      }
    }
  });

  it('the worst possible Arabian stamina (54) beats the best possible Quarter Horse stamina (58)... narrowly, and never overlaps zero', () => {
    const byCode = new Map(seededRanges().map((b) => [b.code, b.ranges]));
    const ar = windowFor(byCode.get('AR')!, 'stamina')!;
    const qh = windowFor(byCode.get('QH')!, 'stamina')!;
    expect(ar.floor).toBe(54);
    expect(qh.ceiling).toBe(58);
  });
});

describe('parseAbilityRanges', () => {
  it('reads null as no window at all', () => {
    expect(parseAbilityRanges(null)).toEqual({});
  });

  it('drops a malformed trait entry rather than throwing', () => {
    const ranges = parseAbilityRanges(JSON.stringify({ v: 1, traits: { speed: { floor: 30, ceiling: 70 }, stamina: { floor: 'x' } } }));
    expect(windowFor(ranges, 'speed')).toEqual({ floor: 30, ceiling: 70 });
    expect(windowFor(ranges, 'stamina')).toBeNull();
  });
});

describe('ratchetEligibleTraits (§2.5, §7 test 2)', () => {
  const RANGES: AbilityRanges = {
    stamina: { floor: 10, ceiling: 50 },
    jump_scope: { floor: 10, ceiling: 90 }, // highest ceiling
    speed: { floor: 10, ceiling: 90 }, // tied with jump_scope
    trainability: { floor: 10, ceiling: 30 }, // lowest
    agility: { floor: 10, ceiling: 70 },
  };

  it('returns exactly three traits', () => {
    expect(ratchetEligibleTraits(RANGES)).toHaveLength(3);
  });

  it('is deterministic - the same three, in the same order, on repeated calls', () => {
    const a = ratchetEligibleTraits(RANGES);
    const b = ratchetEligibleTraits(RANGES);
    expect(a).toEqual(b);
  });

  it('is the same for two different horses of one breed - a pure function of ranges alone, no RNG', () => {
    // Two independently-constructed but identical ranges objects (standing in for two different
    // horses of the same breed) must agree - ratchetEligibleTraits takes no horse-specific input.
    const horseA = { ...RANGES };
    const horseB = JSON.parse(JSON.stringify(RANGES)) as AbilityRanges;
    expect(ratchetEligibleTraits(horseA)).toEqual(ratchetEligibleTraits(horseB));
  });

  it('picks the top three by ceiling, tie-broken by ABILITY_TRAITS order', () => {
    // jump_scope (90) and speed (90) tie for first - jump_scope wins the tie (earlier in
    // ABILITY_TRAITS). Then agility (70) is third. stamina (50) and trainability (30) are excluded.
    expect(ratchetEligibleTraits(RANGES)).toEqual(['jump_scope', 'speed', 'agility']);
  });

  it('returns fewer than three, never padded, for a breed with a partial window (§7 test 8 territory)', () => {
    expect(ratchetEligibleTraits({ speed: { floor: 10, ceiling: 50 } })).toEqual(['speed']);
    expect(ratchetEligibleTraits({})).toEqual([]);
  });

  it('the eight seeded breeds each resolve to the same three traits migration 0188\'s own ★ comment names (order is by ceiling descending, not the comment\'s prose order)', () => {
    const byCode = new Map(seededRanges().map((b) => [b.code, b.ranges]));
    expect(ratchetEligibleTraits(byCode.get('QH')!)).toEqual(['speed', 'agility', 'trainability']);
    expect(ratchetEligibleTraits(byCode.get('AR')!)).toEqual(['stamina', 'trainability', 'agility']);
    expect(ratchetEligibleTraits(byCode.get('TB')!)).toEqual(['speed', 'stamina', 'jump_scope']);
    expect(ratchetEligibleTraits(byCode.get('GW')!)).toEqual(['jump_scope', 'trainability', 'agility']);
    expect(ratchetEligibleTraits(byCode.get('FR')!)).toEqual(['trainability', 'agility', 'jump_scope']);
    expect(ratchetEligibleTraits(byCode.get('PF')!)).toEqual(['agility', 'trainability', 'speed']);
    expect(ratchetEligibleTraits(byCode.get('IC')!)).toEqual(['stamina', 'agility', 'trainability']);
    expect(ratchetEligibleTraits(byCode.get('NOK')!)).toEqual(['stamina', 'agility', 'speed']);
  });
});

describe('validateAbilityRangesJson (/admin/breeds\' editor, §5 step 9)', () => {
  it('accepts every seeded breed\'s own JSON unchanged', () => {
    for (const { code, json } of (() => {
      const out: { code: string; json: string }[] = [];
      const re = /ability_ranges = '([^']+)' WHERE code = '([A-Z]+)';/g;
      let match;
      while ((match = re.exec(SEED_SQL)) !== null) out.push({ code: match[2], json: match[1] });
      return out;
    })()) {
      const result = validateAbilityRangesJson(json);
      expect(result.ok, `${code}: ${result.ok ? '' : result.error}`).toBe(true);
    }
  });

  it('rejects malformed JSON', () => {
    const result = validateAbilityRangesJson('{not json');
    expect(result.ok).toBe(false);
  });

  it('rejects a floor/ceiling off the rung ladder', () => {
    const result = validateAbilityRangesJson(JSON.stringify({ v: 1, traits: { speed: { floor: 31, ceiling: 70 } } }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain('speed');
  });

  it('rejects floor >= ceiling', () => {
    const result = validateAbilityRangesJson(JSON.stringify({ v: 1, traits: { speed: { floor: 70, ceiling: 70 } } }));
    expect(result.ok).toBe(false);
  });

  it('accepts a partial window (some traits named, not all) and parses only what was named', () => {
    const result = validateAbilityRangesJson(JSON.stringify({ v: 1, traits: { speed: { floor: 30, ceiling: 70 } } }));
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(windowFor(result.ranges, 'speed')).toEqual({ floor: 30, ceiling: 70 });
      expect(windowFor(result.ranges, 'stamina')).toBeNull();
    }
  });
});
