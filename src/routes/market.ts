// /market (slice 0017 §6/§7): the open listings, one listing, the sale itself, withdrawing, and the
// public sold list. Any logged-in account, no ownership required to look - the same shape /world
// and /shows already use.
//
// **Which stable buys.** /market is a global page and an account may hold several stables, so
// unlike every existing purchase in this codebase (a test, a farrier call - all reached through a
// horse, which names its own stable) a purchase here has to be told which of the buyer's stables is
// buying. The buy form carries a stable_id, re-checked server-side against the account like every
// other stable-scoped route, and collapses to a hidden field when the account has only one stable.
// The consequence for §6.1's "a row for a horse the viewing stable owns is marked yours": with no
// single viewing stable in scope, a row is marked yours when the *account* owns the selling stable.

import type { RequestContext } from '../lib/context';
import { actionsLeftFor, turnsRefusalMessage } from '../lib/context';
import { htmlResponse, redirect, notFound, parseForm } from '../lib/http';
import { ACTION_COSTS } from '../lib/actions';
import { spendAction } from '../db/accounts';
import { bucketFor } from '../lib/barnFilter';
import {
  renderMarketIndexPage,
  renderListingPage,
  renderSoldPage,
  renderOfferDetailPage,
  renderStudIndexPage,
  renderStudDetailPage,
  type MarketListingRow,
  type DisclosedCondition,
  type ListingDetailView,
  type BuyerStableOption,
  type MarketTab,
  type MarketOfferRow,
  type OfferDetailView,
  type EligibleHorseOption,
  type StudListRow,
  type StudTab,
  type StudListingDetailView,
  type EligibleMareOption,
  type StudMareExclusion,
} from '../render/market';
import { getListing, listOpenListings, listSoldListings, sellListing, withdrawListing, type OpenListingRow } from '../db/listings';
import { getHorse, horseDisplayName, countAliveHorses, listStableHorses, type HorseRow } from '../db/horses';
import { getStableById, listStablesForAccount } from '../db/stables';
import { conformationLabelRowsFor } from '../db/conformationLabels';
import { buildEvaluationSectionView } from './horses';
import type { EvaluationSectionView } from '../render/horses';
import { getBreeds, type BreedRow } from '../db/breeds';
import { getDisciplines, getEnabledDisciplines } from '../db/disciplines';
import { getEnabledConditions, getKnowledgeForHorse, conditionsPanelForHorse } from '../db/health';
import { getShowSummary, listRecentResultsForHorse, listOpenEntriesForHorse, horseClassRanksMap, highestRanksForHorses } from '../db/shows';
import { getActivePregnancyForMare } from '../db/pregnancies';
import { getBookedCoveringForMare } from '../db/coverings';
import { availabilityForHorse } from '../db/care';
import { mareIneligibility } from '../engines/breeding/eligibility';
import {
  listActiveBuyOffers,
  getActiveBuyOffer,
  offerWantsLabel,
  criteriaLabel,
  parseCriteria,
  evaluateOfferForHorse,
  buyerRefusalForOffer,
  sellIntoOffer,
  type ActiveBuyOfferView,
} from '../db/buyOffers';
import {
  listActiveStudListings,
  getStudListing,
  withdrawStudListing,
  bookingsThisSeasonCount,
  validateStudBooking,
  bookStud,
  type OpenStudListingRow,
} from '../db/stud';
import { describeHorseRow } from './horses';
import { placingText, buildShowResultGroups, SHOW_RESULT_FETCH_LIMIT } from '../render/shows';
import { formatCalendarDate } from '../lib/calendar';

const SOLD_LIST_LIMIT = 40;

function ageLabelFor(bornGameDay: number, gameDay: number, gameDaysPerYear: number): string {
  const years = (gameDay - bornGameDay) / gameDaysPerYear;
  return years < 1 ? 'under a year' : `${String(Math.floor(years))} years`;
}

/** slice 0017 §12 (Part C): one offer, resolved into the plain-English row the Offers tab shows. */
function buildOfferRow(ctx: RequestContext, offer: ActiveBuyOfferView, breedById: Map<number, BreedRow>, disciplineNameByCode: Map<string, string>): MarketOfferRow {
  const criteria = parseCriteria(offer.criteria);
  return {
    offerId: offer.id,
    buyerStableId: offer.stable_id,
    buyerStableName: offer.buyer_stable_name,
    wantsLabel: offerWantsLabel(offer, breedById, disciplineNameByCode),
    criteriaLabel: criteriaLabel(criteria, ctx.config.values.game_days_per_year),
    maxPrice: offer.max_price,
  };
}

