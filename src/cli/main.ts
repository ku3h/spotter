import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { parseArgs, styleText } from 'node:util';
import { ADAPTERS, boardKey, displayName, parseBoard } from '../boards/index.ts';
import { checkBoards, type Checked } from '../check.ts';
import { createHttp, type Http } from '../net/http.ts';
import { normalise, parseRole, parseSeason, ROLES, termLabel, whereKeys, type Normalised, type Role } from '../normalise/index.ts';
import { Store, type Board, type StoredPosting } from '../store/store.ts';
import { printable } from '../text.ts';
import { ATS_NAMES, type BoardRef } from '../types.ts';
import { ago, columns, duration, fit, humanize, parseAge, places, plural, size } from './format.ts';

const OPTIONS = {
  db: { type: 'string' },
  name: { type: 'string' },
  interns: { type: 'boolean' },
  season: { type: 'string' },
  role: { type: 'string' },
  where: { type: 'string' },
  remote: { type: 'boolean' },
  new: { type: 'boolean' },
  since: { type: 'string' },
  board: { type: 'string' },
  closed: { type: 'boolean' },
  limit: { type: 'string' },
  json: { type: 'boolean' },
  help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean', short: 'v' },
} as const;

const HELP = `Spotter watches company job boards and tells you when a job you want opens.

Usage
  spotter add <board>...       Start watching boards (and take a first look)
  spotter remove <board>...    Stop watching boards, and forget their jobs
  spotter boards               The boards you watch, and how each is doing
  spotter check [board]...     Check boards now: all of them unless you name some
  spotter postings [words]     Open jobs, newest first, optionally matching words

A board is ats:name, like greenhouse:airbnb, or a link to the board or one of its jobs.
Spotter reads ${ATS_NAMES.join(', ')}.

Options
  --name <name>     add: what to call the company
  --interns         postings, check: only internships
  --season <term>   postings: only this term, like summer, 2027 or "summer 2027"
  --role <role>     postings: only this kind of work: ${ROLES.slice(0, 6).join(', ')},
                    ${ROLES.slice(6).join(', ')}
  --where <place>   postings: only jobs in this country, state or city (US, California, Toronto)
  --remote          postings: only jobs that offer remote work
  --new             postings: only jobs that opened after their board was added
  --since <age>     postings: only jobs first seen within 30m, 12h, 7d...
  --board <board>   postings: only this board's jobs
  --closed          postings: closed jobs too
  --limit <n>       postings: at most this many (default 50)
  --json            boards, postings: print JSON
  --db <file>       where Spotter keeps its data (default ~/.spotter/spotter.db, or $SPOTTER_DB)
  -h, --help        this help
  -v, --version     Spotter's version

Examples
  spotter add greenhouse:airbnb https://jobs.lever.co/palantir
  spotter check --interns
  spotter postings --interns --season "summer 2027" --where US --role software
`;

/** A mistake in how Spotter was called: reported with a hint, exit code 2. */
class UsageError extends Error {}

type Values = ReturnType<typeof parse>['values'];

function parse(argv: string[]) {
  return parseArgs({ args: argv, options: OPTIONS, allowPositionals: true, strict: true });
}

const out = (line = '') => process.stdout.write(`${line}\n`);
const paint = (format: Parameters<typeof styleText>[0], text: string) => styleText(format, text);

/** Runs the command line and returns the exit code. */
export async function main(argv: string[]): Promise<number> {
  let values: Values;
  let positionals: string[];
  try {
    ({ values, positionals } = parse(argv));
  } catch (err) {
    return usage(err instanceof Error ? err.message : String(err));
  }
  if (values.version) {
    out(version());
    return 0;
  }
  const [command, ...args] = positionals;
  if (values.help || !command || command === 'help') {
    process.stdout.write(HELP);
    return 0;
  }

  const store = new Store(values.db ?? process.env.SPOTTER_DB ?? join(homedir(), '.spotter', 'spotter.db'));
  try {
    switch (command) {
      case 'add':
        return await add(store, http(), args, values);
      case 'remove':
      case 'rm':
        return remove(store, args);
      case 'boards':
        return boards(store, values);
      case 'check':
        return await check(store, http(), args, values);
      case 'postings':
      case 'jobs':
        return postings(store, args, values);
      default:
        return usage(`there's no "${command}" command`);
    }
  } catch (err) {
    if (err instanceof UsageError) return usage(err.message);
    throw err;
  } finally {
    store.close();
  }
}

