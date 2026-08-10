// Slice 0027 (phase 1, §12): the training programme's own data - starting one, a free session
// inside it, and the tick stage that completes it. The scorer-side wiring (which class reads which
// programme code, the factor itself) lives in src/engines/training/ and is only READ from here, per
// CLAUDE.md §5.1 - this file is the thin database layer around those pure engines.

import type { Env } from '../types';
import type { Config } from '../lib/config-cache';
import { randomSeed } from '../lib/rng';
import { rollEffectiveness } from '../engines/training/effectiveness';
import { trainingWordFor, type TrainingTracksConfig } from '../engines/training/factor';
import { trackOf, type ProgrammeCode } from '../engines/training/programmes';
import { buildLedgerStatements } from './ledger';
import { buildEventStatement } from './events';
import { horseDisplayName } from './horses';
import { getDisciplineByCode } from './disciplines';

export interface HorseTrainingRow {
  id: number;
  horse_id: number;
  programme_code: string;
  level: number;
  effectiveness: number;
  last_trained_game_day: number | null;
  total_sessions: number;
}

export interface TrainingProgrammeRow {
  id: number;
  horse_id: number;
  programme_code: string;
  started_game_day: number;
  length_game_days: number;
  due_game_day: number;
  sessions_done: number;
  last_session_tick_seq: number | null;
  last_session_game_day: number | null;
  status: 'in_progress' | 'completed';
  cost_paid: number;
  rng_seed: number;
  effectiveness: number;
  created_game_day: number;
}

/** Every track this horse holds a level in, both tracks together - the Training card's read (phase
 * 2) and the /train route's own "already at the top" / "already in progress" checks (phase 1). */
export async function getHorseTrainingRows(env: Env, horseId: number): Promise<HorseTrainingRow[]> {
  const result = await env.DB.prepare('SELECT * FROM horse_training WHERE horse_id = ?').bind(horseId).all<HorseTrainingRow>();
  return result.results ?? [];
}

export async function getHorseTrainingRow(env: Env, horseId: number, programmeCode: ProgrammeCode): Promise<HorseTrainingRow | null> {
  return (
    (await env.DB
      .prepare('SELECT * FROM horse_training WHERE horse_id = ? AND programme_code = ?')
      .bind(horseId, programmeCode)
      .first<HorseTrainingRow>()) ?? null
  );
}

/** §11.1's whole enforcement: a horse holds at most one 'in_progress' row across BOTH tracks at
 * once, so this is never scoped to a programme_code - the concrete question §11.1 settled is "is
 * anything in progress for this horse?", not "is this track in progress?". */
export async function getInProgressTrainingProgramme(env: Env, horseId: number): Promise<TrainingProgrammeRow | null> {
  return (
    (await env.DB
      .prepare(`SELECT * FROM training_programmes WHERE horse_id = ? AND status = 'in_progress'`)
      .bind(horseId)
      .first<TrainingProgrammeRow>()) ?? null
  );
}

/** Phase 2 (§6.2): the barn list's "In training"/"Session ready" badges need every row's in-progress
 * programme at once - one query for the whole barn, not one per horse (the pattern slice 0025 stage
 * 4 §7.5a.1 already fixed for the show-entry catalogue, and slice 0026 §3.1 for highest ranks). */
export async function getInProgressTrainingProgrammesForHorses(env: Env, horseIds: number[]): Promise<Map<number, TrainingProgrammeRow>> {
  if (horseIds.length === 0) return new Map();
  const placeholders = horseIds.map(() => '?').join(',');
  const result = await env.DB
    .prepare(`SELECT * FROM training_programmes WHERE status = 'in_progress' AND horse_id IN (${placeholders})`)
    .bind(...horseIds)
    .all<TrainingProgrammeRow>();
  return new Map((result.results ?? []).map((row) => [row.horse_id, row]));
}

/**
 * §3.1's write, minus the ledger/event rows - those are built alongside it in the route, the same
 * shape horseGeldRoute builds buildGeldStatements plus its own ledger/event statements inline.
 * `rngSeed`/`effectiveness` are minted by the caller (randomSeed() + rollEffectiveness()) rather
 * than inside this builder, so the statements stay a pure function of already-decided values - the
 * same reason buildSaleStatements takes a precomputed `commission` rather than deriving it itself.
 */
export function buildStartTrainingStatements(
  env: Env,
  params: {
    horseId: number;
    programmeCode: ProgrammeCode;
    gameDay: number;
    lengthGameDays: number;
    cost: number;
    rngSeed: number;
    effectiveness: number;
  }
): D1PreparedStatement[] {
  return [
    env.DB
      .prepare(
        `INSERT INTO training_programmes
           (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
         VALUES (?, ?, ?, ?, ?, 0, 'in_progress', ?, ?, ?, ?)`
      )
      .bind(
        params.horseId,
        params.programmeCode,
        params.gameDay,
        params.lengthGameDays,
        params.gameDay + params.lengthGameDays,
        params.cost,
        params.rngSeed,
        params.effectiveness,
        params.gameDay
      ),
  ];
}

