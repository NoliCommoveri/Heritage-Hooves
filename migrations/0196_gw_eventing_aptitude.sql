-- Gives German Warmblood a discipline_aptitudes entry for eventing, the fix migration 0193 itself
-- reserved ("Deliberately NOT given a breeds.discipline_aptitudes entry ... Revisit with a real
-- migration if play shows it needs one"). Play showed it: a horse-lab head-to-head (12 each of
-- Arabian, Friesian and German Warmblood, low band, 300 random 8-horse fields, against migration
-- 0195's noise_sd 11) had German Warmblood winning 16.6% of its entries against a 33.3% even
-- three-way baseline - roughly double the next breed - despite eventing's ability weights having
-- no single dominant trait by design. The actual cause is not stamina/endurance (German
-- Warmblood's weakest of the five eventing-weighted traits, ceiling 58) but that its three
-- highest-ceiling traits (jump_scope 94, trainability 90, agility 78) are exactly eventing's three
-- most heavily weighted ones - a breed can be a genuine all-rounder in every OTHER discipline and
-- still come out the strongest single competitor in the one built to reward having no weak link.
--
-- 0.95 matches the existing +/-0.05 cap (migration 0144's own documented ceiling: "push these past
-- +/-0.06 and breed stops being a strong tendency and becomes a gate") and is the same number
-- German Warmblood already carries for barrels. Swept against the same 3-breed field before
-- choosing it: 0.98 -> GW 15.8%, 0.96 -> 15.3%, 0.95 -> 14.7%, 0.93 -> 13.2% (roughly even with
-- Friesian), 0.90 -> 11.9% (below both). 0.95 was chosen over the more evening 0.93 to stay inside
-- the documented convention rather than push past it for one discipline; it narrows the gap
-- substantially (16.6% -> 14.7%) without fully erasing it. Revisit if play still finds it
-- dominant - the next step past 0.95 is a real departure from the +/-0.05 rule, not a bigger
-- number inside it.
--
-- No other breed touched: the 6-breed and 3-breed lab runs that surfaced this only ever found
-- German Warmblood the outlier - Arabian and Friesian came out close to each other and close to
-- even. json_set preserves GW's existing six-discipline entries (migration 0144) untouched.
UPDATE breeds
SET discipline_aptitudes = json_set(discipline_aptitudes, '$.disciplines.eventing', 0.95)
WHERE code = 'GW';
