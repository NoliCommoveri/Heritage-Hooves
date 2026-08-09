# Slice 0028 — Conformation rebuild: type genes, faults dominant, prenatal care

**This is the only conformation design document. Everything written before it about conformation
genetics has been deleted, because it was measured under rules that no longer apply and would send a
session the wrong way. If you find a reference to `conformation-breed-type.md`,
`conformation-founding-quality.md`, `quality-band-on-target.md`, `conformation-architecture.mjs`,
`population-sim.mjs`, `stable-timeline.mjs`, slice 0018 or slice 0019, it is a stale link — the
content that survived is in this file.**

Measured throughout by `docs/analysis/breeding-lab.mjs`. Every number below is that tool's output.
Re-run it after any change; §12 lists the commands.

**This needs a world reset.** Every living horse lacks a type-locus genotype and there is no honest
backfill (§11.1). The operator has been told. Grant new founding batches *after* the migrations land.

---

## 1. Why

Three defects in one engine, none of them tunable.

**A conformation trait is a count of twenty anonymous alleles × 5.** So every breed's population sits
on a binomial centred at 50, and a breed's target is an arbitrary point on that same scale the engine
knows nothing about. Measured: **26.5% of Arabians minted today have a Roman nose** (standard 8,
range seen 1–98), and **94.4% carry at least one trait more than 25 points off their own standard**.
Every breed has this; the Arabian just has it worst because its standard is the most distinctive.

**The genotype is unreadable by construction.** Twenty interchangeable alleles have no locus to be
homozygous *at*, so "carrier" has no meaning, nothing can be tested, and two horses that look
identical breed completely differently with no way to find out but raising foals. At one foal a mare
a year, a whole breeding career can pass without learning whether a pairing was bad or unlucky.

**The variance swamps the signal.** Two Quarter Horses each Outstanding on all five traits produce a
foal matching them on all five **0.9% of the time**. The spread of one foal around its parents is an
**SD of 10.6 points against an Outstanding window of ±5**. A *genetically perfect* Paso Fino reads
Outstanding on only 3.15 of 5 traits, because `conformation_noise_sd` is 6.

And the consequence the operator actually reported: **foals come out worse than their parents, every
generation, forever** — measured at **-3.3 points a generation, never turning positive**.

---

## 2. Decisions

Taken by the operator, 2026-08-07, in conversation. Treat as standing (CLAUDE.md §2).

| # | Decision |
|---|---|
| 1 | **Expression is faults-dominant**: a horse shows whichever of its two type alleles is *further* from its own breed standard. This replaces the averaging rule and the random-pull rule that briefly succeeded it. |
| 2 | **The visible number must always be a real allele the horse owns.** This is the constraint the whole design serves, and it is what forces §4.4's tiny modifier and noise. |
| 3 | **Mare prenatal care moves the foal's worst ALLELE**, not its worst trait. Explicitly chosen over the always-visible variant; §7.4 states the cost of that choice and how to soften it. |
| 4 | **Inbreeding depression comes off conformation expression.** |
| 5 | **Show noise stays at 5.** Uncertainty belongs in the ring, not in the horse. |
| 6 | Birth noise and the polygenic modifier are **negotiable and are being cut hard** (§4.4). |
| 7 | Founding band is **`low`**. |

**One recommendation still awaiting a word.** Decision 1 is a reversal of the random-pull decision
made earlier the same day. Everything measured below assumes faults-dominant; if it is rejected, §5's
results do not hold and the slice should stop.

**Ability traits (§10) are specified but NOT measured.** Measure before building that part.

---

## 3. The target state, in one paragraph

Each conformation trait gets **one new Mendelian locus with 13 graded alleles named for their own
value on the 1–99 scale** (2, 10, 18 … 98). A horse's shape is **the allele further from its breed's
standard** — faults dominant, quality recessive. The existing twenty-allele polygenic block survives
byte-identical, demoted to a ±1-point tie-breaker. Breed pools for the five loci are **derived from
`breeds.ideal_vector`**, never hand-written. Mare prenatal care, bought on a covering, moves one
allele of the foal one rung toward its breed standard.

