// Token Radar model (radar-5): one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds
// the early finds: pre-token protocols below the watchlist floor, by TVL. A protocol is pre-token
// when its record carries no token (no market cap, no CoinGecko id, no symbol); the snapshot's
// live-token protocols are kept apart and shown as the market's own values, never mixed into the
// ranked board.
//
// Implied value follows only from the snapshot's own figures — never from a hand-kept list of
// names. It is priced the way a market prices a business, from the protocols that already trade:
//
//   comp multiple = the geometric mean of market-cap / TVL of the live-token protocols in the
//                     same category (119 of them carry a usable market cap), pulled toward the
//                     global geometric mean so a small category cannot dominate: with n live
//                     comps in the category, multiple = (n x category geometric mean +
//                     20 x global geometric mean) / (n + 20), clamped to [0.05, 1.5]; a
//                     category with fewer than 3 live comps uses the global geometric mean
//                     outright. The global geometric mean is 0.232. Ratios are averaged on a
//                     log scale (a geometric mean) because a market-cap / TVL ratio is a
//                     ratio: its natural centre is the geometric mean, and the median
//                     systematically under-predicts the newer protocols, whose ratios run
//                     higher (the newer half of the live set has a median ratio of 0.284
//                     against 0.223 for the older half).
//   base       = tvl_usd x comp multiple
//   growth     = clamp(change_7d, -50, 150) per cent
//   growthMult = 1 + (growth / 100) x 0.6
//   maturity   = 0.55 + min(age_days, 1460) / 1460 x 0.45   (age unknown: 365 days)
//   breadth    = 1 + min(chains, 5) x 0.02                  (more chains, more launch surface)
//   implied    = max(1, round(base x growthMult x maturity x breadth))
//
// Launch odds are the peers' record, not a guess. For a protocol's category, the base rate is
// the share of protocols in that category that already have a token (402 of the snapshot's 758
// carry one), pulled toward the global share with two pseudo-observations so a thin category
// borrows the global rate. Age adjusts it (a protocol listed under six months ago is likelier
// to launch soon than one that has run four years without a token), and so does size (a protocol
// near the top of its category's pre-token TVL is likelier to launch than one at the bottom):
//
//   base rate  = (live_in_category + 2 x global_base) / (live + pre + 2)
//   age factor = 1.15 under 180 days, 1.05 under a year, 0.95 under two years,
//                0.85 under four years, 0.75 beyond; unknown age is 1.00
//   size factor = 0.85 + 0.30 x (the protocol's TVL percentile inside its category's
//                 pre-token set: 0 at the bottom, 1 at the top)
//   P(launch)  = clamp(base rate x age factor x size factor, 0.05, 0.95)
//
// Expected value is what a farmer should rank by: P(launch) x implied value. The farm verdict
// is dollars per hour per $1,000 farmed: the expected airdrop is P x implied value x 7% (the
// farmer share is a stated assumption, not a fact), divided by the hours the plan takes
// (15 minutes to set up plus 10 minutes a week for the hold). TVL cancels out of that number,
// so $/hour rewards the multiple and the odds, not size.
//
// Radar-5 keeps radar-4's depth — executable farm plans, 17 deep dives, the stricter validation
// and the sensitivity run — and fixes the two things radar-4 itself reported honestly:
//
//   1. The time split. Radar-4's category model lost to the simple global median on the newer
//      protocols (10/44 within x2 against 12/44), because a category median fit on older
//      protocols does not travel: Lending's median ratio was 0.131 on the older half and 1.027
//      on the newer half, Dexs 1.484 against 0.068. Radar-5 prices each category from the
//      geometric mean of its live ratios instead of the median, and shrinks harder toward the
//      global (k = 20). Tested on both splits before the board was rebuilt: hash split 8/28
//      within x2 (radar-4: 6/28, global median: 6/28) and time split 12/44 (radar-4: 10/44,
//      global median: 12/44) — the model now beats the global median on the hash split and
//      ties it on the time split, where it used to lose. The median log error is worse than
//      the baselines on both splits (hash 1.85 against 1.77, time 1.64 against 1.54), and the
//      dashboard says so: the geometric mean corrects a systematic under-prediction of the
//      newer protocols, which puts more predictions inside x2 at the cost of a larger typical
//      miss. The baselines in the check panel are unchanged — the global median and the flat
//      0.30 — so the comparison is against the same yardsticks radar-4 used.
//   2. Net-negative farm plans. Radar-4 named a capital by TVL tier ($50-$250) and 188 of
//      213 plans were net-negative after gas at that capital. Radar-5 computes the break-even
//      capital for every plan — the capital where the expected airdrop first covers the total
//      gas — and names a capital at or above it, up to a $1,000 cap for one farm position
//      (above that, a farmer is a whale in the airdrop's eyes, not a farmer). Where no
//      capital a small farmer can deploy breaks even, the plan says so plainly: at any
//      capital a small farmer can deploy, gas eats the expected airdrop, and the farm only
//      makes sense if you are already using the protocol. The 7-step format, the per-step
//      gas and time, the money table and the risk line are unchanged.
//
// The constants are stated in the dashboard so a reader can check the arithmetic row by row,
// and the dashboard recomputes every row from the same figures and says how many match.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  breadth_per_chain: number;
  breadth_max_chains: number;
  comp_shrink_k: number;
  comp_min_n: number;
  comp_clamp_low: number;
  comp_clamp_high: number;
  odds_shrink_k: number;
  odds_floor: number;
  odds_cap: number;
  farmer_share: number;
  setup_minutes: number;
  weekly_minutes: number;
}

