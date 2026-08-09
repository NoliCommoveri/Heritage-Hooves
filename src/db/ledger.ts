// The money truth table (slice 0009 §4.1/§4.2). stables.balance is a denormalized cache; ledger is
// what it is a cache of. buildLedgerStatements is the ONE function in this codebase allowed to
// change stables.balance - every caller puts its statements into the same env.DB.batch() as
// whatever else the same action writes, so the money and the thing that caused it land together or
// not at all. If you ever find yourself wanting a second function that writes stables.balance,
// stop - that is the rule this file exists to establish (slice 0009 §12).

import type { Env } from '../types';
import { nowUtcSeconds } from '../lib/time';

// 'vet' added by slice 0010 §5.5/§7.1 - genotype test purchases. 'farrier' added by slice 0013
// §5.4 - a farrier call or round. Wellness visits ride on 'vet' and feed rides on 'upkeep' (both
// existing kinds), so neither needed a widening of their own. The ledger table's own CHECK
// constraint was widened in the matching migration each time (0057_ledger_add_vet_kind.sql,
// 0070_ledger_add_farrier_kind.sql); this union must keep matching it exactly, the same way the
// schema's CHECK and this type always have.
// Slice 0017 §5.3 adds three more - 'sale' (the seller's receipt), 'purchase' (the buyer's payment)
// and 'commission' (what the market takes out of the seller's proceeds), widened in
// 0091_ledger_add_market_kinds.sql. Three kinds rather than one net movement because the ledger is
// a thing a child reads.
// Slice 0017 Part D (§13.4) adds two more - 'stud_fee_paid' (the mare owner's payment) and
// 'stud_fee_received' (the stallion owner's receipt), widened in 0105_ledger_add_stud_kinds.sql. A
// stud booking's commission reuses the existing 'commission' kind rather than a third new one - the
// operator decided a stud fee carries the same commission a sale does.
// The pet home (src/db/petHome.ts) adds one more - 'pet_home_payout', a horse leaving the game to a
// pet home rather than to a buyer inside it, widened in 0128_ledger_add_pet_home_kind.sql. One kind
// covers both ways in (a player choosing it, an NPC's listing timing out) because it is one
// mechanic at one price. Its own kind rather than 'sale' so the ledger distinguishes a child buying
// a horse from the world beyond the five of them taking one.
export type LedgerKind =
  | 'opening'
  | 'upkeep'
  | 'prize'
  | 'adjustment'
  | 'vet'
  | 'farrier'
  | 'sale'
  | 'purchase'
  | 'commission'
  | 'stud_fee_paid'
  | 'stud_fee_received'
  | 'pet_home_payout'
  // The paid conformation evaluation (2026-08-05, migration 0157). Its own kind rather than 'vet'
  // because the ledger is a thing a child reads, and it is the one deliberately repeatable purchase
  // in the game - an operator watching where money goes wants it named.
  | 'evaluation'
  // Paying to grow one horse up (2026-08-05, migration 0160). Its own kind because it is the one
  // purchase that buys nothing you can point at - no test result, no horse, no service - and a
  // child reading the money page needs to see what that money was.
  | 'time_warp'
  // Gelding a stallion (slice 0026 §1.2, migration 0171). Its own kind for the same reason every
  // entry above has one - the ledger is a thing a child reads.
  | 'gelding'
  // Mare prenatal care (slice 0028 §2.7, migration 0185) - charged on the covering the moment it's
  // committed, one row per covering that bought it, player or NPC alike.
  | 'prenatal_care'
  // Starting a training programme (slice 0027 §3.1, migration 0200) - charged once, at
  // POST /horses/:id/train?action=start. A session inside a running programme is free (§3.2) and
  // writes no ledger row.
  | 'training';

export interface LedgerEntry {
  stableId: number;
  /** Signed. Negative is money leaving the stable. Integer - never a float (CLAUDE.md §7). */
  amount: number;
  kind: LedgerKind;
  /** What caused it, for tracing back: 'show_entry' | 'stable' | 'tick' | 'account'. Nullable. */
  referenceType: string | null;
  referenceId: number | null;
  /** One short sentence a child can read. "Board for 4 horses, 10 days." */
  description: string;
  gameDay: number;
  /** The stable on the other side of this movement. Null (the default) for everything that is not a
   * trade - board, prizes, vet bills. Slice 0009 left this column unwritten for exactly slice
   * 0017's sale path. */
  counterpartyStableId?: number | null;
  /** 1 when buyer and seller share an account_id (schema §2.4). The whole of slice 0017 §2.2's
   * defence: a minimum listing duration was considered and declined, so a same-account sale is
   * named, visible and queryable rather than prevented. */
  sameAccount?: boolean;
}

export interface LedgerRow {
  id: number;
  stable_id: number;
  amount: number;
  kind: LedgerKind;
  reference_type: string | null;
  reference_id: number | null;
  description: string;
  game_day: number;
  created_real_ts: number;
}

/**
 * Returns the statements that post these entries: one INSERT into `ledger` and one balance UPDATE
 * per entry. The balance update is relative (`balance = balance + ?`), never an absolute write
 * computed in JS - a relative update can't lose a concurrent charge, which is also what makes the
 * tick's missed-tick catch-up arithmetic (§4.3) safe. No `balance_after` column: a stored running
 * total would be wrong the moment two writes interleave, so the Money page computes it at read
 * time instead (see withRunningBalance below).
 */