export async function marketIndexRoute(ctx: RequestContext): Promise<Response> {
  const params = new URL(ctx.request.url).searchParams;
  const rawShow = params.get('show');
  // Slice 0016 §4.1's rule, reused: a filter is not an assertion - an unrecognised tab reads as
  // 'all' rather than 404ing.
  const activeTab: MarketTab =
    rawShow === 'mares' || rawShow === 'stallions' || rawShow === 'foals' || rawShow === 'geldings' || rawShow === 'yours' || rawShow === 'offers'
      ? rawShow
      : 'all';
  const rawBreed = Number(params.get('breed'));
  const breedId = Number.isInteger(rawBreed) && rawBreed > 0 ? rawBreed : null;
  const cfg = ctx.config.values;

  // §12: the Offers tab is a wholly different query (buy_offers, not listings) - branch before
  // touching listOpenListings at all, the same shape /market/sold's own separate route follows.
  if (activeTab === 'offers') {
    const [offers, breeds, disciplines] = await Promise.all([listActiveBuyOffers(ctx.env), getBreeds(ctx.env), getDisciplines(ctx.env)]);
    const breedById = new Map(breeds.map((b) => [b.id, b]));
    const disciplineNameByCode = new Map(disciplines.map((d) => [d.code, d.name]));
    const offerRows = offers.map((o) => buildOfferRow(ctx, o, breedById, disciplineNameByCode));
    return htmlResponse(
      renderMarketIndexPage({
        world: ctx.world,
        isAdmin: ctx.account!.is_admin === 1,
        actionsLeft: actionsLeftFor(ctx),
        gameDaysPerYear: cfg.game_days_per_year,
        rows: [],
        activeTab,
        breedId: null,
        breeds: [],
        offers: offerRows,
        notice: params.get('notice') ?? undefined,
        error: params.get('error') ?? undefined,
      })
    );
  }

  const [listings, breeds] = await Promise.all([listOpenListings(ctx.env, breedId), getBreeds(ctx.env)]);

  // §6.1: the Yours tab is the account's own open listings, each with a Withdraw control; every
  // other tab is the barn list's own bucket rule, reused rather than re-expressed as SQL.
  const isMine = (sellerAccountId: number | null) => sellerAccountId !== null && sellerAccountId === ctx.account!.id;
  const filtered =
    activeTab === 'all'
      ? listings
      : activeTab === 'yours'
        ? listings.filter((l) => isMine(l.seller_account_id))
        : listings.filter((l) => bucketFor(l, ctx.world.game_day, cfg.foal_max_age_game_days) === activeTab);

  const rows: MarketListingRow[] = filtered.map((l) => ({
    listingId: l.id,
    horseId: l.horse_id,
    name: horseDisplayName(l),
    breedName: breeds.find((b) => b.id === l.breed_id)?.name ?? (l.is_cross ? 'Cross' : 'Unknown'),
    colourPhrase: describeHorseRow(l, ctx.world.game_day, cfg.game_days_per_year, cfg.pattern_penetrance),
    ageLabel: ageLabelFor(l.born_game_day, ctx.world.game_day, cfg.game_days_per_year),
    sex: l.sex,
    price: l.price,
    sellerStableId: l.seller_stable_id,
    sellerStableName: l.seller_stable_name,
    isMine: isMine(l.seller_account_id),
    expiresGameDay: l.expires_game_day,
  }));

  // Only breeds that actually have something on the market - a picker offering a breed with no
  // listings behind it is a control that can only ever produce an empty page.
  const breedIdsOnMarket = new Set(listings.map((l) => l.breed_id));
  const pickerBreeds = breeds.filter((b) => breedIdsOnMarket.has(b.id)).map((b) => ({ id: b.id, name: b.name }));

  return htmlResponse(
    renderMarketIndexPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: cfg.game_days_per_year,
      rows,
      activeTab,
      breedId,
      breeds: pickerBreeds,
      notice: params.get('notice') ?? undefined,
      error: params.get('error') ?? undefined,
    })
  );
}

/**
 * §2.3/§6.2: one row per condition the game tests for, carrying the SELLER's result or "not
 * tested". Reads horse_knowledge - what the seller has paid to learn - and never horse_conditions
 * or horses.genotype, which is what is true. A seller cannot hide a result they hold, and cannot
 * let silence read as clear.
 */
async function disclosedConditionsFor(ctx: RequestContext, sellerStableId: number, horseId: number): Promise<DisclosedCondition[]> {
  // Slice 0022 Part A: the twelve acquired incidents live in their own table now and carry no
  // horse_knowledge row at all (§2.7) - a listing's open/past incidents are a different disclosure,
  // not this genotype-test one - and getEnabledConditions already returns genetics-only rows.
  // docs/fixes/breed-disease-panels.md: panel-filtered - a listing should not show ten "not tested"
  // rows for conditions this horse's breeds cannot carry.
  const [enabledConditions, knowledge] = await Promise.all([getEnabledConditions(ctx.env), getKnowledgeForHorse(ctx.env, sellerStableId, horseId)]);
  const conditions = await conditionsPanelForHorse(ctx.env, horseId, enabledConditions);
  return conditions.map((c) => {
    const known = knowledge.find((k) => k.kind === 'genotype' && k.subject_code === c.code);
    return {
      name: c.name,
      teachingText: c.teaching_text,
      result: known ? known.result : null,
      testedGameDay: known ? known.tested_game_day : null,
    };
  });
}

/**
 * §2.6: the pregnancy, the covering and the unjudged entry, each named by name and by date, so
 * nobody presses buy without knowing what they are also buying. "A child who did not realise they
 * were buying a pregnancy is a family argument."
 *
 * Built fresh on every render rather than cached, since it must still be true the moment the button
 * is actually pressed - the same shape buildRetireWarnings uses for the same reason.
 */
export async function comesWithSentences(ctx: RequestContext, horse: HorseRow): Promise<string[]> {
  const out: string[] = [];
  const gameDaysPerYear = ctx.config.values.game_days_per_year;
  const name = horseDisplayName(horse);
  const object = horse.sex === 'mare' ? 'her' : 'him';

  if (horse.sex === 'mare') {
    const pregnancy = await getActivePregnancyForMare(ctx.env, horse.id);
    if (pregnancy) {
      const sire = await getHorse(ctx.env, pregnancy.sire_id);
      out.push(
        `${name} is in foal to ${sire ? horseDisplayName(sire) : 'a stallion'}, due about ${formatCalendarDate(pregnancy.due_game_day, gameDaysPerYear)} (game day ${String(pregnancy.due_game_day)}). The foal will be born in your barn, under your prefix, and is yours to keep.`
      );
    }
    const covering = await getBookedCoveringForMare(ctx.env, horse.id);
    if (covering) {
      const stallion = await getHorse(ctx.env, covering.stallion_id);
      out.push(
        `${name} is booked to ${stallion ? horseDisplayName(stallion) : 'a stallion'} and has not been covered yet. The booking comes with ${object} - whether it takes or not, you will be the one told.`
      );
    }
  }

  for (const entry of await listOpenEntriesForHorse(ctx.env, horse.id)) {
    out.push(`${name} is entered in ${entry.className}, not yet judged. That entry comes with ${object}, and so does any prize money it wins.`);
  }
  return out;
}

