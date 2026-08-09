-- Raises Three-Day Eventing's default_noise_sd 5.5 -> 11 (doubled), an operator decision taken
-- directly (not from a slice document), after docs/analysis/lab/horse-lab.mts's `noise` command
-- had already flagged eventing as the one discipline seeded LUCKIER than its own measured
-- population spread would justify (seeded/implied ratio 1.26, vs 0.79-0.99 "in proportion" for
-- racing/jumping/endurance/dressage, and barrels at 0.42 the least luck-driven). The operator's
-- reasoning: real-world three-day eventing (dressage + cross-country + show jumping across
-- multiple days, weather and footing changing between phases, more chances for a rail or a
-- refusal) is plausibly the one discipline where a good horse least reliably wins on paper - a
-- deliberate departure from "tune noise to the measured signal" for this one discipline, not a
-- correction of a mistake.
--
-- Measured with a one-off lab sweep (not committed - see docs/build-log.md, 2026-08-09) against a
-- 6-breed field (12 each of QH/AR/TB/PF/FR/NOK, low band, GW/IC excluded, 300 random 8-horse
-- shows): at 5.5 the field's best breed (Arabian) won 18.9% of entries against a 16.7% even
-- baseline; at 11 that fell to 17.9%, continuing to flatten toward even through 18-24 with
-- diminishing further effect past 18. 11 is the smallest step that unambiguously makes eventing
-- the single luckiest discipline in the game (next highest seeded value is endurance at 7.3)
-- without yet being past the point of doubling doing most of the work. First guess, like every
-- other discipline's own noise_sd at seed time - re-measure with horse-lab.mjs's `noise`/`class`
-- commands before trusting it further.
--
-- NOTE, so a future session does not read the sweep as proof of concept: raising noise flattens
-- EVERY breed's win rate toward the 1-in-6 even baseline, including the front-runner - it cannot
-- selectively lift one breed (here, Nokota) toward a specific target share. Nokota's win rate held
-- at ~10-11% across the whole swept range (5.5 through 24); closing the gap between Nokota's
-- measured standing and slice/migration 0193's predicted "2nd of 8 breeds" is a genetics/aptitude
-- question, not a noise question, and remains open.
UPDATE disciplines
SET default_noise_sd = 11
WHERE code = 'eventing';
