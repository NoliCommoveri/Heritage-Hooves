/**
 * Slice 0027 phase 1 (§9), against a real database - same node:sqlite harness as
 * test/showing/show-barn-fill-d1.test.ts. Covers judgeOneClass's training wiring, the tick's
 * completion stage, session recording, pasture's due_game_day credit, the NPC sale seed, and the
 * removal/reset lists - everything a pure function test cannot reach.
 */
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { splitSqlStatements } from '../../src/lib/sql';
import { judgeDueShowClasses, classKeyFor } from '../../src/db/shows';
import { completeDueTrainingProgrammes, recordTrainingSession, getInProgressTrainingProgramme, buildNpcTrainingSeedStatements } from '../../src/db/training';
import { bringInFromPasture, turnOutToPasture } from '../../src/db/care';
import { RESET_TABLES } from '../../src/db/reset';
import { buildDeleteHorseStatements } from '../../src/db/horseRemoval';
import type { Config } from '../../src/lib/config-cache';
import type { Env } from '../../src/types';

/* eslint-disable @typescript-eslint/no-explicit-any */
type DatabaseSync = any;

const DatabaseSyncCtor: (new (p: string) => DatabaseSync) | null = (() => {
  try {
    return (createRequire(import.meta.url)('node:sqlite') as { DatabaseSync: new (p: string) => DatabaseSync }).DatabaseSync;
  } catch {
    return null;
  }
})();

const describeWithSqlite = DatabaseSyncCtor ? describe : describe.skip;

interface Stmt {
  sql: string;
  args: unknown[];
}

