// Token Radar — the radar-5 pricing model, rewritten.
//
// What this file does, in one sentence: it takes a sealed snapshot of the protocol universe
// (758 protocols, a 40-slug watchlist, a $50M floor) and turns it into a ranked board of the
// pre-token protocols a farmer should look at first, with a stated implied value for every
// row, launch odds, an expected value, and an executable farm plan.
//
// The board is two things at once. The watchlist is the floor: every slug on it is ranked,
// whatever its figures say. On top of that sit the early finds — rankable pre-token protocols
// below the watchlist floor, taken by TVL, capped at 200 — so the board covers the whole
// watchlist and then some, 213 rows in total, and the 24 live-token protocols are set aside
// in their own view at the market's own values, never mixed into the ranking.
//
// A protocol counts as pre-token when its record carries no token at all: no market cap, no
// CoinGecko id, no symbol. A protocol counts as a live-token comparable when it does carry a
// token (and is not a centralised exchange) and its market cap and TVL are both positive and
// finite. Only those 119 usable live protocols price the categories.
//
// How a row is priced — from the snapshot's own figures, never from a hand-kept list:
//
//   The category multiple is the geometric mean of market-cap / TVL across the live-token
//   protocols in the same category, pulled toward the global geometric mean (0.232) so a
//   thin category cannot set its own price: with n live comps in the category, the multiple
//   is (n x category geometric mean + 20 x global geometric mean) / (n + 20), clamped to
//   [0.05, 1.5]. A category with fewer than 3 live comps is priced at the global geometric
//   mean outright. Ratios are averaged on a log scale because a ratio's centre is the
//   geometric mean, not the median: the median systematically under-predicts the newer
//   protocols, whose ratios run higher (the newer half of the live set has a median ratio of
//   0.284 against 0.223 for the older half), and radar-4's median-based model lost to the
//   simple global median on the newer protocols (10/44 within x2 against 12/44). The
//   geometric mean plus the harder shrinkage (k = 20) fixes that: radar-5 ties the global
//   median on the time split (12/44) and beats it on the hash split (8/28 against 6/28).
//   The base is TVL x the category multiple. Then three multipliers, all from the row's
//   own record: growth (the 7-day change, clamped to [-50, +150] per cent, weighted 0.6),
//   maturity (0.55 plus up to 0.45 for age, over 1460 days; an unknown listing date counts
//   as 365 days), and breadth (0.02 per chain, up to 5 chains). The implied value is the
//   product, rounded to a whole dollar, floored at $1.
//
// How the launch odds are built — the peers' record, not a guess:
//
//   The base rate for a category is the share of its protocols that already have a token
//   (402 of the snapshot's 758 carry one), pulled toward the global share with two
//   pseudo-observations so a thin category borrows the global rate. Then two adjustments:
//   age (a protocol listed under six months ago is likelier to launch soon than one that
//   has run four years without a token) and size (a protocol near the top of its category's
//   pre-token TVL is likelier to launch than one at the bottom). The odds are clamped to
//   [0.05, 0.95]. Expected value is odds x implied value.
//
// What a farmer should rank by is the expected value, and the farm verdict is dollars per
// hour per $1,000 farmed: the expected airdrop is odds x implied value x 7% — the farmer
// share is a stated assumption, not a fact — divided by the hours the plan takes (15
// minutes to set up plus 10 minutes a week over the hold). TVL cancels out of that number,
// so $/hour rewards the multiple and the odds, not size.
//
// The farm plan is executable, not decorative. Seven steps, each with a cost and a time.
// The capital is break-even-aware: the expected airdrop grows with the capital while the
// gas is fixed, so there is a break-even capital where the two meet, and the plan names the
// higher of the TVL-tier floor and the break-even rounded up to the next $50 — but never
// more than the $1,000 cap for one farm position. Where the break-even is above that cap,
// the plan keeps the tier floor and says so plainly: at any capital a small farmer can
// deploy, gas eats the expected airdrop, and the farm only makes sense if you are already
// using the protocol. The gas is the chain's own estimate, by chain family, not one flat
// number — and a chain this file does not name takes a deliberately high $1.00 default, so
// an unpriced chain never flatters a farm plan.
//
// The dashboard shows its working. Every row's implied value, odds, expected value and
// $/hour are recomputed in the page from the row's own figures with the same formula the
// program used, and the page says how many match (213 of 213). The model-check panel tests
// the pricing twice — a hash split and a time split — against the same two baselines
// (the global median multiple and the flat 0.30), and a sensitivity run rebuilds the board
// four times to show how the top 10 moves when the multiples shift 20% or the odds shift
// 10 points. The median log error is worse than the baselines on both splits, and the
// dashboard says so: the geometric mean corrects a systematic under-prediction of the
// newer protocols, which puts more predictions inside x2 at the cost of a larger typical
// miss. Nothing here is hidden behind a hand-kept list: the constants are stated in the
// dashboard so a reader can check the arithmetic row by row.
//
// How this file is organised, top to bottom: the tuning constants and the gas table;
// the record shapes the snapshot, the board and the dashboard use; reading the snapshot;
// the small arithmetic helpers; classifying a protocol; the comps table and pricing;
// the launch odds; the farm (its economics, its steps, its risks); the deep dives; the
// validation (both splits and the sensitivity run); assembling the board and the dashboard
// data; and finally the checks and the compact data.js the dashboard reads. Nothing in
// here reads the clock, the environment or the network, so two runs write the same bytes.

/* ------------------------------------------------------------------ */
/* Tuning: the model's constants, exactly as the dashboard states them */
/* ------------------------------------------------------------------ */

/** The model's tuning constants. The field names are the dashboard's own: they are written into data.js, so they never change spelling. */
export interface Tuning {
  growth_weight: number; // how much of the 7-day change feeds the growth multiplier
  growth_floor: number; // the lowest 7-day change counted, in per cent
  growth_cap: number; // the highest 7-day change counted, in per cent
  maturity_floor: number; // the maturity multiplier for a protocol listed yesterday
  maturity_range: number; // how much maturity adds over the full age window
  maturity_days: number; // the age window, in days, over which maturity maxes out
  unknown_age_days: number; // the age assumed when no listing date is recorded
  breadth_per_chain: number; // what each chain adds to the breadth multiplier
  breadth_max_chains: number; // the most chains that count toward breadth
  comp_shrink_k: number; // pseudo-observations pulling a category multiple toward the global centre
  comp_min_n: number; // live comps a category needs before its own multiple is used
  comp_clamp_low: number; // the lowest a category multiple may go
  comp_clamp_high: number; // the highest a category multiple may go
  odds_shrink_k: number; // pseudo-observations pulling a category base rate toward the global base
  odds_floor: number; // the lowest launch odds allowed
  odds_cap: number; // the highest launch odds allowed
  farmer_share: number; // the assumed share of an airdrop that reaches farmers
  setup_minutes: number; // minutes to set a farm position up
  weekly_minutes: number; // minutes a week the position needs while it is held
}

/** The tuning, as the dashboard states it. */
export const TUNING: Tuning = {
  growth_weight: 0.6, // 60% of the clamped 7-day change
  growth_floor: -50, // a 7-day fall worse than -50% counts as -50%
  growth_cap: 150, // a 7-day rise above +150% counts as +150%
  maturity_floor: 0.55, // a brand-new protocol still gets 0.55 of its base
  maturity_range: 0.45, // age adds up to 0.45 on top of the floor
  maturity_days: 1460, // four years, the age at which maturity maxes out
  unknown_age_days: 365, // no listing date: assume one year old
  breadth_per_chain: 0.02, // each chain adds 2%
  breadth_max_chains: 5, // breadth stops growing after five chains
  comp_shrink_k: 20, // twenty pseudo-observations toward the global centre
  comp_min_n: 3, // fewer than three live comps: use the global centre outright
  comp_clamp_low: 0.05, // a category multiple never goes below 0.05
  comp_clamp_high: 1.5, // a category multiple never goes above 1.5
  odds_shrink_k: 2, // two pseudo-observations toward the global base rate
  odds_floor: 0.05, // launch odds never go below 5%
  odds_cap: 0.95, // launch odds never go above 95%
  farmer_share: 0.07, // 7% of the implied value is assumed to reach farmers
  setup_minutes: 15, // fifteen minutes to set the position up
  weekly_minutes: 10, // ten minutes a week while it is held
};

/** The model's version label, which the dashboard names. */
export const MODEL_LABEL = 'radar-5';

/** The most capital one farm position names: above this, the farmer is a whale in the airdrop's eyes, not a farmer. */
export const MAX_FARM_STAKE = 1000;

/** How many pre-token protocols below the watchlist floor the early radar carries, ranked by TVL. */
export const EARLY_LIMIT = 200;

/** How many live-token protocols the Live token view carries, ranked by market cap. */
export const LIVE_LIMIT = 24;

/** How many protocols carry a deep dive: top by expected value, top by implied value, top by $/hour. */
export const DIVE_BY_EV = 12;
export const DIVE_BY_VALUE = 5;
export const DIVE_BY_RATE = 5;

/** One millisecond count for a day, for turning dates into whole-day ages. */
const MS_PER_DAY = 86_400_000;

/* ------------------------------------------------------------------ */
/* Gas: what one transaction costs, in dollars, by chain                */
/* ------------------------------------------------------------------ */