/** The account's own stables as buyer options, with the two numbers §7.1 steps 5 and 6 check. */
async function buyerOptionsFor(ctx: RequestContext, excludeStableId: number): Promise<BuyerStableOption[]> {
  const stables = await listStablesForAccount(ctx.env, ctx.account!.id);
  return Promise.all(
    stables
      .filter((s) => s.id !== excludeStableId)
      .map(async (s) => ({ id: s.id, name: s.name, balance: s.balance, freeStalls: s.capacity - (await countAliveHorses(ctx.env, s.id)) }))
  );
}

async function buildListingView(ctx: RequestContext, listing: OpenListingRow, horse: HorseRow, isMine: boolean): Promise<ListingDetailView> {
  const cfg = ctx.config.values;
  const [breeds, conditions, comesWith, summary, recentRaw, currentRanks, highestRanks, sire, dam] = await Promise.all([
    getBreeds(ctx.env),
    disclosedConditionsFor(ctx, listing.seller_stable_id, horse.id),
    comesWithSentences(ctx, horse),
    getShowSummary(ctx.env, horse.id),
    listRecentResultsForHorse(ctx.env, horse.id, SHOW_RESULT_FETCH_LIMIT),
    horseClassRanksMap(ctx.env, horse.id),
    highestRanksForHorses(ctx.env, [horse.id]),
    horse.sire_id ? getHorse(ctx.env, horse.sire_id) : Promise.resolve(null),
    horse.dam_id ? getHorse(ctx.env, horse.dam_id) : Promise.resolve(null),
  ]);

  const breederStable = horse.breeder_stable_id ? await getStableById(ctx.env, horse.breeder_stable_id) : null;
  const bredByLabel = horse.breeder_prefix
    ? breederStable
      ? `${horse.breeder_prefix} (${breederStable.name})`
      : `${horse.breeder_prefix} (a founding stable, not one in this game)`
    : 'a founding stable (unbred stock)';

  return {
    listingId: listing.id,
    horseId: horse.id,
    name: horseDisplayName(horse),
    breedName: breeds.find((b) => b.id === horse.breed_id)?.name ?? (horse.is_cross ? 'Cross' : 'Unknown'),
    description: describeHorseRow(horse, ctx.world.game_day, cfg.game_days_per_year, cfg.pattern_penetrance),
    sex: horse.sex,
    ageLabel: ageLabelFor(horse.born_game_day, ctx.world.game_day, cfg.game_days_per_year),
    imageUrl: horse.image_url,
    bredByLabel,
    sellerStableId: listing.seller_stable_id,
    sellerStableName: listing.seller_stable_name,
    sire: sire ? { id: sire.id, name: horseDisplayName(sire) } : null,
    dam: dam ? { id: dam.id, name: horseDisplayName(dam) } : null,
    starts: summary?.starts ?? 0,
    wins: summary?.wins ?? 0,
    bestPlacingText: summary?.best_placing != null ? placingText(summary.best_placing) : 'none yet',
    recentResultGroups: buildShowResultGroups(recentRaw, cfg.game_days_per_year, currentRanks),
    highestRank: highestRanks.get(horse.id),
    price: listing.price,
    expiresGameDay: listing.expires_game_day,
    conditions,
    comesWith,
    isMine,
  };
}

export async function listingPageRoute(ctx: RequestContext, listingId: number): Promise<Response> {
  const listing = await getListing(ctx.env, listingId);
  if (!listing) return notFound();
  const horse = await getHorse(ctx.env, listing.horse_id);
  if (!horse) return notFound();

  // A closed listing (sold, withdrawn, expired) is not a page anybody needs - the sold list is the
  // public record of a completed sale, and a withdrawn one is nobody's business.
  if (listing.status !== 'open') return redirect('/market');

  // `isMine` answers one question only: may this account withdraw the listing? It used to answer a
  // second one it had no business answering - whether a buy form is drawn - and that is what made
  // the market unable to move a horse between two barns one child runs. buyerOptionsFor already
  // excludes the selling stable, so the account's *other* stables are exactly the set that may buy,
  // and this route's own POST has always agreed (see its §7.1 step 2 comment): the refusal there is
  // "a stable cannot buy its own horse", never "your account cannot". Drawing no button in front of
  // a handler that would have accepted the press is the same class of bug as slice 0020's missing
  // /treat route - the page and the handler disagreeing about what is allowed.
  //
  // CLAUDE.md §13 is what makes this the fix rather than adding a transfer button: there is
  // deliberately no direct horse transfer between one owner's own stables, so the market *is* the
  // route, and it has to actually work. The sale is a real sale - commission, one turn, the money
  // moving between two balances - and the ledger's same_account flag (slice 0017 §2.2) exists
  // precisely to make it visible rather than to forbid it.
  const isMine = listing.seller_account_id !== null && listing.seller_account_id === ctx.account!.id;
  const buyerOptions = await buyerOptionsFor(ctx, listing.seller_stable_id);
  const params = new URL(ctx.request.url).searchParams;
  const requested = Number(params.get('stable'));
  const selected = buyerOptions.find((o) => o.id === requested) ?? buyerOptions.find((o) => o.id === ctx.account!.last_active_stable_id) ?? buyerOptions[0];

  const view = await buildListingView(ctx, listing, horse, isMine);
  // A seller with no second stable gets no refusal text at all: the withdraw card is the whole story
  // there, and "you have no other stable that could buy this horse" would be answering a question
  // nobody on that page asked.
  const refusal = isMine && buyerOptions.length === 0 ? undefined : buyRefusal(ctx, view, selected, horse);

  return htmlResponse(
    renderListingPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: ctx.config.values.game_days_per_year,
      listing: view,
      buyerOptions,
      selectedBuyerStableId: selected?.id ?? null,
      refusal,
      // 2026-08-05: a buyer can pay to have this horse evaluated before committing. The listing
      // itself still shows no conformation at all (§2.4, and the operator's own "they don't need to
      // see others who are not selling or studding") - paying is the only way to an opinion here,
      // unlike a stud listing, where the words are free.
      evaluation: await evaluationOfferFor(ctx, horse, `/market/${String(listing.id)}`, params),
      error: params.get('error') ?? undefined,
    })
  );
}

