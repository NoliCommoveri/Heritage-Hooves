# The horse lab

*Written 2026-08-09, after conformation genetics (slice 0028) and ability genetics (slice 0029) both
landed. This document is for reading; the tool it describes is `docs/analysis/horse-lab.mjs`.*

---

## What it is

A bench for the whole horse — **conformation, ability, colour and showing**, in one tool — that
measures **the game as it is actually built today**, not as it was planned.

Ask a session to run it like this:

```
node docs/analysis/horse-lab.mjs sweep
node docs/analysis/horse-lab.mjs class discipline:barrels
node docs/analysis/horse-lab.mjs programme --gens 6
```

## Why it is different from the other tools in `docs/analysis/`

The four tools already there — `breeding-lab.mjs`, `ability-lab.mjs`, `population-sim.mjs`,
`stable-timeline.mjs` — were each written *before* the thing they measure was built. Each one carries
its own hand-typed copy of the game's numbers and its own hand-written copy of the game's formulas,
and each says in its own header that the copy can drift out of step with the real code. That is
exactly what happened: by August 2026, `breeding-lab.mjs`'s generation tables no longer matched what
the game does.

This tool copies nothing.

- It **imports the real engines** out of `src/` — the same code the deployed game runs when it deals
  a founding horse, rolls a foal, works out a conformation word, or judges a class.
- It **builds a real database** by applying every file in `migrations/` — so the breeds, the ability
  windows, the quality bands, the judges, the disciplines and every config number are the same rows
  the live game reads.

The practical consequence: when somebody retunes a number or changes an engine, this tool changes
with it, with no edit. What it prints is what the game does. If it is ever wrong, the game is wrong
too, which is the point.

## The two things you do with it

### 1. Get the baseline — what happens now

| Command | Answers |
|---|---|
| `world` | Every number the lab can change, and which ones the game ignores. |
| `breeds` | Each breed's standard, its ability floor/ceiling, what it can and cannot improve at. |
| `sweep` | What founding stock actually looks like — conformation words, ability against the breed's own ceiling. |
| `colours` | What colours and patterns actually come out, per breed. |
| `class conformation:QH` | One show, judged, in full — then the same field 200 times, to see whether the best horse actually wins, and what each rung of the training ladder is worth against that field. |
| `training` | Both training ladders (slice 0027) against every field they compete in, one row per class. |
| `noise` | Every discipline's measured population spread, against the noise SD it actually carries. |
| `programme --gens 6` | Breed a line forward six generations and watch it climb (or not). |

And for looking at one horse rather than a distribution:

```
node docs/analysis/horse-lab.mjs new --breed QH --horses 6   # mint a barn
node docs/analysis/horse-lab.mjs show 1                      # the full card
node docs/analysis/horse-lab.mjs breed 1 to 4 --foals 4 --care
```

`show` prints what a player would see (the word next to each trait) and then the genes underneath it
(which allele, how many rungs off the breed standard) — so "why is this horse only Acceptable" always
has a visible answer.

### 2. Try an idea — `compare`

`compare` runs the same experiment twice, once against the game as built and once with a number
changed, and prints both sets of results side by side:

```
node docs/analysis/horse-lab.mjs compare class conformation:QH --set show_noise_sd=2
node docs/analysis/horse-lab.mjs compare sweep --set quality_bands.low.pairs='[[0,0],[0,0],[1,1],[2,2],[3,3]]'
node docs/analysis/horse-lab.mjs compare programme --gens 6 --set ability_ratchet_random_draws=3
node docs/analysis/horse-lab.mjs compare class discipline:barrels --set breeds.QH.aptitude.barrels=1.15
```

`--set` reaches four different places, because the game's tuning does not all live in one:

| What you write | What it changes |
|---|---|
| `show_noise_sd=8` | A live config value — the kind you can already edit at `/admin/config`. |
| `quality_bands.low.pairs=[...]` | A path inside a config blob. |
| `disciplines.barrels.default_noise_sd=1` | A column on the `disciplines` table. |
| `breeds.QH.ability.speed.ceiling=98` | That breed's ability window. |
| `breeds.QH.ideal.shoulder_angle.target=66` | That breed's conformation standard. |
| `breeds.QH.aptitude.barrels=1.10` | That breed's suitability for a discipline. |
| `training_tracks.groundwork.factors=[...]` | One training ladder — see "Training" below. |

The first two are things you can change yourself from the admin screen with no deploy. The last four
are database columns, so trying one in the lab is really asking *"is this migration worth writing?"*

If a change moves nothing, the tool says so out loud rather than letting you read an unchanged table
as a result.

### What `--set` cannot reach

Some things are structural — they live in code, not in a number, and changing one means editing
`src/` and running the test suite. The lab lists these under `world` and refuses to pretend
otherwise:

- the 25-rung allele ladder and its 4-point spacing;
- the 6-rung limit on how far an allele may sit from its breed's standard (the breed-type guarantee);
- conformation showing the **worse** of a horse's two alleles;
- ability being the **mean** of four alleles across two loci;
- the ratchet firing once per foal, at conception.

If an idea needs one of those moved, that is a conversation and then a slice, not a flag.

## Training — built 2026-08-09 (migrations 0197-0201); engine import cleanup 2026-08-10

Slice 0027 landed in two sessions: phase 1 (data, engine, scoring) and phase 2 (workload, appraisal,
the two screens). `docs/analysis/lab/training.mts` still carries a copy of the slice's proposed
numbers, but that half is now **inert** — `ensureTrainingTracks` only injects its copy when config
has no `training_tracks` row, and the real migration always seeds one, so every command already
reads the shipped config. A training number out of this lab is therefore a real measurement, exactly
like everything else here: the real genetics, the real breeds, the real judges, the real scorers, the
real noise, and now the real training tracks.

The engine half of that file (`trainingProgrammeForClass` / `trackOf` / `trainingFactorFor` /
`trainingWordFor`) no longer carries a copy either — as of 2026-08-10 the four functions delegate to
`src/engines/training/programmes.ts` and `factor.ts` directly through a thin adapter (the lab's own
`ClassKind` and `values` config bag against the engine's `ShowClassType` and `TrainingTracksConfig`),
so a training number out of this lab now runs the exact code the game ships.

### What you can ask it

```
node docs/analysis/horse-lab.mjs training
node docs/analysis/horse-lab.mjs class conformation:QH --training top
node docs/analysis/horse-lab.mjs class conformation:QH --field-training npc --training 0
node docs/analysis/horse-lab.mjs compare training --set training_tracks.groundwork.factors='[1,1.015,1.025,1.032,1.04]'
```

Training is **per horse**, unlike care: `--care` feeds the whole barn, but only one horse goes to
school. So `class` picks a **trainee** — by default the field's median horse by merit, since "can
training buy an average horse the class" is the question worth asking — trains it with `--training`,
and leaves everyone else at `--field-training`. Merit order is computed from the raw score, which is
worked out *before* the multiplier line, so training never moves the merit column: it moves the wins
column, which is the point.

Both commands print each rung of the ladder three ways:

- **in raw points** — what the multiplier is worth on that horse's own score;
- **as a share of the field's merit spread** — near 100% means one purchase outweighs every genetic
  difference in the class put together, which is slice 0027 §11.2's whole worry;
- **head to head** — two identical horses, one trained. This one depends on nothing but the factor
  and the noise SD, so it outlives any retune of the genetics.

`training` runs that for a conformation class and every discipline at once, which is the measured
case for the slice's decision 5: the two tracks are tuned independently because the fields they
compete in behave differently.

### What it does not measure, and cannot

Programme cost, length and session count (the lab has no money, no turns and no tick), the market
factors (no `appraise()`), and the workload weights (no incidents). Those are carried so `--set`
reaches them and `world` can print them, and the lab is silent on whether they are right. Only the
show factors and `npc_level` change who wins a class, and those are the two it measures.

## What it deliberately does not simulate

Money, upkeep, the market, incidents, care timers, entry eligibility, rank progression, prize money,
heat cycles and conception. Those are real systems, but none of them changes what a horse *is* or
how a class is *scored*, which is what this tool is for. Care and age do reach the show scorer, and
both are handled: age exactly as the game computes it, care as a single number you can set with
`--care`.

## Two things it found

`ability_noise_sd` — a config key created in migration 0179 and deliberately retuned from 6 to 1 by
slice 0029 — **is not read by anything** (see below).

And `noise` disagrees with slice 0027 §11.3. That section says migration 0108 left five of the six
disciplines at roughly double the intended show noise, with Barrel Racing the only one seeded right.
Measured against the engine as it is now, at every quality band, the opposite holds: a single-band
conformation population spreads about 2.5 points, not the ~10 slice 0012 §6.5 assumed, so
`show_noise_sd` 5 is already about twice the signal — which puts the five 0108 values roughly in
proportion and leaves **barrels at 3.0 as the outlier**, the least luck-driven class in the game.
That does not settle it, because which population you measure against is a real judgement call, and
the command says so on screen rather than picking one for you. It does mean the migration §11.3 asks
for should not be written from §11.3's own premise.

## One thing it found on its first run

`ability_noise_sd` — a config key created in migration 0179 and deliberately retuned from 6 to 1 by
slice 0029 — **is not read by anything**. Birth noise is drawn once for all fourteen traits using
`conformation_noise_sd`, so an ability trait's birth noise is 0.5 today, not the 1 that was intended,
and moving the key does nothing. It is listed under `world` alongside one other dead key, and the
`compare` command warns when an override touches one.