function makeEnv(db: DatabaseSync): Env {
  const run = (s: Stmt) => {
    const r = db.prepare(s.sql).run(...(s.args as never[]));
    return { meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
  };
  const mk = (sql: string, args: unknown[] = []): Record<string, unknown> => ({
    sql,
    args,
    bind: (...a: unknown[]) => mk(sql, a),
    run: () => run({ sql, args }),
    all: () => ({ results: db.prepare(sql).all(...(args as never[])) }),
    first: () => db.prepare(sql).get(...(args as never[])) ?? null,
  });
  return {
    DB: {
      prepare: (sql: string) => mk(sql),
      batch: (statements: { sql: string; args: unknown[] }[]) => {
        db.exec('BEGIN');
        try {
          const out = statements.map((s) => (/^\s*(select)/i.test(s.sql) ? { results: db.prepare(s.sql).all(...(s.args as never[])), meta: { changes: 0 } } : run(s)));
          db.exec('COMMIT');
          return Promise.resolve(out);
        } catch (e) {
          db.exec('ROLLBACK');
          throw e;
        }
      },
    },
  } as unknown as Env;
}

function freshDb(): DatabaseSync {
  const db = new DatabaseSyncCtor!(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  const dir = path.join(process.cwd(), 'migrations');
  for (const f of fs.readdirSync(dir).filter((x) => x.endsWith('.sql')).sort()) {
    for (const stmt of splitSqlStatements(fs.readFileSync(path.join(dir, f), 'utf8'))) db.exec(stmt);
  }
  return db;
}

function readConfig(db: DatabaseSync): Config {
  const row = db.prepare('SELECT version, "values", flags FROM config WHERE id = 1').get() as { version: number; values: string; flags: string };
  return { version: row.version, values: JSON.parse(row.values), flags: JSON.parse(row.flags) };
}

const MINIMAL_GENOTYPE = '{"v":1,"mendelian":{},"polygenic":{}}';
const ZERO_NOISE = '{"v":1,"noise":{}}';
const QH = 1;
const NPC_STABLE = 1; // Apples and Oats Ranch (is_npc = 1) - see migrations 0085/0136.
const PLAYER_STABLE = 13; // 12 NPC stables seeded first (see test/npc/buying-d1.test.ts's own comment).
const ADULT_AGE = -2000; // born_game_day, well past every min-age check in this file.
const GAME_DAY = 5000;

function seedPlayer(db: DatabaseSync): void {
  db.exec(`INSERT INTO accounts (username, display_name, password_hash, is_admin, active, must_change_password, created_real_ts) VALUES ('p','P','x',0,1,0,0)`);
  db.exec(
    `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
     VALUES (1,'Willow Creek','WC',0,1,0,10000,20,0,0,1)`
  );
}

let nextHorseId = 500;
function seedHorse(db: DatabaseSync, stableId: number, opts: { coi?: number; bornGameDay?: number } = {}): number {
  const id = nextHorseId++;
  db.exec(
    `INSERT INTO horses (id, sex, registered_name, breeder_prefix, breed_id, is_cross, composition, generation, coi, owner_stable_id, born_game_day, status, created_real_ts, genotype, rng_seed, environmental_noise)
     VALUES (${String(id)},'mare','Horse ${String(id)}','XX',${String(QH)},0,'{"QH":1}',0,${String(opts.coi ?? 0)},${String(stableId)},${String(opts.bornGameDay ?? ADULT_AGE)},'alive',0,'${MINIMAL_GENOTYPE}',${String(id)},'${ZERO_NOISE}')`
  );
  return id;
}

function insertTraining(db: DatabaseSync, horseId: number, programmeCode: string, level: number, effectiveness = 1.0): void {
  db.exec(
    `INSERT INTO horse_training (horse_id, programme_code, level, effectiveness, last_trained_game_day, total_sessions)
     VALUES (${String(horseId)},'${programmeCode}',${String(level)},${String(effectiveness)},NULL,0)`
  );
}

function trainingBlockOf(db: DatabaseSync, horseId: number): { programme_code: string | null; level: number; level_factor: number; effectiveness: number; factor: number } {
  const row = db.prepare('SELECT score_breakdown, training_level_applied FROM show_entries WHERE horse_id = ?').get(horseId) as {
    score_breakdown: string;
    training_level_applied: number;
  };
  const breakdown = JSON.parse(row.score_breakdown) as { training: { programme_code: string | null; level: number; level_factor: number; effectiveness: number; factor: number } };
  expect(breakdown.training.level).toBe(row.training_level_applied);
  return breakdown.training;
}

function seedShow(db: DatabaseSync, day: number): number {
  db.exec(
    `INSERT INTO shows (name, tier, venue, scheduled_game_day, entry_deadline_game_day, status, rng_seed, created_game_day, created_real_ts)
     VALUES ('Round','local','Ring',${String(day)},${String(day)},'entries_open',${String(day)},0,0)`
  );
  return (db.prepare('SELECT id FROM shows ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
}

/** A breed_conformation/young_conformation class with an empty ideal_vector (rawScore is
 * irrelevant to these tests - only score_breakdown.training is under test). */
function seedConformationClass(db: DatabaseSync, showId: number, classType: 'breed_conformation' | 'young_conformation', entryHorseId: number): number {
  const ageBand = classType === 'young_conformation' ? 'yearling' : null;
  const classKey = classType === 'breed_conformation' ? classKeyFor('breed_conformation', QH, null, null, null) : classKeyFor('young_conformation', QH, null, null, 'yearling');
  db.exec(
    `INSERT INTO show_classes (show_id, name, class_type, breed_id, age_band, class_key, rank, ideal_vector, judge_id, crosses_eligible, min_age_game_days, status, noise_sd, ideal_falloff, target_field_size, max_entries_per_stable, prize_schedule, rng_seed)
     VALUES (${String(showId)},'Class','${classType}',${String(QH)},${ageBand ? `'${ageBand}'` : 'NULL'},'${classKey}','${classType === 'young_conformation' ? 'none' : 'novice'}','{"v":1,"traits":{}}',1,0,0,'scheduled',3,2,1,99,'[]',${String(showId)})`
  );
  const classId = (db.prepare('SELECT id FROM show_classes ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
  db.exec(`INSERT INTO show_entries (class_id, horse_id, entered_by_stable_id, is_npc, entered_game_day, trait_snapshot) VALUES (${String(classId)},${String(entryHorseId)},${String(PLAYER_STABLE)},0,${String(showId)},'{}')`);
  return classId;
}

function seedDisciplineClass(db: DatabaseSync, showId: number, disciplineCode: string, entryHorseId: number): number {
  const classKey = classKeyFor('discipline', null, disciplineCode, null, null);
  db.exec(
    `INSERT INTO show_classes (show_id, name, class_type, discipline_code, class_key, rank, ability_weights, judge_id, crosses_eligible, requires_gait, min_age_game_days, status, noise_sd, ideal_falloff, target_field_size, max_entries_per_stable, prize_schedule, rng_seed)
     VALUES (${String(showId)},'Class','discipline','${disciplineCode}','${classKey}','novice','{"v":1,"traits":{"speed":1.0}}',4,1,0,0,'scheduled',3,2,1,99,'[]',${String(showId)})`
  );
  const classId = (db.prepare('SELECT id FROM show_classes ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
  db.exec(`INSERT INTO show_entries (class_id, horse_id, entered_by_stable_id, is_npc, entered_game_day, trait_snapshot) VALUES (${String(classId)},${String(entryHorseId)},${String(PLAYER_STABLE)},0,${String(showId)},'{}')`);
  return classId;
}

function seedAbilityTestClass(db: DatabaseSync, showId: number, entryHorseId: number, stableId = PLAYER_STABLE): number {
  const classKey = classKeyFor('ability_test', null, null, 'speed', 'yearling');
  db.exec(
    `INSERT INTO show_classes (show_id, name, class_type, ability_trait_code, age_band, class_key, rank, ability_weights, judge_id, crosses_eligible, requires_gait, min_age_game_days, status, noise_sd, ideal_falloff, target_field_size, max_entries_per_stable, prize_schedule, rng_seed)
     VALUES (${String(showId)},'Class','ability_test','speed','yearling','${classKey}','none','{"v":1,"traits":{"speed":1}}',4,1,0,0,'scheduled',3,2,1,99,'[]',${String(showId)})`
  );
  const classId = (db.prepare('SELECT id FROM show_classes ORDER BY id DESC LIMIT 1').get() as { id: number }).id;
  db.exec(`INSERT INTO show_entries (class_id, horse_id, entered_by_stable_id, is_npc, entered_game_day, trait_snapshot) VALUES (${String(classId)},${String(entryHorseId)},${String(stableId)},0,${String(showId)},'{}')`);
  return classId;
}

describeWithSqlite('judgeOneClass: ability_test never reads training (decision 1, tests 3 & 17)', () => {
  it('a fully trained horse is judged at factor 1.0, and its word matches an identical untrained horse', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const untrained = seedHorse(db, PLAYER_STABLE);
    const trained = seedHorse(db, PLAYER_STABLE); // identical genotype/noise/age/breed/coi
    insertTraining(db, trained, 'groundwork', 4);
    insertTraining(db, trained, 'saddle:speed', 4, 1.02);

    const showId = seedShow(db, GAME_DAY);
    seedAbilityTestClass(db, showId, untrained);
    const trainedClassId = seedAbilityTestClass(db, showId, trained);
    void trainedClassId;

    await judgeDueShowClasses(env, GAME_DAY, config);

    const untrainedBlock = trainingBlockOf(db, untrained);
    const trainedBlock = trainingBlockOf(db, trained);
    for (const block of [untrainedBlock, trainedBlock]) {
      expect(block.programme_code).toBeNull();
      expect(block.level).toBe(0);
      expect(block.level_factor).toBe(1.0);
      expect(block.effectiveness).toBe(1.0);
      expect(block.factor).toBe(1.0);
    }

    const words = db.prepare('SELECT horse_id, label FROM horse_ability_words WHERE trait_code = ?').all('speed') as { horse_id: number; label: string }[];
    const byHorse = new Map(words.map((w) => [w.horse_id, w.label]));
    expect(byHorse.get(untrained)).toBe(byHorse.get(trained)); // same true expressed value either way
  });
});

describeWithSqlite('judgeOneClass: groundwork reaches both conformation class types (test 4, 18, 19, 25)', () => {
  it('young_conformation reads the stored groundwork level and folds in effectiveness', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const horse = seedHorse(db, PLAYER_STABLE);
    insertTraining(db, horse, 'groundwork', 2, 1.015);

    const showId = seedShow(db, GAME_DAY);
    seedConformationClass(db, showId, 'young_conformation', horse);
    await judgeDueShowClasses(env, GAME_DAY, config);

    const block = trainingBlockOf(db, horse);
    expect(block.programme_code).toBe('groundwork');
    expect(block.level).toBe(2);
    expect(block.level_factor).toBeCloseTo(config.values.training_tracks.groundwork.factors[2], 10);
    expect(block.effectiveness).toBeCloseTo(1.015, 10);
    expect(block.factor).toBeCloseTo(block.level_factor * 1.015, 10);
  });

  it('a horse Polished in every discipline is still judged Untrained in a conformation class with no groundwork row', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const horse = seedHorse(db, PLAYER_STABLE);
    insertTraining(db, horse, 'saddle:barrels', 4);
    insertTraining(db, horse, 'saddle:dressage', 4);

    const showId = seedShow(db, GAME_DAY);
    seedConformationClass(db, showId, 'breed_conformation', horse);
    await judgeDueShowClasses(env, GAME_DAY, config);

    const block = trainingBlockOf(db, horse);
    expect(block.programme_code).toBe('groundwork');
    expect(block.level).toBe(0);
    expect(block.factor).toBe(1.0);
  });

  it('a horse Polished in Groundwork is judged Untrained in a discipline class with no saddle: row for it', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const horse = seedHorse(db, PLAYER_STABLE);
    insertTraining(db, horse, 'groundwork', 4);

    const showId = seedShow(db, GAME_DAY);
    seedDisciplineClass(db, showId, 'barrels', horse);
    await judgeDueShowClasses(env, GAME_DAY, config);

    const block = trainingBlockOf(db, horse);
    expect(block.programme_code).toBe('saddle:barrels');
    expect(block.level).toBe(0);
    expect(block.factor).toBe(1.0);
  });
});

describeWithSqlite('judgeOneClass: NPC-owned horses (§4, tests 10 & 26)', () => {
  it('an NPC-owned Untrained horse judges at npc_level with no effectiveness term', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const horse = seedHorse(db, NPC_STABLE);
    const showId = seedShow(db, GAME_DAY);
    seedConformationClass(db, showId, 'breed_conformation', horse);
    await judgeDueShowClasses(env, GAME_DAY, config);

    const block = trainingBlockOf(db, horse);
    expect(block.level).toBe(config.values.training_tracks.groundwork.npc_level);
    expect(block.effectiveness).toBe(1.0);
    expect(block.factor).toBe(config.values.training_tracks.groundwork.factors[config.values.training_tracks.groundwork.npc_level]);
  });

  it('an NPC-owned horse with a real level ABOVE npc_level judges at its own stored level', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);

    const horse = seedHorse(db, NPC_STABLE);
    insertTraining(db, horse, 'groundwork', 4); // above npc_level (2)
    const showId = seedShow(db, GAME_DAY);
    seedConformationClass(db, showId, 'breed_conformation', horse);
    await judgeDueShowClasses(env, GAME_DAY, config);

    const block = trainingBlockOf(db, horse);
    expect(block.level).toBe(4);
    expect(block.effectiveness).toBe(1.0); // NPC ownership never reads a roll
  });
});

describeWithSqlite('buying a horse out of an NPC stable writes real rows (§3.4, test 10)', () => {
  it('seeds groundwork and every enabled discipline at npc_level for a horse with no rows', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    const horse = seedHorse(db, NPC_STABLE);
    const disciplineCodes = (db.prepare('SELECT code FROM disciplines WHERE enabled = 1').all() as { code: string }[]).map((r) => r.code);
    expect(disciplineCodes.length).toBeGreaterThan(0);

    await env.DB.batch(buildNpcTrainingSeedStatements(env, horse, config.values.training_tracks, disciplineCodes));

    const rows = db.prepare('SELECT programme_code, level, effectiveness FROM horse_training WHERE horse_id = ?').all(horse) as { programme_code: string; level: number; effectiveness: number }[];
    const byCode = new Map(rows.map((r) => [r.programme_code, r]));
    expect(byCode.get('groundwork')?.level).toBe(config.values.training_tracks.groundwork.npc_level);
    expect(byCode.get('groundwork')?.effectiveness).toBe(1.0);
    for (const code of disciplineCodes) {
      expect(byCode.get(`saddle:${code}`)?.level).toBe(config.values.training_tracks.in_saddle.npc_level);
    }
  });

  it('never downgrades a horse that already carries a real level above npc_level (MAX, not overwrite)', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    const horse = seedHorse(db, NPC_STABLE);
    insertTraining(db, horse, 'groundwork', 4, 0.985); // a real, earned level and roll

    await env.DB.batch(buildNpcTrainingSeedStatements(env, horse, config.values.training_tracks, []));

    const row = db.prepare('SELECT level, effectiveness FROM horse_training WHERE horse_id = ? AND programme_code = ?').get(horse, 'groundwork') as { level: number; effectiveness: number };
    expect(row.level).toBe(4); // not pulled down to npc_level
    expect(row.effectiveness).toBeCloseTo(0.985, 10); // untouched - only a fresh INSERT sets 1.0
  });
});

