import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { checkBoard } from '../../src/check.ts';
import { RULES_VERSION } from '../../src/normalise/index.ts';
import { MIGRATIONS } from '../../src/store/schema.ts';
import { Store, type Board, type Fetched } from '../../src/store/store.ts';
import type { BoardRef, Posting } from '../../src/types.ts';
import { fakeHttp, fixture, posting } from '../helpers.ts';

const REF: BoardRef = { ats: 'greenhouse', token: 'examplelabs' };

const ok = (postings: Posting[], etag: string | null = null, company: string | null = 'Example Labs'): Fetched => ({
  kind: 'ok',
  listing: { company, postings },
  etag,
  bytes: 100,
  requests: 1,
  ms: 12,
});
const unchanged: Fetched = { kind: 'unchanged', bytes: 0, requests: 1, ms: 5 };
const missing: Fetched = { kind: 'missing', bytes: 20, requests: 1, ms: 5 };
const failed: Fetched = { kind: 'error', error: 'HTTP 503', bytes: 0, requests: 4, ms: 900 };

/** A store with one board, and a way to feed it fetches at given times. */
function setup() {
  const store = new Store(':memory:');
  store.addBoard(REF, null, '2026-12-01T00:00:00.000Z');
  const board = (): Board => {
    const b = store.board(REF);
    assert.ok(b);
    return b;
  };
  const record = (fetched: Fetched, at: string) => store.recordFetch(board(), fetched, at);
  return { store, board, record };
}

