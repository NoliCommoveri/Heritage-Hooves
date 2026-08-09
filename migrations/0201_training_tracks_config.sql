-- Slice 0027 §7/§10.1, migration 5 of 5 (phase 1): the training_tracks config blob, one entry per
-- track (§2.2). One json_set writing the whole nested object at once, the shape quality_bands and
-- feed_levels already use - a track is retuned as a unit from /admin/config, no deploy.
--
-- Both tracks are seeded identical because nothing has measured them apart yet (§10.1's own words),
-- not because they are the same thing - §10.2's measurements already say the *factors* almost
-- certainly should differ, and the operator may split any of these at any time.
--
-- `factors` ships at the specified 1.06 top per §11.2's resolution (2026-08-09): "ship at the
-- specified +6% top... and re-check it against the lab after real play rather than pre-emptively
-- cutting it now."
--
-- `effectiveness_spread` (§2.5, decision 6): a plain uniform draw band around 1.0 - 0.02 is half the
-- size of the smallest ladder rung (Halterbroke's +0.02), deliberately texture rather than a second
-- ladder.
UPDATE config
SET version = version + 1,
    "values" = json_set(
      "values",
      '$.training_tracks',
      json('{
        "groundwork": {
          "words": ["Untrained", "Halterbroke", "Mannered", "Polished", "Finished"],
          "factors": [1.000, 1.020, 1.035, 1.050, 1.060],
          "programme_cost": 250,
          "programme_game_days": 90,
          "sessions_for_bonus_level": 5,
          "min_age_game_days": 360,
          "npc_level": 2,
          "market_factors": [1.0, 1.03, 1.06, 1.10, 1.14],
          "workload_programme": 1,
          "workload_session": 0.5,
          "effectiveness_spread": 0.02
        },
        "in_saddle": {
          "words": ["Untrained", "Started", "Working", "Schooled", "Polished"],
          "factors": [1.000, 1.020, 1.035, 1.050, 1.060],
          "programme_cost": 250,
          "programme_game_days": 90,
          "sessions_for_bonus_level": 5,
          "min_age_game_days": 360,
          "npc_level": 2,
          "market_factors": [1.0, 1.03, 1.06, 1.10, 1.14],
          "workload_programme": 1,
          "workload_session": 0.5,
          "effectiveness_spread": 0.02
        }
      }')
    ),
    updated_real_ts = unixepoch()
WHERE id = 1;