describeWithSqlite('completeDueTrainingProgrammes (§3.3, tests 5, 6, 24)', () => {
  function insertProgramme(db: DatabaseSync, horseId: number, programmeCode: string, opts: { dueGameDay: number; sessionsDone: number; effectiveness: number }): void {
    db.exec(
      `INSERT INTO training_programmes (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
       VALUES (${String(horseId)},'${programmeCode}',0,90,${String(opts.dueGameDay)},${String(opts.sessionsDone)},'in_progress',250,1,${String(opts.effectiveness)},0)`
    );
  }

  it('is idempotent: running it twice over one due programme raises the level once', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);
    insertProgramme(db, horse, 'groundwork', { dueGameDay: GAME_DAY - 1, sessionsDone: 0, effectiveness: 1.0 });

    await completeDueTrainingProgrammes(env, GAME_DAY, config);
    await completeDueTrainingProgrammes(env, GAME_DAY, config);

    const row = db.prepare('SELECT level FROM horse_training WHERE horse_id = ? AND programme_code = ?').get(horse, 'groundwork') as { level: number };
    expect(row.level).toBe(1); // one gain, not two
    const programme = db.prepare('SELECT status FROM training_programmes WHERE horse_id = ?').get(horse) as { status: string };
    expect(programme.status).toBe('completed');
  });

  it('five banked sessions award two levels; four award one', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);
    const bonus = config.values.training_tracks.groundwork.sessions_for_bonus_level; // 5 by default

    const horseFive = seedHorse(db, PLAYER_STABLE);
    insertProgramme(db, horseFive, 'groundwork', { dueGameDay: GAME_DAY - 1, sessionsDone: bonus, effectiveness: 1.0 });
    const horseFour = seedHorse(db, PLAYER_STABLE);
    insertProgramme(db, horseFour, 'groundwork', { dueGameDay: GAME_DAY - 1, sessionsDone: bonus - 1, effectiveness: 1.0 });

    await completeDueTrainingProgrammes(env, GAME_DAY, config);

    const fiveLevel = (db.prepare('SELECT level FROM horse_training WHERE horse_id = ?').get(horseFive) as { level: number }).level;
    const fourLevel = (db.prepare('SELECT level FROM horse_training WHERE horse_id = ?').get(horseFour) as { level: number }).level;
    expect(fiveLevel).toBe(2);
    expect(fourLevel).toBe(1);
  });

  it('overwrites effectiveness with the just-completed roll, never averaging with a prior one', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    const config = readConfig(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);

    insertProgramme(db, horse, 'groundwork', { dueGameDay: GAME_DAY - 1, sessionsDone: 0, effectiveness: 0.99 });
    await completeDueTrainingProgrammes(env, GAME_DAY, config);
    expect((db.prepare('SELECT effectiveness FROM horse_training WHERE horse_id = ?').get(horse) as { effectiveness: number }).effectiveness).toBeCloseTo(0.99, 10);

    insertProgramme(db, horse, 'groundwork', { dueGameDay: GAME_DAY + 100, sessionsDone: 0, effectiveness: 1.01 });
    await completeDueTrainingProgrammes(env, GAME_DAY + 100, config);
    expect((db.prepare('SELECT effectiveness FROM horse_training WHERE horse_id = ?').get(horse) as { effectiveness: number }).effectiveness).toBeCloseTo(1.01, 10);
  });
});