function http(): Http {
  // For tests: send every request to a local server instead, as http://host:port/<original host>/<path>.
  const local = process.env.SPOTTER_REWRITE_TO?.replace(/\/$/, '');
  return createHttp(local ? { rewrite: (url) => url.replace(/^https:\/\//, `${local}/`) } : {});
}

// Commands

async function add(store: Store, http: Http, args: string[], values: Values): Promise<number> {
  if (args.length === 0) throw new UsageError('add needs at least one board, like greenhouse:airbnb');
  if (values.name && args.length > 1) throw new UsageError('--name works with one board at a time');
  const refs = args.map(board);
  const fresh: Board[] = [];
  for (const ref of refs) {
    const { board: b, created } = store.addBoard(ref, values.name ?? null);
    if (created) fresh.push(b);
    else out(`Already watching ${label(b)}.`);
  }
  let failed = 0;
  for (const checked of await checkBoards(store, http, fresh)) {
    const b = checked.board;
    const adapter = ADAPTERS[b.ats];
    switch (checked.fetched.kind) {
      case 'missing':
        store.removeBoard(b);
        warn(`${adapter.label} has no board called "${b.token}". Check the name in the board's link.`);
        failed++;
        break;
      case 'error':
        out(`Watching ${label(b)}, but couldn't read it yet: ${printable(checked.fetched.error)}. "spotter check" will try again.`);
        break;
      default:
        out(`Watching ${label(b)}: ${plural(b.open, 'open job')}.`);
        if (b.open === 0 && b.ats === 'smartrecruiters') {
          warn(`SmartRecruiters answers every name, even ones that don't exist. If "${b.token}" should have jobs, check its spelling: it's case-sensitive.`);
        }
    }
  }
  return failed > 0 ? 1 : 0;
}

function remove(store: Store, args: string[]): number {
  if (args.length === 0) throw new UsageError('remove needs at least one board');
  let missing = 0;
  for (const ref of args.map(board)) {
    if (store.removeBoard(ref)) out(`Stopped watching ${boardKey(ref)}.`);
    else {
      warn(`You weren't watching ${boardKey(ref)}.`);
      missing++;
    }
  }
  return missing > 0 ? 1 : 0;
}

function boards(store: Store, values: Values): number {
  const all = store.boards();
  if (values.json) {
    out(JSON.stringify(all, null, 2));
    return 0;
  }
  if (all.length === 0) {
    out('No boards yet. Add one with: spotter add greenhouse:airbnb');
    return 0;
  }
  const now = Date.now();
  const rows = all.map((b) => [boardKey(b), printable(displayName(b.name, b.token)), String(b.open), ago(b.lastFetchedAt, now), ago(b.lastChangedAt, now), status(b)]);
  const [head, ...body] = columns([['BOARD', 'COMPANY', 'OPEN', 'CHECKED', 'LAST NEWS', 'STATUS'], ...rows]);
  out(paint('dim', head ?? ''));
  for (const line of body) out(line);
  return 0;
}

async function check(store: Store, http: Http, args: string[], values: Values): Promise<number> {
  const targets = args.length > 0 ? args.map((arg) => watched(store, arg)) : store.boards();
  if (targets.length === 0) {
    out('No boards yet. Add one with: spotter add greenhouse:airbnb');
    return 0;
  }
  const started = performance.now();
  const width = Math.max(...targets.map((b) => boardKey(b).length));
  const results = await checkBoards(store, http, targets, (c) => out(`${boardKey(c.board).padEnd(width + 2)}${outcome(c)}`));

  const now = new Date().toISOString();
  const opened = results
    .flatMap((c) =>
      c.firstLook || !c.diff
        ? []
        : [...c.diff.added, ...c.diff.reopened.map((r) => r.posting)].map((p) => ({ board: c.board, posting: p, read: normalise(p, now) })),
    )
    .filter((o) => !values.interns || o.read.internship);
  if (opened.length > 0) {
    out();
    out(paint('bold', `${plural(opened.length, values.interns ? 'new internship' : 'new job')}`));
    for (const { board: b, posting: p, read } of opened) {
      out(`  ${printable(p.title)}`);
      out(`    ${paint('dim', details(displayName(b.name, b.token), { ...p, ...read }))}`);
      out(`    ${paint('dim', printable(p.url))}`);
    }
  }

  const failed = results.filter((c) => c.fetched.kind === 'error' || c.fetched.kind === 'missing').length;
  const news = results.filter((c) => !c.firstLook && c.diff && c.diff.added.length + c.diff.reopened.length + c.diff.changed.length + c.diff.closed.length > 0).length;
  const bytes = results.reduce((sum, c) => sum + c.fetched.bytes, 0);
  const requests = results.reduce((sum, c) => sum + c.fetched.requests, 0);
  out();
  out(
    paint(
      'dim',
      [
        `Checked ${plural(results.length, 'board')} in ${duration(performance.now() - started)}`,
        `${news} with news`,
        ...(failed > 0 ? [`${failed} failed`] : []),
        `${size(bytes)} in ${plural(requests, 'request')}`,
      ].join(' · '),
    ),
  );
  return failed === results.length ? 1 : 0;
}

function postings(store: Store, args: string[], values: Values): number {
  const limit = values.limit === undefined ? 50 : Number(values.limit);
  if (!Number.isInteger(limit) || limit < 1) throw new UsageError(`--limit needs a whole number above 0, not "${values.limit}"`);
  let seenSince: string | undefined;
  if (values.since !== undefined) {
    const age = parseAge(values.since);
    if (age === null) throw new UsageError(`--since needs an age like 30m, 12h or 7d, not "${values.since}"`);
    seenSince = new Date(Date.now() - age).toISOString();
  }
  let season: ReturnType<typeof parseSeason> = null;
  if (values.season !== undefined) {
    season = parseSeason(values.season);
    if (!season) throw new UsageError(`--season needs a season, a year or both, like summer, 2027 or "summer 2027", not "${values.season}"`);
  }
  let role: Role | undefined;
  if (values.role !== undefined) {
    role = parseRole(values.role) ?? undefined;
    if (!role) throw new UsageError(`--role needs one of ${ROLES.join(', ')}, not "${values.role}"`);
  }
  if (values.where !== undefined && !values.where.trim()) throw new UsageError('--where needs a place, like US, California or "New York"');
  const rows = store.postings({
    board: values.board === undefined ? undefined : board(values.board),
    includeClosed: values.closed,
    freshOnly: values.new,
    seenSince,
    search: args.join(' '),
    internships: values.interns,
    season: season?.season,
    seasonYear: season?.year,
    role,
    where: values.where === undefined ? undefined : whereKeys(values.where),
    remote: values.remote,
    limit: limit + 1,
  });
  const shown = rows.slice(0, limit);
  if (values.json) {
    out(JSON.stringify(shown, null, 2));
    return 0;
  }
  if (shown.length === 0) {
    out(store.boards().length === 0 ? 'No boards yet. Add one with: spotter add greenhouse:airbnb' : 'No jobs match.');
    return 0;
  }
  const now = Date.now();
  const width = Math.max(40, Math.min(process.stdout.columns ?? 100, 120));
  shown.forEach((p, i) => {
    if (i > 0) out();
    const when = postedLabel(p, now);
    const badge = isNew(p, now) ? `${paint(['bold', 'green'], 'NEW')} ` : '';
    const title = fit(printable(p.title), width - when.length - (badge ? 6 : 2));
    out(`${badge}${paint('bold', title)}${' '.repeat(Math.max(2, width - title.length - when.length - (badge ? 4 : 0)))}${paint('dim', when)}`);
    out(`  ${details(p.company, p)}${p.closedAt ? paint('yellow', ` · closed ${ago(p.closedAt, now)}`) : ''}`);
    out(`  ${paint('dim', printable(p.url))}`);
  });
  if (rows.length > limit) {
    out();
    out(paint('dim', `More jobs match. Show more with --limit ${limit * 2}.`));
  }
  return 0;
}

// Helpers

function board(text: string): BoardRef {
  const ref = parseBoard(text);
  if (!ref) throw new UsageError(`"${text}" isn't a board Spotter can read. Use ats:name, like greenhouse:airbnb, or paste the board's link`);
  return ref;
}

function watched(store: Store, text: string): Board {
  const ref = board(text);
  const found = store.board(ref);
  if (!found) throw new UsageError(`you aren't watching ${boardKey(ref)}. Add it with: spotter add ${boardKey(ref)}`);
  return found;
}

function label(b: Board): string {
  return b.name ? `${boardKey(b)} (${printable(b.name)})` : boardKey(b);
}

function status(b: Board): string {
  switch (b.status) {
    case 'new':
      return 'not checked yet';
    case 'ok':
      return 'ok';
    case 'missing':
      return paint('yellow', 'no such board');
    case 'error':
      return paint('red', `failing: ${printable(b.error ?? 'unknown error')}`);
  }
}

function outcome(c: Checked): string {
  const cost = paint('dim', `${size(c.fetched.bytes)} · ${duration(c.fetched.ms)}`);
  switch (c.fetched.kind) {
    case 'error':
      return paint('red', `failed: ${printable(c.fetched.error)}`);
    case 'missing':
      return paint('yellow', 'no such board');
    case 'unchanged':
    case 'ok': {
      if (c.firstLook) return `first look: ${plural(c.board.open, 'open job')}  ${cost}`;
      // An unchanged board can still have news: a job that was missing last time is now closed.
      const d = c.diff;
      const parts = d
        ? [
            d.added.length && paint('green', `+${d.added.length} new`),
            d.reopened.length && paint('green', `+${d.reopened.length} reopened`),
            d.changed.length && `~${d.changed.length} changed`,
            d.closed.length && paint('yellow', `-${d.closed.length} closed`),
          ].filter((part): part is string => typeof part === 'string')
        : [];
      return `${parts.length ? parts.join('  ') : paint('dim', 'no change')}  ${cost}`;
    }
  }
}

type Described = Pick<StoredPosting, 'locations' | 'workplace' | 'employment'> & Pick<Normalised, 'internship' | 'season' | 'seasonYear' | 'seasonGuessed'>;

/**
 * The company, places and kind of job on one line. Everything printed that came from a board goes through
 * `printable`, so a database saved by an older Spotter, before text was cleaned as it was read, is safe too.
 */
function details(company: string, p: Described): string {
  return printable([company, places(p.locations), p.workplace, kind(p)].filter(Boolean).join(' · '));
}

/** "Summer 2027 internship", "Internship", or the board's own word for the job. */
function kind(p: Described): string | null {
  if (p.internship) {
    const term = termLabel({ season: p.season, year: p.seasonYear, guessed: p.seasonGuessed });
    return term ? `${term} internship` : 'Internship';
  }
  return p.employment ? humanize(p.employment) : null;
}

/** When the board says it was posted, or when Spotter first saw it. */
function postedLabel(p: StoredPosting, now: number): string {
  return ago(p.baseline ? (p.publishedAt ?? p.firstSeenAt) : p.firstSeenAt, now);
}

/** Opened after its board was added, within the last day. */
function isNew(p: StoredPosting, now: number): boolean {
  return !p.baseline && !p.closedAt && now - Date.parse(p.firstSeenAt) < 24 * 3600_000;
}

function warn(message: string): void {
  process.stderr.write(`${styleText('yellow', message, { stream: process.stderr })}\n`);
}

function usage(message: string): number {
  process.stderr.write(`spotter: ${message}\nRun "spotter help" to see what Spotter can do.\n`);
  return 2;
}

function version(): string {
  const pkg = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
  return `spotter ${pkg.version}`;
}
