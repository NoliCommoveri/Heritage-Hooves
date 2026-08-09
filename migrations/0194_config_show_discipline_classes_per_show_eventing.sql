-- show_discipline_classes_per_show (migration 0066) has sat at 6 since it was seeded to exactly
-- match the six disciplines migration 0108 later filled in. createShowIfMissing takes
-- getEnabledDisciplines().slice(0, cap) (src/db/shows.ts), so with Three-Day Eventing added at
-- sort_order 7 (migration 0193) and the cap left at 6, eventing would sort past the cap and never
-- actually be scheduled into a show. Raised to 7 to cover all seven disciplines now enabled.
UPDATE config
SET version = version + 1,
    "values" = json_set(
      "values",
      '$.show_discipline_classes_per_show', 7
    ),
    updated_real_ts = unixepoch()
WHERE id = 1;
