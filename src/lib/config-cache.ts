// Reads the single config row and caches it in module scope for 60 seconds.
//
// Worker isolates do not share memory, so clearing this cache after a write clears it in one
// isolate only - a config change can take up to a minute to appear everywhere. That is fine for
// tuning numbers and would not be fine for anything a request depends on being current; nothing
// in this slice does. The `version` column exists so a later slice can switch to checking the
// version on each request if the delay becomes annoying - do not build that now.

import type { Env } from '../types';
import { nowUtcSeconds } from './time';
import type { FeedLevelsConfig } from '../engines/care/modifier';
import type { PatternPenetrance } from '../engines/genetics/expression';
import type { ShowRank } from '../engines/showing/eligibility';
import type { AbilityPairSpec } from '../engines/ability/gene';
import type { TrainingTracksConfig } from '../engines/training/factor';

export interface ConfigValues {
  display_timezone: string;
  game_days_per_tick: number;
  game_days_per_year: number;
  max_stables_per_account: number;
  starting_stable_capacity: number;
  starting_balance: number;
  min_password_length: number;
  min_breeding_age_game_days: number;
  mare_recovery_game_days: number;
  /** Slice 0026 §1.1. The turn-and-money price of gelding a stallion. */
  gelding_cost: number;
  /** Slice 0026 §1.3. How long a freshly gelded horse is unavailable for showing - checked against
   * gameDay - horses.gelded_game_day. */
  gelding_recovery_game_days: number;
  coi_warn_threshold: number;
  /** Ticks, not game days - slice 0003 §2: a real 21-day cycle aliases badly against a 10-day tick. */
  estrous_cycle_ticks: number;
  estrus_ticks: number;
  breeding_season_start_game_day: number;
  breeding_season_length_game_days: number;
  conception_base: number;
  conception_min: number;
  conception_max: number;
  /** [age_years, factor] pairs, linearly interpolated, flat outside the ends. */
  mare_fertility_age_knots: [number, number][];
  stallion_fertility_age_knots: [number, number][];
  fertility_gene_min: number;
  fertility_gene_max: number;
  inbreeding_fertility_penalty: number;
  gestation_days_mean: number;
  gestation_days_sd: number;
  twin_double_ovulation_rate: number;
  twin_both_continue_rate: number;
  /** Slice 0028 §2.7, migration 0183. Mare prenatal care: charged on the covering the moment a
   * player commits (before the foal exists), plus one turn (ACTION_COSTS.prenatal_care). Live - a
   * price change affects the next covering only; pregnancies.prenatal_care snapshots whether THIS
   * pregnancy bought it, same as gestation_days_mean/sd are read live but the roll is snapshotted. */
  prenatal_care_cost: number;
  /** Slice 0028 §2.8, migration 0184. The share of NPC coverings that buy mare prenatal care -
   * charged to the stable's own real balance like any other cost (deliberately not special-cased),
   * so a stable that stops earning stops buying it. Neither this nor npc_tested_share below raises
   * the NPC ceiling (activeNpcCeilingRow) - they only stop an NPC line going stale BELOW it. */
  npc_prenatal_care_chance: number;
  /** Slice 0028 §2.8, migration 0184. Roughly this share of an NPC stable's horses are treated as
   * conformation-panel-tested for mate-selection/market-ranking purposes (expressedFor,
   * src/db/npcBreeding.ts) - which half is derived deterministically from the horse's own rng_seed
   * against the stable's, never drawn per decision, so a stable's opinion of one of its own horses
   * never flickers between two ticks. */
  npc_tested_share: number;
  /** Slice 0005 §2.3/§4: a founding batch's shape and the age range its candidates arrive in. */
  founding_mare_candidates: number;
  founding_mare_claims: number;
  founding_stallion_candidates: number;
  founding_stallion_claims: number;
  /** The band name a fresh founding batch mints at by default - see quality_bands below. Migration
   * 0181: 'low', not 'mid' (slice 0028 §2.6: "Founding stock mints at band low"). */
  founding_quality_band: string;
  /** Slice 0028 §2.5, migration 0178: band name -> a fixed profile of type-gene pair-specs (§2.5's
   * "dealt, not drawn") plus the ability-only polygenic chance (renamed from a single shared
   * polygenic_one_chance - see generate.ts's own abilityOneChance comment for why the split was
   * forced rather than cosmetic). `pairs` is read by typeGene.ts's dealForBand; do not widen a
   * bucket index past 3 (alleleBuckets().length - 1) without re-checking REACH_RUNGS.
   *
   * `ability_specs` (slice 0029 §2.4, migration 0190) is the ability counterpart of `pairs` - five
   * four-bucket-index specs, read by src/engines/ability/gene.ts's dealAbilityForBand. A bucket
   * index here is NOT the same scale as a conformation bucket index (ability buckets are three rungs
   * wide and truncated at the breed's own window height, not REACH_RUNGS) - do not widen past 3
   * without re-checking abilityAlleleBuckets. */
  quality_bands: Record<string, { pairs: [number, number][]; ability_one_chance: number; ability_specs: AbilityPairSpec[] }>;
  /** Migration 0181: the consignment dealer's own band, split off founding_quality_band so the two
   * can be retuned independently - 'mid' (§2.6: "the consignment dealer's... working band"). Amendment
   * 0017a §5.8 had the dealer read quality_bands.mid directly by a hardcoded literal; this replaces
   * that literal with a real key. */
  consignment_quality_band: string;
  founding_age_min_game_days: number;
  founding_age_max_game_days: number;
  /** 0 means never (slice 0005 §6.2) - no tick stage sweeps offers yet; checked at claim time only. */
  founding_offer_expiry_game_days: number;
  /** Slice 0006 §4.2, narrowed to CONFORMATION traits only by slice 0028 §4 rule 6 (migration 0179) -
   * ability traits read ability_noise_sd below instead. Read only at birth/candidate-generation; the
   * realised roll is then snapshotted onto horses.environmental_noise, so changing this never moves
   * a horse already alive. */
  conformation_noise_sd: number;
  /** Slice 0028 §4 rule 6, migration 0179: ability traits' own noise SD, split off
   * conformation_noise_sd so dropping the conformation number (6 -> 0.5) does not silently tighten
   * every discipline class's noise too. Moved from 6 to 1 by slice 0029 §3/migration 0191 - birth
   * noise was ~40% of all ability variance, rolled once, permanent and invisible; show_noise_sd (5)
   * already supplies day-to-day drama at the point it belongs, applied after the window clamp. */
  ability_noise_sd: number;
  /** Slice 0028 §2.3, migration 0179: the +/-1.0-range modifier step multiplied against a
   * conformation trait's (potential - 10) polygenic count. Structural in spirit (moving it changes
   * what "the tie-breaker" means) but kept live, like every other conformation number here, so the
   * operator can retune it from /admin/config with no deploy. */
  conformation_modifier_step: number;
  /** Slice 0029 §2.3, migration 0191: the ability counterpart of conformation_modifier_step - the
   * demoted 20-bit polygenic block's weight in abilityGeneticValue's tie-breaker. A separate key, not
   * a reuse, so the two can be retuned independently. */
  ability_modifier_step: number;
  /** Slice 0029 §2.5, migration 0191, ratchet rule replaced by the addendum "the ratchet's
   * allele-selection rule" (2026-08-08): rungs the guaranteed worst-allele move is worth on a
   * ratchet-eligible ability trait. Read by src/engines/ability/gene.ts's
   * applyAbilityBaselineRatchet/applyAbilityCareRatchet. */
  ability_ratchet_worst_rungs: number;
  /** The addendum's second half: the number of independent, with-replacement 1-rung draws from an
   * ability trait's non-worst three alleles (including best), added on top of the guaranteed worst
   * move above. Total rungs per ratchet event is worst_rungs + random_draws. Retires the single
   * ability_ratchet_rungs scalar §9.3 of the parent slice resolved at 2 - that number was never
   * seeded (this slice was "specified, not built" when the addendum landed), so there is no old key
   * to migrate away from. */
  ability_ratchet_random_draws: number;
  /** Slice 0028 §5 step 10, migration 0179. The conformation panel's price - one panel per horse
   * (§9 open question 2, decided: priced low on purpose, see §3.4/§3.5's "the market pays +2
   * generations if a child tests"). Read live, at the point of purchase, same as genotype_test_cost. */
  conformation_test_cost: number;
  /** Slice 0006 §4.3. Ability-only now (slice 0028 §2.4: conformation is no longer realized by age
   * at all - conformationValues stopped calling realization()). Kept as a live config key rather than
   * renamed, since renaming a config key is a migration for no behavioural gain (§2.4's own note). */
  conformation_maturity_years: number;
  conformation_realization_at_birth: number;
  /** Live - see CLAUDE.md's conformation entry: changing this re-scores every already-inbred horse
   * in the game at once. */
  inbreeding_depression_factor: number;
  /** Slice 0008 §2.1/§5.8. Shows are scheduled in game days, not ticks, so the calendar survives a
   * change to how often the tick fires (CLAUDE.md §5.3). Live - changes when the *next* show is
   * created, never one already scheduled. */
  show_interval_game_days: number;
  /** How far ahead of the current game day a show is created and opens for entries. Live. */
  show_entry_window_game_days: number;
  /** Slice 0008 §4.5. Snapshotted onto show_classes at creation (CLAUDE.md §5.5). */
  show_noise_sd: number;
  /** Slice 0026 §1.4. Live, NOT snapshotted onto a class (unlike show_noise_sd above) - a gelding's
   * negative show noise is multiplied by this; positive noise and non-geldings are untouched. See
   * geldingAdjustedNoise, src/engines/showing/noise.ts. */
  show_gelding_noise_relief: number;
  /** Slice 0008 §4.4. Snapshotted onto show_classes at creation. */
  show_ideal_falloff: number;
  /** Slice 0008 §6.2. Snapshotted onto show_classes at creation - the tick tops a class's field up
   * to this many entries with show-barn horses. */
  show_target_field_size: number;
  /** Slice 0008 §5.4. Snapshotted onto show_classes at creation - the stand-in for the action
   * budget that does not exist yet. */
  show_max_entries_per_stable: number;
  /** Slice 0008 §5.4. Snapshotted onto show_classes at creation - the same number
   * min_breeding_age_game_days already uses (three game years). */
  show_conformation_min_age_game_days: number;
  /** Slice 0026 stage 4 §4.3. Live - read whenever the show barn is topped up (the tick's auto
   * top-up stage, or the admin "Restock show barn to plan" button). A real array, embedded with
   * json() the same way quality_bands/market_rank_factors are, not a double-encoded string -
   * replaces the old single npc_show_barn_quality_band (slice 0008), since the barn now seeds three
   * ranks per breed rather than minting one flat band. Target size per breed is the sum of every
   * entry's count (10 today: 2 novice + 4 open + 4 champion). */
  npc_show_barn_rank_plan: { rank: ShowRank; count: number; band: string }[];
  npc_show_barn_size: number;
  /** Slice 0026 stage 4 §4.6. Read only at mint, for the show barn's own horses - a wider spread
   * than founding_age_min/max_game_days so its turnover is continuous rather than arriving as a
   * wave. */
  npc_show_barn_age_min_game_days: number;
  npc_show_barn_age_max_game_days: number;
  /** Slice 0009 §2.2/§4.3/§4.7. Live - read fresh by the tick's upkeep stage every time it runs. */
  upkeep_per_horse_per_game_day: number;
  /** Slice 0009 §4.4. JSON array, index 0 = first place. Snapshotted onto show_classes at creation
   * (CLAUDE.md §5.5) - changing this only affects classes created afterwards. */
  show_prize_schedule: number[];
  /** Slice 0009 Part B §5.5. Live - independent of world.tick_times_local on purpose (CLAUDE.md
   * §6a): changing the tick schedule must never silently change how much play a day contains. */
  actions_per_tick: number;
  /** Slice 0009 Part B §6.4. One number for both read and unread events - a notice board, not an
   * archive. Live - read fresh by the tick's event-retention stage every time it runs. */
  events_retention_game_days: number;
  /** Slice 0010 §5.4. Live - read fresh at the point of purchase; a price change affects the next
   * test, never re-prices a receipt already written. */
  genotype_test_cost: number;
  genotype_panel_cost: number;
  /** Slice 0010 §2.2/§5.4. Read once, at birth, and snapshotted onto horse_conditions.terminal_game_day
   * (CLAUDE.md §5.5) - retuning this never moves the death date of a foal already born. */
  lethal_foal_death_game_days: number;
  /** Slice 0011 §4.2/§5.3. Read once, at creation, and snapshotted onto horses.natural_death_game_day
   * (CLAUDE.md §5.5) - retuning any of these four never moves the death date of a horse already alive. */
  lifespan_mean_game_days: number;
  lifespan_sd_game_days: number;
  lifespan_min_game_days: number;
  lifespan_max_game_days: number;
  /** Slice 0011 §4.3/§4.4. Live - read fresh on every page view (ageState). Changing this only
   * changes who currently reads as failing and when the notice next fires; it moves no death date. */
  frailty_window_game_days: number;
  /** Slice 0011 §4.3/§4.4. Live - a plain fact about a horse's age, not a prediction. */
  veteran_age_game_days: number;
  /** Slice 0011 §8.1. Live - how long a dead or removed horse stays in the barn list before
   * dropping to /stables/:id/past only. */
  barn_shows_ended_game_days: number;
  /** Slice 0012 §6.6/§13.1. Live - how many discipline classes a show carries, alongside its
   * breed-conformation classes. Read fresh at show-creation time; disciplines.enabled and this cap
   * are the two levers for keeping seven-class shows from outrunning the action budget. */
  show_discipline_classes_per_show: number;
  /** Slice 0013 §4.2/§4.3. Live. Care timers do not run below this age - a horse's care_start_game_day
   * is born_game_day + this value, so a foal reads as "not yet" rather than overdue. */
  care_start_age_game_days: number;
  /** Slice 0013 §4.1/§4.3. Live - retuning any of these only changes the modifier computed on the
   * next read, never a horse's own stored dates. */
  farrier_interval_game_days: number;
  farrier_overdue_game_days: number;
  farrier_bonus: number;
  farrier_penalty: number;
  /** Read live, at the moment a call is made - a price change affects the next visit, never
   * re-prices a call already paid for. */
  farrier_cost: number;
  vet_wellness_interval_game_days: number;
  vet_wellness_overdue_game_days: number;
  vet_wellness_bonus: number;
  vet_wellness_penalty: number;
  vet_wellness_cost: number;
  /** Slice 0013 §2.5/§4.3. One JSON object so a level can be retuned or a fourth added without a
   * code change - see src/engines/care/modifier.ts's FeedLevelsConfig. */
  feed_levels: FeedLevelsConfig;
  /** The location flag (migrations/0074), not slice 0013. What a pastured horse's board is
   * multiplied by - 0 means a horse at grass costs nothing to keep. A multiplier rather than a
   * hardcoded skip so board can be made to cost something again from /admin/config, no deploy. */
  pasture_upkeep_multiplier: number;
  /** How long a horse coming in from pasture is "settling in" before it can be bred or shown. The
   * number that stops free pasture being free storage - see src/engines/care/location.ts. */
  pasture_settle_game_days: number;
  /** Slice 0013 §2.4. The clamp - not the components - is what guarantees the ±5% band. */
  care_modifier_min: number;
  care_modifier_max: number;
  /** Slice 0014 §4.1. Live - read fresh on every scoring run and every page view; nothing here is
   * snapshotted onto a horse. What is snapshotted is the modifier a judged entry actually scored
   * with (show_entries.age_modifier_applied). */
  age_decline_start_game_days: number;
  age_decline_floor_game_days: number;
  age_modifier_floor: number;
  /** Slice 0014 §5. The Part B management-plan tunables - a manageable-and-unmanaged condition's
   * penalty, a plan's cost, and how long a plan lasts before it must be renewed. */
  unmanaged_condition_penalty: number;
  condition_management_cost: number;
  condition_management_interval_game_days: number;
  /** Slice 0014 §2.8: the fixed draw chance for ROBUSTNESS_TRAITS in founding generation,
   * regardless of quality band - see src/engines/founding/generate.ts. */
  robustness_one_chance: number;
  /** Slice 0016 §4.2. Display only - the barn list's Foals tab. Nothing in breeding, showing, care
   * or ageing may read this; each of those already has its own age threshold. */
  foal_max_age_game_days: number;
  /** Slice 0016 §5.1/§10.2. How many judged shows /shows lists after the class-type/breed filter. */
  shows_recent_count: number;
  /** Slice 0016 §9.3/§9.4. Real seconds, not game days - a deliberate, named exception to CLAUDE.md
   * §5.3 (see the comparison site in src/lib/pin.ts's caller). */
  pin_max_attempts: number;
  pin_lockout_window_seconds: number;
  /** Slice 0016 §9.5. How long one admin-door unlock lasts, in real seconds. */
  admin_pin_grace_seconds: number;
  /** Slice 0017 §5.4. What the seller loses out of the proceeds of a completed sale, as a percent -
   * applied as Math.floor(price * pct / 100), integer arithmetic, never a float multiply. Live: a
   * rate change never re-prices a sale already written (listings.commission_paid snapshots it). */
  market_commission_percent: number;
  /** **Snapshotted** onto listings.expires_game_day at listing time (CLAUDE.md §5.5) - retuning
   * this must never move the expiry of a listing already posted. */
  market_listing_game_days: number;
  /** Live. A typo guard on the asking price, not a balance lever. */
  market_max_price: number;
  /** Live. Overview §10f's global price multiplier - the one lever that moves every guide value at
   * once, because the first pricing model will be wrong. Multiplies the appraisal only; it never
   * touches an asking price a player typed. */
  market_price_multiplier: number;
  /** Slice 0017 §4.3's appraisal coefficients. All live - read fresh every time a guide value is
   * computed, and nothing here is ever snapshotted onto a horse. What is snapshotted is the guide
   * value a listing was actually posted with (listings.guide_value). */
  market_base_value: number;
  market_quality_weight: number;
  market_foal_value_factor: number;
  /** Applied on horses.frailty_notice_game_day - the announced Failing notice - never on the rolled
   * lifespan, which the appraisal must never read in any form (slice 0017 §4.2). */
  market_failing_factor: number;
  market_clear_premium: number;
  market_clear_premium_cap: number;
  market_carrier_factor: number;
  market_affected_factor: number;
  market_win_bonus: number;
  market_place_bonus: number;
  market_record_cap: number;
  market_min_value: number;
  /** Slice 0017 §11 (Part B). Live. An NPC stable lists surplus once its free stalls drop below
   * this many; how many personality/spread/asking-price all come from npc_policy, not here (§11's
   * "a property of the personality, not a game-wide tunable"). */
  npc_market_capacity_buffer: number;
  /** Live. Caps how many horses one NPC stable lists in a single tick, so a sudden overflow (a
   * batch of foals all reaching capacity at once) doesn't dump the whole barn on the market. */
  npc_market_max_listings_per_tick: number;
  /** Amendment 0017a §4.7. Expressed colour name -> multiplier, live, read fresh every appraisal.
   * §8's risk: keep the whole range modest next to market_quality_weight (4.0), or breeding for
   * colour starts to out-compete breeding for conformation. */
  market_visible_colour_factors: Record<string, number>;
  market_carried_allele_premium: number;
  market_carried_allele_cap: number;
  /** Slice 0021 §6.4. One flat multiplier applied once when a horse shows any pattern at all
   * (tobiano, frame, splash, sabino, appaloosa) - never stacked per pattern, so a maximally-marked
   * horse can't out-earn a well-bred one just by carrying more patterns. */
  market_pattern_factor: number;
  /** Slice 0026 §1.5. Applied when sex = 'gelding', otherwise 1 - an intact stallion who also shows
   * is premium, a gelding that has never shown is cheapest, and the two compound. */
  market_gelding_factor: number;
  /** Slice 0026 §1.5. Keyed by the horse's own highest rank held across every horse_class_ranks
   * row - a horse with no row reads 'novice'. */
  market_rank_factors: Record<ShowRank, number>;
  /** Amendment 0017a §5.8. The consignment dealer's own tunables - all live, all guesses. No
   * consignment_age_min/max_game_days key: runConsignments reuses founding_age_min/max_game_days
   * directly rather than a second, easy-to-drift copy of the same two numbers (§5.3). */
  consignment_cadence_game_days: number;
  /** Snapshotted onto listings.expires_game_day at listing time (CLAUDE.md §5.5) - retuning this
   * must never move a standing consignment listing's expiry. */
  consignment_listing_game_days: number;
  /** How many horses of EACH breed currently in play (src/db/breeds.ts's getBreedsInPlay) the
   * dealer mints per batch - e.g. 2 means two per breed, not two total. Live: retuning this only
   * changes future batches. */
  consignment_horses_per_breed: number;
  /** disease-test count per consigned horse -> weight, e.g. {"0":55,"2":25,...}. */
  consignment_test_count_weights: Record<string, number>;
  consignment_price_multiplier: number;
  /** Slice 0017 §12 (Part C). Live. Both NPC-buying routes only run when an NPC stable's free
   * stalls are at least this many - the inverse of npc_market_capacity_buffer's "too full to keep
   * breeding" trigger: this one is "too empty to bother buying". */
  npc_buying_capacity_buffer: number;
  /** Live. Caps how many horses one NPC stable buys off the open market in a single tick. */
  npc_buying_max_purchases_per_tick: number;
  /** Live. The quality floor (scoreEntry/scoreAbilityEntry's own 0..100 rawScore, against the
   * buying stable's own target) an open listing must clear before runNpcMarketPurchases considers
   * it - keeps an NPC from hoovering up culls nobody else wants. */
  npc_buying_min_quality: number;
  /** Live. The quality floor named on a standing buy-offer's own criteria - shown to players so a
   * refusal on the sell-into-offer page reads as a real number, not a mystery. Deliberately a
   * separate key from npc_buying_min_quality: the two mechanisms can be tuned apart. */
  npc_buy_offer_min_quality: number;
  /** Live. The fraction of an NPC stable's current balance either buying mechanism will commit to
   * a single horse - keeps one purchase from draining a whole season's takings at once. */
  npc_buying_budget_fraction: number;
  /** NPC solvency (see src/db/npcFinance.ts). Live. How often the income floor is applied. The
   * floor itself is per-stable (npc_policy.balance_floor), because how much buying power a stable
   * needs is a property of its personality; how often it is checked is game-wide. Shortening this
   * raises the ceiling on how much money the floor can create - see that file's header. */
  npc_balance_floor_interval_game_days: number;
  /** The pet home (src/db/petHome.ts). Live. What a horse fetches from a pet home, as a fraction of
   * its appraised value - one number for both ways in, a player choosing it and an NPC stable's
   * listing timing out. Well below 1.0 on purpose: a pet home has to be a worse deal than selling
   * to a player, or nobody would ever use the market. */
  pet_home_payout_fraction: number;
  /** Live. An NPC stable stops advertising a standing buy offer, and stops shopping open listings,
   * once its balance falls below this. Guards against a broke stable posting an offer at the
   * market_min_value floor, which reads to a child as a broken game rather than a bad deal. */
  npc_buy_offer_min_balance: number;
  /** Slice 0017 Part D (§13). Live. A typo guard on the stud fee field, the same job
   * market_max_price does for a sale's asking price. */
  stud_max_fee: number;
  /** Live. Only pre-fills the "offer at stud" form's season-cap field - nothing enforces it, an
   * owner can type any whole number. */
  stud_default_season_cap: number;
  /** Live. Shared by an NPC's own stud fee and the suggested-fee hint on a player's own offer form
   * (src/render/horses.ts's studCard) - one number for "what's a typical stud fee, as a fraction of
   * a horse's worth" rather than two that could drift apart. */
  npc_stud_fee_fraction: number;
  /** Live. How many bookings one NPC-listed stallion accepts per world.season_index. */
  npc_stud_season_cap: number;
  /** Slice 0021 §5.5. Locus code -> probability a present pattern allele actually shows. Read fresh
   * by every phenotype computation, never snapshotted onto a horse - a horse's apparent pattern can
   * shift if this is retuned, which is deliberate (§5.5: setting both to 1.0 disables the
   * mechanism). Only O and SW1 have entries; every other pattern/dilution locus is fully penetrant. */
  pattern_penetrance: PatternPenetrance;
  /** Slice 0020 §2.4/§4.2. Live - read fresh at each onset check. Workload, for now, is show-entry
   * frequency: how many game days back the count looks, and how many entries in that window reads
   * as "at maximum workload contribution" (1.0, before ceiling clamps in the engine anyway). */
  workload_window_game_days: number;
  workload_ceiling_entries: number;
  /** Slice 0020 §4.2. The backstop on every acquired condition's own daily probability - no
   * combination of neglect, workload, feed and weak robustness can push a single condition above
   * this many per game day. */
  incident_probability_ceiling_per_game_day: number;
  /** Slice 0020 §6.4. One key per condition, read via conditions.trigger.treatmentCostKey - live,
   * a price change affects the next incident's treatment, never re-prices one already paid for. */
  acute_treatment_cost_colic: number;
  acute_treatment_cost_choke: number;
  acute_treatment_cost_ulcers: number;
  acute_treatment_cost_tying_up: number;
  acute_treatment_cost_strangles: number;
  acute_treatment_cost_abscess: number;
  acute_treatment_cost_skin: number;
  acute_treatment_cost_eye_injury: number;
  acute_treatment_cost_laminitis: number;
  acute_treatment_cost_navicular: number;
  acute_treatment_cost_osteoarthritis: number;
  acute_treatment_cost_suspensory: number;
  /** Slice 0020 §2.9. Flat, applied once while any horse_incidents row reads state = 'acute',
   * regardless of which of the twelve - not a per-condition tuning lever. Feeds
   * careModifier's conditionDelta slot alongside slice 0014's unmanaged-genetic-condition penalty. */
  acute_incident_care_penalty: number;
  /** Slice 0022 §A6. Live, read fresh at render time - how far back (in game days, measured from
   * resolve_game_day) the horse page's Incidents card looks. An open incident or one whose outcome
   * is 'degenerative' is always shown regardless of this window. Rows are never deleted; this only
   * changes what's drawn. */
  incident_history_game_days: number;
  /** Slice 0022 §B2. Band edges for the conformation card's plain-word verdict, each the minimum
   * traitScore (0-100) that word applies at. Live - the words on an already-shown horse can move if
   * these are retuned, which is deliberate (they describe today's read of the horse, not a fact
   * frozen at its first start). */
  conformation_label_outstanding_min: number;
  conformation_label_good_min: number;
  conformation_label_acceptable_min: number;
  conformation_label_weak_min: number;
  /** Migration 0154, 2026-08-05. The numbers behind the three named per-account difficulty levels.
   * `normal` is 1.0/1.0 by definition - today's game unchanged - and moving it moves the baseline
   * for everyone at once, including NPC stables, which always read neutral rather than this key.
   * See src/engines/incidents/difficulty.ts. */
  difficulty_gentle_incident_rate: number;
  difficulty_gentle_bad_outcome: number;
  difficulty_normal_incident_rate: number;
  difficulty_normal_bad_outcome: number;
  difficulty_realistic_incident_rate: number;
  difficulty_realistic_bad_outcome: number;
  /** Migration 0156, 2026-08-05. The paid conformation evaluation. All three read at the point of
   * purchase; the resulting words are then snapshotted onto the horse_evaluations row, so retuning
   * these never rewrites an evaluation somebody already bought. */
  evaluation_cost: number;
  evaluation_max_spread_bands: number;
  evaluation_certain_age_years: number;
  /** Migration 0158, 2026-08-05. A horse younger than this costs nothing to keep at all - the
   * operator's own call, since a foal can neither show nor breed and would otherwise just be
   * parked at pasture to dodge the bill. Live, read by chargeUpkeep on every tick. 0 charges board
   * from birth, as the game did before this landed. */
  upkeep_free_until_age_game_days: number;
  /** Migration 0159, 2026-08-05. The per-horse time warp: how much time one purchase buys, and what
   * it costs on top of the one turn it also spends. Live, read at the point of purchase. The rules
   * that are NOT numbers - capped at maturity, the horse really is that much older, the skipped
   * months are not simulated - live in src/db/timeWarp.ts. */
  time_warp_game_days: number;
  time_warp_cost: number;
  /** Migration 0163, 2026-08-05. Slice 0025 stage 3: the two young-horse age bands' lower bounds.
   * "Yearling" runs from the first key up to one day short of the second; "two-year-old" runs from
   * the second up to one day short of show_conformation_min_age_game_days (the adult class's own
   * min age) - see that migration's own comment for why there is no separate upper-bound key.
   * Snapshotted onto each young_conformation/ability_test show_classes row at creation (CLAUDE.md
   * §5.5), same as show_conformation_min_age_game_days already is. */
  young_horse_yearling_min_age_game_days: number;
  young_horse_two_year_old_min_age_game_days: number;
  /** Migration 0167, 2026-08-05. Slice 0025 stage 4 §7.5: the graduation rule, implemented as the
   * operator's own compound alternative to a vaguer "points" system - at least this many placings of
   * 3rd or better, including at least one 1st, since the horse's last promotion (or since it started
   * in this class type, for its first promotion). Live - a mid-career retune changes what a horse
   * still needs for its NEXT promotion, never rewrites a rank it already holds. */
  show_rank_top3_required: number;
  show_rank_win_required: number;
  /** Slice 0027 §2.2, migration 0201: Groundwork and In-Saddle, each tuned independently (decision
   * 5) - one blob so a track is retuned as a unit from /admin/config, no deploy. See
   * src/engines/training/factor.ts's TrainingTrackConfig for what each entry carries. */
  training_tracks: TrainingTracksConfig;
}

