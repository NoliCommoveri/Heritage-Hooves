# Slice 0030: a wider judge pool, and NPC trainers for hire

Two pieces of work, requested together on 2026-08-10, written up together because they arrived
together. **They share no code.** Part A is a data-only expansion of the judge pool. Part B is a new
mechanism sitting on the seam slice 0027 §2.5 deliberately left open. Either can be built without the
other, and Part A is much the smaller job — see §14 for the build order.

Both come from the same underlying fact: **three breeds are in play (Quarter Horse, Paso Fino, German
Warmblood) and their disciplines do not overlap.** The Paso Fino stables show in Gaited Pleasure, the
Warmbloods in Show Jumping and Dressage, the Quarter Horses in Barrel Racing. A child rarely competes
against another child's horse in a discipline class — what they compete against is the computer field
and the judge who turned up. That makes the judge pool carry more of the feel than it was ever sized
for, and it makes "how do I get better at this" a question with only one answer today (breed better
horses) where there should be two (breed better horses, *and* prepare the ones you have).

---

# Part A: a wider judge pool

## A1. The problem

**Conformation.** Three judges have been in the pool since slice 0008 (migration `0033`), written when
there were four conformation traits. There are five now (`head_profile`, slice 0021), and migration
`0112` gave the existing three an explicit opinion of it rather than letting it sneak in at the
default. The result:

| trait | who leads on it today |
|---|---|
| `neck_length` | **nobody** — highest weight anywhere is Ellery's 1.1 |
| `shoulder_angle` | Ellery (1.6) |
| `back_length` | Halloway (1.5) |
| `hock_set` | **nobody outright** — Halloway's 1.3, behind his own back_length |
| `head_profile` | **nobody** — Halloway's 1.2, third on his own row |

Two of five traits have no judge who rewards them, and a third is never a judge's first priority. A
child who breeds a Quarter Horse with a beautiful neck and an ordinary shoulder has no draw that
favours her, ever. That is the operator's request in one sentence.

**Discipline.** Three judges seeded in slice 0024 (migration `0140`), written when there were six
disciplines. Three-Day Eventing (migration `0193`, 2026-08-09) postdates them, and it is deliberately
the one discipline with no dominant trait — `{speed 0.5, stamina 1.1, jump_scope 1.1, trainability
1.1, agility 1.2}`. The pool it draws from is Osgood (flat), Ferris (speed/stamina), Winslow
(trainability/jump/agility). Ferris in an Eventing class is a judge whose whole character is speed,
scoring the one discipline that deliberately does not reward speed; his lean lands almost entirely on
`stamina`. Nobody in the pool leads `stamina`, `agility` or `jump_scope` outright.

## A2. What a judge weight actually does — read this before writing numbers

Both scorers **normalise by the weight sum**:

```
scoreEntry:        rawScore = Σ(ideal.weight_t × judge.weight_t × traitScore_t) / Σ(ideal.weight_t × judge.weight_t)
scoreAbilityEntry: rawScore = Σ(discipline.weight_t × judge.weight_t × expressed_t) / Σ(discipline.weight_t × judge.weight_t)
```

Three consequences that constrain every number in §A3 and §A4:

1. **Only the *relative* spread of a judge's weights matters.** Multiplying every weight on a row by
   2 changes nothing. A judge is defined by the ratio between their highest and lowest weight, and
   the existing three sit at about 2.3× (1.6 / 0.7). New judges should stay in that neighbourhood, or
   they will feel like a different kind of thing from the ones already there.
2. **A judge's weight multiplies the breed's own weight, it does not replace it.** For a Quarter
   Horse (`neck 1.0, shoulder 1.2, back 1.1, hock 0.9, head 0.8`), a judge who leads `head_profile` at
   1.6 takes it from 0.8 to 1.28 — joint top of the row, not runaway. This is the mechanism working
   correctly: a judge shifts emphasis inside a standard, they do not overwrite it.
3. **In a discipline class, a judge's lean on a trait the discipline weights at 0 does nothing at
   all.** `jump_scope` is 0 in Barrel Racing, Flat Racing and Endurance. A jump-leading judge drawn
   for a barrel class is, in effect, "the judge with no strong opinion here" — their remaining weights
   still tilt it slightly. That is acceptable and arguably good, but it means a discipline judge's
   character is not constant across disciplines. Do not try to fix it by scoping judges to
   disciplines (§A5).

## A3. Five new conformation judges

Migration `0202`. Pure data — a plain `INSERT`, no code change anywhere, exactly as migration `0108`
was for the remaining six disciplines. Total pool: **eight**. Every conformation trait now leads on at
least one judge, and every trait is somebody's second priority on at least one other.

