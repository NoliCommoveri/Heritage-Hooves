-- A seventh discipline, requested directly (not from a slice document), following the exact
-- pure-data precedent migration 0108 used for the other five: createShowIfMissing already creates
-- one class per enabled discipline off the disciplines table, so this needs no code change - only
-- this row plus the config cap bump in migration 0194 (without which a discipline sorted past the
-- cap is never actually scheduled).
--
-- Three-Day Eventing is deliberately the one discipline with no dominant trait - every other
-- discipline leans hard on a single ability (barrels->agility 1.5, racing->speed 1.6,
-- jumping->jump_scope 1.6, endurance->stamina 1.8, dressage->trainability 1.6), which is exactly
-- why Nokota and Icelandic (both built flat on purpose - see migration 0188's own comments) win
-- nothing today: a discipline that peaks on one trait rewards whoever's ability_ranges ceiling
-- peaks there, and neither of those two breeds peaks anywhere. Weighting all five traits within a
-- narrow band (0.5-1.2, no dominant weight above 1.2) instead rewards a horse with no weak link -
-- ceiling-based scoring puts Nokota 2nd (behind German Warmblood, ahead of Arabian/Thoroughbred)
-- and brings Icelandic off the bottom into mid-pack, without touching any other discipline's own
-- numbers. jump_scope and trainability are weighted for the sport's two jumping-adjacent phases
-- (cross-country, show jumping) plus the dressage test; stamina carries real weight for the
-- endurance phase the sport is named for; agility leads narrowly as the one trait every phase asks
-- for; speed is discounted since cross-country pace is not a sprint.
--
-- Deliberately NOT given a breeds.discipline_aptitudes entry (migration 0144) - a missing key
-- reads as 1.00 (no opinion), so the outcome here comes purely from the ability-window genetics
-- above rather than an added breed-preference multiplier re-tilting it the way that table does for
-- Jumping/Endurance. Revisit with a real migration if play shows it needs one.
--
-- min_age_game_days matches Dressage/Jumping (1440, 4 years) - the two disciplines this one draws
-- from - rather than Endurance's 1800, which reflects sheer distance-toughness this discipline
-- doesn't ask for on its own. default_noise_sd (5.5) is a first guess sitting between Jumping's 5.5
-- and Dressage's 6.2, same as every other discipline's own noise_sd was reasoned rather than
-- measured at seed time (0108's own comment) - re-measure with docs/analysis/horse-lab.mjs before
-- trusting it. requires_gait is 0 and crosses_eligible is 1, matching every discipline but Gaited
-- Pleasure - deliberately open, not restricted by breed or gait.
INSERT INTO disciplines (code, name, ability_weights, requires_gait, crosses_eligible, min_age_game_days, default_noise_sd, teaching_text, enabled, sort_order) VALUES
('eventing', 'Three-Day Eventing',
 '{"v":1,"traits":{"speed":0.5,"stamina":1.1,"jump_scope":1.1,"trainability":1.1,"agility":1.2}}',
 0, 1, 1440, 5.5,
 'Dressage, cross-country and show jumping in one score. Rewards a horse with no weak link over one with a single spike - stamina and scope matter, but nothing here dominates the way it does in a single-phase class.',
 1, 7);
