// Wiping the game world back to a clean slate, so the game can be play-tested from the start
// more than once. Everything here is deliberately blunt: whole-table DELETEs in an order that
// respects the foreign keys, run in one D1 batch (one implicit transaction) so a reset either
// happens completely or not at all.
//
// What this never touches, on purpose:
//   - accounts        - deleting these locks everyone out of the site, including whoever pressed
//                       the button. Logins survive a reset; only what they own is cleared.
//   - config          - the tuning numbers on /admin/config are settings, not world content.
//   - config_audit    - append-only (CLAUDE.md §7), and it is a record of admin tuning rather
//                       than of anything that happened in the world.
//   - breeds, loci, quantitative_traits, judges, conditions, disciplines, npc_ceiling_schedule,
//                       incident_types, d1_migrations - reference data, created by migrations.
//                       Clearing these would break the game with no way back from the browser.

import type { Env } from '../types';
import { nowUtcSeconds } from '../lib/time';
import {
  SHOW_BARN_PREFIX,
  QH_VOLUME_BREEDER_PREFIX,
  QH_CONFORMATION_SPECIALIST_PREFIX,
  QH_DISCIPLINE_BARN_PREFIX,
  PF_CONFORMATION_SPECIALIST_PREFIX,
  PF_DISCIPLINE_BARN_PREFIX,
  PF_VOLUME_BREEDER_PREFIX,
  GW_CONFORMATION_SPECIALIST_PREFIX,
  GW_DISCIPLINE_BARN_PREFIX,
  GW_VOLUME_BREEDER_PREFIX,
  GW_DRESSAGE_BARN_PREFIX,
} from './npc';
import { CONSIGNMENT_DEALER_PREFIX } from './consignment';

export type ResetScope = 'horses' | 'world';

/**
 * Every table a reset empties, children before parents. The order is the whole point of this
 * list - `import_candidates` points at `import_offers` and `horses`; `pregnancies` points at
 * `coverings` and `horses`; `horses`, `coverings`, `import_offers` and `stable_prefix_history`
 * all point at `stables` - so anything that references another row must be emptied first.
 *
 * Slice 0008 adds `show_entries` and `horse_show_summary` (both point at `horses`) and
 * `show_classes`/`shows` (which `show_entries` points at, in turn) to this same list - a
 * horses-only reset also clears the show barn's own horses, so their entries and summaries would
 * otherwise dangle. `judges` is reference data (like `breeds`) and is never cleared.
 *
 * Slice 0009 Part B adds `events` - it has a real foreign key into `horses` (subject_horse_id), so
 * it must be emptied before horses are, in both scopes (unlike `ledger`, which a horses-only reset
 * deliberately keeps - events have no balance-equals-sum invariant holding them back).
 *
 * `horses` referencing itself (sire_id/dam_id) needs no special handling: SQLite checks an
 * immediate foreign key at the *end* of the statement, and by then the table is empty.
 *
 * Slice 0010 adds `horse_knowledge` and `horse_conditions`, both before `horses` - both have real
 * foreign keys into it (horse_id), same reasoning as `horse_ancestors` above.
 *
 * Slice 0022 §A4 adds `horse_incidents`, beside `horse_conditions` for the same reason - a real
 * foreign key into `horses` (horse_id). `incident_types` (its reference-data counterpart, replacing
 * the twelve acquired rows `conditions` used to carry) is never cleared, exactly like `conditions`
 * itself right above this list's own header comment.
 *
 * Slice 0017 adds `listings`, first in the list - it points at both `horses` and `stables`, and a
 * horses-only reset that left it behind would leave every listing pointing at a deleted horse,
 * which breaks `/market` on the first page view (§9). It is in `HORSE_TABLES` rather than
 * `WORLD_ONLY_TABLES` for exactly that reason: the scope that deletes horses must delete these.
 *
 * **This list is not the whole answer to "what references horses".** `consignment_injections` also
 * has a `REFERENCES horses (id)` column and is deliberately absent here, because the two scopes
 * treat it differently - see the comment at the top of resetWorld(). If you are checking this file
 * against src/db/horseRemoval.ts's sixteen-table rule, that is the seventeenth place to look.
 *
 * Slice 0025 stage 4 adds `horse_class_ranks`, beside `horse_ability_words` for the same reason - a
 * real foreign key into `horses` (horse_id).
 *
 * Slice 0017 Part D adds `stud_bookings` and `stud_listings`, before `listings` - `stud_bookings`
 * has real foreign keys into `stud_listings`, `coverings`, `horses` and `stables`, so it must go
 * before all four; `stud_listings` points at `horses` and `stables`, same reasoning as `listings`
 * right beside it.
 */
