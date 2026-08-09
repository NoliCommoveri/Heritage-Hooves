-- Slice 0027 §3.1, migration 4 of 5 (phase 1): widens ledger.kind's CHECK constraint to include
-- 'training' - charged on POST /horses/:id/train?action=start, the moment a player commits to a
-- programme (src/db/training.ts). Its own kind rather than reusing an existing one, same reasoning
-- as prenatal_care's own migration: the ledger is a thing a child reads.
--
-- Same table-rebuild shape as every ledger-kind addition before it - SQLite cannot ALTER a CHECK
-- constraint, and nothing has a foreign key pointing into ledger. 0185_ledger_add_prenatal_care_kind.sql
-- is the most recent worked example.
CREATE TABLE ledger_new (
  id INTEGER PRIMARY KEY,
  stable_id INTEGER NOT NULL REFERENCES stables (id),
  amount INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('opening', 'upkeep', 'prize', 'adjustment', 'vet', 'farrier', 'sale', 'purchase', 'commission', 'stud_fee_paid', 'stud_fee_received', 'pet_home_payout', 'evaluation', 'time_warp', 'gelding', 'prenatal_care', 'training')),
  reference_type TEXT,
  reference_id INTEGER,
  description TEXT NOT NULL,
  game_day INTEGER NOT NULL,
  created_real_ts INTEGER NOT NULL,
  counterparty_stable_id INTEGER REFERENCES stables (id),
  same_account INTEGER NOT NULL DEFAULT 0
);

INSERT INTO ledger_new (id, stable_id, amount, kind, reference_type, reference_id, description, game_day, created_real_ts, counterparty_stable_id, same_account)
SELECT id, stable_id, amount, kind, reference_type, reference_id, description, game_day, created_real_ts, counterparty_stable_id, same_account
FROM ledger;

DROP TABLE ledger;

ALTER TABLE ledger_new RENAME TO ledger;

CREATE INDEX idx_ledger_stable_id ON ledger (stable_id, id DESC);