/**
 * §7.1's refusals as plain sentences, each naming the horse - the page-side half of the same rules
 * the POST re-checks. Both call this, so the button and the refusal can never disagree (the same
 * shape turnOutBlockedReason uses in src/routes/horses.ts).
 *
 * Note step 5 is stricter than canTakeOnCost: that helper is the debt rule ("a stable in the red
 * may not expand") and it still applies, but a purchase additionally needs the money actually in
 * hand. A stable at 0 with a positive balance rule passing is still not a stable that can spend
 * 4,000.
 */
function buyRefusal(ctx: RequestContext, view: ListingDetailView, buyer: BuyerStableOption | undefined, horse: HorseRow): string | undefined {
  if (horse.status !== 'alive') return `${view.name} is no longer alive, so this listing can't be bought.`;
  if (!buyer) return 'You have no other stable that could buy this horse. Make one from your stables page first.';
  const actionsLeft = actionsLeftFor(ctx);
  if (actionsLeft !== null && actionsLeft < ACTION_COSTS.buy_horse) return turnsRefusalMessage(ctx);
  if (buyer.balance - view.price < 0) {
    return `${buyer.name} has ${String(buyer.balance)} and ${view.name} costs ${String(view.price)}. Win a show, sell a horse, or ask a grown-up to add money first.`;
  }
  if (buyer.freeStalls <= 0) return `${buyer.name} doesn't have room for another horse. Turning one out to pasture doesn't free a stall - the horse is still yours.`;
  return undefined;
}

export async function listingBuyRoute(ctx: RequestContext, listingId: number): Promise<Response> {
  const form = await parseForm(ctx.request);
  const back = (message: string) => redirect(`/market/${String(listingId)}?error=${encodeURIComponent(message)}`);

  // §7.1 step 1: the listing is still open, and has not expired against today's game day. Checked
  // before anything else, since every other refusal names a horse this listing may no longer be for.
  const listing = await getListing(ctx.env, listingId);
  if (!listing) return notFound();
  if (listing.status !== 'open') return back('That listing has already been closed - somebody else may have bought this one first.');
  if (listing.expires_game_day <= ctx.world.game_day) return back('That listing has run out and is no longer for sale.');

  const horse = await getHorse(ctx.env, listing.horse_id);
  if (!horse) return notFound();
  const horseName = horseDisplayName(horse);

  // §7.1 step 3: still alive, and still owned by the seller named on the listing.
  if (horse.status !== 'alive') return back(`${horseName} is no longer alive, so this listing can't be bought.`);
  if (horse.owner_stable_id !== listing.seller_stable_id) return back(`${horseName} doesn't belong to that stable anymore.`);

  // §7.1 step 2: the buyer is not the seller. A *different* stable under the same account can buy -
  // that is the intended trade route between two barns one child runs (overview §1a), and §2.2's
  // ledger flag rather than a refusal is what makes it visible.
  const buyerStableId = Number(form.stable_id);
  if (!Number.isInteger(buyerStableId)) return back('Choose which of your stables is buying.');
  if (buyerStableId === listing.seller_stable_id) return back('A stable cannot buy its own horse.');

  const buyerStable = await getStableById(ctx.env, buyerStableId);
  if (!buyerStable || buyerStable.account_id !== ctx.account!.id) return notFound();

  // §7.1 steps 4-6, re-derived server-side rather than trusted from the page that rendered the
  // button (the same discipline every other POST in this codebase uses).
  const view = await buildListingView(ctx, listing, horse, false);
  const buyerOption: BuyerStableOption = {
    id: buyerStable.id,
    name: buyerStable.name,
    balance: buyerStable.balance,
    freeStalls: buyerStable.capacity - (await countAliveHorses(ctx.env, buyerStable.id)),
  };
  const refusal = buyRefusal(ctx, view, buyerOption, horse);
  if (refusal) return back(refusal);

  const sellerStable = await getStableById(ctx.env, listing.seller_stable_id);
  if (!sellerStable) return notFound();

  // Slice 0027 §3.4: buying out of an NPC stable writes real horse_training rows, so the horse
  // doesn't silently get worse the instant it changes hands.
  const npcTrainingSeed =
    sellerStable.is_npc === 1
      ? { trainingTracks: ctx.config.values.training_tracks, disciplineCodes: (await getEnabledDisciplines(ctx.env)).map((d) => d.code) }
      : undefined;

  const result = await sellListing(ctx.env, {
    listing,
    horseName,
    buyerStableId: buyerStable.id,
    buyerStableName: buyerStable.name,
    buyerAccountId: buyerStable.account_id,
    sellerStableId: sellerStable.id,
    sellerStableName: sellerStable.name,
    sellerAccountId: sellerStable.account_id,
    gameDay: ctx.world.game_day,
    commissionPercent: ctx.config.values.market_commission_percent,
    npcTrainingSeed,
  });

  // §7.3: two children can press buy on the same listing within the same second, and the route's
  // read-then-write has a gap between them. The batch's own WHERE clauses close it; a zero-row
  // result gets a real sentence, not a 500, and nothing was charged because the whole batch is one
  // transaction.
  if (!result.ok) return back(`Somebody else bought ${horseName} first - nothing was taken from your balance.`);

  // Slice 0009 Part B §5.3: check, act, then spend. A spend that loses a race is let through free
  // rather than charged for nothing.
  await spendAction(ctx.env, ctx.account!.id, ctx.world.tick_seq, ctx.config.values.actions_per_tick, ACTION_COSTS.buy_horse);
  return redirect(`/horses/${String(horse.id)}`);
}

