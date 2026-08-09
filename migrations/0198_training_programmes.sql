-- Slice 0027 §7, migration 2 of 5 (phase 1): one row per training enrolment. `programme_code` is the
-- same prefixed key horse_training uses (§2.1) - 'groundwork' or 'saddle:<discipline_code>'.
--
-- `length_game_days`/`due_game_day` are snapshotted from the track's own `programme_game_days` at
-- start (CLAUDE.md §5.5) - retuning the config later must never move a horse already in work.
-- `sessions_done`/`last_session_tick_seq`/`last_session_game_day` are §3.2's session bookkeeping:
-- the tick_seq guard is what limits a horse to one session per tick regardless of how often its page
-- is refreshed (§3.2's "checking back more often than the tick fires gains a child nothing").
--
-- `rng_seed`/`effectiveness` (§2.5, decision 6): minted with randomSeed() at start, the same
-- convention pregnancies.rng_seed and import_offers.rng_seed already use. `effectiveness` is drawn
-- once from deriveSeed(rng_seed, 'effectiveness') and never re-rolled for this one enrolment - a
-- plain uniform draw inside the track's own `effectiveness_spread` (config, migration 0201).
--
-- `status` flips to 'completed' on the tick (completeDueTrainingProgrammes) - the flip itself is
-- what makes completion idempotent (CLAUDE.md §5.4): a re-fired tick finds no 'in_progress' row left
-- to act on.
CREATE TABLE training_programmes (
  id INTEGER PRIMARY KEY,
  horse_id INTEGER NOT NULL REFERENCES horses (id),
  programme_code TEXT NOT NULL,
  started_game_day INTEGER NOT NULL,
  length_game_days INTEGER NOT NULL,
  due_game_day INTEGER NOT NULL,
  sessions_done INTEGER NOT NULL DEFAULT 0,
  last_session_tick_seq INTEGER,
  last_session_game_day INTEGER,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress', 'completed')),
  cost_paid INTEGER NOT NULL,
  rng_seed INTEGER NOT NULL,
  effectiveness REAL NOT NULL,
  created_game_day INTEGER NOT NULL
);

-- The tick's own due-programme sweep (§3.3): every 'in_progress' row whose due_game_day has arrived.
CREATE INDEX idx_training_programmes_status_due ON training_programmes (status, due_game_day);

-- §3.1's "already in progress" refusal (decision 5/§11.1: any track, not scoped to one
-- programme_code) and the Training card's own "what's running right now" read.
CREATE INDEX idx_training_programmes_horse_status ON training_programmes (horse_id, status);
