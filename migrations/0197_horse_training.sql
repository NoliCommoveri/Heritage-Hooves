-- Slice 0027 §7, migration 1 of 5 (phase 1): the permanent training level a horse holds in one
-- track. `programme_code` is a prefixed key, never a separate `track` column - 'groundwork' for the
-- one Groundwork track, 'saddle:<discipline_code>' for one In-Saddle track per discipline (§2.1).
-- The track is always derivable from the prefix (src/engines/training/programmes.ts's trackOf), so
-- nothing can disagree with it and a new discipline needs no migration here.
--
-- `effectiveness` (§2.5, decision 6): the most recently COMPLETED programme's rolled multiplier for
-- this track, not an average across a horse's training history and not fixed for its lifetime -
-- overwritten in place each time a programme in this same programme_code completes
-- (completeDueTrainingProgrammes, src/db/training.ts). Defaults to 1.0, same as level 0 - a horse
-- with no completed programme in a track reads as flat as an untrained one.
--
-- `last_trained_game_day`/`total_sessions` do nothing yet (§3.5 - no decay in the first pass),
-- exactly as schema §4.6 always intended: a future decay mechanic reads a column that already
-- exists, with no schema change.
CREATE TABLE horse_training (
  id INTEGER PRIMARY KEY,
  horse_id INTEGER NOT NULL REFERENCES horses (id),
  programme_code TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 0,
  effectiveness REAL NOT NULL DEFAULT 1.0,
  last_trained_game_day INTEGER,
  total_sessions INTEGER NOT NULL DEFAULT 0,
  UNIQUE (horse_id, programme_code)
);

-- The Training card (phase 2) reads every row for one horse - the UNIQUE index above already covers
-- that (horse_id leads it). judgeOneClass's batched per-class lookup (§2.3) runs the other way,
-- one programme_code against a whole class's worth of horse_ids at once, which the UNIQUE index does
-- not serve - hence this second index.
CREATE INDEX idx_horse_training_programme_code ON horse_training (programme_code, horse_id);
