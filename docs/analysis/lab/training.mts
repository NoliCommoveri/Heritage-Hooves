// TRAINING (slice 0027) - built 2026-08-09 (migrations 0197-0201; src/engines/training/programmes.ts
// and factor.ts). This file's own numbers are now INERT: ensureTrainingTracks (below) only injects
// DEFAULT_TRAINING_TRACKS when config has no `training_tracks` row, and the real migration always
// seeds one, so every command already reads the shipped config through the ordinary --set path with
// no help from this file.
//
// 2026-08-10: the SHAPE half of the file is no longer a hand-kept copy. trainingProgrammeForClass,
// trackOf, trainingFactorFor and trainingWordFor now delegate to src/engines/training/programmes.ts
// and factor.ts directly (imported below with an `engine` prefix) - what's left here is the thin
// adaptation between the lab's own vocabulary (ClassKind, a flat `values: Record<string, any>`
// config bag) and the real engine's (ShowClassType, a TrainingTracksConfig object), not a second
// copy of the logic. A training number out of this lab now runs the exact judging code the game
// ships, not a parallel implementation of it.
//
// ------------------------------------------------------------------------------------------
// WHY THIS FILE EXISTS AT ALL, GIVEN THE LAB'S OWN RULE THAT IT COPIES NOTHING
//
// horse-lab's whole claim is that it imports the real engines and applies the real migrations, so
// it cannot go stale the way breeding-lab.mjs did. Training used to break that in one place: before
// migration 0201 there was no `training_tracks` row in config, so this file carried a copy of slice
// 0027 §2.2's proposed numbers as a stand-in (DEFAULT_TRAINING_TRACKS). That copy is now inert - see
// the top of this header - and stays only as the fallback ensureTrainingTracks uses if config is
// ever migrated without that row. The SHAPE (the four functions above) no longer has a copy at all.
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
import {
  trainingProgrammeForClass as engineTrainingProgrammeForClass,
  trackOf as engineTrackOf,
  type ShowClassType,
} from '../../../src/engines/training/programmes';
import {
  trainingFactorFor as engineTrainingFactorFor,
  trainingWordFor as engineTrainingWordFor,
  type TrainingTracksConfig,
} from '../../../src/engines/training/factor';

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
  // The lab's ClassKind has one conformation kind where the real game has two (breed_conformation
  // and young_conformation) - the engine treats them identically (both -> 'groundwork'), so either
  // is a faithful stand-in; 'breed_conformation' is arbitrary, not a modelling choice.
  const classType: ShowClassType = kind === 'conformation' ? 'breed_conformation' : kind === 'discipline' ? 'discipline' : 'ability_test';
  return engineTrainingProgrammeForClass(classType, disciplineCode ?? null);
}

/** The track is the prefix and nothing else - §2.1's reason for a prefixed key over a second column. */
export function trackOf(programmeCode: string): TrackName {
  return engineTrackOf(programmeCode);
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
 * src/engines/training/factor.ts's trainingFactorFor, via a thin adapter. It takes a PROGRAMME CODE
 * and not a bare level, on purpose: a level-only signature is how the two tracks would quietly merge
 * back into one (slice 0027 §9 test 21 exists to stop exactly that).
 *
 * An out-of-range level clamps to the last entry rather than throwing - feedLevelDefinition's own
 * forgiveness, so a stored level that outlives a shortened ladder never breaks a judging.
 */
export function trainingFactorFor(programmeCode: string, level: number, values: Record<string, any>): number {
  // The engine clamps but does not round (a stored level is always an integer); the lab still rounds
  // here so a fractional --training/--field-training typed on the command line degrades gracefully
  // rather than falling through the engine's array-index lookup as undefined.
  return engineTrainingFactorFor(programmeCode, Math.round(level), values.training_tracks as TrainingTracksConfig);
}

export function trainingWordFor(programmeCode: string, level: number, values: Record<string, any>): string {
  return engineTrainingWordFor(programmeCode, Math.round(level), values.training_tracks as TrainingTracksConfig);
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