/**
 * §3.1's full write, including the ledger charge and the training_started event - the route calls
 * this rather than assembling the pieces itself, since every fact it needs (rng_seed, effectiveness,
 * the human-readable track label) is decided right here rather than being threaded through the route.
 */
export async function startTrainingProgramme(
  env: Env,
  params: {
    horseId: number;
    horseName: string;
    programmeCode: ProgrammeCode;
    ownerStableId: number;
    accountId: number | null;
    cost: number;
    lengthGameDays: number;
    effectivenessSpread: number;
    gameDay: number;
  }
): Promise<void> {
  const rngSeed = randomSeed();
  const effectiveness = rollEffectiveness(rngSeed, params.effectivenessSpread);
  const label = await programmeLabel(env, params.programmeCode);

  await env.DB.batch([
    ...buildStartTrainingStatements(env, {
      horseId: params.horseId,
      programmeCode: params.programmeCode,
      gameDay: params.gameDay,
      lengthGameDays: params.lengthGameDays,
      cost: params.cost,
      rngSeed,
      effectiveness,
    }),
    ...buildLedgerStatements(env, [
      {
        stableId: params.ownerStableId,
        amount: -params.cost,
        kind: 'training',
        referenceType: 'horse',
        referenceId: params.horseId,
        description: `${label} training for ${params.horseName}.`,
        gameDay: params.gameDay,
      },
    ]),
    ...buildEventStatement(env, {
      stableId: params.ownerStableId,
      accountId: params.accountId,
      gameDay: params.gameDay,
      kind: 'training_started',
      subjectHorseId: params.horseId,
      payload: { horse_name: params.horseName, label },
    }),
  ]);
}

/**
 * §3.2's free session. A single guarded UPDATE is the whole of the tick_seq cap (§3.2: "at most one
 * session per horse per tick") - the WHERE clause is both the eligibility check and the idempotency
 * guard, the same "a WHERE that matches nothing changes nothing and raises nothing" pattern
 * turnOutToPasture already uses. Returns false for "nothing in progress" and "already done this
 * tick" alike; the route does not need to tell those apart to answer the button.
 */
export async function recordTrainingSession(env: Env, horseId: number, tickSeq: number, gameDay: number): Promise<boolean> {
  const result = await env.DB
    .prepare(
      `UPDATE training_programmes
          SET sessions_done = sessions_done + 1, last_session_tick_seq = ?, last_session_game_day = ?
        WHERE horse_id = ? AND status = 'in_progress'
          AND (last_session_tick_seq IS NULL OR last_session_tick_seq <> ?)`
    )
    .bind(tickSeq, gameDay, horseId, tickSeq)
    .run();
  return (result.meta.changes ?? 0) > 0;
}

/** 'groundwork' -> "Groundwork"; 'saddle:jumping' -> the discipline's own display name, or the bare
 * code if it has since been disabled (getDisciplineByCode reads every discipline, not only enabled
 * ones - a label should never go blank just because the discipline was turned off after the fact).
 * Exported for the Training card (phase 2, §6.1), which names the in-progress track the same way. */
export async function programmeLabel(env: Env, programmeCode: ProgrammeCode): Promise<string> {
  if (programmeCode === 'groundwork') return 'Groundwork';
  const code = programmeCode.slice('saddle:'.length);
  const discipline = await getDisciplineByCode(env, code);
  return discipline?.name ?? code;
}

interface DueTrainingRow {
  id: number;
  horse_id: number;
  programme_code: string;
  sessions_done: number;
  effectiveness: number;
  owner_stable_id: number;
  account_id: number | null;
  registered_name: string | null;
  barn_name: string | null;
  sex: 'mare' | 'stallion' | 'gelding';
}

/**
 * §3.3: every 'in_progress' programme whose due_game_day has arrived, one level awarded (two if
 * sessions_for_bonus_level was reached), the horse_training row upserted, the programme flipped to
 * 'completed', and a training_completed event written naming the new word. Placed immediately after
 * noticeCareDue in executeTick (src/db/tick.ts).
 *
 * Idempotent by the status flip (CLAUDE.md §5.4): the gain is computed from the row read at the top
 * of this function, and the WHERE ... AND status = 'in_progress' guard on the flip means a re-fired
 * tick finds nothing left to act on - the same shape noticeDueConditionSigns' own marker column uses.
 */