/** §7.4: free, no action, no event. Reachable from /market's own row and from the horse page. */
export async function listingWithdrawRoute(ctx: RequestContext, listingId: number): Promise<Response> {
  const listing = await getListing(ctx.env, listingId);
  if (!listing) return notFound();
  const sellerStable = await getStableById(ctx.env, listing.seller_stable_id);
  if (!sellerStable || sellerStable.account_id !== ctx.account!.id) return notFound();

  const form = await parseForm(ctx.request);
  await withdrawListing(ctx.env, listingId, listing.seller_stable_id, ctx.world.game_day);

  if (form.return_to === 'horse') return redirect(`/horses/${String(listing.horse_id)}?market_notice=${encodeURIComponent('Taken off the market.')}`);
  return redirect(`/market?notice=${encodeURIComponent('Taken off the market.')}`);
}

export async function marketSoldRoute(ctx: RequestContext): Promise<Response> {
  const rows = await listSoldListings(ctx.env, SOLD_LIST_LIMIT);
  return htmlResponse(
    renderSoldPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: ctx.config.values.game_days_per_year,
      rows: rows.map((r) => ({
        horseId: r.horse_id,
        name: horseDisplayName(r),
        price: r.price,
        sellerStableName: r.seller_stable_name,
        buyerStableName: r.buyer_stable_name ?? 'another stable',
        soldGameDay: r.sold_game_day ?? r.closed_game_day ?? 0,
      })),
    })
  );
}

// ---------------------------------------------------------------------------
// The standing offers board (slice 0017 §12, Part C)
// ---------------------------------------------------------------------------

function offerDetailView(offer: ActiveBuyOfferView, breedById: Map<number, BreedRow>, disciplineNameByCode: Map<string, string>, gameDaysPerYear: number): OfferDetailView {
  return {
    offerId: offer.id,
    buyerStableId: offer.stable_id,
    buyerStableName: offer.buyer_stable_name,
    wantsLabel: offerWantsLabel(offer, breedById, disciplineNameByCode),
    criteriaLabel: criteriaLabel(parseCriteria(offer.criteria), gameDaysPerYear),
    maxPrice: offer.max_price,
  };
}

/** Every alive horse across the account's own stables that currently fits this offer, scored and
 * sorted best-first - built fresh on every render (§2.6's own reasoning: it must still be true the
 * moment the button is pressed). A horse already on the open market is skipped: selling it into an
 * offer would need a second open listing on the same horse, which idx_listings_one_open_per_horse
 * refuses - withdraw it first is the honest answer, not a confusing failure at the sell step. */
async function eligibleHorsesForOffer(ctx: RequestContext, offer: ActiveBuyOfferView): Promise<EligibleHorseOption[]> {
  const stables = await listStablesForAccount(ctx.env, ctx.account!.id);
  const options: EligibleHorseOption[] = [];
  for (const stable of stables) {
    const [horses, openListings] = await Promise.all([listStableHorses(ctx.env, stable.id), listOpenListings(ctx.env, null)]);
    const listedHorseIds = new Set(openListings.filter((l) => l.seller_stable_id === stable.id).map((l) => l.horse_id));
    for (const horse of horses) {
      if (listedHorseIds.has(horse.id)) continue;
      const evaluation = await evaluateOfferForHorse(ctx.env, offer, horse, ctx.world.game_day, ctx.config);
      if (evaluation.eligible && evaluation.quality !== null) {
        options.push({ id: horse.id, stableId: stable.id, stableName: stable.name, name: horseDisplayName(horse), quality: evaluation.quality });
      }
    }
  }
  return options.sort((a, b) => b.quality - a.quality);
}

export async function offerDetailRoute(ctx: RequestContext, offerId: number): Promise<Response> {
  const offer = await getActiveBuyOffer(ctx.env, offerId);
  if (!offer) return redirect(`/market?show=offers&notice=${encodeURIComponent('That offer is no longer available.')}`);

  const [breeds, disciplines, eligible] = await Promise.all([getBreeds(ctx.env), getDisciplines(ctx.env), eligibleHorsesForOffer(ctx, offer)]);
  const breedById = new Map(breeds.map((b) => [b.id, b]));
  const disciplineNameByCode = new Map(disciplines.map((d) => [d.code, d.name]));
  const view = offerDetailView(offer, breedById, disciplineNameByCode, ctx.config.values.game_days_per_year);

  const params = new URL(ctx.request.url).searchParams;
  const requested = Number(params.get('horse'));
  const selected = eligible.find((h) => h.id === requested) ?? eligible[0];

  let refusal: string | undefined;
  if (eligible.length === 0) {
    refusal = 'None of your horses currently fit this offer - too young, the wrong breed, a gelding, or not yet scoring highly enough.';
  } else {
    const actionsLeft = actionsLeftFor(ctx);
    if (actionsLeft !== null && actionsLeft < ACTION_COSTS.sell_to_offer) {
      refusal = turnsRefusalMessage(ctx);
    } else {
      const buyerStable = await getStableById(ctx.env, offer.stable_id);
      refusal = buyerStable ? await buyerRefusalForOffer(ctx.env, buyerStable, offer.max_price) : 'That offer is no longer available.';
    }
  }

  return htmlResponse(
    renderOfferDetailPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: ctx.config.values.game_days_per_year,
      offer: view,
      eligibleHorses: eligible,
      selectedHorseId: selected?.id ?? null,
      refusal,
      error: params.get('error') ?? undefined,
    })
  );
}

