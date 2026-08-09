-- Slice 0029 §2.2, migration 6 of 6: breeds.ability_ranges (migrations 0187/0188) replaces
-- breeds.ability_bias (migrations 0141/0142) entirely - a probability nudge and a hard bound are two
-- answers to the same question, and the bound is the better one; keeping both would double-count
-- breed identity the same way parseAbilityBias's own comment refuses to double-count it for
-- conformation.
--
-- Zeroed rather than dropped (a `breeds` rebuild is not worth it for one column) - every offset set
-- to 0 so a future read sees "no leaning" rather than a stale, live-looking number. Column left in
-- place; do not read it as live from here on.
UPDATE breeds
SET ability_bias = '{"v":1,"traits":{"stamina":0,"jump_scope":0,"speed":0,"trainability":0,"agility":0}}'
WHERE ability_bias IS NOT NULL;
