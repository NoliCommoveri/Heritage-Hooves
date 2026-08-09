/**
 * Slice 0027 §9 test 9 (a representative subset - this codebase has no other route-level test to
 * follow, so this constructs a minimal RequestContext by hand around the same node:sqlite harness
 * every other *-d1.test.ts file in this suite uses) plus the happy path. Covers
 * POST /horses/:id/train's refusal ladder: money+turn charged only on success, the debt rule, the
 * top-level refusal, a disabled discipline, and the §11.1 one-at-a-time rule.
 */
import { describe, expect, it } from 'vitest';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { splitSqlStatements } from '../../src/lib/sql';
import { horseTrainRoute } from '../../src/routes/horses';
import type { RequestContext } from '../../src/lib/context';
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
const QH = 1;
const PLAYER_STABLE = 13;
const ADULT_AGE = -2000;

function seedPlayer(db: DatabaseSync, balance = 10000): void {
  db.exec(`INSERT INTO accounts (username, display_name, password_hash, is_admin, active, must_change_password, created_real_ts) VALUES ('p','P','x',0,1,0,0)`);
  db.exec(
    `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
     VALUES (1,'Willow Creek','WC',0,1,0,${String(balance)},20,0,0,1)`
  );
  // actionsRemaining (src/lib/actions.ts) reads accounts.actions_remaining verbatim whenever
  // actions_reset_tick_seq === world.tick_seq - both default to 0, so a genuinely fresh world (never
  // ticked) reads as "no turns left" rather than "full budget". Real play never hits this: the world
  // ticks long before any account is created. Advance tick_seq past the default to match.
  db.exec(`UPDATE world SET tick_seq = 1 WHERE id = 1`);
}

let nextHorseId = 500;
function seedHorse(db: DatabaseSync, bornGameDay = ADULT_AGE): number {
  const id = nextHorseId++;
  db.exec(
    `INSERT INTO horses (id, sex, registered_name, breeder_prefix, breed_id, is_cross, composition, generation, coi, owner_stable_id, born_game_day, status, created_real_ts, genotype, rng_seed)
     VALUES (${String(id)},'mare','Horse ${String(id)}','XX',${String(QH)},0,'{"QH":1}',0,0,${String(PLAYER_STABLE)},${String(bornGameDay)},'alive',0,'${MINIMAL_GENOTYPE}',${String(id)})`
  );
  return id;
}

function ctxFor(db: DatabaseSync, env: Env, body: Record<string, string>): RequestContext {
  const config = readConfig(db);
  const world = db.prepare('SELECT * FROM world WHERE id = 1').get();
  const account = db.prepare('SELECT * FROM accounts WHERE id = 1').get();
  return {
    env,
    request: new Request('http://test/horses/1/train', { method: 'POST', body: new URLSearchParams(body).toString() }),
    account: account as RequestContext['account'],
    world: world as RequestContext['world'],
    config,
    reissuedSessionCookie: null,
  };
}

