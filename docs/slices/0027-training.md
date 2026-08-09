# Slice 0027 — Training

**Status: specified, not built.** Written 2026-08-06 from a review of every commitment made about
training across ten earlier documents, and rewritten 2026-08-09 against the codebase as it actually
stands after slices 0028 and 0029 and the world reset. Every measurement in it was taken with
`docs/analysis/horse-lab.mjs` against the shipped engines.

**Updated 2026-08-09, later the same day.** Four things changed after the rewrite above, all from the
operator directly: §11.1 and §11.2 are resolved (below); a sixth decision (§1, §2.5) adds a small,
seeded per-programme **effectiveness** multiplier — deliberately not a big one — so two identically-
trained horses need not score identically, built now specifically as the seam a future professions/
trainer stage can read or bias; the build is split into two phases (§12) because it is too large for
one session; and Three-Day Eventing landed as a seventh discipline (migrations `0193`–`0196`) after the
rewrite was drafted — every discipline count and enumeration in this document now reads seven, and §12
names where the lab needs to actually measure it rather than just count it.

Every decision here is settled except §11.3, which is still open. Where a number is a first guess it
says so (§10).

Next free migration is **`0197`** — `0176`–`0192` belong to slices 0028 and 0029, and `0193`–`0196`
were spent on Three-Day Eventing (requested directly, not from a slice document) before this document's
own migrations were claimed. Numbers are claimed at build time, not when a document is written
(overview §13), and every migration needs registering in `src/db/migrations.ts` (CLAUDE.md §8).

**One thing outside this slice blocks tuning half of it.** The six disciplines' show noise was seeded
from an arithmetic that slices 0028 and 0029 have since invalidated, and the In-Saddle ladder cannot be
tuned until it is re-derived. **Re-derived 2026-08-09 with `horse-lab.mjs noise`, and the answer is not
the one §11.3 predicted** — see the quoted block there before writing any migration.

**Training adds no genotype and reads none**, so it never needed the world reset slices 0028 and 0029
were waiting on. That reset ran on 2026-08-09; no player holds a horse and founding grants have not
gone out.

---

## 0. What already exists

Most of this design was already written down, scattered. Read this before anything else.

| Where | What it says |
|---|---|
| `src/engines/showing/abilityScore.ts` | `trainingFactor` already a defaulted parameter in the multiplier line, pinned 1.0 |
| `src/engines/showing/score.ts` | **no `trainingFactor` parameter, and never has had one** — `ScoreEntryParams` carries `careModifier`, `tackModifier`, `ageModifier` only. The only mention of training is a comment pointing at `realization()` |
| `src/engines/conformation/model.ts` | `realization(ageYears, coi, config, trainingFactor = 1.0, careFactor = 1.0)` — both carried since slice 0006, neither ever set. §2.4 deletes them |
| `src/lib/actions.ts` | `'start_training'` named in the `ACTION_COSTS` comment as a future `ActionKind`, never added |
| `docs/horse-game-schema.md` §4.6 | `horse_training(horse_id, discipline_code, level, last_trained_game_day, total_sessions)`. "Per discipline, no permanent commitment, no decay in the first pass." |
| `docs/horse-game-schema.md` §6.4 | `training_level_applied` on `show_entries` |
| Slice 0012 §2.4 | **do not add that column until this slice.** The modifier line was built as a line of multipliers precisely so training enters as a factor and not a rewrite |
| Slice 0013 §3.4, overview §8a | care deliberately never touches displayed conformation numbers — a horse's neck does not get longer because the farrier came |
| Slice 0020 §5.2, build-log 2026-08-04 | workload is a stand-in (show entries in a trailing 90-day window), **flagged for replacement by real training load** the day training exists |
| Slice 0009 §5.3/§3.4 | training joins the list of things that cost a turn, and the list of things debt blocks |
| Overview §8c | a trainer for hire converts money into training throughput, partially routing around the action budget. Recommendation: leave trainers out of the first pass |
| Overview §12.1, CLAUDE.md §5.5 | training *rates* are a live tunable; programme *lengths* are snapshotted onto the entity |

**Five things about the current codebase shape this design**, and the last two are recent enough that
most of the documents above predate them:

1. **Seven disciplines exist, not one** — Three-Day Eventing joined the roster the same day as this
   rewrite (migration `0193`), after the design below was drafted. Every discipline enumeration in
   this document has been updated to seven, and it needed no rethinking to get there: In-Saddle's
   mechanism (§2.1) is discipline-generic by construction, so eventing needs no line of its own
   anywhere in the engine — only the measured tables in §10.3 are missing it, and phase 2 (§12) is
   where that gets fixed. "Per discipline" is a real per-horse cost now, and it interacts with
   `breeds.discipline_aptitudes`.
2. **Ability tests exist** (slice 0025 stage 3) and write a *permanent word* into
   `horse_ability_words` from the horse's true expressed value. Training multiplying that word would
   make it a record of spending rather than of breeding.
3. **Novice / Open / Champion ranks exist** (slice 0026, migration 0165). Training is the obvious
   lever for climbing them, which raises how hard it is allowed to bite.
4. **Conformation is Mendelian** (slice 0028). One 25-allele locus per trait, a rung every 4 points, a
   horse shows its worse allele, `conformation_noise_sd` 6 → 0.5, and founding bands are *dealt*
   rather than drawn — every horse of a band gets the same word profile and only which trait is which
   varies. Two consequences: a full trait correction is worth **more** than it used to be, and the
   merit spread *within* a rank bracket is much **tighter**. §2.2 turns on this.
5. **Ability is Mendelian and bounded** (slice 0029). Two loci per trait, expression is the mean of
   four alleles, `ability_noise_sd` 6 → 1, and every value is clamped to the horse's own breed's
   `ability_ranges` window **at expression, on every read**. That clamp closes the cross-breed
   laundering loophole, and §2.4 is about not letting training reach around it.

**Training is missing from the build order entirely** (overview §13). It sits between Market and Tack
— it prices against a market that exists, and tack is the other multiplier on the same line. Add it
there when this lands.

---

## 1. The decisions

Taken by the operator; 1–4 on 2026-08-06, 5 on 2026-08-09.

1. **Training counts in every class type except ability tests.** Conformation, young conformation and
   discipline classes all read it. An ability test measures what a horse inherited and leaves a
   permanent word behind; a trained horse must not leave a word its genetics did not earn.
2. **A programme, with optional sessions inside it.** Enrol once and the horse improves on its own;
   turn up during the programme and it improves faster. Not one or the other.
3. **Money and one turn to start.** `start_training` joins `ACTION_COSTS`. Sessions inside a running
   programme are free of both.
4. **NPC horses carry a fixed middling training level**, set in config, with no per-horse simulation
   and no tick cost. Training is how a player gets *ahead of* the field, not how they catch up to it.
5. **Two training tracks, and training a horse once must never make it better at everything it
   enters.**

   - **Groundwork** — leading, tying, standing quietly. The **conformation** track, one per horse.
   - **In-Saddle** — ridden work, **per discipline**. A horse may hold levels in several, but *"if it
     wants to be both a jumper and a dressage horse, it trains two different tracks, not one."*

   **Each track is tuned independently** — its own ladder, cost, length, session count, minimum age.
   There is no shared factor table. §10.2's measurements say this separation is justified by more than
   flavour: a conformation field and a discipline field behave differently enough that one ladder
   could not suit both.

6. **A small, per-programme effectiveness variance, seeded now to be read by professions later.**
   Decided 2026-08-09, after the rest of this document. Two horses at the identical level in the
   identical track must not score identically — there has to be room for "who actually did the
   training" to matter before there is anyone to hire who does it well. §2.5 is the mechanism; it is
   deliberately small (§2.5's own band) and deliberately a seam, not a feature — nothing in this slice
   assigns a trainer, and the draw that fills the gap today is anonymous and random precisely so a
   later profession can replace or bias it without moving where the number is read.

---

## 2. The model

### 2.1 The two tracks, and what training is keyed on

| track | what it is | keyed by | feeds |
|---|---|---|---|
| **Groundwork** | manners in hand — leading, tying, standing quietly | one per horse | `breed_conformation`, `young_conformation` |
| **In-Saddle** | ridden work | **one per discipline** | `discipline` classes of that discipline only |
| — | — | — | `ability_test` reads neither, ever |

One table, one row per `(horse_id, programme_code)`. **`programme_code` is a prefixed key**:

```
'groundwork'          the one Groundwork track
'saddle:<code>'       one In-Saddle track per disciplines.code — 'saddle:dressage', 'saddle:jumping'
```

The prefix follows `horse_class_ranks.class_key`'s own `disc:<code>` convention (slice 0026, migration
0166): **the track is readable off the key**, so no second column can disagree with it, and a
discipline added later needs no migration. Do not store a `track` column — derive it.

