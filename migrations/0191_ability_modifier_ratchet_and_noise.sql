-- Slice 0029 §2.3/§3 + the ratchet addendum (docs, "Addendum to Slice 0029 - the ratchet's
-- allele-selection rule"), migration 5 of 6.
--
-- ability_modifier_step: the demoted polygenic tie-breaker's weight for ability traits, mirroring
-- conformation_modifier_step (migration 0179) - default 0.1.
--
-- The addendum supersedes §9.3's single ability_ratchet_rungs scalar (never seeded - this slice was
-- "specified, not built" when the addendum landed) with two values, since the ratchet is now a
-- guaranteed worst-allele move plus a number of independent random draws rather than one rung count:
--   ability_ratchet_worst_rungs (1): rungs the guaranteed worst-allele move is worth.
--   ability_ratchet_random_draws (2): independent, with-replacement draws from the non-worst three
--     alleles (including best), each worth 1 rung.
-- Total per ratchet event is 3 at these defaults. The window clamp (§2.2) makes this safe regardless
-- of total - see the addendum §3's own reasoning.
--
-- ability_noise_sd moves from 6 (its value since migration 0179, which split it off
-- conformation_noise_sd) to 1 (§3): birth noise was ~40% of all ability variance, rolled once,
-- permanent and invisible - the one thing a child could do nothing about and could not even see.
-- show_noise_sd (5) already supplies day-to-day drama at the point where it belongs (a horse having
-- a bad day at a show), applied AFTER the window clamp, at scoring, not at expression.
UPDATE config
SET version = version + 1,
    "values" = json_set(
      "values",
      '$.ability_modifier_step', 0.10,
      '$.ability_ratchet_worst_rungs', 1,
      '$.ability_ratchet_random_draws', 2,
      '$.ability_noise_sd', 1
    ),
    updated_real_ts = unixepoch()
WHERE id = 1;