describeWithSqlite('recordTrainingSession (§3.2, test 7)', () => {
  it('is refused a second time in the same tick_seq, and allowed once it advances', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);
    db.exec(
      `INSERT INTO training_programmes (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
       VALUES (${String(horse)},'groundwork',0,90,90,0,'in_progress',250,1,1.0,0)`
    );

    expect(await recordTrainingSession(env, horse, 10, GAME_DAY)).toBe(true);
    expect(await recordTrainingSession(env, horse, 10, GAME_DAY)).toBe(false); // same tick_seq
    expect(await recordTrainingSession(env, horse, 11, GAME_DAY + 10)).toBe(true); // tick advanced

    const row = db.prepare('SELECT sessions_done FROM training_programmes WHERE horse_id = ?').get(horse) as { sessions_done: number };
    expect(row.sessions_done).toBe(2);
  });

  it('a horse with no programme in progress gets nothing to record', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);
    expect(await recordTrainingSession(env, horse, 10, GAME_DAY)).toBe(false);
  });
});

describeWithSqlite('bringInFromPasture extends an in-progress programme (§3.4, test 8)', () => {
  it('pushes due_game_day out by exactly the days out, alongside the care timers', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);
    db.exec(`UPDATE horses SET last_farrier_game_day = 1000, last_vet_game_day = 1000 WHERE id = ${String(horse)}`);
    db.exec(
      `INSERT INTO training_programmes (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
       VALUES (${String(horse)},'groundwork',1000,90,1090,0,'in_progress',250,1,1.0,1000)`
    );

    expect(await turnOutToPasture(env, horse, 1000)).toBe(true);
    const cameHomeOn = 1200; // 200 days out
    expect(await bringInFromPasture(env, { id: horse, location_changed_game_day: 1000 }, cameHomeOn)).toBe(true);

    const programme = db.prepare('SELECT due_game_day FROM training_programmes WHERE horse_id = ?').get(horse) as { due_game_day: number };
    expect(programme.due_game_day).toBe(1090 + 200);

    const horseRow = db.prepare('SELECT last_farrier_game_day, last_vet_game_day FROM horses WHERE id = ?').get(horse) as { last_farrier_game_day: number; last_vet_game_day: number };
    expect(horseRow.last_farrier_game_day).toBe(1000 + 200);
    expect(horseRow.last_vet_game_day).toBe(1000 + 200);
  });

  it('is a no-op when nothing is in progress', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db, PLAYER_STABLE);
    await turnOutToPasture(env, horse, 1000);
    await expect(bringInFromPasture(env, { id: horse, location_changed_game_day: 1000 }, 1200)).resolves.toBe(true);
  });
});