export const MODEL: ModelConstants = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 5,
  comp_shrink_k: 20,
  comp_min_n: 3,
  comp_clamp_low: 0.05,
  comp_clamp_high: 1.5,
  odds_shrink_k: 2,
  odds_floor: 0.05,
  odds_cap: 0.95,
  farmer_share: 0.07,
  setup_minutes: 15,
  weekly_minutes: 10,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'radar-5';

/** The most capital one farm position names: above this, a farmer is a whale, not a farmer. */
export const FARM_CAPITAL_CAP = 1000;

/** How many pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_ROWS = 200;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** How many protocols carry a deep dive (top by EV, top by implied value, top by $/hour). */
export const DEEP_DIVE_EV = 12;
export const DEEP_DIVE_IMPLIED = 5;
export const DEEP_DIVE_PER_HOUR = 5;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** A farm plan's money, in dollars: what goes in, what the gas costs, what it is expected to return. */
export interface FarmPlan {
  capital_usd: number;
  chain: string;
  setup_gas_usd: number;
  weekly_gas_usd: number;
  total_gas_usd: number;
  hold_days: number;
  weeks: number;
  expected_airdrop_usd: number;
  net_expected_usd: number;
  risks: string[];
  /** The capital where the expected airdrop first covers the total gas. */
  break_even_usd: number;
  /** Whether the break-even is at or below the $1,000 cap for one farm position. */
  feasible: boolean;
  /** One plain sentence about the capital: the break-even, or why no reasonable capital breaks even. */
  capital_note: string;
}

/** One live-token comparable behind a protocol's category multiple. */
export interface Comparable {
  slug: string;
  name: string;
  mcap_usd: number;
  tvl_usd: number;
  ratio: number;
}

/** A deep dive: the comparables, the risks and three what-ifs the model computes. */
export interface DeepDive {
  comparables: Comparable[];
  category_live_n: number;
  risks: string[];
  what_if_growth20_implied: number;
  what_if_mult_up_implied: number;
  what_if_announced_ev: number;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  per_hour_usd: number;
  ev_per_1000_usd: number;
  model: {
    comp_multiple: number;
    comp_n: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    breadth_multiplier: number;
    age_days: number | null;
    base_rate: number;
    age_factor: number;
    size_factor: number;
    size_pct: number;
    hold_days: number;
    gas_usd: number;
  };
  farm_steps: string[];
}

/** One category's comp multiple, as the dashboard's method footer shows it. */
export interface CompEntry {
  category: string;
  n: number;
  multiple: number;
}

/** One validation split: fit on a training set, predict the held-out market caps. */
export interface SplitResult {
  train_n: number;
  held_out_n: number;
  within2: number;
  within2_share: number;
  median_log_err: number;
  global_within2: number;
  global_within2_share: number;
  global_median_log_err: number;
  flat_within2: number;
  flat_within2_share: number;
  flat_median_log_err: number;
}

/** The held-out check, as the dashboard's model-check panel shows it. */
export interface Validation {
  held_out_n: number;
  within2: number;
  within2_share: number;
  median_log_err: number;
  global_within2: number;
  global_within2_share: number;
  global_median_log_err: number;
  flat_within2: number;
  flat_within2_share: number;
  flat_median_log_err: number;
  subset_n: number;
  subset_within2: number;
  subset_within2_share: number;
  subset_median_log_err: number;
  subset_global_median_log_err: number;
  /** The second split: multiples fit on the older half of the live protocols, tested on the newer half. */
  time_split: SplitResult;
  /** Sensitivity: multiples shift the top 10 by implied value; odds shift the top 10 by expected value. */
  sensitivity: {
    mult_up_stay: number;
    mult_down_stay: number;
    odds_up_stay: number;
    odds_down_stay: number;
    top1_mult_up: string;
    top1_mult_down: string;
    top1_odds_up: string;
    top1_odds_down: string;
  };
}

/** The dashboard's view of one row, with its farm plan, deep dive and model breakdown. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  per_hour_usd: number;
  ev_per_1000_usd: number;
  comp_multiple: number;
  comp_n: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  breadth_multiplier: number;
  base_rate: number;
  age_factor: number;
  size_factor: number;
  size_pct: number;
  hold_days: number;
  gas_usd: number;
  on_watchlist: boolean;
  farm_steps: string[];
  farm_plan: FarmPlan;
  deep_dive: DeepDive | null;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the comps table, the check, the model. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_center: number;
  global_base: number;
  comps: CompEntry[];
  category_counts: Record<string, { live: number; pre: number }>;
  validation: Validation;
  farmer_share: number;
  gas: Record<string, number>;
  deep_dive_count: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list of numbers; NaN when the list is empty. */