const HORSE_TABLES = [
  'stud_bookings',
  'stud_listings',
  'listings',
  'import_candidates',
  'import_offers',
  // Slice 0025 stage 3: horse_ability_words references BOTH horses and show_entries (entry_id), so
  // it must be emptied before either of them, not merely before horses - it goes first among the
  // show-record tables for exactly that reason, even though it is otherwise the same shape of row
  // as horse_show_summary right below it (a permanent fact a judged class leaves behind).
  'horse_ability_words',
  'horse_class_ranks',
  // Slice 0027: horse_training and training_programmes both reference horses (horse_id) only - no
  // dependency on show_entries, unlike horse_ability_words above, so they need only precede
  // 'horses' itself. Placed beside the other two per-horse permanent-record tables for the same
  // reason those are grouped together.
  'horse_training',
  'training_programmes',
  'show_entries',
  'horse_show_summary',
  'show_classes',
  'shows',
  'pregnancies',
  'coverings',
  'events',
  'horse_ancestors',
  'horse_knowledge',
  'horse_conditions',
  'horse_incidents',
  // 2026-08-05: horse_evaluations references horses, same as the three above it - a paid opinion
  // about a horse that no longer exists is not worth keeping.
  'horse_evaluations',
  'horses',
] as const;

/**
 * Emptied by a full world reset only. Still children-before-parents: prefixes and ledger rows both
 * point at stables. A horses-only reset deliberately leaves `ledger` alone (slice 0009 §4.5/§9) -
 * that scope keeps a stable's balance, so its ledger history must stay too, or the
 * balance-equals-sum-of-ledger invariant in src/db/ledger.ts would break the moment a horses-only
 * reset ran.
 *
 * Slice 0015 adds `npc_policy`, before `stables` - it has a real foreign key into it
 * (stable_id), and D1 enforces foreign keys (migrations/0064_show_classes_discipline.sql's own
 * comment confirms this was checked against a live database), so leaving it out would make a full
 * world reset fail outright the moment an NPC stable has a policy row. Left out of `HORSE_TABLES`
 * deliberately: a horses-only reset keeps stables (and therefore their policies) exactly as it
 * keeps everything else about a stable.
 *
 * Slice 0017 §12 (Part C) adds `buy_offers`, same reasoning as `npc_policy` right beside it - a
 * real foreign key into `stables` (stable_id) and no dependency on `horses` at all (an offer is
 * criteria, not a link to a specific horse), so a horses-only reset leaves it exactly as it leaves
 * every other stable-scoped row.
 */
const WORLD_ONLY_TABLES = ['stable_prefix_history', 'ledger', 'npc_policy', 'buy_offers', 'stables', 'tick_run'] as const;

export const RESET_TABLES = [...HORSE_TABLES, ...WORLD_ONLY_TABLES] as const;

export type ResetTable = (typeof RESET_TABLES)[number];