| code | name | neck | shoulder | back | hock | head | blurb |
|---|---|---|---|---|---|---|---|
| `carriage` | Ardley | **1.6** | 1.1 | 0.9 | 0.8 | 1.0 | "Wants a long, well-set neck and a horse that carries itself. Everything else follows from the front end." |
| `hind_leg` | Bracken | 0.8 | 0.9 | 1.2 | **1.6** | 0.8 | "Judges from behind. The hind leg does the work; a pretty front on a poor hock is a horse that breaks down." |
| `breed_type` | Corliss | 1.3 | 0.9 | 0.8 | 0.8 | **1.6** | "Looks for a horse that could not be mistaken for any other breed — the head and the neck say what it is." |
| `athletic` | Dunmore | 0.9 | **1.4** | 0.9 | **1.4** | 0.7 | "Shoulder and hock together, because that is what an athlete is made of. Type is somebody else's department." |
| `topline` | Elsmere | **1.4** | 0.9 | **1.4** | 0.8 | 0.7 | "Runs a hand from poll to croup and wants one unbroken line. A short strong back under a good neck." |

Existing three are untouched: Marchbank (all 1.0), Ellery (shoulder 1.6), Halloway (back 1.5 / hock
1.3 / head 1.2).

Names are placeholders in the established style — surnames only, clearly fictional, nothing keys off
them (`judges.code` is the key). The operator should overwrite any they dislike; §A6 makes that
possible without D1's console.

## A4. Five new discipline judges

Migration `0203`. Same shape. Total pool: **eight**.

| code | name | speed | stamina | jump | train | agility | blurb |
|---|---|---|---|---|---|---|---|
| `stayer` | Pemberton | 0.9 | **1.6** | 0.8 | 1.0 | 0.7 | "Interested in the horse still going at the end, not the one in front at the start." |
| `quick_feet` | Rowntree | 1.1 | 0.8 | 0.9 | 1.0 | **1.6** | "Watches the feet. A horse that can put them down where it means to will beat a faster one that cannot." |
| `big_scope` | Salter | 0.8 | 0.9 | **1.6** | 1.0 | 1.1 | "Scope over a fence, and plenty of it. Would rather see a big careless jump than a neat small one." |
| `cross_country` | Tarrant | 0.9 | **1.4** | **1.3** | 1.0 | 0.9 | "The galloping-and-jumping horse. Wants one that can keep doing it in the third phase." |
| `ring_craft` | Vaughan | 0.7 | 0.9 | 1.0 | **1.4** | **1.3** | "Manners and accuracy. A horse that listens in the ring is worth more than one with raw ability and no brakes." |

Existing three untouched: Osgood (flat), Ferris (speed 1.5 / stamina 1.3), Winslow (trainability 1.5 /
jump 1.3 / agility 1.3).

**Tarrant and Vaughan are the two written with Eventing in mind** — one rewarding the stamina-and-scope
half of the discipline, one the rideability half — but neither is scoped to it, and both read
sensibly in Endurance, Show Jumping and Dressage respectively. That is the intent: an Eventing class
should draw judges who disagree about what an event horse is, not a single "eventing judge".

## A5. What Part A deliberately does not change

- **No code.** `createShowIfMissing` and `mintClassForSpec` already fetch `getJudges(env, kind)` and
  index into whatever length it returns with the existing `judge_N` sub-seed. Nothing counts judges,
  nothing hardcodes three. (Confirmed by reading `src/db/shows.ts` and `src/db/judges.ts`.)
- **One discipline-judge pool, not one per discipline.** Scoping judges to disciplines would need a
  join table, a fallback rule for a discipline with no scoped judge, and a decision about what
  happens when a discipline is disabled — real machinery for a problem that §A2.3 shows is mild.
  Named here so a future session knows it was considered.
- **`noise_sd` is untouched**, for the same reason slice 0024 §5 gave: judge variance and noise are
  different mechanics and this slice only widens the first.
- **Per-draw probability goes down, coverage goes up, and that trade is the whole point.** With three
  judges a child had a 1-in-3 chance of the one judge who happened to suit her horse; with eight she
  has 1-in-8 of any named judge — but for the first time there *is* a judge who suits a
  neck-and-head horse at all, and eight classes across a season give every profile its day. If the
  operator would rather have a *higher* chance of a sympathetic draw, the lever is fewer, broader
  judges — not more of them. This is the one judgement call in Part A worth checking after a month of
  play.

## A6. `/admin/judges` — recommended, small

CLAUDE.md §13 says no polished admin UI, and `src/db/judges.ts`'s own header says judges are edited
"only via D1's console". That was reasonable at three judges. At sixteen, with two of them written
specifically to be retuned after real play, the operator needs a door that is not the D1 console.

Recommendation: one page in the established minimal style — a list of every judge (kind, name, blurb,
weights), an **active** toggle, and a **raw JSON textarea** per judge for `trait_weights` /
`ability_weights`, validated server-side before write. The precedent is exact: slice 0029 gave
`/admin/breeds` a raw-JSON textarea for `ability_ranges` for the same reason, and there is no
form-field editor for `ideal_vector` either.

Validation before write: parseable JSON, `{"v":1,"traits":{...}}` shape, every key a known trait code
of the right category (`CONFORMATION_TRAITS` for a conformation judge, `ABILITY_TRAITS` for a
discipline one), every value a number in `[0.1, 3.0]`. Reject with the reason shown on the page; never
half-write.

The 60-second module-scope cache in `src/db/judges.ts` must be invalidated on write — it was written
on the assumption of no write path (its own comment says so). Simplest correct fix: export a
`invalidateJudgeCache()` and call it from the admin route, the same way any future write path would
have to.