The property that makes it a game: **a trait reading Outstanding is homozygous at the standard.
Always.** What a child sees and what a breeding programme accumulates become the same number.

---

## 4. Architecture

### 4.1 Five new loci

`NL`, `SA`, `BL`, `HS`, `HP` — one per conformation trait — appended to `LOCI`
(`src/engines/genetics/loci.ts`). They use the existing Mendelian machinery unchanged: `meiosis`,
`combine`, `sortAllelePair`, `getMendelianPair` and `drawAllele` are already allele-count-agnostic.

The one structural change: `Locus.alleles`, today `readonly [string, string]`, becomes
`readonly string[]`. `wildType` is already spelled out per locus, so the missing-locus rule keeps
working. `injection.ts` assumes biallelic — conformation loci are **not injectable** (the consignment
allowlist is colour/gait only), so that is an assertion plus a comment, not logic.

### 4.2 The ladder

```
2, 10, 18, 26, 34, 42, 50, 58, 66, 74, 82, 90, 98        (13 alleles, a rung every 8 points)
```

Eight points per rung is chosen against the label bands so **one rung off target is one word worse**:

| rungs off | points | traitScore | word |
|---|---|---|---|
| 0 | 0 | 100 | Outstanding |
| 1 | 8 | 84 | Good |
| 2 | 16 | 68 | Acceptable |
| 3 | 24 | 52 | Weak |
| 4+ | 32+ | ≤36 | Poor |

**Reach: an allele may never sit more than 24 points (3 rungs) from its breed's own standard.**
This, and nothing else, is the breed-type guarantee — it is what makes a 90-headed Arabian
impossible. Every other dial in this document is quality and can be slackened freely. **Do not touch
reach to tune quality.**

### 4.3 Expression: faults dominant

```
typeValue = the allele of the pair whose |value − breed target| is LARGER   (ties: either)
expressed = typeValue + (polygenicCount − 10) × conformation_modifier_step + noise
```

`geneticValue()` in `src/engines/conformation/model.ts` is the one function whose meaning changes,
and every screen already goes through it. **It needs the breed's target for this trait**, which it
does not take today — that is the one signature change with reach across the codebase.

**Why faults dominant.** It is the only rule under which the displayed number is *both* a real allele
(decision 2) *and* deterministic. From those two together: a horse can only look correct when it has
nothing worse to show, so **Outstanding ⟺ homozygous at standard**. See §5 for what that buys; it is
the whole slice.

A horse with two correct alleles for a trait is what this document calls **fixed**. Fixed traits
breed true to every foal, forever, and cannot be lost except by crossing to a horse showing worse.

### 4.4 The twenty-allele block, demoted

`horses.genotype.polygenic` keeps its exact shape, its exact inheritance (`inheritPolygenic`, not one
line changed) and **its exact RNG streams**. What changes is what a `'1'` is worth:

- `conformation_modifier_step` **5 → 0.10** (a range of ±1.0)
- `conformation_noise_sd` **6 → 0.5**

Measured with `bands`: at those two settings the word beneath a trait matches the genotype it should
name **100% of the time**. At the previously-proposed ±7.5 and SD 2 it is 89% — i.e. one trait in
nine displays a lie, which decision 2 forbids. The block survives as a tie-breaker between two horses
with identical type genes, which is all it was ever wanted for.

> **Trap.** `rollEnvironmentalNoise` draws one Normal(0, sd) per trait for **all fourteen traits**
> from the single `conformation_noise_sd`. Dropping it to 0.5 shrinks **ability** noise too, and
> ability decides discipline classes. Either accept it or split the key (`ability_noise_sd`, staying
> at 6) and give `drawNoise` one SD per trait category. **Not decided.**

### 4.5 Breed pools are derived, never written

For these five loci the founding pool is **computed from `breeds.ideal_vector` and the quality band**,
not stored in `breeds.founding_allele_pool`:

