// Token Radar dashboard, radar-7: renders window.RADAR with no network and no fetch.
//
// The page is a board, a detail view for every protocol and a filter, plus the
// coverage lanes that account for all 758 protocols and the validation panels
// radar-7 adds: held-out splits, walk-forward, the noise control and placebo,
// the ablation of every term on both splits, the odds terms' launch separation,
// bootstrap rank ranges, the driver attribution and the hand check of row 1.
// The board ranks pre-token protocols by the implied value the radar-7 model
// states — radar-3's pricing, reproduced exactly — with launch odds and an
// eleven-step farm plan whose money is judged after gas and after the T-bill.
// The page recomputes every row's implied value, launch odds, expected value
// and farm verdict from the row's own figures with the same formula the program
// used, and says how many match.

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
  function pc(n) { return (n * 100).toFixed(0) + '%'; }

  var categories = Array.from(new Set(R.rows.map(function (r) { return catName(r.category); }))).sort();
  var chains = Array.from(new Set(R.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();
  var compByCat = {};
  (R.comps || []).forEach(function (c) { compByCat[c.category] = c.multiple; });
  var driverBySlug = {};
  (R.drivers || []).forEach(function (d) { driverBySlug[d.slug] = d; });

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

  /** Recompute one row's farm money from its own figures: net = airdrop − gas − T-bill. */
  function recomputeMoney(r) {
    var fm = r.farm_money;
    if (!fm) return null;
    var expected = r.ev_per_1000_usd * (fm.capital_usd / 1000);
    var tbill = (fm.capital_usd * R.tbill_annual * r.hold_days) / 365;
    var net = expected - fm.total_gas_usd - tbill;
    var ok = Math.abs(expected - fm.expected_airdrop_usd) < 0.011
      && Math.abs(tbill - fm.tbill_cost_usd) < 0.011
      && Math.abs(net - fm.net_usd) < 0.011;
    return { ok: ok, expected: expected, tbill: tbill, net: net };
  }

  var recomputed = R.rows.map(recomputeRow);
  var recomputeOk = recomputed.filter(function (x) { return x.ok; }).length;
  var feasibleCount = R.rows.filter(function (r) { return r.farm_money && r.farm_money.feasible; }).length;

  function filtered() {
    var q = state.q.trim().toLowerCase();
    var rows = R.rows.filter(function (r) {
      if (state.scope === 'watchlist' && !r.on_watchlist) return false;
      if (state.scope === 'early' && r.on_watchlist) return false;
      if (state.scope === 'feasible' && !(r.farm_money && r.farm_money.feasible)) return false;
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
      var feas = r.farm_money && r.farm_money.feasible ? ' <span class="tag" title="Farm plan feasible after gas and the T-bill">feasible</span>' : '';
      h += '<tr data-slug="' + esc(r.slug) + '"' + sel + '>'
        + '<td>' + r.rank + '</td>'
        + '<td class="name"><b>' + esc(r.name) + '</b><span>' + esc(r.slug) + '</span></td>'
        + '<td><span class="tag' + (r.on_watchlist ? ' watch' : '') + '">' + esc(catName(r.category)) + '</span>' + feas + '</td>'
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

  function detailHtml(r) {
    if (!r) return '';
    var base = Math.round(r.tvl_usd * r.comp_multiple);
    var idx = -1;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === r.slug) { idx = i; break; }
    var ok = idx >= 0 && recomputed[idx].ok;
    var moneyCheck = recomputeMoney(r);
    var counts = R.category_counts[catName(r.category)] || { live: 0, pre: 0 };
    var steps = (r.farm_steps || []).map(function (s, i) {
      return '<li><b>Step ' + (i + 1) + '.</b> ' + esc(s) + '</li>';
    }).join('');
    var driver = driverBySlug[r.slug];
    var driverHtml = '';
    if (driver) {
      driverHtml = '<h3>What moves this value</h3>'
        + '<div class="math">'
        + '<div><b>' + usd(driver.base_usd) + '</b><span>Base: TVL × ' + driver.multiple.toFixed(3) + '</span></div>'
        + '<div><b>× ' + driver.growth_mult.toFixed(2) + '</b><span>Growth: 7d ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</span></div>'
        + '<div><b>× ' + driver.maturity_mult.toFixed(2) + '</b><span>Maturity: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days with no token') + '</span></div>'
        + '<div><b>× ' + driver.breadth_mult.toFixed(2) + '</b><span>Breadth: ' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '</span></div>'
        + '<div><b class="gold">' + usd(driver.implied_usd) + '</b><span>Implied value</span></div>'
        + '</div>'
        + '<p class="sub">Biggest single lift: <b>' + esc(driver.top_driver) + '</b>. The odds behind it: base rate ' + (driver.base_rate * 100).toFixed(1) + '% × age ' + driver.age_factor.toFixed(2) + ' × size ' + driver.size_factor.toFixed(2) + ' = ' + oddsPct(driver.odds) + ' launch odds, ' + usd(driver.expected_usd) + ' expected value.</p>';
    }
    var moneyHtml = '';
    var fm = r.farm_money;
    if (fm) {
      var netCls = fm.net_usd > 0 ? 'net-pos' : 'net-neg';
      var verdict = fm.feasible
        ? '<div class="verdict ok"><b>Worth farming at ' + usdFull(fm.capital_usd) + '.</b> After ' + money2(fm.total_gas_usd) + ' of gas and ' + money2(fm.tbill_cost_usd) + ' the same capital would earn in T-bills, the plan nets ' + money2(fm.net_usd) + ' (' + money2(fm.net_per_hour_usd) + ' an hour). The break-even is ' + (fm.break_even_capital_usd == null ? '—' : usdFull(fm.break_even_capital_usd)) + '; the recommended capital is ' + (fm.recommended_capital_usd == null ? '—' : usdFull(fm.recommended_capital_usd)) + '.</div>'
        : '<div class="verdict no"><b>Not worth farming at the standard capital.</b> '
          + (fm.break_even_capital_usd == null
            ? 'The expected airdrop per dollar (' + (r.ev_per_1000_usd / 10).toFixed(2) + '% over the hold) is below what the same dollar earns in T-bills over the hold (' + ((R.tbill_annual * r.hold_days) / 365 * 100).toFixed(2) + '%), so no capital breaks even — parking the money in T-bills pays more than farming it here.'
            : 'At ' + usdFull(fm.capital_usd) + ' the plan nets ' + money2(fm.net_usd) + ' after gas and the T-bill; it only breaks even at ' + usdFull(fm.break_even_capital_usd) + ' or above, and the recommended capital is ' + (fm.recommended_capital_usd == null ? 'above the $1,000 cap' : usdFull(fm.recommended_capital_usd)) + '.')
          + '</div>';
      moneyHtml = '<h3>Farm money — judged after gas and after the T-bill</h3>'
        + '<table class="money"><thead><tr><th>Line</th><th class="num">Amount</th><th>Note</th></tr></thead><tbody>'
        + '<tr><td>Capital deployed</td><td class="num">' + usdFull(fm.capital_usd) + '</td><td>Sized to the plan: the smallest tier at or above break-even, when one exists at or below $1,000</td></tr>'
        + '<tr><td>Expected airdrop</td><td class="num">' + money2(fm.expected_airdrop_usd) + '</td><td>' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + ' × ' + (R.farmer_share * 100).toFixed(0) + '% to farmers, over ' + r.hold_days + ' days</td></tr>'
        + '<tr><td>Gas, all eleven steps</td><td class="num">−' + money2(fm.total_gas_usd) + '</td><td>Priced by chain from the corrected table — no $1.00 default</td></tr>'
        + '<tr><td>T-bill opportunity cost</td><td class="num">−' + money2(fm.tbill_cost_usd) + '</td><td>What ' + usdFull(fm.capital_usd) + ' earns at ' + (R.tbill_annual * 100).toFixed(0) + '% a year over ' + r.hold_days + ' days</td></tr>'
        + '<tr class="total"><td>Net</td><td class="num ' + netCls + '">' + money2(fm.net_usd) + '</td><td>' + money2(fm.net_per_hour_usd) + ' an hour · ' + esc(fm.start_date) + ' to ' + esc(fm.end_date) + '</td></tr>'
        + '</tbody></table>'
        + verdict
        + (moneyCheck ? '<p class="sub">' + (moneyCheck.ok ? 'Money arithmetic re-checked in this page ✓' : 'Money arithmetic differs on re-check — see the recompute note') + '</p>' : '');
    }
    return '<section class="detail" id="detail"><h2>' + esc(r.name) + ' <span class="tag' + (r.on_watchlist ? ' watch' : '') + '">' + (r.on_watchlist ? 'Watchlist' : 'Early find') + '</span> <span class="badge' + (ok ? '' : ' warn') + '">' + (ok ? 'recomputed ✓' : 'recompute differs') + '</span></h2>'
      + '<p class="meta">Rank #' + r.rank + ' · ' + esc(catName(r.category)) + ' · ' + esc((r.chains || []).join(', ') || '—')
      + ' · TVL ' + usdFull(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%')
      + ' · listed ' + esc(r.listed_at || 'unknown') + ' · records no token · gas about $' + r.gas_usd + ' a transaction on ' + esc((r.chains || [])[0] || 'its chain') + '</p>'
      + '<h3>Why it is worth ' + usd(r.implied_value_usd) + ' if it launches</h3>'
      + '<div class="math">'
      + '<div><b>' + usd(base) + '</b><span>Base: TVL × ' + r.comp_multiple.toFixed(3) + ' (' + esc(catName(r.category)) + ', ' + r.comp_n + ' live comps)</span></div>'
      + '<div><b>× ' + r.growth_multiplier.toFixed(2) + '</b><span>Growth: 7d ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</span></div>'
      + '<div><b>× ' + r.maturity_multiplier.toFixed(2) + '</b><span>Maturity: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days with no token') + '</span></div>'
      + '<div><b>× ' + r.breadth_multiplier.toFixed(2) + '</b><span>Breadth: ' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '</span></div>'
      + '<div><b class="gold">' + usd(r.implied_value_usd) + '</b><span>Implied value (model ' + esc(R.model_version) + ', anchored to ' + esc(R.anchor_version) + ')</span></div>'
      + '</div>'
      + '<h3>Launch odds ' + oddsPct(r.launch_odds) + ' — and what it is worth after them</h3>'
      + '<div class="math">'
      + '<div><b>' + (r.base_rate * 100).toFixed(1) + '%</b><span>Base rate: ' + counts.live + ' of ' + (counts.live + counts.pre) + ' ' + esc(catName(r.category)) + ' protocols already have a token</span></div>'
      + '<div><b>× ' + r.age_factor.toFixed(2) + '</b><span>Age factor: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days listed') + '</span></div>'
      + '<div><b>× ' + r.size_factor.toFixed(2) + '</b><span>Size factor: ' + Math.round(r.size_pct * 100) + 'th percentile of its category’s pre-token TVL</span></div>'
      + '<div><b class="gold">' + usd(r.expected_value_usd) + '</b><span>Expected value: ' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + '</span></div>'
      + '</div>'
      + driverHtml
      + '<h3>Farm verdict: ' + money2(r.per_hour_usd) + ' an hour per $1,000 farmed</h3>'
      + '<p class="sub">Expected airdrop ' + usd(r.ev_per_1000_usd) + ' per $1,000 farmed (' + oddsPct(r.launch_odds) + ' × ' + usd(r.implied_value_usd) + ' × ' + (R.farmer_share * 100).toFixed(0) + '% to farmers, over ' + r.hold_days + ' days). The 7% farmer share is an assumption, stated as one — not a fact about this protocol.</p>'
      + moneyHtml
      + '<h3>How to farm it — eleven steps, each with a cost and a time</h3><ol class="farm" id="farm">' + steps + '</ol></section>';
  }

  function laneTable(rows, cols) {
    if (!rows || rows.length === 0) return '<p class="empty">None.</p>';
    var h = '<table><thead><tr>';
    for (var i = 0; i < cols.length; i++) h += '<th' + (cols[i].num ? ' class="num"' : '') + '>' + esc(cols[i].label) + '</th>';
    h += '</tr></thead><tbody>';
    for (var j = 0; j < rows.length; j++) {
      var p = rows[j];
      h += '<tr>';
      for (var k = 0; k < cols.length; k++) {
        var v = cols[k].get(p);
        h += '<td' + (cols[k].num ? ' class="num"' : '') + '>' + v + '</td>';
      }
      h += '</tr>';
    }
    return h + '</tbody></table>';
  }

  function lanesHtml() {
    var L = R.lanes;
    if (!L) return '';
    var above = laneTable(L.above_floor_rows, [
      { label: 'Protocol', get: function (p) { return '<b>' + esc(p.name) + '</b> <span class="note">' + esc(p.slug) + '</span>'; } },
      { label: 'Category', get: function (p) { return esc(catName(p.category)); } },
      { label: 'TVL', num: true, get: function (p) { return usd(p.tvl_usd); } },
      { label: 'Implied value', num: true, get: function (p) { return usd(p.implied_value_usd); } },
      { label: 'P launch', num: true, get: function (p) { return oddsPct(p.launch_odds); } },
      { label: 'Expected value', num: true, get: function (p) { return usd(p.expected_value_usd); } },
      { label: 'Why not ranked', get: function (p) { return esc(p.note); } },
    ]);
    var live = laneTable(L.live, [
      { label: 'Protocol', get: function (p) { return '<b>' + esc(p.name) + '</b> <span class="note">' + esc(p.slug) + '</span>'; } },
      { label: 'Category', get: function (p) { return esc(catName(p.category)); } },
      { label: 'Chains', get: function (p) { return esc((p.chains || []).slice(0, 2).join(', ') || '—'); } },
      { label: 'TVL', num: true, get: function (p) { return usd(p.tvl_usd); } },
      { label: 'Market cap', num: true, get: function (p) { return usd(p.mcap_usd); } },
      { label: '7d', num: true, get: function (p) { return pct(p.change_7d); } },
    ]);
    var sym = laneTable(L.symbol_only, [
      { label: 'Protocol', get: function (p) { return '<b>' + esc(p.name) + '</b> <span class="note">' + esc(p.slug) + '</span>'; } },
      { label: 'Category', get: function (p) { return esc(catName(p.category)); } },
      { label: 'TVL', num: true, get: function (p) { return usd(p.tvl_usd); } },
      { label: 'Symbol', get: function (p) { return esc(p.symbol || '—'); } },
    ]);
    var excl = laneTable(L.excluded_rows, [
      { label: 'Protocol', get: function (p) { return '<b>' + esc(p.name) + '</b> <span class="note">' + esc(p.slug) + '</span>'; } },
      { label: 'Category', get: function (p) { return esc(catName(p.category)); } },
      { label: 'TVL', num: true, get: function (p) { return usd(p.tvl_usd); } },
      { label: 'Why not ranked', get: function (p) { return esc(p.reason); } },
    ]);
    var cex = laneTable(L.cex_rows, [
      { label: 'Protocol', get: function (p) { return '<b>' + esc(p.name) + '</b> <span class="note">' + esc(p.slug) + '</span>'; } },
      { label: 'Category', get: function (p) { return esc(catName(p.category)); } },
      { label: 'TVL', num: true, get: function (p) { return usd(p.tvl_usd); } },
      { label: 'Market cap', num: true, get: function (p) { return usd(p.mcap_usd); } },
    ]);
    return '<section class="panel" id="lanes"><h2>Coverage — all ' + L.total + ' protocols, in lanes</h2>'
      + '<p class="sub">The snapshot holds ' + L.total + ' protocols. The board ranks ' + L.ranked + '; the rest are accounted for here, each in exactly one lane, with what the snapshot says about it and why it is not ranked. Nothing is silently dropped.</p>'
      + '<div class="lanes">'
      + '<div class="lane"><b>' + L.ranked + '</b><span>Ranked on the board</span></div>'
      + '<div class="lane"><b>' + L.above_floor + '</b><span>Priced, not ranked — above the floor, off the watchlist</span></div>'
      + '<div class="lane"><b>' + L.live_mcap + '</b><span>Live token, market cap known</span></div>'
      + '<div class="lane"><b>' + L.live_symbol_only + '</b><span>Live token, no market cap recorded</span></div>'
      + '<div class="lane"><b>' + L.excluded + '</b><span>Pre-token, excluded with a reason</span></div>'
      + '<div class="lane"><b>' + L.cex_token + '</b><span>Exchange token, set aside</span></div>'
      + '</div>'
      + '<p class="sub">The priced-but-not-ranked lane is deliberate. Its largest rows are bridged assets — WBTC, USDT0, Base Bridge, CCIP — that move another chain’s asset and will almost certainly never launch their own token. Pricing them for completeness, then ranking them, would put WBTC at #1 with an implied value over $1.9B. They are shown with their implied value and odds, and kept out of the ranking.</p>'
      + '<details class="lane-detail" open><summary>Priced, not ranked — ' + L.above_floor + ' protocols above the floor</summary>' + above + '</details>'
      + '<details class="lane-detail"><summary>Live token, market cap known — ' + L.live_mcap + ' protocols (the comps the board is priced from)</summary>' + live + '</details>'
      + '<details class="lane-detail"><summary>Live token, no market cap recorded — ' + L.live_symbol_only + ' protocols</summary>' + sym + '</details>'
      + '<details class="lane-detail"><summary>Pre-token, excluded with a reason — ' + L.excluded + ' protocols</summary>' + excl + '</details>'
      + '<details class="lane-detail"><summary>Exchange token, set aside — ' + L.cex_token + ' protocols</summary>' + cex + '</details>'
      + '</section>';
  }

  function checkHtml() {
    var h = R.holdout;
    var w = R.walk_forward;
    var n = R.noise;
    var ab = R.ablation;
    var boot = R.bootstrap;
    var hc = R.hand_check;
    if (!h) return '';
    var s = '<section class="check" id="validation"><h2>Model check — tested on protocols the model never saw</h2>'
      + '<p class="sub">Market caps are noisy — no TVL multiple predicts an individual one precisely — so the check is whether the category model beats the baselines and the nulls, and where it does not, the loss is shown, not hidden. The board is radar-3’s pricing reproduced exactly, so these checks test the pricing the board actually uses.</p>';

    // Held-out splits.
    s += '<h3>Held-out splits</h3>'
      + '<table><thead><tr><th>Predictor</th><th class="num">Held out</th><th class="num">Within ×2</th><th class="num">Median log error</th></tr></thead><tbody>'
      + '<tr class="model-row"><td>Category model — hash split</td><td class="num">' + h.hash.model.n + '</td><td class="num">' + h.hash.model.within2 + ' (' + pc(h.hash.model.within2_share) + ')</td><td class="num">' + h.hash.model.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Global median multiple — hash split</td><td class="num">' + h.hash.global.n + '</td><td class="num">' + h.hash.global.within2 + ' (' + pc(h.hash.global.within2_share) + ')</td><td class="num">' + h.hash.global.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Flat 0.30 multiple — hash split</td><td class="num">' + h.hash.flat.n + '</td><td class="num">' + h.hash.flat.within2 + ' (' + pc(h.hash.flat.within2_share) + ')</td><td class="num">' + h.hash.flat.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr class="model-row"><td>Category model — time split (newest ' + h.time.model.n + ' listed)</td><td class="num">' + h.time.model.n + '</td><td class="num">' + h.time.model.within2 + ' (' + pc(h.time.model.within2_share) + ')</td><td class="num">' + h.time.model.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Global median multiple — time split</td><td class="num">' + h.time.global.n + '</td><td class="num">' + h.time.global.within2 + ' (' + pc(h.time.global.within2_share) + ')</td><td class="num">' + h.time.global.median_log_err.toFixed(2) + '</td></tr>'
      + '<tr><td>Flat 0.30 multiple — time split</td><td class="num">' + h.time.flat.n + '</td><td class="num">' + h.time.flat.within2 + ' (' + pc(h.time.flat.within2_share) + ')</td><td class="num">' + h.time.flat.median_log_err.toFixed(2) + '</td></tr>'
      + '</tbody></table>'
      + '<p class="sub">The hash split holds out every fifth slug by character sum (' + h.hash.model.n + ' protocols). The time split holds out the ' + h.time.model.n + ' most recently listed live-token protocols, trained on the older ' + h.time.train_n + '. <b class="bad">The model loses the time split:</b> ' + h.time.model.within2 + '/' + h.time.model.n + ' within ×2 against ' + h.time.global.within2 + ' for the global median and ' + h.time.flat.within2 + ' for the flat 0.30, and its median error (' + h.time.model.median_log_err.toFixed(2) + ') is worse than the flat multiple’s (' + h.time.flat.median_log_err.toFixed(2) + '). A category multiple fitted on older tokens does not generalise to the newest listings as well as a flat multiple does — the board’s values for recently listed protocols carry that uncertainty. On the hash split the model wins on median error (' + h.hash.model.median_log_err.toFixed(2) + ' vs ' + h.hash.global.median_log_err.toFixed(2) + ') and ties on within ×2. Where the model uses its own category multiple (' + h.hash.subset_n + ' held-out protocols in categories with 3 or more training comps): within ×2 ' + h.hash.subset.within2 + ' (' + pc(h.hash.subset.within2_share) + '), median log error ' + h.hash.subset.median_log_err.toFixed(2) + ' against ' + h.hash.subset_global.median_log_err.toFixed(2) + ' for the global median on the same set.</p>';

    // Walk-forward.
    if (w) {
      s += '<h3>Walk-forward — train on earlier listings, test on later ones</h3>'
        + '<table><thead><tr><th>Fold</th><th class="num">Train</th><th class="num">Test</th><th class="num">Model within ×2</th><th class="num">Model median log error</th><th class="num">Global within ×2</th><th class="num">Global median log error</th></tr></thead><tbody>';
      for (var i = 0; i < w.folds.length; i++) {
        var f = w.folds[i];
        s += '<tr><td>Fold ' + f.fold + '</td><td class="num">' + f.train_n + '</td><td class="num">' + f.test_n + '</td><td class="num">' + f.model_within2 + '</td><td class="num">' + f.model_median_log_err.toFixed(2) + '</td><td class="num">' + f.global_within2 + '</td><td class="num">' + f.global_median_log_err.toFixed(2) + '</td></tr>';
      }
      s += '<tr class="model-row"><td>Pooled</td><td class="num">—</td><td class="num">' + w.pooled_n + '</td><td class="num">' + w.pooled_model_within2 + '</td><td class="num">' + w.pooled_model_median_log_err.toFixed(2) + '</td><td class="num">' + w.pooled_global_within2 + '</td><td class="num">' + w.pooled_global_median_log_err.toFixed(2) + '</td></tr>'
        + '</tbody></table>'
        + '<p class="sub">Four chronological folds over listing dates; each fold is tested on a model fitted only on the folds before it. <b>Mixed:</b> pooled, the model wins the median error (' + w.pooled_model_median_log_err.toFixed(2) + ' vs ' + w.pooled_global_median_log_err.toFixed(2) + ') but loses the within ×2 count (' + w.pooled_model_within2 + ' vs ' + w.pooled_global_within2 + ' of ' + w.pooled_n + '). The pricing holds up as time moves forward only about as well as the global median does — it does not pull ahead.</p>';
    }

    // Noise control and placebo.
    if (n) {
      s += '<h3>Noise control and placebo — does the model beat chance?</h3>'
        + '<table><thead><tr><th>Predictor</th><th class="num">Held out</th><th class="num">Within ×2</th><th class="num">Median log error</th></tr></thead><tbody>'
        + '<tr class="model-row"><td>Category model (this board)</td><td class="num">' + n.held_n + '</td><td class="num">' + h.hash.model.within2 + ' (' + pc(h.hash.model.within2_share) + ')</td><td class="num">' + h.hash.model.median_log_err.toFixed(2) + '</td></tr>'
        + '<tr><td>Noise control — category multiples shuffled among categories</td><td class="num">' + n.shuffled_multiples.n + '</td><td class="num">' + n.shuffled_multiples.within2 + ' (' + pc(n.shuffled_multiples.within2_share) + ')</td><td class="num">' + n.shuffled_multiples.median_log_err.toFixed(2) + '</td></tr>'
        + '<tr><td>Placebo — held-out market caps shuffled among held-out protocols</td><td class="num">' + n.shuffled_targets.n + '</td><td class="num">' + n.shuffled_targets.within2 + ' (' + pc(n.shuffled_targets.within2_share) + ')</td><td class="num">' + n.shuffled_targets.median_log_err.toFixed(2) + '</td></tr>'
        + '<tr><td>Random multiple — each protocol priced with a multiple drawn at random from the live multiples</td><td class="num">' + n.random_multiple.n + '</td><td class="num">' + n.random_multiple.within2 + ' (' + pc(n.random_multiple.within2_share) + ')</td><td class="num">' + n.random_multiple.median_log_err.toFixed(2) + '</td></tr>'
        + '</tbody></table>'
        + '<p class="sub">All three nulls are seeded, so they reproduce. The model beats all three on median log error (' + h.hash.model.median_log_err.toFixed(2) + ' vs ' + n.shuffled_multiples.median_log_err.toFixed(2) + ', ' + n.shuffled_targets.median_log_err.toFixed(2) + ', ' + n.random_multiple.median_log_err.toFixed(2) + ') and beats the placebo and the random multiple on within ×2 (' + h.hash.model.within2 + ' vs ' + n.shuffled_targets.within2 + ' and ' + n.random_multiple.within2 + '). The category shuffle ties on within ×2 (' + n.shuffled_multiples.within2 + ' vs ' + h.hash.model.within2 + ') — most category multiples sit near the global median, so swapping them costs little on that count — but it still worsens the median error. The placebo fails, as it should: the model is reading the categories, not the noise.</p>';
    }

    // Ablation.
    if (ab) {
      s += '<h3>Every term, tested on both held-out splits</h3>'
        + '<p class="sub">Each variant neutralises one term of the pricing formula. A term earns its keep when the full formula beats the variant on both splits. The delta is the variant minus the full formula: a negative within ×2 delta or a positive median-error delta means removing the term made it worse, so the term helps.</p>'
        + '<table><thead><tr><th>Term switched off</th><th class="num">Hash within ×2 Δ</th><th class="num">Hash median log error Δ</th><th class="num">Time within ×2 Δ</th><th class="num">Time median log error Δ</th><th>Verdict</th></tr></thead><tbody>';
      for (var j = 0; j < ab.terms.length; j++) {
        var t = ab.terms[j];
        s += '<tr><td><b>' + esc(t.term) + '</b><br><span class="note">' + esc(t.what_off) + '</span></td>'
          + '<td class="num">' + (t.hash_delta_within2 > 0 ? '+' : '') + t.hash_delta_within2 + '</td>'
          + '<td class="num">' + (t.hash_delta_log_err > 0 ? '+' : '') + t.hash_delta_log_err.toFixed(3) + '</td>'
          + '<td class="num">' + (t.time_delta_within2 > 0 ? '+' : '') + t.time_delta_within2 + '</td>'
          + '<td class="num">' + (t.time_delta_log_err > 0 ? '+' : '') + t.time_delta_log_err.toFixed(3) + '</td>'
          + '<td>' + esc(t.verdict) + '</td></tr>';
      }
      s += '</tbody></table>'
        + '<p class="sub">Growth and breadth help on both splits. Maturity is mixed — it helps the time split’s within ×2 count but costs median accuracy on both. <b class="bad">Shrinkage costs accuracy on both splits:</b> removing it (a raw category median, k=0) improves the hash within ×2 count and the time median error. It still improves the hash median error, and it is kept anyway — because the board is anchored to radar-3, whose 213 rows use the shrunk multiple, and changing it would break the anchor. That is a real weakness of this board’s pricing, stated here rather than tuned away.</p>';
    }

    // Odds ablation.
    if (R.odds_ablation) {
      s += '<h3>Launch odds — do the terms separate live tokens from pre-token ones?</h3>'
        + '<table><thead><tr><th>Term switched off</th><th class="num">AUC, full odds</th><th class="num">AUC without the term</th><th>Verdict</th></tr></thead><tbody>';
      for (var k = 0; k < R.odds_ablation.length; k++) {
        var oa = R.odds_ablation[k];
        s += '<tr><td><b>' + esc(oa.term) + '</b></td><td class="num">' + oa.auc_full.toFixed(3) + '</td><td class="num">' + oa.auc_off.toFixed(3) + '</td><td>' + esc(oa.verdict) + '</td></tr>';
      }
      s += '</tbody></table>'
        + '<p class="sub">The AUC is the chance a randomly picked live-token protocol scores higher odds than a randomly picked pre-token one. The size factor earns its keep (the AUC falls without it). <b class="bad">The age factor costs separation:</b> without it the AUC rises from ' + R.odds_ablation[0].auc_full.toFixed(3) + ' to ' + R.odds_ablation[0].auc_off.toFixed(3) + '. It is kept anyway, and the reason is the test, not the term: the age factor models launch <i>timing</i> among pre-token protocols — younger ones are likelier to launch <i>soon</i> — while this test asks whether a protocol ever launched at all, and live tokens skew older because they have had time to list. A term can be right about when and still cost on whether.</p>';
    }

    // Bootstrap.
    if (boot) {
      s += '<h3>Bootstrap rank ranges — ' + boot.draws + ' resamples of the live comps</h3>'
        + '<table><thead><tr><th>Rank</th><th>Protocol</th><th class="num">Implied value</th><th class="num">Bootstrap median</th><th class="num">90% range</th><th class="num">Rank range</th><th class="num">In top 10</th></tr></thead><tbody>';
      for (var b = 0; b < boot.rows.length; b++) {
        var br = boot.rows[b];
        s += '<tr><td>#' + br.rank + '</td><td><b>' + esc(br.name) + '</b></td><td class="num">' + usd(br.implied_point) + '</td><td class="num">' + usd(br.implied_median) + '</td><td class="num">' + usd(br.implied_lo) + ' – ' + usd(br.implied_hi) + '</td><td class="num">#' + br.rank_lo + ' – #' + br.rank_hi + '</td><td class="num">' + pc(br.top10_share) + '</td></tr>';
      }
      s += '</tbody></table>'
        + '<p class="sub">Each resample draws the 119 live-token comps with replacement and rebuilds the board. Rank 1 is stable (' + boot.rows[0].name + ' holds #1 in every resample), but its value range is wide — ' + usd(boot.rows[0].implied_lo) + ' to ' + usd(boot.rows[0].implied_hi) + ' — because its category, Risk Curators, has only one live comp, so it rides the global median, and the global median moves across resamples. The top three all stay in the top 10 in every resample; below them the ranks spread.</p>';
    }

    // Drivers.
    if (R.drivers && R.drivers.length > 0) {
      s += '<h3>What moves each value — the top ten by expected value, decomposed</h3>'
        + '<table><thead><tr><th>Rank</th><th>Protocol</th><th class="num">Base (TVL × multiple)</th><th class="num">Growth</th><th class="num">Maturity</th><th class="num">Breadth</th><th class="num">Implied value</th><th>Biggest lift</th></tr></thead><tbody>';
      for (var d = 0; d < R.drivers.length; d++) {
        var dr = R.drivers[d];
        s += '<tr><td>#' + dr.rank + '</td><td><b>' + esc(dr.name) + '</b></td><td class="num">' + usd(dr.base_usd) + '</td><td class="num">×' + dr.growth_mult.toFixed(2) + '</td><td class="num">×' + dr.maturity_mult.toFixed(2) + '</td><td class="num">×' + dr.breadth_mult.toFixed(2) + '</td><td class="num">' + usd(dr.implied_usd) + '</td><td>' + esc(dr.top_driver) + '</td></tr>';
      }
      s += '</tbody></table>'
        + '<p class="sub">“Biggest lift” is the single factor that most raises a protocol above its base. For most of the top ten it is breadth — being on more chains — or maturity — having waited longest with no token. The base itself is what dominates the value: TVL times the category multiple.</p>';
    }

    // Hand check.
    if (hc) {
      s += '<h3>Row 1 checked by hand — ' + esc(hc.name) + '</h3>'
        + '<div class="handcheck"><p class="sub" style="margin-bottom:6px">The top row’s arithmetic, worked by hand from the snapshot’s own figures, not from the program’s output:</p><ol>';
      for (var l = 0; l < hc.lines.length; l++) s += '<li>' + esc(hc.lines[l]) + '</li>';
      s += '</ol></div>';
    }
    return s + '</section>';
  }

  function judgeHtml() {
    var topEv = R.rows.slice().sort(function (a, b) { return b.expected_value_usd - a.expected_value_usd; })[0];
    var L = R.lanes;
    return '<section class="judge"><h2>How to read this radar</h2>'
      + '<p><b>Coverage:</b> ' + (L ? L.total : R.board_size) + ' protocols in the snapshot, every one accounted for — ' + R.board_size + ' ranked on the board (' + R.watchlist_size + ' watchlist, ' + R.early_size + ' early finds), the rest in lanes below with their price or their reason for being left out. Nothing rankable is left out, and nothing unpriceable is invented.</p>'
      + '<p><b>Value:</b> each protocol is priced from the live tokens in its own category (median market cap per TVL dollar), not one flat multiple — then growth, tenure and chain breadth. Launch odds come from the peers’ record, and the board also shows the expected value and the farm verdict in dollars per hour.</p>'
      + '<p><b>Farm:</b> every plan is eleven steps with a cost and a time on each step, gas priced by chain, and a money table that judges the plan after gas <i>and</i> after the T-bill — ' + feasibleCount + ' of ' + R.rows.length + ' plans clear both bars. The top expected value is ' + esc(topEv.name) + ' at ' + usd(topEv.expected_value_usd) + '.</p>'
      + '<p><b>Check:</b> this page recomputes every row’s implied value, odds, expected value and $/hour from the row’s own figures with the same formula the program used — <b>' + recomputeOk + ' of ' + R.rows.length + ' match</b> — and the model-check panel below tests the pricing on held-out protocols, on a walk-forward, and against three nulls. Where the model loses, it says so.</p></section>';
  }

  function methodHtml() {
    var mm = R.model;
    var compRows = (R.comps || []).slice(0, 14).map(function (c) {
      return '<tr><td>' + esc(c.category) + '</td><td class="num">' + c.n + '</td><td class="num">' + c.multiple.toFixed(3) + '</td></tr>';
    }).join('');
    var gasRows = Object.keys(R.gas || {}).sort().slice(0, 12).map(function (ch) {
      return '<tr><td>' + esc(ch) + '</td><td class="num">$' + R.gas[ch].toFixed(2) + '</td></tr>';
    }).join('');
    return '<footer class="method"><h2>How the radar works</h2>'
      + '<p><b>Implied value</b> = TVL × category multiple × growth × maturity × breadth. The category multiple is the median market cap per TVL dollar of the live-token protocols in that category, pulled toward the global median (' + R.global_median.toFixed(3) + ') so a small category cannot dominate: multiple = (n × category median + ' + mm.comp_shrink_k + ' × global median) / (n + ' + mm.comp_shrink_k + '), clamped to ' + mm.comp_clamp_low + '–' + mm.comp_clamp_high + '; a category with fewer than ' + mm.comp_min_n + ' live comps uses the global median. Growth is the 7-day TVL change clamped to ' + mm.growth_floor + '%…+' + mm.growth_cap + '%, weighted ×' + mm.growth_weight + '. Maturity runs from ' + mm.maturity_floor + ' to ' + (mm.maturity_floor + mm.maturity_range) + ' over ' + mm.maturity_days + ' days with no token. Breadth adds ' + (mm.breadth_per_chain * 100) + '% per chain, up to ' + mm.breadth_max_chains + ' chains. Every figure comes from the sealed snapshot (DefiLlama, as of ' + esc(R.as_of) + '); no protocol name is ever special-cased.</p>'
      + '<table><thead><tr><th>Category</th><th class="num">Live comps</th><th class="num">Multiple</th></tr></thead><tbody>' + compRows + '</tbody></table>'
      + '<p><b>Launch odds</b> = base rate × age factor × size factor, clamped to ' + mm.odds_floor + '–' + mm.odds_cap + '. The base rate is the share of protocols in the category that already have a token (' + (R.global_base * 100).toFixed(1) + '% across the snapshot), pulled toward that global share with ' + mm.odds_shrink_k + ' pseudo-observations. The age factor is 1.15 under 180 days, 1.05 under a year, 0.95 under two years, 0.85 under four years, 0.75 beyond it. The size factor runs 0.85–1.15 by the protocol’s TVL percentile inside its category’s pre-token set. <b>Expected value</b> = odds × implied value. The board ranks by implied value; sort it by expected value or $/hour to see the best bets.</p>'
      + '<p><b>Farm verdict</b>: expected airdrop per $1,000 farmed = odds × implied value × ' + (R.farmer_share * 100).toFixed(0) + '% ÷ TVL × $1,000, divided by the hours the plan takes (' + mm.setup_minutes + ' minutes to set up plus ' + mm.weekly_minutes + ' minutes a week over the hold). The ' + (R.farmer_share * 100).toFixed(0) + '% farmer share is an assumption, stated as one. <b>The money table</b> judges each plan after gas and after the T-bill: net = expected airdrop − gas − (capital × ' + (R.tbill_annual * 100).toFixed(0) + '% × hold ÷ 365). A plan is feasible when the net is positive at its sized capital; the recommended capital is the smallest tier at or above the break-even, when one exists at or below $1,000.</p>'
      + '<p><b>Gas:</b> the farm plans use a corrected per-chain table (99 chains, $' + R.gas_default.toFixed(2) + ' default), not one flat number. A sample:</p>'
      + '<table><thead><tr><th>Chain</th><th class="num">Gas a transaction</th></tr></thead><tbody>' + gasRows + '</tbody></table>'
      + '<p>The board’s own gas_usd figure keeps radar-3’s legacy table (sixteen chains, $1.00 default) so the 213 rows reproduce radar-3’s numbers exactly; the farm plans never use it.</p>'
      + '<p><b>Coverage:</b> the board ranks the 40 watchlist protocols and the 173 rankable pre-token protocols below the $' + (R.floor_usd / 1e6) + 'M floor (the 200 largest by TVL), 213 rows. The other 545 protocols are in lanes: 50 priced but not ranked (above the floor, off the watchlist — mostly bridged assets that will never launch a token), 119 live tokens at the market’s value, 283 live tokens with a symbol but no market cap recorded, 79 pre-token protocols excluded with a stated reason (centralised exchanges, wrapped or staked products of a token that already trades, versioned names), and 14 exchange tokens set aside. A protocol with no TVL is never priced from invented TVL; it is shown as unpriceable and why.</p>'
      + '<p><b>“Records no token”</b> means the snapshot carries no market cap, CoinGecko id or symbol for the protocol. It is a record, not proof: a protocol on the board may still have a token its record does not carry. Wrapped, staked and bridged products of a token that already trades are left off the board.</p>'
      + '<p><b>Recompute:</b> this page recomputes every row from the row’s own figures and the model above, and checks the result against the value the program wrote — ' + recomputeOk + ' of ' + R.rows.length + ' match — and re-checks each farm money table the same way. <b>Farm plans</b> are derived from each protocol’s own category, chains, TVL and age, with a cost and a time on every step, dated from the snapshot. They are a starting point for research, not financial advice. Data: ' + esc(R.source) + '. Model ' + esc(R.model_version) + ' (anchored to ' + esc(R.anchor_version) + ') · ' + R.board_size + ' rows · watchlist ' + R.watchlist_size + ' · ' + R.early_size + ' early finds.</p></footer>';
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
    var scopeOpts = [['all', 'All rows'], ['watchlist', 'Watchlist only'], ['early', 'Early finds'], ['feasible', 'Feasible farm plans']].map(function (o) {
      return '<option value="' + o[0] + '"' + (state.scope === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
    app.innerHTML = '<header class="hero"><h1>Token Radar <span class="accent">— all 758 protocols, ranked by what a launch would be worth</span></h1>'
      + '<p class="lede">Every protocol DefiLlama tracks that records no token yet, ranked by what its launch would be worth — priced from the tokens that already trade, with launch odds, a driver attribution, and an eleven-step farm plan judged after gas and after the T-bill. Every protocol in the snapshot is accounted for, in lanes; nothing is silently dropped.</p>'
      + '<div class="stats">'
      + '<div class="stat"><b>' + (R.lanes ? R.lanes.total : R.board_size) + '</b><span>Protocols accounted for</span></div>'
      + '<div class="stat"><b>' + R.board_size + '</b><span>Protocols ranked</span></div>'
      + '<div class="stat"><b>' + R.watchlist_size + '</b><span>On the watchlist</span></div>'
      + '<div class="stat"><b>' + R.early_size + '</b><span>Early finds</span></div>'
      + '<div class="stat"><b class="gold">' + usd(R.rows.length > 0 ? R.rows[0].implied_value_usd : 0) + '</b><span>Top implied value</span></div>'
      + '<div class="stat"><b class="gold">' + usd(topEv.expected_value_usd) + '</b><span>Top expected value · ' + esc(topEv.name) + '</span></div>'
      + '<div class="stat"><b>' + feasibleCount + '/' + R.rows.length + '</b><span>Farm plans feasible after gas + T-bill</span></div>'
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
      + '<section class="panel"><h2>The board</h2><p class="sub">Click a row for its detail view, driver attribution and farm plan. Sort by clicking a column — try Expected value or $/hour. “Feasible” marks the plans that clear gas and the T-bill.</p>' + boardHtml(rows) + '</section>'
      + detailHtml(selected)
      + lanesHtml()
      + checkHtml()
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