**Deactivating the last judge of a kind must be refused** — `createShowIfMissing` throws
`no active <kind> judges are seeded` and the tick would then fail silently, since Cron Triggers do not
retry (CLAUDE.md §3). Same shape as `/admin/breeds` refusing to disable the last breed in play.

## A7. Tests (Part A)

Pure/data tests, reading the migrations off disk rather than restating their numbers — the pattern
`test/showing/breed-aptitude.test.ts` already uses:

1. **Every conformation trait leads on at least one active conformation judge**, and every ability
   trait on at least one active discipline judge. This is the property the operator asked for, stated
   as a test rather than as a comment, so a future session that retunes a row is told if it closes a
   gap back up.
2. **Every conformation judge writes all five `CONFORMATION_TRAITS` explicitly**, and every discipline
   judge all five `ABILITY_TRAITS` — the discipline migration `0112` established, so a sixth trait
   never sneaks in at a default and silently moves what every weight sum divides by.
3. **Weight ratio bound**: max/min on any one judge row is within `[1.0, 3.0]`. Marchbank and Osgood
   sit at exactly 1.0 (deliberately flat); nothing else should exceed the character of the existing
   spread.
4. **A worked scoring example per new judge kind**, hand-checked, in the existing
   `test/showing/score.test.ts` and `abilityScore.test.ts` describe blocks: two horses, same breed,
   different winners under Ardley vs Bracken (conformation) and under Pemberton vs Salter
   (discipline). The point is to prove the new rows actually change orderings, not just parse.
5. If §A6 is built: the last-judge-of-a-kind refusal, and the JSON validator rejecting an unknown
   trait code, a wrong-category trait code, and an out-of-range weight.

## A8. The measurement owed

