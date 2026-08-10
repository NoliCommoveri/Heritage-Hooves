// TRAINING (slice 0027) - built 2026-08-09 (migrations 0197-0201; src/engines/training/programmes.ts
// and factor.ts). This file's own numbers are now INERT: ensureTrainingTracks (below) only injects
// DEFAULT_TRAINING_TRACKS when config has no `training_tracks` row, and the real migration always
// seeds one, so every command already reads the shipped config through the ordinary --set path with
// no help from this file. It is kept rather than deleted because the SHAPE functions
// (trainingProgrammeForClass / trackOf / trainingFactorFor / trainingWordFor) are still a hand-kept
// copy of src/engines/training/programmes.ts and factor.ts rather than an import of them - doing
// that swap is real, low-risk cleanup owed to a future session (see point 2 below), not done here
// because phase 2 asked for a measurement pass, not a lab refactor.
//
// ------------------------------------------------------------------------------------------
// WHY THIS FILE EXISTS AT ALL, GIVEN THE LAB'S OWN RULE THAT IT COPIES NOTHING
//
// horse-lab's whole claim is that it imports the real engines and applies the real migrations, so
// it cannot go stale the way breeding-lab.mjs did. Training breaks that in one place and one place
// only: there is no src/engines/training/ yet and no `training_tracks` row in config, because the
// slice that creates both has not been built. Slice 0027 §10.3 asks the lab for exactly this
// addition anyway, and §11.2 cannot be answered without it - the point of measuring is to settle
// the numbers BEFORE they are committed to a migration.
//
// So this file carries two things, and it is worth being precise about which is which:
//
//   1. THE NUMBERS (DEFAULT_TRAINING_TRACKS). A copy of slice 0027 §2.2's proposed config blob.
//      This copy is used ONLY while config has no `training_tracks` key. The moment migration 0201
//      seeds one, ensureTrainingTracks stops injecting and every command reads the real row - no
//      edit here. That is the drift guard: this copy expires by itself.
//
//   2. THE SHAPE (trainingProgrammeForClass / trackOf / trainingFactorFor). A copy of §2.1 and
//      §2.2's engine, which now ALSO exists as src/engines/training/programmes.ts and factor.ts.
//      Still owed: DELETE those three functions here and import them instead - they are
//      deliberately written with the same names and the same signatures so that is a one-line
//      change per import, and the slice's own tests (§9 tests 1, 2, 21) already cover them.
//
// Point 1 is resolved (the numbers below are inert - see the top of this header). Point 2 is not;
// a training number out of this lab is a real measurement of the shipped game either way, because
// it is read through the real config row, not through the copy below.
// ------------------------------------------------------------------------------------------
//
// WHAT THIS FILE DOES NOT MODEL, deliberately, matching the lab's own scope note:
//   - programme length, cost, sessions, the tick stage and the turn cost. The lab never simulates
//     money, turns or the tick, so `programme_cost`, `programme_game_days` and
//     `sessions_for_bonus_level` are carried here so --set can reach them and `world` can list
//     them, and nothing measures them. They are a pace-and-price question, not a balance question.
//   - `market_factors` (§5.2). appraise() is not in the lab.
//   - `workload_programme` / `workload_session` (§5.1). Incidents are not in the lab.
//   - `effectiveness_spread` (§2.5, decision 6 - added 2026-08-09, after this file was first
//     written). It is carried here so --set and `world` can reach it, same as the pace-and-price
//     group above, but no command draws from it: the lab has no per-programme rng_seed to derive
//     from (it measures a nominated horse at a chosen level, not a specific enrolment), and the
//     band is deliberately half a ladder rung - too small to show up against 200-400 judgings of
//     sampling noise anyway. Head-to-head win-share numbers from this file are therefore a
//     same-effectiveness comparison; the real game's per-programme roll is not part of what's
//     being measured here.
// Those four groups are real tunables and this tool is silent on them. Only `factors` and
// `npc_level` change who wins a class, and those are the two the lab measures.

import type { ClassKind } from './shows.mts';

export type TrackName = 'groundwork' | 'in_saddle';

export interface TrainingTrack {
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
  /** §2.5, decision 6 - carried but not drawn from; see the file header. */
  effectiveness_spread: number;
}

export type TrainingTracks = Record<TrackName, TrainingTrack>;

/**
 * Slice 0027 §2.2's proposed defaults, verbatim, and migration 0201's intended payload. Used only
 * when config has no `training_tracks` key of its own - see this file's header.
 *
 * The two tracks are seeded IDENTICAL on purpose. That is the honest starting position (nothing has
 * measured them apart), not a claim that they are the same thing: §10.2's measurements already say
 * the factors almost certainly should differ, and the `training` command is what shows by how much.
 */
export const DEFAULT_TRAINING_TRACKS: TrainingTracks = {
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
};

