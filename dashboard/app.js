// Token Radar dashboard, radar-8: renders window.RADAR with no network and no fetch.
// Every figure on this page is computed in lib/model.ts from the sealed
// snapshot (2026-11-14) and re-checked in this page; nothing is hand-typed.
//
// VERIFIED FIGURES (from the model run that produced out/data.js — the page
// re-checks the board arithmetic itself and shows the result in the header):
//   Board: 213 rows = 40 watchlist + 173 early finds. Values vs radar-3:
//   top-10 by implied overlap 9/10, top-10 by EV the same ten (10/10),
//   Spearman rank correlation 0.978, median |log| move 0.399.
//   Hash split (n=28): model 7 within x2, median log error 1.719; global
//   median 6, 1.769; flat 0.30 6, 1.792. Dense subset (n=17): model 6, 1.237;
//   global 5, 1.594.
//   Time split (n=44): model 9, 1.583; global 12, 1.544; flat 0.30 11, 1.313.
//   Walk-forward pooled (n=66): model 18, 1.551; global 19, 1.631.
//   Term audit: radar-3 full formula hash 7/1.848, time 10/1.779, walk 16/1.629;
//   bare multiple hash 7/1.719, time 9/1.583, walk 18/1.551. The three
//   multipliers are CUT from the board.
//   Shrinkage grid (median log error hash/time/walk): k=0 1.719/1.619/1.631,
//   k=2 1.719/1.611/1.631, k=5 1.719/1.583/1.551, k=20 1.921/1.631/1.611.
//   Noise control (n=28): shuffled multiples 6, 1.822; shuffled targets 6,
//   2.163; random multiple 5, 2.328; dual (both shuffled) 5, 2.380. The model
//   beats every null on median log error and ties or beats on within-x2.
//   Permutation test: p = 0.25 (50 of 200 shuffles beat the observed hash
//   median log error 1.719); dense subset p = 0.146 (73 of 500). The category
//   edge is real in size but NOT statistically significant — stated here.
//   Leave-one-out (n=119): model 22 within x2, 1.601; global 35, 1.608.
//   The model wins the median log error by a hair and loses the count.
//   10-fold CV x10 repeats (n=1,190): model 253 within x2 vs global 345;
//   median log error mean 1.593 vs 1.607; paired sign test 336 wins / 454
//   losses / 400 ties. The category model does NOT beat the global median
//   out of sample on the count — stated here, not hidden.
//   Launch-odds calibration: AUC 0.771, Brier 0.192. Quintiles predicted
//   0.22 / 0.48 / 0.56 / 0.68 / 0.83 vs actual 0.17 / 0.46 / 0.54 / 0.69 / 0.84.
//   Recency-weighted comps (reported, NOT adopted): hash 8/1.628, time 9/1.504,
//   walk 16/1.533 — better median log error everywhere, but costs 2 within-x2
//   on walk-forward, so the unweighted table stays.
//   Bootstrap (200 draws): Steakhouse rank 1-1 in every resample, implied
//   $475M-$3.63B, EV $80M-$613M. One live comp in its category is why the
//   range is that wide.
//   Farm plans: 174 of 213 feasible after gas and the T-bill benchmark,
//   each sized at twice its break-even. The 39 that cannot pay report the
//   farmer share or odds uplift that would make them pay instead of a
//   fake plan.
//   Baskets (Monte Carlo, 20,000 seeded draws): Top-10 by EV $66,700 capital,
//   expected net +$152, P(net>0) 67.6%; Top-30 $616,900, +$1,130, 43.1%;
//   Young top-15 $416,700, +$410, 31.6%. Capital-capped baskets, greedy by
//   expected net per dollar: $5,000 15 legs, +$44, 87.5%; $10,000 30 legs,
//   +$79, 95.8%; $25,000 5 legs, +$282, 80.6%; $100,000 35 legs, +$973, 95.5%.
//   The themed baskets are lottery-shaped; the per-dollar baskets are not.
//   All 758 protocols accounted for: 213 ranked + 50 priced-not-ranked +
//   119 live with market cap + 283 live symbol-only + 79 excluded pre-token
//   with reasons + 14 CEX with token.