`docs/analysis/horse-lab.mjs` reads the real `judges` rows out of the migrated database and **draws a
fresh judge per repeat**, exactly as the game does (`horse-lab.mts`'s `judgeClass`). So the effect of
this expansion is directly measurable, and the run to do it is:

```
node docs/analysis/horse-lab.mjs class conformation:QH --n 8 --repeat 400
node docs/analysis/horse-lab.mjs class discipline:eventing --n 8 --repeat 400
```

The number to watch is the **noiseless win share of the best horse** — the lab already prints it and
already labels the remainder as "the judges disagreeing with each other". Record it before the
migrations and after. Expectation: the best horse's noiseless win share falls somewhat, because there
are now more ways for the field to be re-sorted by opinion. **If it falls a long way** — if the best
horse in a field stops winning most quiet classes — the pool is too opinionated for its size and the
fix is to narrow the new rows toward 1.4/0.8, not to remove them.

This measurement is cheap and should be in the build session's summary. It is the only thing about
Part A that cannot be checked by reading it.

---

# Part B: NPC trainers

## B1. What this is

Today a child trains a horse by paying `programme_cost` (250), spending one turn, and turning up for
sessions. That is the whole of it, and every player's training is identical in quality.

Slice 0027 §2.5 built the seam for this on purpose and said so in as many words: `effectiveness` is
"anonymous and random precisely so a later profession can replace or bias it without moving where the
number is read". This slice fills that seam with **NPC trainers**: named people, seeded as reference
data, who charge a fee and produce a better outcome than doing it yourself.

**This is not the professions stage.** No player can become a trainer, nobody is rated, nobody keeps
inventory. Overview §8c's player-run professions remain unbuilt and this slice does not prejudge them
— it builds the NPC providers a player profession will later compete against, which is the same order
the market took (NPC stables first, player listings second).

## B2. The ceiling is the constraint, and it is already tight

This is the load-bearing section. Read it before choosing any number.

Training's top is `1.06` per track. Slice 0027 §10.3's measurements, re-confirmed on 2026-08-09:

- A same-band conformation field spans **4.93 raw points of merit**; a discipline field, 7.83.
- The +6% top is therefore worth **85% of a conformation field's whole spread** and 46% of a
  discipline field's.
- The Groundwork ladder alone takes a field's median horse from a 9.5% win share to 25.5%.

Overview §8a names the failure this guards: care and equipment swinging results more than breeding
does. Training at +6% is already the largest modifier a player *chooses* (care is ±5%, age −15%).

**Therefore: a trainer must not raise the ceiling.** If a hired trainer added even +3% on top, the
combined chosen-modifier stack would be worth more than a whole field's spread of genetics, and the
game would quietly become about money rather than horses — with the children who show most having the
most money, which compounds.

Today's real maximum, worth stating because it is easy to miss: level 4 (`1.06`) × the top of the
existing effectiveness roll (`1.02`) = **1.081**. The ceiling this slice must respect is not 1.06; it
is 1.081, which the game already allows.

So a trainer sells two things, and **neither of them is a higher ceiling**:

1. **The good end of the roll.** A better centre and a tighter spread on `effectiveness` — reliability,
   not a new maximum. A master trainer lands near 1.081 nearly every time; a child doing it herself
   averages 1.06 and sometimes gets 1.04.
2. **Getting there sooner.** Banked sessions toward the bonus level (§B5). A self-trained horse
   reaches exactly the same top of the ladder; it takes more programmes and more turning up.

Both are legible to a child ("Ruby gets it right more often, and she gets you two levels"), and
neither one changes what the best horse in the game can score.

## B3. The `trainers` table

Migration `0204`. Reference data, in the shape `judges` established — a small table, seeded by
migration, cached in module scope, never deleted (only `active = 0`, because two other tables carry
foreign keys into it).

```sql
CREATE TABLE trainers (
  id INTEGER PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  blurb TEXT NOT NULL,
  -- fee: charged once, at enrolment, ON TOP OF the track's own programme_cost. Money leaves the
  -- game here - an NPC trainer is a pure sink (§B6).
  fee INTEGER NOT NULL,
  -- effectiveness_centre: the centre of this trainer's roll for any programme not named in
  -- `specialties`. 1.0 is "no better than doing it yourself".
  effectiveness_centre REAL NOT NULL,
  -- effectiveness_spread: replaces the track's own effectiveness_spread for a programme this
  -- trainer runs. Smaller = more reliable, which is half of what a good trainer sells.
  effectiveness_spread REAL NOT NULL,
  -- specialties: JSON, { "v": 1, "programmes": { "groundwork": 1.012, "saddle:jumping": 1.012 } }.
  -- A key is either a full programme_code ('saddle:jumping') or a bare track name ('groundwork',
  -- 'in_saddle'); lookup is exact-code, then track, then effectiveness_centre. A missing key reads
  -- as the trainer's own centre - the same missing-key-reads-the-default convention judges.
  -- trait_weights uses. A new discipline therefore needs no migration here.
  specialties TEXT NOT NULL,
  -- session_credit: sessions banked onto the programme at enrolment (§B5), counting toward the
  -- track's own sessions_for_bonus_level. 0 means the owner does all the turning up.
  session_credit INTEGER NOT NULL DEFAULT 0,
  -- max_concurrent_programmes: NULL = no cap. The lever overview §8c names for stopping hired
  -- training routing around the action budget; seeded NULL everywhere in the first pass (§B12).
  max_concurrent_programmes INTEGER,
  active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL
);
```

Two nullable columns are added by plain `ALTER TABLE ADD COLUMN`, no CHECK, following slice 0024 §2's
own precedent:

- `training_programmes.trainer_id INTEGER REFERENCES trainers (id)` — migration `0206`. **NULL means
  self-trained**, which is what every existing row is.
- `horse_training.trainer_id INTEGER REFERENCES trainers (id)` — migration `0207`. Who trained this
  horse to the level it currently holds in this track. Overwritten alongside `effectiveness` when a
  programme completes, for exactly the reason §2.5 gives for `effectiveness` itself: it describes the
  most recent programme, not the horse.

## B4. Effectiveness: centre, spread, specialty

One engine file, `src/engines/training/trainer.ts`, pure, no database access:

```ts
export interface TrainerSpecialties { [programmeOrTrack: string]: number }
export function parseTrainerSpecialties(json: string): TrainerSpecialties
export function effectivenessCentreFor(trainer, programmeCode): number
```

`effectivenessCentreFor` is the whole of the specialty rule and the only place it may live: exact
`programme_code` key, else the track name from `trackOf(programmeCode)`, else
`trainer.effectiveness_centre`. `'groundwork'` is both a programme code and a track name; the exact
lookup finds it first and gives the same answer, so the ambiguity is harmless — say so in a comment
rather than inventing a rule for it.

`rollEffectiveness` (`src/engines/training/effectiveness.ts`) gains a third parameter:

```ts
export function rollEffectiveness(rngSeed: number, spread: number, centre = 1.0): number
```

Defaulted, so the existing self-training call site keeps producing exactly today's number and the
existing test does not move. The draw stays a uniform in `[centre - spread, centre + spread)`, still
derived from `deriveSeed(rng_seed, 'effectiveness')`, still rolled once at enrolment and never
re-rolled (CLAUDE.md §5.2 — no `Math.random()`, and the whole outcome stays reproducible from the
programme row alone).

**The cap.** `factor.ts` gains:

```ts
export function cappedTrainingFactor(levelFactor: number, effectiveness: number, max: number): number
```

`judgeOneClass` calls it instead of multiplying inline. `max` is a new live config key,
`training_factor_max`, seeded **1.085** (migration `0209`) — just above today's real maximum of 1.081,
so it changes nothing today and cannot be exceeded tomorrow by a retuned trainer row. It is a rail,
not a tuning dial: if the operator ever wants trainers to matter more, §B2 says the move is to lower
the ladder, not to raise this.

`score_breakdown.training` gains `trainer` (the name, or `null`) and `capped` (boolean) alongside the
existing `programme_code` / `level` / `level_factor` / `effectiveness` / `factor`, so a result page can
answer "who trained this horse and did the cap bite" without a second query. `ability_test` entries
keep writing the all-nulls block decision 1 requires.

## B5. Session credit

`training_programmes.sessions_done` starts at the trainer's `session_credit` instead of `0`. That is
the entire implementation — one value at enrolment, no new tick stage, no per-tick work, and
`completeDueTrainingProgrammes` needs no change at all because it already compares `sessions_done`
against `sessions_for_bonus_level`.

Two consequences, both wanted:

- **A trainer who credits the full 5 guarantees the two-level gain.** The child may still press "Do a
  session" — it just cannot help any more, and the card should say so in words rather than disabling
  the button silently.
- **Credited sessions count as workload.** Slice 0027 §5.1's `workloadFactorFor` reads
  `sessions_done × workload_session`, so a horse in full professional training carries more incident
  risk than one being pottered with at home. That is true to life, it is the price attached to the
  shortcut, and it needs no code: it falls out of where the number is stored. Say it plainly on the
  card ("A horse in full training works harder, and works harder means more can go wrong").

## B6. The fee, and where the money goes

Charged **once, at enrolment**, alongside `programme_cost`, in the same batch. Not per session, not
per day: one number a child can read before committing, and one ledger row they can find afterwards.

Two ledger rows, not one:

- the existing `training` kind for `programme_cost`
- a new kind **`trainer_fee`** for the trainer's fee (migration `0208`, the usual CHECK rebuild —
  `0200` is the most recent worked example), description `"<Trainer name> for <horse>."`