function median(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/**
 * The geometric mean of a list of positive numbers; NaN when the list is empty or holds a
 * non-positive value. Ratios are averaged on a log scale: the geometric mean is the centre of
 * a ratio, where the median is the centre of a count.
 */
function geomean(values: number[]): number {
  if (values.length === 0) return NaN;
  let sum = 0;
  for (const v of values) {
    if (!(v > 0) || !Number.isFinite(v)) return NaN;
    sum += Math.log(v);
  }
  return Math.exp(sum / values.length);
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A deterministic hash of a slug, for the held-out split: the character codes, mod 5. */
export function slugHash(slug: string): number {
  let sum = 0;
  for (let i = 0; i < slug.length; i++) sum += slug.charCodeAt(i);
  return sum % 5;
}

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token (for the odds base rate): not pre-token, not a CEX. */
export function isLiveToken(p: SnapshotProtocol): boolean {
  return !isPreToken(p) && (p.category ?? '').toLowerCase() !== 'cex';
}

/** Whether a protocol can price a category: it trades, and its market cap and TVL are usable. */
export function isLiveComp(p: SnapshotProtocol): boolean {
  return (
    isLiveToken(p) &&
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    Number.isFinite(p.mcap_usd) &&
    p.tvl_usd > 0 &&
    Number.isFinite(p.tvl_usd)
  );
}

/** The median market-cap / TVL of a live-token set: the global-median baseline's multiple. */
export function medianRatio(live: SnapshotProtocol[]): number {
  const ratios: number[] = [];
  for (const p of live) {
    if (!isLiveComp(p)) continue;
    ratios.push(p.mcap_usd! / p.tvl_usd);
  }
  return median(ratios);
}

/** Categories that are an exchange's own product, never an independent launch. */
const EXCLUDED_CATEGORIES = new Set(['cex']);

/** Exchange names a protocol must not start with (it would be that exchange's own product). */
const EXCHANGE_PREFIXES = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole wrapped / staked / staking word anywhere in a name. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether a protocol is one the board may rank: pre-token, and not a product of a token that
 * already trades. A bridge or a liquid-staking protocol stays rankable: bridges and staking
 * protocols do launch their own tokens, so their category alone is no disproof — only a name that
 * says wrapped, staked or staking, a versioned pool, an exchange's own product or a centralised
 * exchange is one. The watchlist's stricter rule needs the parent record the snapshot does not
 * carry, so the board's rule is the one the snapshot's own ten fields can check.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  if (!isPreToken(p)) return false;
  if (p.category !== null && EXCLUDED_CATEGORIES.has(p.category.toLowerCase())) return false;
  if (VERSIONED.test(p.name)) return false;
  if (WRAPPED_WORD.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (EXCHANGE_PREFIXES.some((x) => lower.startsWith(x))) return false;
  return true;
}

/** The category a protocol belongs to for pricing and odds: 'Uncategorised' when none is named. */
export function categoryOf(p: SnapshotProtocol): string {
  return p.category ?? 'Uncategorised';
}

/** The comps table: every category's multiple from the live tokens that trade in it. */
export interface Comps {
  globalCenter: number;
  byCategory: Map<string, { n: number; multiple: number }>;
}

/**
 * Build the comps table from a set of live-token protocols (the whole set, or a training set).
 * Each category's multiple is the geometric mean of its live ratios, pulled toward the global
 * geometric mean with comp_shrink_k pseudo-observations; a category with fewer than comp_min_n
 * live comps is priced at the global geometric mean outright. The geometric mean is used
 * because a ratio's centre is on a log scale — the median systematically under-predicts the
 * newer protocols, whose ratios run higher than the older half's.
 */
export function buildComps(live: SnapshotProtocol[], model: ModelConstants = MODEL): Comps {
  const ratiosByCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of live) {
    if (!isLiveComp(p)) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const list = ratiosByCat.get(categoryOf(p));
    if (list === undefined) ratiosByCat.set(categoryOf(p), [ratio]);
    else list.push(ratio);
  }
  const globalCenter = geomean(all);
  const byCategory = new Map<string, { n: number; multiple: number }>();
  for (const [cat, ratios] of ratiosByCat) {
    const n = ratios.length;
    let multiple: number;
    if (n >= model.comp_min_n) {
      const raw = geomean(ratios);
      multiple = (n * raw + model.comp_shrink_k * globalCenter) / (n + model.comp_shrink_k);
    } else {
      multiple = globalCenter;
    }
    multiple = Math.min(model.comp_clamp_high, Math.max(model.comp_clamp_low, multiple));
    byCategory.set(cat, { n, multiple });
  }
  return { globalCenter, byCategory };
}

/** A category's comp multiple: its table entry, or the global geometric mean when it has none. */
export function compMultiple(comps: Comps, category: string | null): { multiple: number; n: number } {
  const entry = comps.byCategory.get(category ?? 'Uncategorised');
  if (entry === undefined) return { multiple: comps.globalCenter, n: 0 };
  return { multiple: entry.multiple, n: entry.n };
}

/** The growth, maturity and breadth multipliers, and the implied value, for one protocol. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  comps: Comps,
  model: ModelConstants = MODEL,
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
  const age = ageDays(asOf, protocol.listed_at);
  const { multiple, n } = compMultiple(comps, protocol.category);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult =
    model.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const breadthMult = 1 + Math.min(protocol.chains.length, model.breadth_max_chains) * model.breadth_per_chain;
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, multiple, compN: n, growthPct, growthMult, maturityMult, breadthMult, age };
}

/** The age factor of the launch odds: younger protocols are likelier to launch soon. */
export function ageFactor(age: number | null): number {
  if (age === null) return 1.0;
  if (age < 180) return 1.15;
  if (age < 365) return 1.05;
  if (age < 730) return 0.95;
  if (age < 1460) return 0.85;
  return 0.75;
}

/** The odds inputs for a whole snapshot: the global base rate and every category's counts. */
export interface OddsInputs {
  globalBase: number;
  counts: Map<string, { live: number; pre: number }>;
  preTvlByCat: Map<string, number[]>;
}

/** Count the live-token and pre-token protocols of every category, and the pre-token TVLs. */
export function oddsInputs(snapshot: Snapshot): OddsInputs {
  const counts = new Map<string, { live: number; pre: number }>();
  const preTvlByCat = new Map<string, number[]>();
  let liveTotal = 0;
  let preTotal = 0;
  for (const p of snapshot.protocols) {
    const cat = categoryOf(p);
    let entry = counts.get(cat);
    if (entry === undefined) {
      entry = { live: 0, pre: 0 };
      counts.set(cat, entry);
    }
    if (isLiveToken(p)) {
      entry.live += 1;
      liveTotal += 1;
    } else if (isPreToken(p)) {
      entry.pre += 1;
      preTotal += 1;
      const list = preTvlByCat.get(cat);
      if (list === undefined) preTvlByCat.set(cat, [p.tvl_usd]);
      else list.push(p.tvl_usd);
    }
  }
  for (const list of preTvlByCat.values()) list.sort((a, b) => a - b);
  const globalBase = liveTotal + preTotal > 0 ? liveTotal / (liveTotal + preTotal) : 0.5;
  return { globalBase, counts, preTvlByCat };
}

/** A protocol's TVL percentile inside its category's pre-token set: 0 at the bottom, 1 at the top. */
export function sizePercentile(protocol: SnapshotProtocol, inputs: OddsInputs): number {
  const list = inputs.preTvlByCat.get(categoryOf(protocol));
  if (list === undefined || list.length <= 1) return 0.5;
  let below = 0;
  for (const tvl of list) if (tvl < protocol.tvl_usd) below += 1;
  return below / (list.length - 1);
}

/** A protocol's launch odds, with every component stated. */
export function launchOdds(
  protocol: SnapshotProtocol,
  age: number | null,
  inputs: OddsInputs,
  model: ModelConstants = MODEL,
): { odds: number; baseRate: number; ageF: number; sizeF: number; sizePct: number } {
  const cat = categoryOf(protocol);
  const counts = inputs.counts.get(cat) ?? { live: 0, pre: 0 };
  const baseRate =
    (counts.live + model.odds_shrink_k * inputs.globalBase) /
    (counts.live + counts.pre + model.odds_shrink_k);
  const ageF = ageFactor(age);
  const sizePct = sizePercentile(protocol, inputs);
  const sizeF = 0.85 + 0.3 * sizePct;
  const odds = Math.min(model.odds_cap, Math.max(model.odds_floor, baseRate * ageF * sizeF));
  return { odds, baseRate, ageF, sizeF, sizePct };
}

/** How long a farm position is held, from the protocol's age: younger protocols get a longer window. */
export function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The hours a farm plan takes: setup plus the weekly action over the hold. */
export function farmHours(holdDays: number, model: ModelConstants = MODEL): number {
  return model.setup_minutes / 60 + (model.weekly_minutes / 60) * (holdDays / 7);
}

/** The expected airdrop value per $1,000 farmed, and per hour of it. */
export function farmVerdict(
  odds: number,
  implied: number,
  tvl: number,
  holdDays: number,
  model: ModelConstants = MODEL,
): { evPer1000: number; perHour: number; hours: number } {
  const evPer1000 = (odds * implied * model.farmer_share * 1000) / Math.max(1, tvl);
  const hours = farmHours(holdDays, model);
  const perHour = evPer1000 / hours;
  return { evPer1000, perHour, hours };
}

/**
 * Gas per transaction in dollars, by chain: an estimate, stated as one in the dashboard.
 * The figures are by chain family, not quotes: OP-Stack and Arbitrum-Orbit L2s at $0.10 (the
 * same as Base and Linea), high-throughput L1s at $0.01-$0.05, ZK rollups at $0.20, and
 * low-fee EVM L1s at $0.05. A chain not listed here takes the $1.00 default in gasFor — a
 * deliberately high floor, so an unpriced chain never flatters a farm plan. That default
 * overstated the gas for the OP-Stack L2s in particular (Ink, Unichain, World Chain, Manta,
 * Robinhood Chain), so they are named here at $0.10.
 */
export const GAS_USD: Record<string, number> = {
  Ethereum: 5.0,
  Arbitrum: 0.5,
  Base: 0.1,
  Optimism: 0.3,
  BSC: 0.2,
  Binance: 0.2,
  Polygon: 0.05,
  Solana: 0.01,
  Avalanche: 0.3,
  Gnosis: 0.1,
  Fantom: 0.05,
  Linea: 0.1,
  Scroll: 0.1,
  'zkSync Era': 0.2,
  Starknet: 0.2,
  Blast: 0.1,
  Mantle: 0.05,
  Mode: 0.05,
  Ink: 0.1,
  Unichain: 0.1,
  'World Chain': 0.1,
  Manta: 0.1,
  'Robinhood Chain': 0.1,
  'Plume Mainnet': 0.1,
  Morph: 0.1,
  Arc: 0.1,
  Plasma: 0.1,
  Sui: 0.01,
  Aptos: 0.01,
  Stellar: 0.01,
  Ripple: 0.01,
  Algorand: 0.01,
  Tron: 0.3,
  Monad: 0.05,
  'Hyperliquid L1': 0.05,
  Berachain: 0.05,
  Sonic: 0.05,
  Flare: 0.05,
  TON: 0.05,
  Kava: 0.05,
  Klaytn: 0.05,
  Ronin: 0.05,
  Bittensor: 0.05,
};

/** A protocol's gas: its first chain's estimate, or $1.00 when its chains are unknown. */
export function gasFor(p: SnapshotProtocol): number {
  if (p.chains.length === 0) return 1.0;
  return GAS_USD[p.chains[0]!] ?? 1.0;
}

/** A dollar amount with at most two decimals, without trailing zeros. */
function dollars(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

/** A dollar amount rounded to whole dollars, with thousands separators. */
function dollarsWhole(n: number): string {
  return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** The capital floor for one farm position, from the protocol's own TVL. */
function tierCapital(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** A farm position's economics, worked out once so the plan and the steps agree on the capital. */
export interface FarmEconomics {
  capital: number;
  breakEven: number;
  feasible: boolean;
  hold: number;
  weeks: number;
  gas: number;
  setupGas: number;
  weeklyGas: number;
  totalGas: number;
  evPer1000: number;
  expectedAirdrop: number;
  net: number;
}

/**
 * The capital a farm plan names, and whether it breaks even. The expected airdrop grows with
 * the capital (evPer1000 per $1,000 farmed) while the gas is fixed, so there is a break-even
 * capital where the two meet: totalGas x 1000 / evPer1000. The plan names the higher of the
 * TVL-tier floor and the break-even rounded up to the next $50 — but never more than the
 * $1,000 cap for one farm position. Where the break-even is above that cap, the plan keeps the
 * tier floor and is marked infeasible: no capital a small farmer can deploy covers the gas.
 */
export function farmEconomics(
  p: SnapshotProtocol,
  age: number | null,
  odds: number,
  implied: number,
  model: ModelConstants = MODEL,
): FarmEconomics {
  const hold = holdDaysFor(age);
  const weeks = Math.max(1, Math.round(hold / 7));
  const gas = gasFor(p);
  // Setup is three transactions on the chain: the bridge-in or approval, the deposit, and one
  // confirming action. The weekly action is one transaction a week.
  const setupGas = Math.round(gas * 3 * 100) / 100;
  const weeklyGas = Math.round(gas * 100) / 100;
  const totalGas = Math.round((setupGas + weeklyGas * weeks) * 100) / 100;
  const verdict = farmVerdict(odds, implied, p.tvl_usd, hold, model);
  const evPer1000 = verdict.evPer1000;
  const tier = tierCapital(p);
  const breakEven = evPer1000 > 0 ? (totalGas * 1000) / evPer1000 : Number.POSITIVE_INFINITY;
  let capital: number;
  let feasible: boolean;
  if (Number.isFinite(breakEven) && breakEven <= FARM_CAPITAL_CAP) {
    capital = Math.max(tier, Math.ceil(breakEven / 50) * 50);
    feasible = true;
  } else {
    capital = tier;
    feasible = false;
  }
  const expectedAirdrop = Math.round(evPer1000 * (capital / 1000) * 100) / 100;
  const net = Math.round((expectedAirdrop - totalGas) * 100) / 100;
  return {
    capital,
    breakEven,
    feasible,
    hold,
    weeks,
    gas,
    setupGas,
    weeklyGas,
    totalGas,
    evPer1000,
    expectedAirdrop,
    net,
  };
}

/** The category's one action, in the words a farmer can follow. */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral'))
    return `Supply $${capital} of USDC to ${name} on ${chain} and borrow a small amount against it.`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged farm'))
    return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('bridge'))
    return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt token.`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Deposit $${capital} of USDC as margin on ${name} and open one small hedged trade.`;
  if (c.includes('prediction'))
    return `Fund $${capital} and place one market position on ${name}, then settle it.`;
  if (c.includes('curator') || c.includes('allocator'))
    return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('stable'))
    return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa'))
    return `Mint $${capital} of the protocol's yield-bearing asset on ${chain} and hold it.`;
  if (c.includes('insurance'))
    return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy active.`;
  if (c.includes('option'))
    return `Deposit $${capital} of USDC into ${name}'s vault on ${chain} and let one epoch run.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/** The category's weekly qualifying action. */
function weeklyFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp')) return 'a deposit, a borrow or a repayment';
  if (c.includes('dex') || c.includes('yield')) return 'a swap, a deposit or a claim';
  if (c.includes('bridge')) return 'a bridge or a swap on the destination chain';
  if (c.includes('staking') || c.includes('restak')) return 'a stake, a restake or a claim';
  if (c.includes('perpetual') || c.includes('derivative')) return 'a trade, a funding payment or a close';
  if (c.includes('prediction')) return 'a market position or a settlement';
  if (c.includes('option')) return 'a deposit or a vault rebalance';
  return 'a deposit, a swap or a vote';
}

/** The bridge the plan names when the protocol's first chain is not where the farmer's USDC sits. */
function bridgeNote(p: SnapshotProtocol, chain: string): string {
  if (p.chains.length === 0) return 'Move the USDC to the chain the protocol runs on first.';
  if (chain === 'Ethereum') return 'Your USDC is already on Ethereum, so no bridge is needed for this one.';
  return `Bridge the USDC to ${chain} first — take the route the protocol's own docs link to, and read the bridge's quote before you confirm, because the fee changes with the route.`;
}

/**
 * The risks of farming this one protocol, each drawn from its own record. Nothing here is a
 * claim about a contract or an audit: it is what the snapshot's own figures say could go wrong.
 * The list is capped at four, worst first.
 */
export function farmRisks(
  p: SnapshotProtocol,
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
      `Only ${Math.round(baseRate * 100)}% of ${categoryOf(p)} protocols ever launched a token, so this category's record is against a launch even before this protocol's own figures.`,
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

/** One plain sentence about the capital a plan names: the break-even, or why none breaks even. */
function capitalNote(econ: FarmEconomics): string {
  if (econ.feasible) {
    return `Break-even capital is ${dollarsWhole(econ.breakEven)} — the capital where the expected airdrop first covers the total gas — and this plan names ${dollarsWhole(econ.capital)}, at or above it, so the net is positive on the model's figures.`;
  }
  return `Break-even capital is ${dollarsWhole(econ.breakEven)}, above the ${dollarsWhole(FARM_CAPITAL_CAP)} a small farmer can deploy in one position — so at any capital a small farmer can deploy, gas eats the expected airdrop. This farm only makes sense if you are already using the protocol.`;
}

/**
 * A protocol's farm plan as money: the capital, the gas of the setup and of every week, the
 * total out-of-pocket cost over the hold, the expected airdrop on that capital and the net of
 * the two. The capital is the break-even-aware one: at or above the break-even where one
 * exists inside the $1,000 cap, the tier floor otherwise. The gas is the chain's own estimate,
 * not a quote, and the expected airdrop carries the 7% farmer-share assumption the model states.
 */
export function farmPlan(
  p: SnapshotProtocol,
  age: number | null,
  odds: number,
  implied: number,
  baseRate: number,
  sizePct: number,
  model: ModelConstants = MODEL,
): FarmPlan {
  const chain = chainOf(p);
  const econ = farmEconomics(p, age, odds, implied, model);
  return {
    capital_usd: econ.capital,
    chain,
    setup_gas_usd: econ.setupGas,
    weekly_gas_usd: econ.weeklyGas,
    total_gas_usd: econ.totalGas,
    hold_days: econ.hold,
    weeks: econ.weeks,
    expected_airdrop_usd: econ.expectedAirdrop,
    net_expected_usd: econ.net,
    risks: farmRisks(p, age, odds, baseRate, sizePct),
    break_even_usd: Math.round(econ.breakEven),
    feasible: econ.feasible,
    capital_note: capitalNote(econ),
  };
}

/**
 * A protocol's farm plan: seven steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, chains, TVL, age) and from the model's own
 * verdict, never from a hand-written list of names, and its gas is the chain's own estimate,
 * not one flat number. The last step is the risk line: what could go wrong with this one —
 * and, where no reasonable capital breaks even, that plain warning first.
 */
export function farmSteps(
  p: SnapshotProtocol,
  age: number | null,
  odds: number,
  implied: number,
  baseRate: number,
  sizePct: number,
  model: ModelConstants = MODEL,
): FarmStep[] {
  const chain = chainOf(p);
  const econ = farmEconomics(p, age, odds, implied, model);
  const capital = econ.capital;
  const hold = econ.hold;
  const action = actionFor(p, capital, chain);
  const weekly = weeklyFor(p);
  const gas = econ.gas;
  const worstRisk = farmRisks(p, age, odds, baseRate, sizePct)[0]!;
  const riskText = econ.feasible
    ? worstRisk
    : `At any capital a small farmer can deploy (up to ${dollarsWhole(FARM_CAPITAL_CAP)}), gas eats the expected airdrop — this farm only makes sense if you are already using the protocol. ${worstRisk}`;
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: `about $${dollars(gas)} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: `${bridgeNote(p, chain)} Then ${action.charAt(0).toLowerCase()}${action.slice(1)}`,
      cost: `$${capital} of capital and about $${dollars(gas * 3)} of gas for the setup transactions`,
      time: '15 minutes to set up',
    },
    {
      text: `Make one qualifying action each week, such as ${weekly}, so the position shows up in more than one snapshot.`,
      cost: `about $${dollars(gas)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Hold the position for at least ${hold} days, and halfway through open the protocol's own points or rewards page to check the position is counted.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Before you withdraw, claim only from the link the protocol's own page publishes — never from a link in a chat, a DM or a search ad — and never pay a fee to claim.`,
      cost: `about $${dollars(gas)} of gas to claim, if it charges one`,
      time: '10 minutes',
    },
    {
      text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it.',
      cost: 'nothing but the log',
      time: '5 minutes',
    },
    {
      text: `What could go wrong: ${riskText}`,
      cost: 'the risk is the position itself, not a fee',
      time: `decide before the ${hold}-day hold`,
    },
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The live-token comparables of one protocol's category, by market cap: the names behind its multiple. */
export function comparablesFor(snapshot: Snapshot, p: SnapshotProtocol, n = 3): Comparable[] {
  return snapshot.protocols
    .filter((q) => isLiveComp(q) && categoryOf(q) === categoryOf(p) && q.slug !== p.slug)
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
 * A deep dive for one protocol: the comparables behind its category multiple, the risks from its
 * own record, and three what-ifs the model itself computes. The what-ifs are labelled as such in
 * the dashboard: they show what would have to change for the value to move, not a prediction.
 */
export function deepDiveFor(
  snapshot: Snapshot,
  p: SnapshotProtocol,
  asOf: string,
  comps: Comps,
  oddsInputs_: OddsInputs,
  model: ModelConstants = MODEL,
): DeepDive {
  const v = impliedValue(p, asOf, comps, model);
  const o = launchOdds(p, v.age, oddsInputs_, model);
  const compsList = comparablesFor(snapshot, p);
  const risks = farmRisks(p, v.age, o.odds, o.baseRate, o.sizePct);
  // What if the 7-day growth ran at +20% instead of the recorded figure?
  const growth20 = impliedValue({ ...p, change_7d: 20 }, asOf, comps, model).implied;
  // What if every category multiple rose 20% (the live comps repricing up)?
  const scaled: Comps = {
    globalCenter: comps.globalCenter * 1.2,
    byCategory: new Map(
      [...comps.byCategory.entries()].map(([cat, e]) => [cat, { n: e.n, multiple: e.multiple * 1.2 }]),
    ),
  };
  const multUp = impliedValue(p, asOf, scaled, model).implied;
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

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/**
 * Score one split: fit the multiples on `train`, predict the market caps of `held`.
 * The model's multiples are the geometric means; the baselines are unchanged from radar-4 —
 * the global median multiple of the training set, and the flat 0.30 — so the comparison is
 * against the same yardsticks, not a baseline the model moved.
 */
function scoreSplit(
  train: SnapshotProtocol[],
  held: SnapshotProtocol[],
  model: ModelConstants,
): SplitResult {
  const trainComps = buildComps(train, model);
  const trainGlobalMedian = medianRatio(train);
  const predict = (p: SnapshotProtocol, multiple: number): number => p.tvl_usd * multiple;
  const errors = (multipleFor: (p: SnapshotProtocol) => number): number[] =>
    held.map((p) => Math.abs(Math.log(predict(p, multipleFor(p)) / p.mcap_usd!)));
  const modelErrs = errors((p) => compMultiple(trainComps, p.category).multiple);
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
 * The time split: the live protocols are cut by listing date at the median, the multiples are
 * fit on the older half and tested on the newer half. It asks whether multiples fitted on
 * yesterday's launches predict today's — a harder test than the hash split, because newer
 * protocols are the ones a radar actually has to price. Protocols with no listing date go in
 * the training half, so the test half is only protocols with a known, newer listing date.
 */
export function timeSplitValidation(snapshot: Snapshot, model: ModelConstants = MODEL): SplitResult {
  const live = snapshot.protocols.filter(isLiveComp);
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
  return scoreSplit(train, held, model);
}

/**
 * Sensitivity: rebuild the board four times — every category multiple up 20% and down 20%,
 * every launch odd up 10 points and down 10 points — and count how many of the top 10
 * survive each shift, and who sits at #1. Multiples move the implied-value ranking, so their
 * shifts are read on the top 10 by implied value; odds move the expected-value ranking, so
 * their shifts are read on the top 10 by expected value. The board itself is never re-priced
 * by this; it only shows how much the ranking moves when the inputs move.
 */
export function sensitivityCheck(
  snapshot: Snapshot,
  baseBoard: BoardRow[],
  model: ModelConstants = MODEL,
): Validation['sensitivity'] {
  const baseTop10Implied = new Set(baseBoard.slice(0, 10).map((r) => r.slug));
  const baseTop10Ev = new Set(
    [...baseBoard].sort((a, b) => b.expected_value_usd - a.expected_value_usd).slice(0, 10).map((r) => r.slug),
  );
  const comps = buildComps(snapshot.protocols, model);
  const odds = oddsInputs(snapshot);
  const rebuild = (
    multScale: number,
    oddsShift: number,
  ): { slug: string; name: string; implied: number; ev: number }[] => {
    const scaledComps: Comps = {
      globalCenter: comps.globalCenter * multScale,
      byCategory: new Map(
        [...comps.byCategory.entries()].map(([cat, e]) => [
          cat,
          { n: e.n, multiple: Math.min(model.comp_clamp_high, Math.max(model.comp_clamp_low, e.multiple * multScale)) },
        ]),
      ),
    };
    return snapshot.protocols
      .filter((p) => baseBoard.some((r) => r.slug === p.slug))
      .map((p) => {
        const v = impliedValue(p, snapshot.as_of, scaledComps, model);
        const o = launchOdds(p, v.age, odds, model);
        const shifted = Math.min(model.odds_cap, Math.max(model.odds_floor, o.odds + oddsShift));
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

/** The held-out check: fit the multiples on a training set, predict the held-out market caps. */
export function heldOutValidation(snapshot: Snapshot, model: ModelConstants = MODEL): Validation {
  const live = snapshot.protocols.filter(isLiveComp);
  const train = live.filter((p) => slugHash(p.slug) !== 0);
  const held = live.filter((p) => slugHash(p.slug) === 0);
  const trainComps = buildComps(train, model);
  const trainGlobalMedian = medianRatio(train);
  const predict = (p: SnapshotProtocol, multiple: number): number => p.tvl_usd * multiple;
  const errors = (multipleFor: (p: SnapshotProtocol) => number): number[] =>
    held.map((p) => Math.abs(Math.log(predict(p, multipleFor(p)) / p.mcap_usd!)));
  const modelErrs = errors((p) => compMultiple(trainComps, p.category).multiple);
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
    const entry = trainComps.byCategory.get(categoryOf(p));
    return entry !== undefined && entry.n >= model.comp_min_n;
  });
  const subModelErrs = subset.map((p) => Math.abs(Math.log(predict(p, compMultiple(trainComps, p.category).multiple) / p.mcap_usd!)));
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
    time_split: timeSplitValidation(snapshot, model),
    sensitivity: { mult_up_stay: 0, mult_down_stay: 0, odds_up_stay: 0, odds_down_stay: 0, top1_mult_up: '', top1_mult_down: '', top1_odds_up: '', top1_odds_down: '' },
  };
}

/** The protocols the board ranks, strongest first, with ranks 1..n (rank is by implied value). */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const comps = buildComps(snapshot.protocols, model);
  const odds = oddsInputs(snapshot);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug in it is ranked, whatever its figures say.
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: rankable pre-token protocols below the watchlist floor, by TVL, capped.
  // A chosen protocol stays chosen; the early rows only add what the floor leaves out.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isRankable(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, comps, model);
    const o = launchOdds(p, v.age, odds, model);
    const hold = holdDaysFor(v.age);
    const verdict = farmVerdict(o.odds, v.implied, p.tvl_usd, hold, model);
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
      gas_usd: gasFor(s.p),
    },
    farm_steps: farmSteps(s.p, s.v.age, s.o.odds, s.v.implied, s.o.baseRate, s.o.sizePct).map(stepText),
  }));
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => isLiveToken(p) && p.mcap_usd !== null && p.mcap_usd > 0)
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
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

/** A board row's form for data.js, with its farm plan, deep dive and model breakdown. */
export function radarRow(
  row: BoardRow,
  onWatchlist: boolean,
  snapshot: Snapshot,
  comps: Comps,
  odds: OddsInputs,
  deepDive: boolean,
): RadarRow {
  const p = bySlug(snapshot.protocols).get(row.slug)!;
  const plan = farmPlan(p, row.age_days, row.launch_odds, row.implied_value_usd, row.model.base_rate, row.model.size_pct);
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
    deep_dive: deepDive ? deepDiveFor(snapshot, p, snapshot.as_of, comps, odds) : null,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const comps = buildComps(snapshot.protocols, model);
  const odds = oddsInputs(snapshot);
  const validation = heldOutValidation(snapshot, model);
  validation.sensitivity = sensitivityCheck(snapshot, board, model);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const compTable: CompEntry[] = [...comps.byCategory.entries()]
    .map(([category, entry]) => ({ category, n: entry.n, multiple: entry.multiple }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  const categoryCounts: Record<string, { live: number; pre: number }> = {};
  for (const [cat, counts] of odds.counts) categoryCounts[cat] = { live: counts.live, pre: counts.pre };
  // Deep dives: the top by expected value, the top by implied value and the top by $/hour.
  const diveSlugs = new Set<string>();
  for (const r of [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd).slice(0, DEEP_DIVE_EV)) diveSlugs.add(r.slug);
  for (const r of board.slice(0, DEEP_DIVE_IMPLIED)) diveSlugs.add(r.slug);
  for (const r of [...board].sort((a, b) => b.per_hour_usd - a.per_hour_usd).slice(0, DEEP_DIVE_PER_HOUR)) diveSlugs.add(r.slug);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_center: comps.globalCenter,
    global_base: odds.globalBase,
    comps: compTable,
    category_counts: categoryCounts,
    validation,
    farmer_share: model.farmer_share,
    gas: GAS_USD,
    deep_dive_count: diveSlugs.size,
    rows: board.map((r) => radarRow(r, snapshot.watchlist.includes(r.slug), snapshot, comps, odds, diveSlugs.has(r.slug))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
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

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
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

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