export async function offerSellRoute(ctx: RequestContext, offerId: number): Promise<Response> {
  const form = await parseForm(ctx.request);
  const back = (message: string) => redirect(`/market/offers/${String(offerId)}?error=${encodeURIComponent(message)}`);

  const offer = await getActiveBuyOffer(ctx.env, offerId);
  if (!offer) return redirect(`/market?show=offers&notice=${encodeURIComponent('That offer is no longer available.')}`);

  const horseId = Number(form.horse_id);
  if (!Number.isInteger(horseId)) return back('Choose which horse you are selling.');
  const horse = await getHorse(ctx.env, horseId);
  if (!horse) return notFound();

  const sellerStable = await getStableById(ctx.env, horse.owner_stable_id);
  if (!sellerStable || sellerStable.account_id !== ctx.account!.id) return notFound();
  const horseName = horseDisplayName(horse);

  // Re-derived server-side rather than trusted from the page that rendered the button, the same
  // discipline listingBuyRoute already follows for a fixed-price sale.
  if (horse.status !== 'alive') return back(`${horseName} is no longer alive.`);

  const actionsLeft = actionsLeftFor(ctx);
  if (actionsLeft !== null && actionsLeft < ACTION_COSTS.sell_to_offer) return back(turnsRefusalMessage(ctx));

  const evaluation = await evaluateOfferForHorse(ctx.env, offer, horse, ctx.world.game_day, ctx.config);
  if (!evaluation.eligible) return back(evaluation.reasons[0] ?? `${horseName} doesn't fit this offer.`);

  const buyerStable = await getStableById(ctx.env, offer.stable_id);
  if (!buyerStable) return back('That offer is no longer available.');
  const buyerRefusal = await buyerRefusalForOffer(ctx.env, buyerStable, offer.max_price);
  if (buyerRefusal) return back(buyerRefusal);

  const result = await sellIntoOffer(ctx.env, {
    offer,
    horse,
    horseName,
    sellerStableId: sellerStable.id,
    sellerStableName: sellerStable.name,
    sellerAccountId: sellerStable.account_id,
    buyerStable,
    gameDay: ctx.world.game_day,
    config: ctx.config.values,
  });

  if (!result.ok) {
    if (result.error === 'already_listed') return back(`${horseName} is already on the market - withdraw that listing first.`);
    return back(`Somebody else bought this offer's spot first - nothing was taken from ${sellerStable.name}.`);
  }

  await spendAction(ctx.env, ctx.account!.id, ctx.world.tick_seq, ctx.config.values.actions_per_tick, ACTION_COSTS.sell_to_offer);
  return redirect(`/horses/${String(horse.id)}`);
}

// ---------------------------------------------------------------------------
// Stud services (slice 0017 §13, Part D)
// ---------------------------------------------------------------------------

export async function studIndexRoute(ctx: RequestContext): Promise<Response> {
  const params = new URL(ctx.request.url).searchParams;
  const activeTab: StudTab = params.get('show') === 'yours' ? 'yours' : 'all';
  const rawBreed = Number(params.get('breed'));
  const breedId = Number.isInteger(rawBreed) && rawBreed > 0 ? rawBreed : null;
  const cfg = ctx.config.values;

  const [listings, breeds] = await Promise.all([listActiveStudListings(ctx.env, breedId), getBreeds(ctx.env)]);

  const isMine = (stableAccountId: number | null) => stableAccountId !== null && stableAccountId === ctx.account!.id;
  const filtered = activeTab === 'yours' ? listings.filter((l) => isMine(l.stable_account_id)) : listings;

  const rows: StudListRow[] = filtered.map((l) => ({
    studListingId: l.id,
    stallionId: l.stallion_id,
    name: horseDisplayName({ ...l, sex: 'stallion' as const }),
    breedName: breeds.find((b) => b.id === l.breed_id)?.name ?? (l.is_cross ? 'Cross' : 'Unknown'),
    colourPhrase: describeHorseRow({ ...l, sex: 'stallion' as const }, ctx.world.game_day, cfg.game_days_per_year, cfg.pattern_penetrance),
    ageLabel: ageLabelFor(l.born_game_day, ctx.world.game_day, cfg.game_days_per_year),
    fee: l.fee,
    stableId: l.stable_id,
    stableName: l.stable_name,
    isMine: isMine(l.stable_account_id),
  }));

  const breedIdsOnList = new Set(listings.map((l) => l.breed_id));
  const pickerBreeds = breeds.filter((b) => breedIdsOnList.has(b.id)).map((b) => ({ id: b.id, name: b.name }));

  return htmlResponse(
    renderStudIndexPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: cfg.game_days_per_year,
      rows,
      activeTab,
      breedId,
      breeds: pickerBreeds,
      notice: params.get('notice') ?? undefined,
      error: params.get('error') ?? undefined,
    })
  );
}