export async function completeDueTrainingProgrammes(env: Env, gameDay: number, config: Config): Promise<void> {
  const due = await env.DB
    .prepare(
      `SELECT tp.id, tp.horse_id, tp.programme_code, tp.sessions_done, tp.effectiveness,
              h.owner_stable_id, s.account_id, h.registered_name, h.barn_name, h.sex
         FROM training_programmes tp
         JOIN horses h ON h.id = tp.horse_id
         JOIN stables s ON s.id = h.owner_stable_id
        WHERE tp.status = 'in_progress' AND tp.due_game_day <= ?`
    )
    .bind(gameDay)
    .all<DueTrainingRow>();
  const rows = due.results ?? [];
  if (rows.length === 0) return;

  // Batched read of each row's current horse_training level, so the gain can be computed here in JS
  // rather than relying on SQL arithmetic mid-batch (the same reasoning judgeOneClass's own
  // summaryResults read follows) - one query per due programme, not per horse in the whole game.
  const existingResults = await env.DB.batch<HorseTrainingRow>(
    rows.map((r) => env.DB.prepare('SELECT * FROM horse_training WHERE horse_id = ? AND programme_code = ?').bind(r.horse_id, r.programme_code))
  );

  const statements: D1PreparedStatement[] = [];
  for (const [i, row] of rows.entries()) {
    const track = trackOf(row.programme_code);
    const trackConfig = config.values.training_tracks[track];
    const topLevel = trackConfig.factors.length - 1;
    const gain = row.sessions_done >= trackConfig.sessions_for_bonus_level ? 2 : 1;
    const existing = existingResults[i].results[0] ?? null;
    const currentLevel = existing?.level ?? 0;
    const currentTotalSessions = existing?.total_sessions ?? 0;
    const newLevel = Math.min(topLevel, currentLevel + gain);

    statements.push(
      env.DB
        .prepare(
          `INSERT INTO horse_training (horse_id, programme_code, level, effectiveness, last_trained_game_day, total_sessions)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT (horse_id, programme_code) DO UPDATE SET
             level = excluded.level, effectiveness = excluded.effectiveness,
             last_trained_game_day = excluded.last_trained_game_day, total_sessions = excluded.total_sessions`
        )
        .bind(row.horse_id, row.programme_code, newLevel, row.effectiveness, gameDay, currentTotalSessions + row.sessions_done)
    );
    statements.push(env.DB.prepare(`UPDATE training_programmes SET status = 'completed' WHERE id = ? AND status = 'in_progress'`).bind(row.id));

    const label = await programmeLabel(env, row.programme_code);
    const word = trainingWordFor(row.programme_code, newLevel, config.values.training_tracks);
    statements.push(
      ...buildEventStatement(env, {
        stableId: row.owner_stable_id,
        accountId: row.account_id,
        gameDay,
        kind: 'training_completed',
        subjectHorseId: row.horse_id,
        payload: { horse_name: horseDisplayName(row), label, word },
      })
    );
  }

  await env.DB.batch(statements);
}

/**
 * §3.4: "buying out of an NPC stable writes real rows" - without this, a horse bought from an NPC
 * stable would silently get WORSE the moment it changed hands, since an NPC's judged level is
 * derived from ownership (§4's MAX(stored, npc_level)) and the horse has no rows of its own. Called
 * from the one shared sale batch (buildSaleStatements, src/db/listings.ts) only when the seller is
 * an NPC stable.
 *
 * `ON CONFLICT ... DO UPDATE SET level = MAX(...)` rather than a plain overwrite: §4's own "MAX
 * matters in both directions" - a horse that already carries a REAL level higher than npc_level
 * (bred by an NPC stable, sold to a player, then sold back to another NPC stable and out again) must
 * not be downgraded by this seed. effectiveness is left untouched by the ON CONFLICT branch on
 * purpose - only a fresh INSERT sets it to 1.0 (§3.4: "a bought-out NPC horse has no real enrolment
 * to derive a roll from"); an already-real row keeps whatever roll its own training actually earned.
 */
export function buildNpcTrainingSeedStatements(
  env: Env,
  horseId: number,
  trainingTracks: TrainingTracksConfig,
  disciplineCodes: string[]
): D1PreparedStatement[] {
  const seeds: { programmeCode: ProgrammeCode; level: number }[] = [
    { programmeCode: 'groundwork', level: trainingTracks.groundwork.npc_level },
    ...disciplineCodes.map((code) => ({ programmeCode: `saddle:${code}`, level: trainingTracks.in_saddle.npc_level })),
  ];
  return seeds.map(({ programmeCode, level }) =>
    env.DB
      .prepare(
        `INSERT INTO horse_training (horse_id, programme_code, level, effectiveness, last_trained_game_day, total_sessions)
         VALUES (?, ?, ?, 1.0, NULL, 0)
         ON CONFLICT (horse_id, programme_code) DO UPDATE SET level = MAX(horse_training.level, excluded.level)`
      )
      .bind(horseId, programmeCode, level)
  );
}