export type ConfigFlags = Record<string, boolean>;

export interface Config {
  version: number;
  values: ConfigValues;
  flags: ConfigFlags;
}

interface CacheEntry {
  config: Config;
  expiresAtMs: number;
}

let cache: CacheEntry | null = null;
const CACHE_MS = 60_000;

interface ConfigRow {
  version: number;
  values: string;
  flags: string;
}

export async function getConfig(env: Env): Promise<Config> {
  const now = Date.now();
  if (cache && cache.expiresAtMs > now) return cache.config;

  const row = await env.DB.prepare('SELECT version, "values", flags FROM config WHERE id = 1').first<ConfigRow>();
  if (!row) throw new Error('config row missing - migrations not applied?');

  const config: Config = {
    version: row.version,
    values: JSON.parse(row.values),
    flags: JSON.parse(row.flags),
  };
  cache = { config, expiresAtMs: now + CACHE_MS };
  return config;
}

export interface ConfigChanges {
  values?: Partial<ConfigValues>;
  /** Feature flags are booleans; there is no "unset" - a change is always a concrete true/false. */
  flags?: ConfigFlags;
}

export async function writeConfig(env: Env, accountId: number | null, changes: ConfigChanges): Promise<void> {
  const current = await getConfig(env);
  const nextValues: ConfigValues = { ...current.values, ...(changes.values ?? {}) };
  const nextFlags: ConfigFlags = { ...current.flags, ...(changes.flags ?? {}) };

  const worldRow = await env.DB.prepare('SELECT game_day FROM world WHERE id = 1').first<{ game_day: number }>();
  const gameDay = worldRow?.game_day ?? 0;
  const nowSeconds = nowUtcSeconds();

  const auditRows: { path: string; oldValue: string; newValue: string }[] = [];
  for (const key of Object.keys(changes.values ?? {}) as (keyof ConfigValues)[]) {
    const oldValue = current.values[key];
    const newValue = nextValues[key];
    if (oldValue !== newValue) {
      auditRows.push({ path: `values.${key}`, oldValue: JSON.stringify(oldValue), newValue: JSON.stringify(newValue) });
    }
  }
  for (const key of Object.keys(changes.flags ?? {})) {
    const oldValue = current.flags[key];
    const newValue = nextFlags[key];
    if (oldValue !== newValue) {
      auditRows.push({ path: `flags.${key}`, oldValue: JSON.stringify(oldValue ?? null), newValue: JSON.stringify(newValue) });
    }
  }

  const statements = [
    env.DB.prepare('UPDATE config SET version = version + 1, "values" = ?, flags = ?, updated_real_ts = ? WHERE id = 1').bind(
      JSON.stringify(nextValues),
      JSON.stringify(nextFlags),
      nowSeconds
    ),
    ...auditRows.map((row) =>
      env.DB
        .prepare(
          'INSERT INTO config_audit (changed_by_account_id, real_ts, game_day, path, old_value, new_value) VALUES (?, ?, ?, ?, ?, ?)'
        )
        .bind(accountId, nowSeconds, gameDay, row.path, row.oldValue, row.newValue)
    ),
  ];

  await env.DB.batch(statements);
  cache = null;
}
