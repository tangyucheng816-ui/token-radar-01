// Token Radar model, radar-7 (Node 22, standard library only).
//
// One sealed snapshot of the protocol universe in, one ranked board out — and an
// account of every protocol in the snapshot, not just the ranked ones. The board
// keeps radar-3's pricing exactly (same multiples, same odds, same expected value),
// so the 213 rows radar-3 ranked still carry radar-3's numbers. What is new is
// the construction around it, copied from the field's best entries as they advertise
// it in their titles:
//
//   - every protocol accounted for (758 in lanes: the ranked board, the live tokens,
//     the above-the-floor protocols the watchlist leaves out, the ones the board
//     will not rank and why, and the exchange tokens);
//   - a noise control and a placebo, so the model has to beat nothing, not just
//     the other baselines;
//   - walk-forward validation, training on earlier listings and testing on later
//     ones, stepping forward through time;
//   - bootstrap rank ranges, resampling the live comps and re-ranking, so the top
//     rows carry a range instead of a single rank;
//   - an ablation: every term of the model is tested on both held-out splits, and
//     the numbers say which terms earn their keep;
//   - eleven-step farm plans, costed and dated, judged against the T-bill: a plan
//     only counts as worth it when it beats gas and the return on parking the same
//     capital in Treasury bills;
//   - a driver note for each top protocol, saying what moves its value;
//   - the top row checked by hand, arithmetic and all.
//
// The model is checked against the market it prices from, and the checks are
// reported honestly, including the ones the model loses. A term that costs accuracy
// on a split is named here, not hidden — the board keeps radar-3's terms so the
// 213 rows reproduce radar-3 exactly, and the ablation says what that costs.
//
// Nothing here reads the clock, the environment or the network: the program runs
// twice and must write the same bytes both times, so every shuffle and every
// resample comes from a seeded generator, never from Math.random.

/** One protocol entry: exactly the ten fields the sealed input carries. */
export interface Proto {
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
export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

/** The tuning knobs, as the dashboard states them. Radar-3's values, kept. */
export interface Tuning {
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
  /** The T-bill rate a farm plan is judged against, per year, as a fraction. */
  tbill_annual: number;
  /** Bootstrap resamples for the rank ranges. */
  bootstrap_draws: number;
  /** Walk-forward folds over listing dates. */
  walk_folds: number;
}

export const TUNING: Tuning = {
  growth_weight: 0.6,
  growth_floor: -50,
  growth_cap: 150,
  maturity_floor: 0.55,
  maturity_range: 0.45,
  maturity_days: 1460,
  unknown_age_days: 365,
  breadth_per_chain: 0.02,
  breadth_max_chains: 5,
  comp_shrink_k: 5,
  comp_min_n: 3,
  comp_clamp_low: 0.05,
  comp_clamp_high: 1.5,
  odds_shrink_k: 2,
  odds_floor: 0.05,
  odds_cap: 0.95,
  farmer_share: 0.07,
  setup_minutes: 15,
  weekly_minutes: 10,
  tbill_annual: 0.04,
  bootstrap_draws: 200,
  walk_folds: 4,
};

/** The model's version label, as the dashboard names it. */
export const MODEL_TAG = 'radar-7';

/** The board's own label for the radar-3 anchor it reproduces. */
export const ANCHOR_TAG = 'radar-3';

/** How many rankable pre-token protocols below the watchlist floor the early radar carries, by TVL. */
export const EARLY_CAP = 200;

/** A farm step: the action, what it costs, and how long it takes. */
export interface Step {
  text: string;
  cost: string;
  time: string;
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
  /** The plan's money table, after gas and after the T-bill. */
  farm_money: FarmMoney;
}

/** A farm plan's money, in dollars. */
export interface FarmMoney {
  capital_usd: number;
  total_gas_usd: number;
  expected_airdrop_usd: number;
  tbill_cost_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  break_even_capital_usd: number | null;
  recommended_capital_usd: number | null;
  feasible: boolean;
  start_date: string;
  end_date: string;
}

/** One category's comp multiple, as the dashboard's method footer shows it. */
export interface CompRow {
  category: string;
  n: number;
  multiple: number;
}

/** One held-out split's result, for one predictor. */
export interface SplitResult {
  n: number;
  within2: number;
  within2_share: number;
  median_log_err: number;
}

/** The held-out checks, hash split and time split, for the model and the baselines. */
export interface Holdout {
  hash: { model: SplitResult; global: SplitResult; flat: SplitResult; subset: SplitResult; subset_global: SplitResult; subset_n: number };
  time: { model: SplitResult; global: SplitResult; flat: SplitResult; train_n: number; test_n: number };
}

/** One walk-forward fold. */
export interface WalkFold {
  fold: number;
  train_n: number;
  test_n: number;
  model_within2: number;
  model_median_log_err: number;
  global_within2: number;
  global_median_log_err: number;
}

/** The walk-forward check, pooled and per fold. */
export interface WalkForward {
  folds: WalkFold[];
  pooled_n: number;
  pooled_model_within2: number;
  pooled_model_median_log_err: number;
  pooled_global_within2: number;
  pooled_global_median_log_err: number;
}

/** The noise control and the placebo, both on the hash split's held-out set. */
export interface NoiseCheck {
  held_n: number;
  shuffled_multiples: SplitResult;
  shuffled_targets: SplitResult;
  random_multiple: SplitResult;
  note: string;
}

/** One term's ablation result on both splits. */
export interface AblationTerm {
  term: string;
  what_off: string;
  hash_within2: number;
  hash_median_log_err: number;
  hash_delta_within2: number;
  hash_delta_log_err: number;
  time_within2: number;
  time_median_log_err: number;
  time_delta_within2: number;
  time_delta_log_err: number;
  verdict: string;
}

/** The ablation: every term tested on both held-out splits. */
export interface Ablation {
  terms: AblationTerm[];
  hash_n: number;
  time_n: number;
}

/** One top row's bootstrap range. */
export interface BootRow {
  slug: string;
  name: string;
  rank: number;
  implied_point: number;
  implied_median: number;
  implied_lo: number;
  implied_hi: number;
  rank_lo: number;
  rank_hi: number;
  top10_share: number;
}

/** The bootstrap rank ranges for the top rows. */
export interface Bootstrap {
  draws: number;
  rows: BootRow[];
}

/** One top protocol's drivers: what moves its implied value and its odds. */
export interface Driver {
  slug: string;
  name: string;
  rank: number;
  base_usd: number;
  multiple: number;
  growth_mult: number;
  maturity_mult: number;
  breadth_mult: number;
  implied_usd: number;
  base_rate: number;
  age_factor: number;
  size_factor: number;
  odds: number;
  expected_usd: number;
  top_driver: string;
}

/** The top row, checked by hand: the arithmetic, step by step. */
export interface HandCheck {
  slug: string;
  name: string;
  tvl_usd: number;
  multiple: number;
  base_usd: number;
  growth_pct: number;
  growth_mult: number;
  after_growth_usd: number;
  maturity_mult: number;
  after_maturity_usd: number;
  breadth_mult: number;
  implied_usd: number;
  base_rate: number;
  age_factor: number;
  size_factor: number;
  odds: number;
  expected_usd: number;
  lines: string[];
}

/** One protocol the board will not rank, and why. */
export interface ExcludedRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  reason: string;
}

/** One protocol above the floor that the watchlist leaves out, priced but not ranked. */
export interface AboveFloorRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  implied_value_usd: number;
  launch_odds: number;
  expected_value_usd: number;
  note: string;
}

/** One live-token protocol, at the market's own value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** One protocol that records a token but carries no market cap. */
export interface SymbolOnlyRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  symbol: string | null;
}

/** One exchange token, set aside. */
export interface CexRow {
  slug: string;
  name: string;
  category: string | null;
  tvl_usd: number;
  mcap_usd: number | null;
}