**One function owns the mapping from a class to the programme that trains for it**, and nothing else
may restate it — `src/engines/training/programmes.ts`, pure:

```
trainingProgrammeForClass(classType, disciplineCode): string | null
  'breed_conformation'  -> 'groundwork'
  'young_conformation'  -> 'groundwork'
  'discipline'          -> `saddle:${disciplineCode}`
  'ability_test'        -> null                      // decision 1 — no training, ever

trackOf(programmeCode): 'groundwork' | 'in_saddle'   // the prefix, and nothing else
```

A `null` means the scorer passes `1.0`. That single return is the whole of decision 1's enforcement:
there is no second place where ability tests must remember to exclude themselves, the way six call
sites once had to remember `category !== 'acquired'` before slice 0022 deleted them all.

**And the per-discipline return is the whole of decision 5's enforcement.** A jumper entering a
dressage class looks up `'saddle:dressage'`, finds no row and is judged Untrained — no branch, no
check, no way for a session to forget it. The failure decision 5 names is unreachable because there is
no key that spans two disciplines.

**Groundwork is one track, not one per breed.** A horse has one breed and both conformation class
types judge against it, so splitting it would create rows that can never both be earned.

**Why Groundwork exists at all.** An in-hand conformation class judges the horse *and* how it presents
— a horse that leads, ties and stands square shows what it has. That is a real thing a real class
rewards, and it is the reason decision 1 puts training into conformation classes. It is deliberately
**not** a claim that groundwork improves the horse's conformation, which slice 0013 §3.4 and overview
§8a both forbid. §2.4 is where that line is held in code.

**This widens schema §4.6's standing decision, and says so rather than quietly building something
else** (CLAUDE.md §2). That decision — "per discipline" — was taken when one discipline existed and
conformation was the only other class type. Decision 5 keeps the per-discipline half exactly and adds
a second, differently-keyed track alongside. The column is `programme_code`, not `discipline_code`,
because a column named for disciplines that also holds `'groundwork'` is a lie a future session has to
discover. Everything else in §4.6 stands: one row per horse per code, no permanent commitment, no
decay in the first pass, and `last_trained_game_day` stored against a decay flag that does not exist
yet.

### 2.2 Levels and the factor — one ladder per track

Five levels, each with a word. **Words only on screen — no number, no meter, ever**, matching the
conformation labels and the ability words.

Config holds a `training_tracks` blob, one entry per track, each carrying its own complete set of
tunables:

```
training_tracks:
  groundwork:
    words:            [Untrained, Halterbroke, Mannered, Polished, Finished]
    factors:          [1.000, 1.020, 1.035, 1.050, 1.060]
    programme_cost:           250
    programme_game_days:       90
    sessions_for_bonus_level:   5
    min_age_game_days:        360
    npc_level:                  2
    market_factors:   [1.0, 1.03, 1.06, 1.10, 1.14]
    workload_programme:         1
    workload_session:         0.5
  in_saddle:
    words:            [Untrained, Started, Working, Schooled, Polished]
    factors:          [1.000, 1.020, 1.035, 1.050, 1.060]
    programme_cost:           250
    programme_game_days:       90
    sessions_for_bonus_level:   5
    min_age_game_days:        360
    npc_level:                  2
    market_factors:   [1.0, 1.03, 1.06, 1.10, 1.14]
    workload_programme:         1
    workload_session:         0.5
```

Every value is a live tunable at `/admin/config` and **every one may differ between the tracks.** They
are seeded identical because nothing has measured them apart yet — that is the honest starting
position, not a claim that they are the same thing. §10.2 already says the *factors* almost certainly
should differ, and §10.1 names three others.

`in_saddle` is one entry covering every discipline, not one per discipline. A jumper and a dressage
horse hold separate `saddle:<code>` rows and climb separately (decision 5), but they climb the
same-shaped ladder at the same price. Per-discipline pricing is deliberately not built (§8).

Each `factors` array is indexed by level, the shape `feed_levels` uses, so a sixth level is a config
edit and not a code change, and an out-of-range stored level clamps to the last entry rather than
throwing (`feedLevelDefinition`'s own forgiveness).

**Separate words per track.** A horse is not "Schooled" at standing tied, and the two vocabularies
side by side on one card is what makes it obvious to a child that these are different things.
Groundwork's list is a first guess the operator should overwrite.

The engine is `src/engines/training/factor.ts`: `trainingFactorFor(programmeCode, level, config)`. It
resolves the track from the code (§2.1) and reads that track's array. **There is no function that
takes a level without a programme code** — that signature is what would let the two tracks drift back
into one. Pure, no database access (CLAUDE.md §5.1) and **no randomness at all**: like care, every
value is a deterministic function of stored integers, so there is nothing for §5.2 to seed.

Three properties of each ladder, all deliberate:

- **Diminishing returns.** +2.0, +1.5, +1.5, +1.0 percentage points. Overview §8b's rule for tack,
  applied here for the same reason: early purchases matter, late ones do not run away.
- **There is no training penalty.** Untrained is 1.000, not below it. A child who never opens the
  Training card is not punished — they miss an edge. The same principle as care's no-cliff-edges rule
  and the free-foals decision.
- **The top of each ladder is +6%**, against care's ±5% (`care_modifier_min`/`max`, 0.95/1.05) and
  age's −15%. Training should be slightly the largest of the modifiers a player *chooses*, and still
  much smaller than genetics — overview §8a's failure mode, care and equipment swinging results more
  than breeding does, is what this number exists to stay under. **Whether +6% is still the right top
  is genuinely open (§11.2)**; §10.2 has the measurements and they disagree with each other.

### 2.3 Where it enters the score, and where it must not

**Into the scorers' existing multiplier line, and nowhere else.**

```
scoreEntry:        finalScore = rawScore × careModifier × tackModifier × trainingFactor × ageModifier + noise
scoreAbilityEntry: finalScore = rawScore × careModifier × tackModifier × trainingFactor × ageModifier × aptitudeModifier + noise
```

Only one of those two functions is ready for it:

- `scoreAbilityEntry` (`src/engines/showing/abilityScore.ts`) already carries
  `trainingFactor?: number`, defaulted to 1.0, already in the multiplier line. No change.
- `scoreEntry` (`src/engines/showing/score.ts`) **does not, and never has.** Add
  `trainingFactor?: number` alongside `careModifier`/`tackModifier`/`ageModifier`, defaulted to 1.0 in
  the same shape, so every existing caller keeps producing today's number.

The rest of the work is in `judgeOneClass` (`src/db/shows.ts`), which computes the programme code from
the class (§2.1), looks up each horse's level and passes a real number instead of the default — the
shape slice 0013 §8.4 used to wire care in.

**Batch the lookup.** One query per class fetching every entered horse's row for that one programme
code, not one query per horse — slice 0026 §7.5a.1 had to go back and fix precisely that pattern.

**Training multiplies AFTER slice 0029's ability window clamp, and that is deliberate.** A discipline
class scores ability values that `abilityGeneticValue` has already bounded to the horse's own breed's
`ability_ranges` window. Every modifier on this line — care, tack, age, breed aptitude, and now
training — is applied outside that bound, so a trained horse can post a class score above what its
breed's ceiling allows as an *ability value*. Slice 0029 §3 settles this for show noise in the same
position and in the same words: *"That is a race result, not the horse's stamina, and it is correct."*
Training is the same shape. **Do not move it inside the clamp**, and do not read a class score
exceeding a breed ceiling as a bug. §2.4 is where the clamp genuinely would be broken.

### 2.4 Do not wire `realization()` — and delete its dead parameters

`realization()` carries `trainingFactor` and `careFactor` from slice 0006, both unset since the day
they were written. **Leave training out of it, and remove both parameters.**

1. **`abilityValues` is now `realization()`'s only caller.** Slice 0028 §2.4 took conformation off it
   entirely. Wiring training there would raise a horse's ability values — and those values are exactly
   what `judgeOneClass` bands into the permanent word in `horse_ability_words`. Decision 1 would be
   broken by a side door that nothing in the ability-test code would show.
2. **It would break slice 0029's breed window.** `abilityValues` clamps to `[floor, ceiling]` inside
   `abilityGeneticValue`, then multiplies by `realization()` in `expressedValue`. Realization is ≤ 1
   today, so the clamp holds. A `trainingFactor > 1` makes it > 1 and the expressed value walks
   straight back out through the ceiling — silently defeating the guarantee slice 0029 §2.2 calls
   *"the only reading that cannot be gamed"*, the one that stops an Arabian × Quarter Horse cross
   laundering high-stamina alleles into a horse registered as a Quarter Horse. Nothing would fail; the
   bound would just stop being a bound.
3. **A defaulted parameter nobody sets is a trap** for the session that finds it. Both stages that
   would have used these have decided against them. Removing them is a two-line change with no
   behavioural effect.

Deleting both is what makes reason 2 unreachable by construction rather than by convention, which is
why it is worth doing even though nothing sets them today.

The same logic *would* have applied to conformation, and slice 0013 §3.4 argued it there first — a
modifier that moves displayed conformation numbers double-counts, because realization feeds the raw
score the modifier then multiplies again. That argument is now enforced elsewhere: slice 0028 §4 rule
2 is explicit that putting anything back on conformation through `realization()` is a defect.

This is a deliberate departure from slice 0006 §107's plan for those parameters. Record it in the
build log with the reasoning above.

### 2.5 Effectiveness — a small per-programme variance, and the professions seam

**Decision 6.** Level alone makes two Mannered horses identical in every class they both enter. That's
correct for the level itself — the word is a fact about what a horse has attained — but it leaves no
room for a future trainer to be *better* at producing that attainment, which is the whole premise of a
trainer profession (overview §8c). This section builds the seam and nothing else: no trainer exists
yet, no player can be hired, and the value that fills the gap in the meantime is anonymous and small.

**What it is.** `training_programmes` gains its own `rng_seed` (minted with `randomSeed()` at
`start_training`, the same convention `pregnancies.rng_seed` and `import_offers.rng_seed` already use)
and an `effectiveness` column, drawn once at start from `deriveSeed(rng_seed, 'effectiveness')` —
**never re-rolled**, so it is fixed for the life of that one enrolment, exactly like the programme's
own snapshotted length (§3.1). It is a plain uniform draw inside
`training_tracks.<track>.effectiveness_spread` (§10.1: a small first guess, e.g. `0.02`, giving a band
of roughly 0.98–1.02) — **half the size of the smallest ladder rung**, on purpose. This is texture, not
a second ladder.

**Where it lands.** On programme completion (§3.3), the same statement that upserts `horse_training`'s
`level` also overwrites `horse_training.effectiveness` with the just-completed programme's value. The
horse's current effectiveness is therefore always **the most recently completed programme's roll for
that track** — not an average across its training history, and not fixed for the horse's lifetime. A
horse trained a second time in the same track (climbing another level, once §11.1's one-at-a-time rule
allows a new enrolment) gets a fresh roll, which is the right shape for "who trained it this time,"
and the wrong shape for "an innate trait of this horse" — that distinction is deliberate, because a
trait would give professions nothing to attach to. A horse with no completed programme in a track reads
`effectiveness = 1.0`, same as `level = 0`.

**Where it enters the score.** It never gets its own parameter. `judgeOneClass` multiplies
`trainingFactorFor(programmeCode, level, config) × horse_training.effectiveness` into the single
`trainingFactor` number the scorer already takes (§2.3) — the scorer's signature does not grow a
second time for this. `score_breakdown.training` (§5.3) gains two more fields so the number is
inspectable rather than silently folded in: `level_factor` (the ladder value alone) and `effectiveness`
(the roll), alongside the existing `programme_code` and the combined `factor`.

**NPC horses read a flat 1.0, never a roll.** §4's `MAX(stored level, npc_level)` has no programme row
to draw a seed from, and inventing one would mean an NPC field quietly gaining free variance nothing
chose. NPC horses stay exactly as flat as `npc_level` already makes them; effectiveness is a
player-training-only texture until professions gives NPC stables real trainer employees too, which is
its own future decision.

**The professions seam, named explicitly.** Nothing here decides how a future trainer profession plugs
in — that is real work for whichever slice builds professions — but the shape is chosen so that slice
has an obvious door: it can bias the draw's center (a skilled trainer's programmes roll inside
`[1.0, 1.0 + 2×spread]` instead of `[1.0 - spread, 1.0 + spread]`), narrow or widen the spread itself
(consistency as a trainer skill), or replace the random draw outright with a deterministic function of
the hired trainer's own skill number, stored the same place. Whichever it picks, it changes only how
`training_programmes.effectiveness` is produced — never where it's read. **Do not build any of that
now.** The only thing this slice owes the future is the column, the seed, and the multiplication; a
trainer to attach to it is a different, unbuilt stage.

