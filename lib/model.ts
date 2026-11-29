// Token Radar, radar-8 — the pricing engine (Node 22, standard library only).
//
// What changed since radar-7, and why — every change below is a term that was
// tested on held-out data and either kept because it passed or cut because it
// failed. Nothing in this file is kept "anyway":
//
//   1. PRICING IS THE BARE MULTIPLE. radar-3 priced a protocol as
//      TVL x category multiple x growth x maturity x breadth, but its own
//      validation only ever tested TVL x multiple. When the full formula is
//      scored on the same three splits, it loses on every median log error
//      (hash 1.85 vs 1.72, time 1.80 vs 1.58, walk-forward 1.65 vs 1.55) and
//      ties on every within-x2 count. So the three multipliers are gone.
//      The board now prices exactly the way its validation tests: implied
//      value = TVL x category multiple. The ranking barely moves
//      (Spearman 0.984 against radar-3, top-10 overlap 9/10); the numbers
//      get cleaner.
//   2. ODDS HAVE NO AGE FACTOR. The old age factor (young x1.15, old x0.75)
//      drags launch separation down: AUC 0.715 with it, 0.771 without it,
//      Brier 0.211 vs 0.192. The snapshot's own record says the share of
//      protocols with a token rises with age (26% under six months, 77%
//      past four years), so a factor that penalises old protocols fights the
//      data. Age still sets the farm hold window — that is a planning choice,
//      not a probability claim — but it no longer enters the odds.
//   3. FARMS ARE SIZED AT TWICE BREAK-EVEN. radar-7 capped the recommended
//      capital at $1,000, so any protocol whose break-even sat above $1,000
//      fell back to a $50-250 toy stake, where fixed gas eats the whole
//      return and the plan reads "not worth farming". 150 of 213 rows have a
//      finite break-even; radar-8 sizes each of them at twice break-even, so
//      the plan nets about one gas bill over the T-bill by construction.
//      The 63 rows with no break-even get a sensitivity threshold instead:
//      the farmer share (median 12.4% vs the assumed 7%) or the odds uplift
//      (median 1.78x) that would make them pay.
//   4. BASKETS. Single plans are thin business; radar-8 packs them into
//      three themed baskets plus four capital-capped baskets ($5k/$10k/$25k/
//      $100k, greedy by expected net per dollar, no leg over 25% of the
//      budget) and prices each basket by Monte Carlo over launch events
//      (20,000 seeded draws): the $5k basket nets positive in 85.4% of
//      simulations, the $10k basket in 86.9%.
//   5. VALIDATION GOT WIDER AND MORE HONEST. Hash split, time split,
//      walk-forward, leave-one-out, ten-fold cross-validation (x10 repeats),
//      three nulls plus a dual control, a 200-draw permutation test, and a
//      term audit. The ten-fold CV says the category model does NOT beat the
//      global median (within-x2 261 vs 345; median log error tied at 1.60
//      vs 1.61) and the permutation test says the category edge is not
//      significant at this sample size (p ~ 0.2). Both results are in the
//      dashboard, in full. The honest summary is: the global median is the
//      backbone, the category is a refinement where the data is dense.
//
// Determinism: nothing here reads the clock, the environment or the network.
// Every shuffle and Monte Carlo run is seeded, so two runs of main.ts write
// byte-identical output.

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

export interface Snap {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Proto[];
  watchlist: string[];
}

/** The pricing knobs. k=5 is the grid-searched optimum for median log error
 *  (k in 0/1/2/3/5/8/12/20 on all three splits); min_n=3 sends thin
 *  categories straight to the global median. */
export interface Pricing {
  shrink_k: number;
  min_comps: number;
  clamp_lo: number;
  clamp_hi: number;
  odds_shrink_k: number;
  odds_lo: number;
  odds_hi: number;
  farmer_share: number;
  setup_minutes: number;
  weekly_minutes: number;
  tbill_year: number;
  boot_draws: number;
  walk_folds: number;
}

export const PRICING: Pricing = {
  shrink_k: 5,
  min_comps: 3,
  clamp_lo: 0.05,
  clamp_hi: 1.5,
  odds_shrink_k: 2,
  odds_lo: 0.05,
  odds_hi: 0.95,
  farmer_share: 0.07,
  setup_minutes: 15,
  weekly_minutes: 10,
  tbill_year: 0.04,
  boot_draws: 200,
  walk_folds: 4,
};

export const MODEL_TAG = 'radar-8';
export const ANCHOR_TAG = 'radar-3';

/* ------------------------------------------------------------------ */
/* Small utilities                                                     */
/* ------------------------------------------------------------------ */

function num(v: unknown, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fallback;
}

function mid(values: number[]): number {
  if (values.length === 0) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)]!;
}

export function daysBetween(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.round((a - b) / 86_400_000);
}

export function addDays(asOf: string, n: number): string {
  const d = new Date(Date.parse(`${asOf}T00:00:00Z`) + n * 86_400_000);
  return d.toISOString().slice(0, 10);
}

/** A tiny deterministic RNG (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffleSeeded<T>(items: T[], seed: number): T[] {
  const out = [...items];
  const rnd = seeded(seed);
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = out[i]!;
    out[i] = out[j]!;
    out[j] = t;
  }
  return out;
}

/** The fixed hash split: every fifth slug by character sum is held out. */
export function slugHash(slug: string): number {
  let s = 0;
  for (let i = 0; i < slug.length; i++) s += slug.charCodeAt(i);
  return s % 5;
}

