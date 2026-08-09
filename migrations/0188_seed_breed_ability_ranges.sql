-- Slice 0029 §4, migration 2 of 6: the eight breeds' ability windows. First guesses, drawn to agree
-- with the leanings already decided in migration 0142 (now zeroed, see 0192) and the aptitudes in
-- 0144. Tune by watching results, not by reasoning harder (docs/breed-ideal-vectors.md §4's own
-- instruction, repeated here).
--
-- Every window is ten rungs (40 points) tall. The three ratchet-eligible traits per breed are
-- src/engines/breeds/abilityRange.ts's ratchetEligibleTraits (the top three ceilings, tie-broken by
-- ABILITY_TRAITS order) - not stored separately, so they can never drift out of agreement with the
-- window. Noted here only as a comment for a human reading the migration:
--   QH:  ★ speed, trainability, agility
--   AR:  ★ stamina, trainability, agility
--   TB:  ★ stamina, jump_scope, speed
--   GW:  ★ jump_scope, trainability, agility
--   FR:  ★ jump_scope, trainability, agility
--   PF:  ★ speed, trainability, agility
--   IC:  ★ stamina, trainability, agility
--   NOK: ★ stamina, speed, agility

-- Quarter Horse: the sprinter and cow horse - speed and agility at the top, stamina and jump given up.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":18,"ceiling":58},
  "jump_scope":{"floor":14,"ceiling":54},
  "speed":{"floor":54,"ceiling":94},
  "trainability":{"floor":34,"ceiling":74},
  "agility":{"floor":50,"ceiling":90}
}}' WHERE code = 'QH';

-- Arabian: the endurance breed. Stamina leads, jump given up entirely.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":54,"ceiling":94},
  "jump_scope":{"floor":10,"ceiling":50},
  "speed":{"floor":30,"ceiling":70},
  "trainability":{"floor":42,"ceiling":82},
  "agility":{"floor":34,"ceiling":74}
}}' WHERE code = 'AR';

-- Thoroughbred: built to gallop and keep galloping. Speed and stamina paired, trainability/agility
-- given up - the mirror image of the Warmblood below.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":46,"ceiling":86},
  "jump_scope":{"floor":38,"ceiling":78},
  "speed":{"floor":54,"ceiling":94},
  "trainability":{"floor":14,"ceiling":54},
  "agility":{"floor":18,"ceiling":58}
}}' WHERE code = 'TB';

-- German Warmblood: the modern sport horse. Scope over a fence and trainability, paid for with speed
-- and stamina - the direct fix for the operator's 2026-08-08 report ("best stamina on Arabian was
-- identical to best stamina on quarter horse").
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":18,"ceiling":58},
  "jump_scope":{"floor":54,"ceiling":94},
  "speed":{"floor":14,"ceiling":54},
  "trainability":{"floor":50,"ceiling":90},
  "agility":{"floor":38,"ceiling":78}
}}' WHERE code = 'GW';

-- Friesian: the baroque carriage and dressage horse. Trainability above all, notably slow.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":26,"ceiling":66},
  "jump_scope":{"floor":30,"ceiling":70},
  "speed":{"floor":10,"ceiling":50},
  "trainability":{"floor":54,"ceiling":94},
  "agility":{"floor":34,"ceiling":74}
}}' WHERE code = 'FR';

-- Paso Fino: the gaited breed. Agility and trainability - smooth and precise rather than fast or bold.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":22,"ceiling":62},
  "jump_scope":{"floor":6,"ceiling":46},
  "speed":{"floor":26,"ceiling":66},
  "trainability":{"floor":46,"ceiling":86},
  "agility":{"floor":54,"ceiling":94}
}}' WHERE code = 'PF';

-- Icelandic: gaited, hardy, small. Stamina and footwork; no ceiling reaches 94 anywhere - it wins by
-- having no hole rather than by having a peak.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":50,"ceiling":90},
  "jump_scope":{"floor":10,"ceiling":50},
  "speed":{"floor":6,"ceiling":46},
  "trainability":{"floor":34,"ceiling":74},
  "agility":{"floor":46,"ceiling":86}
}}' WHERE code = 'IC';

-- Nokota: deliberately the flattest row in the set (nothing above 82, nothing below 66 in the
-- ceilings) - an unselected landrace should be even, not specialised, matching the treatment 0142
-- and 0144 already gave it.
UPDATE breeds SET ability_ranges = '{"v":1,"traits":{
  "stamina":{"floor":42,"ceiling":82},
  "jump_scope":{"floor":26,"ceiling":66},
  "speed":{"floor":34,"ceiling":74},
  "trainability":{"floor":30,"ceiling":70},
  "agility":{"floor":38,"ceiling":78}
}}' WHERE code = 'NOK';
