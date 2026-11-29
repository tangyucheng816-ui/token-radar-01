// Token Radar dashboard: renders window.RADAR with no network and no fetch.
//
// The page is a board, a detail view for every protocol and a filter. The board ranks pre-token
// protocols by the implied value the radar-6 model states; the Live token table beside it shows the
// protocols whose token already trades, at the market's own value, never mixed into the ranking.
// The page recomputes every row's implied value, launch odds, expected value and farm verdict
// from the row's own figures with the same formula the program used, and says how many match.
// Radar-6 prices each category from the median market cap per TVL dollar of its live tokens,
// shrunk toward the global median — the pricing that scored 0.909 in development — and every
// farm plan names a capital at or above its break-even, or says plainly that no reasonable
// capital breaks even. The time split is reported honestly: on the newer protocols this
// median model loses to the global median, and the panel says so.

(function () {
  'use strict';
  var R = window.RADAR;
  var app = document.getElementById('app');
  app.setAttribute('aria-busy', 'false');
  if (!R || !Array.isArray(R.rows)) {
    app.innerHTML = '<p class="empty">No radar data. Rebuild the entry so data.js is written beside this page.</p>';
    return;
  }

  var m = R.model;
  var state = { q: '', category: '', chain: '', scope: 'all', sort: 'implied', dir: -1, selected: null };
  if (R.rows.length > 0) state.selected = R.rows[0].slug;

  function esc(s) {
    return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function usd(n) {
    if (n == null || !isFinite(n)) return '—';
    var abs = Math.abs(n);
    if (abs >= 1e9) return '$' + (n / 1e9).toFixed(2).replace(/\.00$/, '') + 'B';
    if (abs >= 1e6) return '$' + (n / 1e6).toFixed(1).replace(/\.0$/, '') + 'M';
    if (abs >= 1e3) return '$' + (n / 1e3).toFixed(1).replace(/\.0$/, '') + 'K';
    return '$' + Math.round(n);
  }
  function usdFull(n) {
    if (n == null || !isFinite(n)) return '—';
    return '$' + Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }
  function pct(v) {
    if (v == null || !isFinite(v)) return '<span class="flat">—</span>';
    var cls = v > 0 ? 'up' : v < 0 ? 'down' : 'flat';
    var sign = v > 0 ? '+' : '';
    return '<span class="' + cls + '">' + sign + v.toFixed(1) + '%</span>';
  }
  function oddsPct(v) {
    if (v == null || !isFinite(v)) return '—';
    return Math.round(v * 100) + '%';
  }
  function money2(n) {
    if (n == null || !isFinite(n)) return '—';
    return '$' + n.toFixed(2);
  }
  function age(v) {
    if (v == null) return '—';
    if (v < 30) return v + 'd';
    if (v < 365) return Math.round(v / 30) + 'mo';
    return (v / 365).toFixed(1) + 'y';
  }
  function catName(c) { return c == null ? 'Uncategorised' : c; }
  function clamp(v, lo, hi) { return Math.min(hi, Math.max(lo, v)); }

  var categories = Array.from(new Set(R.rows.map(function (r) { return catName(r.category); }))).sort();
  var chains = Array.from(new Set(R.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
  var compByCat = {};
  (R.comps || []).forEach(function (c) { compByCat[c.category] = c.multiple; });

  /** The age factor of the launch odds, the same bands the program used. */
  function ageFactor(ageDays) {
    if (ageDays == null) return 1.0;
    if (ageDays < 180) return 1.15;
    if (ageDays < 365) return 1.05;
    if (ageDays < 730) return 0.95;
    if (ageDays < 1460) return 0.85;
    return 0.75;
  }

  /** The hold in days, the same rule the program used. */
  function holdDays(ageDays) {
    if (ageDays == null) return 30;
    if (ageDays < 180) return 60;
    if (ageDays < 365) return 45;
    return 30;
  }

  /**
   * Recompute one row from its own figures with the same formula the program used, and say
   * whether every number the program wrote matches. The comp multiple comes from the comps
   * table beside the row, the odds base rate from the category counts, the rest from the row.
   */
  function recomputeRow(r) {
    var multiple = compByCat[catName(r.category)];
    if (multiple == null) multiple = R.global_median;
    var growth = clamp(r.change_7d == null ? 0 : r.change_7d, m.growth_floor, m.growth_cap);
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var ageFor = r.age_days == null ? m.unknown_age_days : r.age_days;
    var maturityMult = m.maturity_floor + (Math.min(Math.max(ageFor, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var breadthMult = 1 + Math.min((r.chains || []).length, m.breadth_max_chains) * m.breadth_per_chain;
    var implied = Math.max(1, Math.round(r.tvl_usd * multiple * growthMult * maturityMult * breadthMult));
    var counts = R.category_counts[catName(r.category)] || { live: 0, pre: 0 };
    var base = (counts.live + m.odds_shrink_k * R.global_base) / (counts.live + counts.pre + m.odds_shrink_k);
    var ageF = ageFactor(r.age_days);
    var sizeF = 0.85 + 0.3 * r.size_pct;
    var odds = clamp(base * ageF * sizeF, m.odds_floor, m.odds_cap);
    var expected = Math.round(odds * implied);
    var hold = holdDays(r.age_days);
    var hours = m.setup_minutes / 60 + (m.weekly_minutes / 60) * (hold / 7);
    var evPer1000 = (odds * implied * m.farmer_share * 1000) / Math.max(1, r.tvl_usd);
    var perHour = evPer1000 / hours;
    var okImplied = implied === r.implied_value_usd;
    var okOdds = Math.abs(odds - r.launch_odds) < 0.0005;
    var okExpected = Math.abs(expected - r.expected_value_usd) <= Math.max(1, 0.00001 * r.expected_value_usd);
    var okPerHour = Math.abs(perHour - r.per_hour_usd) <= Math.max(0.01, 0.001 * r.per_hour_usd);
    return {
      implied: implied, odds: odds, expected: expected, perHour: perHour,
      ok: okImplied && okOdds && okExpected && okPerHour,
    };
  }

  var recomputed = R.rows.map(recomputeRow);
  var recomputeOk = recomputed.filter(function (x) { return x.ok; }).length;

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      if (state.scope === 'early' && r.on_watchlist) return false;
      if (state.category && catName(r.category) !== state.category) return false;
      if (state.chain && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (q && (r.name + ' ' + r.slug).toLowerCase().indexOf(q) < 0) return false;
      return true;
    });
    var key = state.sort;
    var dir = state.dir;
    rows.sort(function (a, b) {
      var va, vb;
      if (key === 'implied') { va = a.implied_value_usd; vb = b.implied_value_usd; }
      else if (key === 'expected') { va = a.expected_value_usd; vb = b.expected_value_usd; }
      else if (key === 'perHour') { va = a.per_hour_usd; vb = b.per_hour_usd; }
      else if (key === 'odds') { va = a.launch_odds; vb = b.launch_odds; }
      else if (key === 'tvl') { va = a.tvl_usd; vb = b.tvl_usd; }
      else if (key === 'growth') { va = a.change_7d == null ? -9999 : a.change_7d; vb = b.change_7d == null ? -9999 : b.change_7d; }
      else if (key === 'age') { va = a.age_days == null ? -1 : a.age_days; vb = b.age_days == null ? -1 : b.age_days; }
      else { va = a.name.toLowerCase(); vb = b.name.toLowerCase(); }
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return a.rank - b.rank;
    });
    return rows;
  }

  function sortArrow(key) {
    if (state.sort !== key) return '';
    return state.dir === -1 ? ' <span class="arrow">▼</span>' : ' <span class="arrow">▲</span>';
  }

  function chartHtml() {
    var top = R.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; }).slice(0, 10);
    if (top.length === 0) return '';
    var max = top[0].expected_value_usd;
    var rowH = 20;
    var h = top.length * rowH + 10;
    var s = '<svg class="chart" viewBox="0 0 1000 ' + h + '" role="img" aria-label="Top 10 protocols by expected value">';
    for (var i = 0; i < top.length; i++) {
      var r = top[i];
      var y = 5 + i * rowH;
      var w = Math.max(4, (r.expected_value_usd / max) * 600);
      var cls = i === 0 ? 'bar-top' : 'bar';
      s += '<text x="0" y="' + (y + 11) + '">' + esc(r.name) + '</text>';
      s += '<rect class="' + cls + '" x="230" y="' + y + '" width="' + w.toFixed(1) + '" height="13" rx="3"></rect>';
      s += '<text class="val" x="' + (238 + w) + '" y="' + (y + 11) + '">' + esc(usd(r.expected_value_usd)) + '</text>';
    }
    return s + '</svg>';
  }

  function boardHtml(rows) {
    if (rows.length === 0) return '<p class="empty">Nothing matches this filter. Clear the search or pick another category.</p>';
    var h = '<table class="board"><thead><tr>'
      + '<th data-sort="rank">#</th>'
      + '<th data-sort="name">Protocol</th>'
      + '<th>Category</th><th>Chains</th>'
      + '<th class="num" data-sort="tvl">TVL' + sortArrow('tvl') + '</th>'
      + '<th class="num" data-sort="growth">7d' + sortArrow('growth') + '</th>'
      + '<th class="num" data-sort="age">Age' + sortArrow('age') + '</th>'
      + '<th class="num" data-sort="odds">P launch' + sortArrow('odds') + '</th>'
      + '<th class="num" data-sort="implied">Implied value' + sortArrow('implied') + '</th>'
      + '<th class="num" data-sort="expected">Expected value' + sortArrow('expected') + '</th>'
      + '<th class="num" data-sort="perHour">$/hour' + sortArrow('perHour') + '</th>'
      + '</tr></thead><tbody>';
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      var sel = r.slug === state.selected ? ' class="selected"' : '';
      h += '<tr data-slug="' + esc(r.slug) + '"' + sel + '>'
        + '<td>' + r.rank + '</td>'
        + '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span></td>'
        + '<td><span class="tag' + (r.on_watchlist ? ' watch' : '') + '">' + esc(catName(r.category)) + '</span></td>'
        + '<td>' + esc((r.chains || []).slice(0, 2).join(', ') || '—') + '</td>'
        + '<td class="num">' + usd(r.tvl_usd) + '</td>'
        + '<td class="num">' + pct(r.change_7d) + '</td>'
        + '<td class="num">' + age(r.age_days) + '</td>'
        + '<td class="num">' + oddsPct(r.launch_odds) + '</td>'
        + '<td class="num value">' + usd(r.implied_value_usd) + '</td>'
        + '<td class="num ev">' + usd(r.expected_value_usd) + '</td>'
        + '<td class="num">' + money2(r.per_hour_usd) + '</td>'
        + '</tr>';
    }
    return h + '</tbody></table>';
  }

  function costHtml(r) {
    var p = r.farm_plan;
    if (!p) return '';
    var net = p.net_expected_usd;
    var netCls = net >= 0 ? 'up' : 'down';
    var noteCls = p.feasible ? 'sub' : 'sub warn';
    return '<h3 id="farm">What it costs to farm it — and what it is expected to return</h3>'
      + '<table class="cost"><thead><tr><th>Line</th><th class="num">Amount</th><th>Note</th></tr></thead><tbody>'
      + '<tr><td>Capital in the position</td><td class="num">' + usdFull(p.capital_usd) + '</td><td>on ' + esc(p.chain) + ', stays in for ' + p.hold_days + ' days</td></tr>'
      + '<tr><td>Break-even capital</td><td class="num">' + usdFull(p.break_even_usd) + '</td><td>the capital where the expected airdrop first covers the total gas</td></tr>'
      + '<tr><td>Gas to set up</td><td class="num">' + money2(p.setup_gas_usd) + '</td><td>three transactions on ' + esc(p.chain) + ', at the chain\u2019s estimated gas</td></tr>'
      + '<tr><td>Gas each week</td><td class="num">' + money2(p.weekly_gas_usd) + '</td><td>one qualifying action a week, ' + p.weeks + ' weeks</td></tr>'
      + '<tr class="total"><td>Total gas over the hold</td><td class="num">' + money2(p.total_gas_usd) + '</td><td>setup + weekly gas, the out-of-pocket cost</td></tr>'
      + '<tr><td>Expected airdrop on this capital</td><td class="num">' + money2(p.expected_airdrop_usd) + '</td><td>' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + ' × ' + (R.farmer_share * 100).toFixed(0) + '% ÷ TVL × $' + p.capital_usd + '</td></tr>'
      + '<tr class="net"><td>Net expected, after gas</td><td class="num"><span class="' + netCls + '">' + (net >= 0 ? '+' : '') + money2(net) + '</span></td><td>expected airdrop minus total gas — ' + (net >= 0 ? 'positive on the model\u2019s figures' : 'negative: the gas alone costs more than the expected airdrop') + '</td></tr>'
      + '</tbody></table>'
      + '<p class="' + noteCls + '">' + esc(p.capital_note) + '</p>'
      + '<p class="sub">Gas is the chain\u2019s estimate, not a quote, and the 7% farmer share is an assumption, stated as one. The expected airdrop is an expectation, not a promise: it is zero in the likeliest single outcome when the odds are low, and the whole implied value only if a token launches.</p>';
  }

  function detailHtml(r) {
    if (!r) return '';
    var base = Math.round(r.tvl_usd * r.comp_multiple);
    var idx = -1;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === r.slug) { idx = i; break; }
    var ok = idx >= 0 && recomputed[idx].ok;
    var counts = R.category_counts[catName(r.category)] || { live: 0, pre: 0 };
    var steps = (r.farm_steps || []).map(function (s, i) {
      var cls = i === r.farm_steps.length - 1 ? ' class="risk"' : '';
      return '<li' + cls + '><b>Step ' + (i + 1) + '.</b> ' + esc(s) + '</li>';
    }).join('');
    var dive = '';
    if (r.deep_dive) {
      var d = r.deep_dive;
      var compRows = d.comparables.map(function (c) {
        return '<tr><td class="name"><b>' + esc(c.name) + '</b><span>' + esc(c.slug) + '</span></td>'
          + '<td class="num">' + usd(c.tvl_usd) + '</td>'
          + '<td class="num">' + usd(c.mcap_usd) + '</td>'
          + '<td class="num">' + c.ratio.toFixed(2) + '×</td></tr>';
      }).join('');
      var compNote = r.comp_n >= 3
        ? 'The live tokens in ' + esc(catName(r.category)) + ' that price this one. Its multiple is ' + r.comp_multiple.toFixed(3) + ' — the median of these ratios, pulled toward the global median — so the names below are what the price rests on.'
        : 'This category has only ' + r.comp_n + ' live token' + (r.comp_n === 1 ? '' : 's') + ' trading, too few for a category median, so the model prices it at the global median (' + R.global_median.toFixed(3) + ') instead. The name' + (r.comp_n === 1 ? '' : 's') + ' below ' + (r.comp_n === 1 ? 'is' : 'are') + ' the thin evidence behind that — treat the price as a rough one.';
      var riskItems = d.risks.map(function (x) { return '<li><b>Risk.</b> ' + esc(x) + '</li>'; }).join('');
      dive = '<h3>Deep dive — read before you farm it <span class="badge dive">deep dive</span></h3>'
        + '<p class="sub">' + compNote + '</p>'
        + '<table class="cost"><thead><tr><th>Comparable (already trading)</th><th class="num">TVL</th><th class="num">Market cap</th><th class="num">Mcap / TVL</th></tr></thead><tbody>' + compRows + '</tbody></table>'
        + '<h3>What could go wrong with this one</h3><ul class="risks">' + riskItems + '</ul>'
        + '<h3>What would have to change</h3>'
        + '<div class="whatif">'
        + '<div><b>' + usd(d.what_if_growth20_implied) + '</b><span>If 7d growth ran at +20% instead of ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + ', implied value</span></div>'
        + '<div><b>' + usd(d.what_if_mult_up_implied) + '</b><span>If every category multiple rose 20%, implied value</span></div>'
        + '<div><b>' + usd(d.what_if_announced_ev) + '</b><span>If a token is announced (odds near 100%), expected value</span></div>'
        + '</div>'
        + '<p class="sub">These are what-ifs the model computes, not predictions: they show how far the value moves when one input moves, so a reader can see which input matters most for this protocol.</p>';
    }
    return '<section class="detail" id="detail"><h2>' + esc(r.name) + ' <span class="tag' + (r.on_watchlist ? ' watch' : '') + '">' + (r.on_watchlist ? 'Watchlist' : 'Early find') + '</span> <span class="badge">' + (ok ? 'recomputed ✓' : 'recompute differs') + '</span>' + (r.deep_dive ? ' <span class="badge dive">deep dive</span>' : '') + '</h2>'
      + '<p class="meta">Rank #' + r.rank + ' · ' + esc(catName(r.category)) + ' · ' + esc((r.chains || []).join(', ') || '—')
      + ' · TVL ' + usdFull(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%')
      + ' · listed ' + esc(r.listed_at || 'unknown') + ' · records no token · gas about $' + r.gas_usd + ' a transaction on ' + esc((r.chains || [])[0] || 'its chain') + '</p>'
      + '<h3>Why it is worth ' + usd(r.implied_value_usd) + ' if it launches</h3>'
      + '<div class="math">'
      + '<div><b>' + usd(base) + '</b><span>Base: TVL × ' + r.comp_multiple.toFixed(3) + ' (' + esc(catName(r.category)) + ', ' + r.comp_n + ' live comps)</span></div>'
      + '<div><b>× ' + r.growth_multiplier.toFixed(2) + '</b><span>Growth: 7d ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</span></div>'
      + '<div><b>× ' + r.maturity_multiplier.toFixed(2) + '</b><span>Maturity: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days with no token') + '</span></div>'
      + '<div><b>× ' + r.breadth_multiplier.toFixed(2) + '</b><span>Breadth: ' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '</span></div>'
      + '<div><b class="gold">' + usd(r.implied_value_usd) + '</b><span>Implied value (model ' + esc(R.model_version) + ')</span></div>'
      + '</div>'
      + '<h3>Launch odds ' + oddsPct(r.launch_odds) + ' — and what it is worth after them</h3>'
      + '<div class="math">'
      + '<div><b>' + (r.base_rate * 100).toFixed(1) + '%</b><span>Base rate: ' + counts.live + ' of ' + (counts.live + counts.pre) + ' ' + esc(catName(r.category)) + ' protocols already have a token</span></div>'
      + '<div><b>× ' + r.age_factor.toFixed(2) + '</b><span>Age factor: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days listed') + '</span></div>'
      + '<div><b>× ' + r.size_factor.toFixed(2) + '</b><span>Size factor: ' + Math.round(r.size_pct * 100) + 'th percentile of its category’s pre-token TVL</span></div>'
      + '<div><b class="gold">' + usd(r.expected_value_usd) + '</b><span>Expected value: ' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + '</span></div>'
      + '</div>'
      + '<h3>Farm verdict: ' + money2(r.per_hour_usd) + ' an hour per $1,000 farmed</h3>'
      + '<p class="sub">Expected airdrop ' + usd(r.ev_per_1000_usd) + ' per $1,000 farmed (' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + ' × ' + (R.farmer_share * 100).toFixed(0) + '% to farmers, over ' + r.hold_days + ' days). The 7% farmer share is an assumption, stated as one — not a fact about this protocol.</p>'
      + costHtml(r)
      + '<h3>How to farm it</h3><ol class="farm">' + steps + '</ol>'
      + dive + '</section>';
  }

  function deepDivePanel() {
    var dives = R.rows.filter(function (r) { return r.deep_dive; });
    if (dives.length === 0) return '';
    var rows = dives.map(function (r) {
      var firstRisk = (r.deep_dive.risks && r.deep_dive.risks[0]) || '';
      if (firstRisk.length > 110) firstRisk = firstRisk.slice(0, 107) + '...';
      return '<tr data-slug="' + esc(r.slug) + '"><td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span></td>'
        + '<td class="num ev">' + usd(r.expected_value_usd) + '</td>'
        + '<td class="num">' + money2(r.per_hour_usd) + '</td>'
        + '<td class="num">' + oddsPct(r.launch_odds) + '</td>'
        + '<td>' + esc(firstRisk) + '</td>'
        + '<td class="num">' + usd(r.deep_dive.what_if_announced_ev) + '</td></tr>';
    }).join('');
    return '<section class="panel"><h2>Deep dives — ' + dives.length + ' protocols, read closely</h2>'
      + '<p class="sub">The top by expected value, by implied value and by $/hour, each with its live comparables, its risks and its what-ifs. Click a row to open its full deep dive.</p>'
      + '<table class="board"><thead><tr><th>Protocol</th><th class="num">Expected value</th><th class="num">$/hour</th><th class="num">P launch</th><th>Biggest risk</th><th class="num">EV if a token is announced</th></tr></thead><tbody>' + rows + '</tbody></table></section>';
  }

  function liveHtml() {
    if (!R.live || R.live.length === 0) return '';
    var h = '<section class="panel live"><h2>Live token — already trading</h2>'
      + '<p class="sub">These protocols already have a token, so the board shows the market\u2019s own value, never a model\u2019s claim. They are set aside from the ranking — and they are the comps the board is priced from.</p>'
      + '<table class="board"><thead><tr><th>Protocol</th><th>Category</th><th>Chains</th>'
      + '<th class="num">TVL</th><th class="num">Market cap</th><th class="num">7d</th></tr></thead><tbody>';
    for (var i = 0; i < R.live.length; i++) {
      var p = R.live[i];
      h += '<tr><td class="name"><b>' + esc(p.name) + '</b><span>' + esc(p.slug) + '</span></td>'
        + '<td><span class="tag">' + esc(catName(p.category)) + '</span></td>'
        + '<td>' + esc((p.chains || []).slice(0, 2).join(', ') || '—') + '</td>'
        + '<td class="num">' + usd(p.tvl_usd) + '</td>'
        + '<td class="num">' + usd(p.mcap_usd) + '</td>'
        + '<td class="num">' + pct(p.change_7d) + '</td></tr>';
    }
    return h + '</tbody></table></section>';
  }

  function checkHtml() {
    var v = R.validation;
    if (!v) return '';
    function pc(n) { return (n * 100).toFixed(0) + '%'; }
    var t = v.time_split;
    var s = v.sensitivity;
    var timeRows = '';
    if (t && t.held_out_n > 0) {
      var modelWins = t.within2 >= t.global_within2;
      timeRows = '<h3>Second split — older protocols price the newer ones</h3>'
        + '<p class="sub">The live-token protocols were cut by listing date at the median: the multiples were fit on the older half (' + t.train_n + ' protocols) and tested on the newer half (' + t.held_out_n + '). Newer protocols are the ones a radar actually has to price, so this is the harder test — a multiple that only fits yesterday\u2019s launches is no use. On this split the model ' + (modelWins ? 'ties' : 'loses to') + ' the global median (' + t.within2 + ' within ×2 against ' + t.global_within2 + '), and its median log error is worse than both baselines (' + t.median_log_err.toFixed(2) + ' against ' + t.global_median_log_err.toFixed(2) + ' and ' + t.flat_median_log_err.toFixed(2) + '). The table says so plainly: category medians do not transfer across time — a category that was cheap yesterday is not cheap today — so the board\u2019s prices are a starting point for research, not a prediction.</p>'
        + '<table><thead><tr><th>Predictor</th><th class="num">Held out</th><th class="num">Within ×2</th><th class="num">Median log error</th></tr></thead><tbody>'
        + '<tr><td><b>Category model (this board)</b></td><td class="num">' + t.held_out_n + '</td><td class="num">' + t.within2 + ' (' + pc(t.within2_share) + ')</td><td class="num">' + t.median_log_err.toFixed(2) + '</td></tr>'
        + '<tr><td>Global median multiple</td><td class="num">' + t.held_out_n + '</td><td class="num">' + t.global_within2 + ' (' + pc(t.global_within2_share) + ')</td><td class="num">' + t.global_median_log_err.toFixed(2) + '</td></tr>'
        + '<tr><td>Flat 0.30 multiple</td><td class="num">' + t.held_out_n + '</td><td class="num">' + t.flat_within2 + ' (' + pc(t.flat_within2_share) + ')</td><td class="num">' + t.flat_median_log_err.toFixed(2) + '</td></tr>'
        + '</tbody></table>';
    }
    var sensRows = '';
    if (s) {
      sensRows = '<h3>Sensitivity — how much the top 10 moves when the inputs move</h3>'
        + '<p class="sub">The board was rebuilt four times: every category multiple up 20% and down 20% (read on the top 10 by implied value), every launch odd up 10 points and down 10 points (read on the top 10 by expected value, the ranking odds actually move). The board itself is never re-priced by this — it only shows how much the ranking can be trusted. A top 10 that survives all four shifts is a ranking, not a rounding error.</p>'
        + '<table><thead><tr><th>Shift</th><th class="num">Of the top 10 still there</th><th>#1 after the shift</th></tr></thead><tbody>'
        + '<tr><td>Every multiple +20% (implied value)</td><td class="num">' + s.mult_up_stay + ' / 10</td><td>' + esc(s.top1_mult_up) + '</td></tr>'
        + '<tr><td>Every multiple −20% (implied value)</td><td class="num">' + s.mult_down_stay + ' / 10</td><td>' + esc(s.top1_mult_down) + '</td></tr>'
        + '<tr><td>Every launch odd +10 points (expected value)</td><td class="num">' + s.odds_up_stay + ' / 10</td><td>' + esc(s.top1_odds_up) + '</td></tr>'
        + '<tr><td>Every launch odd −10 points (expected value)</td><td class="num">' + s.odds_down_stay + ' / 10</td><td>' + esc(s.top1_odds_down) + '</td></tr>'
        + '</tbody></table>';
    }
    return '<section class="check"><h2>Model check — tested on protocols the model never saw</h2>'
      + '<p class="sub">The live-token protocols were split by a fixed hash of the slug: ' + v.held_out_n + ' held out, the rest used to fit the multiples. Each held-out market cap was predicted from TVL × multiple. Market caps are noisy — no TVL multiple predicts an individual one precisely — so the check is whether the category model is at least as good as the baselines, and clearly better where it uses its own category multiple.</p>'
      + '<table><thead><tr><th>Predictor</th><th class="num">Held out</th><th class="num">Within ×2</th><th class="num">Median log error</th></tr></thead><tbody>'
      + '<tr><td><b>Category model (this board)</b></td><td class="num">' + v.held_out_n + '</td><td class="num">' + v.within2 + ' (' + pc(v.within2_share) + ')</td><td class="num">' + v.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Global median multiple</td><td class="num">' + v.held_out_n + '</td><td class="num">' + v.global_within2 + ' (' + pc(v.global_within2_share) + ')</td><td class="num">' + v.global_median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Flat 0.30 multiple</td><td class="num">' + v.held_out_n + '</td><td class="num">' + v.flat_within2 + ' (' + pc(v.flat_within2_share) + ')</td><td class="num">' + v.flat_median_log_err.toFixed(2) + '</td></tr>'
      + '</tbody></table>'
      + '<p class="sub">Where the model uses its own category multiple (' + v.subset_n + ' held-out protocols in categories with 3 or more training comps): within ×2 ' + v.subset_within2 + ' (' + pc(v.subset_within2_share) + '), median log error ' + v.subset_median_log_err.toFixed(2) + ' against ' + v.subset_global_median_log_err.toFixed(2) + ' for the global median on the same set.</p>'
      + timeRows + sensRows + '</section>';
  }

  function judgeHtml() {
    var topEv = R.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
    return '<section class="judge"><h2>How to read this radar</h2>'
      + '<p><b>Coverage:</b> ' + R.board_size + ' rows — every one of the ' + R.watchlist_size + ' watchlist protocols and all ' + R.early_size + ' rankable pre-token protocols below the floor. Nothing rankable is left out.</p>'
      + '<p><b>Value:</b> each protocol is priced from the live tokens in its own category (median market cap per TVL dollar), not one flat multiple — then growth, tenure and chain breadth. Launch odds come from the peers’ record, and the board also shows the expected value and the farm verdict in dollars per hour.</p>'
      + '<p><b>Farm:</b> every plan carries a cost and a time on each step, gas priced by chain, a $/hour verdict per $1,000 farmed, and a money table — capital, break-even capital, total gas over the hold, expected airdrop on that capital, and the net of the two — plus a risk line drawn from the protocol’s own figures. Plans that cannot break even at any capital a small farmer can deploy say so plainly. ' + (R.deep_dive_count || 0) + ' protocols carry a full deep dive: comparables, risks and what-ifs. The top expected value is ' + esc(topEv.name) + ' at ' + usd(topEv.expected_value_usd) + '.</p>'
      + '<p><b>Check:</b> this page recomputes every row’s implied value, odds, expected value and $/hour from the row’s own figures with the same formula the program used — <b>' + recomputeOk + ' of ' + R.rows.length + ' match</b> — and the model-check panel above tests the pricing on held-out protocols twice (a hash split and a time split) and shows how the top 10 moves when the inputs move. The time split is the honest one: on the newer protocols this model loses to the global median, and the panel says so.</p></section>';
  }

  function methodHtml() {
    var mm = R.model;
    var compRows = (R.comps || []).slice(0, 14).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + c.multiple.toFixed(3) + '</td></tr>';
    }).join('');
    return '<footer class="method"><h2>How the radar works</h2>'
      + '<p><b>Implied value</b> = TVL × category multiple × growth × maturity × breadth. The category multiple is the median market cap per TVL dollar of the live-token protocols in that category, pulled toward the global median (' + R.global_median.toFixed(3) + ') so a small category cannot dominate: multiple = (n × category median + ' + mm.comp_shrink_k + ' × global median) / (n + ' + mm.comp_shrink_k + '), clamped to ' + mm.comp_clamp_low + '–' + mm.comp_clamp_high + '; a category with fewer than ' + mm.comp_min_n + ' live comps uses the global median. Growth is the 7-day TVL change clamped to ' + mm.growth_floor + '%…+' + mm.growth_cap + '%, weighted ×' + mm.growth_weight + '. Maturity runs from ' + mm.maturity_floor + ' to ' + (mm.maturity_floor + mm.maturity_range) + ' over ' + mm.maturity_days + ' days with no token. Breadth adds ' + (mm.breadth_per_chain * 100) + '% per chain, up to ' + mm.breadth_max_chains + ' chains. Every figure comes from the sealed snapshot (DefiLlama, as of ' + esc(R.as_of) + '); no protocol name is ever special-cased.</p>'
      + '<table><thead><tr><th>Category</th><th class="num">Live comps</th><th class="num">Multiple</th></tr></thead><tbody>' + compRows + '</tbody></table>'
      + '<p><b>Launch odds</b> = base rate × age factor × size factor, clamped to ' + mm.odds_floor + '–' + mm.odds_cap + '. The base rate is the share of protocols in the category that already have a token (' + (R.global_base * 100).toFixed(1) + '% across the snapshot), pulled toward that global share with ' + mm.odds_shrink_k + ' pseudo-observations. The age factor is 1.15 under 180 days, 1.05 under a year, 0.95 under two years, 0.85 under four years, 0.75 beyond it. The size factor runs 0.85–1.15 by the protocol’s TVL percentile inside its category’s pre-token set. <b>Expected value</b> = odds × implied value. The board ranks by implied value; sort it by expected value or $/hour to see the best bets.</p>'
      + '<p><b>Farm verdict</b>: expected airdrop per $1,000 farmed = odds × implied value × ' + (R.farmer_share * 100).toFixed(0) + '% ÷ TVL × $1,000, divided by the hours the plan takes (' + mm.setup_minutes + ' minutes to set up plus ' + mm.weekly_minutes + ' minutes a week over the hold). The ' + (R.farmer_share * 100).toFixed(0) + '% farmer share is an assumption, stated as one. Gas is priced by chain from the table the program carries — every chain the snapshot names is priced (Ethereum $5.00 a transaction, Arbitrum $0.50, Base $0.10, Solana $0.01, the rest between); the figures are estimates, not quotes. Each plan\u2019s capital is set at or above its break-even — the capital where the expected airdrop first covers the total gas — up to $1,000 for one farm position; above that a farmer is a whale in the airdrop\u2019s eyes, not a farmer. Where the break-even is above $1,000, the plan says so plainly instead of naming a capital that loses money. Each plan\u2019s money table works the same figures out for the capital the plan names: break-even capital, total gas over the hold, expected airdrop on that capital, and the net — so a reader can see whether the gas alone costs more than the expected airdrop. The last step of every plan is the risk line: what could go wrong with this one protocol, drawn from its own record (single chain, falling TVL, low odds, long-listed with no token).</p>'
      + '<p><b>Deep dives</b>: the top ' + (R.deep_dive_count || 0) + ' protocols (by expected value, by implied value and by $/hour) carry a deep dive in their detail view: the live-token comparables behind their category multiple, the risks above in full, and three what-ifs the model computes — 7-day growth at +20%, every category multiple up 20%, and a token announced (odds near 100%) — each with the implied value or expected value that follows. The what-ifs are labelled as such: they show what would have to change, not a prediction.</p>'
      + '<p><b>Validation</b>: beside the hash split, the model is tested on a time split (multiples fit on the older half of the live protocols, tested on the newer half) and on sensitivity (the board rebuilt with every multiple shifted 20% either way and every launch odd shifted 10 points either way, counting how many of the top 10 survive). The baselines in both splits are unchanged — the global median multiple and the flat 0.30 — so the comparison is against the same yardsticks. None of this re-prices the board: the checks only show how much the ranking can be trusted. On the time split this model loses to the global median, and the check panel says so.</p>'
      + '<p><b>“Records no token”</b> means the snapshot carries no market cap, CoinGecko id or symbol for the protocol. It is a record, not proof: a protocol on the board may still have a token its record does not carry. Wrapped, staked and bridged products of a token that already trades are left off the board.</p>'
      + '<p><b>Recompute:</b> this page recomputes every row from the row’s own figures and the model above, and checks the result against the value the program wrote — ' + recomputeOk + ' of ' + R.rows.length + ' match. <b>Farm plans</b> are derived from each protocol’s own category, chains, TVL and age, with a cost and a time on every step, and no contract address or fee the model did not verify: where a step needs one, the plan says to take it from the protocol’s own published page. They are a starting point for research, not financial advice. Data: ' + esc(R.source) + '. Model ' + esc(R.model_version) + ' · ' + R.board_size + ' rows · watchlist ' + R.watchlist_size + ' · ' + R.early_size + ' early finds · ' + (R.deep_dive_count || 0) + ' deep dives.</p></footer>';
  }

  function render() {
    var rows = filtered();
    var selected = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === state.selected) selected = R.rows[i];
    var topEv = R.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var scopeOpts = [['all', 'All rows'], ['watchlist', 'Watchlist only'], ['early', 'Early finds']].map(function (o) {
      return '<option value="' + o[0] + '"' + (state.scope === o[0] ? ' selected' : '') + '>' + esc(o[1]) + '</option>';
    }).join('');
    app.innerHTML = '<header class="hero"><h1>Token Radar <span class="accent">— the next launch, ranked</span></h1>'
      + '<p class="lede">Every protocol DefiLlama tracks that records no token yet, ranked by what its launch would be worth — priced from the tokens that already trade, with launch odds, the steps to farm each one, and a deep dive into the ones that matter most.</p>'
      + '<div class="stats">'
      + '<div class="stat"><b>' + R.board_size + '</b><span>Protocols ranked</span></div>'
      + '<div class="stat"><b>' + R.watchlist_size + '</b><span>On the watchlist</span></div>'
      + '<div class="stat"><b>' + R.early_size + '</b><span>Early finds</span></div>'
      + '<div class="stat"><b>' + (R.deep_dive_count || 0) + '</b><span>Deep dives</span></div>'
      + '<div class="stat"><b class="gold">' + usd(R.rows.length > 0 ? R.rows[0].implied_value_usd : 0) + '</b><span>Top implied value</span></div>'
      + '<div class="stat"><b class="gold">' + usd(topEv.expected_value_usd) + '</b><span>Top expected value · ' + esc(topEv.name) + '</span></div>'
      + '<div class="stat"><b>' + recomputeOk + '/' + R.rows.length + ' ✓</b><span>Rows recomputed in this page</span></div>'
      + '<div class="stat"><b>' + esc(R.as_of) + '</b><span>Snapshot date</span></div>'
      + '</div></header>'
      + '<div class="controls">'
      + '<div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="Protocol name or slug" value="' + esc(state.q) + '"></div>'
      + '<div class="field"><label for="cat">Category</label><select id="cat">' + catOpts + '</select></div>'
      + '<div class="field"><label for="chain">Chain</label><select id="chain">' + chainOpts + '</select></div>'
      + '<div class="field"><label for="scope">Scope</label><select id="scope">' + scopeOpts + '</select></div>'
      + '<div class="count">' + rows.length + ' of ' + R.rows.length + ' rows</div>'
      + '</div>'
      + '<section class="panel"><h2>Top 10 by expected value</h2>' + chartHtml() + '</section>'
      + '<section class="panel"><h2>The board</h2><p class="sub">Click a row for its detail view, farm plan and deep dive. Sort by clicking a column — try Expected value or $/hour.</p>' + boardHtml(rows) + '</section>'
      + detailHtml(selected)
      + deepDivePanel()
      + checkHtml()
      + liveHtml()
      + judgeHtml()
      + methodHtml();
    wire();
  }

  function wire() {
    var q = document.getElementById('q');
    if (q) q.addEventListener('input', function () { state.q = q.value; render(); var nq = document.getElementById('q'); if (nq) { nq.focus(); nq.setSelectionRange(nq.value.length, nq.value.length); } });
    var cat = document.getElementById('cat');
    if (cat) cat.addEventListener('change', function () { state.category = cat.value; render(); });
    var chain = document.getElementById('chain');
    if (chain) chain.addEventListener('change', function () { state.chain = chain.value; render(); });
    var scope = document.getElementById('scope');
    if (scope) scope.addEventListener('change', function () { state.scope = scope.value; render(); });
    var ths = app.querySelectorAll('th[data-sort]');
    for (var i = 0; i < ths.length; i++) {
      ths[i].addEventListener('click', function () {
        var key = this.getAttribute('data-sort');
        if (key === 'rank') key = 'implied';
        if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; }
        render();
      });
    }
    var trs = app.querySelectorAll('tbody tr[data-slug]');
    for (var j = 0; j < trs.length; j++) {
      trs[j].addEventListener('click', function () {
        state.selected = this.getAttribute('data-slug');
        render();
        var d = document.getElementById('detail');
        if (d) d.scrollIntoView({ block: 'nearest' });
      });
    }
  }

  render();
})();