/** Plain-English names for the admin page - the operator does not read table names. */
export const RESET_TABLE_LABELS: Record<ResetTable, string> = {
  stud_bookings: 'Stud bookings',
  stud_listings: 'Stallions standing at stud',
  listings: 'Horses for sale, and past sales',
  import_candidates: 'Horses offered in a batch',
  import_offers: 'Founding-stock batches',
  horse_ability_words: 'Ability test results',
  horse_class_ranks: 'Show rank progress',
  horse_training: 'Training levels',
  training_programmes: 'Training programmes in progress',
  show_entries: 'Show entries',
  horse_show_summary: 'Horses\' show records',
  show_classes: 'Show classes',
  shows: 'Shows',
  pregnancies: 'Pregnancies',
  coverings: 'Coverings (booked matings)',
  events: 'While-you-were-away notices',
  horse_ancestors: 'Pedigree links',
  horse_knowledge: 'What stables have paid to learn about horses',
  horse_conditions: 'Recorded health conditions',
  horse_incidents: 'Recorded incidents (colic, laminitis, and the rest)',
  horse_evaluations: 'Paid conformation evaluations',
  horses: 'Horses',
  stable_prefix_history: 'Claimed prefixes',
  ledger: 'Money history',
  npc_policy: 'NPC stables\' breeding policies',
  buy_offers: 'NPC standing buy offers',
  stables: 'Stables',
  tick_run: 'Tick history',
};

export function tablesForScope(scope: ResetScope): ResetTable[] {
  return scope === 'world' ? [...RESET_TABLES] : [...HORSE_TABLES];
}

export interface TableCount {
  table: ResetTable;
  label: string;
  rows: number;
  /** False for the tables only a full world reset clears - the page marks these. */
  inHorsesScope: boolean;
}

/**
 * How much is in each table right now, so the confirmation page can say what is about to go.
 * Table names are interpolated into the SQL because they come from RESET_TABLES above and can
 * never come from a request - there is no user input anywhere near this string.
 */
