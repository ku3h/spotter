import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import type { ListResult } from '../boards/adapter.ts';
import { displayName } from '../boards/index.ts';
import { normalise, RULES_VERSION, type Normalised, type Role, type Season } from '../normalise/index.ts';
import { diff, type Diff, type Known } from '../track/diff.ts';
import type { Ats, BoardRef, Posting, Workplace } from '../types.ts';
import { MIGRATIONS } from './schema.ts';

export type BoardStatus = 'new' | 'ok' | 'missing' | 'error';

export interface Board extends BoardRef {
  id: number;
  name: string | null;
  etag: string | null;
  addedAt: string;
  lastFetchedAt: string | null;
  lastOkAt: string | null;
  lastChangedAt: string | null;
  status: BoardStatus;
  error: string | null;
  /** Postings open right now. */
  open: number;
}

/** A posting as stored, with where it came from, Spotter's own times and what it read from it. */
export interface StoredPosting extends Posting, Normalised {
  board: BoardRef;
  /** The board's name, or one made from its token when it has none. */
  company: string;
  firstSeenAt: string;
  lastSeenAt: string;
  closedAt: string | null;
  /** Already open when its board was first fetched, so not news. */
  baseline: boolean;
}

/** What one attempt to fetch a board came to, with its cost. */
export type Fetched = (ListResult & { ms: number }) | { kind: 'error'; error: string; ms: number; bytes: number; requests: number };

export interface PostingQuery {
  /** Only this board's postings. */
  board?: BoardRef;
  /** Closed ones too. */
  includeClosed?: boolean;
  /** Only postings first seen at or after this time (ISO 8601). */
  seenSince?: string;
  /** Leave out postings that were already open when their board was added. */
  freshOnly?: boolean;
  /**
   * Words that must each appear in the title, company, department, team or locations: as whole words, or with a
   * common ending ("intern" finds Intern, Interns and Internship, but not International).
   */
  search?: string;
  /** Only internships. */
  internships?: boolean;
  /** Only this season, this year, or both. */
  season?: Season | null;
  seasonYear?: number | null;
  role?: Role;
  /** Only postings in one of these places, as keys from `whereKeys` ("c:us", "t:new york"). */
  where?: string[];
  /** Only postings that offer remote work. */
  remote?: boolean;
  limit?: number;
}

export interface EventRow {
  kind: 'new' | 'changed' | 'closed' | 'reopened';
  at: string;
  detail: Record<string, [unknown, unknown]> | null;
  posting: StoredPosting;
}

type Row = Record<string, unknown>;

/**
 * Everything Spotter remembers, in one SQLite file (Node's built-in `node:sqlite`, so nothing to install). Writes
 * for one fetch happen in one transaction: a crash never leaves a board half updated.
 */
export class Store {
  readonly db: DatabaseSync;
  #statements = new Map<string, StatementSync>();

