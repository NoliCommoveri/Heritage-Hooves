-- Slice 0029 §2.3, migration 3 of 6: the ten ability type loci, seeded into the `loci` table the
-- admin create-horse form and the testing page both read - the same table 0015/0050/0113/0145/0186
-- seed for every other locus. Appended after HP (sort_order 32-41), never inserted earlier - the
-- same RNG-order reason every migration above states, even though the `loci` table itself carries no
-- RNG stream.
--
-- alleles is the full 25-rung ladder, same as the five conformation type loci (migration 0186).
-- category 'ability_gene' is new, alongside 'type_gene' - two loci per trait rather than one, so a
-- pair is named in the teaching text.
INSERT INTO loci (code, name, category, inheritance, alleles, teaching_text, enabled, sort_order) VALUES
('ST1', 'Stamina (ability, gene 1 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 32),
('ST2', 'Stamina (ability, gene 2 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 33),
('JS1', 'Jump scope (ability, gene 1 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 34),
('JS2', 'Jump scope (ability, gene 2 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 35),
('SP1', 'Speed (ability, gene 1 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 36),
('SP2', 'Speed (ability, gene 2 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 37),
('TR1', 'Trainability (ability, gene 1 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 38),
('TR2', 'Trainability (ability, gene 2 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 39),
('AG1', 'Agility (ability, gene 1 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 40),
('AG2', 'Agility (ability, gene 2 of 2)', 'ability_gene', 'co-dominant',
 '["2","6","10","14","18","22","26","30","34","38","42","46","50","54","58","62","66","70","74","78","82","86","90","94","98"]',
 'One of two genes for this trait, 25 possible values each. A horse''s ability is the average of all four copies across both genes - there is no fault to see, only a show result.',
 1, 41);