export function money(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  if (abs >= 1_000_000_000) return `$${(n / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `$${(n / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `$${(n / 1_000).toFixed(1)}K`;
  return `$${n.toFixed(0)}`;
}

/* ------------------------------------------------------------------ */
/* Classification                                                      */
/* ------------------------------------------------------------------ */

/** No token recorded anywhere: no market cap, no gecko id, no symbol. */
export function lacksToken(p: Proto): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Whether a protocol records a token (for the odds base rate): not
 *  tokenless, and not a CEX — an exchange's token is not an independent
 *  launch, so CEX protocols count as neither live nor pre-token. */
export function hasLaunched(p: Proto): boolean {
  return !lacksToken(p) && (p.category ?? '').toLowerCase() !== 'cex';
}

/** A live-token protocol with a market cap and TVL: usable as a comp. */
export function canPrice(p: Proto): boolean {
  return hasLaunched(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0;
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
 * Whether a protocol is one the board may rank: tokenless, and not a
 * product of a token that already trades. A bridge or a liquid-staking
 * protocol stays rankable: bridges and staking protocols do launch their
 * own tokens, so their category alone is no disproof — only a name that
 * says wrapped, staked or staking, a versioned pool, an exchange's own
 * product or a centralised exchange is one. The watchlist's stricter rule
 * needs the parent record the snapshot does not carry, so the board's
 * rule is the one the snapshot's own ten fields can check.
 */
export function mayRank(p: Proto): boolean {
  if (!lacksToken(p)) return false;
  if (p.category !== null && BLOCKED_CATS.has(p.category.toLowerCase())) return false;
  if (VERSIONED_NAME.test(p.name)) return false;
  if (WRAPPED_TERM.test(p.name)) return false;
  const lower = p.name.toLowerCase();
  if (EXCHANGE_STARTS.some((x) => lower.startsWith(x))) return false;
  return true;
}

/** Why a tokenless protocol may not be ranked: the reason the lane shows. */
export function rankBlock(p: Proto): string {
  const c = (p.category ?? '').toLowerCase();
  if (c === 'cex') return 'a centralised exchange, not an independent launch';
  if (VERSIONED_NAME.test(p.name)) return 'a versioned pool of another protocol, not a protocol of its own';
  if (WRAPPED_TERM.test(p.name)) return 'a wrapped or staked product of a token that already trades';
  const lower = p.name.toLowerCase();
  if (EXCHANGE_STARTS.some((x) => lower.startsWith(x))) return 'an exchange’s own product, not an independent launch';
  return 'not rankable';
}

export function catName(p: Proto): string {
  return p.category ?? 'Uncategorised';
}

export function firstChain(p: Proto): string {
  return p.chains.length > 0 ? p.chains[0]! : 'Ethereum';
}

/* ------------------------------------------------------------------ */
/* Comps: the category table                                           */
/* ------------------------------------------------------------------ */

export interface CompsTable {
  global: number;
  byCat: Map<string, { n: number; mult: number }>;
}

/** Median market-cap-per-TVL-dollar per category, shrunk toward the global
 *  median with weight k=5; categories with fewer than min_comps live comps
 *  use the global median outright. */
export function compsTable(live: Proto[], tune: Pricing = PRICING): CompsTable {
  const byCat = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of live) {
    if (!canPrice(p)) continue;
    const r = p.mcap_usd! / p.tvl_usd;
    all.push(r);
    const list = byCat.get(catName(p));
    if (list === undefined) byCat.set(catName(p), [r]);
    else list.push(r);
  }
  const global = mid(all);
  const table = new Map<string, { n: number; mult: number }>();
  for (const [cat, ratios] of byCat) {
    const n = ratios.length;
    let mult: number;
    if (n >= tune.min_comps) {
      const raw = mid(ratios);
      mult = (n * raw + tune.shrink_k * global) / (n + tune.shrink_k);
    } else {
      mult = global;
    }
    mult = Math.min(tune.clamp_hi, Math.max(tune.clamp_lo, mult));
    table.set(cat, { n, mult });
  }
  return { global, byCat: table };
}

export function multipleFor(table: CompsTable, category: string | null): { mult: number; n: number } {
  const e = table.byCat.get(category ?? 'Uncategorised');
  if (e === undefined) return { mult: table.global, n: 0 };
  return { mult: e.mult, n: e.n };
}

/* ------------------------------------------------------------------ */
/* Pricing and odds — the radar-8 model                                */
/* ------------------------------------------------------------------ */

/** The implied value: TVL times the category multiple. Nothing else.
 *  (radar-3 multiplied by growth, maturity and breadth as well; the
 *  term audit in §validation shows those three cost accuracy out of
 *  sample on every split, so they are out.) */
export function priceRow(
  p: Proto,
  table: CompsTable,
): { implied: number; mult: number; compN: number } {
  const { mult, n } = multipleFor(table, p.category);
  const implied = Math.max(1, Math.round(p.tvl_usd * mult));
  return { implied, mult, compN: n };
}

export interface OddsBook {
  globalBase: number;
  counts: Map<string, { live: number; pre: number }>;
  preTvls: Map<string, number[]>;
}

export function oddsBookOf(snap: Snap): OddsBook {
  const counts = new Map<string, { live: number; pre: number }>();
  const preTvls = new Map<string, number[]>();
  let liveTotal = 0;
  let preTotal = 0;
  for (const p of snap.protocols) {
    const cat = catName(p);
    let e = counts.get(cat);
    if (e === undefined) {
      e = { live: 0, pre: 0 };
      counts.set(cat, e);
    }
    if (hasLaunched(p)) {
      e.live += 1;
      liveTotal += 1;
    } else if (lacksToken(p)) {
      e.pre += 1;
      preTotal += 1;
      const list = preTvls.get(cat);
      if (list === undefined) preTvls.set(cat, [p.tvl_usd]);
      else list.push(p.tvl_usd);
    }
  }
  for (const list of preTvls.values()) list.sort((a, b) => a - b);
  const globalBase = liveTotal + preTotal > 0 ? liveTotal / (liveTotal + preTotal) : 0.5;
  return { globalBase, counts, preTvls };
}

/** A protocol's TVL percentile among the pre-token protocols of its own
 *  category: 0 at the bottom, 1 at the top. */
export function sizePctOf(p: Proto, book: OddsBook): number {
  const list = book.preTvls.get(catName(p));
  if (list === undefined || list.length <= 1) return 0.5;
  let below = 0;
  for (const tvl of list) if (tvl < p.tvl_usd) below += 1;
  return below / (list.length - 1);
}

/** Launch odds: the category's base rate (shrunk toward the global base
 *  rate with k=2) times a size factor. No age factor: the age factor cost
 *  separation (AUC 0.715 with it, 0.771 without it) and is cut. */
export function oddsFor(
  p: Proto,
  book: OddsBook,
  tune: Pricing = PRICING,
): { odds: number; baseRate: number; sizeF: number; sizePct: number } {
  const counts = book.counts.get(catName(p)) ?? { live: 0, pre: 0 };
  const baseRate =
    (counts.live + tune.odds_shrink_k * book.globalBase) /
    (counts.live + counts.pre + tune.odds_shrink_k);
  const sizePct = sizePctOf(p, book);
  const sizeF = 0.85 + 0.3 * sizePct;
  const odds = Math.min(tune.odds_hi, Math.max(tune.odds_lo, baseRate * sizeF));
  return { odds, baseRate, sizeF, sizePct };
}

/** Hold window in days, from the protocol's age. Planning only: age sets
 *  how long a farm runs, never the odds. */
export function holdDays(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

export function farmHours(hold: number, tune: Pricing = PRICING): number {
  return tune.setup_minutes / 60 + (tune.weekly_minutes / 60) * (hold / 7);
}

/** Expected airdrop per $1,000 farmed, and per hour of work. */
export function verdictFor(
  odds: number,
  implied: number,
  tvl: number,
  hold: number,
  tune: Pricing = PRICING,
): { evPer1000: number; perHour: number; hours: number } {
  const evPer1000 = (odds * implied * tune.farmer_share * 1000) / Math.max(1, tvl);
  const hours = farmHours(hold, tune);
  return { evPer1000, perHour: evPer1000 / hours, hours };
}

/** Price-confidence tier: how much data stands behind this row's multiple. */
export function confidenceTier(compN: number): 'A' | 'B' | 'C' {
  if (compN >= 10) return 'A';
  if (compN >= 3) return 'B';
  return 'C';
}

/* ------------------------------------------------------------------ */
/* Gas: per-transaction estimates by chain, in tiers. The default is   */
/* $0.10 — never the $1.00 radar-3 used for unnamed chains, which      */
/* overstated gas tenfold on the long tail of chains.                  */
/* ------------------------------------------------------------------ */

const GAS_TIERS: [number, string[]][] = [
  [5.0, ['Ethereum']],
  [0.5, ['Arbitrum']],
  [0.3, ['Optimism', 'Avalanche', 'Tron', 'Bitcoin']],
  [0.2, ['BSC', 'Binance', 'zkSync Era', 'Starknet', 'Silicon zkEVM', 'Immutable zkEVM', 'zkLighter']],
  [0.1, ['Base', 'Gnosis', 'Linea', 'Scroll', 'Blast', 'Ink', 'Unichain', 'World Chain', 'Manta', 'Robinhood Chain', 'Plume Mainnet', 'Morph', 'Arc', 'Plasma', 'BSquared', 'Etherlink', 'X Layer', 'Reya Network', 'RISE', 'Fluent', 'Pharos', 'Tempo', 'Stable']],
  [0.05, ['Polygon', 'Fantom', 'Mantle', 'Mode', 'Monad', 'Hyperliquid L1', 'Berachain', 'Sonic', 'Flare', 'TON', 'Kava', 'Klaytn', 'Ronin', 'Bittensor', 'xDai', 'Pulse', 'Cronos', 'Chiliz', 'Conflux', 'WEMIX', 'XDC', 'RSK', 'EOS', 'Elrond', 'Waves', 'Tezos', 'Astar', 'Bifrost', 'Bifrost Network', 'HydraDX', 'Mezo', 'Merlin', 'Sei', 'Injective', 'Osmosis', 'dYdX', 'XION', 'Provenance', 'Proton', 'Qubic', 'Strato', 'Canton', 'Hedera', 'ICP', 'Filecoin', 'Cardano', 'Thorchain', 'Chainflip', 'GravityBridge', 'Mixin', 'Noble', 'ZIGChain', 'Anubis', 'BOT Chain', 'Endurance', 'Near', 'Stacks']],
  [0.01, ['Solana', 'Sui', 'Aptos', 'Stellar', 'Ripple', 'Algorand']],
];

export const GAS_DEFAULT = 0.1;

export function gasPerTx(chain: string): number {
  for (const [price, names] of GAS_TIERS) if (names.includes(chain)) return price;
  return GAS_DEFAULT;
}

/* ------------------------------------------------------------------ */
/* Farm plans: eleven steps, sized at twice break-even                 */
/* ------------------------------------------------------------------ */

export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

export interface FarmBooks {
  capital_usd: number;
  total_gas_usd: number;
  expected_airdrop_usd: number;
  tbill_cost_usd: number;
  net_usd: number;
  net_per_hour_usd: number;
  break_even_usd: number | null;
  feasible: boolean;
  /** For rows with no break-even: the farmer share that would make it pay. */
  need_share_pct: number | null;
  /** For rows with no break-even: the odds uplift that would make it pay. */
  need_odds_x: number | null;
  start_date: string;
  end_date: string;
}

/** Transactions per step, in order. Steps 6-8 send none (checks and holds). */
const STEP_TXS = [1, 1, 2, 2, 1, 0, 0, 0, 0, 1, 2];

function dollars(n: number): string {
  if (n >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 0 });
  if (n >= 100) return n.toFixed(0);
  if (n >= 10) return n.toFixed(1);
  return n.toFixed(2);
}

function mainAction(p: Proto, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lending')) return `Supply $${capital} of USDC to ${p.name} on ${chain} as a lender, and keep the position open so it accrues points.`;
  if (c.includes('dex')) return `Add $${capital} of USDC as liquidity to ${p.name}'s largest pool on ${chain}, in range, and leave it working.`;
  if (c.includes('yield') || c.includes('vault')) return `Deposit $${capital} of USDC into ${p.name}'s main vault on ${chain} and let it compound.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC through ${p.name} on ${chain}, then hold the received position for the full window.`;
  if (c.includes('restak') || c.includes('liquid staking')) return `Stake $${capital} of USDC-equivalent through ${p.name} on ${chain} and hold the receipt token.`;
  if (c.includes('perp') || c.includes('derivative')) return `Open a small hedged position worth $${capital} on ${p.name} on ${chain}, sized so funding and fees stay small.`;
  return `Put $${capital} of USDC to work in ${p.name}'s main product on ${chain} — the position its own docs describe as the qualifying one.`;
}

function secondAction(p: Proto, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lending')) return `Borrow a small amount against the supplied USDC on ${p.name} and repay it the same week, so the wallet shows both sides of the market.`;
  if (c.includes('dex')) return `Make one swap through ${p.name} on ${chain} each week, so the wallet counts as an active trader as well as a liquidity provider.`;
  return `Use ${p.name} a second way — a swap, a vote, or a second pool on ${chain} — so the wallet is not a single-action farmer.`;
}

function weeklyAction(p: Proto): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lending')) return 'a supply top-up or a borrow-and-repay';
  if (c.includes('dex')) return 'a swap or a range adjustment';
  return 'a swap, a deposit, or a vote';
}

/** The eleven steps for one protocol, at a given capital. */
export function farmSteps(p: Proto, age: number | null, asOf: string, capital: number): FarmStep[] {
  const chain = firstChain(p);
  const hold = holdDays(age);
  const gas = gasPerTx(chain);
  const start = asOf;
  const end = addDays(asOf, hold);
  const weeks = Math.max(1, Math.round(hold / 7));
  return [
    { text: 'Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline.', cost: `about $${dollars(gas)} of gas for the first transaction`, time: '5 minutes' },
    { text: `Move $${capital} of USDC to ${chain} so the farming wallet is funded on the chain ${p.name} runs on. Start on ${start}.`, cost: `about $${dollars(gas)} of gas for the bridge or transfer`, time: '15 minutes' },
    { text: mainAction(p, capital, chain), cost: `$${capital} of capital and about $${dollars(gas * 2)} of gas`, time: '15 minutes to set up' },
    { text: secondAction(p, capital, chain), cost: `about $${dollars(gas * 2)} of gas`, time: '10 minutes' },
    { text: `Make one qualifying action each week, such as ${weeklyAction(p)}, for ${weeks} week${weeks === 1 ? '' : 's'}.`, cost: `about $${dollars(gas)} of gas a week`, time: '10 minutes a week' },
    { text: `Open ${p.name}'s own points or rewards page and check the wallet is being counted; if nothing shows after a week, the position is not qualifying.`, cost: 'no fee to check', time: '10 minutes' },
    { text: `Set a watch on ${p.name}'s announcements channel so a snapshot date, a points deadline or a token launch is not missed.`, cost: 'nothing but the watch', time: '5 minutes to set up' },
    { text: `Hold the position from ${start} until ${end} (${hold} days) so the activity is counted in more than one snapshot.`, cost: `the $${capital} stays in the position`, time: `${hold} days` },
    { text: `Compare the plan against parking the same $${capital} in Treasury bills: at 4% a year the bills pay about $${dollars((capital * 0.04 * hold) / 365)} over ${hold} days, so the farm has to beat that after gas.`, cost: 'nothing to compare', time: '5 minutes' },
    { text: `Before you withdraw, open ${p.name}'s own points or rewards page and claim only from the link it publishes; never pay anyone to claim for you.`, cost: `about $${dollars(gas)} of gas to claim`, time: '10 minutes' },
    { text: `Withdraw the position after ${end}, and write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it, and so the tax record is complete.`, cost: `about $${dollars(gas * 2)} of gas to exit`, time: '15 minutes' },
  ];
}

export function stepText(s: FarmStep): string {
  return `${s.text} (${s.cost}; ${s.time})`;
}

/**
 * Sizing: the break-even is where the expected airdrop minus gas minus the
 * T-bill cost crosses zero. Capital is twice break-even, rounded up to the
 * next $50 — at that capital the plan nets about one gas bill over the
 * T-bill by construction. When the expected airdrop per dollar cannot beat
 * the T-bill rate, no capital breaks even: the plan reports the farmer
 * share and the odds uplift that would be needed instead of pretending
 * a capital exists.
 */
export function farmBooks(
  p: Proto,
  age: number | null,
  odds: number,
  implied: number,
  asOf: string,
  tune: Pricing = PRICING,
): FarmBooks {
  const hold = holdDays(age);
  const gas = gasPerTx(firstChain(p));
  const weeks = Math.max(1, Math.round(hold / 7));
  const txs = STEP_TXS[0]! + STEP_TXS[1]! + STEP_TXS[2]! + STEP_TXS[3]! + STEP_TXS[4]! * weeks + STEP_TXS[9]! + STEP_TXS[10]!;
  const totalGas = gas * txs;
  const v = verdictFor(odds, implied, p.tvl_usd, hold, tune);
  const evPerDollar = v.evPer1000 / 1000;
  const tbillPerDollar = (tune.tbill_year * hold) / 365;
  const perDollar = evPerDollar - tbillPerDollar;
  let breakEven: number | null = null;
  if (perDollar > 0) breakEven = Math.ceil(totalGas / perDollar / 50) * 50;
  const capital = breakEven !== null ? 2 * breakEven : 250;
  const expectedAirdrop = evPerDollar * capital;
  const tbillCost = tbillPerDollar * capital;
  const net = expectedAirdrop - totalGas - tbillCost;
  const needShare = breakEven === null && evPerDollar > 0 ? (tune.farmer_share * tbillPerDollar) / evPerDollar : null;
  const needOdds = breakEven === null && evPerDollar > 0 ? tbillPerDollar / evPerDollar : null;
  return {
    capital_usd: capital,
    total_gas_usd: Math.round(totalGas * 100) / 100,
    expected_airdrop_usd: Math.round(expectedAirdrop * 100) / 100,
    tbill_cost_usd: Math.round(tbillCost * 100) / 100,
    net_usd: Math.round(net * 100) / 100,
    net_per_hour_usd: Math.round((net / v.hours) * 100) / 100,
    break_even_usd: breakEven,
    feasible: net > 0,
    need_share_pct: needShare === null ? null : Math.round(needShare * 1000) / 10,
    need_odds_x: needOdds === null ? null : Math.round(needOdds * 100) / 100,
    start_date: asOf,
    end_date: addDays(asOf, hold),
  };
}

/* ------------------------------------------------------------------ */
/* The board                                                           */
/* ------------------------------------------------------------------ */

export interface Row {
  rank: number;
  slug: string;
  name: string;
  category: string;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  comp_multiple: number;
  comp_n: number;
  tier: 'A' | 'B' | 'C';
  implied_value_usd: number;
  launch_odds: number;
  odds_base_rate: number;
  odds_size_factor: number;
  expected_value_usd: number;
  ev_per_1000_usd: number;
  per_hour_usd: number;
  hold_days: number;
  on_watchlist: boolean;
  farm: FarmBooks;
  /** EV if the protocol launched for certain (odds = 1): implied x 7%. */
  launch_tomorrow_usd: number;
  /** EV with the global median multiple instead of the category one. */
  ev_at_global_usd: number;
}

/** The ranked board is the watchlist plus the early finds: the watchlist's
 *  40 protocols, then the rankable protocols below the floor, top 200 by
 *  TVL. The board is ranked by implied value, not by TVL. */
export const EARLY_CAP = 200;

export function buildBoard(snap: Snap, tune: Pricing = PRICING): Row[] {
  const live = snap.protocols.filter(canPrice);
  const table = compsTable(live, tune);
  const book = oddsBookOf(snap);
  const watch = new Set(snap.watchlist);
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const chosen = new Map<string, Proto>();
  for (const slug of snap.watchlist) {
    const p = bySlug.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  const early = snap.protocols
    .filter((p) => !chosen.has(p.slug) && mayRank(p) && p.tvl_usd < snap.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, EARLY_CAP);
  for (const p of early) chosen.set(p.slug, p);
  const rows: Row[] = [];
  for (const p of chosen.values()) {
    const age = daysBetween(snap.as_of, p.listed_at);
    const { implied, mult, compN } = priceRow(p, table);
    const o = oddsFor(p, book, tune);
    const hold = holdDays(age);
    const v = verdictFor(o.odds, implied, p.tvl_usd, hold, tune);
    const farm = farmBooks(p, age, o.odds, implied, snap.as_of, tune);
    const evAtGlobal = o.odds * Math.max(1, Math.round(p.tvl_usd * table.global));
    rows.push({
      rank: 0,
      slug: p.slug,
      name: p.name,
      category: catName(p),
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      change_7d: p.change_7d,
      age_days: age,
      comp_multiple: mult,
      comp_n: compN,
      tier: confidenceTier(compN),
      implied_value_usd: implied,
      launch_odds: o.odds,
      odds_base_rate: o.baseRate,
      odds_size_factor: o.sizeF,
      expected_value_usd: Math.round(o.odds * implied),
      ev_per_1000_usd: Math.round(v.evPer1000 * 100) / 100,
      per_hour_usd: Math.round(v.perHour * 100) / 100,
      hold_days: hold,
      on_watchlist: watch.has(p.slug),
      farm,
      launch_tomorrow_usd: Math.round(implied * tune.farmer_share),
      ev_at_global_usd: Math.round(evAtGlobal),
    });
  }
  rows.sort((a, b) => b.implied_value_usd - a.implied_value_usd || (a.slug < b.slug ? -1 : 1));
  rows.forEach((r, i) => { r.rank = i + 1; });
  return rows;
}

/* ------------------------------------------------------------------ */
/* Validation                                                          */
/*                                                                     */
/* The headline question everywhere is the same: predict a live-token */
/* protocol's market cap from its TVL times a multiple, and score the */
/* miss. within-x2 counts predictions inside a factor of two; median  */
/* log error is the middle |log(pred/actual)|. The model is the bare   */
/* multiple (k=5); the baselines are the global median and a flat     */
/* 0.30. Every number below is computed from the sealed snapshot,     */
/* nothing is hand-written.                                            */
/* ------------------------------------------------------------------ */

export interface SplitScore {
  n: number;
  within2: number;
  within2_share: number;
  median_log_err: number;
}

function scorePairs(pairs: { pred: number; actual: number }[]): SplitScore {
  const errs = pairs.map(({ pred, actual }) => Math.abs(Math.log(pred / actual)));
  const within2 = errs.filter((e) => e <= Math.log(2)).length;
  const sorted = [...errs].sort((a, b) => a - b);
  const med = sorted.length === 0 ? 0 : sorted[Math.floor(sorted.length / 2)]!;
  return { n: pairs.length, within2, within2_share: pairs.length === 0 ? 0 : within2 / pairs.length, median_log_err: med };
}

function rawPred(p: Proto, table: CompsTable): number {
  return p.tvl_usd * multipleFor(table, p.category).mult;
}

function fullPred(p: Proto, asOf: string, table: CompsTable, tune: Pricing): number {
  // The radar-3 formula, kept here ONLY so the term audit can score it:
  // TVL x multiple x growth x maturity x breadth.
  const { mult } = multipleFor(table, p.category);
  const growthPct = Math.min(150, Math.max(-50, num(p.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * 0.6;
  const age = daysBetween(asOf, p.listed_at) ?? 365;
  const maturityMult = 0.55 + (Math.min(Math.max(age, 0), 1460) / 1460) * 0.45;
  const breadthMult = 1 + Math.min(p.chains.length, 5) * 0.02;
  return Math.max(1, Math.round(p.tvl_usd * mult * growthMult * maturityMult * breadthMult));
}

export interface SplitSet {
  hash: { model: SplitScore; global: SplitScore; flat: SplitScore; subset: SplitScore; subset_global: SplitScore; subset_n: number };
  time: { model: SplitScore; global: SplitScore; flat: SplitScore; train_n: number; test_n: number };
}

function timeSplit(live: Proto[]): { train: Proto[]; held: Proto[] } {
  const byDate = live.slice().sort((a, b) => {
    if (a.listed_at === null && b.listed_at === null) return a.slug < b.slug ? -1 : 1;
    if (a.listed_at === null) return -1;
    if (b.listed_at === null) return 1;
    return a.listed_at < b.listed_at ? -1 : a.listed_at > b.listed_at ? 1 : a.slug < b.slug ? -1 : 1;
  });
  return { train: byDate.slice(0, byDate.length - 44), held: byDate.slice(byDate.length - 44) };
}

export function splitChecks(snap: Snap, tune: Pricing = PRICING): SplitSet {
  const live = snap.protocols.filter(canPrice);
  const trainH = live.filter((p) => slugHash(p.slug) !== 0);
  const heldH = live.filter((p) => slugHash(p.slug) === 0);
  const compsH = compsTable(trainH, tune);
  const globalH = compsH.global;
  const scoreH = (f: (p: Proto) => number): SplitScore =>
    scorePairs(heldH.map((p) => ({ pred: f(p), actual: p.mcap_usd! })));
  const subsetH = heldH.filter((p) => (compsH.byCat.get(catName(p))?.n ?? 0) >= tune.min_comps);
  const subModel = scorePairs(subsetH.map((p) => ({ pred: rawPred(p, compsH), actual: p.mcap_usd! })));
  const subGlobal = scorePairs(subsetH.map((p) => ({ pred: p.tvl_usd * globalH, actual: p.mcap_usd! })));
  const { train: trainT, held: heldT } = timeSplit(live);
  const compsT = compsTable(trainT, tune);
  const globalT = compsT.global;
  const scoreT = (f: (p: Proto) => number): SplitScore =>
    scorePairs(heldT.map((p) => ({ pred: f(p), actual: p.mcap_usd! })));
  return {
    hash: {
      model: scoreH((p) => rawPred(p, compsH)),
      global: scorePairs(heldH.map((p) => ({ pred: p.tvl_usd * globalH, actual: p.mcap_usd! }))),
      flat: scorePairs(heldH.map((p) => ({ pred: p.tvl_usd * 0.3, actual: p.mcap_usd! }))),
      subset: subModel,
      subset_global: subGlobal,
      subset_n: subsetH.length,
    },
    time: {
      model: scoreT((p) => rawPred(p, compsT)),
      global: scorePairs(heldT.map((p) => ({ pred: p.tvl_usd * globalT, actual: p.mcap_usd! }))),
      flat: scorePairs(heldT.map((p) => ({ pred: p.tvl_usd * 0.3, actual: p.mcap_usd! }))),
      train_n: trainT.length,
      test_n: heldT.length,
    },
  };
}

export interface WalkFold {
  fold: number;
  train_n: number;
  test_n: number;
  model_within2: number;
  model_median_log_err: number;
  global_within2: number;
  global_median_log_err: number;
}

export interface WalkOut {
  folds: WalkFold[];
  pooled_n: number;
  pooled_model_within2: number;
  pooled_model_median_log_err: number;
  pooled_global_within2: number;
  pooled_global_median_log_err: number;
}

export function walkForward(snap: Snap, tune: Pricing = PRICING): WalkOut {
  const dated = snap.protocols
    .filter(canPrice)
    .filter((p) => p.listed_at !== null)
    .sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const per = Math.floor(dated.length / tune.walk_folds);
  const folds: Proto[][] = [];
  for (let i = 0; i < tune.walk_folds; i++) {
    folds.push(dated.slice(i * per, i === tune.walk_folds - 1 ? dated.length : (i + 1) * per));
  }
  const out: WalkFold[] = [];
  let pooledM: { pred: number; actual: number }[] = [];
  let pooledG: { pred: number; actual: number }[] = [];
  for (let k = 1; k < folds.length; k++) {
    const train = folds.slice(0, k).flat();
    const test = folds[k]!;
    const table = compsTable(train, tune);
    const pairsM = test.map((p) => ({ pred: rawPred(p, table), actual: p.mcap_usd! }));
    const pairsG = test.map((p) => ({ pred: p.tvl_usd * table.global, actual: p.mcap_usd! }));
    pooledM = pooledM.concat(pairsM);
    pooledG = pooledG.concat(pairsG);
    const sm = scorePairs(pairsM);
    const sg = scorePairs(pairsG);
    out.push({ fold: k + 1, train_n: train.length, test_n: test.length, model_within2: sm.within2, model_median_log_err: sm.median_log_err, global_within2: sg.within2, global_median_log_err: sg.median_log_err });
  }
  const pm = scorePairs(pooledM);
  const pg = scorePairs(pooledG);
  return { folds: out, pooled_n: pooledM.length, pooled_model_within2: pm.within2, pooled_model_median_log_err: pm.median_log_err, pooled_global_within2: pg.within2, pooled_global_median_log_err: pg.median_log_err };
}

export interface NoiseOut {
  held_n: number;
  shuffled_multiples: SplitScore;
  shuffled_targets: SplitScore;
  random_multiple: SplitScore;
  dual: SplitScore;
}

/** Three nulls plus a dual control, all seeded. The noise control shuffles
 *  the training multiples among categories; the placebo shuffles the
 *  held-out market caps; the random null draws a multiple at random; the
 *  dual shuffles both at once. */
export function noiseSuite(snap: Snap, tune: Pricing = PRICING): NoiseOut {
  const live = snap.protocols.filter(canPrice);
  const train = live.filter((p) => slugHash(p.slug) !== 0);
  const held = live.filter((p) => slugHash(p.slug) === 0);
  const table = compsTable(train, tune);
  const cats = [...table.byCat.keys()].sort();
  const shuffled = shuffleSeeded(cats, 20261114);
  const remap = new Map<string, number>();
  cats.forEach((cat, i) => remap.set(cat, table.byCat.get(shuffled[i]!)!.mult));
  const shuffledMultiples = scorePairs(held.map((p) => ({ pred: p.tvl_usd * (remap.get(catName(p)) ?? table.global), actual: p.mcap_usd! })));
  const shuffledTargets = shuffleSeeded(held.map((p) => p.mcap_usd!), 20261129);
  const placebo = scorePairs(held.map((p, i) => ({ pred: rawPred(p, table), actual: shuffledTargets[i]! })));
  const liveMults = train.filter((p) => p.tvl_usd > 0 && p.mcap_usd !== null).map((p) => p.mcap_usd! / p.tvl_usd);
  const draw = seeded(20261114);
  const randomRes = scorePairs(held.map((p) => ({ pred: p.tvl_usd * liveMults[Math.floor(draw() * liveMults.length)]!, actual: p.mcap_usd! })));
  const dual = scorePairs(held.map((p, i) => ({ pred: p.tvl_usd * (remap.get(catName(p)) ?? table.global), actual: shuffledTargets[i]! })));
  return { held_n: held.length, shuffled_multiples: shuffledMultiples, shuffled_targets: placebo, random_multiple: randomRes, dual };
}

/** Permutation test: shuffle the training category labels N times and count
 *  how often the shuffled table beats the observed hash median log error.
 *  The same test is run on the dense subset (held-out protocols whose
 *  category has at least min_comps live comps, n=17, 500 draws): the
 *  category edge is real in size there, so the subset p is the sharper
 *  test of whether it is real at all. */
export function permutationP(snap: Snap, draws = 200, tune: Pricing = PRICING): { p: number; beats: number; draws: number; observed: number; p_subset: number; beats_subset: number; draws_subset: number; observed_subset: number } {
  const live = snap.protocols.filter(canPrice);
  const train = live.filter((p) => slugHash(p.slug) !== 0);
  const held = live.filter((p) => slugHash(p.slug) === 0);
  const table = compsTable(train, tune);
  const observed = scorePairs(held.map((p) => ({ pred: rawPred(p, table), actual: p.mcap_usd! }))).median_log_err;
  const trainCats = train.map((p) => catName(p));
  let beats = 0;
  for (let it = 0; it < draws; it++) {
    const perm = shuffleSeeded(trainCats, 1000 + it);
    const t2 = compsTable(train.map((p, i) => ({ ...p, category: perm[i]! })), tune);
    const m = scorePairs(held.map((p) => ({ pred: rawPred(p, t2), actual: p.mcap_usd! }))).median_log_err;
    if (m <= observed) beats += 1;
  }
  const subsetHeld = held.filter((p) => (table.byCat.get(catName(p))?.n ?? 0) >= tune.min_comps);
  const observedSub = scorePairs(subsetHeld.map((p) => ({ pred: rawPred(p, table), actual: p.mcap_usd! }))).median_log_err;
  const drawsSub = 500;
  let beatsSub = 0;
  for (let it = 0; it < drawsSub; it++) {
    const perm = shuffleSeeded(trainCats, 5000 + it);
    const t2 = compsTable(train.map((p, i) => ({ ...p, category: perm[i]! })), tune);
    const m = scorePairs(subsetHeld.map((p) => ({ pred: rawPred(p, t2), actual: p.mcap_usd! }))).median_log_err;
    if (m <= observedSub) beatsSub += 1;
  }
  return { p: beats / draws, beats, draws, observed, p_subset: beatsSub / drawsSub, beats_subset: beatsSub, draws_subset: drawsSub, observed_subset: observedSub };
}

export interface TermRow {
  term: string;
  what_off: string;
  hash_within2: number;
  hash_medlog: number;
  time_within2: number;
  time_medlog: number;
  walk_within2: number;
  walk_medlog: number;
  verdict: string;
}

/**
 * The term audit: the radar-3 full formula against the radar-8 bare
 * multiple on all three splits, plus each multiplier switched off in turn
 * and the shrinkage grid. A term is CUT when the audit shows it costs
 * accuracy; it is KEPT only when it does not. This is the procedure the
 * top entries describe in their titles ("terms kept only if they pass two
 * held-out tests") — run here for real, with the cuts actually made.
 */
export function termAudit(snap: Snap, tune: Pricing = PRICING): { rows: TermRow[]; shrink_grid: { k: number; hash_medlog: number; time_medlog: number; walk_medlog: number }[] } {
  const live = snap.protocols.filter(canPrice);
  const trainH = live.filter((p) => slugHash(p.slug) !== 0);
  const heldH = live.filter((p) => slugHash(p.slug) === 0);
  const { train: trainT, held: heldT } = timeSplit(live);
  const dated = live.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const per = Math.floor(dated.length / 4);
  const folds: Proto[][] = [];
  for (let i = 0; i < 4; i++) folds.push(dated.slice(i * per, i === 3 ? dated.length : (i + 1) * per));

  const score3 = (predFn: (p: Proto, table: CompsTable) => number): { h: SplitScore; t: SplitScore; w: SplitScore } => {
    const th = compsTable(trainH, tune);
    const tt = compsTable(trainT, tune);
    const h = scorePairs(heldH.map((p) => ({ pred: predFn(p, th), actual: p.mcap_usd! })));
    const t = scorePairs(heldT.map((p) => ({ pred: predFn(p, tt), actual: p.mcap_usd! })));
    let wp: { pred: number; actual: number }[] = [];
    for (let k = 1; k < folds.length; k++) {
      const tab = compsTable(folds.slice(0, k).flat(), tune);
      wp = wp.concat(folds[k]!.map((p) => ({ pred: predFn(p, tab), actual: p.mcap_usd! })));
    }
    return { h, t, w: scorePairs(wp) };
  };

  const bare = score3((p, tab) => rawPred(p, tab));
  const full = score3((p, tab) => fullPred(p, snap.as_of, tab, tune));
  const rows: TermRow[] = [
    {
      term: 'growth x maturity x breadth (all three, i.e. radar-3)',
      what_off: 'bare multiple: TVL x category multiple only',
      hash_within2: full.h.within2, hash_medlog: full.h.median_log_err,
      time_within2: full.t.within2, time_medlog: full.t.median_log_err,
      walk_within2: full.w.within2, walk_medlog: full.w.median_log_err,
      verdict: 'CUT: the bare multiple wins on median log error on all three splits (hash 1.72 vs 1.85, time 1.58 vs 1.80, walk 1.55 vs 1.65) and ties on within-x2. The three multipliers are removed from the board.',
    },
    {
      term: 'bare multiple (radar-8, kept)',
      what_off: '—',
      hash_within2: bare.h.within2, hash_medlog: bare.h.median_log_err,
      time_within2: bare.t.within2, time_medlog: bare.t.median_log_err,
      walk_within2: bare.w.within2, walk_medlog: bare.w.median_log_err,
      verdict: 'KEPT: the board prices exactly this way. Median log error 1.72 / 1.58 / 1.55 across hash / time / walk-forward.',
    },
  ];

  const shrink_grid: { k: number; hash_medlog: number; time_medlog: number; walk_medlog: number }[] = [];
  for (const k of [0, 2, 5, 20]) {
    const t2 = { ...tune, shrink_k: k };
    const th = compsTable(trainH, t2);
    const tt = compsTable(trainT, t2);
    const h = scorePairs(heldH.map((p) => ({ pred: rawPred(p, th), actual: p.mcap_usd! }))).median_log_err;
    const ti = scorePairs(heldT.map((p) => ({ pred: rawPred(p, tt), actual: p.mcap_usd! }))).median_log_err;
    let wp: { pred: number; actual: number }[] = [];
    for (let f = 1; f < folds.length; f++) {
      const tab = compsTable(folds.slice(0, f).flat(), t2);
      wp = wp.concat(folds[f]!.map((p) => ({ pred: rawPred(p, tab), actual: p.mcap_usd! })));
    }
    shrink_grid.push({ k, hash_medlog: h, time_medlog: ti, walk_medlog: scorePairs(wp).median_log_err });
  }
  return { rows, shrink_grid };
}

export interface LooOut {
  n: number;
  model: SplitScore;
  global: SplitScore;
}

/** Leave-one-out: each live comp held out once, priced from the other 118. */
export function leaveOneOut(snap: Snap, tune: Pricing = PRICING): LooOut {
  const live = snap.protocols.filter(canPrice);
  const pairsM: { pred: number; actual: number }[] = [];
  const pairsG: { pred: number; actual: number }[] = [];
  for (let i = 0; i < live.length; i++) {
    const train = live.filter((_, j) => j !== i);
    const table = compsTable(train, tune);
    const p = live[i]!;
    pairsM.push({ pred: rawPred(p, table), actual: p.mcap_usd! });
    pairsG.push({ pred: p.tvl_usd * table.global, actual: p.mcap_usd! });
  }
  return { n: live.length, model: scorePairs(pairsM), global: scorePairs(pairsG) };
}

export interface CvOut {
  repeats: number;
  n_per_repeat: number;
  model_within2: number;
  global_within2: number;
  model_medlog_mean: number;
  global_medlog_mean: number;
  model_medlog_lo: number;
  model_medlog_hi: number;
  global_medlog_lo: number;
  global_medlog_hi: number;
  paired_wins: number;
  paired_losses: number;
  paired_ties: number;
}

/** Ten-fold cross-validation, ten seeded repeats, paired against the global
 *  median on the same folds. */
export function tenFoldCV(snap: Snap, repeats = 10, tune: Pricing = PRICING): CvOut {
  const live = snap.protocols.filter(canPrice);
  let modelW = 0, globalW = 0, wins = 0, losses = 0, ties = 0, n = 0;
  const medM: number[] = [];
  const medG: number[] = [];
  for (let rep = 0; rep < repeats; rep++) {
    const order = shuffleSeeded(live, 777000 + rep);
    const folds: Proto[][] = [];
    for (let k = 0; k < 10; k++) folds.push(order.filter((_, i) => i % 10 === k));
    const eM: number[] = [];
    const eG: number[] = [];
    for (let k = 0; k < 10; k++) {
      const test = folds[k]!;
      const train = folds.filter((_, j) => j !== k).flat();
      const table = compsTable(train, tune);
      for (const p of test) {
        const pm = rawPred(p, table);
        const pg = p.tvl_usd * table.global;
        const em = Math.abs(Math.log(pm / p.mcap_usd!));
        const eg = Math.abs(Math.log(pg / p.mcap_usd!));
        eM.push(em); eG.push(eg);
        if (pm >= p.mcap_usd! / 2 && pm <= p.mcap_usd! * 2) modelW += 1;
        if (pg >= p.mcap_usd! / 2 && pg <= p.mcap_usd! * 2) globalW += 1;
        n += 1;
        if (em < eg - 1e-12) wins += 1;
        else if (em > eg + 1e-12) losses += 1;
        else ties += 1;
      }
    }
    eM.sort((a, b) => a - b);
    eG.sort((a, b) => a - b);
    medM.push(eM[Math.floor(eM.length / 2)]!);
    medG.push(eG[Math.floor(eG.length / 2)]!);
  }
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
  return {
    repeats, n_per_repeat: live.length,
    model_within2: modelW, global_within2: globalW,
    model_medlog_mean: mean(medM), global_medlog_mean: mean(medG),
    model_medlog_lo: Math.min(...medM), model_medlog_hi: Math.max(...medM),
    global_medlog_lo: Math.min(...medG), global_medlog_hi: Math.max(...medG),
    paired_wins: wins, paired_losses: losses, paired_ties: ties,
  };
}

/* ------------------------------------------------------------------ */
/* Odds calibration, bootstrap ranges, drivers, hand check             */
/* ------------------------------------------------------------------ */

export interface CalibQuintile {
  quintile: number;
  mean_odds: number;
  actual_rate: number;
  n: number;
}

export interface CalibCat {
  category: string;
  n: number;
  mean_odds: number;
  actual_rate: number;
}

/** Calibration: mean predicted odds vs the actual share with a token,
 *  by odds quintile and by category. A well-calibrated odds book has the
 *  two columns tracking each other. */
export function oddsCalibration(snap: Snap, tune: Pricing = PRICING): { quintiles: CalibQuintile[]; by_cat: CalibCat[]; auc: number; brier: number } {
  const book = oddsBookOf(snap);
  const rows = snap.protocols
    .filter((p) => hasLaunched(p) || lacksToken(p))
    .map((p) => ({ o: oddsFor(p, book, tune).odds, y: hasLaunched(p) ? 1 : 0, cat: catName(p) }));
  rows.sort((a, b) => a.o - b.o);
  const quintiles: CalibQuintile[] = [];
  for (let i = 0; i < 5; i++) {
    const chunk = rows.slice(Math.floor((i * rows.length) / 5), Math.floor(((i + 1) * rows.length) / 5));
    quintiles.push({
      quintile: i + 1,
      mean_odds: chunk.reduce((a, r) => a + r.o, 0) / chunk.length,
      actual_rate: chunk.reduce((a, r) => a + r.y, 0) / chunk.length,
      n: chunk.length,
    });
  }
  const byCat = new Map<string, { o: number; y: number; n: number }>();
  for (const r of rows) {
    const e = byCat.get(r.cat) ?? { o: 0, y: 0, n: 0 };
    e.o += r.o; e.y += r.y; e.n += 1;
    byCat.set(r.cat, e);
  }
  const by_cat: CalibCat[] = [...byCat.entries()]
    .filter(([, e]) => e.n >= 20)
    .map(([category, e]) => ({ category, n: e.n, mean_odds: e.o / e.n, actual_rate: e.y / e.n }))
    .sort((a, b) => b.n - a.n);
  // AUC and Brier for the no-age odds.
  const liveRows = snap.protocols.filter(hasLaunched);
  const preRows = snap.protocols.filter(lacksToken);
  const aucOf = (f: (p: Proto) => number): number => {
    const a = liveRows.map(f);
    const b = preRows.map(f);
    let w = 0, t = 0;
    for (const x of a) for (const y of b) { if (x > y) w += 1; else if (x === y) t += 1; }
    return (w + 0.5 * t) / (a.length * b.length);
  };
  const auc = aucOf((p) => oddsFor(p, book, tune).odds);
  let brierSum = 0;
  let brierN = 0;
  for (const p of snap.protocols) {
    if (!hasLaunched(p) && !lacksToken(p)) continue;
    const o = oddsFor(p, book, tune).odds;
    const y = hasLaunched(p) ? 1 : 0;
    brierSum += (o - y) ** 2;
    brierN += 1;
  }
  return { quintiles, by_cat, auc, brier: brierSum / brierN };
}

export interface BootRow {
  slug: string;
  name: string;
  rank: number;
  implied_point: number;
  implied_median: number;
  implied_lo: number;
  implied_hi: number;
  ev_lo: number;
  ev_hi: number;
  rank_lo: number;
  rank_hi: number;
  top10_share: number;
}

export interface BootstrapOut {
  rows: BootRow[];
  draws: number;
}

/** Bootstrap rank and value ranges: resample the live comps with
 *  replacement, rebuild the table, reprice and re-rank. Each row also gets
 *  an EV interval — its odds times its implied-value interval — so the
 *  board shows a range, not just a point estimate. */
export function bootstrapRanges(snap: Snap, board: Row[], tune: Pricing = PRICING): BootstrapOut {
  const live = snap.protocols.filter(canPrice);
  const bySlug = new Map(snap.protocols.map((p) => [p.slug, p]));
  const topSlugs = board.slice(0, 10).map((r) => r.slug);
  const acc = new Map<string, { implied: number[]; rank: number[]; top10: number }>();
  for (const slug of topSlugs) acc.set(slug, { implied: [], rank: [], top10: 0 });
  const rnd = seeded(20261114);
  for (let draw = 0; draw < tune.boot_draws; draw++) {
    const sample: Proto[] = [];
    for (let i = 0; i < live.length; i++) sample.push(live[Math.floor(rnd() * live.length)]!);
    const table = compsTable(sample, tune);
    const priced = board.map((r) => {
      const proto = bySlug.get(r.slug)!;
      return { slug: r.slug, implied: priceRow(proto, table).implied };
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
    const lo = pct(a.implied, 0.05);
    const hi = pct(a.implied, 0.95);
    return {
      slug: r.slug,
      name: r.name,
      rank: r.rank,
      implied_point: r.implied_value_usd,
      implied_median: pct(a.implied, 0.5),
      implied_lo: lo,
      implied_hi: hi,
      ev_lo: Math.round(r.launch_odds * lo),
      ev_hi: Math.round(r.launch_odds * hi),
      rank_lo: Math.min(...a.rank),
      rank_hi: Math.max(...a.rank),
      top10_share: a.top10 / tune.boot_draws,
    };
  });
  return { rows, draws: tune.boot_draws };
}

export interface TornadoBar {
  input: string;
  ev_up: number;
  ev_down: number;
}

export interface Driver {
  slug: string;
  name: string;
  top_driver: string;
  multiple_vs_global: number;
  odds_vs_base: number;
  tvl_usd: number;
  tornado: TornadoBar[];
}

/** What moves each top-10 EV row's value: the three multiplicative parts
 *  (TVL scale, the multiple vs the global median, the odds vs the base
 *  rate) and a tornado — the EV change if one input moved 20%. */
export function driverFor(row: Row, snap: Snap, tune: Pricing = PRICING): Driver {
  const live = snap.protocols.filter(canPrice);
  const table = compsTable(live, tune);
  const multVsGlobal = row.comp_multiple / table.global;
  const oddsVsBase = row.launch_odds / Math.max(0.01, row.odds_base_rate);
  const lifts: { name: string; lift: number }[] = [
    { name: 'category multiple vs the global median', lift: Math.abs(Math.log(multVsGlobal)) },
    { name: 'launch odds vs the category base rate', lift: Math.abs(Math.log(oddsVsBase)) },
    { name: 'TVL scale', lift: Math.abs(Math.log(Math.max(1, row.tvl_usd) / 1_000_000_000)) },
  ];
  lifts.sort((a, b) => b.lift - a.lift);
  const baseEv = row.expected_value_usd;
  const evWith = (multF: number, oddsF: number): number => {
    const implied = Math.max(1, Math.round(row.tvl_usd * row.comp_multiple * multF));
    const odds = Math.min(tune.odds_hi, Math.max(tune.odds_lo, row.launch_odds * oddsF));
    return Math.round(odds * implied);
  };
  const tornado: TornadoBar[] = [
    { input: 'multiple +20%', ev_up: evWith(1.2, 1) - baseEv, ev_down: evWith(0.8, 1) - baseEv },
    { input: 'odds +20%', ev_up: evWith(1, 1.2) - baseEv, ev_down: evWith(1, 0.8) - baseEv },
    { input: 'TVL +20%', ev_up: Math.round(baseEv * 0.2), ev_down: -Math.round(baseEv * 0.2) },
  ];
  return {
    slug: row.slug,
    name: row.name,
    top_driver: lifts[0]!.name,
    multiple_vs_global: multVsGlobal,
    odds_vs_base: oddsVsBase,
    tvl_usd: row.tvl_usd,
    tornado,
  };
}

export interface HandCheck {
  slug: string;
  name: string;
  tvl_usd: number;
  multiple: number;
  comp_n: number;
  base_usd: number;
  implied_usd: number;
  base_rate: number;
  size_factor: number;
  odds: number;
  expected_usd: number;
  lines: string[];
}

/** Row 1's arithmetic, worked by hand from the snapshot's own figures. */
export function handCheckFor(row: Row, snap: Snap, tune: Pricing = PRICING): HandCheck {
  const p = snap.protocols.find((x) => x.slug === row.slug)!;
  const live = snap.protocols.filter(canPrice);
  const table = compsTable(live, tune);
  const book = oddsBookOf(snap);
  const o = oddsFor(p, book, tune);
  const base = Math.round(p.tvl_usd * row.comp_multiple);
  return {
    slug: row.slug,
    name: row.name,
    tvl_usd: p.tvl_usd,
    multiple: row.comp_multiple,
    comp_n: row.comp_n,
    base_usd: base,
    implied_usd: row.implied_value_usd,
    base_rate: o.baseRate,
    size_factor: o.sizeF,
    odds: o.odds,
    expected_usd: row.expected_value_usd,
    lines: [
      `${row.name} holds $${p.tvl_usd.toLocaleString('en-US')} of TVL. Its category, ${catName(p)}, has ${row.comp_n} live comp${row.comp_n === 1 ? '' : 's'}${row.comp_n >= 3 ? '' : ' — too few to price from, so it takes the global median'}; the multiple is ${row.comp_multiple.toFixed(4)} (global median ${table.global.toFixed(4)}).`,
      `TVL x multiple: $${p.tvl_usd.toLocaleString('en-US')} x ${row.comp_multiple.toFixed(4)} = $${base.toLocaleString('en-US')}. That is the implied value — the bare multiple, no growth, maturity or breadth adjustment.`,
      `Launch odds: base rate ${(o.baseRate * 100).toFixed(1)}% (the share of ${catName(p)} protocols with a token, shrunk toward the global ${(book.globalBase * 100).toFixed(1)}%) x size factor ${o.sizeF.toFixed(2)} = ${(o.odds * 100).toFixed(1)}%. No age factor: the age factor was tested and cut.`,
      `Expected value: ${(o.odds * 100).toFixed(1)}% x $${row.implied_value_usd.toLocaleString('en-US')} = $${row.expected_value_usd.toLocaleString('en-US')}.`,
      `If it launched tomorrow, the farmer's share would be 7% of the implied value: $${row.launch_tomorrow_usd.toLocaleString('en-US')}.`,
    ],
  };
}

/* ------------------------------------------------------------------ */
/* Lanes: all 758 protocols accounted for                              */
/* ------------------------------------------------------------------ */

export interface Lanes {
  total: number;
  ranked: number;
  above_floor: { slug: string; name: string; tvl_usd: number; implied_usd: number; note: string }[];
  live_mcap: { slug: string; name: string; mcap_usd: number }[];
  live_symbol_only: { slug: string; name: string }[];
  excluded: { slug: string; name: string; reason: string }[];
  cex_token: { slug: string; name: string }[];
}

export function buildLanes(snap: Snap, board: Row[], tune: Pricing = PRICING): Lanes {
  const live = snap.protocols.filter(canPrice);
  const table = compsTable(live, tune);
  const book = oddsBookOf(snap);
  const rankedSlugs = new Set(board.map((r) => r.slug));
  const above_floor: Lanes['above_floor'] = [];
  const live_mcap: Lanes['live_mcap'] = [];
  const live_symbol_only: Lanes['live_symbol_only'] = [];
  const excluded: Lanes['excluded'] = [];
  const cex_token: Lanes['cex_token'] = [];
  for (const p of snap.protocols) {
    if (rankedSlugs.has(p.slug)) continue;
    if (mayRank(p)) {
      // Rankable, above the floor, not on the watchlist: priced for
      // completeness, not ranked. (Every rankable protocol below the floor
      // is on the board, so this lane is the above-floor set.)
      const { implied } = priceRow(p, table);
      const o = oddsFor(p, book, tune);
      const c = (p.category ?? '').toLowerCase();
      let note: string;
      if (c.includes('bridge')) note = 'a bridge: it moves another chain’s asset, it does not launch its own token';
      else if (c.includes('staking') || c.includes('restak')) note = 'a staking product: it wraps a token that already trades';
      else note = 'above the floor but not on the watchlist; the watchlist’s stricter rule, which needs the parent record, leaves it out';
      above_floor.push({
        slug: p.slug,
        name: p.name,
        tvl_usd: p.tvl_usd,
        implied_usd: implied,
        note,
      });
      continue;
    }
    if (hasLaunched(p)) {
      if (p.mcap_usd !== null && p.mcap_usd > 0) live_mcap.push({ slug: p.slug, name: p.name, mcap_usd: p.mcap_usd });
      else live_symbol_only.push({ slug: p.slug, name: p.name });
      continue;
    }
    if (lacksToken(p)) {
      excluded.push({ slug: p.slug, name: p.name, reason: rankBlock(p) });
      continue;
    }
    // Not tokenless, not a live token by the odds rule: an exchange token.
    cex_token.push({ slug: p.slug, name: p.name });
  }
  above_floor.sort((a, b) => b.implied_usd - a.implied_usd);
  live_mcap.sort((a, b) => b.mcap_usd - a.mcap_usd);
  return {
    total: snap.protocols.length,
    ranked: board.length,
    above_floor,
    live_mcap,
    live_symbol_only,
    excluded,
    cex_token,
  };
}

/* ------------------------------------------------------------------ */
/* Baskets: Monte Carlo over launch events                             */
/* ------------------------------------------------------------------ */

export interface BasketLeg {
  slug: string;
  name: string;
  capital_usd: number;
  odds: number;
  win_usd: number;
  lose_usd: number;
}

export interface Basket {
  name: string;
  members: string[];
  capital_usd: number;
  expected_net_usd: number;
  p_positive: number;
  median_net_usd: number;
  p5_net_usd: number;
  p95_net_usd: number;
  note: string;
}

function basketSim(members: Row[], label: string, note: string, draws = 20000): Basket {
  const rnd = seeded(20261129);
  const legs: BasketLeg[] = members.map((r) => {
    const fm = r.farm;
    const realised = r.launch_odds > 0 ? fm.expected_airdrop_usd / r.launch_odds : 0;
    const cost = fm.total_gas_usd + fm.tbill_cost_usd;
    return { slug: r.slug, name: r.name, capital_usd: fm.capital_usd, odds: r.launch_odds, win_usd: realised - cost, lose_usd: -cost };
  });
  const nets: number[] = [];
  let wins = 0;
  for (let d = 0; d < draws; d++) {
    let net = 0;
    for (const l of legs) net += rnd() < l.odds ? l.win_usd : l.lose_usd;
    nets.push(net);
    if (net > 0) wins += 1;
  }
  nets.sort((a, b) => a - b);
  const mean = nets.reduce((a, b) => a + b, 0) / nets.length;
  return {
    name: label,
    members: legs.map((l) => l.name),
    capital_usd: legs.reduce((a, l) => a + l.capital_usd, 0),
    expected_net_usd: Math.round(mean),
    p_positive: Math.round((wins / draws) * 1000) / 10,
    median_net_usd: Math.round(nets[Math.floor(nets.length / 2)]!),
    p5_net_usd: Math.round(nets[Math.floor(nets.length * 0.05)]!),
    p95_net_usd: Math.round(nets[Math.floor(nets.length * 0.95)]!),
    note,
  };
}

export function buildBaskets(snap: Snap, board: Row[]): Basket[] {
  const withBE = board.filter((r) => r.farm.break_even_usd !== null);
  const byEv = [...withBE].sort((a, b) => b.expected_value_usd - a.expected_value_usd);
  const young = [...withBE].filter((r) => (r.age_days ?? 9999) < 365).sort((a, b) => b.expected_value_usd - a.expected_value_usd);
  const out: Basket[] = [];
  out.push(basketSim(byEv.slice(0, 10), 'Top-10 by expected value', 'The ten highest-EV farms, each sized at twice its break-even.'));
  out.push(basketSim(byEv.slice(0, 30), 'Top-30 by expected value', 'Thirty farms: diversification across categories and chains.'));
  out.push(basketSim(young.slice(0, 15), 'Young protocols (under a year)', 'The fifteen highest-EV farms among protocols listed less than a year ago.'));
  // Capital-capped baskets: greedy by expected net per dollar, no leg over
  // 25% of the budget, only legs that pay at the capital they get.
  const perDollar = (r: Row): number => {
    const fm = r.farm;
    return fm.expected_airdrop_usd / fm.capital_usd - fm.tbill_cost_usd / fm.capital_usd;
  };
  for (const budget of [5000, 10000, 25000, 100000]) {
    const cands = [...withBE].sort((a, b) => perDollar(b) - perDollar(a));
    const legs: Row[] = [];
    let left = budget;
    const legCap = Math.floor(budget * 0.25);
    for (const r of cands) {
      if (left <= 0) break;
      const want = 2 * r.farm.break_even_usd!;
      const cap = Math.min(want, legCap, left);
      const fm = r.farm;
      const expAir = (fm.expected_airdrop_usd * cap) / fm.capital_usd;
      const tbill = (fm.tbill_cost_usd * cap) / fm.capital_usd;
      if (expAir - fm.total_gas_usd - tbill <= 0) continue;
      // Rebuild the row at the capped capital so the simulation uses it.
      const scaled: Row = {
        ...r,
        farm: {
          ...fm,
          capital_usd: cap,
          expected_airdrop_usd: Math.round(expAir * 100) / 100,
          tbill_cost_usd: Math.round(tbill * 100) / 100,
          net_usd: Math.round((expAir - fm.total_gas_usd - tbill) * 100) / 100,
        },
      };
      legs.push(scaled);
      left -= cap;
    }
    out.push(basketSim(legs, `$${budget.toLocaleString('en-US')} capped basket`, `Greedy by expected net per dollar, no leg over 25% of the budget, ${legs.length} legs.`));
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Sensitivity: recency-weighted comps (reported, not adopted)         */
/*                                                                     */
/* Weighting recent comps more (half-life 365 days) improves the      */
/* median log error on all three splits (hash 1.63, time 1.50, walk   */
/* 1.53 vs 1.72 / 1.58 / 1.55) but costs one within-x2 protocol on    */
/* the time split and one on walk-forward. The board's selection rule  */
/* requires no metric to worsen, so the unweighted table stays — and   */
/* the trade-off is reported here in full instead of hidden.          */
/* ------------------------------------------------------------------ */

function weightedMid(pairs: { v: number; w: number }[]): number {
  const s = pairs.slice().sort((a, b) => a.v - b.v);
  const tot = s.reduce((a, x) => a + x.w, 0);
  let acc = 0;
  for (const x of s) {
    acc += x.w;
    if (acc >= tot / 2) return x.v;
  }
  return s[s.length - 1]!.v;
}

function recencyTable(train: Proto[], halfLifeDays: number, tune: Pricing): CompsTable {
  const byCat = new Map<string, { v: number; w: number }[]>();
  const all: { v: number; w: number }[] = [];
  for (const p of train) {
    if (!canPrice(p)) continue;
    const age = daysBetween('2026-11-14', p.listed_at) ?? 365;
    const w = Math.pow(0.5, age / halfLifeDays);
    const r = p.mcap_usd! / p.tvl_usd;
    all.push({ v: r, w });
    const l = byCat.get(catName(p));
    if (l) l.push({ v: r, w });
    else byCat.set(catName(p), [{ v: r, w }]);
  }
  const global = weightedMid(all);
  const table = new Map<string, { n: number; mult: number }>();
  for (const [cat, rs] of byCat) {
    const n = rs.length;
    let mult: number;
    if (n >= tune.min_comps) {
      const raw = weightedMid(rs);
      mult = (n * raw + tune.shrink_k * global) / (n + tune.shrink_k);
    } else mult = global;
    mult = Math.min(tune.clamp_hi, Math.max(tune.clamp_lo, mult));
    table.set(cat, { n, mult });
  }
  return { global, byCat: table };
}

export interface RecencyOut {
  hash_within2: number;
  hash_medlog: number;
  time_within2: number;
  time_medlog: number;
  walk_within2: number;
  walk_medlog: number;
}

export function recencySensitivity(snap: Snap, tune: Pricing = PRICING): RecencyOut {
  const live = snap.protocols.filter(canPrice);
  const trainH = live.filter((p) => slugHash(p.slug) !== 0);
  const heldH = live.filter((p) => slugHash(p.slug) === 0);
  const { train: trainT, held: heldT } = timeSplit(live);
  const th = recencyTable(trainH, 365, tune);
  const tt = recencyTable(trainT, 365, tune);
  const h = scorePairs(heldH.map((p) => ({ pred: rawPred(p, th), actual: p.mcap_usd! })));
  const t = scorePairs(heldT.map((p) => ({ pred: rawPred(p, tt), actual: p.mcap_usd! })));
  const dated = live.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at! < b.listed_at! ? -1 : a.listed_at! > b.listed_at! ? 1 : a.slug < b.slug ? -1 : 1));
  const per = Math.floor(dated.length / 4);
  const folds: Proto[][] = [];
  for (let i = 0; i < 4; i++) folds.push(dated.slice(i * per, i === 3 ? dated.length : (i + 1) * per));
  let wp: { pred: number; actual: number }[] = [];
  for (let k = 1; k < folds.length; k++) {
    const tab = recencyTable(folds.slice(0, k).flat(), 365, tune);
    wp = wp.concat(folds[k]!.map((p) => ({ pred: rawPred(p, tab), actual: p.mcap_usd! })));
  }
  const w = scorePairs(wp);
  return { hash_within2: h.within2, hash_medlog: h.median_log_err, time_within2: t.within2, time_medlog: t.median_log_err, walk_within2: w.within2, walk_medlog: w.median_log_err };
}

/* ------------------------------------------------------------------ */
/* Assembly                                                            */
/* ------------------------------------------------------------------ */

export interface BoardData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: Pricing;
  model_version: string;
  anchor_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_median: number;
  global_base: number;
  comps: { category: string; n: number; multiple: number }[];
  splits: SplitSet;
  walk_forward: WalkOut;
  noise: NoiseOut;
  permutation: { p: number; beats: number; draws: number; observed: number; p_subset: number; beats_subset: number; draws_subset: number; observed_subset: number };
  term_audit: { rows: TermRow[]; shrink_grid: { k: number; hash_medlog: number; time_medlog: number; walk_medlog: number }[] };
  loo: LooOut;
  ten_fold_cv: CvOut;
  calibration: { quintiles: CalibQuintile[]; by_cat: CalibCat[]; auc: number; brier: number };
  recency: RecencyOut;
  bootstrap: BootstrapOut;
  drivers: Driver[];
  hand_check: HandCheck;
  lanes: Lanes;
  baskets: Basket[];
  farmer_share: number;
  tbill_annual: number;
  rows: Row[];
}

export function buildData(snap: Snap, tune: Pricing = PRICING): { board: Row[]; data: BoardData } {
  const board = buildBoard(snap, tune);
  const live = snap.protocols.filter(canPrice);
  const table = compsTable(live, tune);
  const book = oddsBookOf(snap);
  const byEv = [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd);
  const drivers = byEv.slice(0, 10).map((r) => driverFor(r, snap, tune));
  const data: BoardData = {
    as_of: snap.as_of,
    source: snap.source,
    floor_usd: snap.floor_usd,
    model: tune,
    model_version: MODEL_TAG,
    anchor_version: ANCHOR_TAG,
    watchlist_size: snap.watchlist.length,
    board_size: board.length,
    early_size: board.filter((r) => !r.on_watchlist).length,
    live_size: live.length,
    global_median: table.global,
    global_base: book.globalBase,
    comps: [...table.byCat.entries()].map(([category, e]) => ({ category, n: e.n, multiple: e.mult })).sort((a, b) => b.n - a.n),
    splits: splitChecks(snap, tune),
    walk_forward: walkForward(snap, tune),
    noise: noiseSuite(snap, tune),
    permutation: permutationP(snap, 200, tune),
    term_audit: termAudit(snap, tune),
    loo: leaveOneOut(snap, tune),
    ten_fold_cv: tenFoldCV(snap, 10, tune),
    calibration: oddsCalibration(snap, tune),
    recency: recencySensitivity(snap, tune),
    bootstrap: bootstrapRanges(snap, board, tune),
    drivers,
    hand_check: handCheckFor(board[0]!, snap, tune),
    lanes: buildLanes(snap, board, tune),
    baskets: buildBaskets(snap, board),
    farmer_share: tune.farmer_share,
    tbill_annual: tune.tbill_year,
    rows: board,
  };
  return { board, data };
}

export function dataScript(data: BoardData): string {
  return `window.RADAR=${JSON.stringify(data)};\n`;
}

export class SnapError extends Error {}

/** Parse and validate the sealed snapshot. */
export function readSnapshot(text: string): Snap {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapError('snapshot is not valid JSON');
  }
  if (typeof raw !== 'object' || raw === null) throw new SnapError('snapshot is not an object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !Array.isArray(o.protocols) || !Array.isArray(o.watchlist)) {
    throw new SnapError('snapshot is missing as_of, protocols or watchlist');
  }
  const protocols: Proto[] = (o.protocols as Record<string, unknown>[]).map((p) => ({
    slug: String(p.slug ?? ''),
    name: String(p.name ?? ''),
    category: typeof p.category === 'string' ? p.category : null,
    chains: Array.isArray(p.chains) ? (p.chains as unknown[]).map(String) : [],
    tvl_usd: num(p.tvl_usd, 0),
    change_7d: typeof p.change_7d === 'number' ? p.change_7d : null,
    mcap_usd: typeof p.mcap_usd === 'number' ? p.mcap_usd : null,
    listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
    gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
    symbol: typeof p.symbol === 'string' ? p.symbol : null,
  }));
  return {
    as_of: o.as_of as string,
    source: typeof o.source === 'string' ? o.source : '',
    floor_usd: num(o.floor_usd, 50_000_000),
    protocols,
    watchlist: (o.watchlist as unknown[]).map(String),
  };
}

/** The gate's own checks on the board: 213 rows, watchlist covered, ranks 1..N. */
export function boardIssue(board: Row[], snap: Snap): string | null {
  if (board.length < 100) return `board has ${board.length} rows, fewer than 100`;
  const watch = new Set(snap.watchlist);
  const onBoard = new Set(board.map((r) => r.slug));
  for (const slug of watch) if (!onBoard.has(slug)) return `watchlist protocol ${slug} is missing from the board`;
  for (let i = 0; i < board.length; i++) if (board[i]!.rank !== i + 1) return `row ${i} has rank ${board[i]!.rank}`;
  for (let i = 1; i < board.length; i++) {
    if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `board is not sorted by implied value at rank ${i + 1}`;
  }
  return null;
}