  /** Opens (or creates) the database at `path`; `:memory:` for one that lives only as long as the process. */
  constructor(path: string) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    migrate(this.db);
    this.#renormalise();
  }

  close(): void {
    this.db.close();
  }

  transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  // Boards

  /** Adds a board, or finds it if it's already there. A name given here replaces the one the board reports. */
  addBoard(ref: BoardRef, name: string | null = null, at = new Date().toISOString()): { board: Board; created: boolean } {
    const existing = this.board(ref);
    if (existing) {
      if (name && name !== existing.name) this.#run('UPDATE boards SET name = $name WHERE id = $id', { name, id: existing.id });
      return { board: this.board(ref) ?? existing, created: false };
    }
    this.#run('INSERT INTO boards (ats, token, name, added_at) VALUES ($ats, $token, $name, $at)', { ats: ref.ats, token: ref.token, name, at });
    const board = this.board(ref);
    if (!board) throw new Error(`couldn't add ${ref.ats}:${ref.token}`);
    return { board, created: true };
  }

  /** Forgets a board and everything seen on it. */
  removeBoard(ref: BoardRef): boolean {
    return Number(this.#run('DELETE FROM boards WHERE ats = $ats AND token = $token', { ats: ref.ats, token: ref.token }).changes) > 0;
  }

  board(ref: BoardRef): Board | null {
    // Only the two keys: SQLite refuses parameters a statement doesn't use, and a Board carries many more.
    const row = this.#get(`${BOARD_SELECT} WHERE b.ats = $ats AND b.token = $token`, { ats: ref.ats, token: ref.token });
    return row ? toBoard(row) : null;
  }

  boards(): Board[] {
    return this.#all(`${BOARD_SELECT} ORDER BY lower(coalesce(b.name, b.token)), b.ats`).map(toBoard);
  }

  // Fetches

  /** What's known about each of a board's postings, by id. */
  known(boardId: number): Map<string, Known> {
    const rows = this.#all('SELECT * FROM postings WHERE board_id = $boardId', { boardId });
    return new Map(
      rows.map((row) => [
        String(row.posting_id),
        { posting: toPosting(row), closed: row.closed_at !== null, misses: Number(row.misses), firstSeenAt: String(row.first_seen_at) },
      ]),
    );
  }

  /**
   * Records a fetch of a board: works out what changed, updates its postings, writes events and the board's state,
   * and logs the fetch, all in one transaction. Returns what changed, or null when the fetch got no answer.
   */
  recordFetch(board: Board, fetched: Fetched, at = new Date().toISOString()): Diff | null {
    const known = this.known(board.id);
    let listed: Posting[] | null;
    switch (fetched.kind) {
      case 'ok':
        listed = fetched.listing.postings;
        break;
      case 'unchanged':
        // The board is exactly as it was at the last full answer: the postings listed then, and only those.
        listed = [...known.values()].filter((k) => !k.closed && k.misses === 0).map((k) => k.posting);
        break;
      case 'missing':
        listed = [];
        break;
      case 'error':
        listed = null;
        break;
    }
    const changes = listed ? diff(known, listed) : null;
    const firstLook = board.lastOkAt === null && fetched.kind === 'ok';

    this.transaction(() => {
      if (changes) {
        const boardId = board.id;
        if (fetched.kind === 'unchanged') {
          this.#run('UPDATE postings SET last_seen_at = $at WHERE board_id = $boardId AND closed_at IS NULL AND misses = 0', { at, boardId });
        } else {
          const seen = (id: string) => known.get(id)?.firstSeenAt ?? at;
          for (const posting of changes.added) this.#upsert(boardId, posting, at, firstLook, at);
          for (const { posting } of [...changes.reopened, ...changes.changed]) this.#upsert(boardId, posting, at, false, seen(posting.id));
          for (const posting of changes.same) this.#upsert(boardId, posting, at, false, seen(posting.id));
        }
        for (const { id, misses } of changes.missing) {
          this.#run('UPDATE postings SET misses = $misses, missing_since = coalesce(missing_since, $at) WHERE board_id = $boardId AND posting_id = $id', { misses, at, boardId, id });
        }
        for (const id of changes.closed) {
          this.#run('UPDATE postings SET misses = misses + 1, closed_at = coalesce(missing_since, $at) WHERE board_id = $boardId AND posting_id = $id', { at, boardId, id });
        }
        if (!firstLook) {
          for (const p of changes.added) this.#event(boardId, p.id, 'new', at, null);
          for (const { posting, fields } of changes.reopened) this.#event(boardId, posting.id, 'reopened', at, fields);
          for (const { posting, fields } of changes.changed) this.#event(boardId, posting.id, 'changed', at, fields);
        }
        for (const id of changes.closed) this.#event(boardId, id, 'closed', at, null);
      }

      // A first look fills the board in from nothing; that's the baseline, not news.
      const news = !firstLook && changes !== null && changes.added.length + changes.reopened.length + changes.changed.length + changes.closed.length > 0;
      const name = fetched.kind === 'ok' ? fetched.listing.company : null;
      this.#run(
        `UPDATE boards SET
           last_fetched_at = $at,
           last_ok_at = CASE WHEN $ok THEN $at ELSE last_ok_at END,
           last_changed_at = CASE WHEN $news THEN $at ELSE last_changed_at END,
           etag = CASE WHEN $replaceEtag THEN $etag ELSE etag END,
           name = coalesce(name, $name),
           status = $status,
           error = $error
         WHERE id = $id`,
        {
          id: board.id,
          at,
          ok: fetched.kind === 'ok' || fetched.kind === 'unchanged' ? 1 : 0,
          news: news ? 1 : 0,
          replaceEtag: fetched.kind === 'ok' || fetched.kind === 'missing' ? 1 : 0,
          etag: fetched.kind === 'ok' ? fetched.etag : null,
          name,
          status: fetched.kind === 'unchanged' ? 'ok' : fetched.kind,
          error: fetched.kind === 'error' ? fetched.error : null,
        },
      );
      this.#run(
        `INSERT INTO fetches (board_id, at, outcome, ms, bytes, requests, listed, added, changed, closed, error)
         VALUES ($boardId, $at, $outcome, $ms, $bytes, $requests, $listed, $added, $changed, $closed, $error)`,
        {
          boardId: board.id,
          at,
          outcome: fetched.kind,
          ms: Math.round(fetched.ms),
          bytes: fetched.bytes,
          requests: fetched.requests,
          listed: fetched.kind === 'ok' ? fetched.listing.postings.length : null,
          added: firstLook ? 0 : (changes?.added.length ?? 0),
          changed: changes?.changed.length ?? 0,
          closed: changes?.closed.length ?? 0,
          error: fetched.kind === 'error' ? fetched.error : null,
        },
      );
    });
    return changes;
  }

  // Reading

  postings(query: PostingQuery = {}): StoredPosting[] {
    const where: string[] = [];
    const params: Record<string, string | number> = {};
    if (!query.includeClosed) where.push('p.closed_at IS NULL');
    if (query.board) {
      where.push('b.ats = $ats AND b.token = $token');
      params.ats = query.board.ats;
      params.token = query.board.token;
    }
    if (query.seenSince) {
      where.push('p.first_seen_at >= $seenSince');
      params.seenSince = query.seenSince;
    }
    if (query.freshOnly) where.push('p.baseline = 0');
    if (query.internships) where.push('p.internship = 1');
    if (query.season) {
      where.push('p.season = $season');
      params.season = query.season;
    }
    if (query.seasonYear) {
      where.push('p.season_year = $seasonYear');
      params.seasonYear = query.seasonYear;
    }
    if (query.role) {
      where.push('p.role = $role');
      params.role = query.role;
    }
    if (query.remote) where.push('p.remote = 1');
    if (query.where?.length) {
      where.push(`(${query.where.map((_, i) => `p.place_keys LIKE $place${i} ESCAPE '\\'`).join(' OR ')})`);
      query.where.forEach((key, i) => (params[`place${i}`] = `%|${key.replace(/[\\%_]/g, (c) => `\\${c}`)}|%`));
    }
    const words = (query.search ?? '').split(/\s+/).filter(Boolean);
    words.forEach((word, i) => {
      const like = `$w${i}`;
      where.push(
        `(p.title LIKE ${like} ESCAPE '\\' OR coalesce(b.name, b.token) LIKE ${like} ESCAPE '\\' OR p.department LIKE ${like} ESCAPE '\\'` +
          ` OR p.team LIKE ${like} ESCAPE '\\' OR p.locations LIKE ${like} ESCAPE '\\')`,
      );
      params[`w${i}`] = `%${word.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    });
    const limit = Math.max(1, Math.floor(query.limit ?? Number.MAX_SAFE_INTEGER));
    // LIKE narrows the search cheaply; the word check after it is exact, so the limit has to wait for it.
    params.limit = words.length ? -1 : limit;
    const rows = this.#all(
      `${POSTING_SELECT} ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
       ORDER BY coalesce(p.published_at, p.first_seen_at) DESC, p.first_seen_at DESC LIMIT $limit`,
      params,
    );
    const postings = rows.map(toStoredPosting);
    if (!words.length) return postings;
    const patterns = words.map(wordPattern);
    return postings
      .filter((p) => {
        const text = [p.title, p.company, p.department, p.team, ...p.locations].filter(Boolean).join('\n');
        return patterns.every((pattern) => pattern.test(text));
      })
      .slice(0, limit);
  }

  /** What happened after boards' first fetches, newest first. */
  events(since = '', limit = 1000): EventRow[] {
    const rows = this.#all(
      `SELECT e.kind AS event_kind, e.at AS event_at, e.detail AS event_detail, p.*, b.ats, b.token, b.name
       FROM events e
       JOIN postings p ON p.board_id = e.board_id AND p.posting_id = e.posting_id
       JOIN boards b ON b.id = e.board_id
       WHERE e.at >= $since ORDER BY e.at DESC, e.id DESC LIMIT $limit`,
      { since, limit },
    );
    return rows.map((row) => ({
      kind: row.event_kind as EventRow['kind'],
      at: String(row.event_at),
      detail: row.event_detail ? (JSON.parse(String(row.event_detail)) as EventRow['detail']) : null,
      posting: toStoredPosting(row),
    }));
  }

  // Internals

  #upsert(boardId: number, p: Posting, at: string, baseline: boolean, firstSeenAt: string): void {
    this.#run(
      `INSERT INTO postings (board_id, posting_id, title, url, locations, workplace, department, team, employment, level, country,
                             published_at, updated_at, first_seen_at, last_seen_at, baseline, ${NORMALISED_COLUMNS})
       VALUES ($boardId, $id, $title, $url, $locations, $workplace, $department, $team, $employment, $level, $country,
               $publishedAt, $updatedAt, $at, $at, $baseline, ${NORMALISED_VALUES})
       ON CONFLICT (board_id, posting_id) DO UPDATE SET
         title = excluded.title, url = excluded.url, locations = excluded.locations, workplace = excluded.workplace,
         department = excluded.department, team = excluded.team, employment = excluded.employment, level = excluded.level,
         country = excluded.country, published_at = excluded.published_at, updated_at = excluded.updated_at,
         last_seen_at = excluded.last_seen_at, missing_since = NULL, misses = 0, closed_at = NULL,
         ${NORMALISED_UPDATE}`,
      {
        boardId,
        id: p.id,
        title: p.title,
        url: p.url,
        locations: JSON.stringify(p.locations),
        workplace: p.workplace,
        department: p.department,
        team: p.team,
        employment: p.employment,
        level: p.level,
        country: p.country,
        publishedAt: p.publishedAt,
        updatedAt: p.updatedAt,
        at,
        baseline: baseline ? 1 : 0,
        ...normalisedParams(p, firstSeenAt),
      },
    );
  }

  /** Reads again every posting read by older rules (or none, before there were any), in one transaction. */
  #renormalise(): void {
    const stale = this.#all('SELECT * FROM postings WHERE rules < $version', { version: RULES_VERSION });
    if (stale.length === 0) return;
    this.transaction(() => {
      for (const row of stale) {
        this.#run(
          `UPDATE postings SET ${NORMALISED_UPDATE.replace(/excluded\.(\w+)/g, (_, column: string) => `$${camel(column)}`)}
           WHERE board_id = $boardId AND posting_id = $id`,
          { boardId: Number(row.board_id), id: String(row.posting_id), ...normalisedParams(toPosting(row), String(row.first_seen_at)) },
        );
      }
    });
  }

  #event(boardId: number, postingId: string, kind: EventRow['kind'], at: string, detail: object | null): void {
    this.#run('INSERT INTO events (board_id, posting_id, kind, at, detail) VALUES ($boardId, $postingId, $kind, $at, $detail)', {
      boardId,
      postingId,
      kind,
      at,
      detail: detail ? JSON.stringify(detail) : null,
    });
  }

  #statement(sql: string): StatementSync {
    let statement = this.#statements.get(sql);
    if (!statement) {
      statement = this.db.prepare(sql);
      this.#statements.set(sql, statement);
    }
    return statement;
  }

  #run(sql: string, params: Record<string, string | number | null> = {}) {
    return this.#statement(sql).run(params);
  }

  #get(sql: string, params: Record<string, string | number | null> = {}): Row | undefined {
    return this.#statement(sql).get(params) as Row | undefined;
  }

  #all(sql: string, params: Record<string, string | number | null> = {}): Row[] {
    return this.#statement(sql).all(params) as Row[];
  }
}

const BOARD_SELECT = `
  SELECT b.*, (SELECT count(*) FROM postings p WHERE p.board_id = b.id AND p.closed_at IS NULL) AS open
  FROM boards b`;

const POSTING_SELECT = `
  SELECT p.*, b.ats, b.token, b.name FROM postings p JOIN boards b ON b.id = p.board_id`;

const NORMALISED = ['internship', 'internship_why', 'season', 'season_year', 'season_guessed', 'role', 'remote', 'countries', 'place_keys', 'rules'];
const camel = (column: string) => column.replace(/_(\w)/g, (_, c: string) => c.toUpperCase());
const NORMALISED_COLUMNS = NORMALISED.join(', ');
const NORMALISED_VALUES = NORMALISED.map((c) => `$${camel(c)}`).join(', ');
const NORMALISED_UPDATE = NORMALISED.map((c) => `${c} = excluded.${c}`).join(', ');

function normalisedParams(p: Posting, firstSeenAt: string): Record<string, string | number | null> {
  const n = normalise(p, firstSeenAt);
  return {
    internship: n.internship ? 1 : 0,
    internshipWhy: n.internshipWhy,
    season: n.season,
    seasonYear: n.seasonYear,
    seasonGuessed: n.seasonGuessed ? 1 : 0,
    role: n.role,
    remote: n.remote ? 1 : 0,
    countries: n.countries.join(' '),
    placeKeys: n.placeKeys.length ? `|${n.placeKeys.join('|')}|` : '',
    rules: RULES_VERSION,
  };
}

function migrate(db: DatabaseSync): void {
  const version = Number((db.prepare('PRAGMA user_version').get() as Row | undefined)?.user_version ?? 0);
  if (version > MIGRATIONS.length) {
    throw new Error(`This database was made by a newer Spotter (version ${version}); update Spotter to open it.`);
  }
  for (let next = version; next < MIGRATIONS.length; next++) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(MIGRATIONS[next] ?? '');
      db.exec(`PRAGMA user_version = ${next + 1}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}

/** A word on its own, or followed by a common ending: s, es, ing, ings, ship, ships. */
function wordPattern(word: string): RegExp {
  const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?:s|es|ings?|ships?)?(?![\\p{L}\\p{N}])`, 'iu');
}

const text = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));

function toBoard(row: Row): Board {
  return {
    id: Number(row.id),
    ats: row.ats as Ats,
    token: String(row.token),
    name: text(row.name),
    etag: text(row.etag),
    addedAt: String(row.added_at),
    lastFetchedAt: text(row.last_fetched_at),
    lastOkAt: text(row.last_ok_at),
    lastChangedAt: text(row.last_changed_at),
    status: row.status as BoardStatus,
    error: text(row.error),
    open: Number(row.open ?? 0),
  };
}

function toPosting(row: Row): Posting {
  return {
    id: String(row.posting_id),
    title: String(row.title),
    url: String(row.url),
    locations: JSON.parse(String(row.locations ?? '[]')) as string[],
    workplace: text(row.workplace) as Workplace | null,
    department: text(row.department),
    team: text(row.team),
    employment: text(row.employment),
    level: text(row.level),
    country: text(row.country),
    publishedAt: text(row.published_at),
    updatedAt: text(row.updated_at),
  };
}

function toStoredPosting(row: Row): StoredPosting {
  return {
    ...toPosting(row),
    board: { ats: row.ats as Ats, token: String(row.token) },
    company: displayName(text(row.name), String(row.token)),
    firstSeenAt: String(row.first_seen_at),
    lastSeenAt: String(row.last_seen_at),
    closedAt: text(row.closed_at),
    baseline: Number(row.baseline) === 1,
    internship: Number(row.internship) === 1,
    internshipWhy: text(row.internship_why),
    season: text(row.season) as Season | null,
    seasonYear: row.season_year === null || row.season_year === undefined ? null : Number(row.season_year),
    seasonGuessed: Number(row.season_guessed) === 1,
    role: (text(row.role) ?? 'other') as Role,
    remote: Number(row.remote) === 1,
    countries: String(row.countries ?? '').split(' ').filter(Boolean),
  };
}