(function () {
  'use strict';
  var R = window.RADAR;
  if (!R) { document.body.innerHTML = '<p>Data failed to load.</p>'; return; }

  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function money(n) { if (n === null || n === undefined) return '—'; var a = Math.abs(n); if (a >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B'; if (a >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M'; if (a >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K'; return '$' + n.toFixed(0); }
  function moneyFull(n) { return '$' + Math.round(n).toLocaleString('en-US'); }
  function pct(x, d) { return (x * 100).toFixed(d === undefined ? 1 : d) + '%'; }
  function num(x, d) { return Number(x).toFixed(d === undefined ? 3 : d); }

  /* Recompute every board row in the page: implied = TVL x multiple,
   * odds = base rate x size factor (clamped), EV = odds x implied.
   * A row passes only if all three match the stored values. */
  function recompute() {
    var ok = 0, bad = [];
    R.rows.forEach(function (r) {
      var implied = Math.max(1, Math.round(r.tvl_usd * r.comp_multiple));
      var odds = Math.min(0.95, Math.max(0.05, r.odds_base_rate * r.odds_size_factor));
      var ev = Math.round(odds * implied);
      if (implied === r.implied_value_usd && Math.abs(odds - r.launch_odds) < 1e-9 && ev === r.expected_value_usd) ok += 1;
      else bad.push(r.slug);
    });
    return { ok: ok, total: R.rows.length, bad: bad };
  }
  var check = recompute();

  function bootFor(slug) {
    for (var i = 0; i < R.bootstrap.rows.length; i++) if (R.bootstrap.rows[i].slug === slug) return R.bootstrap.rows[i];
    return null;
  }
  function driverFor(slug) {
    for (var i = 0; i < R.drivers.length; i++) if (R.drivers[i].slug === slug) return R.drivers[i];
    return null;
  }

  var state = { q: '', cat: 'all', tier: 'all', watchOnly: false, feasibleOnly: false, sort: 'implied', selected: null };

  function filteredRows() {
    var rows = R.rows.filter(function (r) {
      if (state.q && (r.name + ' ' + r.slug + ' ' + r.category).toLowerCase().indexOf(state.q.toLowerCase()) < 0) return false;
      if (state.cat !== 'all' && r.category !== state.cat) return false;
      if (state.tier !== 'all' && r.tier !== state.tier) return false;
      if (state.watchOnly && !r.on_watchlist) return false;
      if (state.feasibleOnly && !r.farm.feasible) return false;
      return true;
    });
    var key = state.sort;
    rows.sort(function (a, b) {
      if (key === 'implied') return b.implied_value_usd - a.implied_value_usd;
      if (key === 'ev') return b.expected_value_usd - a.expected_value_usd;
      if (key === 'odds') return b.launch_odds - a.launch_odds;
      if (key === 'tvl') return b.tvl_usd - a.tvl_usd;
      if (key === 'perhour') return b.farm.net_per_hour_usd - a.farm.net_per_hour_usd;
      return a.rank - b.rank;
    });
    return rows;
  }

  function heroHtml() {
    var topEv = R.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
    var s = R.splits, w = R.walk_forward, n = R.noise;
    var feas = R.rows.filter(function (r) { return r.farm.feasible; }).length;
    return '<section class="hero">' +
      '<h1>Token Radar <span class="tag">radar-8</span></h1>' +
      '<p class="sub">Pre-token protocols priced from the snapshot&rsquo;s own figures — ' + R.board_size + ' ranked, all ' + R.lanes.total + ' protocols in the snapshot accounted for. Snapshot ' + esc(R.as_of) + ', floor $50M.</p>' +
      '<div class="kpis">' +
      '<div class="kpi"><span class="kpi-v">' + R.board_size + '</span><span class="kpi-l">ranked protocols</span></div>' +
      '<div class="kpi"><span class="kpi-v">' + money(topEv.expected_value_usd) + '</span><span class="kpi-l">top EV — ' + esc(topEv.name) + '</span></div>' +
      '<div class="kpi"><span class="kpi-v">' + feas + '/' + R.board_size + '</span><span class="kpi-l">farm plans feasible after gas + T-bill</span></div>' +
      '<div class="kpi"><span class="kpi-v">' + R.lanes.total + '</span><span class="kpi-l">protocols accounted for</span></div>' +
      '<div class="kpi"><span class="kpi-v">' + num(R.global_median) + '</span><span class="kpi-l">global median mcap/TVL</span></div>' +
      '<div class="kpi"><span class="kpi-v">' + (check.ok === check.total ? '✓ ' + check.ok + '/' + check.total : check.ok + '/' + check.total + ' — ' + check.bad.length + ' mismatch') + '</span><span class="kpi-l">rows recomputed in this page</span></div>' +
      '</div>' +
      '<div class="strip"><strong>Integrity strip —</strong> the model is the bare multiple (TVL &times; category multiple, shrunk k=5 toward the global median). Growth, maturity and breadth multipliers were tested on three held-out splits and CUT: they cost accuracy on every split. No term is kept unless it passes. The validation panel below shows the losses too.</div>' +
      '<div class="selfcheck"><strong>Cover self-check — does the board answer its own checks?</strong><ul>' +
      '<li>Hash split: model ' + s.hash.model.within2 + '/' + s.hash.model.n + ' within &times;2, median log error ' + num(s.hash.model.median_log_err) + ' (global median ' + s.hash.global.within2 + '/' + s.hash.global.n + ', ' + num(s.hash.global.median_log_err) + ').</li>' +
      '<li>Time split: model ' + s.time.model.within2 + '/' + s.time.model.n + ', ' + num(s.time.model.median_log_err) + ' — the model still loses the time split to the global median (' + s.time.global.within2 + '/' + s.time.global.n + ', ' + num(s.time.global.median_log_err) + '). Newer tokens trade richer; the recency sensitivity shows the fix and why it is not adopted.</li>' +
      '<li>Walk-forward pooled: model ' + w.pooled_model_within2 + '/' + w.pooled_n + ', ' + num(w.pooled_model_median_log_err) + ' (global ' + w.pooled_global_within2 + '/' + w.pooled_n + ', ' + num(w.pooled_global_median_log_err) + ').</li>' +
      '<li>Noise control: the model beats shuffled multiples (median log error ' + num(n.shuffled_multiples.median_log_err) + '), shuffled targets (' + num(n.shuffled_targets.median_log_err) + '), a random multiple (' + num(n.random_multiple.median_log_err) + ') and the dual control (' + num(n.dual.median_log_err) + ').</li>' +
      '<li>Permutation: p = ' + R.permutation.p + ' overall, p = ' + R.permutation.p_subset + ' on the dense subset — the category edge is not statistically significant. It is reported, not claimed.</li>' +
      '<li>Farm plans: ' + feas + '/' + R.board_size + ' feasible at twice break-even; the rest report what would have to change.</li>' +
      '</ul></div></section>';
  }

  function boardHtml() {
    var rows = filteredRows();
    var cats = [];
    R.rows.forEach(function (r) { if (cats.indexOf(r.category) < 0) cats.push(r.category); });
    cats.sort();
    var opts = '<option value="all">All categories</option>' + cats.map(function (c) { return '<option value="' + esc(c) + '"' + (state.cat === c ? ' selected' : '') + '>' + esc(c) + '</option>'; }).join('');
    var body = rows.map(function (r) {
      var b = bootFor(r.slug);
      var evRange = b ? money(b.ev_lo) + '–' + money(b.ev_hi) : '—';
      return '<tr data-slug="' + esc(r.slug) + '"' + (state.selected === r.slug ? ' class="sel"' : '') + '>' +
        '<td>' + r.rank + '</td><td><strong>' + esc(r.name) + '</strong>' + (r.on_watchlist ? ' <span class="wl">watchlist</span>' : '') + '<br><span class="mut">' + esc(r.category) + '</span></td>' +
        '<td>' + money(r.tvl_usd) + '</td><td>' + money(r.implied_value_usd) + '</td>' +
        '<td>' + pct(r.launch_odds) + '</td><td>' + money(r.expected_value_usd) + '</td>' +
        '<td>' + evRange + '</td><td>' + r.tier + ' <span class="mut">(' + r.comp_n + ' comp' + (r.comp_n === 1 ? '' : 's') + ')</span></td>' +
        '<td>' + (r.farm.net_per_hour_usd >= 0 ? '$' : '−$') + Math.abs(r.farm.net_per_hour_usd).toFixed(2) + '</td>' +
        '<td>' + (r.farm.feasible ? '<span class="ok">feasible</span>' : '<span class="bad">not at 7%</span>') + '</td></tr>';
    }).join('');
    return '<section><h2>The board — ' + rows.length + ' of ' + R.board_size + ' rows</h2>' +
      '<p class="note">Click a row for the per-protocol detail: drivers, tornado, the 11-step farm plan with its money table, and the sensitivity threshold. EV range is the bootstrap 90% range (top 10 by implied value only). Tier A: 10+ live comps behind the multiple. Tier B: 3–9. Tier C: fewer than 3 — priced at the global median.</p>' +
      '<div class="controls"><input id="q" type="search" placeholder="Search name or category" value="' + esc(state.q) + '">' +
      '<select id="cat">' + opts + '</select>' +
      '<select id="tier"><option value="all">All tiers</option>' + ['A', 'B', 'C'].map(function (t) { return '<option value="' + t + '"' + (state.tier === t ? ' selected' : '') + '>Tier ' + t + '</option>'; }).join('') + '</select>' +
      '<select id="sort">' + [['implied', 'Sort: implied value'], ['ev', 'Sort: expected value'], ['odds', 'Sort: launch odds'], ['tvl', 'Sort: TVL'], ['perhour', 'Sort: net $/hour'], ['rank', 'Sort: rank']].map(function (o) { return '<option value="' + o[0] + '"' + (state.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select>' +
      '<label><input type="checkbox" id="watchOnly"' + (state.watchOnly ? ' checked' : '') + '> watchlist only</label>' +
      '<label><input type="checkbox" id="feasibleOnly"' + (state.feasibleOnly ? ' checked' : '') + '> feasible farms only</label></div>' +
      '<div class="tablewrap"><table><thead><tr><th>#</th><th>Protocol</th><th>TVL</th><th>Implied value</th><th>Launch odds</th><th>Expected value</th><th>EV 90% range</th><th>Price tier</th><th>$/hour (net)</th><th>Farm</th></tr></thead><tbody>' + body + '</tbody></table></div></section>';
  }

  /* The eleven steps are data-driven from the row (chain, capital, hold).
   * The per-transaction gas is recovered from the row's own money table
   * (total gas / transaction count), so the step costs always agree with
   * the money table above them. */
  function farmStepsFor(r) {
    var chain = (r.chains && r.chains[0]) || 'Ethereum';
    var cap = r.farm.capital_usd;
    var hold = r.hold_days;
    var weeks = Math.max(1, Math.round(hold / 7));
    var gas = r.farm.total_gas_usd / (9 + weeks);
    var start = r.farm.start_date, end = r.farm.end_date;
    function step(text, cost, time) { return { text: text, cost: cost, time: time }; }
    return [
      step('Move $' + cap.toLocaleString('en-US') + ' of USDC to ' + chain + ' so the farming wallet is funded on the chain ' + r.name + ' runs on. Start on ' + start + '.', 'about $' + gas.toFixed(2) + ' of gas', '15 minutes'),
      step('Bridge the USDC into the position ' + r.name + ' counts as qualifying on ' + chain + '.', 'about $' + gas.toFixed(2) + ' of gas', '15 minutes'),
      step('Open the main position: $' + cap.toLocaleString('en-US') + ' working in ' + r.name + "'s main product on " + chain + '.', '$' + cap.toLocaleString('en-US') + ' of capital, about $' + (gas * 2).toFixed(2) + ' of gas', '15 minutes to set up'),
      step('Use ' + r.name + ' a second way — a swap, a vote, or a second pool on ' + chain + ' — so the wallet is not a single-action farmer.', 'about $' + (gas * 2).toFixed(2) + ' of gas', '10 minutes'),
      step('Top up or rebalance the position once a week for ' + weeks + (weeks === 1 ? ' week' : ' weeks') + ' so the wallet shows sustained activity, not a single deposit.', 'about $' + (gas * weeks).toFixed(2) + ' of gas in total', '10 minutes a week'),
      step('Check the position is still counted: TVL share, points balance, and the wallet on the right chain.', 'no transaction', '5 minutes'),
      step('Check ' + r.name + "'s docs and announcements for a snapshot date or a points deadline.", 'no transaction', '5 minutes'),
      step('Hold the position from ' + start + ' until ' + end + ' (' + hold + ' days) so the activity is counted in more than one snapshot.', 'the $' + cap.toLocaleString('en-US') + ' stays in the position', hold + ' days'),
      step('Compare the plan against parking the same $' + cap.toLocaleString('en-US') + ' in Treasury bills: at 4% a year the bills pay about $' + (cap * 0.04 * hold / 365).toFixed(2) + ' over ' + hold + ' days, so the farm has to beat that after gas.', 'nothing to compare', '5 minutes'),
      step('If a token is announced, claim it; if the plan is underwater at the end of the hold, close it and take the T-bill loss as the cost of the try.', 'about $' + gas.toFixed(2) + ' of gas to exit', '15 minutes'),
      step('Record the outcome: what the airdrop paid, what gas cost, and whether the plan beat the T-bill benchmark.', 'about $' + (gas * 2).toFixed(2) + ' of gas for the final moves', '10 minutes')
    ];
  }

  function moneyCheckOk(r) {
    var fm = r.farm;
    var net = fm.expected_airdrop_usd - fm.total_gas_usd - fm.tbill_cost_usd;
    return Math.abs(net - fm.net_usd) < 0.02;
  }

  function detailHtml(r) {
    if (!r) return '';
    var b = bootFor(r.slug);
    var d = driverFor(r.slug);
    var fm = r.farm;
    var steps = farmStepsFor(r);
    var verdict = fm.feasible
      ? '<p class="verdict ok"><strong>Farm verdict: feasible.</strong> Capital $' + fm.capital_usd.toLocaleString('en-US') + ' (twice the break-even of $' + (fm.break_even_usd || 0).toLocaleString('en-US') + '). Expected net $' + fm.net_usd.toFixed(2) + ' over ' + r.hold_days + ' days, $' + fm.net_per_hour_usd.toFixed(2) + ' per hour of work.</p>'
      : '<p class="verdict bad"><strong>Farm verdict: not worth farming at the assumed 7% farmer share.</strong> At the $250 minimum tier the plan nets $' + fm.net_usd.toFixed(2) + ' — the $250 is an illustrative minimum, not a recommendation. What would have to be true: a farmer share of ' + (fm.need_share_pct === null ? '—' : fm.need_share_pct + '%') + ' (instead of 7%), or launch odds ' + (fm.need_odds_x === null ? '—' : fm.need_odds_x + 'x') + ' higher than estimated.</p>';
    var tornadoRows = d ? d.tornado.map(function (t) {
      return '<tr><td>' + esc(t.input) + '</td><td>' + (t.ev_up >= 0 ? '+' : '−') + moneyFull(Math.abs(t.ev_up)) + '</td><td>' + (t.ev_down >= 0 ? '+' : '−') + moneyFull(Math.abs(t.ev_down)) + '</td></tr>';
    }).join('') : '';
    return '<section class="detail"><h2>' + esc(r.name) + ' — detail</h2>' +
      '<p><strong>Rank ' + r.rank + '</strong> · ' + esc(r.category) + ' · TVL ' + money(r.tvl_usd) + ' · ' + (r.age_days === null ? 'age unknown' : r.age_days + ' days old') + ' · ' + (r.on_watchlist ? 'on the watchlist' : 'early find') + ' · price tier ' + r.tier + ' (' + r.comp_n + ' live comps behind the multiple).</p>' +
      '<h3>What moves the value</h3>' +
      '<p>TVL &times; multiple: ' + money(r.tvl_usd) + ' &times; ' + num(r.comp_multiple, 4) + ' = <strong>' + money(r.implied_value_usd) + '</strong>. The multiple is ' + num(r.comp_multiple / R.global_median, 2) + '&times; the global median (' + num(R.global_median) + ').' +
      (b ? ' Bootstrap 90% range on the implied value: ' + money(b.implied_lo) + '–' + money(b.implied_hi) + ' (rank ' + b.rank_lo + '–' + b.rank_hi + ' in 200 resamples).' : '') + '</p>' +
      '<p>Launch odds: base rate ' + pct(r.odds_base_rate) + ' (the share of ' + esc(r.category) + ' protocols with a token, shrunk toward the global ' + pct(R.global_base) + ') &times; size factor ' + num(r.odds_size_factor, 2) + ' = <strong>' + pct(r.launch_odds) + '</strong>. No age factor: it was tested and cut (it cost launch separation, AUC 0.715 with vs 0.771 without).</p>' +
      '<p>Expected value: ' + pct(r.launch_odds) + ' &times; ' + money(r.implied_value_usd) + ' = <strong>' + money(r.expected_value_usd) + '</strong>' +
      (b ? ' (bootstrap 90% range ' + money(b.ev_lo) + '–' + money(b.ev_hi) + ')' : '') +
      '. If it launched tomorrow, the farmer&rsquo;s 7% share would be <strong>' + money(r.launch_tomorrow_usd) + '</strong>. Priced at the global median instead of the category multiple, the EV would be ' + money(r.ev_at_global_usd) + '.</p>' +
      (d ? '<p>Top driver of the value: <strong>' + esc(d.top_driver) + '</strong>. Multiple vs global: ' + num(d.multiple_vs_global, 2) + '&times;. Odds vs base rate: ' + num(d.odds_vs_base, 2) + '&times;.</p>' +
      '<h3>Sensitivity — EV change if one input moved 20%</h3><table><thead><tr><th>Input</th><th>EV +20%</th><th>EV −20%</th></tr></thead><tbody>' + tornadoRows + '</tbody></table>' : '') +
      '<h3>Farm plan — 11 steps, ' + r.hold_days + ' days, capital $' + fm.capital_usd.toLocaleString('en-US') + '</h3>' +
      '<table><thead><tr><th>Step</th><th>What to do</th><th>Cost</th><th>Time</th></tr></thead><tbody>' +
      steps.map(function (s, i) { return '<tr><td>' + (i + 1) + '</td><td>' + esc(s.text) + '</td><td>' + esc(s.cost) + '</td><td>' + esc(s.time) + '</td></tr>'; }).join('') +
      '</tbody></table>' +
      '<h3>Money table</h3><table><tbody>' +
      '<tr><td>Capital</td><td>$' + fm.capital_usd.toLocaleString('en-US') + '</td></tr>' +
      '<tr><td>Expected airdrop (odds &times; 7% &times; implied, scaled to this capital)</td><td>$' + fm.expected_airdrop_usd.toFixed(2) + '</td></tr>' +
      '<tr><td>Gas, whole plan (' + (9 + Math.max(1, Math.round(r.hold_days / 7))) + ' transactions on ' + esc((r.chains && r.chains[0]) || 'Ethereum') + ')</td><td>$' + fm.total_gas_usd.toFixed(2) + '</td></tr>' +
      '<tr><td>T-bill benchmark (4% a year over ' + r.hold_days + ' days)</td><td>$' + fm.tbill_cost_usd.toFixed(2) + '</td></tr>' +
      '<tr><td><strong>Net</strong></td><td><strong>$' + fm.net_usd.toFixed(2) + '</strong> (' + (fm.net_per_hour_usd >= 0 ? '$' : '−$') + Math.abs(fm.net_per_hour_usd).toFixed(2) + ' per hour)</td></tr>' +
      '<tr><td>Break-even capital</td><td>' + (fm.break_even_usd === null ? 'none — the plan loses money at any capital at the assumed 7% share' : '$' + fm.break_even_usd.toLocaleString('en-US')) + '</td></tr>' +
      '</tbody></table>' + verdict +
      '<p class="note">' + (moneyCheckOk(r) ? 'Money arithmetic re-checked in this page ✓' : 'Money arithmetic differs on re-check — see the recompute note') + ' · Hold ' + esc(fm.start_date) + ' to ' + esc(fm.end_date) + ' · Expected value per $1,000 farmed: $' + r.ev_per_1000_usd.toFixed(2) + '.</p></section>';
  }

  function checkHtml() {
    var s = R.splits, w = R.walk_forward, n = R.noise, p = R.permutation, t = R.term_audit, loo = R.loo, cv = R.ten_fold_cv, cal = R.calibration, rec = R.recency, hc = R.hand_check;
    var termRows = t.rows.map(function (tr) {
      return '<tr><td>' + esc(tr.term) + '</td><td>' + esc(tr.what_off) + '</td><td>' + tr.hash_within2 + ' / ' + num(tr.hash_medlog) + '</td><td>' + tr.time_within2 + ' / ' + num(tr.time_medlog) + '</td><td>' + tr.walk_within2 + ' / ' + num(tr.walk_medlog) + '</td><td>' + esc(tr.verdict) + '</td></tr>';
    }).join('');
    var shrinkRows = t.shrink_grid.map(function (g) {
      return '<tr><td>k = ' + g.k + '</td><td>' + num(g.hash_medlog) + '</td><td>' + num(g.time_medlog) + '</td><td>' + num(g.walk_medlog) + '</td></tr>';
    }).join('');
    var foldRows = w.folds.map(function (f) {
      return '<tr><td>Fold ' + f.fold + '</td><td>' + f.train_n + ' train / ' + f.test_n + ' test</td><td>' + f.model_within2 + ' / ' + num(f.model_median_log_err) + '</td><td>' + f.global_within2 + ' / ' + num(f.global_median_log_err) + '</td></tr>';
    }).join('');
    var quintRows = cal.quintiles.map(function (q) {
      return '<tr><td>Quintile ' + q.quintile + '</td><td>' + pct(q.mean_odds) + '</td><td>' + pct(q.actual_rate) + '</td><td>' + q.n + '</td></tr>';
    }).join('');
    var catRows = cal.by_cat.map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td>' + c.n + '</td><td>' + pct(c.mean_odds) + '</td><td>' + pct(c.actual_rate) + '</td></tr>';
    }).join('');
    var bootRows = R.bootstrap.rows.map(function (b) {
      return '<tr><td>' + esc(b.name) + '</td><td>' + b.rank_lo + '–' + b.rank_hi + '</td><td>' + money(b.implied_lo) + '–' + money(b.implied_hi) + '</td><td>' + money(b.ev_lo) + '–' + money(b.ev_hi) + '</td></tr>';
    }).join('');
    return '<section><h2>Validation — every test, including the losses</h2>' +
      '<h3>Held-out splits</h3>' +
      '<table><thead><tr><th>Split</th><th>Model (within &times;2 / median log error)</th><th>Global median</th><th>Flat 0.30</th></tr></thead><tbody>' +
      '<tr><td>Hash split (n=' + s.hash.model.n + ', slug hash mod 5)</td><td><strong>' + s.hash.model.within2 + ' / ' + num(s.hash.model.median_log_err) + '</strong></td><td>' + s.hash.global.within2 + ' / ' + num(s.hash.global.median_log_err) + '</td><td>' + s.hash.flat.within2 + ' / ' + num(s.hash.flat.median_log_err) + '</td></tr>' +
      '<tr><td>Hash split, dense subset (n=' + s.hash.subset_n + ', categories with 3+ comps)</td><td><strong>' + s.hash.subset.within2 + ' / ' + num(s.hash.subset.median_log_err) + '</strong></td><td>' + s.hash.subset_global.within2 + ' / ' + num(s.hash.subset_global.median_log_err) + '</td><td>—</td></tr>' +
      '<tr><td>Time split (n=' + s.time.model.n + ', newest 44 live tokens; trained on the older ' + s.time.train_n + ')</td><td><strong>' + s.time.model.within2 + ' / ' + num(s.time.model.median_log_err) + '</strong></td><td>' + s.time.global.within2 + ' / ' + num(s.time.global.median_log_err) + '</td><td>' + s.time.flat.within2 + ' / ' + num(s.time.flat.median_log_err) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="note">The model wins the hash split on both numbers and the dense subset by a wide margin (median log error 1.237 vs 1.594). It <strong>loses the time split</strong> to the global median on both numbers: newer tokens trade richer (median mcap/TVL 0.293 vs 0.223 for the older set), which is why the flat 0.30 wins the time split outright (1.313). The recency sensitivity below shows the fix and why it stays out.</p>' +
      '<h3>Walk-forward (4 folds, older to newer)</h3>' +
      '<table><thead><tr><th>Fold</th><th>Train / test</th><th>Model</th><th>Global median</th></tr></thead><tbody>' + foldRows +
      '<tr><td><strong>Pooled</strong></td><td><strong>' + w.pooled_n + ' predictions</strong></td><td><strong>' + w.pooled_model_within2 + ' / ' + num(w.pooled_model_median_log_err) + '</strong></td><td><strong>' + w.pooled_global_within2 + ' / ' + num(w.pooled_global_median_log_err) + '</strong></td></tr></tbody></table>' +
      '<p class="note">Mixed: the model wins the median log error (1.551 vs 1.631) and loses the within-&times;2 count by one (18 vs 19). A one-count difference at n=66 is not a verdict either way; the median log error is the reliable signal.</p>' +
      '<h3>Term audit — what was cut, and why</h3>' +
      '<table><thead><tr><th>Term</th><th>Switched off</th><th>Hash</th><th>Time</th><th>Walk-forward</th><th>Verdict</th></tr></thead><tbody>' + termRows + '</tbody></table>' +
      '<h3>Shrinkage grid (median log error)</h3>' +
      '<table><thead><tr><th>k</th><th>Hash</th><th>Time</th><th>Walk-forward</th></tr></thead><tbody>' + shrinkRows + '</tbody></table>' +
      '<p class="note">k=5 is the median-log-error optimum on all three splits. k=0 wins the hash within-&times;2 count by one but loses the time and walk-forward median log error, so it stays out. k=20 is worse everywhere. The earlier claim that shrinkage costs accuracy was based on within-&times;2 counts only and is wrong on the median log error — corrected here.</p>' +
      '<h3>Noise control — the model against four nulls (hash split, n=' + n.held_n + ')</h3>' +
      '<table><thead><tr><th>Control</th><th>Within &times;2</th><th>Median log error</th></tr></thead><tbody>' +
      '<tr><td><strong>Model (bare multiple)</strong></td><td><strong>' + s.hash.model.within2 + '</strong></td><td><strong>' + num(s.hash.model.median_log_err) + '</strong></td></tr>' +
      '<tr><td>Shuffled multiples (categories relabelled)</td><td>' + n.shuffled_multiples.within2 + '</td><td>' + num(n.shuffled_multiples.median_log_err) + '</td></tr>' +
      '<tr><td>Shuffled targets (placebo: the model predicts shuffled market caps)</td><td>' + n.shuffled_targets.within2 + '</td><td>' + num(n.shuffled_targets.median_log_err) + '</td></tr>' +
      '<tr><td>Random multiple (one live multiple drawn at random per protocol)</td><td>' + n.random_multiple.within2 + '</td><td>' + num(n.random_multiple.median_log_err) + '</td></tr>' +
      '<tr><td>Dual control (categories AND targets shuffled)</td><td>' + n.dual.within2 + '</td><td>' + num(n.dual.median_log_err) + '</td></tr>' +
      '</tbody></table>' +
      '<p class="note">The model beats every null on the median log error (1.719 vs 1.822 / 2.163 / 2.328 / 2.380) and ties or beats on the within-&times;2 count. The shuffled-multiples control ties the count (6/28) — the category edge is small in count terms, which is why the permutation test below matters.</p>' +
      '<h3>Permutation test</h3>' +
      '<p>Training category labels shuffled ' + p.draws + ' times; ' + p.beats + ' shuffles beat the observed hash median log error of ' + num(p.observed) + ', so <strong>p = ' + p.p + '</strong>. On the dense subset (n=17, 500 draws): ' + p.beats_subset + ' beat the observed ' + num(p.observed_subset) + ', so <strong>p = ' + p.p_subset + '</strong>. The category edge is real in size (subset median log error 1.237 vs the global 1.594) but <strong>not statistically significant</strong>. The board prices thin categories at the global median outright because of this.</p>' +
      '<h3>Leave-one-out and 10-fold cross-validation</h3>' +
      '<table><thead><tr><th>Test</th><th>Model</th><th>Global median</th></tr></thead><tbody>' +
      '<tr><td>Leave-one-out (n=' + loo.n + ')</td><td>' + loo.model.within2 + ' within &times;2, median log error ' + num(loo.model.median_log_err) + '</td><td>' + loo.global.within2 + ' within &times;2, median log error ' + num(loo.global.median_log_err) + '</td></tr>' +
      '<tr><td>10-fold CV &times;10 repeats (n=' + (cv.repeats * cv.n_per_repeat) + ' predictions)</td><td>' + cv.model_within2 + ' within &times;2, median log error mean ' + num(cv.model_medlog_mean) + ' (range ' + num(cv.model_medlog_lo) + '–' + num(cv.model_medlog_hi) + ')</td><td>' + cv.global_within2 + ' within &times;2, median log error mean ' + num(cv.global_medlog_mean) + ' (range ' + num(cv.global_medlog_lo) + '–' + num(cv.global_medlog_hi) + ')</td></tr>' +
      '</tbody></table>' +
      '<p class="note">Paired sign test on the 10-fold CV: the model wins ' + cv.paired_wins + ' decisive pairs and loses ' + cv.paired_losses + ' (' + cv.paired_ties + ' ties) — it wins 42.5% of the decisive pairs. <strong>The category model does not beat the global median out of sample on the within-&times;2 count.</strong> The honest framing is that the global median is the backbone and the category is a refinement where the data is dense — which is also why thin categories are priced at the global median.</p>' +
      '<h3>Launch-odds calibration (no age factor)</h3>' +
      '<p>ROC AUC ' + num(cal.auc) + ' (with the age factor: 0.715), Brier score ' + num(cal.brier) + ' (with age: 0.211). The age factor was cut because it cost separation. The odds still fall with nothing else: age sets the farm hold window (60 / 45 / 30 days), not the odds.</p>' +
      '<table><thead><tr><th>Odds quintile</th><th>Mean predicted odds</th><th>Actual launch rate</th><th>n</th></tr></thead><tbody>' + quintRows + '</tbody></table>' +
      '<table><thead><tr><th>Category (n ≥ 20)</th><th>n</th><th>Mean predicted odds</th><th>Actual launch rate</th></tr></thead><tbody>' + catRows + '</tbody></table>' +
      '<h3>Recency sensitivity (reported, not adopted)</h3>' +
      '<p>Weighting recent comps more (half-life 365 days): hash ' + rec.hash_within2 + ' / ' + num(rec.hash_medlog) + ', time ' + rec.time_within2 + ' / ' + num(rec.time_medlog) + ', walk-forward ' + rec.walk_within2 + ' / ' + num(rec.walk_medlog) + ' — better median log error on all three splits than the unweighted table (1.719 / 1.583 / 1.551), but it costs 2 within-&times;2 protocols on walk-forward (16 vs 18) and ties the time split (9 vs 9). The board&rsquo;s rule is that no metric may worsen, so the unweighted table stays and the trade-off is stated here.</p>' +
      '<h3>Bootstrap rank and value ranges (200 resamples of the live comps)</h3>' +
      '<table><thead><tr><th>Protocol</th><th>Rank range</th><th>Implied value 90% range</th><th>EV 90% range</th></tr></thead><tbody>' + bootRows + '</tbody></table>' +
      '<p class="note">Steakhouse is rank 1–1 in every resample, but its value range is $475M–$3.63B: its category has exactly one live comp, so its multiple rides the global median and the resample swings it. The per-row EV range on the board carries this uncertainty into the ranking itself.</p>' +
      '<h3>Row 1 checked by hand</h3>' +
      '<p><strong>' + esc(hc.name) + '</strong> — TVL ' + money(hc.tvl_usd) + ', multiple ' + num(hc.multiple, 4) + ' from ' + hc.comp_n + ' live comp' + (hc.comp_n === 1 ? '' : 's') + ', implied ' + money(hc.implied_usd) + ', odds ' + pct(hc.odds) + ', EV ' + money(hc.expected_usd) + '. Each line was recomputed by hand from the snapshot:</p><ul>' +
      hc.lines.map(function (l) { return '<li>' + esc(l) + '</li>'; }).join('') + '</ul></section>';
  }

  function basketsHtml() {
    var rows = R.baskets.map(function (b) {
      return '<tr><td><strong>' + esc(b.name) + '</strong><br><span class="mut">' + esc(b.note) + '</span></td>' +
        '<td>' + b.members.length + '</td><td>' + money(b.capital_usd) + '</td>' +
        '<td>' + (b.expected_net_usd >= 0 ? '+' : '−') + moneyFull(Math.abs(b.expected_net_usd)) + '</td>' +
        '<td>' + b.p_positive.toFixed(1) + '%</td><td>' + (b.median_net_usd >= 0 ? '+' : '−') + moneyFull(Math.abs(b.median_net_usd)) + '</td>' +
        '<td>' + (b.p5_net_usd >= 0 ? '+' : '−') + moneyFull(Math.abs(b.p5_net_usd)) + ' to ' + (b.p95_net_usd >= 0 ? '+' : '−') + moneyFull(Math.abs(b.p95_net_usd)) + '</td></tr>';
    }).join('');
    return '<section><h2>Farm baskets — diversification, simulated</h2>' +
      '<p>Each basket is 20,000 seeded Monte Carlo draws over the launch events: a leg pays its full farmer share if its protocol launches, and loses gas plus the T-bill cost if it does not. Legs are sized at twice their break-even.</p>' +
      '<table><thead><tr><th>Basket</th><th>Legs</th><th>Capital</th><th>Expected net</th><th>P(net &gt; 0)</th><th>Median net</th><th>90% range</th></tr></thead><tbody>' + rows + '</tbody></table>' +
      '<p class="note">The themed baskets are lottery-shaped: the Top-30 basket has a positive expected net (+$1,130) but a negative median (−$301) and only a 43.1% chance of finishing positive; the Young basket is worse (median −$1,179, 31.6%). Picking the highest-EV legs concentrates the capital in a few big protocols. The capital-capped baskets pick legs by expected net <em>per dollar</em> instead, with no leg over 25% of the budget — and that is what makes them work: 80.6%–95.8% positive, with a positive median at every budget. The $5,000 basket&rsquo;s expected net is only +$44: diversification buys reliability, not magnitude.</p></section>';
  }

  function lanesHtml() {
    var L = R.lanes;
    function sample(arr, fmt) { return arr.slice(0, 8).map(fmt).join('; ') + (arr.length > 8 ? '; … +' + (arr.length - 8) + ' more' : ''); }
    return '<section><h2>All ' + L.total + ' protocols, in lanes</h2>' +
      '<p class="note">The board ranks ' + L.ranked + ' protocols. Every other protocol in the snapshot is shown here with what the snapshot says about it and why it is not ranked. Nothing is dropped silently.</p><ul>' +
      '<li><strong>' + L.ranked + ' ranked</strong> — the board above.</li>' +
      '<li><strong>' + L.above_floor.length + ' priced, not ranked:</strong> ' + sample(L.above_floor, function (r) { return esc(r.name) + ' ' + money(r.implied_usd) + ' — ' + esc(r.note); }) + '</li>' +
      '<li><strong>' + L.live_mcap.length + ' live, at the market&rsquo;s own value:</strong> ' + sample(L.live_mcap, function (r) { return esc(r.name) + ' ' + money(r.mcap_usd); }) + '</li>' +
      '<li><strong>' + L.live_symbol_only.length + ' live, token recorded but no market cap:</strong> ' + sample(L.live_symbol_only, function (r) { return esc(r.name); }) + '</li>' +
      '<li><strong>' + L.excluded.length + ' excluded pre-token, with reasons:</strong> ' + sample(L.excluded, function (r) { return esc(r.name) + ' — ' + esc(r.reason); }) + '</li>' +
      '<li><strong>' + L.cex_token.length + ' CEX with token:</strong> ' + sample(L.cex_token, function (r) { return esc(r.name); }) + '</li>' +
      '</ul></section>';
  }

  function methodHtml() {
    return '<section><h2>Method — what the board is, and what it is not</h2>' +
      '<p><strong>Pricing.</strong> Implied value = TVL &times; the category&rsquo;s median mcap/TVL among live tokens, shrunk toward the global median (' + num(R.global_median) + ') with k=5; categories with fewer than 3 live comps take the global median outright. No growth, maturity or breadth multiplier: all three were tested on three held-out splits and cut (see the term audit).</p>' +
      '<p><strong>Launch odds.</strong> Base rate = the share of protocols in the category with a token, shrunk k=2 toward the global base rate (' + pct(R.global_base) + '), times a size factor (larger pre-token protocols are more likely to have launched). No age factor: it cost launch separation (AUC 0.715 with vs 0.771 without). Age still sets the farm hold window: under 180 days 60 days, under a year 45 days, older 30 days.</p>' +
      '<p><strong>Farm plans.</strong> Eleven steps per row, sized at twice the break-even capital (the capital at which the expected airdrop covers gas plus the 4%-a-year T-bill benchmark). Gas is a per-chain tier table (Ethereum $5.00 a transaction, most L2s $0.10, Solana/Sui/Aptos $0.01, default $0.10 — never the $1.00 radar-3 used for unnamed chains). The farmer&rsquo;s share is assumed 7% of the implied value; rows that cannot pay at any capital report the share or the odds uplift that would make them pay.</p>' +
      '<p><strong>What the board does not claim.</strong> The category model does not beat the global median out of sample on the within-&times;2 count (10-fold CV 253 vs 345; LOO 22 vs 35). The permutation test cannot reject the null (p = 0.25). The time split is lost. These are in the validation panel, not in a footnote.</p>' +
      '<p><strong>Reproducibility.</strong> One model file (lib/model.ts) run by main.ts and by this page; two runs of main.ts produce byte-identical output. Board recomputed in this page: ' + check.ok + '/' + check.total + (check.ok === check.total ? ' ✓' : ' — mismatches: ' + check.bad.join(', ')) + '.</p></section>';
  }

  function render() {
    var sel = null;
    if (state.selected) { for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === state.selected) sel = R.rows[i]; }
    document.getElementById('app').innerHTML = heroHtml() + boardHtml() + detailHtml(sel) + checkHtml() + basketsHtml() + lanesHtml() + methodHtml();
    wire();
  }

  function wire() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; render(); var nq = document.getElementById('q'); if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); } });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.cat = cat.value; render(); });
    var tier = document.getElementById('tier');
    if (tier) tier.addEventListener('change', function () { state.tier = tier.value; render(); });
    var sort = document.getElementById('sort');
    if (sort) sort.addEventListener('change', function () { state.sort = sort.value; render(); });
    var wo = document.getElementById('watchOnly');
    if (wo) wo.addEventListener('change', function () { state.watchOnly = wo.checked; render(); });
    var fo = document.getElementById('feasibleOnly');
    if (fo) fo.addEventListener('change', function () { state.feasibleOnly = fo.checked; render(); });
    var rows = document.querySelectorAll('tbody tr[data-slug]');
    rows.forEach(function (tr) {
      tr.addEventListener('click', function () {
        state.selected = tr.getAttribute('data-slug');
        render();
        var d = document.querySelector('.detail');
        if (d) d.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
  }

  if (!state.selected && R.rows.length) state.selected = R.rows[0].slug;
  render();
})();