export async function countResetRows(env: Env): Promise<TableCount[]> {
  const horsesScope = new Set<string>(tablesForScope('horses'));
  const results = await env.DB.batch<{ n: number }>(
    RESET_TABLES.map((table) => env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table}`))
  );
  return RESET_TABLES.map((table, i) => ({
    table,
    label: RESET_TABLE_LABELS[table],
    rows: results[i].results[0]?.n ?? 0,
    inHorsesScope: horsesScope.has(table),
  }));
}

export interface ResetResult {
  scope: ResetScope;
  rowsDeleted: number;
}

/**
 * Empties every table in scope, then - for a full world reset - puts the clock back to day zero
 * and forgets each account's last-used stable, which no longer exists.
 *
 * `paused` is deliberately left exactly as the operator has it. A reset is about world content;
 * silently unpausing here would let the next cron tick start moving a world the operator had
 * stopped on purpose. Every other clock column is reset, because they describe a world that is
 * now gone.
 *
 * A full world reset's blanket `DELETE FROM stables` also removes every NPC stable - each is a
 * stable like any other, and the migrations that created them (0040, 0085, 0097, 0136, 0137, 0168,
 * 0172) only ever run once, so nothing would recreate them afterwards. All twelve (the three renamed
 * Quarter Horse personalities - Apples and Oats Ranch, Bronco Valley, Horseshoe Bay - the six Paso
 * Fino and German Warmblood personalities slice 0023 added, Dressur Stables (migration 0168, German
 * Warmblood's second discipline barn, targeting Dressage), the Consignment Yard, and the show barn
 * itself (migration 0172, slice 0026 stage 4, split off Apples and Oats Ranch)) are re-inserted here,
 * empty, in exactly the shape those migrations leave them in, along with all nine real `npc_policy`
 * rows - without the policy rows, every breeding NPC stable comes back after a reset and none of them
 * ever breeds again. Apples and Oats Ranch is a real, empty breeding stable like the rest, stocked by
 * hand from `/admin/npc`'s outcross control (slice 0015 §7.3) or left to breed on its own - a reset
 * simply leaves it in that same unstocked state. The show barn is re-stocked from /admin/shows'
 * "Restock show barn to plan" button, or automatically by the tick's own top-up stage on whichever
 * tick runs next (`topUpShowBarnToPlan`, idempotent the same way `stockShowBarn` used to be). The
 * Consignment Yard gets no `npc_policy` row either, deliberately matching migration 0097 - it never
 * breeds, shows or buys, and `runConsignments` mints its next batch on the tick immediately following
 * the reset (`nextConsignmentDueGameDay` treats "no listing yet" as due now).
 */
/**
 * One personality stable's three statements (stable, prefix history, policy) - slice 0023 grew the
 * roster from three stables to nine, at which point nine copies of the same three-statement shape
 * stopped being the boring option and started being the error-prone one. `capacity` is 200 for a
 * volume breeder (matching Apples and Oats Ranch's original show-field-filler role) and 40 for
 * everything else (slice 0015 §12.2's "generous headroom, no play data yet" reasoning, unchanged).
 */
function personalityStableStatements(
  env: Env,
  params: {
    prefix: string;
    capacity: number;
    personalityCode: string;
    target: { kind: 'conformation'; breedCode: string } | { kind: 'ability'; disciplineCode: string };
    noiseSd: number;
    retentionBias: number;
    intervalDays: number;
    maxPairs: number;
    priceMultiplier: number;
    priceSpread: number;
    balanceFloor: number;
  }
) {
  const ts = nowUtcSeconds();
  const stableStmt = env.DB
    .prepare(
      `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
       VALUES (NULL, ?, ?, 0, 1, 1, 0, ?, 0, ?, 1)`
    )
    .bind(params.prefix, params.prefix, params.capacity, ts);
  const historyStmt = env.DB
    .prepare(
      `INSERT INTO stable_prefix_history (stable_id, prefix, from_game_day, to_game_day, claimed_by_account_id, created_real_ts)
       VALUES ((SELECT id FROM stables WHERE prefix = ?), ?, 0, NULL, NULL, ?)`
    )
    .bind(params.prefix, params.prefix, ts);
  // balance_floor mirrors migrations/0126 - a reset that recreated these stables without it would
  // leave every one of them with the floor switched off (the column defaults to 0), and nobody
  // would notice until the market quietly stopped moving.
  const policyStmt =
    params.target.kind === 'conformation'
      ? env.DB
          .prepare(
            `INSERT INTO npc_policy (stable_id, personality_code, target_kind, target_breed_id, selection_noise_sd, retention_bias, breeding_interval_game_days, max_pairs_per_cycle, market_price_multiplier, market_price_spread, balance_floor)
             VALUES ((SELECT id FROM stables WHERE prefix = ?), ?, 'conformation', (SELECT id FROM breeds WHERE code = ?), ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            params.prefix,
            params.personalityCode,
            params.target.breedCode,
            params.noiseSd,
            params.retentionBias,
            params.intervalDays,
            params.maxPairs,
            params.priceMultiplier,
            params.priceSpread,
            params.balanceFloor
          )
      : env.DB
          .prepare(
            `INSERT INTO npc_policy (stable_id, personality_code, target_kind, target_discipline_code, selection_noise_sd, retention_bias, breeding_interval_game_days, max_pairs_per_cycle, market_price_multiplier, market_price_spread, balance_floor)
             VALUES ((SELECT id FROM stables WHERE prefix = ?), ?, 'ability', ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            params.prefix,
            params.personalityCode,
            params.target.disciplineCode,
            params.noiseSd,
            params.retentionBias,
            params.intervalDays,
            params.maxPairs,
            params.priceMultiplier,
            params.priceSpread,
            params.balanceFloor
          );
  return [stableStmt, historyStmt, policyStmt];
}

const CONFORMATION_SPECIALIST_NUMBERS = { noiseSd: 3.0, retentionBias: 0.1, intervalDays: 180, maxPairs: 2, priceMultiplier: 1.25, priceSpread: 0.08, balanceFloor: 5000, capacity: 40 };
const DISCIPLINE_BARN_NUMBERS = { noiseSd: 4.0, retentionBias: 0.1, intervalDays: 150, maxPairs: 2, priceMultiplier: 1.1, priceSpread: 0.1, balanceFloor: 5000, capacity: 40 };
const VOLUME_BREEDER_NUMBERS = { noiseSd: 12.0, retentionBias: 0.05, intervalDays: 60, maxPairs: 4, priceMultiplier: 0.85, priceSpread: 0.15, balanceFloor: 3000, capacity: 200 };

export async function resetWorld(env: Env, scope: ResetScope): Promise<ResetResult> {
  // `consignment_injections.applied_horse_id` is a real foreign key into `horses` (migration 0096),
  // so something has to deal with it *before* `DELETE FROM horses` runs. Nothing did until this was
  // fixed, and the moment the operator's first queued allele was actually consumed by a batch the
  // whole reset batch started rolling back on a FOREIGN KEY constraint - which reaches the operator
  // as a bare "Something went wrong." 500 (src/index.ts), i.e. a button that does nothing and says
  // nothing. src/db/horseRemoval.ts's `deletableHorseSql` header states the rule this file had to
  // obey and didn't: every table with a `REFERENCES horses (id)` column belongs in one list or
  // another, or the delete fails inside the batch.
  //
  // It is handled here rather than added to HORSE_TABLES because the two scopes want different
  // things from it, which a whole-table DELETE cannot express:
  //
  //  - A horses-only reset leaves the clock running, so a still-`queued` injection is a pending
  //    instruction that is just as valid tomorrow as it was today - silently cancelling it would be
  //    a surprise the operator never asked for. Only the `applied` rows go, and they go because the
  //    horse each one names has just been deleted: with no horse to point at, nothing is left of
  //    that record worth reading. (`queued` and `cancelled` rows always have a NULL
  //    `applied_horse_id`, so this clause is exactly the set that breaks the foreign key.)
  //  - A full world reset puts `game_day` back to 0, which makes every `eligible_from_game_day` in
  //    the table describe a world that no longer exists - a queue deferred to day 420 of the old
  //    world would sit dormant for 420 days of the new one (computeInjectionEligibleFromGameDay,
  //    src/db/consignment.ts). The whole table goes.
  const injectionStatements =
    scope === 'world'
      ? [env.DB.prepare('DELETE FROM consignment_injections')]
      : [env.DB.prepare('DELETE FROM consignment_injections WHERE applied_horse_id IS NOT NULL')];

  const tables = tablesForScope(scope);
  const statements = [...injectionStatements, ...tables.map((table) => env.DB.prepare(`DELETE FROM ${table}`))];

  if (scope === 'world') {
    statements.push(env.DB.prepare('UPDATE accounts SET last_active_stable_id = NULL'));
    statements.push(
      ...personalityStableStatements(env, {
        prefix: QH_VOLUME_BREEDER_PREFIX,
        personalityCode: 'volume_breeder',
        target: { kind: 'conformation', breedCode: 'QH' },
        ...VOLUME_BREEDER_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: QH_CONFORMATION_SPECIALIST_PREFIX,
        personalityCode: 'conformation_specialist',
        target: { kind: 'conformation', breedCode: 'QH' },
        ...CONFORMATION_SPECIALIST_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: QH_DISCIPLINE_BARN_PREFIX,
        personalityCode: 'discipline_barn',
        target: { kind: 'ability', disciplineCode: 'barrels' },
        ...DISCIPLINE_BARN_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: PF_CONFORMATION_SPECIALIST_PREFIX,
        personalityCode: 'conformation_specialist',
        target: { kind: 'conformation', breedCode: 'PF' },
        ...CONFORMATION_SPECIALIST_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: PF_DISCIPLINE_BARN_PREFIX,
        personalityCode: 'discipline_barn',
        target: { kind: 'ability', disciplineCode: 'gaited' },
        ...DISCIPLINE_BARN_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: PF_VOLUME_BREEDER_PREFIX,
        personalityCode: 'volume_breeder',
        target: { kind: 'conformation', breedCode: 'PF' },
        ...VOLUME_BREEDER_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: GW_CONFORMATION_SPECIALIST_PREFIX,
        personalityCode: 'conformation_specialist',
        target: { kind: 'conformation', breedCode: 'GW' },
        ...CONFORMATION_SPECIALIST_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: GW_DISCIPLINE_BARN_PREFIX,
        personalityCode: 'discipline_barn',
        target: { kind: 'ability', disciplineCode: 'jumping' },
        ...DISCIPLINE_BARN_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: GW_VOLUME_BREEDER_PREFIX,
        personalityCode: 'volume_breeder',
        target: { kind: 'conformation', breedCode: 'GW' },
        ...VOLUME_BREEDER_NUMBERS,
      })
    );
    statements.push(
      ...personalityStableStatements(env, {
        prefix: GW_DRESSAGE_BARN_PREFIX,
        personalityCode: 'discipline_barn',
        target: { kind: 'ability', disciplineCode: 'dressage' },
        ...DISCIPLINE_BARN_NUMBERS,
      })
    );
    // Slice 0026 stage 4 §4.2/§4.10: the show barn, split from the QH volume breeder above - no
    // npc_policy row, same shape as the Consignment Yard right below, which is what keeps
    // npcBreeding.ts's `SELECT * FROM npc_policy` from ever breeding it. Name and prefix are
    // identical (see src/db/npc.ts's SHOW_BARN_PREFIX comment for why this isn't 'Fair Meadow').
    statements.push(
      env.DB
        .prepare(
          `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
           VALUES (NULL, ?, ?, 0, 1, 1, 0, 100, 0, ?, 1)`
        )
        .bind(SHOW_BARN_PREFIX, SHOW_BARN_PREFIX, nowUtcSeconds())
    );
    statements.push(
      env.DB
        .prepare(
          `INSERT INTO stable_prefix_history (stable_id, prefix, from_game_day, to_game_day, claimed_by_account_id, created_real_ts)
           VALUES ((SELECT id FROM stables WHERE prefix = ?), ?, 0, NULL, NULL, ?)`
        )
        .bind(SHOW_BARN_PREFIX, SHOW_BARN_PREFIX, nowUtcSeconds())
    );
    statements.push(
      env.DB
        .prepare(
          `INSERT INTO stables (account_id, name, prefix, prefix_set_game_day, prefix_locked, is_npc, balance, capacity, created_game_day, created_real_ts, active)
           VALUES (NULL, 'The Consignment Yard', ?, 0, 1, 1, 0, 200, 0, ?, 1)`
        )
        .bind(CONSIGNMENT_DEALER_PREFIX, nowUtcSeconds())
    );
    statements.push(
      env.DB
        .prepare(
          `INSERT INTO stable_prefix_history (stable_id, prefix, from_game_day, to_game_day, claimed_by_account_id, created_real_ts)
           VALUES ((SELECT id FROM stables WHERE prefix = ?), ?, 0, NULL, NULL, ?)`
        )
        .bind(CONSIGNMENT_DEALER_PREFIX, CONSIGNMENT_DEALER_PREFIX, nowUtcSeconds())
    );
    statements.push(
      env.DB
        .prepare(
          `UPDATE world SET
             game_day = 0,
             tick_seq = 0,
             season_index = 0,
             last_tick_local_date = NULL,
             last_tick_slot_local = NULL,
             last_tick_real_ts = NULL,
             started_real_ts = ?
           WHERE id = 1`
        )
        .bind(nowUtcSeconds())
    );
  }

  const results = await env.DB.batch(statements);
  const rowsDeleted = results
    .slice(0, injectionStatements.length + tables.length)
    .reduce((sum, r) => sum + (r.meta.changes ?? 0), 0);

  return { scope, rowsDeleted };
}