```
target rung        weight  conformation_concentration   (0.35 / 0.55 / 0.75 by band)
one rung away      weight  0.45 × the remainder, split both ways
two rungs away     weight  0.18 × the remainder
three rungs away   weight  0.06 × the remainder
beyond reach       zero
                   renormalise, truncating at the ends of the ladder
```

A rule rather than 40 hand-written pools, for one reason worth stating: **a hand-written pool can
drift from the breed's own standard, and that drift is the defect this slice exists to fix.** Retune
a breed target and its pool follows in the same migration with no way to forget.

Knowing exception to `pool.ts`'s "a pool must list every locus" rule — `parseAllelePool` must exempt
these five **explicitly**, so a missing colour locus still throws.

### 4.6 Breed targets move onto the ladder

Every target in `breeds.ideal_vector` is re-seeded to its nearest rung. **No target moves more than
4 points**, inside the tolerance `docs/breed-ideal-vectors.md` §4 claims for itself. Without it there
is a permanent snap-to-grid error nobody can ever breed away: a genetically perfect Paso Fino reads
Outstanding on 4.36 of 5 instead of 4.97.

`breed-ideal-vectors.md` §5's rule — keep targets off 50 — still applies and is unaffected.

### 4.7 The founding specialist, reframed

Slice 0019 gave every founding horse one conformation trait within ±1 allele of its breed's target.
That slice is deleted; **its promise survives and is expressed better**: one trait's type locus gets
**one allele at the breed's target rung, the other drawn from the pool as normal**.

The horse arrives carrying the correct gene — *"she carries the correct Arabian head"* — which is raw
material rather than a finished trait, and it guarantees a small barn is never short of the material
no matter how rare the pool makes it. Measured, the homozygous version hands over 1.34 of the 5-trait
endgame at mint and is too generous.

**Slice 0019's ability specialist is untouched** and still applies: one ability trait at potential
15/20 ±1, drawn from `SPECIALIZABLE` (every ability trait except `jump_scope`).

---

## 5. What it buys, measured

### 5.1 Breed type

| | mean \|expressed − target\| | share with a trait >25 points off |
|---|---|---|
| today | 12.2 – 20.8 | 44% – 94% |
| this slice | **5.3 – 5.5** | **0.1% – 0.5%** |

The Arabian head: dished 21.7% → **98.2%**, Roman 26.5% → **0.0%**, range 1–98 → **1–37**. A
Roman-nosed Arabian is not rare. It is impossible.

### 5.2 Two great horses cannot make a worse foal

Two unrelated horses both reading Outstanding on all five traits, bred together. All three expression
rules on the same bench, same seed, same tightened modifier and noise — like-for-like:

| | foal matches both parents on all five | mean traits on target | within-pairing SD |
|---|---|---|---|
| averaging | 25.1% | 3.88 of 5 | 4.0 pts |
| random pull | 18.0% | 3.58 of 5 | 4.7 pts |
| **faults dominant** | **100.0%** | **5.00 of 5** | **0.6 pts** |

Both parents are homozygous at the standard *by definition of looking that way*, so every foal is
too. This is the direct answer to the question that started the slice.

### 5.3 Selecting on looks stops being a dead end

A child with no test, no genotype knowledge and no prenatal care — Arabian, band `mid`:

| gen | traits on target (**= traits fixed**) | foal vs parents |
|---|---|---|
| founding | 1.95 | — |
| 3 | 2.80 | -0.4 |
| 5 | 3.39 | -0.2 |
| 8 | **4.08** | **-0.3** |

Under averaging the same child moved **1.33 → 1.41 over eight generations and no run ever produced a
finished horse.** That plateau was believed structural; it is an artifact of averaging. The residual
-0.2 to -0.4 against a `show_noise_sd` of 5 is a twentieth of the luck in one class — gone as a felt
problem.

### 5.4 With prenatal care

Band `low`, faults dominant, looks-only selection, care on every covering, worst-allele policy:

| gen | traits on target (**= fixed**) | foal vs parents |
|---|---|---|
| founding | 1.35 | — |
| 1 | 1.24 | **+1.3** |
| 3 | 2.63 | **+1.9** |
| **5** | **3.90** | **+1.5** |
| 8 | 4.89 | +0.2 |

**Positive in every generation.** Uniform across all eight breeds — gen 5 reads 3.73–3.85 everywhere,
so the band picker finally means one thing regardless of breed.

### 5.5 How long to a finished horse

7 mares, 3 studs, 300 runs, band `low`, no testing:

| | first horse correct on all five |
|---|---|
| no prenatal care | 10% by gen 7, **median never** (75% of lines fail in 12) |
| **care, worst allele** | 10% by gen 3, **median gen 5**, 90% by gen 7 |
| care, worst trait | median gen 4, 90% by gen 5 — too fast |

Those runs buy care on **every** covering, which is the ceiling not the expectation. **The price is
the pacing dial** and it is the first number to revisit if progress feels wrong. A generation is
`min_breeding_age_game_days` (1080 = three game years) plus gestation, so five generations is roughly
17–18 game years.

---

## 6. What a child does

Nothing on the horse page changes shape. The meter still reads `18`, still says *dished*, and the
Conformation card still says **Outstanding**. Four things are added.

**A line under the meter naming the standard.** *"Head profile 18 — a little long for an Arabian
(standard 10)."*

**A conformation test**, alongside the colour and health panels that already exist, returning the two
numbers: *"This horse carries a **10** and an **18**."* The visible number is already one of them —
the test buys the **other**, which is the hidden better allele.

**An exact foal forecast on the breeding preview.** A 2×2 Punnett over known alleles is exact:

> **Head profile.** Star shows 18 and carries a 10. Comet shows 10, so he is 10 and 10.
> Every foal gets a 10 from Comet. Half get a 10 from Star as well — those foals are **exactly right
> and will pass it on**. The other half show 18.

**A "breeds true" mark** on any fixed trait. Under this design it is free — it is the same set as the
traits reading Outstanding — but it must be *named as permanence*, because it is the only measure of
progress that cannot fall.

The whole loop is arithmetic a nine-year-old can do: *the horse shows its worse gene; find a mate
whose worse gene is right.*

---

## 7. Mare prenatal care

### 7.1 The mechanic

Bought on a **covering**, before the foal exists. It moves **one allele of the foal one rung toward
the foal's own breed standard** — never away, never past it. The mare's genotype is untouched; one
allele in one foal moved once, at the moment that foal was formed.

Which allele: **the one furthest from its breed's standard, across all five traits** (decision 3).

### 7.2 Why it hangs off the pregnancy

- `pregnancies` already exists, already carries `rng_seed`, and already snapshots its own gestation
  length (CLAUDE.md §5.5). One more snapshotted column is the whole storage cost.
- The decision is committed **before the foal exists**, so it can never be an undo on a bad roll.
- It is **capped at one per foal by construction** — no lifetime counter, no way to stack.
- Toward-standard-only means **breed type strictly improves and cannot erode**, and an NPC stable
  that never buys it never moves. This is what makes it safe where a random walk was not.
- It is directed and visible, so the breeding preview's Punnett square stays exact.

### 7.3 It is the escape hatch for an allele nobody owns

The finding that makes this more than a grind. Played by hand in the bench: a herd's best horse
reached 4 of 5 — shoulder, back, hock and head all fixed — and stuck at neck `58/82` against a
standard of 74. **Neither allele is correct, and after three generations no horse in the line owned a
74.** Mendelian inheritance shuffles alleles; it never invents one. That line plateaus forever.

Two coverings with prenatal care and it does not: neck walked **58 → 66 → 74**, and the resulting
foals came out **5 of 5, scores 98.4–99.6**.

**This is the only mechanism in the design that introduces a correct allele into a closed herd.** The
consignment dealer is the other route and costs money a child may not have.

### 7.4 The cost of the worst-allele choice, and how to soften it