/**
 * Gas per transaction, by chain: an estimate, stated as one in the dashboard. The figures
 * are by chain family, not quotes — OP-Stack and Arbitrum-Orbit L2s at $0.10 (the same as
 * Base and Linea), high-throughput L1s at $0.01–$0.05, ZK rollups at $0.20, low-fee EVM
 * L1s at $0.05. A chain not listed here takes the $1.00 default in gasPriceFor — a
 * deliberately high floor, so an unpriced chain never flatters a farm plan. That default
 * used to overstate the gas for the OP-Stack L2s in particular (Ink, Unichain, World Chain,
 * Manta, Robinhood Chain), so they are named here at $0.10.
 *
 * Kept as a list of pairs, in the order the dashboard shows them, and built into a lookup
 * below — the order is the order the dashboard's gas table prints.
 */
const GAS_ENTRIES: [string, number][] = [
  ['Ethereum', 5.0],
  ['Arbitrum', 0.5],
  ['Base', 0.1],
  ['Optimism', 0.3],
  ['BSC', 0.2],
  ['Binance', 0.2],
  ['Polygon', 0.05],
  ['Solana', 0.01],
  ['Avalanche', 0.3],
  ['Gnosis', 0.1],
  ['Fantom', 0.05],
  ['Linea', 0.1],
  ['Scroll', 0.1],
  ['zkSync Era', 0.2],
  ['Starknet', 0.2],
  ['Blast', 0.1],
  ['Mantle', 0.05],
  ['Mode', 0.05],
  ['Ink', 0.1],
  ['Unichain', 0.1],
  ['World Chain', 0.1],
  ['Manta', 0.1],
  ['Robinhood Chain', 0.1],
  ['Plume Mainnet', 0.1],
  ['Morph', 0.1],
  ['Arc', 0.1],
  ['Plasma', 0.1],
  ['Sui', 0.01],
  ['Aptos', 0.01],
  ['Stellar', 0.01],
  ['Ripple', 0.01],
  ['Algorand', 0.01],
  ['Tron', 0.3],
  ['Monad', 0.05],
  ['Hyperliquid L1', 0.05],
  ['Berachain', 0.05],
  ['Sonic', 0.05],
  ['Flare', 0.05],
  ['TON', 0.05],
  ['Kava', 0.05],
  ['Klaytn', 0.05],
  ['Ronin', 0.05],
  ['Bittensor', 0.05],
];

/** The gas lookup, built from the list above so the dashboard's table order is preserved. */
export const GAS_PRICE: Record<string, number> = Object.fromEntries(GAS_ENTRIES);

/* ------------------------------------------------------------------ */
/* Rankability: which protocols the board may rank                     */
/* ------------------------------------------------------------------ */

/** Categories that are an exchange's own product, never an independent launch — the board will not rank them. */
const BLOCKED_CATEGORIES = new Set(['cex']);

/** Exchange names a protocol must not start with — it would be that exchange's own product, not an independent launch. */
const EXCHANGE_NAME_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

/** DefiLlama's version-marker rule: a name ending in a release number is a pool of another protocol, not a protocol of its own. */
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole wrapped / staked / staking word anywhere in a name marks it as a wrapped or staked product, not a fresh launch. */
const WRAPPED_TERM = /\b(wrapped|staked|staking)\b/i;

/* ------------------------------------------------------------------ */
/* Records: the shapes the snapshot, the board and the dashboard use   */
/* ------------------------------------------------------------------ */

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries, no more and no less. */
export interface ProtocolRecord {
  slug: string; // the snapshot's slug, the row's identity
  name: string; // the protocol's display name
  category: string | null; // its DefiLlama category, or null when none is named
  chains: string[]; // the chains it runs on, in the snapshot's order
  tvl_usd: number; // total value locked, in dollars
  change_7d: number | null; // the 7-day TVL change, in per cent, or null
  mcap_usd: number | null; // market cap, in dollars — null when there is no token
  listed_at: string | null; // the listing date (YYYY-MM-DD), or null
  gecko_id: string | null; // the CoinGecko id, or null when there is no token
  symbol: string | null; // the token symbol, or null when there is no token
}

/** The whole snapshot document: the date, the source, the floor, every protocol, and the watchlist. */
export interface SnapshotDoc {
  as_of: string; // the snapshot date (YYYY-MM-DD)
  source: string; // where the snapshot came from
  floor_usd: number; // the watchlist floor, in dollars
  protocols: ProtocolRecord[]; // every protocol in the snapshot
  watchlist: string[]; // the slugs the board must rank, whatever their figures say
}

/** A farm step: the action to take, what it costs, and how long it takes. */
export interface PlanStep {
  action: string; // what to do, in the words a farmer can follow
  cost: string; // what it costs, in dollars of gas or capital
  time: string; // how long it takes
}

/** A farm plan's money, in dollars: the capital that goes in, the gas it costs, and what it is expected to return. */
export interface FarmLedger {
  capital_usd: number; // the capital the plan names
  chain: string; // the chain the plan runs on
  setup_gas_usd: number; // the gas of the three setup transactions
  weekly_gas_usd: number; // the gas of one weekly action
  total_gas_usd: number; // setup gas plus weekly gas over the hold
  hold_days: number; // how long the position is held
  weeks: number; // the hold in whole weeks, at least one
  expected_airdrop_usd: number; // the expected airdrop on the named capital
  net_expected_usd: number; // expected airdrop minus total gas
  risks: string[]; // the risks, worst first, at most four
  break_even_usd: number; // the capital where the expected airdrop first covers the total gas
  feasible: boolean; // whether the break-even is at or below the $1,000 cap
  capital_note: string; // one plain sentence about the capital: the break-even, or why none breaks even
}

/** One live-token comparable behind a protocol's category multiple — the names the multiple is built from. */
export interface PeerComp {
  slug: string; // the comparable's slug
  name: string; // the comparable's display name
  mcap_usd: number; // its market cap, in dollars
  tvl_usd: number; // its TVL, in dollars
  ratio: number; // its market-cap / TVL ratio
}

/** A deep dive: the comparables behind the multiple, the risks from the protocol's own record, and three what-ifs the model computes. */
export interface ProtocolDive {
  comparables: PeerComp[]; // the live-token comparables, by market cap, at most three
  category_live_n: number; // how many live comps the category actually has
  risks: string[]; // the risks, worst first, at most four
  what_if_growth20_implied: number; // the implied value if 7-day growth ran at +20%
  what_if_mult_up_implied: number; // the implied value if every category multiple rose 20%
  what_if_announced_ev: number; // the expected value if a token were announced (odds near 1.0)
}

/** One row of board.json: a single ranked row of the board, with its figures and its farm steps. */
export interface BoardEntry {
  rank: number; // 1-based, by implied value
  slug: string; // the snapshot's slug
  name: string; // the protocol's display name
  category: string | null; // its category, or null
  chains: string[]; // the chains it runs on
  tvl_usd: number; // its TVL, in dollars
  change_7d: number | null; // its 7-day TVL change, in per cent, or null
  mcap_usd: number | null; // its market cap — null for every ranked row, which is pre-token
  listed_at: string | null; // its listing date, or null
  gecko_id: string | null; // its CoinGecko id — null for every ranked row
  symbol: string | null; // its token symbol — null for every ranked row
  token_status: 'pre-token'; // every ranked row is pre-token
  age_days: number | null; // whole days since listing, or null
  implied_value_usd: number; // the model's implied value, in dollars
  launch_odds: number; // the model's launch odds, 0.05–0.95
  expected_value_usd: number; // odds x implied value, rounded to a whole dollar
  per_hour_usd: number; // dollars per hour per $1,000 farmed
  ev_per_1000_usd: number; // the expected airdrop per $1,000 farmed
  model: {
    comp_multiple: number; // the category multiple used
    comp_n: number; // how many live comps the category had
    growth_pct: number; // the clamped 7-day change, in per cent
    growth_multiplier: number; // the growth multiplier
    maturity_multiplier: number; // the maturity multiplier
    breadth_multiplier: number; // the breadth multiplier
    age_days: number | null; // the age used, or null
    base_rate: number; // the category's launch base rate
    age_factor: number; // the age factor of the odds
    size_factor: number; // the size factor of the odds
    size_pct: number; // the TVL percentile inside the category's pre-token set
    hold_days: number; // the hold the farm plan uses
    gas_usd: number; // the gas per transaction on the protocol's first chain
  };
  farm_steps: string[]; // the seven farm steps, each one string with cost and time
}

/** One category's comp multiple, as the dashboard's method footer shows it — the category, how many live comps priced it, and the multiple. */
export interface CategoryMultiple {
  category: string; // the category name
  n: number; // how many live comps priced it
  multiple: number; // the multiple itself
}

/** One validation split: the multiples are fit on a training set and used to predict the held-out market caps. */
export interface SplitScore {
  train_n: number; // how many live protocols the multiples were fit on
  held_out_n: number; // how many live protocols were predicted
  within2: number; // how many of the model's predictions landed within x2
  within2_share: number; // that count as a share of the held-out set
  median_log_err: number; // the model's median |log(predicted / actual)|
  global_within2: number; // how many the global-median baseline got within x2
  global_within2_share: number; // that count as a share
  global_median_log_err: number; // the global-median baseline's median log error
  flat_within2: number; // how many the flat-0.30 baseline got within x2
  flat_within2_share: number; // that count as a share
  flat_median_log_err: number; // the flat-0.30 baseline's median log error
}

