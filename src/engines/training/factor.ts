// Slice 0027 §2.2: a training level's multiplier, read off the resolved track's own ladder. Pure,
// no database access (CLAUDE.md §5.1) and no randomness at all (CLAUDE.md §5.2 has nothing to seed
// here) - like care, every value is a deterministic function of stored integers.

import { trackOf, type ProgrammeCode, type TrainingTrack } from './programmes';

/** One track's complete set of tunables (§2.2) - every value may differ between the two tracks, and
 * both are seeded identical only because nothing has measured them apart yet (§10.1). */
export interface TrainingTrackConfig {
  words: string[];
  factors: number[];
  programme_cost: number;
  programme_game_days: number;
  sessions_for_bonus_level: number;
  min_age_game_days: number;
  npc_level: number;
  market_factors: number[];
  workload_programme: number;
  workload_session: number;
  /** §2.5, decision 6: the effectiveness roll's half-width, e.g. 0.02 for a band of ~0.98-1.02. */
  effectiveness_spread: number;
}

export interface TrainingTracksConfig {
  groundwork: TrainingTrackConfig;
  in_saddle: TrainingTrackConfig;
}

/**
 * §2.2's ladder lookup. **There is no function that takes a level without a programme code** - that
 * signature is what would let the two tracks drift back into one (§2.2's own words; test 21 reads
 * this file's source to enforce it). A level outside the array clamps to the last entry rather than
 * throwing, the same forgiveness feedLevelDefinition already extends to an out-of-range stored value.
 */
export function trainingFactorFor(programmeCode: ProgrammeCode, level: number, tracks: TrainingTracksConfig): number {
  const track = trackOf(programmeCode);
  const factors = tracks[track].factors;
  const clamped = Math.max(0, Math.min(level, factors.length - 1));
  return factors[clamped];
}

/** §2.2's word lookup - the same clamp-to-last-entry forgiveness as the factor above, so a stored
 * level ahead of a shortened word list still reads something rather than throwing. */
export function trainingWordFor(programmeCode: ProgrammeCode, level: number, tracks: TrainingTracksConfig): string {
  const track = trackOf(programmeCode);
  const words = tracks[track].words;
  const clamped = Math.max(0, Math.min(level, words.length - 1));
  return words[clamped];
}

/**
 * §5.2: "highestTrainingLevel(rows, track) mirrors highestRankHeld's shape"
 * (src/engines/showing/eligibility.ts) - the horse's best level held *in that one track*, 0 for a
 * horse with no row there yet. Groundwork has at most one row to look at; In-Saddle takes the best
 * across every `saddle:<code>` row, since decision 5's per-discipline separation means a horse can
 * hold several at once and appraisal is deliberately not summing them (§5.2's own asymmetry).
 */
export function highestTrainingLevel(rows: { programme_code: string; level: number }[], track: TrainingTrack): number {
  let best = 0;
  for (const row of rows) {
    if (trackOf(row.programme_code) !== track) continue;
    if (row.level > best) best = row.level;
  }
  return best;
}