async function buildStudListingView(ctx: RequestContext, listing: OpenStudListingRow, stallion: HorseRow, isMine: boolean): Promise<StudListingDetailView> {
  const cfg = ctx.config.values;
  const [breeds, conditions, conformationLabels, summary, recentRaw, currentRanks, highestRanks, sire, dam, bookedThisSeason] = await Promise.all([
    getBreeds(ctx.env),
    disclosedConditionsFor(ctx, listing.stable_id, stallion.id),
    // 2026-08-05: free and public on a stud listing, gated on his own show record - see
    // src/db/conformationLabels.ts.
    conformationLabelRowsFor(ctx.env, stallion, cfg),
    getShowSummary(ctx.env, stallion.id),
    listRecentResultsForHorse(ctx.env, stallion.id, SHOW_RESULT_FETCH_LIMIT),
    horseClassRanksMap(ctx.env, stallion.id),
    highestRanksForHorses(ctx.env, [stallion.id]),
    stallion.sire_id ? getHorse(ctx.env, stallion.sire_id) : Promise.resolve(null),
    stallion.dam_id ? getHorse(ctx.env, stallion.dam_id) : Promise.resolve(null),
    bookingsThisSeasonCount(ctx.env, listing.id, ctx.world.season_index),
  ]);

  const breederStable = stallion.breeder_stable_id ? await getStableById(ctx.env, stallion.breeder_stable_id) : null;
  const bredByLabel = stallion.breeder_prefix
    ? breederStable
      ? `${stallion.breeder_prefix} (${breederStable.name})`
      : `${stallion.breeder_prefix} (a founding stable, not one in this game)`
    : 'a founding stable (unbred stock)';

  return {
    studListingId: listing.id,
    stallionId: stallion.id,
    name: horseDisplayName(stallion),
    breedName: breeds.find((b) => b.id === stallion.breed_id)?.name ?? (stallion.is_cross ? 'Cross' : 'Unknown'),
    description: describeHorseRow(stallion, ctx.world.game_day, cfg.game_days_per_year, cfg.pattern_penetrance),
    ageLabel: ageLabelFor(stallion.born_game_day, ctx.world.game_day, cfg.game_days_per_year),
    imageUrl: stallion.image_url,
    bredByLabel,
    stableId: listing.stable_id,
    stableName: listing.stable_name,
    sire: sire ? { id: sire.id, name: horseDisplayName(sire) } : null,
    dam: dam ? { id: dam.id, name: horseDisplayName(dam) } : null,
    starts: summary?.starts ?? 0,
    wins: summary?.wins ?? 0,
    bestPlacingText: summary?.best_placing != null ? placingText(summary.best_placing) : 'none yet',
    recentResultGroups: buildShowResultGroups(recentRaw, cfg.game_days_per_year, currentRanks),
    highestRank: highestRanks.get(stallion.id),
    fee: listing.fee,
    seasonCap: listing.season_cap,
    bookedThisSeason,
    conditions,
    conformationLabels,
    isMine,
  };
}

/**
 * Every alive mare across the viewer's own stables, split into who can actually be booked right
 * now and who can't (and why). docs/fixes/breeding-eligibility-display.md §2: this picker used to
 * offer every mare regardless (the refusal, once one was picked, was what taught why) - now it only
 * offers the eligible ones, with a short reason for each excluded one instead.
 */
async function mareOptionsFor(ctx: RequestContext): Promise<{ eligible: EligibleMareOption[]; excluded: StudMareExclusion[] }> {
  const cfg = ctx.config.values;
  const stables = await listStablesForAccount(ctx.env, ctx.account!.id);
  const eligible: EligibleMareOption[] = [];
  const excluded: StudMareExclusion[] = [];
  for (const stable of stables) {
    const horses = await listStableHorses(ctx.env, stable.id);
    for (const horse of horses) {
      if (horse.sex !== 'mare') continue;
      const [activePregnancy, activeCovering] = await Promise.all([
        getActivePregnancyForMare(ctx.env, horse.id),
        getBookedCoveringForMare(ctx.env, horse.id),
      ]);
      const reason = mareIneligibility({
        bornGameDay: horse.born_game_day,
        gameDay: ctx.world.game_day,
        minBreedingAgeGameDays: cfg.min_breeding_age_game_days,
        availability: availabilityForHorse(horse, cfg, ctx.world.game_day),
        lastFoaledGameDay: horse.last_foaled_game_day,
        mareRecoveryGameDays: cfg.mare_recovery_game_days,
        inFoal: activePregnancy !== null,
        booked: activeCovering !== null,
      });
      if (!reason) {
        eligible.push({ id: horse.id, stableId: stable.id, stableName: stable.name, name: horseDisplayName(horse) });
        continue;
      }
      const stallionName =
        reason === 'booked' && activeCovering
          ? horseDisplayName((await getHorse(ctx.env, activeCovering.stallion_id)) ?? { sex: 'stallion' as const, registered_name: null, barn_name: null })
          : undefined;
      const recoversGameDay = reason === 'recovering' && horse.last_foaled_game_day !== null ? horse.last_foaled_game_day + cfg.mare_recovery_game_days : undefined;
      excluded.push({ name: horseDisplayName(horse), stableName: stable.name, reason, stallionName, recoversGameDay });
    }
  }
  return { eligible, excluded };
}

export async function studDetailRoute(ctx: RequestContext, studListingId: number): Promise<Response> {
  const listing = await getStudListing(ctx.env, studListingId);
  if (!listing) return notFound();
  const stallion = await getHorse(ctx.env, listing.stallion_id);
  if (!stallion) return notFound();
  if (listing.active !== 1) return redirect('/market/stud');

  const isMine = listing.stable_account_id !== null && listing.stable_account_id === ctx.account!.id;
  const { eligible: mareOptions, excluded: mareExclusions } = isMine ? { eligible: [], excluded: [] } : await mareOptionsFor(ctx);
  const params = new URL(ctx.request.url).searchParams;
  const requested = Number(params.get('mare'));
  const selected = mareOptions.find((o) => o.id === requested) ?? mareOptions[0];

  const view = await buildStudListingView(ctx, listing, stallion, isMine);

  // docs/fixes/breeding-eligibility-display.md §2: no mares owned at all keeps the original generic
  // line; owning mares that are all ineligible now gets the per-mare reasons instead (rendered by
  // renderStudDetailPage from mareExclusions, the same "None of your mares..." sentence the Breed
  // page's own picker uses).
  let refusal: string | undefined;
  if (!isMine && mareOptions.length === 0 && mareExclusions.length === 0) {
    refusal = 'You have no mare to book. Any of your own mares can be booked, once she is old enough and not already in foal or booked elsewhere.';
  } else if (!isMine && selected) {
    const mareStable = await getStableById(ctx.env, selected.stableId);
    const mare = await getHorse(ctx.env, selected.id);
    const actionsLeft = actionsLeftFor(ctx);
    if (actionsLeft !== null && actionsLeft < ACTION_COSTS.book_stud) {
      refusal = turnsRefusalMessage(ctx);
    } else if (!mareStable || !mare) {
      refusal = 'That mare is no longer available.';
    } else {
      refusal = await validateStudBooking(ctx.env, ctx.config, ctx.world.game_day, listing, ctx.world.season_index, mare, mareStable, stallion);
    }
  }

  return htmlResponse(
    renderStudDetailPage({
      world: ctx.world,
      isAdmin: ctx.account!.is_admin === 1,
      actionsLeft: actionsLeftFor(ctx),
      gameDaysPerYear: ctx.config.values.game_days_per_year,
      listing: view,
      mareOptions,
      mareExclusions,
      selectedMareId: selected?.id ?? null,
      refusal,
      evaluation: await evaluationOfferFor(ctx, stallion, `/market/stud/${String(listing.id)}`, params),
      error: params.get('error') ?? undefined,
    })
  );
}