describe('Store', () => {
  it('adds a board once, and lets a given name replace the reported one', () => {
    const store = new Store(':memory:');
    assert.equal(store.addBoard(REF).created, true);
    assert.equal(store.addBoard(REF).created, false);
    store.recordFetch(store.addBoard(REF).board, ok([]));
    assert.equal(store.board(REF)?.name, 'Example Labs');
    store.addBoard(REF, 'Example');
    assert.equal(store.board(REF)?.name, 'Example');
    assert.equal(store.boards().length, 1);
  });

  it('treats a board’s first listing as the baseline: stored, but not news', () => {
    const { store, board, record } = setup();
    const d = record(ok([posting('a'), posting('b')], '"v1"'), '2026-12-01T10:00:00.000Z');
    assert.equal(d?.added.length, 2);
    assert.deepEqual(store.events(), []);
    assert.equal(store.postings().every((p) => p.baseline), true);
    assert.equal(board().open, 2);
    assert.equal(board().etag, '"v1"');
    assert.equal(board().status, 'ok');
    assert.equal(board().lastChangedAt, null, 'a first look is not news');
  });

  it('records new, changed, closed and reopened postings as events', () => {
    const { store, record } = setup();
    record(ok([posting('a'), posting('b'), posting('c')]), '2026-12-01T10:00:00.000Z');
    record(ok([posting('a', { title: 'Renamed' }), posting('b'), posting('d')]), '2026-12-01T11:00:00.000Z');
    record(ok([posting('a', { title: 'Renamed' }), posting('b'), posting('d')]), '2026-12-01T12:00:00.000Z');
    record(ok([posting('a', { title: 'Renamed' }), posting('b'), posting('c'), posting('d')]), '2026-12-01T13:00:00.000Z');

    const events = store.events().map((e) => [e.at.slice(11, 13), e.kind, e.posting.id]);
    assert.deepEqual(events, [
      ['13', 'reopened', 'c'],
      ['12', 'closed', 'c'],
      ['11', 'changed', 'a'],
      ['11', 'new', 'd'],
    ]);
    assert.deepEqual(store.events().find((e) => e.kind === 'changed')?.detail, { title: ['Job a', 'Renamed'] });
  });

  it('dates a closing from when the posting first went missing', () => {
    const { store, record } = setup();
    record(ok([posting('a')]), '2026-12-01T10:00:00.000Z');
    record(ok([]), '2026-12-01T11:00:00.000Z');
    assert.equal(store.postings().length, 1, 'one absence leaves it open');
    record(ok([]), '2026-12-01T12:00:00.000Z');
    assert.equal(store.postings().length, 0);
    const [closed] = store.postings({ includeClosed: true });
    assert.equal(closed?.closedAt, '2026-12-01T11:00:00.000Z');
    assert.equal(closed?.lastSeenAt, '2026-12-01T10:00:00.000Z');
  });

  it('reads "unchanged" as the last listing again, so a missing posting still closes', () => {
    const { store, board, record } = setup();
    record(ok([posting('a'), posting('b')], '"v1"'), '2026-12-01T10:00:00.000Z');
    record(ok([posting('a')], '"v2"'), '2026-12-01T11:00:00.000Z');
    const d = record(unchanged, '2026-12-01T12:00:00.000Z');
    assert.deepEqual(d?.closed, ['b']);
    assert.equal(store.postings()[0]?.lastSeenAt, '2026-12-01T12:00:00.000Z');
    assert.equal(board().etag, '"v2"', 'an unchanged answer keeps the ETag');
  });

  it('leaves postings alone when a fetch fails, and says why on the board', () => {
    const { store, board, record } = setup();
    record(ok([posting('a')]), '2026-12-01T10:00:00.000Z');
    assert.equal(record(failed, '2026-12-01T11:00:00.000Z'), null);
    record(failed, '2026-12-01T12:00:00.000Z');
    assert.equal(store.postings().length, 1);
    assert.equal(board().status, 'error');
    assert.equal(board().error, 'HTTP 503');
    assert.equal(board().lastOkAt, '2026-12-01T10:00:00.000Z');
    record(ok([posting('a')]), '2026-12-01T13:00:00.000Z');
    assert.equal(board().status, 'ok');
    assert.equal(board().error, null);
  });

  it('closes postings on a board that has gone, after the usual grace', () => {
    const { store, board, record } = setup();
    record(ok([posting('a')], '"v1"'), '2026-12-01T10:00:00.000Z');
    record(missing, '2026-12-01T11:00:00.000Z');
    assert.equal(board().status, 'missing');
    assert.equal(board().etag, null);
    record(missing, '2026-12-01T12:00:00.000Z');
    assert.equal(store.postings().length, 0);
  });

  it('logs every fetch with its cost and findings', () => {
    const { store, record } = setup();
    record(ok([posting('a')]), '2026-12-01T10:00:00.000Z');
    record(ok([posting('a'), posting('b')]), '2026-12-01T11:00:00.000Z');
    record(failed, '2026-12-01T12:00:00.000Z');
    const rows = store.db.prepare('SELECT outcome, listed, added, ms, requests, error FROM fetches ORDER BY id').all();
    assert.deepEqual(
      rows.map((r) => ({ ...r })),
      [
        { outcome: 'ok', listed: 1, added: 0, ms: 12, requests: 1, error: null },
        { outcome: 'ok', listed: 2, added: 1, ms: 12, requests: 1, error: null },
        { outcome: 'error', listed: null, added: 0, ms: 900, requests: 4, error: 'HTTP 503' },
      ],
    );
  });

  it('finds postings by words, newest first, and can leave out the baseline', () => {
    const { store, record } = setup();
    const first = [
      posting('a', { title: 'Software Engineering Intern', publishedAt: '2026-11-01T00:00:00.000Z' }),
      posting('b', { title: 'Data Science Intern', locations: ['Remote (US)'], publishedAt: '2026-11-20T00:00:00.000Z' }),
      posting('c', { title: '100% Remote Recruiter', publishedAt: '2026-11-10T00:00:00.000Z' }),
    ];
    record(ok(first), '2026-12-01T10:00:00.000Z');
    record(ok([...first, posting('d', { title: 'Hardware Intern' })]), '2026-12-02T10:00:00.000Z');
    const titles = (q: Parameters<Store['postings']>[0]) => store.postings(q).map((p) => p.id);
    assert.deepEqual(titles({ search: 'intern' }), ['d', 'b', 'a']);
    assert.deepEqual(titles({ search: 'intern', limit: 1 }), ['d'], 'the limit applies after the word check');
    assert.deepEqual(titles({ search: 'intern remote' }), ['b']);
    assert.deepEqual(titles({ search: '100%' }), ['c']);
    assert.deepEqual(titles({ search: 'recruit' }), [], 'whole words only');
    assert.deepEqual(titles({ search: 'example labs data' }), ['b']);
    assert.deepEqual(titles({ freshOnly: true }), ['d']);
    assert.deepEqual(titles({ seenSince: '2026-12-02T00:00:00.000Z' }), ['d']);
    assert.deepEqual(titles({ limit: 2 }), ['d', 'b']);
  });

  it('forgets everything about a removed board', () => {
    const { store, record } = setup();
    record(ok([posting('a')]), '2026-12-01T10:00:00.000Z');
    assert.equal(store.removeBoard(REF), true);
    assert.equal(store.removeBoard(REF), false);
    assert.equal(store.db.prepare('SELECT count(*) AS n FROM postings').get()?.n, 0);
  });

  it('upgrades an older database and refuses one from a newer Spotter', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spotter-'));
    try {
      const path = join(dir, 'spotter.db');
      new Store(path).close();
      const raw = new DatabaseSync(path);
      assert.equal(raw.prepare('PRAGMA user_version').get()?.user_version, MIGRATIONS.length);
      raw.exec('PRAGMA user_version = 99');
      raw.close();
      assert.throws(() => new Store(path), /made by a newer Spotter/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('reads the postings in a database made before it read postings, and again whenever its rules change', () => {
    const dir = mkdtempSync(join(tmpdir(), 'spotter-'));
    try {
      const path = join(dir, 'spotter.db');
      const raw = new DatabaseSync(path);
      raw.exec(MIGRATIONS[0] ?? '');
      raw.exec('PRAGMA user_version = 1');
      raw.exec(`INSERT INTO boards (id, ats, token, added_at) VALUES (1, 'greenhouse', 'examplelabs', '2026-12-01T00:00:00.000Z')`);
      raw.exec(`INSERT INTO postings (board_id, posting_id, title, url, locations, first_seen_at, last_seen_at, baseline)
                VALUES (1, 'a', 'Robotics Co-op (Fall 2027)', 'https://example.test/a', '["Toronto, ON"]', '2026-12-01T00:00:00.000Z', '2026-12-01T00:00:00.000Z', 1)`);
      raw.close();

      const read = () => {
        const store = new Store(path);
        const [p] = store.postings();
        store.close();
        return p;
      };
      const p = read();
      assert.deepEqual(
        [p?.internship, p?.season, p?.seasonYear, p?.role, p?.countries],
        [true, 'fall', 2027, 'hardware', ['CA']],
      );

      // Pretend an older Spotter's rules filled this row in, and got it wrong.
      const db = new DatabaseSync(path);
      db.exec(`UPDATE postings SET internship = 0, season = NULL, role = 'other', rules = ${RULES_VERSION - 1}`);
      db.close();
      assert.equal(read()?.internship, true);
      const after = new DatabaseSync(path);
      assert.equal(after.prepare('SELECT rules FROM postings').get()?.rules, RULES_VERSION);
      after.close();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('stores what it reads from each posting, and filters by it', () => {
    const { store, record } = setup();
    record(
      ok([
        posting('a', { title: 'Software Engineer Intern, Summer 2027', locations: ['Denver, CO'] }),
        posting('b', { title: 'Product Designer', locations: ['London'], workplace: 'remote' }),
        posting('c', { title: 'Data Analyst', employment: 'Internship', locations: ['Toronto, ON', 'Remote - Canada'] }),
        posting('d', { title: 'Senior Data Engineer', locations: ['Austin, TX'], department: 'Data Platform' }),
      ]),
      '2026-12-01T10:00:00.000Z',
    );
    const a = store.postings({ internships: true, search: 'software' })[0];
    assert.deepEqual(
      [a?.internship, a?.internshipWhy, a?.season, a?.seasonYear, a?.seasonGuessed, a?.role, a?.remote, a?.countries],
      [true, 'title: "intern"', 'summer', 2027, false, 'software', false, ['US']],
    );
    const ids = (query: Parameters<Store['postings']>[0]) => store.postings(query).map((p) => p.id).sort();
    assert.deepEqual(ids({ internships: true }), ['a', 'c']);
    assert.deepEqual(ids({ season: 'summer' }), ['a']);
    assert.deepEqual(ids({ seasonYear: 2027 }), ['a']);
    assert.deepEqual(ids({ role: 'data' }), ['c', 'd']);
    assert.deepEqual(ids({ remote: true }), ['b', 'c']);
    assert.deepEqual(ids({ where: ['c:ca'] }), ['c']);
    assert.deepEqual(ids({ where: ['r:us-co', 't:austin'] }), ['a', 'd']);
    assert.deepEqual(ids({ where: ['c:us'], internships: true }), ['a']);
    assert.deepEqual(ids({ where: ['%'] }), [], 'a key is matched as written, not as a pattern');
    assert.deepEqual(ids({ where: ['c:u_'] }), []);
  });

  it('works out a guessed year from when it first saw the job, not from the latest check', () => {
    const { store, record } = setup();
    record(ok([posting('a', { title: 'Summer Intern' })]), '2026-12-01T10:00:00.000Z');
    // Seen again in June: still the summer of 2027, not 2028.
    record(ok([posting('a', { title: 'Summer Intern', team: 'Platform' })]), '2027-06-15T10:00:00.000Z');
    const [p] = store.postings();
    assert.deepEqual([p?.season, p?.seasonYear, p?.seasonGuessed, p?.team], ['summer', 2027, true, 'Platform']);
  });
});

describe('checkBoard', () => {
  const api = 'https://boards-api.greenhouse.io/v1/boards/examplelabs/jobs';

  it('fetches, records, and hands back the updated board', async () => {
    const store = new Store(':memory:');
    const { board } = store.addBoard(REF);
    const checked = await checkBoard(store, fakeHttp({ [api]: { body: fixture('greenhouse.json'), etag: '"v1"' } }), board);
    assert.equal(checked.firstLook, true);
    assert.equal(checked.board.open, 3);
    assert.equal(checked.board.name, 'Example Labs');
    assert.equal(checked.board.etag, '"v1"');
  });

  it('records a failure instead of throwing', async () => {
    const store = new Store(':memory:');
    const { board } = store.addBoard(REF);
    const http = fakeHttp({ [api]: { body: { error: 'not what we expected' } } });
    const checked = await checkBoard(store, http, board);
    assert.equal(checked.fetched.kind, 'error');
    assert.equal(checked.board.status, 'error');
    assert.match(checked.board.error ?? '', /changed format: expected a list of jobs/);
  });
});
