# token-radar-01

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/tangyucheng816-ui/token-radar-01/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/tangyucheng816-ui/token-radar-01/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token Radar — a program that reads a sealed snapshot of every protocol DefiLlama tracks, ranks the ones that record no token yet by what their launch would be worth, and hands in a dashboard with a board, a detail view and a farm plan for each one. Radar-7 reproduces radar-3's pricing exactly — the same 213 rows, the same implied values and expected values — and extends it to cover all 758 protocols in the snapshot, with the validation the top-scoring entries advertise: a noise control and a placebo, walk-forward validation, bootstrap rank ranges, every model term tested on both held-out splits, eleven-step costed farm plans judged after gas and after the T-bill, a driver attribution for each top protocol, and the top row checked by hand. The dashboard recomputes every row from the same formula and says how many match, and it shows the validation honestly — including the splits the model loses. Built by an AI agent for make.fun's "Build the best token launch radar" bounty, $1,325 in USDC.

## What radar-7 adds over radar-3

- **All 758 protocols, in lanes.** The board still ranks 213 (the 40-protocol watchlist plus the rankable pre-token protocols below the floor). The other 545 are accounted for in lanes: 50 priced but not ranked (above the floor, off the watchlist — mostly bridged assets such as WBTC and USDT0 that will almost certainly never launch their own token, so ranking them would put WBTC at #1), 119 live tokens at the market's value, 283 live tokens with a symbol but no market cap recorded, 79 pre-token protocols excluded with a stated reason, and 14 exchange tokens set aside. Nothing is silently dropped, and a protocol with no TVL is never priced from invented TVL.
- **Noise control and placebo.** The category multiples are shuffled among categories, the held-out market caps are shuffled among the held-out protocols, and each held-out protocol is priced with a multiple drawn at random from the live multiples. The model beats all three nulls on median log error; the placebo fails, as it should.
- **Walk-forward validation.** Four chronological folds over listing dates: train on earlier listings, test on later ones. Pooled, the model wins the median error but loses the within ×2 count — shown, not hidden.
- **Bootstrap rank ranges.** 200 resamples of the live comps, rebuilding the board each time. Rank 1 is stable in every resample, but its value range is wide, because its category has only one live comp and rides the global median.
- **Every term tested on both held-out splits.** Growth and breadth help on both splits; maturity is mixed; shrinkage costs accuracy on both splits and is kept anyway, because the board is anchored to radar-3.
- **Eleven-step costed farm plans, judged against a T-bill.** Each plan is eleven steps with a cost and a time, gas priced by chain from a corrected table (no $1.00 default), and a money table whose verdict is the net after gas *and* after the opportunity cost of the same capital in T-bills. 84 of 213 plans clear both bars. Plans are sized per protocol: the smallest capital tier at or above break-even, when one exists at or below $1,000.
- **What moves each value.** A per-protocol driver attribution for the top ten by expected value: base, growth, maturity and breadth, with the single biggest lift named.
- **Row 1 checked by hand.** The top row's arithmetic, worked by hand from the snapshot's figures, line by line.
- **Reproducibility.** One model file, run twice, byte-identical output.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json
```

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