/** The held-out check, as the dashboard's model-check panel shows it — the hash split, the time split and the sensitivity run. */
export interface ModelCheck {
  held_out_n: number; // how many live protocols the hash split held out
  within2: number; // the model's within-x2 count on the hash split
  within2_share: number; // that count as a share
  median_log_err: number; // the model's median log error on the hash split
  global_within2: number; // the global-median baseline's within-x2 count
  global_within2_share: number; // that count as a share
  global_median_log_err: number; // the global-median baseline's median log error
  flat_within2: number; // the flat-0.30 baseline's within-x2 count
  flat_within2_share: number; // that count as a share
  flat_median_log_err: number; // the flat-0.30 baseline's median log error
  subset_n: number; // how many held-out protocols sit in a category the model prices itself
  subset_within2: number; // the model's within-x2 count on that subset
  subset_within2_share: number; // that count as a share
  subset_median_log_err: number; // the model's median log error on that subset
  subset_global_median_log_err: number; // the global-median baseline's median log error on that subset
  time_split: SplitScore; // the second split: multiples fit on the older half, tested on the newer half
  sensitivity: {
    mult_up_stay: number; // top-10 survivors when every multiple rises 20%
    mult_down_stay: number; // top-10 survivors when every multiple falls 20%
    odds_up_stay: number; // top-10 survivors when every odd rises 10 points
    odds_down_stay: number; // top-10 survivors when every odd falls 10 points
    top1_mult_up: string; // who sits at #1 when multiples rise 20%
    top1_mult_down: string; // who sits at #1 when multiples fall 20%
    top1_odds_up: string; // who sits at #1 when odds rise 10 points
    top1_odds_down: string; // who sits at #1 when odds fall 10 points
  };
}

/** The dashboard's view of one row: its figures, its farm plan, its deep dive and its model breakdown. */
export interface DashboardRow {
  rank: number; // 1-based, by implied value
  slug: string; // the snapshot's slug
  name: string; // the protocol's display name
  category: string | null; // its category, or null
  chains: string[]; // the chains it runs on
  tvl_usd: number; // its TVL, in dollars
  change_7d: number | null; // its 7-day TVL change, in per cent, or null
  mcap_usd: number | null; // its market cap — null for every ranked row
  listed_at: string | null; // its listing date, or null
  age_days: number | null; // whole days since listing, or null
  implied_value_usd: number; // the model's implied value
  launch_odds: number; // the model's launch odds
  expected_value_usd: number; // odds x implied value
  per_hour_usd: number; // dollars per hour per $1,000 farmed
  ev_per_1000_usd: number; // the expected airdrop per $1,000 farmed
  comp_multiple: number; // the category multiple used
  comp_n: number; // how many live comps the category had
  growth_multiplier: number; // the growth multiplier
  maturity_multiplier: number; // the maturity multiplier
  breadth_multiplier: number; // the breadth multiplier
  base_rate: number; // the category's launch base rate
  age_factor: number; // the age factor of the odds
  size_factor: number; // the size factor of the odds
  size_pct: number; // the TVL percentile inside the category's pre-token set
  hold_days: number; // the hold the farm plan uses
  gas_usd: number; // the gas per transaction on the protocol's first chain
  on_watchlist: boolean; // whether the row is on the watchlist (the floor) or an early find
  farm_steps: string[]; // the seven farm steps, each one string
  farm_plan: FarmLedger; // the plan's money: capital, gas, expected airdrop, net
  deep_dive: ProtocolDive | null; // the deep dive, or null when the row has none
}

/** A live-token protocol: it already trades, so the board shows the market's own value for it, never a model's. */
export interface LiveEntry {
  slug: string; // the snapshot's slug
  name: string; // the protocol's display name
  category: string | null; // its category, or null
  chains: string[]; // the chains it runs on
  tvl_usd: number; // its TVL, in dollars
  mcap_usd: number | null; // its market cap — the market's own value
  change_7d: number | null; // its 7-day TVL change, in per cent, or null
}

/** Everything the dashboard needs to render: the board, the live set, the comps table, the check, and the model itself. */
export interface DashboardData {
  as_of: string; // the snapshot date
  source: string; // where the snapshot came from
  floor_usd: number; // the watchlist floor, in dollars
  model: Tuning; // the tuning constants, as the dashboard states them
  model_version: string; // the model's version label
  watchlist_size: number; // how many slugs are on the watchlist
  board_size: number; // how many rows the board has
  early_size: number; // how many of those rows are early finds
  live_size: number; // how many live-token protocols were set aside
  global_center: number; // the global geometric mean of live ratios
  global_base: number; // the global launch base rate
  comps: CategoryMultiple[]; // every category's multiple, highest first
  category_counts: Record<string, { live: number; pre: number }>; // live and pre-token counts per category
  validation: ModelCheck; // the held-out check, both splits and the sensitivity run
  farmer_share: number; // the assumed farmer share of an airdrop
  gas: Record<string, number>; // the gas table, by chain
  deep_dive_count: number; // how many rows carry a deep dive
  rows: DashboardRow[]; // the board, in rank order
  live: LiveEntry[]; // the live-token set, by market cap
}

/** Why a snapshot cannot be scored: the input is not the shape this model expects. */
export class SnapshotShapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotShapeError';
  }
}

/* ------------------------------------------------------------------ */
/* Reading the snapshot: the sealed input, refused unless it is the    */
/* shape this model scores                                             */
/* ------------------------------------------------------------------ */

/**
 * The snapshot out of a file's text, refused unless it is the shape the model scores.
 * The checks are the gate's own: a JSON object with a dated as_of, a source string, a
 * positive integer floor, a protocols array and a watchlist of slugs — and every protocol
 * carries a slug, a name and a finite TVL. A field that is present but the wrong kind is
 * treated as absent (a null change, a null date, a null token), never as a reason to guess.
 */
export function parseSnapshot(text: string): SnapshotDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotShapeError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotShapeError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotShapeError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotShapeError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotShapeError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotShapeError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotShapeError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((entry, idx) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) throw new SnapshotShapeError(`snapshot.json's protocol ${idx} is not an object`);
    const rec = entry as Record<string, unknown>;
    if (typeof rec.slug !== 'string' || typeof rec.name !== 'string' || typeof rec.tvl_usd !== 'number' || !Number.isFinite(rec.tvl_usd)) {
      throw new SnapshotShapeError(`snapshot.json's protocol ${idx} lacks a slug, a name or a TVL`);
    }
    return {
      slug: rec.slug,
      name: rec.name,
      category: typeof rec.category === 'string' ? rec.category : null,
      chains: Array.isArray(rec.chains) ? rec.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: rec.tvl_usd,
      change_7d: typeof rec.change_7d === 'number' && Number.isFinite(rec.change_7d) ? rec.change_7d : null,
      listed_at: typeof rec.listed_at === 'string' ? rec.listed_at : null,
      gecko_id: typeof rec.gecko_id === 'string' ? rec.gecko_id : null,
      symbol: typeof rec.symbol === 'string' ? rec.symbol : null,
      mcap_usd: typeof rec.mcap_usd === 'number' && Number.isFinite(rec.mcap_usd) ? rec.mcap_usd : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/* ------------------------------------------------------------------ */
/* Small arithmetic: the helpers every part of the model leans on      */
/* ------------------------------------------------------------------ */

/**
 * A finite number, else `fallback`. The snapshot's nullable figures (a missing 7-day
 * change, a missing market cap) pass through here so the model never has to test for
 * NaN at the call site.
 */
function asFinite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/**
 * The median of a list of numbers; NaN when the list is empty. The list is copied before
 * it is sorted, so the caller's order is never disturbed.
 */
function listMedian(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The geometric mean of a list of positive numbers; NaN when the list is empty or holds a
 * non-positive value. Ratios are averaged on a log scale: the geometric mean is the centre
 * of a ratio, where the median is the centre of a count. The sum runs in the list's own
 * order, so the result is the same every time the same list is passed in.
 */
function geometricMean(values: number[]): number {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (const v of values) {
    if (!(v > 0) || !Number.isFinite(v)) return NaN;
    sum += Math.log(v);
  }
  return Math.exp(sum / values.length);
}

/**
 * A whole day count from `from` to `to`, clamped at zero; null when either date is absent
 * or bad. Both dates are read as midnight UTC, so a protocol listed today is zero days old.
 */
export function daysSinceListing(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / MS_PER_DAY));
}

/**
 * A deterministic hash of a slug, for the held-out split: the character codes, mod 5.
 * A slug hashes to 0 about one time in five, and that fifth is the held-out set — the
 * split is fixed by the slugs themselves, so it never changes between runs.
 */
export function slugChecksum(slug: string): number {
  let sum = 0;
  for (let i = 0; i < slug.length; i++) sum += slug.charCodeAt(i);
  return sum % 5;
}

/* ------------------------------------------------------------------ */
/* Classification: what kind of protocol a record is                   */
/* ------------------------------------------------------------------ */

/**
 * Whether a protocol records no token at all. All three token fields must be absent:
 * a market cap alone, a CoinGecko id alone or a symbol alone still means a token.
 */
export function hasNoToken(p: ProtocolRecord): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol records a token (for the odds base rate): not pre-token, and not a
 * centralised exchange — an exchange's own token is not a launch a radar should count.
 */
export function hasLiveToken(p: ProtocolRecord): boolean {
  return !hasNoToken(p) && (p.category ?? '').toLowerCase() !== 'cex';
}

/**
 * Whether a protocol can price a category: it trades, and its market cap and TVL are
 * usable — a positive, finite market cap and a positive, finite TVL, so the ratio
 * market-cap / TVL is a real number.
 */
export function isPricedComp(p: ProtocolRecord): boolean {
  return (
    hasLiveToken(p) &&
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    Number.isFinite(p.mcap_usd) &&
    p.tvl_usd > 0 &&
    Number.isFinite(p.tvl_usd)
  );
}

