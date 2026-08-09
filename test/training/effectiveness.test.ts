/** Slice 0027 §9 test 23 (§2.5, decision 6). Pure, no database. */
import { describe, expect, it } from 'vitest';
import { rollEffectiveness } from '../../src/engines/training/effectiveness';

describe('rollEffectiveness', () => {
  it('is a deterministic function of its own seed - same seed, same roll', () => {
    expect(rollEffectiveness(12345, 0.02)).toBe(rollEffectiveness(12345, 0.02));
  });

  it('falls inside [1 - spread, 1 + spread] for many seeds', () => {
    for (let seed = 0; seed < 500; seed++) {
      const v = rollEffectiveness(seed, 0.02);
      expect(v).toBeGreaterThanOrEqual(1 - 0.02);
      expect(v).toBeLessThan(1 + 0.02);
    }
  });

  it('different seeds produce different rolls (not a constant)', () => {
    const values = new Set<number>();
    for (let seed = 0; seed < 20; seed++) values.add(rollEffectiveness(seed, 0.02));
    expect(values.size).toBeGreaterThan(1);
  });
});
