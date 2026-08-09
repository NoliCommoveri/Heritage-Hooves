# Addendum to Slice 0029 — the ratchet's allele-selection rule

**Status: BUILT, 2026-08-09.** §2's rule is what shipped in `src/engines/ability/gene.ts`, and
`ability_ratchet_worst_rungs` (1) / `ability_ratchet_random_draws` (2) are seeded by migration
`0191`. The parent slice's original §2.5 (worst-only, `ability_ratchet_rungs` = 2) was never built
and never seeded, so nothing had to be migrated away from it. `docs/analysis/ability-lab.mjs`'s
`ratchetTrait` implements this rule (its `--worst-rungs` / `--random-draws` flags replaced
`--ratchet`), and the parent slice's §6.3/§6.4 were re-measured against it the same day. **§4's
recommended `docs/analysis/ability-ratchet-lab.mjs` was deliberately not built** — that comparison
was already made and decided here; updating the tool the parent slice actually cites was the real
gap. See `docs/build-log.md`, 2026-08-09 (both entries).

**Filed late.** This document was written 2026-08-08 and read in full by the sessions that built
slice 0029, but it was never committed to the repository — it lived only in conversation, while
`docs/slices/0029-ability-genetics.md` §9.3 and several build-log entries pointed at it by name.
The operator supplied the file on 2026-08-09 and it is committed here unchanged apart from this
status block.

**Supersedes:** §2.5 ("Moving the *worst* allele...") and resolves §9.3 (`ability_ratchet_rungs`)
of `docs/slices/0029-ability-genetics.md`. Read that document first; this addendum only replaces
the one paragraph in §2.5 that names which allele(s) a ratchet event moves. Nothing else in the
parent slice changes — §2.2's window clamp, §2.3's mean-of-four expression, §2.4's bands, and §4's
breed windows all stand as written.

---

## 1. Why §2.5 as written is wrong

§2.5 moves a single allele — the worst of the trait's four — by `ability_ratchet_rungs` (default 2)
toward the ceiling, once per ratchet-eligible trait. The operator's objection, raised after reading
the parent slice a second time: with four alleles, always moving the *same* one (worst) is the
allele-level version of the founding-specialist bug this slice already fixes in §1.1 — a single
fixed target, hit every time, converges the population toward one shape. Measured over a 4-generation
programme (low-band founding pair, 3 foals/gen, best-of-batch kept, mare care on every foal — see
§3 below for the harness), moving only the worst allele shrinks the average spread across a horse's
four alleles from 7.76 (founder) to 5.00 by generation 4 — the fastest collapse of every option
tested.

Two alternatives were tried and rejected before landing on §2 below:

- **Worst + best, 1 rung each.** Keeps variety high (spread barely moves, 7.76 → 9.30) but is the
  slowest climber tested — 7.4% of lines reach the champion bar by generation 4, worse than the
  original worst-only design. Spending a rung reinforcing the allele that was already best does
  little for the trait's overall value.
- **Worst (1 rung, always) + one allele picked at random from the other three, 1 rung.** A better
  balance — 12.6% at the bar by gen 4, spread 7.08 — but still slower than the original worst-only
  design, for no compensating variety win worth the loss.

## 2. The replacement rule

**Every ratchet event on a trait moves three rungs, distributed as: the worst allele, always, plus
two independent random draws.**

```
ratchetTrait(alleles, trait):
  worst, midA, midB, best = alleles[trait]   # sorted ascending, as today

  moves = [1, 0, 0, 0]                        # worst: guaranteed +1 rung
  repeat twice:
    target = uniformly pick one of {midA, midB, best}   # WITH replacement — same
    moves[target] += 1                                  # allele can be drawn both times
  apply moves, clamp each to window.ceilingRung, re-sort
```

The two draws are independent of each other and of the guaranteed worst move. `best` is a legal
target on either draw — nothing is excluded from the random pool. Concretely, from a horse whose
trait alleles are `16/24/28/42` (rung values 4/6/7/10 on the ladder): worst always goes `16 → 20`;
if the first draw lands on 28 it becomes `28 → 32`; if the second draw lands on 42 (a different
allele than the first) it becomes `42 → 46`. If both draws had landed on the same allele instead,
that allele would move two rungs and the other two non-worst alleles would be untouched that
generation. This is deliberate — some generations concentrate improvement on one locus, some spread
it, and which allele is "the one that's currently behind" keeps changing horse to horse and
generation to generation.

