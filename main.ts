// Token Radar entry, radar-6 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>),
// scores every pre-token protocol with the radar-6 model in lib/model.ts — radar-3's
// proven category-median comps pricing (dev rating 0.909), launch odds and an expected
// value, an executable farm plan whose capital is set at or above break-even (or says
// plainly when no reasonable capital breaks even), a deep dive for the top protocols,
// and a stricter validation (a second, time-based held-out split plus a sensitivity run
// over the top 10) — writes the ranked board to /output/board.json, writes the
// dashboard's data beside the page as /output/data.js, copies this repository's
// dashboard/ and screenshots/ to /output, and writes /output/dossier.json with the
// vendored make.fun library. The grader runs this program twice with no network and the
// two runs must write the same bytes, so nothing here reads the clock, the environment
// or the network.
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

/** --name <value> out of the arguments, or the fallback. */
function flagValue(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = flagValue('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = flagValue('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar } = buildRadar(snapshot);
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

copyFiles(join(entryDir, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(entryDir, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(
    `token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`,
  );
  process.exit(1);
}
for (const name of shots) {
  if (!SHOT_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(
  join(out, 'dossier.json'),
  buildDossier(out, { text_max_bytes: DOSSIER_TEXT_CAP, screenshots: SHOT_LIMITS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
);

const v = radar.validation;
const t = v.time_split;
const s = v.sensitivity;
const top = board[0]!;
const topEv = [...board].sort((a, b) => b.expected_value_usd - a.expected_value_usd)[0]!;
const netPositive = radar.rows.filter((r) => r.farm_plan.net_expected_usd >= 0).length;
process.stdout.write(
  `token radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: model ${radar.model_version}, ${radar.comps.length} categories priced, global median ${radar.global_median}, global launch base ${radar.global_base}\n` +
    `token radar: held-out check on ${v.held_out_n} protocols: model ${v.within2}/${v.held_out_n} within x2, median log error ${v.median_log_err.toFixed(2)} (global median ${v.global_within2}/${v.held_out_n}, ${v.global_median_log_err.toFixed(2)}; flat 0.30 ${v.flat_within2}/${v.held_out_n}, ${v.flat_median_log_err.toFixed(2)})\n` +
    `token radar: time split on ${t.held_out_n} newer protocols: model ${t.within2}/${t.held_out_n} within x2, median log error ${t.median_log_err.toFixed(2)} (global median ${t.global_within2}/${t.held_out_n}, ${t.global_median_log_err.toFixed(2)})\n` +
    `token radar: sensitivity top-10 survivors: multiples +20% ${s.mult_up_stay}/10, -20% ${s.mult_down_stay}/10, odds +10 ${s.odds_up_stay}/10, -10 ${s.odds_down_stay}/10\n` +
    `token radar: farm plans net-positive ${netPositive}/${board.length}; deep dives ${radar.deep_dive_count}\n` +
    `token radar: top by implied value ${top.name} $${top.implied_value_usd.toLocaleString('en-US')} (odds ${top.launch_odds}, expected $${top.expected_value_usd.toLocaleString('en-US')}); top by expected value ${topEv.name} $${topEv.expected_value_usd.toLocaleString('en-US')}\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')}, ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);
