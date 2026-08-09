-- Slice 0029 §2.4, migration 4 of 6: ability_specs added to each quality band, alongside the
-- existing pairs/ability_one_chance (migration 0178) - five pair-specs per band, one per ability
-- trait, each naming FOUR bucket indices (one per allele across the trait's two loci) rather than
-- conformation's two. Buckets are measured downward from the breed's own ceiling
-- (src/engines/ability/gene.ts's abilityAlleleBuckets), not outward from a target.
--
--   high: [0,0,0,0]  [0,0,0,1]  [0,0,1,1]  [1,1,1,2]  [1,2,2,3]
--   mid:  [0,0,0,1]  [0,1,1,1]  [1,1,2,2]  [1,2,2,3]  [2,3,3,3]
--   low:  [0,1,1,2]  [1,2,2,2]  [2,2,3,3]  [2,3,3,3]  [3,3,3,3]
UPDATE config
SET version = version + 1,
    "values" = json_set(
      "values",
      '$.quality_bands.low.ability_specs', json('[[0,1,1,2],[1,2,2,2],[2,2,3,3],[2,3,3,3],[3,3,3,3]]'),
      '$.quality_bands.mid.ability_specs', json('[[0,0,0,1],[0,1,1,1],[1,1,2,2],[1,2,2,3],[2,3,3,3]]'),
      '$.quality_bands.high.ability_specs', json('[[0,0,0,0],[0,0,0,1],[0,0,1,1],[1,1,1,2],[1,2,2,3]]')
    ),
    updated_real_ts = unixepoch()
WHERE id = 1;