**This replaces `ratchetTrait`'s current body wholesale** (`docs/analysis/ability-lab.mjs`'s
`ratchetTrait`, and the equivalent to be written in `src/engines/ability/gene.ts` per §2.5/build
step 5). `applyRatchet`'s outer shape is unchanged: no-care picks one random eligible trait and runs
the rule above on it once; care runs the rule above on all three eligible traits. Which traits get
touched (§2.5's eligibility and care/no-care split) is untouched by this addendum — only what
happens *inside* a touched trait changes.

## 3. `ability_ratchet_rungs` is retired as a single scalar

§9.3 resolved `ability_ratchet_rungs` at 2 and left it live-tunable. That knob no longer describes
the mechanism — there is no longer one rung count to tune, there's a guaranteed move and a number of
random draws. Replace it with two config values, same story (`config.values`, `/admin/config`,
no-deploy retune):

- `ability_ratchet_worst_rungs` — default **1**. Rungs the guaranteed worst-allele move is worth.
- `ability_ratchet_random_draws` — default **2**. Number of independent, with-replacement draws
  from the non-worst alleles (including best), each worth 1 rung.

Total rungs per ratchet event is `ability_ratchet_worst_rungs + ability_ratchet_random_draws`, i.e.
**3** at the defaults — up from the old default's 2. The window clamp (§2.2) makes this safe
regardless of total: no horse can ever be pushed past its breed's ceiling no matter how the rungs
are distributed, so raising the total budget does not reopen the runaway failure mode §2.5 and §9.3
worried about. It does mean the programme numbers in the parent slice's §6.4 are stale — see §5
below.

## 4. Measured — comparison harness

Built as a standalone script in the same tradition as `ability-lab.mjs` and `breeding-lab.mjs`: own
PRNG (mulberry32, seeded), own copy of the model, no database access, nothing persisted. Quarter
Horse only (`ranges` per parent slice §4, ratchet-eligible: Speed, Trainability, Agility). Mare care
on throughout. 500 runs per proposal, low-band founding pair, 3 foals/generation, best-of-batch kept
and carried forward, 4 generations. "Champion bar" is the median best-eligible-trait score of 800
high-band QH founders (measured at 86.0). "Variety" is the average, across the three eligible
traits, of the standard deviation among a horse's own four alleles — a stand-in for "how much a
single horse's genetics still vary internally" rather than a measure of population spread.

**This script does not exist in the repo yet.** Recommend adding it as
`docs/analysis/ability-ratchet-lab.mjs`, a sibling to `ability-lab.mjs`, rather than a one-off —
the next retune of these two config values should be one command, not a rewritten harness.

| proposal | gen 4 median | % at/above champion bar, gen 4 | variety, gen 4 |
|---|---|---|---|
| worst only, 2 rungs (original §2.5) | 81.0 | 17.6% | 5.00 |
| worst + best, 1 rung each | 79.5 | 7.4% | 9.30 |
| worst (1) + 1 random of other three | 81.0 | 12.6% | 7.08 |
| **worst (1) + 2 random draws (this addendum)** | **83.0** | **27.2%** | **7.44** |

Full generation-by-generation for the adopted rule:

| gen | median | % at/above champion bar | variety |
|---|---|---|---|
| 0 (founding pair) | 74.0 | 0.0% | 7.76 |
| 1 | 73.0 | 1.2% | 9.43 |
| 2 | 77.0 | 4.2% | 8.87 |
| 3 | 80.0 | 13.0% | 8.22 |
| 4 | 83.0 | 27.2% | 7.44 |

The adopted rule dominates on both axes at once rather than trading one for the other: faster to
the champion bar than the original worst-only design (27.2% vs 17.6% of lines by gen 4) while
retaining more internal variety than it does (7.44 vs 5.00). It is not the single fastest option
tested (a wider sweep of guaranteed-rung / draw-count combinations was not run) and it is not the
single most varied (worst+best keeps more variety, at real cost to climb speed) — it is the best
point found on the tradeoff between the operator's two stated requirements: reliable, visible
progress inside 4–5 generations, and horses that don't converge on being the same animal in
different colors.

## 5. What else this touches

- **Parent slice §6.4's programme table is now stale.** It measured the original worst-only, 2-rung
  design. Re-run `programme` (or its replacement) after this addendum lands and before tuning
  anything else — the parent doc's own instruction in §6 ("re-run the lab before retuning... do not
  reason about them from first principles") applies here too.
- **§7 test 9** ("baseline ratchets exactly one, and the same foal seed picks the same one every
  time") still holds as written — determinism is about *which trait* is chosen under no-care, not
  about the internal worst/random-draw mechanics added here. Add a companion test: for a fixed seed,
  the two random draws inside one ratchet event are themselves deterministic (same seed → same two
  targets), since foal generation must stay reproducible for the existing test harness's sake.
- **§7 test 5** ("the ratchet never overshoots... no allele is ever moved past the ceiling") is
  unchanged in spirit but now needs to cover the random-draw case specifically: a foal whose eligible
  trait already has three alleles at ceiling and one not should still clamp correctly regardless of
  which two of the three non-worst alleles the draws happen to land on.
- **Build order (parent §5, step 5)** — `applyAbilityBaselineRatchet` / `applyAbilityCareRatchet` in
  `src/engines/ability/gene.ts` should implement §2 above in place of the parent slice's worst-only
  version. No other build step changes.