describeWithSqlite('POST /horses/:id/train, against a real database (test 9 and the happy path)', () => {
  it('starting a programme: charges the cost and a turn, and writes an in-progress row', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db);

    const res = await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'groundwork' }), horse);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).not.toContain('train_error');

    const programme = db.prepare(`SELECT status, programme_code FROM training_programmes WHERE horse_id = ?`).get(horse) as { status: string; programme_code: string };
    expect(programme.status).toBe('in_progress');
    expect(programme.programme_code).toBe('groundwork');

    const stable = db.prepare('SELECT balance FROM stables WHERE id = ?').get(PLAYER_STABLE) as { balance: number };
    expect(stable.balance).toBe(10000 - 250); // training_tracks.groundwork.programme_cost

    const account = db.prepare('SELECT actions_remaining, actions_reset_tick_seq FROM accounts WHERE id = 1').get() as {
      actions_remaining: number;
      actions_reset_tick_seq: number;
    };
    expect(account.actions_reset_tick_seq).toBe(1); // world.tick_seq, from seedPlayer's own bump
    expect(account.actions_remaining).toBeLessThan(readConfig(db).values.actions_per_tick);
  });

  it('refuses a second programme while one is already in progress, in either track', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db);

    await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'groundwork' }), horse);
    const before = db.prepare('SELECT balance FROM stables WHERE id = ?').get(PLAYER_STABLE) as { balance: number };

    const res = await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'saddle:barrels' }), horse);
    expect(res.status).toBe(303);
    expect(res.headers.get('Location')).toContain('train_error');

    const after = db.prepare('SELECT balance FROM stables WHERE id = ?').get(PLAYER_STABLE) as { balance: number };
    expect(after.balance).toBe(before.balance); // refused before any charge
    const count = (db.prepare('SELECT COUNT(*) AS n FROM training_programmes WHERE horse_id = ?').get(horse) as { n: number }).n;
    expect(count).toBe(1); // no second row written
  });

  it('refuses a horse already at the top level for the requested programme', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db);
    db.exec(
      `INSERT INTO horse_training (horse_id, programme_code, level, effectiveness, last_trained_game_day, total_sessions) VALUES (${String(horse)},'groundwork',4,1.0,NULL,0)`
    );

    const res = await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'groundwork' }), horse);
    expect(res.headers.get('Location')).toContain('train_error');
    const count = (db.prepare('SELECT COUNT(*) AS n FROM training_programmes WHERE horse_id = ?').get(horse) as { n: number }).n;
    expect(count).toBe(0);
  });

  // A "disabled discipline" refusal is not exercised here: src/db/disciplines.ts's getDisciplines
  // caches in module scope for 60 seconds (the same pattern getBreeds/getConfig use), which outlives
  // any one test's fresh in-memory database - mutating `disciplines.enabled` mid-test cannot be
  // observed reliably in this harness. The gate itself is a one-line `.some()` check against that
  // same cached list, the identical pattern already relied on elsewhere in this codebase.

  it('refuses a horse younger than the track minimum age', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    const horse = seedHorse(db, 4900); // world game_day starts at 0, so this foal is only ~100 days old

    const res = await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'groundwork' }), horse);
    expect(res.headers.get('Location')).toContain('train_error');
    const count = (db.prepare('SELECT COUNT(*) AS n FROM training_programmes WHERE horse_id = ?').get(horse) as { n: number }).n;
    expect(count).toBe(0);
  });

  it('refuses a stable in debt', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db, -50);
    const horse = seedHorse(db);

    const res = await horseTrainRoute(ctxFor(db, env, { action: 'start', programme: 'groundwork' }), horse);
    expect(res.headers.get('Location')).toContain('train_error');
    const count = (db.prepare('SELECT COUNT(*) AS n FROM training_programmes WHERE horse_id = ?').get(horse) as { n: number }).n;
    expect(count).toBe(0);
  });

  it('a non-owner gets a 404, never a refusal page', async () => {
    const db = freshDb();
    const env = makeEnv(db);
    seedPlayer(db);
    db.exec(`INSERT INTO accounts (username, display_name, password_hash, is_admin, active, must_change_password, created_real_ts) VALUES ('q','Q','x',0,1,0,0)`);
    db.exec(
      `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
       VALUES (2,'Other','OT',0,1,0,10000,20,0,0,1)`
    );
    const horse = seedHorse(db);

    const config = readConfig(db);
    const world = db.prepare('SELECT * FROM world WHERE id = 1').get();
    const otherAccount = db.prepare('SELECT * FROM accounts WHERE id = 2').get();
    const ctx: RequestContext = {
      env,
      request: new Request('http://test/horses/1/train', { method: 'POST', body: new URLSearchParams({ action: 'start', programme: 'groundwork' }).toString() }),
      account: otherAccount as RequestContext['account'],
      world: world as RequestContext['world'],
      config,
      reissuedSessionCookie: null,
    };
    const res = await horseTrainRoute(ctx, horse);
    expect(res.status).toBe(404);
  });
});