Separate because the ledger is a thing a child reads (the reasoning `prenatal_care` and `training`
both used), and because the operator needs to see what leaves the game this way. **An NPC trainer's
fee is a pure sink** — it goes nowhere and comes back to nobody. That is deliberate and, given prize
money is the game's only recurring faucet, welcome; but it is worth watching at `/admin/money` in the
first month, because a household that hires trainers for every horse is removing money at a rate
nothing replaces.

The debt rule (slice 0009 §3.4) applies to `programme_cost + fee` **together**. A stable that can
afford the programme but not the trainer is refused the trainer, not sold a cheaper one.

The turn cost does not change: `start_training` is one turn whether or not a trainer is hired. Hiring
is part of the same action, not a second one.

## B7. The route

`POST /horses/:id/train` with `action=start` gains one optional field, `trainer` — a trainer id, or
absent/empty for **"train them yourself"**, which is the existing behaviour and stays the default.

Every existing refusal in slice 0027 §3.1 stands unchanged. Four are added, in this order, all before
any money moves and all following the check-act-spend order (build-log 2026-08-02):

1. **Trainers are switched off** — `flags.trainers_enabled` is false. The picker is not drawn either;
   this is the belt to the screen's braces.
2. **No such trainer, or `active = 0`.** A trainer deactivated between page render and submit refuses
   rather than silently self-training — a child who chose Ruby and got nothing has no way to tell.
3. **At capacity** — `max_concurrent_programmes` is not null and that many `in_progress`
   `training_programmes` rows already name this trainer, **across the whole game, not per stable**.
   Message names the trainer and says to try again when a programme finishes.
4. **Cannot afford the total** — the debt rule against `programme_cost + fee` (§B6).

The trainer id is re-read and re-validated server-side from the trainers table, never trusted from the
form — the same discipline every other POST in `src/routes/horses.ts` follows.

`startTrainingProgramme` (`src/db/training.ts`) gains a nullable `trainer` parameter and reads
`effectivenessCentreFor` / the trainer's own spread when it is set, the track's `effectiveness_spread`
and a centre of 1.0 when it is not. The `training_started` event payload gains `trainer` (name or
null) and its sentence in `render/stables.ts` gains a "with <name>" clause when present.
`training_completed` likewise, so the feed reads "Comet finished Show Jumping training with Piet
Verhoef — now Schooled."

## B8. The screen

The Training card (horse page, Shows tab) is where all of this is chosen. Two additions, no new page:

**When nothing is running**, each Start form gains a trainer `<select>`:

```
Train with:  [ Yourself — no fee                        ]
             [ Bo Nesbitt — 100 — a bit of everything   ]
             [ Piet Verhoef — 250 — jumping, eventing   ]
             [ Wendell Fox — 600 — the best there is    ]
```