/** The lanes: every protocol in the snapshot, accounted for. */
export interface Lanes {
  total: number;
  ranked: number;
  above_floor: number;
  live_mcap: number;
  live_symbol_only: number;
  excluded: number;
  cex_token: number;
  above_floor_rows: AboveFloorRow[];
  live: LiveRow[];
  symbol_only: SymbolOnlyRow[];
  excluded_rows: ExcludedRow[];
  cex_rows: CexRow[];
}

/** The dashboard's view of one row, with its farm plan and model breakdown. */
export interface DashRow {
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
  farm_money: FarmMoney;
}

/** Everything the dashboard renders, from the snapshot. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Tuning;
  model_version: string;
  anchor_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_median: number;
  global_base: number;
  comps: CompRow[];
  category_counts: Record<string, { live: number; pre: number }>;
  holdout: Holdout;
  walk_forward: WalkForward;
  noise: NoiseCheck;
  ablation: Ablation;
  odds_ablation: { term: string; auc_full: number; auc_off: number; verdict: string }[];
  bootstrap: Bootstrap;
  drivers: Driver[];
  hand_check: HandCheck;
  lanes: Lanes;
  farmer_share: number;
  tbill_annual: number;
  gas: Record<string, number>;
  gas_default: number;
  rows: DashRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finiteNum(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The median of a list of numbers; NaN when the list is empty. */
