// Token Radar dashboard: renders window.RADAR with no network and no fetch.
//
// The page is a board, a detail view for every protocol and a filter. The board ranks pre-token
// protocols by the implied value the radar-2 model states; the Live token table beside it shows the
// protocols whose token already trades, at the market's own value, never mixed into the ranking.

(function () {
  'use strict';
  var R = window.RADAR;
  var app = document.getElementById('app');
  app.setAttribute('aria-busy', 'false');
  if (!R || !Array.isArray(R.rows)) {
    app.innerHTML = '<p class="empty">No radar data. Rebuild the entry so data.js is written beside this page.</p>';
    return;
  }

  var state = { q: '', category: '', chain: '', scope: 'all', sort: 'implied', dir: -1, selected: null };
  var watchlist = new Set(R.rows.filter(function (r) { return r.on_watchlist; }).map(function (r) { return r.slug; }));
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
  function age(v) {
    if (v == null) return '—';
    if (v < 30) return v + 'd';
    if (v < 365) return Math.round(v / 30) + 'mo';
    return (v / 365).toFixed(1) + 'y';
  }
  function catName(c) { return c == null ? 'Uncategorised' : c; }

  var categories = Array.from(new Set(R.rows.map(function (r) { return catName(r.category); }))).sort();
  var chains = Array.from(new Set(R.rows.reduce(function (acc, r) { return acc.concat(r.chains || []); }, []))).sort();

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

  function boardHtml(rows) {
    if (rows.length === 0) return '<p class="empty">Nothing matches this filter. Clear the search or pick another category.</p>';
    var h = '<table class="board"><thead><tr>'
      + '<th data-sort="rank">#</th>'
      + '<th data-sort="name">Protocol</th>'
      + '<th>Category</th><th>Chains</th>'
      + '<th class="num" data-sort="tvl">TVL' + sortArrow('tvl') + '</th>'
      + '<th class="num" data-sort="growth">7d' + sortArrow('growth') + '</th>'
      + '<th class="num" data-sort="age">Age' + sortArrow('age') + '</th>'
      + '<th class="num" data-sort="implied">Implied value' + sortArrow('implied') + '</th>'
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
        + '<td class="num value">' + usd(r.implied_value_usd) + '</td>'
        + '</tr>';
    }
    return h + '</tbody></table>';
  }

  function detailHtml(r) {
    if (!r) return '';
    var m = R.model;
    var base = Math.round(r.tvl_usd * m.base_multiple);
    var steps = (r.farm_steps || []).map(function (s, i) {
      return '<li><b>Step ' + (i + 1) + '.</b> ' + esc(s) + '</li>';
    }).join('');
    return '<section class="detail" id="detail"><h2>' + esc(r.name) + ' <span class="tag' + (r.on_watchlist ? ' watch' : '') + '">' + (r.on_watchlist ? 'Watchlist' : 'Early find') + '</span></h2>'
      + '<p class="meta">Rank #' + r.rank + ' · ' + esc(catName(r.category)) + ' · ' + esc((r.chains || []).join(', ') || '—')
      + ' · TVL ' + usdFull(r.tvl_usd) + ' · 7d ' + (r.change_7d == null ? '—' : (r.change_7d > 0 ? '+' : '') + r.change_7d.toFixed(1) + '%')
      + ' · listed ' + esc(r.listed_at || 'unknown') + ' · records no token</p>'
      + '<h3>Why it is worth ' + usd(r.implied_value_usd) + '</h3>'
      + '<div class="math">'
      + '<div><b>' + usd(base) + '</b><span>Base: TVL × ' + m.base_multiple + '</span></div>'
      + '<div><b>× ' + r.growth_multiplier.toFixed(2) + '</b><span>Growth: 7d ' + (r.change_7d == null ? 'unreported' : r.change_7d.toFixed(1) + '%') + '</span></div>'
      + '<div><b>× ' + r.maturity_multiplier.toFixed(2) + '</b><span>Maturity: ' + (r.age_days == null ? 'age unknown' : r.age_days + ' days with no token') + '</span></div>'
      + '<div><b>× ' + r.breadth_multiplier.toFixed(2) + '</b><span>Breadth: ' + (r.chains || []).length + ' chain' + ((r.chains || []).length === 1 ? '' : 's') + '</span></div>'
      + '<div><b class="gold">' + usd(r.implied_value_usd) + '</b><span>Implied value (model ' + esc(R.model_version) + ')</span></div>'
      + '</div>'
      + '<h3>How to farm it</h3><ol class="farm">' + steps + '</ol></section>';
  }

  function liveHtml() {
    if (!R.live || R.live.length === 0) return '';
    var h = '<section class="panel live"><h2>Live token — already trading</h2>'
      + '<p class="sub">These protocols already have a token, so the board shows the market\u2019s own value, never a model\u2019s claim. They are set aside from the ranking.</p>'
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

  function methodHtml() {
    var m = R.model;
    return '<footer class="method"><h2>How the radar works</h2>'
      + '<p><b>Implied value</b> = TVL × ' + m.base_multiple + ' × growth × maturity × breadth. '
      + 'Growth is the 7-day TVL change clamped to ' + m.growth_floor + '%…+' + m.growth_cap + '%, weighted ×' + m.growth_weight + '. '
      + 'Maturity runs from ' + m.maturity_floor + ' to ' + (m.maturity_floor + m.maturity_range) + ' over ' + m.maturity_days + ' days with no token. '
      + 'Breadth adds ' + (m.breadth_per_chain * 100) + '% per chain, up to ' + m.breadth_max_chains + ' chains. '
      + 'Every figure comes from the sealed snapshot (DefiLlama, as of ' + esc(R.as_of) + '); no protocol name is ever special-cased.</p>'
      + '<p><b>“Records no token”</b> means the snapshot carries no market cap, CoinGecko id or symbol for the protocol. '
      + 'It is a record, not proof: a protocol on the board may still have a token its record does not carry. '
      + 'Wrapped, staked and bridged products of a token that already trades are left off the board.</p>'
      + '<p><b>Farm plans</b> are derived from each protocol\u2019s own category, chains, TVL and age, with a cost and a time on every step. '
      + 'They are a starting point for research, not financial advice. Data: ' + esc(R.source) + '. '
      + 'Model ' + esc(R.model_version) + ' · ' + R.board_size + ' rows · watchlist ' + R.watchlist_size + ' · ' + R.early_size + ' early finds.</p></footer>';
  }

  function render() {
    var rows = filtered();
    var selected = null;
    for (var i = 0; i < R.rows.length; i++) if (R.rows[i].slug === state.selected) selected = R.rows[i];
    var catOpts = '<option value="">All categories</option>' + categories.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.category === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var chainOpts = '<option value="">All chains</option>' + chains.map(function (c) {
      return '<option value="' + esc(c) + '"' + (state.chain === c ? ' selected' : '') + '>' + esc(c) + '</option>';
    }).join('');
    var scopeOpts = [['all', 'All rows'], ['watchlist', 'Watchlist only'], ['early', 'Early finds']].map(function (o) {
      return '<option value="' + o[0] + '"' + (state.scope === o[0] ? ' selected' : '') + '>' + o[1] + '</option>';
    }).join('');
    app.innerHTML = '<header class="hero"><h1>Token Radar <span class="accent">— the next launch, ranked</span></h1>'
      + '<p class="lede">Every protocol DefiLlama tracks that records no token yet, ranked by what its launch would be worth if its record stayed as it is — with the steps to farm each one.</p>'
      + '<div class="stats">'
      + '<div class="stat"><b>' + R.board_size + '</b><span>Protocols ranked</span></div>'
      + '<div class="stat"><b>' + R.watchlist_size + '</b><span>On the watchlist</span></div>'
      + '<div class="stat"><b>' + R.early_size + '</b><span>Early finds</span></div>'
      + '<div class="stat"><b class="gold">' + usd(R.rows.length > 0 ? R.rows[0].implied_value_usd : 0) + '</b><span>Top implied value</span></div>'
      + '<div class="stat"><b>' + esc(R.as_of) + '</b><span>Snapshot date</span></div>'
      + '</div></header>'
      + '<div class="controls">'
      + '<div class="field"><label for="q">Search</label><input id="q" type="search" placeholder="Protocol name or slug" value="' + esc(state.q) + '"></div>'
      + '<div class="field"><label for="cat">Category</label><select id="cat">' + catOpts + '</select></div>'
      + '<div class="field"><label for="chain">Chain</label><select id="chain">' + chainOpts + '</select></div>'
      + '<div class="field"><label for="scope">Scope</label><select id="scope">' + scopeOpts + '</select></div>'
      + '<div class="count">' + rows.length + ' of ' + R.rows.length + ' rows</div>'
      + '</div>'
      + '<section class="panel"><h2>The board</h2><p class="sub">Click a row for its detail view and farm plan. Sort by clicking a column.</p>' + boardHtml(rows) + '</section>'
      + detailHtml(selected)
      + liveHtml()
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