Options are filtered to `active = 1` and, when a trainer is capped and full, shown with "(full)" and
disabled rather than hidden — a child should be able to see the trainer she wants exists and is busy.
The button's own text keeps naming the total: `Start (250 and one turn)` becomes `Start (350 and one
turn)` when a fee is selected — which needs the total recomputed on selection, and **there is no
JavaScript in this codebase**. Resolution: the button names the programme cost only, and a line under
the select reads the fee for each trainer, with the full total shown on the confirmation the redirect
notice already carries. Do not add JavaScript for this.

**A `<details>` block, closed by default**, listing every active trainer: name, fee, what they are good
at (derived from `specialties`, rendered as discipline display names — never raw programme codes), how
many sessions they bank, and their blurb. The collapsed-section pattern is slice 0021 Part F's, used
here for the same reason: a child who wants to compare can, and a child who does not is not made to
scroll past it.

**When a programme is running**, the card names the trainer: *"In training — Show Jumping with Piet
Verhoef. Finishes in 40 days."* and the session line accounts for credit: *"3 of 5 sessions done —
Piet banked 3 of them."* When credit already covers the bonus, the sessions line says so and the
button stays enabled but explains it changes nothing.

**The barn list is unchanged.** "In training" / "Session ready" already say what a parent scanning the
barn needs; the trainer's name is horse-page detail.

## B9. Everything else that touches a programme

Deliberately short, because §B5's implementation choice means most of it needs nothing:

- **Completion** (`completeDueTrainingProgrammes`): copies `trainer_id` onto `horse_training`
  alongside `effectiveness`, in the same upsert. No other change.
- **At pasture**: unchanged — `bringInFromPasture` extends `due_game_day` and neither trainer nor fee
  is affected. **No refund, no pro-rata.** A trainer paid is a trainer paid.
- **Open incident**: unchanged. The clock runs, sessions stop, credited sessions stay banked (they
  were bought, not earned).
- **On sale**: everything travels with the horse, trainer included — slice 0017's rule, no special
  case. A buyer inherits a programme somebody else paid Wendell Fox for, exactly as they inherit a
  pregnancy.
- **On death or removal**: `training_programmes` and `horse_training` are already in
  `deletableHorseSql`'s lists and `reset.ts`'s `HORSE_TABLES` (slice 0027 phase 1). Adding a column
  that points at `trainers` changes nothing there — the foreign key runs away from `horses`, not
  toward it. **`trainers` goes in neither of `reset.ts`'s two lists** (`HORSE_TABLES`,
  `WORLD_ONLY_TABLES`), which are inclusion lists: reference data seeded by migration is not wiped by
  a reset, exactly as `judges`, `breeds` and `disciplines` are not. A world reset must leave the
  trainers standing.
- **A paused account**: unchanged, per slice 0026's pause principle.
- **NPC horses**: unchanged, and this is worth restating. `judgeOneClass` gives an NPC-owned horse
  `MAX(stored level, npc_level)` with effectiveness fixed at `1.0` and no trainer. NPC stables do not
  hire trainers, do not pay fees, and gain nothing from this slice. Slice 0027 §2.5 settled that and
  it stays settled: inventing an NPC trainer roll would hand the computer field free variance nobody
  chose, and raising the field's baseline is what `npc_level` is for.

## B10. What a trainer must not do

Recorded so a future session knows these were considered:

- **Not raise the ceiling.** §B2. `training_factor_max` makes it structural rather than a convention.
- **Not change `programme_game_days`.** A faster programme is a second, differently-shaped throughput
  lever and it interacts with the one-programme-at-a-time rule (§11.1) in ways nothing has thought
  through. Session credit already covers "money buys progress sooner" and does it with one integer.
- **Not touch appraisal.** `market_factors` reads the horse's *level*, and that stays true: a Polished
  horse is a Polished horse regardless of who polished it. Adding effectiveness or the trainer's name
  to `appraise()` would make the market pay for a number no buyer can see.
- **Not reach ability tests.** `trainingProgrammeForClass` returns `null` for `ability_test` and that
  is decision 1's whole enforcement. A trainer changes nothing about what a horse inherited.
- **Not do the sessions automatically over time.** Session credit is granted once, at enrolment, as a
  known quantity. A trainer who ticks sessions along in the background would need a tick stage, would
  make the "Do a session" button meaningless mid-programme, and is exactly the money-for-throughput
  conversion overview §8c asks to be careful with. Credit at enrolment is the same benefit made
  visible and finite.
- **Not have a rating, a reputation, or availability that varies.** Those are professions.

## B11. The roster — first guesses, all of them

Migration `0205`. Seven trainers, covering Groundwork and all seven disciplines, with the three breeds
currently in play each having an obvious home (Quarter Horse → Cruz/Wray, Paso Fino → Alvarado,
German Warmblood → Verhoef/Alvarado/Sorensen).

| code | name | fee | centre | specialties | spread | credit | blurb (short) |
|---|---|---|---|---|---|---|---|
| `nesbitt` | Bo Nesbitt | 100 | 1.004 | — | 0.012 | 1 | "Turns up, does the work, goes home. Nothing fancy and nothing wrong." |
| `wray` | Etta Wray | 250 | 1.002 | `groundwork` 1.012 | 0.010 | 3 | "Makes a horse easy to be around. Ties, loads, stands still for the vet." |
| `cruz` | Dusty Cruz | 250 | 1.002 | `saddle:barrels` 1.012, `saddle:racing` 1.012 | 0.010 | 3 | "Speed work and a clean start. Talks about tenths of a second." |
| `verhoef` | Piet Verhoef | 250 | 1.002 | `saddle:jumping` 1.012, `saddle:eventing` 1.012 | 0.010 | 3 | "Poles and grids, over and over, until the horse works it out for itself." |
| `alvarado` | Rosa Alvarado | 250 | 1.002 | `saddle:dressage` 1.012, `saddle:gaited` 1.012 | 0.010 | 3 | "Rhythm before anything. Would rather a slow correct step than a showy one." |
| `sorensen` | Hana Sorensen | 250 | 1.002 | `saddle:endurance` 1.012, `saddle:eventing` 1.012 | 0.010 | 3 | "Long slow miles. Fitness is built in months, not weeks." |
| `fox` | Wendell Fox | 600 | 1.014 | — (good at everything) | 0.006 | 5 | "Thirty years and a yard full of ribbons. Books up fast and charges for it." |

Self-training, for comparison: fee 0, centre 1.000, spread 0.020 (the track's own), credit 0.

Arithmetic check against §B2, which is the point of the table:

| | worst roll | best roll | best combined with level 4 (1.06) |
|---|---|---|---|
| yourself | 0.980 | 1.020 | 1.081 |
| Bo Nesbitt | 0.992 | 1.016 | 1.077 |
| a specialist, in their specialty | 1.002 | 1.022 | 1.083 → **capped 1.085, not reached** |
| Wendell Fox | 1.008 | 1.020 | 1.081 |

**Nobody exceeds today's maximum.** What a trainer buys is the left-hand column: Wendell Fox's *worst*
day (1.008) beats a self-trained horse's average, and his spread is a third of yours. That is the
design in one table, and it is why §B8's card should talk about reliability rather than about a bigger
number.

Two honest notes for the operator:

- **This is a fine edge, not a step change.** A specialist is worth roughly +1% of raw score over
  self-training on average — about a fifth of a conformation field's spread. Combined with 3 banked
  sessions (which is worth a whole extra ladder rung, ~+1.5%), a hired programme is meaningfully
  better, but a child who never hires anyone is not shut out. That is deliberate per §B2 and it is the
  operator's call to overrule.
- **If it feels flat after real play, the fix is not bigger trainer numbers.** It is to lower the
  self-training end: retune `training_tracks.<track>.factors` so an unaided ladder tops at, say,
  +4.5%, leaving trainers to make up the difference to the same +6% ceiling. That keeps the ceiling
  fixed and makes the choice matter more, and it is one config edit at `/admin/config`. Measure it
  with `compare` before doing it.

Names are placeholders and the operator named all eleven NPC stables themselves — they should name
these too. `/admin/trainers` (§B13) is what makes that possible without a migration.

## B12. Capacity: built, and left off

`max_concurrent_programmes` is **seeded NULL for every trainer**, including Wendell Fox. The mechanism
is built and the refusal is tested; the cap is simply not applied yet.

Reasoning: overview §8c names capping concurrent outside training as the lever for stopping hired
training routing around the action budget, so the column should exist. But a cap on the best trainer
creates direct competition between siblings for a scarce resource, and with five accounts and a small
household that is a social cost, not a game mechanic. Turn it on from `/admin/trainers` if hired
training turns out to dominate; leave it off until it does.

## B13. `/admin/trainers`

Necessary, unlike §A6 which is merely recommended: every number in §B11 is a first guess, the names
are placeholders the operator will want to change, and there is no other door. Same minimal style —
one row per trainer with name, blurb, fee, centre, spread, session credit, cap and active, editable;
`specialties` as a validated raw-JSON textarea (the `/admin/breeds` `ability_ranges` precedent again).

Validation before write: `fee >= 0`; `effectiveness_centre` in `[0.9, 1.05]`; `effectiveness_spread`
in `[0, 0.05]`; `session_credit` in `[0, 20]`; every `specialties` key either `'groundwork'`,
`'in_saddle'` or `'saddle:<code>'` for a discipline that exists (not necessarily enabled — a
discipline can be turned off and back on); every specialty value in `[0.9, 1.05]`. Reject with the
reason on the page, never half-write.

The page should also show, per trainer, **how many programmes they currently have in progress** —
that is the number the operator needs to decide whether a cap is worth turning on, and it is one
grouped query.

Module-scope cache invalidated on write, same as §A6.

## B14. Migrations

Next free number is `0202`. Each also needs registering in `src/db/migrations.ts` (CLAUDE.md §8).

| # | file | what |
|---|---|---|
| `0202` | `seed_conformation_judges_expansion.sql` | Part A: five conformation judges |
| `0203` | `seed_discipline_judges_expansion.sql` | Part A: five discipline judges |
| `0204` | `trainers.sql` | the table |
| `0205` | `seed_trainers.sql` | the seven of §B11 |
| `0206` | `training_programmes_trainer_id.sql` | `ALTER TABLE ADD COLUMN` |
| `0207` | `horse_training_trainer_id.sql` | `ALTER TABLE ADD COLUMN` |
| `0208` | `ledger_add_trainer_fee_kind.sql` | CHECK rebuild, `0200` is the worked example |
| `0209` | `config_training_factor_max_and_trainers_flag.sql` | `values.training_factor_max` = 1.085, `flags.trainers_enabled` = true |

**No world reset.** Nothing here touches a genotype, and every existing `training_programmes` /
`horse_training` row reads correctly with a NULL `trainer_id` (self-trained, which is what they are).

## B15. Tests (Part B)

Against a real migrated database where the behaviour is in the database layer, pure where it is in an
engine — the split slice 0027 phase 1 and phase 2 already follow.

**Pure:**

1. `effectivenessCentreFor`: exact programme-code hit; track-name fallback (`in_saddle` covering every
   discipline); the trainer's own centre when neither matches; `'groundwork'` resolving identically
   through both paths.
2. `rollEffectiveness` with a centre: the draw sits in `[centre - spread, centre + spread)`; the same
   seed gives the same number twice (CLAUDE.md §5.2's reproducibility); omitting `centre` reproduces
   today's number exactly for an existing seed — the no-behaviour-change guard.
3. `cappedTrainingFactor`: below the cap passes through; above it clamps; the seeded roster's best
   case (§B11's table) does not reach `1.085`, read from the migration rather than restated.
4. The seeded roster: every discipline code in `disciplines` is a specialty of at least one active
   trainer, plus `groundwork`. This is the property that stops a new discipline shipping with nobody
   who can train it — the same shape as §A7 test 1.

**Against D1:**

5. Enrolling with a trainer writes `training_programmes.trainer_id`, an `effectiveness` inside that
   trainer's band, `sessions_done = session_credit`, two ledger rows (`training` + `trainer_fee`)
   summing to the right total, and one `training_started` event naming the trainer.
6. Enrolling without one is byte-for-byte today's behaviour: NULL trainer, one ledger row,
   `sessions_done = 0`.
7. The four new refusals of §B7, each leaving **no** row, **no** ledger entry and **no** spent turn.
   The capacity one needs a trainer with a cap set by the test, since the seed ships NULL.
8. Completion copies `trainer_id` and `effectiveness` onto `horse_training`; a second programme with a
   different trainer overwrites both.
9. `session_credit >= sessions_for_bonus_level` yields the two-level gain with zero player sessions —
   the §B5 mechanism end to end.
10. `judgeOneClass` folds the trainer's effectiveness into `trainingFactor`, writes the extended
    `score_breakdown.training` block including `trainer`, and an `ability_test` entry still writes the
    all-null block.
11. Workload: a horse whose programme carries 5 credited sessions reads a higher `workloadFactorFor`
    than one with 0, other things equal — §B5's second consequence, pinned so it is not "fixed" later
    by someone who reads it as a bug.
12. If §B13 is built: the validator rejecting an out-of-range centre, an unknown specialty key and a
    malformed JSON body, with nothing written.

## B16. Open questions

Four. **The first two want an answer before the build starts**; the last two can be answered from
`/admin` after real play.

1. **Is session credit wanted at all?** §B5 is the larger half of what a trainer sells and it is the
   half that converts money into progress rather than into quality. The operator asked for
   "effectiveness bias and rates", and §B2 explains why effectiveness alone is a very fine edge —
   but if the intent is that hiring should only ever change *how well*, not *how fast*, then seed
   every `session_credit` at 0 and the mechanism sits dormant. **Recommendation: build it and ship it
   at the §B11 numbers.** It is the part a child will actually notice.
2. **Does self-training stay at today's ladder, or does the ladder come down to make room?** §B11's
   closing note. **Recommendation: ship the ladder unchanged**, measure after a month, and treat
   lowering it as the second pass — same posture slice 0027 §11.2 took with the +6% top itself.
3. **Capacity caps** — §B12. Recommendation: off, built, revisit.
4. **Should a trainer's fee scale with the level being attempted** (schooling a Polished horse costs
   more than starting a green one)? Flat is simpler to read and simpler to price. Recommendation: flat
   in the first pass; if it needs to scale, `fee` becomes an array indexed by level exactly as
   `factors` and `market_factors` already are, which is a config-shaped change and not a schema one.

## B17. Documents to correct when this is built

- **`CLAUDE.md` §10** — one row for this slice, naming the judge counts (8/8) and the trainer roster,
  and noting that trainers change no ceiling.
- **`docs/build-log.md`** — a dated entry covering: `rollEffectiveness`'s third parameter and why it
  is defaulted, `cappedTrainingFactor` / `training_factor_max` as a structural rail rather than a
  tuning dial, the specialty-lookup order, `session_credit` as one integer at enrolment, and the
  judge-pool measurement of §A8 with its before/after numbers.
- **`docs/slices/0027-training.md` §2.5** — the professions seam is now half-used. One paragraph
  pointing here, saying which door was taken (bias the centre, narrow the spread) and which were left
  (replace the draw entirely with a skill number) for the real professions stage.
- **`docs/slices/0024-discipline-judges.md`** — one line pointing here, so a reader landing on the
  three-judge table finds out it grew.
- **`docs/horse-game-overview.md` §8c** — trainers are no longer wholly unbuilt. The NPC half exists;
  the player-run half, ratings, inventory and the one-profession-per-player question all remain open.
  §8c's own "leave trainers out of the first pass" recommendation has now been answered by play, which
  is what it asked for.

---

# Build order (both parts)

**Part A first, and it can ship on its own** — two migrations, one test file, and (if wanted) the
`/admin/judges` page. No engine, no route, no screen. It is worth deploying alone and watching a
month of shows before Part B moves any numbers, because the two both change what wins a class and
measuring them separately is the only way to know which did what.

**Part B is one session's work** if §B13 is deferred, two if it is not. Suggested split if it needs
splitting:

- **B-1:** table, seeds, columns, engine (`trainer.ts`, `rollEffectiveness`, `cappedTrainingFactor`),
  the route's new field and refusals, `judgeOneClass`'s wiring, completion. Tests 1-11. No screen —
  the picker defaults to self-training and nothing visibly changes, which is a working game.
- **B-2:** the Training card's picker and `<details>` roster, the event sentences, `/admin/trainers`,
  test 12.

That is the same shape slice 0027 used, for the same reason, and it worked.