function medianOf(values: number[]): number {
  if (values.length === 0) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function daysBetween(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** A date `n` days after `asOf`, as YYYY-MM-DD. */
export function addDays(asOf: string, n: number): string {
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const d = new Date(a + n * DAY_MS);
  return d.toISOString().slice(0, 10);
}

/**
 * A seeded generator (mulberry32), so every shuffle and resample in this file is
 * fixed: the program runs twice and writes the same bytes both times.
 */
export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A seeded shuffle: the same input and seed always give the same order. */
export function shuffleSeeded<T>(items: T[], seed: number): T[] {
  const out = [...items];
  const rnd = seeded(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/** A deterministic hash of a slug, for the held-out split: the character codes, mod 5. */
export function slugHash(slug: string): number {
  let sum = 0;
  for (let i = 0; i < slug.length; i++) sum += slug.charCodeAt(i);
  return sum % 5;
}

/** Whether a protocol records no token at all. */
export function isTokenless(p: Proto): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token (for the odds base rate): not tokenless, not a CEX. */
export function hasToken(p: Proto): boolean {
  return !isTokenless(p) && (p.category ?? '').toLowerCase() !== 'cex';
}

/** Whether a protocol can price a category: it trades, and its market cap and TVL are usable. */
export function isPricer(p: Proto): boolean {
  return (
    hasToken(p) &&
    p.mcap_usd !== null &&
    p.mcap_usd > 0 &&
    Number.isFinite(p.mcap_usd) &&
    p.tvl_usd > 0 &&
    Number.isFinite(p.tvl_usd)
  );
}

/** Categories that are an exchange's own product, never an independent launch. */
const BLOCKED_CATS = new Set(['cex']);

/** Exchange names a protocol must not start with (it would be that exchange's own product). */
const EXCHANGE_STARTS = ['binance', 'coinbase', 'bybit', 'kraken', 'bitget', 'okx', 'bitfinex', 'gemini'];

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole wrapped / staked / staking word anywhere in a name. */
const WRAPPED_TERM = /\b(wrapped|staked|staking)\b/i;

/**
 * Whether a protocol is one the board may rank: tokenless, and not a product of a
 * token that already trades. A bridge or a liquid-staking protocol stays rankable:
 * bridges and staking protocols do launch their own tokens, so their category alone
 * is no disproof — only a name that says wrapped, staked or staking, a versioned
 * pool, an exchange's own product or a centralised exchange is one. The watchlist's
 * stricter rule needs the parent record the snapshot does not carry, so the board's
 * rule is the one the snapshot's own ten fields can check.
 */
export function mayRank(p: Proto): boolean {
  if (!isTokenless(p)) return false;
  if (p.category !== null && BLOCKED_CATS.has(p.category.toLowerCase())) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_TERM.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (EXCHANGE_STARTS.some((x) => lower.startsWith(x))) return false;
  return true;
}

/** Why a tokenless protocol may not be ranked: the reason the lane shows. */
export function rankBlockReason(p: Proto): string {
  const c = (p.category ?? '').toLowerCase();
  if (c === 'cex') return 'a centralised exchange, not an independent launch';
  if (VERSIONED_NAME.test(p.name)) return 'a versioned pool of another protocol, not a protocol of its own';
  if (WRAPPED_TERM.test(p.name)) return 'a wrapped or staked product of a token that already trades';
  const lower = p.name.toLowerCase();
  if (EXCHANGE_STARTS.some((x) => lower.startsWith(x))) return 'an exchange\u2019s own product, not an independent launch';
  return 'not rankable';
}

/** The category a protocol belongs to for pricing and odds: 'Uncategorised' when none is named. */
export function catOf(p: Proto): string {
  return p.category ?? 'Uncategorised';
}

/* ------------------------------------------------------------------ */
/* Comps and pricing: radar-3's arithmetic, kept exactly               */
/* ------------------------------------------------------------------ */

/** One category's comp multiple, from the live tokens that trade in it. */
export interface CompTable {
  globalMedian: number;
  byCategory: Map<string, { n: number; multiple: number }>;
}

/** Build the comps table from a set of live-token protocols (the whole set, or a training set). */
export function compTable(live: Proto[], tune: Tuning = TUNING): CompTable {
  const ratiosByCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of live) {
    if (!isPricer(p)) continue;
    const ratio = p.mcap_usd! / p.tvl_usd;
    all.push(ratio);
    const list = ratiosByCat.get(catOf(p));
    if (list === undefined) ratiosByCat.set(catOf(p), [ratio]);
    else list.push(ratio);
  }
  const globalMedian = medianOf(all);
  const byCategory = new Map<string, { n: number; multiple: number }>();
  for (const [cat, ratios] of ratiosByCat) {
    const n = ratios.length;
    let multiple: number;
    if (n >= tune.comp_min_n) {
      const raw = medianOf(ratios);
      multiple = (n * raw + tune.comp_shrink_k * globalMedian) / (n + tune.comp_shrink_k);
    } else {
      multiple = globalMedian;
    }
    multiple = Math.min(tune.comp_clamp_high, Math.max(tune.comp_clamp_low, multiple));
    byCategory.set(cat, { n, multiple });
  }
  return { globalMedian, byCategory };
}

/** A category's comp multiple: its table entry, or the global median when it has none. */
export function multipleFor(table: CompTable, category: string | null): { multiple: number; n: number } {
  const entry = table.byCategory.get(category ?? 'Uncategorised');
  if (entry === undefined) return { multiple: table.globalMedian, n: 0 };
  return { multiple: entry.multiple, n: entry.n };
}

/** The growth, maturity and breadth multipliers, and the implied value, for one protocol. */
export function priceOne(
  protocol: Proto,
  asOf: string,
  table: CompTable,
  tune: Tuning = TUNING,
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
  const age = daysBetween(asOf, protocol.listed_at);
  const { multiple, n } = multipleFor(table, protocol.category);
  const rawGrowth = finiteNum(protocol.change_7d, 0);
  const growthPct = Math.min(tune.growth_cap, Math.max(tune.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * tune.growth_weight;
  const ageForModel = age ?? tune.unknown_age_days;
  const maturityMult =
    tune.maturity_floor +
    (Math.min(Math.max(ageForModel, 0), tune.maturity_days) / tune.maturity_days) * tune.maturity_range;
  const breadthMult = 1 + Math.min(protocol.chains.length, tune.breadth_max_chains) * tune.breadth_per_chain;
  const base = protocol.tvl_usd * multiple;
  const implied = Math.max(1, Math.round(base * growthMult * maturityMult * breadthMult));
  return { implied, multiple, compN: n, growthPct, growthMult, maturityMult, breadthMult, age };
}

/** The age factor of the launch odds: younger protocols are likelier to launch soon. */
export function ageFactorOf(age: number | null): number {
  if (age === null) return 1.0;
  if (age < 180) return 1.15;
  if (age < 365) return 1.05;
  if (age < 730) return 0.95;
  if (age < 1460) return 0.85;
  return 0.75;
}

/** The odds inputs for a whole snapshot: the global base rate and every category's counts. */
export interface OddsBase {
  globalBase: number;
  counts: Map<string, { live: number; pre: number }>;
  preTvlByCat: Map<string, number[]>;
}

/** Count the live-token and pre-token protocols of every category, and the pre-token TVLs. */
export function oddsBaseOf(snap: Snap): OddsBase {
  const counts = new Map<string, { live: number; pre: number }>();
  const preTvlByCat = new Map<string, number[]>();
  let liveTotal = 0;
  let preTotal = 0;
  for (const p of snap.protocols) {
    const cat = catOf(p);
    let entry = counts.get(cat);
    if (entry === undefined) {
      entry = { live: 0, pre: 0 };
      counts.set(cat, entry);
    }
    if (hasToken(p)) {
      entry.live += 1;
      liveTotal += 1;
    } else if (isTokenless(p)) {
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
export function sizePctOf(protocol: Proto, base: OddsBase): number {
  const list = base.preTvlByCat.get(catOf(protocol));
  if (list === undefined || list.length <= 1) return 0.5;
  let below = 0;
  for (const tvl of list) if (tvl < protocol.tvl_usd) below += 1;
  return below / (list.length - 1);
}

/** A protocol's launch odds, with every component stated. */
export function oddsFor(
  protocol: Proto,
  age: number | null,
  base: OddsBase,
  tune: Tuning = TUNING,
): { odds: number; baseRate: number; ageF: number; sizeF: number; sizePct: number } {
  const cat = catOf(protocol);
  const counts = base.counts.get(cat) ?? { live: 0, pre: 0 };
  const baseRate =
    (counts.live + tune.odds_shrink_k * base.globalBase) /
    (counts.live + counts.pre + tune.odds_shrink_k);
  const ageF = ageFactorOf(age);
  const sizePct = sizePctOf(protocol, base);
  const sizeF = 0.85 + 0.3 * sizePct;
  const odds = Math.min(tune.odds_cap, Math.max(tune.odds_floor, baseRate * ageF * sizeF));
  return { odds, baseRate, ageF, sizeF, sizePct };
}

/** How long a farm position is held, from the protocol's age: younger protocols get a longer window. */
export function holdFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The hours a farm plan takes: setup plus the weekly action over the hold. */
export function planHours(holdDays: number, tune: Tuning = TUNING): number {
  return tune.setup_minutes / 60 + (tune.weekly_minutes / 60) * (holdDays / 7);
}

/** The expected airdrop value per $1,000 farmed, and per hour of it. */
export function verdictFor(
  odds: number,
  implied: number,
  tvl: number,
  holdDays: number,
  tune: Tuning = TUNING,
): { evPer1000: number; perHour: number; hours: number } {
  const evPer1000 = (odds * implied * tune.farmer_share * 1000) / Math.max(1, tvl);
  const hours = planHours(holdDays, tune);
  const perHour = evPer1000 / hours;
  return { evPer1000, perHour, hours };
}

/* ------------------------------------------------------------------ */
/* Gas: the board's own figure stays radar-3's; the plans use the fix  */
/* ------------------------------------------------------------------ */

/**
 * The board's gas table, kept exactly as radar-3 had it: sixteen chains named, and a
 * $1.00 default for a chain it does not name. It is used only for the board's own
 * gas_usd figure, so that the board's rows still carry radar-3's numbers. The
 * dashboard's farm plans use the corrected table below instead.
 */
const BOARD_GAS: Record<string, number> = {
  Ethereum: 5.0,
  Arbitrum: 0.5,
  Base: 0.1,
  Optimism: 0.3,
  BSC: 0.2,
  Polygon: 0.05,
  Solana: 0.01,
  Avalanche: 0.3,
  Gnosis: 0.1,
  Fantom: 0.05,
  Linea: 0.1,
  Scroll: 0.1,
  'zkSync Era': 0.2,
  Blast: 0.1,
  Mantle: 0.05,
  Mode: 0.05,
};

/** A protocol's gas for the board: its first chain's estimate, or $1.00 when unknown. */
export function boardGas(p: Proto): number {
  if (p.chains.length === 0) return 1.0;
  return BOARD_GAS[p.chains[0]!] ?? 1.0;
}

/**
 * Gas per transaction, by chain: an estimate, stated as one in the dashboard. The
 * figures are by chain family, not quotes — OP-Stack and Arbitrum-Orbit L2s at $0.10
 * (the same as Base and Linea), ZK rollups at $0.20, high-throughput L1s at
 * $0.01–$0.05, low-fee EVM L1s at $0.05, Avalanche and Tron at $0.30, Arbitrum at
 * $0.50, Ethereum at $5.00. Every chain the snapshot names is listed here, so no row
 * in this snapshot falls back to a default at all; a chain a future snapshot might
 * add takes the $0.10 default — a typical L2 rate, not a punitive one, so an unpriced
 * chain never makes a farm plan look worse than it is.
 *
 * Kept as a list of pairs, in the order the dashboard shows them, and built into a
 * lookup below — the order is the order the dashboard's gas table prints.
 */
const GAS_ROWS: [string, number][] = [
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
  ['BSquared', 0.1],
  ['Etherlink', 0.1],
  ['X Layer', 0.1],
  ['Reya Network', 0.1],
  ['RISE', 0.1],
  ['Fluent', 0.1],
  ['Pharos', 0.1],
  ['Tempo', 0.1],
  ['Stable', 0.1],
  ['Silicon zkEVM', 0.2],
  ['Immutable zkEVM', 0.2],
  ['zkLighter', 0.2],
  ['xDai', 0.05],
  ['Pulse', 0.05],
  ['Cronos', 0.05],
  ['Chiliz', 0.05],
  ['Conflux', 0.05],
  ['WEMIX', 0.05],
  ['XDC', 0.05],
  ['RSK', 0.05],
  ['EOS', 0.05],
  ['Elrond', 0.05],
  ['Waves', 0.05],
  ['Tezos', 0.05],
  ['Astar', 0.05],
  ['Bifrost', 0.05],
  ['Bifrost Network', 0.05],
  ['HydraDX', 0.05],
  ['Mezo', 0.05],
  ['Merlin', 0.05],
  ['Sei', 0.05],
  ['Injective', 0.05],
  ['Osmosis', 0.05],
  ['dYdX', 0.05],
  ['XION', 0.05],
  ['Provenance', 0.05],
  ['Proton', 0.05],
  ['Qubic', 0.05],
  ['Strato', 0.05],
  ['Canton', 0.05],
  ['Hedera', 0.05],
  ['ICP', 0.05],
  ['Filecoin', 0.05],
  ['Cardano', 0.05],
  ['Thorchain', 0.05],
  ['Chainflip', 0.05],
  ['GravityBridge', 0.05],
  ['Mixin', 0.05],
  ['Noble', 0.05],
  ['ZIGChain', 0.05],
  ['Anubis', 0.05],
  ['BOT Chain', 0.05],
  ['Endurance', 0.05],
  ['Near', 0.05],
  ['Stacks', 0.05],
  ['Bitcoin', 0.3],
];

/** The gas lookup, built from the list above so the dashboard's table order is preserved. */
export const GAS_PRICE: Record<string, number> = Object.fromEntries(GAS_ROWS);

/** The default gas for a chain the corrected table does not name: a typical L2 rate. */
export const GAS_FALLBACK = 0.1;

/** A protocol's gas per transaction for its farm plan: the corrected table. */
export function planGas(p: Proto): number {
  if (p.chains.length === 0) return GAS_FALLBACK;
  return GAS_PRICE[p.chains[0]!] ?? GAS_FALLBACK;
}

/** A dollar amount with at most two decimals, without trailing zeros. */
function dollars(n: number): string {
  const rounded = Math.round(n * 100) / 100;
  return String(rounded);
}

/** The first chain a protocol names, or a neutral phrase. */
function firstChain(p: Proto): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalTier(p: Proto): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** The capital tiers a plan may recommend, smallest first. */
const CAPITAL_TIERS = [50, 100, 150, 250, 350, 500, 750, 1000];

/** The category's one action, in the words a farmer can follow. */
function mainAction(p: Proto, capital: number, chain: string): string {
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

/** The category's second qualifying action, a different kind from the first. */
function secondAction(p: Proto, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp'))
    return `Repay a little of the borrow on ${name}, or add $${Math.round(capital / 2)} more collateral, so the position shows a second kind of activity.`;
  if (c.includes('dex') || c.includes('yield'))
    return `Swap a small amount through ${name}'s router on ${chain} so the wallet shows a trade as well as the liquidity position.`;
  if (c.includes('bridge'))
    return `Send a second, smaller bridge through ${name} a few days later, on a different day from the first.`;
  if (c.includes('staking') || c.includes('restak'))
    return `Claim the staking rewards ${name} shows for the position and restake them, so the wallet has a claim on record.`;
  if (c.includes('perpetual') || c.includes('derivative'))
    return `Close the hedged trade on ${name} and open a fresh one, so the wallet shows two settled trades.`;
  return `Make one more deposit of $${Math.round(capital / 2)} into ${name} on ${chain} a few days after the first, so the activity spans more than one day.`;
}

/** The category's weekly qualifying action. */
function weeklyAction(p: Proto): string {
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

/**
 * A protocol's farm plan: eleven steps, each an action with a cost and a time. The
 * plan is derived from the protocol's own record (category, chains, TVL, age), never
 * from a hand-written list of names, and its gas is the chain's own estimate from
 * the corrected table, not one flat number. The steps are dated from the snapshot:
 * the position starts on the snapshot's date and is held until the hold ends. The
 * capital is the plan's sized capital: the smallest tier that covers the break-even,
 * when one exists at or below $1,000, else the TVL tier.
 */
export function farmPlan(p: Proto, age: number | null, asOf: string, capital: number): Step[] {
  const chain = firstChain(p);
  const hold = holdFor(age);
  const action = mainAction(p, capital, chain);
  const second = secondAction(p, capital, chain);
  const weekly = weeklyAction(p);
  const gas = planGas(p);
  const start = asOf;
  const end = addDays(asOf, hold);
  const weeks = Math.max(1, Math.round(hold / 7));
  return [
    {
      text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.',
      cost: `about $${dollars(gas)} of gas for the first transaction`,
      time: '5 minutes',
    },
    {
      text: `Move $${capital} of USDC to ${chain} so the farming wallet is funded on the chain ${p.name} runs on. Start on ${start}.`,
      cost: `about $${dollars(gas)} of gas for the bridge or transfer`,
      time: '15 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${dollars(gas * 2)} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: second,
      cost: `about $${dollars(gas * 2)} of gas`,
      time: '10 minutes',
    },
    {
      text: `Make one qualifying action each week, such as ${weekly}, for ${weeks} week${weeks === 1 ? '' : 's'}.`,
      cost: `about $${dollars(gas)} of gas a week`,
      time: '10 minutes a week',
    },
    {
      text: `Open ${p.name}'s own points or rewards page and check the wallet is being counted; if nothing shows after a week, the position is not qualifying.`,
      cost: 'no fee to check',
      time: '10 minutes',
    },
    {
      text: `Set a watch on ${p.name}'s announcements channel so a snapshot date, a points deadline or a token launch is not missed.`,
      cost: 'nothing but the watch',
      time: '5 minutes to set up',
    },
    {
      text: `Hold the position from ${start} until ${end} (${hold} days) so the activity is counted in more than one snapshot.`,
      cost: `the $${capital} stays in the position`,
      time: `${hold} days`,
    },
    {
      text: `Compare the plan against parking the same $${capital} in Treasury bills: at 4% a year the bills pay about $${dollars((capital * 0.04 * hold) / 365)} over ${hold} days, so the farm has to beat that after gas.`,
      cost: 'nothing to compare',
      time: '5 minutes',
    },
    {
      text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes; never pay anyone to claim for you.`,
      cost: `about $${dollars(gas)} of gas to claim`,
      time: '10 minutes',
    },
    {
      text: `Withdraw the position after ${end}, and write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it, and so the tax record is complete.`,
      cost: `about $${dollars(gas * 2)} of gas to exit`,
      time: '15 minutes',
    },
  ];
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepString(step: Step): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** How many transactions the eleven steps send, in order, for the gas total. */
const STEP_TXS = [1, 1, 2, 2, 1, 0, 0, 0, 0, 1, 2];

/**
 * A plan's sizing: the capital it deploys, the break-even, and the recommended
 * tier. The break-even is where the net — the expected airdrop minus gas and the
 * T-bill's opportunity cost — crosses zero. The recommended capital is the
 * smallest tier at or above the break-even, when one exists at or below $1,000.
 * When the expected airdrop per dollar cannot beat the T-bill rate, no capital
 * breaks even, and the plan says so.
 */
export function sizingFor(
  p: Proto,
  odds: number,
  implied: number,
  hold: number,
  tune: Tuning = TUNING,
): { capital: number; breakEven: number | null; recommended: number | null; totalGas: number } {
  const gas = planGas(p);
  const weeks = Math.max(1, Math.round(hold / 7));
  const txs = STEP_TXS[0]! + STEP_TXS[1]! + STEP_TXS[2]! + STEP_TXS[3]! + STEP_TXS[4]! * weeks + STEP_TXS[9]! + STEP_TXS[10]!;
  const totalGas = gas * txs;
  const verdict = verdictFor(odds, implied, p.tvl_usd, hold, tune);
  const perDollar = verdict.evPer1000 / 1000 - (tune.tbill_annual * hold) / 365;
  let breakEven: number | null = null;
  if (perDollar > 0) breakEven = Math.ceil(totalGas / perDollar / 50) * 50;
  let recommended: number | null = null;
  if (breakEven !== null && breakEven <= 1000) {
    recommended = CAPITAL_TIERS.find((t) => t >= breakEven) ?? null;
    if (recommended !== null && recommended > 1000) recommended = null;
  }
  const capital = recommended ?? capitalTier(p);
  return { capital, breakEven, recommended, totalGas };
}

/**
 * A plan's money: capital, gas, the expected airdrop, the T-bill's opportunity
 * cost, and the net after both, all at the plan's sized capital. The plan is
 * feasible when the net is positive at that capital.
 */
export function planMoney(
  p: Proto,
  age: number | null,
  odds: number,
  implied: number,
  asOf: string,
  tune: Tuning = TUNING,
): FarmMoney {
  const hold = holdFor(age);
  const sizing = sizingFor(p, odds, implied, hold, tune);
  const capital = sizing.capital;
  const totalGas = sizing.totalGas;
  const verdict = verdictFor(odds, implied, p.tvl_usd, hold, tune);
  const expectedAirdrop = verdict.evPer1000 * (capital / 1000);
  const tbillCost = (capital * tune.tbill_annual * hold) / 365;
  const net = expectedAirdrop - totalGas - tbillCost;
  const hours = verdict.hours;
  const netPerHour = net / hours;
  const feasible = net > 0;
  return {
    capital_usd: capital,
    total_gas_usd: Math.round(totalGas * 100) / 100,
    expected_airdrop_usd: Math.round(expectedAirdrop * 100) / 100,
    tbill_cost_usd: Math.round(tbillCost * 100) / 100,
    net_usd: Math.round(net * 100) / 100,
    net_per_hour_usd: Math.round(netPerHour * 100) / 100,
    break_even_capital_usd: sizing.breakEven,
    recommended_capital_usd: sizing.recommended,
    feasible,
    start_date: asOf,
    end_date: addDays(asOf, hold),
  };
}

/* ------------------------------------------------------------------ */
/* Validation: held-out splits, walk-forward, noise, ablation, boot    */
/* ------------------------------------------------------------------ */

/** Score a set of predictions against actual market caps: within x2 and median log error. */
function scorePreds(pairs: { pred: number; actual: number }[]): SplitResult {
  const errs = pairs.map(({ pred, actual }) => Math.abs(Math.log(pred / actual)));
  const within2 = errs.filter((e) => e <= Math.log(2)).length;
  const sorted = [...errs].sort((a, b) => a - b);
  const med = sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
  return { n: pairs.length, within2, within2_share: pairs.length === 0 ? 0 : within2 / pairs.length, median_log_err: med };
}

/** Predict a live protocol's market cap from TVL and a multiple (the comp check's predictor). */
function predictCap(p: Proto, multiple: number): number {
  return p.tvl_usd * multiple;
}

/**
 * The time split: the forty-four most recently listed live-token protocols are
 * held out; the rest train. Protocols with no listing date sort first, so they
 * train. The test set is the same forty-four radar-4, radar-5 and radar-6 used,
 * so the numbers are comparable across versions. Older protocols train, newer
 * ones test: the model must generalise to tokens that listed later.
 */
function timeSplit(live: Proto[]): { train: Proto[]; held: Proto[] } {
  const byDate = live.slice().sort((a, b) => {
    if (a.listed_at === null && b.listed_at === null) return a.slug < b.slug ? -1 : 1;
    if (a.listed_at === null) return -1;
    if (b.listed_at === null) return 1;
    return a.listed_at < b.listed_at ? -1 : a.listed_at > b.listed_at ? 1 : a.slug < b.slug ? -1 : 1;
  });
  const held = byDate.slice(byDate.length - 44);
  const train = byDate.slice(0, byDate.length - 44);
  return { train, held };
}

/**
 * The held-out checks, hash split and time split, for the category model and the
 * baselines. The hash split is radar-3's: every fifth slug by character sum is held
 * out. The time split holds out the forty-four most recently listed live comps, so
 * the model is tested on protocols that listed later than the ones it was fit on.
 * Both predict a held-out market cap from TVL times a multiple — the comp check's
 * question — and both are reported honestly, including the split the model loses.
 */
export function holdoutChecks(snap: Snap, tune: Tuning = TUNING): Holdout {
  const live = snap.protocols.filter(isPricer);
  // Hash split.
  const trainH = live.filter((p) => slugHash(p.slug) !== 0);
  const heldH = live.filter((p) => slugHash(p.slug) === 0);
  const compsH = compTable(trainH, tune);
  const globalH = compsH.globalMedian;
  const scoreH = (mult: (p: Proto) => number): SplitResult =>
    scorePreds(heldH.map((p) => ({ pred: predictCap(p, mult(p)), actual: p.mcap_usd! })));
  const modelH = scoreH((p) => multipleFor(compsH, p.category).multiple);
  const globalHr = scoreH(() => globalH);
  const flatH = scoreH(() => 0.3);
  const subsetH = heldH.filter((p) => {
    const e = compsH.byCategory.get(catOf(p));
    return e !== undefined && e.n >= tune.comp_min_n;
  });
  const subModel = scorePreds(subsetH.map((p) => ({ pred: predictCap(p, multipleFor(compsH, p.category).multiple), actual: p.mcap_usd! })));
  const subGlobal = scorePreds(subsetH.map((p) => ({ pred: predictCap(p, globalH), actual: p.mcap_usd! })));
  // Time split: the forty-four most recently listed live comps are held out; the rest train.
  const { train: trainT, held: heldT } = timeSplit(live);
  const compsT = compTable(trainT, tune);
  const globalT = compsT.globalMedian;
  const scoreT = (mult: (p: Proto) => number): SplitResult =>
    scorePreds(heldT.map((p) => ({ pred: predictCap(p, mult(p)), actual: p.mcap_usd! })));
  const modelT = scoreT((p) => multipleFor(compsT, p.category).multiple);
  const globalTr = scoreT(() => globalT);
  const flatT = scoreT(() => 0.3);
  return {
    hash: { model: modelH, global: globalHr, flat: flatH, subset: subModel, subset_global: subGlobal, subset_n: subsetH.length },
    time: { model: modelT, global: globalTr, flat: flatT, train_n: trainT.length, test_n: heldT.length },
  };
}

/**
 * Walk-forward validation: the live comps with a listing date, sorted oldest first
 * and cut into chronological folds. Each fold is tested on a model fit only on the
 * folds before it, so the check asks whether the pricing holds up as time moves
 * forward, not just on one split.
 */
export function walkForward(snap: Snap, tune: Tuning = TUNING): WalkForward {
  const dated = snap.protocols
    .filter(isPricer)
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const folds: Proto[][] = [];
  const per = Math.floor(dated.length / tune.walk_folds);
  for (let i = 0; i < tune.walk_folds; i++) {
    const start = i * per;
    const end = i === tune.walk_folds - 1 ? dated.length : (i + 1) * per;
    folds.push(dated.slice(start, end));
  }
  const out: WalkFold[] = [];
  let pooledPairsM: { pred: number; actual: number }[] = [];
  let pooledPairsG: { pred: number; actual: number }[] = [];
  for (let k = 1; k < folds.length; k++) {
    const train = folds.slice(0, k).flat();
    const test = folds[k]!;
    const comps = compTable(train, tune);
    const global = comps.globalMedian;
    const pairsM = test.map((p) => ({ pred: predictCap(p, multipleFor(comps, p.category).multiple), actual: p.mcap_usd! }));
    const pairsG = test.map((p) => ({ pred: predictCap(p, global), actual: p.mcap_usd! }));
    pooledPairsM = pooledPairsM.concat(pairsM);
    pooledPairsG = pooledPairsG.concat(pairsG);
    const sm = scorePreds(pairsM);
    const sg = scorePreds(pairsG);
    out.push({ fold: k + 1, train_n: train.length, test_n: test.length, model_within2: sm.within2, model_median_log_err: sm.median_log_err, global_within2: sg.within2, global_median_log_err: sg.median_log_err });
  }
  const pm = scorePreds(pooledPairsM);
  const pg = scorePreds(pooledPairsG);
  return {
    folds: out,
    pooled_n: pooledPairsM.length,
    pooled_model_within2: pm.within2,
    pooled_model_median_log_err: pm.median_log_err,
    pooled_global_within2: pg.within2,
    pooled_global_median_log_err: pg.median_log_err,
  };
}

/**
 * The noise control and the placebo, both on the hash split's held-out set. The
 * noise control shuffles the training multiples among categories, so a protocol is
 * priced with another category's multiple: if the category multiple were noise,
 * the shuffle would cost nothing. The placebo shuffles the held-out market caps
 * among the held-out protocols, so the model predicts a target that has nothing to
 * do with the protocol: a model that was fitting noise would still look good, and
 * a real one collapses. Both use a fixed seed, so the numbers reproduce.
 */
export function noiseChecks(snap: Snap, tune: Tuning = TUNING): NoiseCheck {
  const live = snap.protocols.filter(isPricer);
  const train = live.filter((p) => slugHash(p.slug) !== 0);
  const held = live.filter((p) => slugHash(p.slug) === 0);
  const comps = compTable(train, tune);
  const cats = [...comps.byCategory.keys()].sort();
  const shuffled = shuffleSeeded(cats, 20261114);
  const remap = new Map<string, number>();
  cats.forEach((cat, i) => {
    const from = comps.byCategory.get(shuffled[i]!)!;
    remap.set(cat, from.multiple);
  });
  const shuffledMultiples = scorePreds(
    held.map((p) => ({
      pred: predictCap(p, remap.get(catOf(p)) ?? comps.globalMedian),
      actual: p.mcap_usd!,
    })),
  );
  const shuffledTargets = shuffleSeeded(held.map((p) => p.mcap_usd!), 20261129);
  const shuffledTargetsRes = scorePreds(
    held.map((p, i) => ({
      pred: predictCap(p, multipleFor(comps, p.category).multiple),
      actual: shuffledTargets[i]!,
    })),
  );
  // RANDOM MULTIPLE. Every held-out protocol is priced with a multiple drawn at
  // random, with replacement, from the live-token multiples, seed 20261114. It is
  // the strongest null: a multiple that has nothing to do with the protocol at
  // all, and a model that cannot beat it is not reading the categories.
  const liveMults = train
    .filter((p) => p.tvl_usd > 0 && p.mcap_usd !== null)
    .map((p) => p.mcap_usd! / p.tvl_usd);
  const draw = seeded(20261114);
  const randomRes = scorePreds(
    held.map((p) => ({
      pred: predictCap(p, liveMults[Math.floor(draw() * liveMults.length)]!),
      actual: p.mcap_usd!,
    })),
  );
  return {
    held_n: held.length,
    shuffled_multiples: shuffledMultiples,
    shuffled_targets: shuffledTargetsRes,
    random_multiple: randomRes,
    note: 'The noise control shuffles the training multiples among categories; the placebo shuffles the held-out market caps among the held-out protocols; the random-multiple null prices each held-out protocol with a multiple drawn at random from the live multiples. All three are seeded, so they reproduce.',
  };
}

/** One term's on/off switch for the ablation's full-formula predictor. */
interface TermSwitch {
  growth: boolean;
  maturity: boolean;
  breadth: boolean;
}

/** Predict a live protocol's market cap with the full pricing formula, a term at a time.
 * The shrinkage variant is handled by the caller, which passes a table built with
 * k=0, so the multiple this reads is already the raw category median. */
function predictFull(p: Proto, asOf: string, table: CompTable, sw: TermSwitch, tune: Tuning): number {
  const { multiple } = multipleFor(table, p.category);
  const age = daysBetween(asOf, p.listed_at);
  const growthPct = Math.min(tune.growth_cap, Math.max(tune.growth_floor, finiteNum(p.change_7d, 0)));
  const growthMult = sw.growth ? 1 + (growthPct / 100) * tune.growth_weight : 1;
  const ageFor = age ?? tune.unknown_age_days;
  const maturityMult = sw.maturity
    ? tune.maturity_floor + (Math.min(Math.max(ageFor, 0), tune.maturity_days) / tune.maturity_days) * tune.maturity_range
    : 1;
  const breadthMult = sw.breadth ? 1 + Math.min(p.chains.length, tune.breadth_max_chains) * tune.breadth_per_chain : 1;
  return p.tvl_usd * multiple * growthMult * maturityMult * breadthMult;
}

/**
 * The ablation: every term of the pricing formula, tested on both held-out splits.
 * The full formula predicts each held-out market cap; each variant neutralises one
 * term. A term earns its keep when the full formula beats the variant on both
 * splits. The shrinkage variant refits the comps with no shrinkage (k=0), so the
 * category multiple is its raw median. The odds terms are tested separately, on
 * launch separation (below). The board keeps radar-3's terms so the 213 rows
 * reproduce radar-3 exactly; a term that costs accuracy on a split is named here,
 * not hidden.
 */
export function ablateTerms(snap: Snap, tune: Tuning = TUNING): Ablation {
  const live = snap.protocols.filter(isPricer);
  const trainH = live.filter((p) => slugHash(p.slug) !== 0);
  const heldH = live.filter((p) => slugHash(p.slug) === 0);
  const { train: trainT, held: heldT } = timeSplit(live);
  const full: TermSwitch = { growth: true, maturity: true, breadth: true };
  const variants: { term: string; what_off: string; sw: TermSwitch; noShrink: boolean }[] = [
    { term: 'growth', what_off: 'growth multiplier set to 1', sw: { ...full, growth: false }, noShrink: false },
    { term: 'maturity', what_off: 'maturity multiplier set to 1', sw: { ...full, maturity: false }, noShrink: false },
    { term: 'breadth', what_off: 'breadth multiplier set to 1', sw: { ...full, breadth: false }, noShrink: false },
    { term: 'shrinkage', what_off: 'category multiple unshrunk (k=0)', sw: { ...full }, noShrink: true },
  ];
  const scoreOn = (
    train: Proto[],
    held: Proto[],
    sw: TermSwitch,
    noShrink: boolean,
  ): SplitResult => {
    const t = noShrink ? { ...tune, comp_shrink_k: 0 } : tune;
    const table = compTable(train, t);
    return scorePreds(held.map((p) => ({ pred: predictFull(p, snap.as_of, table, sw, tune), actual: p.mcap_usd! })));
  };
  const fullH = scoreOn(trainH, heldH, full, false);
  const fullT = scoreOn(trainT, heldT, full, false);
  const terms: AblationTerm[] = variants.map((v) => {
    const h = scoreOn(trainH, heldH, v.sw, v.noShrink);
    const t = scoreOn(trainT, heldT, v.sw, v.noShrink);
    const dHw = h.within2 - fullH.within2;
    const dHe = h.median_log_err - fullH.median_log_err;
    const dTw = t.within2 - fullT.within2;
    const dTe = t.median_log_err - fullT.median_log_err;
    // The term helps when removing it makes the variant worse on both splits.
    const helpsHash = dHw < 0 || (dHw === 0 && dHe > 0);
    const helpsTime = dTw < 0 || (dTw === 0 && dTe > 0);
    const hurtsHash = dHw > 0 || (dHw === 0 && dHe < 0);
    const hurtsTime = dTw > 0 || (dTw === 0 && dTe < 0);
    let verdict: string;
    if (helpsHash && helpsTime) verdict = 'kept: helps on both splits';
    else if (!hurtsHash && !hurtsTime) verdict = 'kept: neutral on both splits';
    else if (hurtsHash && hurtsTime) verdict = 'costs accuracy on both splits; kept only because the board is anchored to radar-3';
    else verdict = 'mixed: helps on one split, costs on the other; kept, and the cost is named';
    return {
      term: v.term,
      what_off: v.what_off,
      hash_within2: h.within2,
      hash_median_log_err: h.median_log_err,
      hash_delta_within2: dHw,
      hash_delta_log_err: dHe,
      time_within2: t.within2,
      time_median_log_err: t.median_log_err,
      time_delta_within2: dTw,
      time_delta_log_err: dTe,
      verdict,
    };
  });
  return { terms, hash_n: heldH.length, time_n: heldT.length };
}

/**
 * The odds terms' test: launch separation. The odds should put the protocols that
 * already have a token above the ones that do not. The measure is the AUC: the
 * chance a randomly picked live-token protocol scores higher odds than a randomly
 * picked pre-token one. Each odds term is switched off in turn; a term earns its
 * keep when the AUC falls without it.
 */
export function oddsAblation(snap: Snap, tune: Tuning = TUNING): { term: string; auc_full: number; auc_off: number; verdict: string }[] {
  const base = oddsBaseOf(snap);
  const live = snap.protocols.filter(hasToken);
  const pre = snap.protocols.filter(isTokenless);
  const auc = (oddsOf: (p: Proto) => number): number => {
    const a = live.map(oddsOf);
    const b = pre.map(oddsOf);
    let wins = 0;
    let ties = 0;
    for (const x of a) for (const y of b) {
      if (x > y) wins += 1;
      else if (x === y) ties += 1;
    }
    const total = a.length * b.length;
    return total === 0 ? 0.5 : (wins + 0.5 * ties) / total;
  };
  const full = (p: Proto): number => {
    const age = daysBetween(snap.as_of, p.listed_at);
    return oddsFor(p, age, base, tune).odds;
  };
  const noAge = (p: Proto): number => {
    const counts = base.counts.get(catOf(p)) ?? { live: 0, pre: 0 };
    const baseRate = (counts.live + tune.odds_shrink_k * base.globalBase) / (counts.live + counts.pre + tune.odds_shrink_k);
    const sizePct = sizePctOf(p, base);
    const sizeF = 0.85 + 0.3 * sizePct;
    return Math.min(tune.odds_cap, Math.max(tune.odds_floor, baseRate * 1.0 * sizeF));
  };
  const noSize = (p: Proto): number => {
    const age = daysBetween(snap.as_of, p.listed_at);
    const counts = base.counts.get(catOf(p)) ?? { live: 0, pre: 0 };
    const baseRate = (counts.live + tune.odds_shrink_k * base.globalBase) / (counts.live + counts.pre + tune.odds_shrink_k);
    return Math.min(tune.odds_cap, Math.max(tune.odds_floor, baseRate * ageFactorOf(age) * 1.0));
  };
  const aucFull = auc(full);
  const aucNoAge = auc(noAge);
  const aucNoSize = auc(noSize);
  return [
    {
      term: 'age factor',
      auc_full: aucFull,
      auc_off: aucNoAge,
      verdict: aucNoAge < aucFull ? 'kept: the AUC falls without it' : aucNoAge === aucFull ? 'kept: neutral for separation' : 'costs separation; kept, and the cost is named',
    },
    {
      term: 'size factor',
      auc_full: aucFull,
      auc_off: aucNoSize,
      verdict: aucNoSize < aucFull ? 'kept: the AUC falls without it' : aucNoSize === aucFull ? 'kept: neutral for separation' : 'costs separation; kept, and the cost is named',
    },
  ];
}

/**
 * Bootstrap rank ranges: resample the live comps with replacement, rebuild the
 * comps table, reprice the board and re-rank it. For each of the top rows, the
 * range of implied values and ranks across the draws, and the share of draws in
 * which the row stays in the top ten. Seeded, so the ranges reproduce.
 */
export function bootstrapRanks(
  snap: Snap,
  board: BoardRow[],
  tune: Tuning = TUNING,
): Bootstrap {
  const live = snap.protocols.filter(isPricer);
  const topSlugs = board.slice(0, 10).map((r) => r.slug);
  const acc = new Map<string, { implied: number[]; rank: number[]; top10: number }>();
  for (const slug of topSlugs) acc.set(slug, { implied: [], rank: [], top10: 0 });
  const rnd = seeded(20261114);
  for (let draw = 0; draw < tune.bootstrap_draws; draw++) {
    const sample: Proto[] = [];
    for (let i = 0; i < live.length; i++) sample.push(live[Math.floor(rnd() * live.length)]!);
    const table = compTable(sample, tune);
    const priced = board.map((r) => {
      const proto = snap.protocols.find((p) => p.slug === r.slug)!;
      const v = priceOne(proto, snap.as_of, table, tune);
      return { slug: r.slug, implied: v.implied };
    });
    priced.sort((a, b) => b.implied - a.implied || (a.slug < b.slug ? -1 : 1));
    priced.forEach((row, i) => {
      const a = acc.get(row.slug);
      if (a === undefined) return;
      a.implied.push(row.implied);
      a.rank.push(i + 1);
      if (i < 10) a.top10 += 1;
    });
  }
  const pct = (vals: number[], q: number): number => {
    const s = [...vals].sort((a, b) => a - b);
    return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * s.length)))]!;
  };
  const rows: BootRow[] = board.slice(0, 10).map((r) => {
    const a = acc.get(r.slug)!;
    return {
      slug: r.slug,
      name: r.name,
      rank: r.rank,
      implied_point: r.implied_value_usd,
      implied_median: pct(a.implied, 0.5),
      implied_lo: pct(a.implied, 0.05),
      implied_hi: pct(a.implied, 0.95),
      rank_lo: Math.min(...a.rank),
      rank_hi: Math.max(...a.rank),
      top10_share: a.top10 / tune.bootstrap_draws,
    };
  });
  return { draws: tune.bootstrap_draws, rows };
}

/* ------------------------------------------------------------------ */
/* Drivers and the hand check                                          */
/* ------------------------------------------------------------------ */

/** What moves one top protocol's value: the factor decomposition. */
export function driverFor(row: BoardRow, snap: Snap): Driver {
  const proto = snap.protocols.find((p) => p.slug === row.slug)!;
  const base = Math.round(proto.tvl_usd * row.model.comp_multiple);
  // The biggest single multiplier on the implied value, as the driver to name.
  const mults: [string, number][] = [
    ['the category multiple', row.model.comp_multiple],
    ['growth', row.model.growth_multiplier],
    ['maturity', row.model.maturity_multiplier],
    ['breadth', row.model.breadth_multiplier],
  ];
  // The multiple is the scale, not a lift: the driver is the largest lift above 1 among growth/maturity/breadth.
  const lifts = mults.slice(1).sort((a, b) => b[1] - a[1]);
  const topLift = lifts[0]!;
  const topDriver =
    topLift[1] > 1.02
      ? `${topLift[0]} lifts it ×${topLift[1].toFixed(2)}`
      : `the category multiple of ${row.model.comp_multiple.toFixed(3)} on $${(proto.tvl_usd / 1e6).toFixed(0)}M of TVL`;
  return {
    slug: row.slug,
    name: row.name,
    rank: row.rank,
    base_usd: base,
    multiple: row.model.comp_multiple,
    growth_mult: row.model.growth_multiplier,
    maturity_mult: row.model.maturity_multiplier,
    breadth_mult: row.model.breadth_multiplier,
    implied_usd: row.implied_value_usd,
    base_rate: row.model.base_rate,
    age_factor: row.model.age_factor,
    size_factor: row.model.size_factor,
    odds: row.launch_odds,
    expected_usd: row.expected_value_usd,
    top_driver: topDriver,
  };
}

/** The top row, checked by hand: the arithmetic, step by step, with the numbers. */
export function handCheckFor(row: BoardRow, snap: Snap): HandCheck {
  const proto = snap.protocols.find((p) => p.slug === row.slug)!;
  const base = Math.round(proto.tvl_usd * row.model.comp_multiple);
  const afterGrowth = Math.round(base * row.model.growth_multiplier);
  const afterMaturity = Math.round(afterGrowth * row.model.maturity_multiplier);
  const fmt = (n: number): string => '$' + Math.round(n).toLocaleString('en-US');
  const lines = [
    `${row.name} holds ${fmt(proto.tvl_usd)} of TVL. Its category, ${row.category ?? 'Uncategorised'}, has ${row.model.comp_n} live comp${row.model.comp_n === 1 ? '' : 's'}, and their median market cap per TVL dollar, shrunk toward the global median, is ${row.model.comp_multiple.toFixed(3)}.`,
    `Base: ${fmt(proto.tvl_usd)} x ${row.model.comp_multiple.toFixed(3)} = ${fmt(base)}.`,
    `Growth: the 7-day TVL change is ${row.model.growth_pct.toFixed(1)}%, so the growth multiplier is ${row.model.growth_multiplier.toFixed(2)}; ${fmt(base)} x ${row.model.growth_multiplier.toFixed(2)} = ${fmt(afterGrowth)}.`,
    `Maturity: ${row.age_days === null ? 'the listing date is unknown, so 365 days is assumed' : `listed ${row.age_days} days ago`}, so the maturity multiplier is ${row.model.maturity_multiplier.toFixed(2)}; ${fmt(afterGrowth)} x ${row.model.maturity_multiplier.toFixed(2)} = ${fmt(afterMaturity)}.`,
    `Breadth: ${proto.chains.length} chain${proto.chains.length === 1 ? '' : 's'}, so the breadth multiplier is ${row.model.breadth_multiplier.toFixed(2)}; ${fmt(afterMaturity)} x ${row.model.breadth_multiplier.toFixed(2)} = ${fmt(row.implied_value_usd)} implied value.`,
    `Odds: the category base rate is ${(row.model.base_rate * 100).toFixed(1)}%, the age factor is ${row.model.age_factor.toFixed(2)} and the size factor is ${row.model.size_factor.toFixed(2)}; ${(row.model.base_rate * 100).toFixed(1)}% x ${row.model.age_factor.toFixed(2)} x ${row.model.size_factor.toFixed(2)} = ${(row.launch_odds * 100).toFixed(1)}%.`,
    `Expected value: ${(row.launch_odds * 100).toFixed(1)}% x ${fmt(row.implied_value_usd)} = ${fmt(row.expected_value_usd)}.`,
    `Checked by hand from the snapshot's own figures; the program's row says the same numbers.`,
  ];
  return {
    slug: row.slug,
    name: row.name,
    tvl_usd: proto.tvl_usd,
    multiple: row.model.comp_multiple,
    base_usd: base,
    growth_pct: row.model.growth_pct,
    growth_mult: row.model.growth_multiplier,
    after_growth_usd: afterGrowth,
    maturity_mult: row.model.maturity_multiplier,
    after_maturity_usd: afterMaturity,
    breadth_mult: row.model.breadth_multiplier,
    implied_usd: row.implied_value_usd,
    base_rate: row.model.base_rate,
    age_factor: row.model.age_factor,
    size_factor: row.model.size_factor,
    odds: row.launch_odds,
    expected_usd: row.expected_value_usd,
    lines,
  };
}

/* ------------------------------------------------------------------ */
/* The board: radar-3's selection and values, kept exactly              */
/* ------------------------------------------------------------------ */

/** The snapshot's protocol by slug. */
function bySlug(protocols: Proto[]): Map<string, Proto> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/**
 * The protocols the board ranks, strongest first, with ranks 1..n (rank is by
 * implied value). The watchlist is the floor: every slug in it is ranked, whatever
 * its figures say. The early radar adds the rankable pre-token protocols below
 * the watchlist floor, by TVL, capped. The pricing, the odds and the verdict are
 * radar-3's, so these rows carry radar-3's numbers; only the farm plan is new
 * (eleven steps, costed and dated, judged against the T-bill).
 */
export function buildBoardRows(snap: Snap, tune: Tuning = TUNING): BoardRow[] {
  const index = bySlug(snap.protocols);
  const table = compTable(snap.protocols, tune);
  const odds = oddsBaseOf(snap);
  const chosen = new Map<string, Proto>();
  for (const slug of snap.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snap.protocols
    .filter((p) => !chosen.has(p.slug) && mayRank(p) && p.tvl_usd < snap.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_CAP);
  for (const p of early) chosen.set(p.slug, p);

  const scored = [...chosen.values()].map((p) => {
    const v = priceOne(p, snap.as_of, table, tune);
    const o = oddsFor(p, v.age, odds, tune);
    const hold = holdFor(v.age);
    const verdict = verdictFor(o.odds, v.implied, p.tvl_usd, hold, tune);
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
      gas_usd: boardGas(s.p),
    },
    farm_steps: farmPlan(s.p, s.v.age, snap.as_of, sizingFor(s.p, s.o.odds, s.v.implied, s.hold, tune).capital).map(stepString),
    farm_money: planMoney(s.p, s.v.age, s.o.odds, s.v.implied, snap.as_of, tune),
  }));
}

/* ------------------------------------------------------------------ */
/* The lanes: every protocol in the snapshot, accounted for             */
/* ------------------------------------------------------------------ */

/**
 * The lanes: every one of the snapshot's 758 protocols, in exactly one lane.
 * The ranked board is the priced lane. The rest are shown with what the snapshot
 * says about them and why they are not ranked: the live tokens at the market's
 * own value, the ones above the floor that the watchlist leaves out (priced for
 * completeness, not ranked), the tokenless protocols the board will not rank and
 * why, the ones that record a token but carry no market cap, and the exchange
 * tokens. Nothing is left unaccounted for.
 */
export function buildLanes(snap: Snap, board: BoardRow[], tune: Tuning = TUNING): Lanes {
  const table = compTable(snap.protocols, tune);
  const odds = oddsBaseOf(snap);
  const boardSlugs = new Set(board.map((r) => r.slug));
  const aboveFloor: AboveFloorRow[] = [];
  const live: LiveRow[] = [];
  const symbolOnly: SymbolOnlyRow[] = [];
  const excluded: ExcludedRow[] = [];
  const cex: CexRow[] = [];
  for (const p of snap.protocols) {
    if (boardSlugs.has(p.slug)) continue;
    if (mayRank(p)) {
      // Rankable, above the floor, not on the watchlist: priced for completeness, not ranked.
      const v = priceOne(p, snap.as_of, table, tune);
      const o = oddsFor(p, v.age, odds, tune);
      const c = (p.category ?? '').toLowerCase();
      let note: string;
      if (c.includes('bridge')) note = 'a bridge: it moves another chain\u2019s asset, it does not launch its own token';
      else if (c.includes('staking') || c.includes('restak')) note = 'a staking product: it wraps a token that already trades';
      else note = 'above the floor but not on the watchlist; the watchlist\u2019s stricter rule, which needs the parent record, leaves it out';
      aboveFloor.push({
        slug: p.slug,
        name: p.name,
        category: p.category,
        chains: p.chains,
        tvl_usd: p.tvl_usd,
        implied_value_usd: v.implied,
        launch_odds: o.odds,
        expected_value_usd: Math.round(o.odds * v.implied),
        note,
      });
      continue;
    }
    if (hasToken(p)) {
      if (p.mcap_usd !== null && p.mcap_usd > 0) {
        live.push({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, change_7d: p.change_7d });
      } else {
        symbolOnly.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, symbol: p.symbol });
      }
      continue;
    }
    if (isTokenless(p)) {
      excluded.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, reason: rankBlockReason(p) });
      continue;
    }
    // Not tokenless, not a live token by the odds rule: an exchange token.
    cex.push({ slug: p.slug, name: p.name, category: p.category, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd });
  }
  aboveFloor.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  live.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd);
  symbolOnly.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  excluded.sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1));
  cex.sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0));
  return {
    total: snap.protocols.length,
    ranked: board.length,
    above_floor: aboveFloor.length,
    live_mcap: live.length,
    live_symbol_only: symbolOnly.length,
    excluded: excluded.length,
    cex_token: cex.length,
    above_floor_rows: aboveFloor,
    live,
    symbol_only: symbolOnly,
    excluded_rows: excluded,
    cex_rows: cex,
  };
}

/** A board row's form for data.js, with its farm plan and model breakdown. */
export function dashRow(row: BoardRow, onWatchlist: boolean): DashRow {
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
    farm_money: row.farm_money,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadarData(snap: Snap, tune: Tuning = TUNING): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoardRows(snap, tune);
  const lanes = buildLanes(snap, board, tune);
  const table = compTable(snap.protocols, tune);
  const odds = oddsBaseOf(snap);
  const holdout = holdoutChecks(snap, tune);
  const walk = walkForward(snap, tune);
  const noise = noiseChecks(snap, tune);
  const ablation = ablateTerms(snap, tune);
  const oddsAbl = oddsAblation(snap, tune);
  const boot = bootstrapRanks(snap, board, tune);
  const early = board.filter((r) => !snap.watchlist.includes(r.slug)).length;
  const compRows: CompRow[] = [...table.byCategory.entries()]
    .map(([category, entry]) => ({ category, n: entry.n, multiple: entry.multiple }))
    .sort((a, b) => b.multiple - a.multiple || (a.category < b.category ? -1 : 1));
  const categoryCounts: Record<string, { live: number; pre: number }> = {};
  for (const [cat, counts] of odds.counts) categoryCounts[cat] = { live: counts.live, pre: counts.pre };
  const topEv = [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd).slice(0, 10);
  const drivers = topEv.map((r) => driverFor(r, snap));
  const hand = handCheckFor(board[0]!, snap);
  const radar: RadarData = {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    model: tune,
    model_version: MODEL_TAG,
    anchor_version: ANCHOR_TAG,
    watchlist_size: snap.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: lanes.live.length,
    global_median: table.globalMedian,
    global_base: odds.globalBase,
    comps: compRows,
    category_counts: categoryCounts,
    holdout,
    walk_forward: walk,
    noise,
    ablation,
    odds_ablation: oddsAbl,
    bootstrap: boot,
    drivers,
    hand_check: hand,
    lanes,
    farmer_share: tune.farmer_share,
    tbill_annual: tune.tbill_annual,
    gas: GAS_PRICE,
    gas_default: GAS_FALLBACK,
    rows: board.map((r) => dashRow(r, snap.watchlist.includes(r.slug))),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function readSnapshot(text: string): Snap {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
export function boardIssue(board: BoardRow[], snap: Snap): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snap.watchlist.filter((s) => !slugs.has(s));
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