describeWithSqlite('§11.1: "in progress" is never scoped to a track (test 22)', () => {
  it('an in-progress row in EITHER track is found by the one track-agnostic query the route refuses on', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);

    const groundworkHorse = seedHorse(db, PLAYER_STABLE);
    db.exec(
      `INSERT INTO training_programmes (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
       VALUES (${String(groundworkHorse)},'groundwork',0,90,90,0,'in_progress',250,1,1.0,0)`
    );
    const saddleHorse = seedHorse(db, PLAYER_STABLE);
    db.exec(
      `INSERT INTO training_programmes (horse_id, programme_code, started_game_day, length_game_days, due_game_day, sessions_done, status, cost_paid, rng_seed, effectiveness, created_game_day)
       VALUES (${String(saddleHorse)},'saddle:barrels',0,90,90,0,'in_progress',250,1,1.0,0)`
    );

    expect(await getInProgressTrainingProgramme(env, groundworkHorse)).not.toBeNull();
    expect(await getInProgressTrainingProgramme(env, saddleHorse)).not.toBeNull();

    const untouched = seedHorse(db, PLAYER_STABLE);
    expect(await getInProgressTrainingProgramme(env, untouched)).toBeNull();
  });
});

describeWithSqlite('removal and reset (test 14)', () => {
  it('horse_training and training_programmes are both in the reset table list', () => {
    expect(RESET_TABLES).toContain('horse_training');
    expect(RESET_TABLES).toContain('training_programmes');
  });

  it('buildDeleteHorseStatements deletes both tables for the horse being removed', () => {
    const db = freshDb();
    const env = makeEnv(db);
    const statements = buildDeleteHorseStatements(env, 42) as unknown as { sql: string; args: unknown[] }[];
    const trainingDelete = statements.find((s) => s.sql.includes('DELETE FROM horse_training'));
    const programmesDelete = statements.find((s) => s.sql.includes('DELETE FROM training_programmes'));
    expect(trainingDelete?.args).toEqual([42]);
    expect(programmesDelete?.args).toEqual([42]);
  });
});
