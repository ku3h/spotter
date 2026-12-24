#!/usr/bin/env node
/**
 * How well Spotter reads the postings in your own database: run it with `npm run evaluate`.
 *
 * Many boards label their jobs ("Internship", "Full-time"), so the labels are an answer key for the title rules,
 * the ones Spotter has to rely on when a board doesn't label. Labels are wrong too, so the numbers against them are
 * only a start: `--show` prints every job where the two disagree, to read one by one.
 *
 *   npm run evaluate                      uses ~/.spotter/spotter.db, or $SPOTTER_DB
 *   npm run evaluate -- --show other.db   another database, with the disagreements
 */
import { homedir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { plural } from '../src/cli/format.ts';
import { internship, labelSaysIntern, titleSaysIntern } from '../src/normalise/internship.ts';
import { RULES_VERSION } from '../src/normalise/index.ts';
import { where } from '../src/normalise/places.ts';
import { role, ROLES, type Role } from '../src/normalise/role.ts';
import { term } from '../src/normalise/season.ts';
import type { Workplace } from '../src/types.ts';

const { values, positionals } = parseArgs({ options: { show: { type: 'boolean' }, help: { type: 'boolean', short: 'h' } }, allowPositionals: true });
if (values.help) {
  console.log('Usage: npm run evaluate -- [--show] [database]');
  process.exit(0);
}
const path = positionals[0] ?? process.env.SPOTTER_DB ?? join(homedir(), '.spotter', 'spotter.db');

interface Row {
  ats: string;
  token: string;
  title: string;
  locations: string;
  workplace: string | null;
  country: string | null;
  department: string | null;
  team: string | null;
  employment: string | null;
  level: string | null;
  published_at: string | null;
  first_seen_at: string;
}

let rows: Row[];
try {
  const db = new DatabaseSync(path, { readOnly: true });
  rows = db
    .prepare(
      `SELECT b.ats, b.token, p.title, p.locations, p.workplace, p.country, p.department, p.team, p.employment, p.level,
              p.published_at, p.first_seen_at
       FROM postings p JOIN boards b ON b.id = p.board_id ORDER BY b.ats, b.token, p.title`,
    )
    .all() as unknown as Row[];
  db.close();
} catch (err) {
  console.error(`Couldn't read ${path}: ${(err as Error).message}`);
  process.exit(1);
}
if (rows.length === 0) {
  console.log(`${path} has no postings yet. Add some boards with spotter add, then run this again.`);
  process.exit(0);
}

const n = (x: number) => x.toLocaleString('en-US');
const pct = (part: number, whole: number) => (whole === 0 ? '-' : `${((100 * part) / whole).toFixed(1)}%`);
const line = (r: Row) => `${r.ats}:${r.token}  ${r.title}  [${[r.employment, r.level].filter(Boolean).join(' / ')}]`;

// Internships: title rules against labels, by system
interface Tally {
  labelled: number;
  both: number;
  titleOnly: number;
  labelOnly: number;
  neither: number;
}
const empty = (): Tally => ({ labelled: 0, both: 0, titleOnly: 0, labelOnly: 0, neither: 0 });
const bySystem = new Map<string, Tally>();
const all = empty();
const titleOnly: Row[] = [];
const labelOnly: Row[] = [];
let unlabelled = 0;
let unlabelledFlagged = 0;
for (const r of rows) {
  const byTitle = titleSaysIntern(r.title) !== null;
  if (r.employment === null && r.level === null) {
    unlabelled++;
    if (byTitle) unlabelledFlagged++;
    continue;
  }
  const byLabel = labelSaysIntern(r.employment, r.level) !== null;
  const tally = bySystem.get(r.ats) ?? empty();
  bySystem.set(r.ats, tally);
  for (const t of [tally, all]) {
    t.labelled++;
    if (byTitle && byLabel) t.both++;
    else if (byTitle) t.titleOnly++;
    else if (byLabel) t.labelOnly++;
    else t.neither++;
  }
  if (byTitle && !byLabel) titleOnly.push(r);
  if (byLabel && !byTitle) labelOnly.push(r);
}

const boards = new Set(rows.map((r) => `${r.ats}:${r.token}`)).size;
console.log(`Spotter's reading rules (version ${RULES_VERSION}) on ${plural(rows.length, 'posting')} from ${plural(boards, 'board')} in ${path}`);
console.log();
console.log('Internships: the title rules against the boards’ own labels');
const table = [
  ['system', 'labelled', 'both yes', 'title only', 'label only', 'both no'],
  ...[...bySystem.entries()].map(([ats, t]) => [ats, n(t.labelled), n(t.both), n(t.titleOnly), n(t.labelOnly), n(t.neither)]),
  ['all', n(all.labelled), n(all.both), n(all.titleOnly), n(all.labelOnly), n(all.neither)],
];
const widths = table[0]?.map((_, i) => Math.max(...table.map((row) => row[i]?.length ?? 0))) ?? [];
for (const row of table) console.log(`  ${row.map((cell, i) => (i === 0 ? cell.padEnd(widths[i] ?? 0) : cell.padStart(widths[i] ?? 0))).join('   ')}`);
if (all.labelled > 0) {
  console.log(`  Taking the labels as right: precision ${pct(all.both, all.both + all.titleOnly)}, recall ${pct(all.both, all.both + all.labelOnly)}.`);
  console.log(`  Labels are wrong too, so read the ${n(titleOnly.length + labelOnly.length)} disagreements${values.show ? ' below' : ' with --show'}.`);
}
if (unlabelled > 0) console.log(`  ${n(unlabelled)} postings have no label; the title rules call ${n(unlabelledFlagged)} of them internships.`);

// What else gets read: terms, places and roles
const verdicts = rows.map((r) => ({ r, intern: internship(r).internship }));
const interns = verdicts.filter((v) => v.intern).map((v) => v.r);
let written = 0;
let guessed = 0;
for (const r of interns) {
  const t = term([r.title, r.employment, r.level, r.department, r.team], r.published_at ?? r.first_seen_at, true);
  if (t.guessed) guessed++;
  else if (t.season || t.year) written++;
}
let withCountry = 0;
let remoteOnly = 0;
for (const r of rows) {
  const w = where(JSON.parse(r.locations) as string[], r.workplace as Workplace | null, r.country);
  if (w.countries.length > 0) withCountry++;
  else if (w.remote) remoteOnly++;
}
const roles = new Map<Role, number>(ROLES.map((k) => [k, 0]));
for (const r of interns) {
  const k = role(r.title, r.department, r.team);
  roles.set(k, (roles.get(k) ?? 0) + 1);
}
console.log();
console.log(`Internships, by title or label: ${n(interns.length)}`);
console.log(`  Term: ${n(written)} written, ${n(guessed)} with the year worked out from when it was posted, ${n(interns.length - written - guessed)} not given.`);
console.log(
  `  Kind of work: ${[...roles.entries()]
    .filter(([, count]) => count > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([k, count]) => `${k} ${n(count)}`)
    .join(', ')}`,
);
const nowhere = rows.length - withCountry - remoteOnly;
console.log();
console.log(
  `Places: ${pct(withCountry, rows.length)} of postings have a country (${n(withCountry)}); ${n(remoteOnly)} more ${remoteOnly === 1 ? 'is' : 'are'} remote with no country; ${n(nowhere)} ${nowhere === 1 ? 'says' : 'say'} nothing Spotter can place.`,
);

if (values.show) {
  console.log();
  console.log(`The title says internship, the label doesn't (${n(titleOnly.length)})`);
  for (const r of titleOnly) console.log(`  ${line(r)}`);
  console.log();
  console.log(`The label says internship, the title doesn't (${n(labelOnly.length)})`);
  for (const r of labelOnly) console.log(`  ${line(r)}`);
}
