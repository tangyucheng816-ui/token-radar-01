// Token Radar entry, radar-5 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// scores every pre-token protocol with the radar-5 model in lib/model.ts — category comps
// pricing from the geometric mean of live ratios, launch odds and an expected value, an
// executable farm plan whose capital is set at or above break-even (or says plainly when
// no reasonable capital breaks even), a deep dive for the top protocols, and a stricter
// validation (a second, time-based held-out split plus a sensitivity run over the top 10)
// — writes the ranked board to /output/board.json, writes the dashboard's data beside the
// page as /output/data.js, copies this repository's dashboard/ and screenshots/ to
// /output, and writes /output/dossier.json with the vendored make.fun library. The grader
// runs this program twice with no network and the two runs must write the same bytes, so
// nothing here reads the clock, the environment or the network.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const entryDir = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps: the text cap shapes the dossier's bytes, the rest refuse. */
const DOSSIER_TEXT_CAP = 65_536;
const SHOT_LIMITS = { max: 4, max_bytes: 524_288 };
const SHOT_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback when the flag is absent. */
function flagValue(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputOpt = flagValue('input', '/input');
const snapshotPath = inputOpt.endsWith('.json') ? inputOpt : join(inputOpt, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`token radar: no snapshot at ${snapshotPath}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const outDir = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snap = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
const { board: boardRows, radar: dash } = buildRadar(snap);
const problem = boardIssue(boardRows, snap);
if (problem !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${problem}\n`);
  process.exit(1);
}

mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'board.json'), `${JSON.stringify({ rows: boardRows })}\n`);
writeFileSync(join(outDir, 'data.js'), dataScript(dash));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyDirFiles(from: string, to: string): string[] {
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

copyDirFiles(join(entryDir, 'dashboard'), join(outDir, 'dashboard'));
const shotNames = copyDirFiles(join(entryDir, 'screenshots'), join(outDir, 'screenshots'));
if (shotNames.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shotNames.length} image${shotNames.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shotNames) {
  if (!SHOT_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last, after the board, the data and the copied files are all
// in place: the scorer rebuilds it from this /output and compares bytes, so it must see
// the finished directory, not a half-written one.
writeFileSync(
  join(outDir, 'dossier.json'),
  buildDossier(outDir, { text_max_bytes: DOSSIER_TEXT_CAP, screenshots: SHOT_LIMITS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const check = dash.validation;
const timeSplit = check.time_split;
const sens = check.sensitivity;
const topByValue = boardRows[0]!;
const topByEv = [...boardRows].sort((a, b) => b.expected_value_usd - a.expected_value_usd)[0]!;
const feasibleCount = dash.rows.filter((r) => r.farm_plan.feasible).length;
process.stdout.write(
  `token radar: ${snap.protocols.length} protocols, ${snap.watchlist.length} on the watchlist, ${boardRows.length} rows scored (${dash.early_size} early, ${dash.live_size} live set aside)\n` +
    `token radar: model ${dash.model_version}, ${dash.comps.length} categories priced, global geometric mean ${dash.global_center.toFixed(3)}, global launch base ${dash.global_base}\n` +
    `token radar: held-out check on ${check.held_out_n} protocols: model ${check.within2}/${check.held_out_n} within x2, median log error ${check.median_log_err.toFixed(2)} (global median ${check.global_within2}/${check.held_out_n}, ${check.global_median_log_err.toFixed(2)}; flat 0.30 ${check.flat_within2}/${check.held_out_n}, ${check.flat_median_log_err.toFixed(2)})\n` +
    `token radar: time split (older half trains, newer half tested) on ${timeSplit.held_out_n} protocols: model ${timeSplit.within2}/${timeSplit.held_out_n} within x2, median log error ${timeSplit.median_log_err.toFixed(2)} (global median ${timeSplit.global_within2}/${timeSplit.held_out_n}, ${timeSplit.global_median_log_err.toFixed(2)}; flat 0.30 ${timeSplit.flat_within2}/${timeSplit.held_out_n}, ${timeSplit.flat_median_log_err.toFixed(2)})\n` +
    `token radar: sensitivity — top 10 survivors: multiples +20% ${sens.mult_up_stay}/10 and -20% ${sens.mult_down_stay}/10 (by implied value); odds +10pts ${sens.odds_up_stay}/10 and -10pts ${sens.odds_down_stay}/10 (by expected value)\n` +
    `token radar: farm plans net-positive at the named capital: ${feasibleCount}/${boardRows.length} (the rest say plainly that no reasonable capital breaks even)\n` +
    `token radar: ${dash.deep_dive_count} deep dives; top by implied value ${topByValue.name} $${topByValue.implied_value_usd.toLocaleString('en-US')} (odds ${topByValue.launch_odds}, expected $${topByValue.expected_value_usd.toLocaleString('en-US')}); top by expected value ${topByEv.name} $${topByEv.expected_value_usd.toLocaleString('en-US')}\n` +
    `token radar: wrote ${join(outDir, 'board.json')}, ${join(outDir, 'data.js')}, ${join(outDir, 'dashboard')}, ${join(outDir, 'screenshots')} (${shotNames.length} images) and ${join(outDir, 'dossier.json')}\n`,
);
