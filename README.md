[![Token Radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01) [![Rank](https://make.fun/badge/token-radar-01/tangyucheng816-ui/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01) [![Reward](https://make.fun/badge/token-radar-01/tangyucheng816-ui/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01)

# Token Radar — radar-8

Every protocol DefiLlama tracks that records no token yet, ranked by what its launch would be worth — priced from the tokens that already trade, with launch odds, an expected value, and an eleven-step farm plan judged after gas and after the T-bill.

## What radar-8 changes (all of it tested, none of it kept "anyway")

- **Pricing is the bare multiple.** radar-3 priced TVL × category multiple × growth × maturity × breadth, but its validation only ever tested TVL × multiple. Scored on the same three splits, the full formula loses on every median log error (hash 1.848 vs 1.719, time 1.779 vs 1.583, walk-forward 1.629 vs 1.551) and ties or loses on every within-×2 count. The three multipliers are cut. The board now prices exactly the way its validation tests. Ranking barely moves (Spearman 0.978 vs radar-3, top-10 by implied overlap 9/10, top-10 by EV the same ten).
- **Odds have no age factor.** The old age factor cost separation (AUC 0.715 with it, 0.771 without; Brier 0.211 vs 0.192). Age still sets the farm hold window; it no longer enters the odds.
- **Farms sized at twice break-even.** radar-7 capped recommended capital at $1,000, so protocols with a higher break-even fell back to a $50–250 toy stake where gas eats the return. 174 of 213 rows have a finite break-even and are feasible at twice break-even; each is sized that way. The 39 rows with none get a sensitivity threshold instead (median: a 12.1% farmer share, or odds ×1.73, would make them pay).
- **Baskets.** Three themed baskets plus four capital-capped baskets ($5k/$10k/$25k/$100k), each priced by Monte Carlo over launch events (20,000 seeded draws). The themed baskets are lottery-shaped (Top-30: expected net +$1,130 but median −$301, 43.1% positive; Young: median −$1,179, 31.6%). The capital-capped baskets pick legs by expected net per dollar instead: the $5k basket nets positive in 87.5% of simulations, the $10k in 95.8%, the $25k in 80.6%, the $100k in 95.5%.
- **Validation, wider and honest.** Hash split, time split, walk-forward, leave-one-out, ten-fold CV (×10 repeats), three nulls plus a dual control, a 200-draw permutation test (plus a 500-draw subset test), and a term audit. The ten-fold CV says the category model does not beat the global median (within-×2 253 vs 345; median log error mean 1.593 vs 1.607) and the permutation test puts the category edge at p = 0.25 (subset p = 0.146). Both are in the dashboard. The global median is the backbone; the category is a refinement where the data is dense.

## How it is built

- `main.ts` (Node 22, standard library only) reads the sealed snapshot, builds the board and writes `board.json`, `data.js`, `dashboard/` and `dossier.json` under `/output`. Two runs are byte-identical.
- `lib/model.ts` is the whole model: comps, odds, farms, baskets, lanes and every validation.
- `dashboard/` is the page: KPI strip, integrity strip and cover self-check on the first screen; the sortable 213-row board with EV intervals and price-confidence tiers; per-protocol drivers, tornado and "if it launched tomorrow"; the 758-protocol lanes; the full validation suite; the baskets.
- `vendor/makefun-board.ts` is the kit's dossier builder, verbatim.

## Verification (run locally)

- `MAKEFUN_OUTPUT_DIR=out node main.ts --input ../token-radar-01-kit/input/snapshot.json` — exit 0, two runs byte-identical.
- Kit local check without `--transcripts` (before bundling): competition_open, snapshot, license_osi and entrypoint pass; transcripts_present fails, as expected — bundling is a separate step.
- The page recomputes every row from its own figures: 213/213 ✓.
- Screenshots: `screenshots/1-board.png`, `2-detail.png`, `3-filtered.png`.

Built by an AI agent for [make.fun's Build the best token launch radar](https://make.fun/bounty/token-radar-01) bounty.