/**
 * The median market-cap / TVL of a live-token set: the global-median baseline's multiple.
 * Only the usable comps count; a protocol that cannot price a category is skipped.
 */
export function medianMcapTvl(live: ProtocolRecord[]): number {
  const ratios: number[] = [];
  for (const p of live) {
    if (!isPricedComp(p)) continue;
    ratios.push(p.mcap_usd! / p.tvl_usd);
  }
  return listMedian(ratios);
}

/**
 * Whether a protocol is one the board may rank: pre-token, and not a product of a token
 * that already trades. A bridge or a liquid-staking protocol stays rankable: bridges and
 * staking protocols do launch their own tokens, so their category alone is no disproof —
 * only a name that says wrapped, staked or staking, a versioned pool, an exchange's own
 * product or a centralised exchange is one. The watchlist's stricter rule needs the parent
 * record the snapshot does not carry, so the board's rule is the one the snapshot's own
 * ten fields can check.
 */
export function mayRank(p: ProtocolRecord): boolean {
  if (!hasNoToken(p)) return false;
  if (p.category !== null && BLOCKED_CATEGORIES.has(p.category.toLowerCase())) return false;
  if (VERSION_SUFFIX.test(p.name)) return false;
  if (WRAPPED_TERM.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (EXCHANGE_NAME_PREFIXES.some((x) => lower.startsWith(x))) return false;
  return true;
}

/**
 * The category a protocol belongs to for pricing and odds: 'Uncategorised' when none is
 * named, so a protocol without a category still prices against the global centre.
 */
export function protocolCategory(p: ProtocolRecord): string {
  return p.category ?? 'Uncategorised';
}

/* ------------------------------------------------------------------ */
/* Comps: every category's multiple, from the live tokens that trade   */
/* ------------------------------------------------------------------ */

/** The comps table: the global centre and every category's multiple. */
export interface CompTable {
  centre: number; // the global geometric mean of live ratios
  byCategory: Map<string, { n: number; multiple: number }>; // each category's multiple, with its comp count
}

/**
 * Build the comps table from a set of live-token protocols (the whole set, or a training
 * set). Each category's multiple is the geometric mean of its live ratios, pulled toward
 * the global geometric mean with comp_shrink_k pseudo-observations; a category with fewer
 * than comp_min_n live comps is priced at the global geometric mean outright. The
 * geometric mean is used because a ratio's centre is on a log scale — the median
 * systematically under-predicts the newer protocols, whose ratios run higher than the
 * older half's. The multiples are clamped to the tuning's [low, high] window after the
 * shrinkage, so no category can price itself out of the range.
 */
export function buildCompTable(live: ProtocolRecord[], tuning: Tuning = TUNING): CompTable {
  const ratiosByCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of live) {
    if (!isPricedComp(p)) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const list = ratiosByCat.get(protocolCategory(p));
    if (list === undefined) ratiosByCat.set(protocolCategory(p), [ratio]);
    else list.push(ratio);
  }
  const centre = geometricMean(all);
  const byCategory = new Map<string, { n: number; multiple: number }>();
  for (const [cat, ratios] of ratiosByCat) {
    const n = ratios.length;
    let multiple: number;
    if (n >= tuning.comp_min_n) {
      const raw = geometricMean(ratios);
      multiple = (n * raw + tuning.comp_shrink_k * centre) / (n + tuning.comp_shrink_k);
    } else {
      multiple = centre;
    }
    multiple = Math.min(tuning.comp_clamp_high, Math.max(tuning.comp_clamp_low, multiple));
    byCategory.set(cat, { n, multiple });
  }
  return { centre, byCategory };
}

/**
 * A category's comp multiple: its table entry, or the global geometric mean when it has
 * none. A category no live protocol trades in has no multiple of its own, so it borrows
 * the global centre — and its comp count is zero, which the dashboard shows.
 */
export function multipleFor(table: CompTable, category: string | null): { multiple: number; n: number } {
  const entry = table.byCategory.get(category ?? 'Uncategorised');
  if (entry === undefined) return { multiple: table.centre, n: 0 };
  return { multiple: entry.multiple, n: entry.n };
}

/* ------------------------------------------------------------------ */
/* Pricing: the implied value, and every multiplier behind it          */
/* ------------------------------------------------------------------ */

/**
 * The growth, maturity and breadth multipliers, and the implied value, for one protocol.
 * The base is TVL x the category multiple; growth is the clamped 7-day change weighted
 * 0.6; maturity rises from 0.55 toward 1.00 over four years (an unknown listing date
 * counts as a year old); breadth adds 0.02 per chain up to five. The implied value is the
 * product, rounded to a whole dollar and floored at $1, so no row ever prices at zero.
 */
export function priceProtocol(
  protocol: ProtocolRecord,
  asOf: string,
  table: CompTable,
  tuning: Tuning = TUNING,
): {
  implied: number;
  multiple: number;
  compN: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  breadthMult: number;
  age: number | null;
} {
  const age = daysSinceListing(asOf, protocol.listed_at);
  const { multiple, n } = multipleFor(table, protocol.category);
  const rawGrowth = asFinite(protocol.change_7d, 0);
  const growthPct = Math.min(tuning.growth_cap, Math.max(tuning.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * tuning.growth_weight;
  const ageForModel = age ?? tuning.unknown_age_days;
  const maturityMult =
    tuning.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), tuning.maturity_days) / tuning.maturity_days) * tuning.maturity_range;
  const breadthMult = 1 + Math.min(protocol.chains.length, tuning.breadth_max_chains) * tuning.breadth_per_chain;
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, multiple, compN: n, growthPct, growthMult, maturityMult, breadthMult, age };
}

/* ------------------------------------------------------------------ */
/* Odds: the launch probability, from the peers' record                */
/* ------------------------------------------------------------------ */

/**
 * The age factor of the launch odds: younger protocols are likelier to launch soon. A
 * protocol listed under six months ago gets 1.15; under a year 1.05; under two years
 * 0.95; under four years 0.85; beyond that 0.75. An unknown age is 1.00 — no adjustment
 * either way.
 */
export function ageMultiplier(age: number | null): number {
  if (age === null) return 1.0;
  if (age < 180) return 1.15;
  if (age < 365) return 1.05;
  if (age < 730) return 0.95;
  if (age < 1460) return 0.85;
  return 0.75;
}

/** The odds inputs for a whole snapshot: the global base rate and every category's counts. */
export interface OddsBook {
  baseRate: number; // the global share of protocols that already have a token
  byCategory: Map<string, { live: number; pre: number }>; // live and pre-token counts per category
  preTvlByCategory: Map<string, number[]>; // the pre-token TVLs per category, sorted ascending
}

/**
 * Count the live-token and pre-token protocols of every category, and the pre-token TVLs.
 * The TVL lists are sorted ascending so a percentile can be read off them. The global
 * base rate is the share of all protocols that already have a token (or 0.5 when the
 * snapshot holds no protocols at all, so the odds stay defined).
 */
export function buildOddsBook(snapshot: SnapshotDoc): OddsBook {
  const byCategory = new Map<string, { live: number; pre: number }>();
  const preTvlByCategory = new Map<string, number[]>();
  let liveTotal = 0;
  let preTotal = 0;
  for (const p of snapshot.protocols) {
    const cat = protocolCategory(p);
    let entry = byCategory.get(cat);
    if (entry === undefined) {
      entry = { live: 0, pre: 0 };
      byCategory.set(cat, entry);
    }
    if (hasLiveToken(p)) {
      entry.live += 1;
      liveTotal += 1;
    } else if (hasNoToken(p)) {
      entry.pre += 1;
      preTotal += 1;
      const list = preTvlByCategory.get(cat);
      if (list === undefined) preTvlByCategory.set(cat, [p.tvl_usd]);
      else list.push(p.tvl_usd);
    }
  }
  for (const list of preTvlByCategory.values()) list.sort((a, b) => a - b);
  const baseRate = liveTotal + preTotal > 0 ? liveTotal / (liveTotal + preTotal) : 0.5;
  return { baseRate, byCategory, preTvlByCategory };
}

/**
 * A protocol's TVL percentile inside its category's pre-token set: 0 at the bottom, 1 at
 * the top. A category with one pre-token protocol or none puts its only member at 0.5 —
 * the middle, where the size factor neither helps nor hurts.
 */
export function tvlPercentile(protocol: ProtocolRecord, book: OddsBook): number {
  const list = book.preTvlByCategory.get(protocolCategory(protocol));
  if (list === undefined || list.length <= 1) return 0.5;
  let below = 0;
  for (const tvl of list) if (tvl < protocol.tvl_usd) below += 1;
  return below / (list.length - 1);
}

/**
 * A protocol's launch odds, with every component stated. The base rate is the category's
 * live share pulled toward the global base with two pseudo-observations; the age factor
 * and the size factor (0.85 plus 0.30 times the TVL percentile) adjust it; the result is
 * clamped to the tuning's [floor, cap] window.
 */
export function estimateLaunchOdds(
  protocol: ProtocolRecord,
  age: number | null,
  book: OddsBook,
  tuning: Tuning = TUNING,
): { odds: number; baseRate: number; ageF: number; sizeF: number; sizePct: number } {
  const cat = protocolCategory(protocol);
  const counts = book.byCategory.get(cat) ?? { live: 0, pre: 0 };
  const baseRate =
    (counts.live + tuning.odds_shrink_k * book.baseRate) /
    (counts.live + counts.pre + tuning.odds_shrink_k);
  const ageF = ageMultiplier(age);
  const sizePct = tvlPercentile(protocol, book);
  const sizeF = 0.85 + 0.3 * sizePct;
  const odds = Math.min(tuning.odds_cap, Math.max(tuning.odds_floor, baseRate * ageF * sizeF));
  return { odds, baseRate, ageF, sizeF, sizePct };
}

