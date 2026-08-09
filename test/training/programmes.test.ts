/**
 * Slice 0027 §9 tests 1, 2, 16, 17, 21 (phase 1) - pure engine tests, no database.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { trainingProgrammeForClass, trackOf } from '../../src/engines/training/programmes';
import { trainingFactorFor, trainingWordFor, type TrainingTracksConfig } from '../../src/engines/training/factor';

const TRACKS: TrainingTracksConfig = {
  groundwork: {
    words: ['Untrained', 'Halterbroke', 'Mannered', 'Polished', 'Finished'],
    factors: [1.0, 1.02, 1.035, 1.05, 1.06],
    programme_cost: 250,
    programme_game_days: 90,
    sessions_for_bonus_level: 5,
    min_age_game_days: 360,
    npc_level: 2,
    market_factors: [1.0, 1.03, 1.06, 1.1, 1.14],
    workload_programme: 1,
    workload_session: 0.5,
    effectiveness_spread: 0.02,
  },
  in_saddle: {
    words: ['Untrained', 'Started', 'Working', 'Schooled', 'Polished'],
    factors: [1.0, 1.01, 1.02, 1.03, 1.04],
    programme_cost: 250,
    programme_game_days: 90,
    sessions_for_bonus_level: 5,
    min_age_game_days: 360,
    npc_level: 2,
    market_factors: [1.0, 1.03, 1.06, 1.1, 1.14],
    workload_programme: 1,
    workload_session: 0.5,
    effectiveness_spread: 0.02,
  },
};

describe('trainingProgrammeForClass (§2.1, test 2)', () => {
  it('resolves both conformation class types to groundwork', () => {
    expect(trainingProgrammeForClass('breed_conformation', null)).toBe('groundwork');
    expect(trainingProgrammeForClass('young_conformation', null)).toBe('groundwork');
  });

  it('resolves a discipline class to its own saddle:<code> key', () => {
    expect(trainingProgrammeForClass('discipline', 'dressage')).toBe('saddle:dressage');
    expect(trainingProgrammeForClass('discipline', 'barrels')).toBe('saddle:barrels');
  });

  it('returns null for ability_test - decision 1, training never reaches it', () => {
    expect(trainingProgrammeForClass('ability_test', null)).toBeNull();
  });
});

describe('trackOf', () => {
  it('reads groundwork for the literal key and in_saddle for any saddle: prefix', () => {
    expect(trackOf('groundwork')).toBe('groundwork');
    expect(trackOf('saddle:dressage')).toBe('in_saddle');
    expect(trackOf('saddle:barrels')).toBe('in_saddle');
  });

  it('throws on a code shaped like neither prefix - a data-integrity bug, not a case to handle', () => {
    expect(() => trackOf('nonsense')).toThrow();
  });
});

describe('trainingFactorFor (§2.2, test 1)', () => {
  it("returns 1.0 at level 0 for both tracks", () => {
    expect(trainingFactorFor('groundwork', 0, TRACKS)).toBe(1.0);
    expect(trainingFactorFor('saddle:dressage', 0, TRACKS)).toBe(1.0);
  });

  it("reads each track's own factors array", () => {
    expect(trainingFactorFor('groundwork', 4, TRACKS)).toBe(1.06);
    expect(trainingFactorFor('saddle:dressage', 4, TRACKS)).toBe(1.04);
  });

  it('clamps an out-of-range level to the top entry rather than throwing', () => {
    expect(trainingFactorFor('groundwork', 99, TRACKS)).toBe(1.06);
    expect(trainingFactorFor('groundwork', -1, TRACKS)).toBe(1.0);
  });
});

describe('trainingWordFor', () => {
  it("reads each track's own word list", () => {
    expect(trainingWordFor('groundwork', 2, TRACKS)).toBe('Mannered');
    expect(trainingWordFor('saddle:jumping', 2, TRACKS)).toBe('Working');
  });
});

describe('the two ladders are read independently (test 20)', () => {
  it('differing factors arrays produce differing results for the same level', () => {
    expect(trainingFactorFor('groundwork', 3, TRACKS)).not.toBe(trainingFactorFor('saddle:x', 3, TRACKS));
  });
});

describe('source-reading guards', () => {
  const FACTOR_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src', 'engines', 'training', 'factor.ts'), 'utf8');
  const MODEL_SOURCE = fs.readFileSync(path.join(process.cwd(), 'src', 'engines', 'conformation', 'model.ts'), 'utf8');

  // Test 21: trainingFactorFor cannot be called without a programme code - a level-only overload
  // is exactly how the two tracks would quietly merge back into one, and no behavioural test can
  // catch an overload nobody has called yet.
  it('trainingFactorFor is exported with a programmeCode as its first parameter', () => {
    expect(FACTOR_SOURCE).toMatch(/export function trainingFactorFor\(programmeCode: ProgrammeCode, level: number, tracks: TrainingTracksConfig\)/);
  });

  // Test 16: realization() takes three arguments, and conformationValues never mentions it -
  // slice 0028 §4 rule 2 and slice 0027 §2.4 in one assertion.
  it('realization() takes exactly three arguments (ageYears, coi, config)', () => {
    const match = MODEL_SOURCE.match(/export function realization\(([^)]*)\)/);
    expect(match, 'realization() not found').not.toBeNull();
    const params = match![1].split(',').map((p) => p.trim());
    expect(params).toHaveLength(3);
    expect(params[0]).toMatch(/^ageYears/);
    expect(params[1]).toMatch(/^coi/);
    expect(params[2]).toMatch(/^config/);
  });

  it('conformationValues never calls realization()', () => {
    const start = MODEL_SOURCE.indexOf('export function conformationValues');
    expect(start).toBeGreaterThan(-1);
    const nextFn = MODEL_SOURCE.indexOf('\nexport function', start + 1);
    const body = nextFn === -1 ? MODEL_SOURCE.slice(start) : MODEL_SOURCE.slice(start, nextFn);
    expect(body).not.toContain('realization(');
  });
});