Under faults-dominant, a foal that inherits **the same bad allele from both parents** has one copy
improved and goes on showing the other. **Roughly half of purchases will not change the visible
number.** Demonstrated on one real covering: two of four foals moved visibly (neck 58 → 67, score
91.9 → 96.6) and two did not.

The operator chose this knowingly over the always-visible variant, which finishes a line a generation
and a half faster. **Two things must ship with it so it never reads as a wasted purchase:**

1. **Word the result as a gene, not a look.** *"Prenatal care improved one of Fern's two neck genes —
   she now carries a 66 alongside her 58."* Never *"your foal is better"*, which is sometimes false.
2. **The conformation test shows it**, so a child who wants proof can buy proof.

### 7.5 Open

Cost, and whether the player picks the trait or the mechanic takes the worst one (measured on
automatic — the operator's own wording, and much simpler to explain). **Prenatal care cannot fail.**
The cost is the price, not a die roll.

---

## 8. Inbreeding depression comes off conformation

**Required. Nothing else in this slice works with it in place.**

COI multiplies `realization()`, which pulls expression toward 50. Two consequences:

**It punishes the child who plays best.** A herd that reaches a genetically perfect Arabian reads
*worse* than it did five generations earlier — traits on target 3.76 at gen 3 against 3.14 at gen 8,
with the genes at a flawless 5.00 of 5. The further a breed's standard sits from 50 the more it
costs, so it is worst for exactly the most distinctive breeds.

**It breaks decision 2.** With depression live, a horse's displayed value is its allele pulled some
distance toward 50 — no longer any allele the horse owns. The tell is that traits-on-target and
traits-fixed stop agreeing (measured 3.46 vs 3.50).

Move it onto **fitness**, where it belongs and stays a real cost. Absorbed from the deleted slice
0018, which specified this in detail:

- **`inbreeding_depression_factor` → 0 for conformation expression.** Note
  `migrations/0031_config_conformation.sql`'s own warning: the factor is read fresh on every page
  view, so **the moment it changes, every inbred horse in the game is re-scored at once.** After a
  world reset that is nobody, but if this ever ships without one the operator needs wording ready.
- **`inbreeding_fertility_penalty`** (currently 0.5, in `conceptionChance`): raise it.
- **Foal viability, new** — a COI-scaled chance a pregnancy does not produce a live foal.
  `docs/horse-game-overview.md` §2e's homozygous-frame wording is the precedent for presenting a
  loss gently; reuse it rather than writing a second vocabulary for the same event.
- **Lifespan, new** — a COI term in `rollLifespanGameDays` (`src/engines/ageing/lifespan.ts`).
  Lifespan is rolled once at birth and snapshotted (CLAUDE.md §5.5), so this reaches only horses born
  after it ships and cannot retroactively kill anything. Say so on the admin screen.
- **Soundness** is already done — slice 0020's incident engine reads the three robustness traits for
  four of its twelve conditions, which was slice 0018's Part A.3.

**Do not ship the conformation half without the fitness half.** On its own it makes inbreeding
strictly free, which is worse than today.

Slice 0018's Part B (a paid zygosity test, a progeny consistency record) is **obsolete** and was not
carried across: under faults-dominant, zygosity is legible for free — Outstanding *means* homozygous,
and the conformation test names the hidden allele directly.

> **Trap, and it is a genuine one.** *Do not* re-anchor `realization()` from 50 onto the breed target
> instead. Inbreeding depression is a multiplier on realization, so anchoring on the target makes an
> **inbred horse score better**; and anchoring on 50 is what makes a young horse of an extreme breed
> read closer to the population mean and mature into its type, which is both correct and the existing
> "you cannot fully judge a foal" mechanic. Leave `realization()` and `anchorFor()` alone.

---

## 9. Build order

Each step is small; the order matters because later steps read earlier ones.

1. `Locus.alleles` → `readonly string[]`; five conformation loci appended to `LOCI`. Assert
   conformation loci are not injectable in `injection.ts`.
2. **`src/engines/conformation/typeGene.ts`** — new pure module: the ladder, `rungValue`,
   `nearestRung`, `typeValueFor(pair, target)` (the faults-dominant pick), `poolForTarget(targetRung,
   concentration)`. Everything imports it; nothing restates it.
3. `geneticValue()` in `model.ts` — reads the type locus plus the demoted modifier. **Takes the
   breed's target now.** Thread it through `conformationValues` and every caller.
4. `generateCandidate()` — draw the five type pairs from the derived pool; reframe the conformation
   specialist per §4.7. **The polygenic loop is untouched and still draws its exact twenty bits per
   trait**, so every existing RNG stream stays where it is (this is what test 6 proves).
5. `parseAllelePool()` — exempt the five explicitly.
6. Migrations (§10 below).
7. Prenatal care: a snapshot column on `pregnancies`, a purchase on the covering flow, and the
   allele move applied where the foal's genotype is built. One turn and `prenatal_care_cost`.
8. The conformation test on `/horses/:id/test`, reusing `horse_knowledge.subject_code = 'locus:NL'`
   exactly as colour does, in its own `<details>` group.
9. `inferFromPhenotype` — under faults dominant the shown value **is** one allele exactly, so
   inference is: one allele known, the other is anything at least as close to the standard. One
   sentence, not a table.
10. `foalPrediction.ts` — **replaced by something much shorter**. The Poisson-binomial convolution
    goes; a 2×2 Punnett over known alleles crossed with the ±1 modifier is exact. Must read
    **Unknown** for an untested parent, exactly as today (slice 0025's rule).
11. `src/render/admin.ts` — both band pickers say `"{band} ({n}% chance per allele)"`, which becomes
    untrue. Read `"{band} — about {n} of 5 traits right for the breed"`.
12. Everything that mints a horse (`src/db/founding.ts`, `npc.ts`, `consignment.ts`) passes the
    breed's ideal vector. `consignment.ts`'s hardcoded `cfg.quality_bands.mid ?? 0.5` becomes a real
    `consignment_quality_band` key.
13. The admin create-horse form needs a **select** rather than radios for a 13-allele locus. It stays
    a neutral control (slice 0005 §6.6): a hand-created horse defaults to the middle rung on all five.

### Migrations

Next free is `0176`.

- **0176** — `breeds.ideal_vector` targets snapped to the ladder, all eight breeds, five traits.
- **0177** — `quality_bands` reshaped to carry two numbers per band: `conformation_concentration`
  (0.35 / 0.55 / 0.75) and `ability_one_chance` (0.42 / 0.50 / 0.58, **today's values, unchanged**,
  which is what makes this fix verifiable).
- **0178** — `conformation_modifier_step` → 0.10, `conformation_noise_sd` → 0.5,
  `conformation_test_cost`, `prenatal_care_cost`.
- **0179** — `founding_quality_band` → `low`, new `consignment_quality_band` → `low`.
- **0180** — `import_offers.conformation_concentration`, snapshot column (CLAUDE.md §5.5).
- **0181** — `pregnancies.prenatal_care` snapshot column.
- **0182** — `inbreeding_depression_factor` → 0 for conformation; fitness effects per §8.

Each registered in `src/db/migrations.ts` (CLAUDE.md §8).

---

## 10. Ability traits are breed-blind too — SPECIFIED, NOT MEASURED

Operator, 2026-08-07: *"a Friesian with a speed of 100 is ridiculous."*

Correct, and it is the same defect: ability rides on twenty anonymous alleles centred at 50 for every
breed, and `breeds.ability_bias` shifts that centre by only ±0.06 per allele — enough to tilt a
class, nowhere near enough to make a speed of 100 impossible for a draught breed.

The obvious answer is the same architecture with one difference: **an ability trait has no
intermediate target, only a ceiling.** A breed gets a per-trait *range* on the ladder rather than a
point, and reach is one-sided.

**Do not build this from the paragraph above.** It is a sketch. Measure it in the bench first — in
particular whether a one-sided pool leaves discipline classes competitive across breeds, which is the
only place different breeds meet, and whether `breeds.discipline_aptitudes` (a live multiplier on the
final score) should survive alongside it or be replaced by it.

---

## 11. Costs, stated plainly

**11.1 It needs a world reset.** Every living horse has no type-locus genotype and the missing-locus
rule would read them all as the middle rung — every horse in the game identical and off-type. A
backfill deriving each horse's pair from its current expressed value was considered and does not
work: today's values are centred on 50, not on breed targets, so every Arabian would be permanently
Poor-headed and every Friesian Poor-necked. **Grant the new founding batches after the migrations.**

**11.2 Scores compress upward.** A field of on-type horses is a closer field, so `show_noise_sd` (5)
decides a larger share of classes. That is the dial to reach for if it grates, and the show barn's
rank plan is what makes a Champion field genuinely harder than a Novice one.

**11.3 It is a real slice**, not a patch: thirteen steps, seven migrations, a new testable gene
family. It deletes more than it adds in two places — `foalPrediction.ts` gets substantially shorter,
and three fix documents and three analysis scripts have already gone.

---

## 12. Tests

1. Every breed's snapped target sits **exactly on a rung** — read off the migration on disk, not
   hand-copied, the way `test/showing/breed-aptitude.test.ts` already does.
2. A generated horse of every breed is within 3 rungs of its own target on every conformation trait,
   at every band. **This is the test that would have caught the original defect.**
3. The band is **monotonic per breed and per trait** — asserted per trait, never on the average,
   since averaging is exactly what hid the original bug.
4. `typeValueFor` returns the allele further from the target; on two identical alleles, that allele.
5. **A trait reading Outstanding is homozygous at the standard** — over many seeds, all eight breeds.
   This is §4.3's central claim and the one a regression would silently break.
6. The same seed produces the **same ability traits, the same age, the same colour and disease
   genotype** before and after. Proves the polygenic stream discipline held (step 4).
7. Ability traits are unaffected by `conformation_concentration` at any value.
8. Two homozygous-identical parents produce a foal with the identical type pair, every time.
9. Prenatal care never moves an allele away from the standard, and never past it.
10. Prenatal care on a foal already correct on all five traits is refused, not silently wasted.
11. `foalPrediction` reads Unknown when either parent's type genes are untested by this viewer.
12. A breed with no `ideal_vector` still generates (middle rung) and is not judged.
13. A pending `import_offers` row minted before the migration generates against the old behaviour.

---

## 13. Running the bench

```
node docs/analysis/breeding-lab.mjs new --breed AR --horses 10 --band low \
     --expression worst --modifier-step 0.10 --noise-sd 0.5 --inbreeding 0
node docs/analysis/breeding-lab.mjs list
node docs/analysis/breeding-lab.mjs show 1 2 3          # player view, then the arithmetic
node docs/analysis/breeding-lab.mjs predict 1 to 8      # the exact foal distribution
node docs/analysis/breeding-lab.mjs breed 1 to 8 --foals 4 --prenatal 1 --coax-policy worst

node docs/analysis/breeding-lab.mjs sweep --breed all --band low --expression worst
node docs/analysis/breeding-lab.mjs dynasty --breed AR --band low --rounds 12 --mares 7 --studs 3 \
     --expression worst --modifier-step 0.10 --noise-sd 0.5 --inbreeding 0 --coax 1 --coax-policy worst
node docs/analysis/breeding-lab.mjs bands --breed AR --expression worst
```

`dynasty`'s **`gain`** column is the question this slice exists to answer: what a mating bought over
the two horses that went into it. Under `--expression worst` the **`on target` and `FIXED` columns
must be identical** — if they ever diverge, something is pulling expression off the allele value, and
that something is almost certainly inbreeding depression.

The bench is an analysis tool: its own PRNG, its own copy of the game's constants, **and that copy
can drift**. It reads and writes nothing in the game or its database.