---

## 3. The programme

### 3.1 Starting one

`POST /horses/:id/train` with `action=start` and a `programme` field.

**Costs** the track's own `programme_cost` (§2.2) and one turn — `start_training` joins `ActionKind`
and `ACTION_COSTS`, following the check-act-spend order every existing call site uses (build-log
2026-08-02: a child charged for something that did not happen has no way to get it back, so the rare
failure is a free turn, never an unexplained charge).

**Refused** (the confirmation card names the reason; no button drawn) when:

- not the owner, or the horse is dead / removed / retired
- younger than the track's own `min_age_game_days`
- the stable is in debt — slice 0009 §3.4 names training in that rule explicitly
- **a programme is already in progress for this horse, full stop** — resolved 2026-08-09 (§11.1): one
  programme at a time, in either track. Groundwork and an In-Saddle programme may not run together, and
  neither may two In-Saddle programmes in different disciplines. This is stricter than a
  `programme_code`-scoped check, and stricter than the recommendation this section originally carried —
  read `training_programmes` for any `status = 'in_progress'` row for this horse, not one scoped to the
  requested `programme_code`
- the horse already holds the top level in that programme code
- the horse is at pasture or settling in, or has an open incident (§3.4)
- the programme code is a discipline that is not enabled (`getEnabledDisciplines`). Existing levels in
  a discipline later disabled are untouched — gating admits new things, it never rewrites old ones
  (slice 0017a §6's rule)

**Writes**, in one batch: a `training_programmes` row, a `ledger` row of the new kind `training`, and a
`training_started` event.

**Length is snapshotted.** `length_game_days` and `due_game_day` are computed once from the track's own
`programme_game_days` and stored on the row. CLAUDE.md §5.5 names training programme lengths as an
example of exactly this; retuning the config must not move a horse already in work.

### 3.2 Sessions inside it

`POST /horses/:id/train` with `action=session`. **Free — no money, no turn.**

**At most one session per horse per tick**, enforced by comparing `last_session_tick_seq` on the
programme row against `world.tick_seq`.

That cap is the point, and it is worth stating plainly: **checking back more often than the tick fires
gains a child nothing.** Overview §6c names continuous energy regeneration as engineered to drive
compulsive re-checking and asks that this game not do it. Three ticks a day means at most three
sessions a day, and the button says so when it is spent.

**Barred** — button drawn but disabled, with the reason — while the horse is at pasture or settling in,
or has an open incident. A horse in the field is not in work; an injured horse in work is wrong, and
slice 0020's own risk model reads workload.

**The gain.** A completed programme awards **one level** — the money and the turn bought that much, and
a parent who enrols a horse and forgets about it still gets somewhere. Bank the track's own
`sessions_for_bonus_level` sessions during the programme and it awards **two**.

At 90 game days and 10 game days per tick, a programme spans about nine ticks, so five sessions means
turning up for a little over half of them. Missing them costs the bonus, never the programme.

`sessions_done` lives on the programme row, not on the horse: sessions earned in a finished programme
do not carry into the next one.

### 3.3 Completion, on the tick

New stage `completeDueTrainingProgrammes(env, gameDay)` in `src/db/training.ts`, placed immediately
after `noticeCareDue` in `executeTick`.

For every row with `status = 'in_progress' AND due_game_day <= game_day`, in one batch per row: upsert
`horse_training` to `MIN(top_level, level + gain)`, flip the programme to `status = 'completed'`, and
write a `training_completed` event naming the new word — the word from **that track's** vocabulary.

**Idempotent by the status flip** (CLAUDE.md §5.4): the gain is computed from the row that was read and
the row is no longer `in_progress` afterwards, so a re-fired or double-fired tick finds nothing to do.
The level is never blindly incremented outside that guard.

`horse_training` is upserted, not appended — the shape `horse_ability_words` and `horse_show_summary`
already use.

### 3.4 Pasture, incidents, pause, sale, death

**At pasture — the programme pauses.** Mirror care exactly: `bringInFromPasture` (`src/db/care.ts`)
already credits days out of work back onto the care timers, and the same statement extends an
in-progress programme's `due_game_day` by the same number of days. One extra statement in a function
that already does this job; the programme never has to know about location.

**An open incident — the clock runs, sessions stop.** You lose the bonus, not the programme. This is
the design, not an oversight: it gives a colic in week two a real cost that is not cruel.

**A paused account** — a programme in progress completes on schedule. Slice 0026's pause principle
holds: pausing stops new bad luck, not what is already in motion, the same way an in-progress
pregnancy still foals. No sessions can be done, because every page is gated anyway.

**On sale — everything travels with the horse**, levels and an in-progress programme alike (slice
0017's rule). No cancel path, no refund question, one less special case. A buyer finishing a programme
the seller paid for is the same deal as buying a horse mid-pregnancy.

**Buying out of an NPC stable writes real rows.** Without this a horse bought from an NPC stable would
silently get *worse* the moment it changed hands, because the NPC's level is derived from ownership
(§4) and the horse has no rows of its own. In the one shared sale batch, when the seller is an NPC
stable, insert a `horse_training` row at the relevant track's `npc_level` for `'groundwork'` and for
`saddle:<code>` on every enabled discipline. It is also simply true — the horse really was in work at
that level.

**On death or removal** — `horse_training` and `training_programmes` both carry foreign keys into
`horses`, so both must be added to `deletableHorseSql`'s lists in `src/db/horseRemoval.ts` and to the
table list in `src/db/reset.ts`. CLAUDE.md's own note on that file is the rule being followed here: a
new table referencing `horses` must be added to one of its two lists.

### 3.5 No decay

Schema §4.6 decided this and it stands: no decay in the first pass. A level once earned is permanent.

`horse_training.last_trained_game_day` is stored anyway, doing nothing, exactly as §4.6 intended —
decay later is a config flag reading a column that already exists, with no schema change.

---

## 4. NPC horses

`training_tracks.groundwork.npc_level` and `training_tracks.in_saddle.npc_level`, both default 2
(+3.5%). An NPC horse is treated as middling at manners *and* middling under saddle in whichever
discipline it enters — which is right: the computer field is not specialised, it is competently
produced. The two can be set apart the moment a reason appears.

In `judgeOneClass`, a horse whose owning stable has no account reads
`MAX(stored level, that track's npc_level)`. No rows are written, no tick stage runs, and it costs one
`MAX` in a loop that already fetches stable ownership.

The `MAX` matters in both directions: a Polished horse a player sells into an NPC stable does not get
worse, and an ordinary NPC-bred horse is brought up to the field standard.

The show barn is included — its horses' ranks are frozen (slice 0026 §4.5) but their training is the
field's baseline and should match the rest of the field.

**These numbers join the NPC quality ceiling as the second dial governing how hard the computer field
is.** Keep them as data and keep them easy to change — CLAUDE.md's closing warning applies directly.
Setting a track to 0 makes that track a pure player advantage; setting it to 4 makes the field
permanently Polished and training a treadmill players run to stay level. Neither is the intent; 2 is.

**One measurement is owed before shipping, and it is not optional.** Slice 0028 §3.2 measured a
founding horse as *"competitive in Novice on day one — a ribbon in half its starts"* (21% wins, 52%
top-3), and it measured that with **no training on either side**, because training did not exist.
Seeding these at 2 makes every computer horse about 2.5 raw points better and moves every row of that
table. Since no player holds a horse, this is a starting condition rather than a change made under the
children — but that table now describes the first horses they will ever be granted, so **re-run it
with `npc_level` applied.** If day one is no longer competitive, the fix is this number, not the
ladder.

---

## 5. Consequences elsewhere

### 5.1 Workload finally means training

Slice 0013 §3.4 declined to build workload because it "needs training to mean anything". Slice 0020
built it anyway as a legible stand-in — show entries in a trailing window — and flagged itself for
replacement the day training landed. This is that day.

`workloadFactor` (`src/db/incidents.ts`) becomes:

```
(show entries in window + training load in window) / workload_ceiling_entries, clamped to 0..1

training load = Σ over programmes overlapping the window of
                  <track>.workload_programme + sessions_done × <track>.workload_session
```

Computed from `started_game_day`/`due_game_day` overlap in the same batched shape the existing workload
query already uses — one more query per tick stage, not one per horse.

**The weights are per track, and this is where the two most obviously should differ.** Leading a horse
around a yard is not the physical load of schooling over fences, and slice 0020's risk model reads
workload as an input to suspensory, joint and foot incidents specifically. Seeded identical only
because nothing has measured them apart; **Groundwork's pair is the first thing to cut** if trained
horses start pulling up sore at a rate the household notices. An In-Saddle programme should plausibly
carry two or three times a Groundwork one.

**Per-session precision was considered and declined**: it needs a third table to date each session, for
a number that is already an approximation of an approximation. If the four robustness-linked incidents
ever need sharper input, that is the change to make.

This is what stops training being pure upside. A horse in hard work is a horse more likely to pull a
suspensory, which is both true and the reason the risk model has a workload term at all.

### 5.2 Appraisal

**Two factors, one per track** — `training_tracks.<track>.market_factors`, each indexed by the highest
level the horse holds *in that track*: its Groundwork level, and its best level across all its
`saddle:*` rows. `highestTrainingLevel(rows, track)` mirrors `highestRankHeld`'s shape
(`src/engines/showing/eligibility.ts`).

The two multiply. A horse Polished at both is worth more than one Polished at either, which is correct
— it is genuinely a more finished animal. A dual-discipline horse is **not** paid twice for its second
discipline, because the in-saddle factor takes the best row rather than summing them. That asymmetry
is deliberate: a second discipline is worth something to its *owner* (two brackets to enter) and
nearly nothing to a buyer, who will campaign it in one.

Both default `[1.0, 1.03, 1.06, 1.10, 1.14]`, compounding into `appraise()` through the single
`appraiseHorseForStable` call site, so the market, the buy offers, NPC purchasing and the horse page's
guide value all pick it up at once (slice 0026 §1.5's route).

Without this the NPC market underprices every trained horse and a child sells a Polished mare for the
price of an untrained one.

**One asymmetry, accepted rather than fixed.** §4 derives an NPC horse's level from ownership and
writes no rows, so `highestTrainingLevel` reads **0** for every NPC horse: `appraise()` prices it as
Untrained while `judgeOneClass` judges it at `npc_level`. A player buys an NPC horse at the untrained
price and — per §3.4's buying-out-of-an-NPC-stable rule, which fires *after* the price is computed —
owns a trained horse the same instant. The gap is about 6% of the horse's value and it errs in the
child's favour, which is the right direction for an error to run. **Leave it and comment it**, rather
than growing a second ownership-derived read inside `appraise()`. The reverse direction is already
correct: a player selling into an NPC buy offer is paid for the levels they actually bought.

### 5.3 The show snapshot

Add **`training_level_applied INTEGER NOT NULL DEFAULT 0`** to `show_entries` — a plain `ALTER TABLE
ADD COLUMN`, matching `care_modifier_applied` (0071) and `age_modifier_applied` (0075), and finally
keeping schema §6.4's and slice 0012 §2.4's promise.

The *factor* goes in `score_breakdown`'s new `training` block, not in a column, for the reason the
aptitude block gives: the factor table is a live tunable and is not snapshotted, so the breakdown is
its only surviving record of what a horse was actually judged with. **The block must also name the
`programme_code` that was read** — a bare "level 2" is meaningless once two tracks exist, and the
result page should be able to say *"Dressage — Working"* rather than a number. Per §2.5, the block
carries the level-derived and effectiveness-derived halves separately (`level_factor`,
`effectiveness`) as well as their product (`factor`) — the only place either half is recorded, since
neither is snapshotted anywhere else.

An `ability_test` entry stores level `0` and factor `1.0`, and its breakdown says so — a result page
that shows nothing is indistinguishable from one where something went wrong.

---

## 6. Screens

### 6.1 The Training card

On the horse page's **Shows** tab (slice 0026 stage 2), below the Ability card. Training exists to win
classes; it belongs with the classes.

**With a programme running:**

> **In training — Dressage.** Finishes in 40 days.
> 3 of 5 sessions done. Two more and she gains two levels instead of one.
> [ Do a session ]

The button is disabled with the reason when it is spent for this tick ("Already worked today — the next
session is available after the evening tick"), or while she is at pasture or has an open incident.

**With none running — two headed sections, never one list.** The separation has to be visible on the
card or a child will read the two tracks as one thing, which is the exact misreading decision 5 exists
to prevent:

> **Groundwork** — leading, tying, standing quietly. Counts in conformation classes.
> Mannered.
> [ Start a Groundwork programme — 250 and one turn ]
>
> **In-Saddle** — ridden work. Each discipline is trained separately.
> Dressage — Started · Show Jumping — Untrained · Barrel Racing — Untrained
> [ Start an In-Saddle programme in: (picker) — 250 and one turn ]

Every enabled discipline is listed, and a code with no row reads **Untrained**, never blank — a child
should see at a glance that jumping is untrained without hunting for its absence. Each track's words
come from its own `words` array (§2.2), so the two vocabularies differ on purpose. The In-Saddle picker
offers only enabled disciplines (§3.1) and names the cost and the turn it will spend.

**Every redirect off this card goes through `horsePageUrl(horseId, 'shows', …)`** — slice 0026 §2.2's
rule, guarded by `test/horse-tabs-source.test.ts`, which reads `src/routes/horses.ts` off disk and
fails on a hand-built redirect.

### 6.2 The barn list

Two badges, mirroring care's own "due" badge: **In training** while a programme runs, and **Session
ready** when one is available this tick. A child should be able to find the horses waiting for a click
without opening eleven pages.

The tick cap (§3.2) is what keeps the second badge from becoming a chore treadmill: it can appear at
most three times a day per horse, and clicking sooner does nothing.

### 6.3 Routing and admin

One sub-path, `/train`, with an `action` field — the shape `/care` and `/stud` already use, rather than
two regex entries.

**Add `/train` to both `HORSE_ROUTE`'s regex and the handler chain in `src/router.ts`, and to
`test/router-paths.test.ts`.** The `/treat` 404 (a correct handler nobody could reach for a day) and
the same-account buy form are the two precedents; that test exists because of them.

No new admin screen. Every number is a live config key at `/admin/config`.

---

## 7. Data

**`programme_code` holds a prefixed key throughout — `'groundwork'` or `'saddle:<discipline>'`
(§2.1).** No `track` column anywhere: it is the prefix, derived by `trackOf`, so nothing can disagree
with it and a new discipline needs no migration.

**0197 — `horse_training`.** The permanent level. `horse_id` → `horses`, `programme_code` TEXT, `level`
INTEGER NOT NULL DEFAULT 0, `effectiveness` REAL NOT NULL DEFAULT 1.0 (§2.5 — the most recently
completed programme's roll for this track, not an average), `last_trained_game_day` INTEGER,
`total_sessions` INTEGER NOT NULL DEFAULT 0. `UNIQUE (horse_id, programme_code)`, which is what the
upsert conflicts on.

**0198 — `training_programmes`.** One row per enrolment: `horse_id`, `programme_code`,
`started_game_day`, `length_game_days` (snapshot), `due_game_day`, `sessions_done`,
`last_session_tick_seq`, `last_session_game_day`, `status` CHECK `('in_progress','completed')`,
`cost_paid`, `rng_seed` INTEGER NOT NULL (minted with `randomSeed()` at start — CLAUDE.md §5.2, the
same convention `pregnancies.rng_seed` uses), `effectiveness` REAL NOT NULL (§2.5 — drawn once at
start from `deriveSeed(rng_seed, 'effectiveness')`, never re-rolled for this enrolment). Index on
`(status, due_game_day)` for the tick stage, and on `(horse_id, status)` for the card — both are
queries this slice actually makes (CLAUDE.md §7).

**0199 — `show_entries.training_level_applied`.** Plain `ALTER TABLE ADD COLUMN`.

**0200 — `ledger` kind `training`.** The usual full table rebuild; SQLite cannot `ALTER` a `CHECK`.
`0185_ledger_add_prenatal_care_kind.sql` is the most recent worked example.

**0201 — config defaults.** The `training_tracks` blob (§2.2), both tracks, in one `json_set`,
including each track's `effectiveness_spread` (§2.5, §10.1). One blob rather than two dozen flat keys,
in the shape `quality_bands` and `feed_levels` already use — which is what makes "each track tuned
independently" something the operator can actually do at `/admin/config` without a deploy, and what
stops a future session adding a third track by scattering more flat keys.

---

## 8. What this slice does not build

Named so a future session knows they were considered.

- **The trainer profession.** Overview §8c's own recommendation is to leave trainers out of the first
  pass and add them once the action economy has been watched in play. Professions is its own unbuilt
  stage, and a trainer for hire converts money into training throughput — a decision about the action
  budget, best taken after this stage has been played with.
- **Decay.** §3.5. The column is there.
- **Tack.** The other unbuilt multiplier on the same line. It stays independent — two multipliers, two
  parameters, sharing nothing. **Tack will hit §10.2's field-tightness problem identically**; size it
  against a measured field, not against a noise SD alone.
- **Per-discipline training *aptitude*.** A horse trains at the same rate in everything. Breed already
  speaks to discipline through `discipline_aptitudes`; a second breed-shaped term here would be hard
  to read and easy to double-count.
- **Per-discipline ladders, costs or lengths.** `in_saddle` is one config entry covering all seven
  disciplines (barrels, racing, jumping, endurance, dressage, gaited, and now eventing). Seven copies
  of every number is a real cost in a config screen the operator has to read, for a distinction nothing
  has asked for yet. **Two things would justify revisiting it**, and both are live: a discipline
  class's noise is a per-discipline column (§11.3), and the seven disciplines' own `min_age_game_days`
  still range from 720 to 1800 (eventing's 1440 sits inside that range, so it doesn't move either end),
  so a flat In-Saddle `min_age_game_days` of 360 lets a yearling train endurance four game years before
  it can enter one. **Deriving In-Saddle's minimum age from the discipline's own row is the cheaper
  half of this and is worth doing in the first pass** if it is not more than an hour's work.
- **A third track.** Groundwork and In-Saddle are the two the operator named. The config shape (§2.2)
  admits a third without a schema change, which is the only preparation it gets.

---

## 9. Tests

1. `trainingFactorFor` returns its track's factors, clamps an out-of-range level to the top entry, and
   returns 1.0 for level 0.
2. `trainingProgrammeForClass` returns `null` for `ability_test`, `'groundwork'` for both conformation
   types, and `'saddle:<code>'` for a discipline class.
3. **An `ability_test` entry is judged at factor 1.0 for a fully trained horse**, and the word written
   to `horse_ability_words` is identical to the untrained horse's with the same genotype. This is
   decision 1; test it through `judgeOneClass` against a real database, not through the engine.
4. A `young_conformation` entry *does* read the `'groundwork'` level.
5. Completion is idempotent: running the tick stage twice over one due programme raises the level once.
6. Five sessions banked yields two levels; four yields one.
7. A session is refused twice in the same `tick_seq` and allowed after it advances.
8. Bringing a horse in from pasture pushes `due_game_day` out by exactly the days out, and its care
   timers by the same amount (extend the existing pasture test rather than writing a second one).
9. Starting is refused for: a second programme while any programme is already in progress **in either
   track** (§11.1 — not scoped to the requested `programme_code`), a top-level programme code, a
   disabled discipline, a stable in debt, and a horse below the track's `min_age_game_days`.
10. An NPC-owned Untrained horse judges at that track's `npc_level`; an NPC-owned fully trained one
    judges at its stored level. Buying a horse out of an NPC stable writes rows at `npc_level`.
11. `appraise()` on two identical horses differing only in highest training level returns the higher
    value for the trained one, in each track independently.
12. `workloadFactor` rises with an overlapping programme and rises further with sessions banked.
13. `/train` appears in both `HORSE_ROUTE`'s regex and the handler chain (extend
    `test/router-paths.test.ts`), and every redirect off the Training card goes through `horsePageUrl`
    (extend `test/horse-tabs-source.test.ts`).
14. `horse_training` and `training_programmes` both appear in `src/db/reset.ts`'s table list and in
    `deletableHorseSql`'s lists.
15. `scoreEntry` with no `trainingFactor` produces the identical score it produces today — the
    defaulted-parameter guarantee, for the one scorer gaining the parameter rather than already having
    it (§2.3).
16. **`realization()` takes three arguments.** A source-reading test in the shape of
    `test/router-paths.test.ts`: read `src/engines/conformation/model.ts` off disk and fail if
    `realization`'s signature grows a fourth or fifth parameter, or if `conformationValues` mentions
    `realization` at all. This guards §2.4 and slice 0028 §4 rule 2 with one assertion, and it is the
    only kind of test that catches "somebody added the parameter back" — a behavioural test cannot,
    because nothing would set it.
17. **A fully trained horse's expressed ability values are unchanged by training** — same numbers as
    the identical untrained horse, still inside the breed's `ability_ranges` window (slice 0029 §2.2).
    The behavioural half of test 16: training reaches the class score and never the horse.

**The track separation — these four catch the failure decision 5 names, so write them first:**

18. **A horse Polished in `saddle:jumping` is judged Untrained in a dressage class**, and vice versa.
    Through `judgeOneClass` against a real database, the same treatment decision 1 gets in test 3.
19. **A horse Polished in every discipline is still judged Untrained in a conformation class** unless
    it holds a Groundwork level, and a Polished-Groundwork horse is judged Untrained in every
    discipline class. The two tracks are disjoint in both directions.
20. **The two ladders are read independently.** Set `training_tracks.groundwork.factors` and
    `training_tracks.in_saddle.factors` to different values and assert each class type picks up its own
    — the test that fails the day somebody collapses them back into one array.
21. **`trainingFactorFor` cannot be called without a programme code.** A source-reading test: read
    `src/engines/training/factor.ts` off disk and assert the exported signature takes a programme code.
    A level-only overload is how the two tracks would quietly merge again, and no behavioural test
    catches an overload nobody has called yet.

**One-at-a-time and effectiveness — decisions 6 and §11.1's resolution, added 2026-08-09:**

22. **Starting In-Saddle is refused while Groundwork is in progress, and vice versa** — the concrete
    case §11.1 exists to settle. Not just "same track twice" (already test 9): a *different* track's
    programme must refuse too.
23. `training_programmes.effectiveness` is a deterministic function of its own `rng_seed` — same seed,
    same roll, and it falls inside `[1 - effectiveness_spread, 1 + effectiveness_spread]`.
24. On completion, `horse_training.effectiveness` is overwritten to the just-completed programme's
    value, not averaged with any prior one — enrol, complete, re-enrol, complete again with a different
    roll, and assert the stored value is the *second* roll.
25. `judgeOneClass` multiplies `trainingFactorFor(...) × horse_training.effectiveness` into the single
    `trainingFactor` it passes the scorer, and `score_breakdown.training` names `level_factor` and
    `effectiveness` separately alongside the combined `factor`.
26. An NPC-owned horse's applied training factor is exactly `training_tracks.<track>.factors[npc_level]`
    with no effectiveness term — no row exists to read one from, and none is synthesised.

---

## 10. Numbers, and what to measure

### 10.1 The first guesses

**Every number exists twice — once under `training_tracks.groundwork` and once under
`training_tracks.in_saddle` (§2.2) — and the two may be set apart freely.** They are seeded identical
because nothing has measured them apart yet, not because they are the same thing.

`programme_cost` (250) · `programme_game_days` (90) · `min_age_game_days` (360) ·
`sessions_for_bonus_level` (5) · `factors` (1.0 / 1.02 / 1.035 / 1.05 / 1.06) · `npc_level` (2) ·
`market_factors` (1.0 / 1.03 / 1.06 / 1.10 / 1.14) · `workload_programme` (1) · `workload_session`
(0.5) · `words` (per track, §2.2) · `effectiveness_spread` (0.02, §2.5, decision 6).

All live config at `/admin/config`, all in one blob so a track is retuned as a unit.

**The four most likely to want splitting first:**

- **`factors`** — §10.2's measurements. A conformation field is much tighter than a discipline field,
  so the same +6% is 85% of the field in one and 46% in the other.
- **`workload_programme` / `workload_session`** — teaching a horse to tie is not schooling it over
  fences, and slice 0020's risk model reads this directly (§5.1).
- **`min_age_game_days`** — a foal can be halter-broke long before it can be backed. 360 for Groundwork
  is defensible; the same number for In-Saddle is a placeholder against discipline class minimums of
  720 to 1800 (§8).
- **`npc_level`** — §4's owed measurement.

**`effectiveness_spread` (0.02) is deliberately not on that list.** It's new (§2.5, decision 6), it has
no trainer yet to make asymmetric, and it's sized to be smaller than sampling noise in any measurement
this document takes (§10.3's own numbers, 200-400 judgings, would not detect a change this small) — so
there is nothing to split it against yet. Revisit once professions gives a reason.

**Costing, for scale:** at 90 game days a programme is about three real days, and taking one horse from
Untrained to the top of one track costs 1000 across roughly twelve real days — against a farrier call
at 30, a full genotype panel at 700, prenatal care at 500, and a show win paying 600.

### 10.2 Measured, 2026-08-09

`docs/analysis/horse-lab.mjs`, which imports the real engines out of `src/` and builds a real database
out of `migrations/`. Both runs are a field of eight same-band horses, 400 judgings, each drawing its
own judge.

```
node docs/analysis/horse-lab.mjs class conformation:QH    --n 8 --repeat 400
node docs/analysis/horse-lab.mjs class discipline:barrels --n 8 --repeat 400
```

| | conformation (Groundwork) | barrels (In-Saddle) |
|---|---|---|
| typical raw score | ~70 | ~60 |
| merit spread across the field | 4.93 | **7.83** |
| merit gap, 1st to 2nd | 1.87 | **0.28** |
| noise SD | 5 (`show_noise_sd`) | 3 (`disciplines.barrels.default_noise_sd`) |
| best horse's win share | 25.3% | 25.8% |
| …with noise switched off | **72.3%** | **34.0%** |
| a +6% top is worth | +4.2 pts = **85%** of the spread | +3.6 pts = **46%** of the spread |

On a raw score near 70 the Groundwork ladder is worth:

| level | factor | raw points | in rungs of one trait |
|---|---|---|---|
| Halterbroke | 1.020 | +1.4 | ~0.9 |
| Mannered | 1.035 | +2.4 | ~1.5 |
| Polished | 1.050 | +3.5 | ~2.2 |
| Finished | 1.060 | +4.2 | ~2.6 |

(One rung is 4 points of trait value; at `show_ideal_falloff` 2.0 that is 8 points on that trait's
score, ≈1.6 raw points once averaged across five weighted traits.)

**Barrels was used as the In-Saddle sample on the reading that it was the only discipline whose noise
is seeded correctly.** §11.3's re-derivation on 2026-08-09 says the reverse — barrels is the outlier
and the other five are roughly in proportion — so barrels is now the *least* representative sample,
not the most. All six of the original roster are measured in §10.3's table; read that one instead of
this row for In-Saddle. (Eventing, the seventh discipline, joined later the same day with its own
separately-measured noise value — see the note at the end of §11.3 — and is not part of this six-way
comparison; §12 phase 2 is where its row gets added to §10.3's table.)

**Four findings:**

- **Against genetics, +6% is comfortably safe.** One conformation trait moved Weak → Outstanding is
  ~9.6 raw points, more than twice the whole ladder. Overview §8a's failure mode is a long way off.
- **Against a same-rank conformation field, it is not.** +4.2 is 85% of the field's entire merit spread
  and 2.2× the gap between first and second. Since slice 0026 brackets shows by rank and slice 0028
  mints each bracket at one band, that tight field is the one a child actually competes in. This is
  what §11.2 is about.
- **The same percentage buys roughly half as much of a discipline field.** A wider merit spread means
  genetics separates a discipline field better, so a flat multiplier matters less there. In-Saddle can
  afford a higher top than Groundwork; Groundwork is the track under pressure. **This is the measured
  case for decision 5's independent tuning.**
- **Discipline judges disagree far more than conformation judges.** With noise removed entirely the
  merit-best horse wins 72.3% of conformation classes but only 34.0% of barrels classes. Two thirds of
  the time a barrels class is decided by which judge turned up — not by luck, and not by merit. A flat
  training multiplier competes against that too, and it is invisible in the merit column.

**Read "merit" carefully.** It is each horse's raw score *averaged over 400 judgings, each drawing its
own judge*, so the 4.93 spread is judge-averaged rather than the spread inside any one class. A fully
trained average horse out-scoring the field's best untrained horse is therefore true of the **long
run**, not of a given Saturday — judge preference alone already reorders the field 27.7% of the time in
conformation and 66% of the time in barrels. The long-run reading is the one that decides whether
training is too strong, so the concern holds; it is just a weaker claim than "it wins."

**Head-to-head against an identical untrained horse** depends only on the factor and the noise SD, so
it is the one figure that survives any retune of the genetics: `Φ(Δ / (sd × √2))`. At the current
ladder, Mannered wins ~64% and Finished ~72% in a conformation class.

### 10.3 The tooling

**Delete `docs/analysis/training-effect.mjs` as part of this slice.** Do not repair it. It was written
2026-08-06 and carries its own copy of the pre-0028 engine throughout — `potential × 5`,
`conformation_noise_sd` 6, `quality_bands.polygenic_one_chance`, the un-snapped ideal vectors. It still
runs and still prints numbers; they describe a game that no longer exists. It is one of the four tools
CLAUDE.md §11 calls *"unreliable for describing"* a system that exists. Repairing it would mean
hand-copying the 25-rung ladder, the dealt bands and the ability windows into a third place, when
`horse-lab.mjs` reads all three from `src/` and `migrations/` already.

**~~One addition horse-lab owes this slice.~~ Built 2026-08-09, before any of the rest of this slice.**
`class` now takes `--training <level|word|npc|top>` on one nominated horse and `--field-training <...>`
on the rest, and prints every rung of the resolved track's ladder against that field. A new `training`
command runs the same measurement across a conformation class and every discipline at once, and a new
`noise` command answers §11.3. `docs/analysis/lab/training.mts` carries §2.2's proposed blob and §2.1's
mapping **only until migration 0197 seeds a real `training_tracks` key** — it injects into config
before the `--set` layer, so `--set training_tracks.groundwork.factors=[...]` already works and the
copy expires by itself. Every run header states that the numbers are a proposal, not shipped
behaviour. See `docs/analysis/horse-lab.md` and that file's own header; §10.2's tables below were
re-measured through it and hold.

**Three numbers to have before committing the config defaults** — all three measured 2026-08-09 with
the lab addition above, field of 8, 200 judgings, `low` band, trainee = the field's median horse:

1. **A fully trained horse in an otherwise untrained field of its own band.** Conformation: 9.5% →
   **25.5%**, against the 12.5% a fair field gives and the 25.3% the best untrained horse takes. So
   the whole Groundwork ladder moves a median horse to roughly where the field's *best* horse already
   sits. Barrels: 11.0% → **48.5%**, which is further still.
2. **An untrained player horse against a field at `npc_level` 2.** 9.5% → **3.0%** — a two-thirds cut
   in win share, purely from §4's seeding. Slice 0028 §3.2's "competitive on day one" was measured
   with no training on either side; at `npc_level` 2 it is no longer true, which is exactly the risk
   §4 flagged. **The fix is that number, not the ladder** — try `npc_level` 1, or 0 until the children
   have found the Training card.
3. **The same for a discipline class** — done above for barrels, and see §11.3, whose stated premise
   the lab does not support.

| class | untrained | at top of ladder | top rung as share of field spread | head to head |
|---|---|---|---|---|
| Quarter Horse conformation | 9.5% | 25.5% | 84% | 72.2% |
| Barrel Racing | 11.0% | 48.5% | 48% | 81.1% |
| Flat Racing | 13.5% | 24.0% | 35% | 62.3% |
| Show Jumping | 11.0% | 21.5% | 34% | 61.9% |
| Endurance | 16.0% | 22.5% | 22% | 58.7% |
| Dressage | 10.0% | 18.0% | 27% | 62.4% |
| Gaited Pleasure | *not yet measured* | — | — | — |
| Three-Day Eventing | 11.5% | 16.5% | 38% | 56.5% |

**Re-measured 2026-08-09, phase 2, against the real `training_tracks` config row** (migration `0201`,
not the lab's own injected copy — `node docs/analysis/horse-lab.mjs training`): every number in this
table, Quarter Horse conformation included, came back identical to the phase-1 pass above, which is
the point of re-running it now that a real migration exists rather than a lab proposal. **Eventing's
row is filled in above**, exactly as owed — no code change was needed to get it, since In-Saddle's
mechanism is discipline-generic by construction (§2.1) and the `training` command already iterates
every enabled discipline. Its head-to-head (56.5%) and share-of-spread (38%) both sit inside the
range the other six occupy, so `default_noise_sd = 11` (migration `0195`, a directly-measured value
rather than one derived by this table's method) is not producing an outlier result for training
purposes specifically.

**Gaited Pleasure stays unmeasured** — not a training gap, a lab one: `horse-lab.mjs`'s `training`
command deliberately excludes any gaited discipline, because a field minted from one breed code has
no guaranteed gaited horses to fill it with (gait is a genotype, not a breed property) — the same
limitation `class`/`sweep` already document for themselves. Filling it in would mean minting a field
with gait forced on, which is a lab change, not a training one.

**§4's `npc_level` finding reconfirmed, not newly discovered.** `node docs/analysis/horse-lab.mjs
training --field-training npc` shows the same shape across every discipline, not only conformation:
an untrained player horse's win share roughly halves-to-quarters against a `npc_level` 2 field
(Barrel Racing 11.0% → 4.0%, Show Jumping 11.0% → 5.5%, Dressage 10.0% → 5.5%, Eventing 11.5% → 7.0%).
This was already flagged by this section before phase 2 (CLAUDE.md's own Training row records it);
phase 2's job was to confirm it still holds against the real config and the full seven-discipline
roster, which it does. **Left as an open operator decision, not changed here** — no player holds a
horse yet (founding grants have not gone out), so there is no live game to protect from this today,
and CLAUDE.md §2's rule against picking the easy option on an undecided question applies: whether to
lower `npc_level` to 1 or 0 is the operator's call once real play shows whether day one actually
needs it.

**A fourth number this turned up, which §8 should weigh.** A flat percentage is worth very different
absolute points per discipline, because the disciplines do not score on the same scale: a QH field's
mean raw score is 62 in barrels, 50 in racing, 46 in dressage and 38 in jumping and endurance (Gaited
Pleasure and Eventing were not part of this measurement pass — see the table note above). The
same `factors` array therefore buys +3.7 points in barrels and +2.3 in endurance. §8 declines
per-discipline ladders and that is still defensible — but "In-Saddle is one entry covering all seven"
costs more than it looks like it does, and the barrels row above is the reason.

---

## 11. Open questions

### 11.1 May a horse run Groundwork and an In-Saddle programme at once? — Decided 2026-08-09

**Resolved: one at a time, full stop.** The operator chose the strictest of the three readings this
section originally offered, over its own recommendation:

- ~~One per track (*recommendation*)~~ — rejected. Groundwork and one In-Saddle programme running
  together was the proposed middle ground; the operator preferred the simpler rule.
- **One at a time, full stop — chosen.** A horse holds at most one row across `training_programmes`
  with `status = 'in_progress'`, in either track, at any moment. It makes a child choose between
  manners and the job, and it is the simplest rule to explain and to enforce — there is exactly one
  question to ask ("is anything in progress for this horse?"), not one scoped per track.
- ~~One per programme code — Groundwork plus all seven disciplines at once~~ — rejected, as originally
  written: it would make the turn cost the only brake and turn the Training card into a chore list.

**What this changes from the rest of the document, now updated to match:** §3.1's refusal list no
longer scopes the "already in progress" check to `programme_code` — it refuses on *any* in-progress row
for the horse, in either track. §9 test 9 is updated the same way. No other section depended on the
rejected "one per track" reading having been chosen, since every other mechanism (§2.1's key, §2.2's
independent ladders, §5.2's per-track appraisal) was already built to keep the two tracks disjoint
regardless of how many could run at once.

This is deliberately the slowest of the three options — it halves a horse's maximum training
throughput against "one per track" — and that is the trade the operator accepted: simplicity over
throughput, for a game with five players and no chore-treadmill ambitions (overview §6c).

### 11.2 Is +6% still the right top, for Groundwork especially? — Decided 2026-08-09

**Resolved: ship at the specified +6% top (`factors: [1.000, 1.020, 1.035, 1.050, 1.060]`, §2.2),
unchanged from the original numbers below, and re-check it against the lab after real play rather
than pre-emptively cutting it now.** The operator read the measurement (25.5% for a median horse,
against the field's best-untrained-horse baseline) and chose to build the generous number first —
build it at 6, watch it in `/admin/config` and `horse-lab.mjs` once children are actually training
horses, and cut from the top later if it turns out too generous, per this section's own suggested cut
(`[1, 1.015, 1.025, 1.032, 1.04]`) rather than compressing the whole table. Nothing here changes what
ships in migration `0201`; it is the same first-guess table §10.1 always specified. §12 phase 2 names
this as the concrete re-measurement owed after Eventing is folded into the lab's tables.

§10.2's two readings pull opposite ways and neither is wrong. **Measure before building** — §10.3 says
what the lab needs first. If the field reading wins, cut Groundwork's top rather than compressing the
whole table: Halterbroke sits inside the 1st-to-2nd gap and Mannered barely clears it, so the lower
rungs are not the problem. Finished, at 2.2× that gap, is.

**Measured 2026-08-09** (`horse-lab.mjs class conformation:QH --training top`, and the table in
§10.3). The field reading holds up: the whole Groundwork ladder takes the field's **median** horse
from 9.5% to 25.5% of wins — which is where the field's *best untrained* horse already sits. One
purchase, made by any child with 1000 to spend, buys as much as being the best-bred horse in the
class. The rungs behave as this section guessed: Halterbroke +1.4 raw points (0.7× the 1st-to-2nd
gap), Mannered +2.4 (1.2×), Polished +3.5 (1.7×), Finished +4.2 (2.1×, and 84% of the field's entire
merit spread).

**This is still an operator decision, not a measurement's decision** — 25.5% for a median horse may be
exactly the reward the household wants for turning up. But if it is not, the evidence says cut from
the top: `--set training_tracks.groundwork.factors='[1,1.015,1.025,1.032,1.04]'` puts the median horse
at 15.3% instead of 25.5% and leaves the first two rungs nearly untouched. In-Saddle needs no such cut
at these numbers (§10.3's table), which is decision 5 earning its keep on the first measurement taken.

### 11.3 Five of six disciplines carry the wrong show noise — fix before tuning In-Saddle

**Not this slice's defect, but it blocks half of this slice's tuning.**

There are exactly three noise settings in the game, and it is worth listing them because only one was
ever an operator decision:

| setting | what it does | where it came from |
|---|---|---|
| `show_noise_sd` (5) | every class except a discipline class | config, migration 0041 |
| `disciplines.default_noise_sd` | discipline classes only, snapshotted onto the class at creation | a column, slice 0012 §6.2 |
| `show_gelding_noise_relief` (0.75) | softens a gelding's **negative** noise only | slice 0026 §1.4 — **the only one the operator decided as an adjustment** |

The per-discipline *column* is a real design decision and it is sound. A conformation score runs
`traitScore = 100 − distance × falloff`, and at falloff 2.0 that **doubles** every difference before
averaging, so a conformation field naturally spreads about 10 points. A discipline score is a plain
weighted mean of ability values with no such amplification, so it spreads less — and disciplines do not
spread equally as each other either, because a weighted mean's spread depends on its own weight vector
(`11 × √(Σw²) / Σw`). Endurance leans almost entirely on stamina, so its horses spread wide; Show
Jumping spreads its weights evenly, so its horses bunch.

**The five seeded values are not a decision.** Slice 0012 §6.5 worked out each discipline's population
*spread* — Endurance 7.3, Racing 6.8, Barrels 6.2, Dressage 6.2, Gaited 5.8, Jumping 5.5 — used them to
derive the noise, and concluded: **"Seed `default_noise_sd = 3.0` for all six"**, which puts noise in
the same proportion to signal that a conformation class has at 5 against a spread of ~10.

Migration `0063` seeded barrels alone, at 3.0 — correct. Migration `0108` seeded the other five on
2026-08-04 at **6.8 / 5.5 / 7.3 / 6.2 / 5.8**, which is §6.5's population-spread column copied straight
into the noise column. Its own comment claims it is applying §6.5's proportion, so it is a misreading
rather than a choice.

The effect: conformation runs noise:signal at 5:10, barrels at 3:6.2, and the other five at **1:1** —
roughly double the intended luck. Barrels is not the odd one out; it is the only one seeded right.

**Two things before it can be fixed properly.** Setting the five to 3.0 restores the stated intent, but
3.0 is itself stale: §6.5 derived it from ability landing at roughly N(50, 11), the pre-0029 model.
Slice 0029 replaced that entirely — mean of four alleles, clamped to a 40-point breed window, birth
noise 1 instead of 6 — so the real population spread is much tighter now and varies by breed as well as
by discipline. The right fix is to re-derive all six against the engine as built, which
`horse-lab.mjs` can do, then one data migration. No code changes.

> **Re-derived 2026-08-09 (`horse-lab.mjs noise`), and it does not support the paragraphs above.**
> §6.5's rule is "keep noise in the same proportion to signal that a conformation class has". Measured
> against the engine as built, at every quality band, a **single-band conformation population spreads
> about 2.5 points, not ~10** — slice 0028's dealt bands and slice 0029's window clamp both collapsed
> the variance §6.5 assumed. `show_noise_sd` 5 is therefore already about **2× the signal** in a
> conformation class, not half of it. Held to that same proportion, migration `0108`'s five values
> (5.5–7.3) come out roughly in proportion, and **barrels at 3.0 is the outlier in the other
> direction** — the least luck-driven class in the game, at 0.41× the conformation ratio. Stable at
> `--band low`, `mid` and `high`.
>
> The direction of the whole finding is therefore reversed: the case is not "five are too lucky" but
> "conformation is now much luckier than anything, and barrels is the odd one out." What has *not*
> been settled is the reference population — measured within one band (a rank-bracketed class, which
> is what a child actually enters) against measured across the whole population — and that choice
> moves every implied value. The `noise` command prints both readings and deliberately does not pick.
>
> **The instruction stands and the premise does not.** Re-derive before tuning In-Saddle; do not write
> the migration from this section's original reading of which five are wrong.

§6.5 anticipated exactly this: *"These are estimates off the founder distribution, not measurements.
Check them against real entries after the first few shows and retune the rows; they are reference data,
so it is one migration and no code."*

**Eventing, the seventh discipline, is not part of this six-way batch and should stay out of whatever
migration eventually fixes it.** It didn't exist when migration `0108` made the mistake this section
corrects, and it wasn't seeded from §6.5's arithmetic at all: `0193` gave it a 5.5 first guess, and
`0195` doubled it to 11 the same day, from a direct one-off lab sweep against real breed win-shares
(not §6.5's population-spread proxy) — see that migration's own comment. Treat eventing's noise as
already independently measured, once, on its own terms; re-derive it again only if a future pass has
reason to distrust that specific sweep, not as a side effect of correcting the other six.

---

## 12. Build phases

Decided 2026-08-09: this slice is too large for one session and splits into two. Each phase leaves the
repo in a working, deployed state on its own — CLAUDE.md's rule that the repo must never be left
non-deploying applies to the boundary between the two sessions as much as to either one alone.

### Phase 1 — data, engine, and scoring (no player-visible surface)

Everything a horse's score depends on; testable against a real database with no screen built yet.

- Migrations `0197`–`0201` (§7): `horse_training` (with `effectiveness`), `training_programmes` (with
  `rng_seed` and `effectiveness`), `show_entries.training_level_applied`, the `training` ledger kind,
  and the `training_tracks` config blob — both tracks, factors shipped at the specified `1.06` top per
  §11.2's resolution, `effectiveness_spread` at `0.02` per §2.5.
- `src/engines/training/programmes.ts` (§2.1) — `trainingProgrammeForClass`, `trackOf`. Discipline-
  generic by construction, so Eventing (and anything added later) needs no line of its own here.
- `src/engines/training/factor.ts` (§2.2) — `trainingFactorFor`, pure, no randomness (the effectiveness
  roll is not this function's job — it lives on the programme row and is multiplied in by the caller,
  §2.5).
- `scoreEntry` gains `trainingFactor` (§2.3); `realization()` loses its two dead parameters (§2.4).
- `judgeOneClass` wiring (§2.3, §3.3, §4, §2.5): the batched per-class lookup, the programme-code-from-
  class resolution, `trainingFactorFor(...) × horse_training.effectiveness` as the single number handed
  to the scorer, the NPC `MAX(stored, npc_level)` read with effectiveness fixed at `1.0` for NPC
  horses, the `ability_test` → always `1.0`/`1.0` path, the `training_level_applied` snapshot, and the
  `score_breakdown.training` block naming `programme_code`, `level_factor`, `effectiveness` and the
  combined `factor`.
- The tick stage, `completeDueTrainingProgrammes` (§3.3) — including the `horse_training.effectiveness`
  overwrite on completion (§2.5).
- The route, `POST /horses/:id/train` with `start`/`session` actions (§3.1, §3.2, §6.3's router/regex
  entries) — including the resolved single-programme-at-a-time refusal, checked against *any* in-
  progress row regardless of track (§11.1), the pasture/incident behaviour (§3.4), and the NPC-sale/
  death/removal row-writing (§3.4, which writes `effectiveness = 1.0` alongside `level = npc_level`
  since a bought-out NPC horse has no real enrolment to derive a roll from).
- Tests 1–26 from §9 — the track-separation tests (18–21), the one-at-a-time and effectiveness tests
  (22–26), and the two source-reading tests (13, 16) all belong here, since they pin the contract phase
  2's screens are read against.

**Phase 1 is complete when**: a horse can be enrolled and trained entirely through the database/route
layer, its class scores reflect training and effectiveness correctly (including the ability-test
exclusion and the per-discipline separation), and every §9 test passes — with no Training card yet.
Ship it; a route with no link to it yet is not a defect (§6.3 wires the link in phase 2).

### Phase 2 — consequences elsewhere, and the screens

Everything that reads phase 1's tables from outside the scorer.

- Workload (§5.1) — `workloadFactor` folds in training load, replacing slice 0020's show-entry
  stand-in.
- Appraisal (§5.2) — `market_factors` compounding into `appraise()` through `appraiseHorseForStable`.
  (Effectiveness does **not** enter appraisal — it's a scoring-only texture, not a claim about the
  horse's resale value, and adding it there would price in noise nobody can see.)
- The Training card (§6.1) — two headed sections, never one list (decision 5); every enabled discipline
  listed including Eventing, `Untrained` shown rather than blank for any with no row.
- The barn list badges (§6.2).
- The measurement pass §10.3 and §11.2 flag as owed before the numbers are considered final: re-run
  `horse-lab.mjs class conformation:QH --training top` and the `training` command with `npc_level`
  applied and **with Eventing included** — §10.3's table is missing both Eventing and Gaited Pleasure;
  add Eventing's row at minimum, since it's the discipline this update was specifically asked to
  account for. Confirm the +6% Groundwork top still reads the way §11.2 measured it, now that a real
  `training_tracks` row exists rather than the lab's injected copy, and adjust
  `training_tracks.groundwork.factors` or `npc_level` from that run if the numbers say to — the
  operator's instruction was to ship at 6% and revisit from the lab, not to ship unmeasured and never
  look again.

**Why this boundary and not another.** Phase 1 is the half nothing else can be correct without — a bad
scorer wiring or a broken refusal rule is a defect regardless of what screen exists. Phase 2 is the half
that is genuinely additive: workload, appraisal and the card all read tables phase 1 already committed,
and none of them can break a game already in progress if they land a session later. Splitting anywhere
inside phase 1 (tables in one session, scorer wiring in the next, say) would leave an intermediate
deploy where `horse_training` exists but nothing enforces decision 1, decision 5 or decision 6's own
one-roll-per-enrolment rule — a real hazard the moment a discipline class is judged. Splitting at the
phase 1/2 boundary never does.