export function buildLedgerStatements(env: Env, entries: LedgerEntry[]): D1PreparedStatement[] {
  const nowSeconds = nowUtcSeconds();
  const statements: D1PreparedStatement[] = [];
  for (const entry of entries) {
    statements.push(
      env.DB.prepare(
        `INSERT INTO ledger (stable_id, amount, kind, reference_type, reference_id, description, game_day, created_real_ts, counterparty_stable_id, same_account)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(
        entry.stableId,
        entry.amount,
        entry.kind,
        entry.referenceType,
        entry.referenceId,
        entry.description,
        entry.gameDay,
        nowSeconds,
        entry.counterpartyStableId ?? null,
        entry.sameAccount ? 1 : 0
      )
    );
    statements.push(env.DB.prepare('UPDATE stables SET balance = balance + ? WHERE id = ?').bind(entry.amount, entry.stableId));
  }
  return statements;
}

export interface LedgerDisplayRow extends LedgerRow {
  /** Slice 0017 §9: the stable on the other side of a trade, resolved in the same query rather than
   * a lookup per row. Null for every movement that has no counterparty - board, prizes, vet bills,
   * and the commission (which is paid to the market, not to anybody). */
  counterparty_stable_name: string | null;
}

/** The Money page's one stable, newest first, capped at `limit` rows. */
export async function getLedgerForStable(env: Env, stableId: number, limit: number): Promise<LedgerDisplayRow[]> {
  const result = await env.DB.prepare(
    `SELECT l.*, s.name AS counterparty_stable_name
     FROM ledger l LEFT JOIN stables s ON s.id = l.counterparty_stable_id
     WHERE l.stable_id = ? ORDER BY l.id DESC LIMIT ?`
  )
    .bind(stableId, limit)
    .all<LedgerDisplayRow>();
  return result.results ?? [];
}

/**
 * Zips a running balance onto a set of ledger rows given oldest-first (§4.1's invariant means the
 * final row's running balance is the stable's current balance, if every row for that stable is
 * present). Pure, no database access - test/ledger.test.ts exercises this without D1. The Money
 * page fetches newest-first (its natural display order and the shape its LIMIT needs), reverses to
 * oldest-first to call this, then reverses back.
 */
export function withRunningBalance<T extends { amount: number }>(rowsOldestFirst: T[]): (T & { runningBalance: number })[] {
  let running = 0;
  return rowsOldestFirst.map((row) => {
    running += row.amount;
    return { ...row, runningBalance: running };
  });
}

export interface StableBalanceForAdmin {
  id: number;
  name: string;
  is_npc: number;
  balance: number;
  owner_username: string | null;
}

/** /admin/money's stable picker: every active stable, its owner (null for NPC stables), and its
 * current balance. */
export async function listStableBalancesForAdmin(env: Env): Promise<StableBalanceForAdmin[]> {
  const result = await env.DB.prepare(
    `SELECT s.id, s.name, s.is_npc, s.balance, a.username AS owner_username
     FROM stables s
     LEFT JOIN accounts a ON a.id = s.account_id
     WHERE s.active = 1
     ORDER BY s.name ASC`
  ).all<StableBalanceForAdmin>();
  return result.results ?? [];
}

/** Slice 0017 §12 (Part C)'s named mitigation 1: "a 'buying power' figure on /admin/npc - each NPC
 * stable's balance next to what it has spent and earned this season. The operator can see the
 * market drying up before the children feel it." Reads the ledger's own 'purchase' and 'sale' kinds
 * (§5.3) rather than a running counter - the ledger is already the source of truth for money moved,
 * and a season boundary is just a game_day cutoff, so nothing needs to be written specially for
 * this to work. */
export interface SeasonTradeSummary {
  spentBuying: number;
  earnedSelling: number;
}

export async function getSeasonTradeSummary(env: Env, stableId: number, seasonStartGameDay: number): Promise<SeasonTradeSummary> {
  const row = await env.DB.prepare(
    `SELECT
       COALESCE(SUM(CASE WHEN kind = 'purchase' THEN -amount ELSE 0 END), 0) AS spent_buying,
       COALESCE(SUM(CASE WHEN kind IN ('sale', 'pet_home_payout') THEN amount ELSE 0 END), 0) AS earned_selling
     FROM ledger WHERE stable_id = ? AND game_day >= ?`
  )
    .bind(stableId, seasonStartGameDay)
    .first<{ spent_buying: number; earned_selling: number }>();
  return { spentBuying: row?.spent_buying ?? 0, earnedSelling: row?.earned_selling ?? 0 };
}

export interface AdjustmentRow extends LedgerRow {
  stable_name: string;
}

/** /admin/money's "recent adjustments" list, so the same one isn't made twice. */
export async function listRecentAdjustments(env: Env, limit: number): Promise<AdjustmentRow[]> {
  const result = await env.DB.prepare(
    `SELECT l.*, s.name AS stable_name
     FROM ledger l JOIN stables s ON s.id = l.stable_id
     WHERE l.kind = 'adjustment'
     ORDER BY l.id DESC
     LIMIT ?`
  )
    .bind(limit)
    .all<AdjustmentRow>();
  return result.results ?? [];
}