/**
 * The paid-evaluation offer on a market page, billed to whichever of the viewer's stables is
 * currently active. Null when the viewer owns no stable, or when the horse's own owner is looking -
 * an owner buys from the horse's own page, where the same block already lives.
 */
async function evaluationOfferFor(
  ctx: RequestContext,
  horse: HorseRow,
  back: string,
  params: URLSearchParams
): Promise<EvaluationSectionView | null> {
  const stables = await listStablesForAccount(ctx.env, ctx.account!.id);
  if (stables.length === 0) return null;
  if (stables.some((s) => s.id === horse.owner_stable_id)) return null;
  const payer = stables.find((s) => s.id === ctx.account!.last_active_stable_id) ?? stables[0];
  return buildEvaluationSectionView(ctx, horse, payer, back, {
    error: params.get('evaluation_error') ?? undefined,
    notice: params.get('evaluated') ? 'Evaluation done.' : undefined,
  });
}

export async function studBookRoute(ctx: RequestContext, studListingId: number): Promise<Response> {
  const form = await parseForm(ctx.request);
  // The mare that was booked travels back onto the detail page with the refusal, so the picker
  // comes back showing HER rather than resetting to the first mare in the list - the refusal is
  // about one mare, and a player with four of them has to be able to see which one it was about.
  const back = (message: string, mareId?: number) => {
    const mareParam = mareId !== undefined && Number.isInteger(mareId) ? `&mare=${String(mareId)}` : '';
    return redirect(`/market/stud/${String(studListingId)}?error=${encodeURIComponent(message)}${mareParam}`);
  };

  const listing = await getStudListing(ctx.env, studListingId);
  if (!listing) return notFound();
  if (listing.active !== 1) return back('This stallion is no longer standing at stud.');

  const stallion = await getHorse(ctx.env, listing.stallion_id);
  if (!stallion) return notFound();
  if (stallion.status !== 'alive' || stallion.owner_stable_id !== listing.stable_id) {
    return back(`${horseDisplayName(stallion)} doesn't belong to that stable anymore.`);
  }

  const mareId = Number(form.mare_id);
  if (!Number.isInteger(mareId)) return back('Choose which mare you are booking.');
  const mare = await getHorse(ctx.env, mareId);
  if (!mare) return notFound();
  const mareStable = await getStableById(ctx.env, mare.owner_stable_id);
  if (!mareStable || mareStable.account_id !== ctx.account!.id) return notFound();

  if (mareStable.id === listing.stable_id) return back('A stallion and mare in the same stable use the ordinary breeding page instead.', mareId);

  const actionsLeft = actionsLeftFor(ctx);
  if (actionsLeft !== null && actionsLeft < ACTION_COSTS.book_stud) return back(turnsRefusalMessage(ctx), mareId);

  const refusal = await validateStudBooking(ctx.env, ctx.config, ctx.world.game_day, listing, ctx.world.season_index, mare, mareStable, stallion);
  if (refusal) return back(refusal, mareId);

  const stallionStable = await getStableById(ctx.env, listing.stable_id);
  if (!stallionStable) return notFound();

  await bookStud(ctx.env, {
    studListing: listing,
    mare,
    mareStableId: mareStable.id,
    mareStableName: mareStable.name,
    mareAccountId: mareStable.account_id,
    stallion,
    stallionStableId: stallionStable.id,
    stallionStableName: stallionStable.name,
    stallionAccountId: stallionStable.account_id,
    gameDay: ctx.world.game_day,
    tickSeq: ctx.world.tick_seq,
    seasonIndex: ctx.world.season_index,
    commissionPercent: ctx.config.values.market_commission_percent,
  });

  await spendAction(ctx.env, ctx.account!.id, ctx.world.tick_seq, ctx.config.values.actions_per_tick, ACTION_COSTS.book_stud);
  return redirect(`/horses/${String(mare.id)}`);
}

export async function studWithdrawRoute(ctx: RequestContext, studListingId: number): Promise<Response> {
  const listing = await getStudListing(ctx.env, studListingId);
  if (!listing) return notFound();
  const stable = await getStableById(ctx.env, listing.stable_id);
  if (!stable || stable.account_id !== ctx.account!.id) return notFound();

  const form = await parseForm(ctx.request);
  await withdrawStudListing(ctx.env, studListingId, listing.stable_id, ctx.world.game_day);

  if (form.return_to === 'horse') return redirect(`/horses/${String(listing.stallion_id)}?stud_notice=${encodeURIComponent('Taken off stud.')}`);
  return redirect(`/market/stud?notice=${encodeURIComponent('Taken off stud.')}`);
}