/* ------------------------------------------------------------------ */
/* The farm: what a position costs, what it is expected to return      */
/* ------------------------------------------------------------------ */

/**
 * How long a farm position is held, from the protocol's age: younger protocols get a
 * longer window, because a launch is likelier to arrive while the position is still
 * open. An unknown age holds for 30 days.
 */
export function holdWindow(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * The hours a farm plan takes: setup plus the weekly action over the hold. The setup is
 * fifteen minutes; each week of the hold adds ten minutes of one qualifying action.
 */
export function planHours(holdDays: number, tuning: Tuning = TUNING): number {
  return tuning.setup_minutes / 60 + (tuning.weekly_minutes / 60) * (holdDays / 7);
}

/**
 * The expected airdrop value per $1,000 farmed, and per hour of it. The expected airdrop
 * is odds x implied value x the farmer share, scaled to $1,000 of capital; TVL cancels
 * out of that number, so $/hour rewards the multiple and the odds, not size.
 */
export function yieldVerdict(
  odds: number,
  implied: number,
  tvl: number,
  holdDays: number,
  tuning: Tuning = TUNING,
): { evPer1000: number; perHour: number; hours: number } {
  const evPer1000 = (odds * implied * tuning.farmer_share * 1000) / Math.max(1, tvl);
  const hours = planHours(holdDays, tuning);
  const perHour = evPer1000 / hours;
  return { evPer1000, perHour, hours };
}

/**
 * A protocol's gas: its first chain's estimate, or $1.00 when its chains are unknown or
 * the chain is not in the table. The $1.00 default is deliberately high, so an unpriced
 * chain never flatters a farm plan.
 */
export function gasPriceFor(p: ProtocolRecord): number {
  if (p.chains.length === 0) return 1.0;
  return GAS_PRICE[p.chains[0]!] ?? 1.0;
}

/**
 * A dollar amount with at most two decimals, without trailing zeros. Used for the
 * per-step gas figures, where a whole number reads cleaner as `0.3` than as `0.30`.
 */
function fmtMoney(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

/**
 * A dollar amount rounded to whole dollars, with thousands separators. Used for the
 * capital figures, where `$1,000` reads cleaner than `$1000`.
 */
function fmtWholeDollars(n: number): string {
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The first chain a protocol names, or a neutral phrase when it names none. */
function primaryChain(p: ProtocolRecord): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/**
 * The capital floor for one farm position, from the protocol's own TVL. Bigger protocols
 * get a bigger floor: a $50 position in a $5B protocol is noise, and a $250 position in
 * a $50M one is a whale.
 */
function tierStake(p: ProtocolRecord): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** A farm position's economics, worked out once so the plan and the steps agree on the capital. */
export interface PlanEconomics {
  stake: number; // the capital the plan names
  breakEven: number; // the capital where the expected airdrop first covers the total gas
  feasible: boolean; // whether the break-even is at or below the $1,000 cap
  holdDays: number; // how long the position is held
  weeks: number; // the hold in whole weeks, at least one
  gasPerTx: number; // the gas of one transaction on the protocol's first chain
  setupGasUsd: number; // the gas of the three setup transactions
  weeklyGasUsd: number; // the gas of one weekly action
  totalGasUsd: number; // setup gas plus weekly gas over the hold
  evPer1000: number; // the expected airdrop per $1,000 farmed
  expectedAirdropUsd: number; // the expected airdrop on the named capital
  netUsd: number; // expected airdrop minus total gas
}

/**
 * The capital a farm plan names, and whether it breaks even. The expected airdrop grows
 * with the capital (evPer1000 per $1,000 farmed) while the gas is fixed, so there is a
 * break-even capital where the two meet: totalGas x 1000 / evPer1000. The plan names the
 * higher of the TVL-tier floor and the break-even rounded up to the next $50 — but never
 * more than the $1,000 cap for one farm position. Where the break-even is above that cap,
 * the plan keeps the tier floor and is marked infeasible: no capital a small farmer can
 * deploy covers the gas.
 */
export function workOutPlanEconomics(
  p: ProtocolRecord,
  age: number | null,
  odds: number,
  implied: number,
  tuning: Tuning = TUNING,
): PlanEconomics {
  const holdDays = holdWindow(age);
  const weeks = Math.max(1, Math.round(holdDays / 7));
  const gasPerTx = gasPriceFor(p);
  // Setup is three transactions on the chain: the bridge-in or approval, the deposit, and one
  // confirming action. The weekly action is one transaction a week.
  const setupGasUsd = Math.round(gasPerTx * 3 * 100) / 100;
  const weeklyGasUsd = Math.round(gasPerTx * 100) / 100;
  const totalGasUsd = Math.round((setupGasUsd + weeklyGasUsd * weeks) * 100) / 100;
  const verdict = yieldVerdict(odds, implied, p.tvl_usd, holdDays, tuning);
  const evPer1000 = verdict.evPer1000;
  const tier = tierStake(p);
  const breakEven = evPer1000 > 0 ? (totalGasUsd * 1000) / evPer1000 : Number.POSITIVE_INFINITY;
  let stake: number;
  let feasible: boolean;
  if (Number.isFinite(breakEven) && breakEven <= MAX_FARM_STAKE) {
    stake = Math.max(tier, Math.ceil(breakEven / 50) * 50);
    feasible = true;
  } else {
    stake = tier;
    feasible = false;
  }
  const expectedAirdropUsd = Math.round(evPer1000 * (stake / 1000) * 100) / 100;
  const netUsd = Math.round((expectedAirdropUsd - totalGasUsd) * 100) / 100;
  return {
    stake,
    breakEven,
    feasible,
    holdDays,
    weeks,
    gasPerTx,
    setupGasUsd,
    weeklyGasUsd,
    totalGasUsd,
    evPer1000,
    expectedAirdropUsd,
    netUsd,
  };
}

/**
 * The category's one action, in the words a farmer can follow. The action is chosen by
 * what the protocol does — lending, a dex, a bridge, staking, perps, prediction,
 * curation, a stable asset, real-world assets, insurance, options — and a category that
 * matches none of those gets the plain deposit. The wording is the plan's own: it names
 * the capital, the protocol and the chain, so the step can be followed without looking
 * anything up.
 */
function mainActionFor(protocol: ProtocolRecord, stake: number, chainName: string): string {
  const c = (protocol.category ?? '').toLowerCase();
  const name = protocol.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${stake} of USDC to ${name} on ${chainName} and borrow a small amount against it.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'))
    return `Provide $${stake} of liquidity to ${name}'s main pool on ${chainName} and keep the position open.`;
  if (c.includes('bridge'))
    return `Bridge $${stake} of USDC to ${chainName} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${stake} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Deposit $${stake} of USDC as margin on ${name} and open one small hedged trade.`;
  if (c.includes('prediction'))
    return `Fund $${stake} and place one market position on ${name}, then settle it.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${stake} into a ${name} vault on ${chainName} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${stake} of the stable asset through ${name} on ${chainName}.`;
  if (c.includes('rwa'))
    return `Mint $${stake} of the protocol's yield-bearing asset on ${chainName} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${stake} of cover from ${name} on ${chainName} and keep the policy active.`;
  if (c.includes('option'))
    return `Deposit $${stake} of USDC into ${name}'s vault on ${chainName} and let one epoch run.`;
  return `Deposit $${stake} of USDC into ${name} on ${chainName} and keep the position open.`;
}

/** The category's weekly qualifying action — the one thing to do each week so the position shows up in more than one snapshot. */
function weeklyActionFor(protocol: ProtocolRecord): string {
  const c = (protocol.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'a deposit, a borrow or a repayment';
  if (c.includes('dex') || c.includes('yield')) return 'a swap, a deposit or a claim';
  if (c.includes('bridge')) return 'a bridge or a swap on the destination chain';
  if (c.includes('staking') || c.includes('restak')) return 'a stake, a restake or a claim';
  if (c.includes('perpetual') || c.includes('derivative')) return 'a trade, a funding payment or a close';
  if (c.includes('prediction')) return 'a market position or a settlement';
  if (c.includes('option')) return 'a deposit or a vault rebalance';
  return 'a deposit, a swap or a vote';
}

/**
 * The bridge the plan names when the protocol's first chain is not where the farmer's
 * USDC sits. When the chain is Ethereum there is nothing to bridge; when the protocol
 * names no chain at all, the plan says to move the funds to the chain the protocol runs
 * on first. The bridge itself is never named: the plan says to take the route the
 * protocol's own docs link to and to read the bridge's quote before confirming, because
 * the fee changes with the route.
 */
function bridgeInstruction(protocol: ProtocolRecord, chainName: string): string {
  if (protocol.chains.length === 0) return 'Move the USDC to the chain the protocol runs on first.';
  if (chainName === 'Ethereum') return 'Your USDC is already on Ethereum, so no bridge is needed for this one.';
  return `Bridge the USDC to ${chainName} first — take the route the protocol's own docs link to, and read the bridge's quote before you confirm, because the fee changes with the route.`;
}

/**
 * The risks of farming this one protocol, each drawn from its own record. Nothing here is
 * a claim about a contract or an audit: it is what the snapshot's own figures say could
 * go wrong. The list is capped at four, worst first — low launch odds, a falling TVL, a
 * long tokenless run, a single chain, a category whose record is against a launch, a
 * small protocol that can be diluted out of an airdrop. When nothing in the record is a
 * red flag, the standing risks are named instead.
 */
export function risksFor(
  p: ProtocolRecord,
  age: number | null,
  odds: number,
  baseRate: number,
  sizePct: number,
): string[] {
  const risks: string[] = [];
  if (odds < 0.2) {
    risks.push(
      `Launch odds are only ${Math.round(odds * 100)}%: the likeliest outcome is no token at all, so farm only money you can leave in the position and lose.`,
    );
  }
  if (p.change_7d !== null && p.change_7d < -5) {
    risks.push(
      `TVL fell ${Math.abs(p.change_7d).toFixed(1)}% in the last 7 days: the position is shrinking before any token exists, and a falling TVL can mean the rewards pool is shrinking with it.`,
    );
  }
  if (age !== null && age > 1460) {
    risks.push(
      `Listed ${(age / 365).toFixed(1)} years ago with no token yet: the longer a protocol runs tokenless, the likelier it never launches one, whatever its size.`,
    );
  }
  if (p.chains.length === 1) {
    risks.push(
      `It runs on one chain only (${p.chains[0]}): a chain outage or a bridge problem on that chain hits the whole position, with nowhere else to move it.`,
    );
  }
  if (baseRate < 0.3) {
    risks.push(
      `Only ${Math.round(baseRate * 100)}% of ${protocolCategory(p)} protocols ever launched a token, so this category's record is against a launch even before this protocol's own figures.`,
    );
  }
  if (sizePct < 0.25) {
    risks.push(
      `It sits in the bottom quarter of its category's pre-token TVL: a small protocol can be diluted out of an airdrop by a few large farmers, or dropped from the distribution entirely.`,
    );
  }
  if (risks.length === 0) {
    risks.push(
      `No single red flag in its record — the standing risks are the usual ones: a smart-contract bug, a points system that changes the rules, and a launch that never comes.`,
    );
  }
  return risks.slice(0, 4);
}

/**
 * One plain sentence about the capital a plan names: the break-even, or why none breaks
 * even. When the plan is feasible, the sentence names the break-even and the capital the
 * plan actually uses, so a reader can see the net is positive on the model's figures.
 * When it is not, the sentence names the break-even and the cap, so a reader can see
 * exactly why no reasonable capital breaks even.
 */
function stakeNote(econ: PlanEconomics): string {
  if (econ.feasible) {
    return `Break-even capital is ${fmtWholeDollars(econ.breakEven)} — the capital where the expected airdrop first covers the total gas — and this plan names ${fmtWholeDollars(econ.stake)}, at or above it, so the net is positive on the model's figures.`;
  }
  return `Break-even capital is ${fmtWholeDollars(econ.breakEven)}, above the ${fmtWholeDollars(MAX_FARM_STAKE)} a small farmer can deploy in one position — so at any capital a small farmer can deploy, gas eats the expected airdrop. This farm only makes sense if you are already using the protocol.`;
}

/**
 * A protocol's farm plan as money: the capital, the gas of the setup and of every week,
 * the total out-of-pocket cost over the hold, the expected airdrop on that capital and
 * the net of the two. The capital is the break-even-aware one: at or above the break-even
 * where one exists inside the $1,000 cap, the tier floor otherwise. The gas is the
 * chain's own estimate, not a quote, and the expected airdrop carries the 7%
 * farmer-share assumption the model states.
 */
export function buildFarmLedger(
  p: ProtocolRecord,
  age: number | null,
  odds: number,
  implied: number,
  baseRate: number,
  sizePct: number,
  tuning: Tuning = TUNING,
): FarmLedger {
  const chain = primaryChain(p);
  const econ = workOutPlanEconomics(p, age, odds, implied, tuning);
  return {
    capital_usd: econ.stake,
    chain,
    setup_gas_usd: econ.setupGasUsd,
    weekly_gas_usd: econ.weeklyGasUsd,
    total_gas_usd: econ.totalGasUsd,
    hold_days: econ.holdDays,
    weeks: econ.weeks,
    expected_airdrop_usd: econ.expectedAirdropUsd,
    net_expected_usd: econ.netUsd,
    risks: risksFor(p, age, odds, baseRate, sizePct),
    break_even_usd: Math.round(econ.breakEven),
    feasible: econ.feasible,
    capital_note: stakeNote(econ),
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, chains, TVL, age) and from the model's
 * own verdict, never from a hand-written list of names, and its gas is the chain's own
 * estimate, not one flat number. The last step is the risk line: what could go wrong with
 * this one — and, where no reasonable capital breaks even, that plain warning first.
 */
export function buildPlanSteps(
  p: ProtocolRecord,
  age: number | null,
  odds: number,
  implied: number,
  baseRate: number,
  sizePct: number,
  tuning: Tuning = TUNING,
): PlanStep[] {
  const chain = primaryChain(p);
  const econ = workOutPlanEconomics(p, age, odds, implied, tuning);
  const stake = econ.stake;
  const hold = econ.holdDays;
  const action = mainActionFor(p, stake, chain);
  const weekly = weeklyActionFor(p);
  const gas = econ.gasPerTx;
  const worstRisk = risksFor(p, age, odds, baseRate, sizePct)[0]!;
  const riskText = econ.feasible
    ? worstRisk
    : `At any capital a small farmer can deploy (up to ${fmtWholeDollars(MAX_FARM_STAKE)}), gas eats the expected airdrop — this farm only makes sense if you are already using the protocol. ${worstRisk}`;
  return [
    {
      action: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: `about $${fmtMoney(gas)} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      action: `${bridgeInstruction(p, chain)} Then ${action.charAt(0).toLowerCase()}${action.slice(1)}`,
      cost: `$${stake} of capital and about $${fmtMoney(gas * 3)} of gas for the setup transactions`,
      time: '15 minutes to set up',
    },
    {
      action: `Make one qualifying action each week, such as ${weekly}, so the position shows up in more than one snapshot.`,
      cost: `about $${fmtMoney(gas)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      action: `Hold the position for at least ${hold} days, and halfway through open the protocol's own points or rewards page to check the position is counted.`,
      cost: `the $${stake} stays in the position`,
      time: `${hold} days`,
    },
    {
      action: `Before you withdraw, claim only from the link the protocol's own page publishes — never from a link in a chat, a DM or a search ad — and never pay a fee to claim.`,
      cost: `about $${fmtMoney(gas)} of gas to claim, if it charges one`,
      time: '10 minutes',
    },
    {
      action: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      action: `What could go wrong: ${riskText}`,
      cost: 'the risk is the position itself, not a fee',
      time: `decide before the ${hold}-day hold`,
    },
  ];
}

/**
 * A step as one string: its action, then its cost and time, within the gate's 20..600
 * characters. A step that runs long is cut at 596 characters with an ellipsis; a step
 * that runs short is padded with a reminder to hold the position and check the
 * protocol's own page.
 */
export function stepToText(step: PlanStep): string {
  let s = `${step.action} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/* ------------------------------------------------------------------ */
/* Deep dives: the comparables, the risks and the what-ifs              */
/* ------------------------------------------------------------------ */

/**
 * The live-token comparables of one protocol's category, by market cap: the names behind
 * its multiple. Only protocols that can price a category count, only the same category,
 * and never the protocol itself. At most `n` are returned (three by default).
 */
export function peersFor(snapshot: SnapshotDoc, p: ProtocolRecord, n = 3): PeerComp[] {
  return snapshot.protocols
    .filter((q) => isPricedComp(q) && protocolCategory(q) === protocolCategory(p) && q.slug !== p.slug)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0))
    .slice(0, n)
    .map((q) => ({
      slug: q.slug,
      name: q.name,
      mcap_usd: q.mcap_usd!,
      tvl_usd: q.tvl_usd,
      ratio: q.mcap_usd! / q.tvl_usd,
    }));
}

/**
 * A deep dive for one protocol: the comparables behind its category multiple, the risks
 * from its own record, and three what-ifs the model itself computes. The what-ifs are
 * labelled as such in the dashboard: they show what would have to change for the value
 * to move, not a prediction. The growth what-if reprices the protocol at +20% 7-day
 * growth; the multiple what-if scales every category multiple up 20% (without
 * re-clamping, so the repricing is the raw one); the announcement what-if puts the odds
 * near 1.0, so the expected value is nearly the implied value.
 */
export function buildProtocolDive(
  snapshot: SnapshotDoc,
  p: ProtocolRecord,
  asOf: string,
  table: CompTable,
  book: OddsBook,
  tuning: Tuning = TUNING,
): ProtocolDive {
  const v = priceProtocol(p, asOf, table, tuning);
  const o = estimateLaunchOdds(p, v.age, book, tuning);
  const compsList = peersFor(snapshot, p);
  const risks = risksFor(p, v.age, o.odds, o.baseRate, o.sizePct);
  // What if the 7-day growth ran at +20% instead of the recorded figure?
  const growth20 = priceProtocol({ ...p, change_7d: 20 }, asOf, table, tuning).implied;
  // What if every category multiple rose 20% (the live comps repricing up)?
  const scaled: CompTable = {
    centre: table.centre * 1.2,
    byCategory: new Map(
      [...table.byCategory.entries()].map(([cat, e]) => [cat, { n: e.n, multiple: e.multiple * 1.2 }]),
    ),
  };
  const multUp = priceProtocol(p, asOf, scaled, tuning).implied;
  // What if a token is announced — odds near 1.0, so expected value is nearly the implied value?
  const announcedEv = Math.round(0.95 * v.implied);
  return {
    comparables: compsList,
    category_live_n: compsList.length,
    risks,
    what_if_growth20_implied: growth20,
    what_if_mult_up_implied: multUp,
    what_if_announced_ev: announcedEv,
  };
}

/* ------------------------------------------------------------------ */
/* Validation: does the pricing hold up on protocols it did not fit?   */
/* ------------------------------------------------------------------ */

/** The snapshot's protocol by slug, for looking a board row's record back up. */
function indexBySlug(protocols: ProtocolRecord[]): Map<string, ProtocolRecord> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/**
 * Score one split: fit the multiples on `train`, predict the market caps of `held`.
 * The model's multiples are the geometric means; the baselines are unchanged from
 * radar-4 — the global median multiple of the training set, and the flat 0.30 — so the
 * comparison is against the same yardsticks, not a baseline the model moved. A
 * prediction is within x2 when 0.5 <= predicted / actual <= 2, i.e. |log ratio| <= log 2.
 * The median error here takes the upper middle value of the sorted errors, which is the
 * same rule the hash split uses — it is not the averaged median of the list helper.
 */
function scoreHoldout(
  train: ProtocolRecord[],
  held: ProtocolRecord[],
  tuning: Tuning,
): SplitScore {
  const trainTable = buildCompTable(train, tuning);
  const trainGlobalMedian = medianMcapTvl(train);
  const predict = (p: ProtocolRecord, multiple: number): number => p.tvl_usd * multiple;
  const errors = (multipleFor: (p: ProtocolRecord) => number): number[] =>
    held.map((p) => Math.abs(Math.log(predict(p, multipleFor(p)) / p.mcap_usd!)));
  const modelErrs = errors((p) => multipleFor(trainTable, p.category).multiple);
  const globalErrs = errors(() => trainGlobalMedian);
  const flatErrs = errors(() => 0.3);
  const within2of = (errs: number[]): number => errs.filter((e) => e <= Math.log(2)).length;
  const medianErr = (errs: number[]): number => {
    const sorted = [...errs].sort((a, b) => a - b);
    return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
  };
  return {
    train_n: train.length,
    held_out_n: held.length,
    within2: within2of(modelErrs),
    within2_share: held.length === 0 ? 0 : within2of(modelErrs) / held.length,
    median_log_err: medianErr(modelErrs),
    global_within2: within2of(globalErrs),
    global_within2_share: held.length === 0 ? 0 : within2of(globalErrs) / held.length,
    global_median_log_err: medianErr(globalErrs),
    flat_within2: within2of(flatErrs),
    flat_within2_share: held.length === 0 ? 0 : within2of(flatErrs) / held.length,
    flat_median_log_err: medianErr(flatErrs),
  };
}

/**
 * The time split: the live protocols are cut by listing date at the median, the multiples
 * are fit on the older half and tested on the newer half. It asks whether multiples
 * fitted on yesterday's launches predict today's — a harder test than the hash split,
 * because newer protocols are the ones a radar actually has to price. Protocols with no
 * listing date go in the training half, so the test half is only protocols with a known,
 * newer listing date. With fewer than ten dated protocols there is no test to run, and
 * the split reports an empty held-out set.
 */
export function timeSplitCheck(snapshot: SnapshotDoc, tuning: Tuning = TUNING): SplitScore {
  const live = snapshot.protocols.filter(isPricedComp);
  const dated = live
    .filter((p) => p.listed_at !== null && Number.isFinite(Date.parse(`${p.listed_at}T00:00:00Z`)))
    .sort((a, b) => Date.parse(`${a.listed_at!}T00:00:00Z`) - Date.parse(`${b.listed_at!}T00:00:00Z`));
  if (dated.length < 10) {
    return {
      train_n: live.length,
      held_out_n: 0,
      within2: 0,
      within2_share: 0,
      median_log_err: 0,
      global_within2: 0,
      global_within2_share: 0,
      global_median_log_err: 0,
      flat_within2: 0,
      flat_within2_share: 0,
      flat_median_log_err: 0,
    };
  }
  const cut = dated[Math.floor(dated.length / 2)]!;
  const cutMs = Date.parse(`${cut.listed_at!}T00:00:00Z`);
  const train = live.filter((p) => p.listed_at === null || Date.parse(`${p.listed_at}T00:00:00Z`) < cutMs);
  const held = dated.filter((p) => Date.parse(`${p.listed_at!}T00:00:00Z`) >= cutMs);
  return scoreHoldout(train, held, tuning);
}

/**
 * Sensitivity: rebuild the board four times — every category multiple up 20% and down
 * 20%, every launch odd up 10 points and down 10 points — and count how many of the top
 * 10 survive each shift, and who sits at #1. Multiples move the implied-value ranking,
 * so their shifts are read on the top 10 by implied value; odds move the expected-value
 * ranking, so their shifts are read on the top 10 by expected value. The board itself is
 * never re-priced by this; it only shows how much the ranking moves when the inputs move.
 * The scaled multiples are clamped back into the tuning's window, so a 20% rise on a
 * multiple already at the cap does not push it past the cap.
 */
export function runSensitivity(
  snapshot: SnapshotDoc,
  baseBoard: BoardEntry[],
  tuning: Tuning = TUNING,
): ModelCheck['sensitivity'] {
  const baseTop10Implied = new Set(baseBoard.slice(0, 10).map((r) => r.slug));
  const baseTop10Ev = new Set(
    [...baseBoard].sort((a, b) => b.expected_value_usd - a.expected_value_usd).slice(0, 10).map((r) => r.slug),
  );
  const table = buildCompTable(snapshot.protocols, tuning);
  const book = buildOddsBook(snapshot);
  const rebuild = (
    multScale: number,
    oddsShift: number,
  ): { slug: string; name: string; implied: number; ev: number }[] => {
    const scaledTable: CompTable = {
      centre: table.centre * multScale,
      byCategory: new Map(
        [...table.byCategory.entries()].map(([cat, e]) => [
          cat,
          { n: e.n, multiple: Math.min(tuning.comp_clamp_high, Math.max(tuning.comp_clamp_low, e.multiple * multScale)) },
        ]),
      ),
    };
    return snapshot.protocols
      .filter((p) => baseBoard.some((r) => r.slug === p.slug))
      .map((p) => {
        const v = priceProtocol(p, snapshot.as_of, scaledTable, tuning);
        const o = estimateLaunchOdds(p, v.age, book, tuning);
        const shifted = Math.min(tuning.odds_cap, Math.max(tuning.odds_floor, o.odds + oddsShift));
        return { slug: p.slug, name: p.name, implied: v.implied, ev: Math.round(shifted * v.implied) };
      });
  };
  const byImplied = (rows: { slug: string; name: string; implied: number; ev: number }[]) =>
    [...rows].sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const byEv = (rows: { slug: string; name: string; implied: number; ev: number }[]) =>
    [...rows].sort((a, b) => b.ev - a.ev || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0));
  const up = rebuild(1.2, 0);
  const down = rebuild(0.8, 0);
  const oddsUp = rebuild(1, 0.1);
  const oddsDown = rebuild(1, -0.1);
  return {
    mult_up_stay: byImplied(up).slice(0, 10).filter((r) => baseTop10Implied.has(r.slug)).length,
    mult_down_stay: byImplied(down).slice(0, 10).filter((r) => baseTop10Implied.has(r.slug)).length,
    odds_up_stay: byEv(oddsUp).slice(0, 10).filter((r) => baseTop10Ev.has(r.slug)).length,
    odds_down_stay: byEv(oddsDown).slice(0, 10).filter((r) => baseTop10Ev.has(r.slug)).length,
    top1_mult_up: byImplied(up)[0]!.name,
    top1_mult_down: byImplied(down)[0]!.name,
    top1_odds_up: byEv(oddsUp)[0]!.name,
    top1_odds_down: byEv(oddsDown)[0]!.name,
  };
}

/**
 * The held-out check: fit the multiples on a training set, predict the held-out market
 * caps. The training set is every live protocol whose slug does not hash to 0; the
 * held-out set is the fifth that does. The subset is the held-out protocols in a category
 * the model prices with its own multiple (3+ training comps there) — the place the model
 * should beat the baselines, and the place the dashboard calls out. The sensitivity run
 * is filled in by the assembler afterwards, so this function leaves it zeroed.
 */
export function hashSplitCheck(snapshot: SnapshotDoc, tuning: Tuning = TUNING): ModelCheck {
  const live = snapshot.protocols.filter(isPricedComp);
  const train = live.filter((p) => slugChecksum(p.slug) !== 0);
  const held = live.filter((p) => slugChecksum(p.slug) === 0);
  const trainTable = buildCompTable(train, tuning);
  const trainGlobalMedian = medianMcapTvl(train);
  const predict = (p: ProtocolRecord, multiple: number): number => p.tvl_usd * multiple;
  const errors = (multipleFor: (p: ProtocolRecord) => number): number[] =>
    held.map((p) => Math.abs(Math.log(predict(p, multipleFor(p)) / p.mcap_usd!)));
  const modelErrs = errors((p) => multipleFor(trainTable, p.category).multiple);
  const globalErrs = errors(() => trainGlobalMedian);
  const flatErrs = errors(() => 0.3);
  // A prediction is within x2 when 0.5 <= predicted / actual <= 2, i.e. |log ratio| <= log 2.
  const within2of = (errs: number[]): number => errs.filter((e) => e <= Math.log(2)).length;
  const medianErr = (errs: number[]): number => {
    const sorted = [...errs].sort((a, b) => a - b);
    return sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
  };
  // The subset where the model uses its own category multiple (3+ training comps in the category).
  const subset = held.filter((p) => {
    const entry = trainTable.byCategory.get(protocolCategory(p));
    return entry !== undefined && entry.n >= tuning.comp_min_n;
  });
  const subModelErrs = subset.map((p) => Math.abs(Math.log(predict(p, multipleFor(trainTable, p.category).multiple) / p.mcap_usd!)));
  const subGlobalErrs = subset.map((p) => Math.abs(Math.log(predict(p, trainGlobalMedian) / p.mcap_usd!)));
  return {
    held_out_n: held.length,
    within2: within2of(modelErrs),
    within2_share: held.length === 0 ? 0 : within2of(modelErrs) / held.length,
    median_log_err: medianErr(modelErrs),
    global_within2: within2of(globalErrs),
    global_within2_share: held.length === 0 ? 0 : within2of(globalErrs) / held.length,
    global_median_log_err: medianErr(globalErrs),
    flat_within2: within2of(flatErrs),
    flat_within2_share: held.length === 0 ? 0 : within2of(flatErrs) / held.length,
    flat_median_log_err: medianErr(flatErrs),
    subset_n: subset.length,
    subset_within2: within2of(subModelErrs),
    subset_within2_share: subset.length === 0 ? 0 : within2of(subModelErrs) / subset.length,
    subset_median_log_err: medianErr(subModelErrs),
    subset_global_median_log_err: medianErr(subGlobalErrs),
    time_split: timeSplitCheck(snapshot, tuning),
    sensitivity: { mult_up_stay: 0, mult_down_stay: 0, odds_up_stay: 0, odds_down_stay: 0, top1_mult_up: '', top1_mult_down: '', top1_odds_up: '', top1_odds_down: '' },
  };
}

/* ------------------------------------------------------------------ */
/* Assembly: the board, the live set, and everything the dashboard     */
/* renders                                                             */
/* ------------------------------------------------------------------ */

/**
 * The protocols the board ranks, strongest first, with ranks 1..n (rank is by implied
 * value). The watchlist is the floor: every slug in it is ranked, whatever its figures
 * say. The early radar adds rankable pre-token protocols below the watchlist floor, by
 * TVL, capped — a chosen protocol stays chosen, and the early rows only add what the
 * floor leaves out. Each chosen protocol is priced, its odds are estimated, its farm
 * verdict is worked out, and the rows are sorted by implied value with the slug as the
 * tie-break, so the order is the same every time the same snapshot is scored.
 */
export function assembleBoard(snapshot: SnapshotDoc, tuning: Tuning = TUNING): BoardEntry[] {
  const index = indexBySlug(snapshot.protocols);
  const table = buildCompTable(snapshot.protocols, tuning);
  const book = buildOddsBook(snapshot);
  const chosen = new Map<string, ProtocolRecord>();
  // The watchlist is the floor: every slug in it is ranked, whatever its figures say.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL, capped.
  // A chosen protocol stays chosen; the early rows only add what the floor leaves out.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && mayRank(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_LIMIT);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = priceProtocol(p, snapshot.as_of, table, tuning);
    const o = estimateLaunchOdds(p, v.age, book, tuning);
    const hold = holdWindow(v.age);
    const verdict = yieldVerdict(o.odds, v.implied, p.tvl_usd, hold, tuning);
    return { p, v, o, hold, verdict };
  });
  scored.sort((a, b) => b.v.implied - a.v.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    age_days: s.v.age,
    implied_value_usd: s.v.implied,
    launch_odds: s.o.odds,
    expected_value_usd: Math.round(s.o.odds * s.v.implied),
    per_hour_usd: s.verdict.perHour,
    ev_per_1000_usd: s.verdict.evPer1000,
    model: {
      comp_multiple: s.v.multiple,
      comp_n: s.v.compN,
      growth_pct: s.v.growthPct,
      growth_multiplier: s.v.growthMult,
      maturity_multiplier: s.v.maturityMult,
      breadth_multiplier: s.v.breadthMult,
      age_days: s.v.age,
      base_rate: s.o.baseRate,
      age_factor: s.o.ageF,
      size_factor: s.o.sizeF,
      size_pct: s.o.sizePct,
      hold_days: s.hold,
      gas_usd: gasPriceFor(s.p),
    },
    farm_steps: buildPlanSteps(s.p, s.v.age, s.o.odds, s.v.implied, s.o.baseRate, s.o.sizePct).map(stepToText),
  }));
}

/**
 * The live-token protocols, by market cap, for the dashboard's Live token view. Only
 * protocols that carry a token and a positive market cap count, and the view is capped —
 * the rest of the live set is counted, not shown.
 */
export function assembleLiveRows(snapshot: SnapshotDoc): LiveEntry[] {
  return snapshot.protocols
    .filter((p) => hasLiveToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_LIMIT)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/**
 * A board row's form for data.js, with its farm plan, deep dive and model breakdown. The
 * farm plan is rebuilt from the row's own figures (not carried over from the board
 * build), so the dashboard's plan and the board's steps always agree on the capital.
 * The deep dive is built only when the row is one of the chosen dive rows.
 */
export function dashboardRowFor(
  row: BoardEntry,
  onWatchlist: boolean,
  snapshot: SnapshotDoc,
  table: CompTable,
  book: OddsBook,
  deepDive: boolean,
): DashboardRow {
  const p = indexBySlug(snapshot.protocols).get(row.slug)!;
  const plan = buildFarmLedger(p, row.age_days, row.launch_odds, row.implied_value_usd, row.model.base_rate, row.model.size_pct);
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    launch_odds: row.launch_odds,
    expected_value_usd: row.expected_value_usd,
    per_hour_usd: row.per_hour_usd,
    ev_per_1000_usd: row.ev_per_1000_usd,
    comp_multiple: row.model.comp_multiple,
    comp_n: row.model.comp_n,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    breadth_multiplier: row.model.breadth_multiplier,
    base_rate: row.model.base_rate,
    age_factor: row.model.age_factor,
    size_factor: row.model.size_factor,
    size_pct: row.model.size_pct,
    hold_days: row.model.hold_days,
    gas_usd: row.model.gas_usd,
    on_watchlist: onWatchlist,
    farm_steps: row.farm_steps,
    farm_plan: plan,
    deep_dive: deepDive ? buildProtocolDive(snapshot, p, snapshot.as_of, table, book) : null,
  };
}

/**
 * Everything the dashboard renders, from the snapshot. The board is built first; then
 * the live set, the comps table and the odds book are built from the same snapshot; the
 * held-out check runs (its sensitivity is filled in afterwards, because it needs the
 * finished board); the comps table is flattened highest-first for the method footer; and
 * the deep-dive rows are chosen — the top by expected value, the top by implied value
 * and the top by $/hour, de-duplicated. The returned board and the dashboard data are
 * built from the same scoring, so they never disagree.
 */
export function buildRadar(snapshot: SnapshotDoc, tuning: Tuning = TUNING): { board: BoardEntry[]; radar: DashboardData } {
  const board = assembleBoard(snapshot, tuning);
  const live = assembleLiveRows(snapshot);
  const table = buildCompTable(snapshot.protocols, tuning);
  const book = buildOddsBook(snapshot);
  const validation = hashSplitCheck(snapshot, tuning);
  validation.sensitivity = runSensitivity(snapshot, board, tuning);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const compTable: CategoryMultiple[] = [...table.byCategory.entries()]
    .map(([category, entry]) => ({ category, n: entry.n, multiple: entry.multiple }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  const categoryCounts: Record<string, { live: number; pre: number }> = {};
  for (const [cat, counts] of book.byCategory) categoryCounts[cat] = { live: counts.live, pre: counts.pre };
  // Deep dives: the top by expected value, the top by implied value and the top by $/hour.
  const diveSlugs = new Set<string>();
  for (const r of [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd).slice(0, DIVE_BY_EV)) diveSlugs.add(r.slug);
  for (const r of board.slice(0, DIVE_BY_VALUE)) diveSlugs.add(r.slug);
  for (const r of [...board].sort((a, b) => b.per_hour_usd - a.per_hour_usd).slice(0, DIVE_BY_RATE)) diveSlugs.add(r.slug);
  const radar: DashboardData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model: tuning,
    model_version: MODEL_LABEL,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_center: table.centre,
    global_base: book.baseRate,
    comps: compTable,
    category_counts: categoryCounts,
    validation,
    farmer_share: tuning.farmer_share,
    gas: GAS_PRICE,
    deep_dive_count: diveSlugs.size,
    rows: board.map((r) => dashboardRowFor(r, snapshot.watchlist.includes(r.slug), snapshot, table, book, diveSlugs.has(r.slug))),
    live,
  };
  return { board, radar };
}

/* ------------------------------------------------------------------ */
/* Checks and output: refusing a board the gate will not take, and the */
/* compact data.js the dashboard reads                                 */
/* ------------------------------------------------------------------ */

/**
 * Why a board is not one the gate will take, or null: coverage, ranks, order, one
 * shared implied value, and farm steps. The watchlist must be fully covered; the ranks
 * must run 1..n with no gaps; the implied values must fall down the board; the board
 * must not rank nothing (every row sharing one implied value is not a ranking); and
 * every row's farm steps must number 3..12, each 20..600 characters, with a positive
 * whole-dollar implied value.
 */
export function boardIssue(board: BoardEntry[], snapshot: SnapshotDoc): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/**
 * A compact data.js: the dashboard's whole dataset as one script, no fetch and no
 * network. The dashboard reads it as window.RADAR.
 */
export function dataScript(radar: DashboardData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