/**
 * Puts the proposed blob into config.values if - and only if - the migrations have not seeded one.
 * Called from loadWorld BEFORE overrides are applied, which is what makes
 * `--set training_tracks.groundwork.factors=[...]` reach it through the ordinary config path with
 * no special case anywhere.
 *
 * Returns whether the lab supplied it, so every run header can say so out loud rather than letting
 * a proposal be read as a measurement of the shipped game.
 */
export function ensureTrainingTracks(values: Record<string, any>): boolean {
  if (values.training_tracks !== undefined) return false;
  values.training_tracks = JSON.parse(JSON.stringify(DEFAULT_TRAINING_TRACKS)) as TrainingTracks;
  return true;
}

/**
 * Slice 0027 §2.1. The ONE mapping from a class to the programme that trains for it. A null return
 * is decision 1's whole enforcement: an ability test reads no training, ever, and there is no second
 * place that has to remember to exclude itself.
 *
 * The per-discipline return is decision 5's whole enforcement: a jumper entering a dressage class
 * looks up 'saddle:dressage', finds no row, and is judged Untrained. No branch, no check.
 */
export function trainingProgrammeForClass(kind: ClassKind, disciplineCode?: string): string | null {
  if (kind === 'conformation') return 'groundwork';
  if (kind === 'discipline') return `saddle:${String(disciplineCode)}`;
  return null; // ability_test
}

/** The track is the prefix and nothing else - §2.1's reason for a prefixed key over a second column. */
export function trackOf(programmeCode: string): TrackName {
  return programmeCode === 'groundwork' ? 'groundwork' : 'in_saddle';
}

export function trackConfig(values: Record<string, any>, track: TrackName): TrainingTrack {
  const tracks = values.training_tracks as TrainingTracks | undefined;
  const resolved = tracks?.[track];
  if (!resolved) throw new Error(`config.training_tracks has no "${track}" entry`);
  return resolved;
}

/** The last index of a track's ladder - 4 today, and a config edit rather than a code change (§2.2). */
export function topLevel(values: Record<string, any>, track: TrackName): number {
  return trackConfig(values, track).factors.length - 1;
}

/**
 * §2.2's engine, which will become src/engines/training/factor.ts. It takes a PROGRAMME CODE and not
 * a bare level, on purpose: a level-only signature is how the two tracks would quietly merge back
 * into one (slice 0027 §9 test 21 exists to stop exactly that).
 *
 * An out-of-range level clamps to the last entry rather than throwing - feedLevelDefinition's own
 * forgiveness, so a stored level that outlives a shortened ladder never breaks a judging.
 */
export function trainingFactorFor(programmeCode: string, level: number, values: Record<string, any>): number {
  const factors = trackConfig(values, trackOf(programmeCode)).factors;
  return factors[Math.max(0, Math.min(factors.length - 1, Math.round(level)))];
}

export function trainingWordFor(programmeCode: string, level: number, values: Record<string, any>): string {
  const words = trackConfig(values, trackOf(programmeCode)).words;
  return words[Math.max(0, Math.min(words.length - 1, Math.round(level)))];
}

/**
 * Accepts a level the way a person would type one on a command line: a number (`3`), the track's own
 * word (`polished`, case-insensitive), `npc` for that track's npc_level, or `top` for the last rung.
 * Words are per track (§2.2), so `--training schooled` is only valid against an In-Saddle class -
 * which is the separation being visible in the tool rather than only in the design document.
 */
export function parseTrainingLevel(raw: string, programmeCode: string, values: Record<string, any>): number {
  const track = trackOf(programmeCode);
  const cfg = trackConfig(values, track);
  const text = raw.trim().toLowerCase();

  if (text === 'npc') return cfg.npc_level;
  if (text === 'top' || text === 'max') return cfg.factors.length - 1;

  const asNumber = Number(text);
  if (Number.isFinite(asNumber)) {
    if (asNumber < 0 || asNumber > cfg.factors.length - 1) {
      throw new Error(`training level ${text} is outside the ${track} ladder (0..${String(cfg.factors.length - 1)})`);
    }
    return asNumber;
  }

  const index = cfg.words.findIndex((w) => w.toLowerCase() === text);
  if (index === -1) {
    throw new Error(`"${raw}" is not a ${track} level. Use a number 0..${String(cfg.factors.length - 1)}, "npc", "top", or one of: ${cfg.words.join(', ')}`);
  }
  return index;
}

/**
 * §5.2's appraisal multiplier. Carried so --set reaches it and `world` can print it; NOT measured
 * anywhere, because appraise() is outside the lab's scope (see this file's header).
 */
export function marketFactorFor(programmeCode: string, level: number, values: Record<string, any>): number {
  const factors = trackConfig(values, trackOf(programmeCode)).market_factors;
  return factors[Math.max(0, Math.min(factors.length - 1, Math.round(level)))];
}
