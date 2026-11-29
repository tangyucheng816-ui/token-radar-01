// Token Radar entry, radar-7 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input
// <file|dir>), scores every pre-token protocol with the radar-7 model in
// lib/model.ts — radar-3's category comps pricing, launch odds and expected
// value, extended to account for all 758 protocols in lanes, with a noise
// control, walk-forward validation, bootstrap rank ranges, an ablation of every
// term on both held-out splits, and eleven-step costed farm plans judged
// against a T-bill — writes the ranked board to /output/board.json, writes the
// dashboard's data beside the page as /output/data.js, copies this repository's
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json with
// the vendored make.fun library. The grader runs this program twice with no
// network and the two runs must write the same bytes, so nothing here reads
// the clock, the environment or the network.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadarData, dataScript, readSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the dossier's bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = readSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadarData(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const hash = radar.holdout.hash.model;
const time = radar.holdout.time.model;
const walk = radar.walk_forward;
const top = board[0]!;
const topEv = [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd)[0]!;
const feasible = board.filter((r) => r.farm_money.feasible).length;
const lanes = radar.lanes;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: lanes account for all ${lanes.total} protocols: ${lanes.ranked} ranked, ${lanes.above_floor} above the floor, ${lanes.live_mcap} live with a market cap, ${lanes.live_symbol_only} live symbol-only, ${lanes.excluded} excluded pre-token, ${lanes.cex_token} CEX with a token\n` +
    `token radar: model ${radar.model_version}, anchored to ${radar.anchor_version}, ${radar.comps.length} categories priced, global median ${radar.global_median}, global launch base ${radar.global_base}\n` +
    `token radar: hash split on ${hash.n} protocols: model ${hash.within2}/${hash.n} within x2, median log error ${hash.median_log_err.toFixed(2)} (global median ${radar.holdout.hash.global.within2}/${hash.n}, ${radar.holdout.hash.global.median_log_err.toFixed(2)})\n` +
    `token radar: time split on ${time.n} protocols: model ${time.within2}/${time.n} within x2, median log error ${time.median_log_err.toFixed(2)} (global median ${radar.holdout.time.global.within2}/${time.n}, ${radar.holdout.time.global.median_log_err.toFixed(2)})\n` +
    `token radar: walk-forward pooled on ${walk.pooled_n} protocols: model ${walk.pooled_model_within2}/${walk.pooled_n} within x2, median log error ${walk.pooled_model_median_log_err.toFixed(2)} (global median ${walk.pooled_global_within2}/${walk.pooled_n}, ${walk.pooled_global_median_log_err.toFixed(2)})\n` +
    `token radar: noise on ${radar.noise.held_n} protocols: shuffled multiples median log error ${radar.noise.shuffled_multiples.median_log_err.toFixed(2)}, placebo ${radar.noise.shuffled_targets.median_log_err.toFixed(2)}, random multiple ${radar.noise.random_multiple.median_log_err.toFixed(2)}\n` +
    `token radar: ${feasible}/${board.length} farm plans feasible after gas and the T-bill benchmark\n` +
    `token radar: top by implied value ${top.name} $${top.implied_value_usd.toLocaleString('en-US')} (odds ${top.launch_odds}, expected $${top.expected_value_usd.toLocaleString('en-US')}); top by expected value ${topEv.name} $${topEv.expected_value_usd.toLocaleString('en-US')}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
