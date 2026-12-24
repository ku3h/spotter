/**
 * The database's shape, as a list of migrations. A database records how many it has had (`PRAGMA user_version`),
 * and opening it runs the rest, so a new Spotter can open an old database. Never edit a migration once released:
 * add another.
 */
export const MIGRATIONS: readonly string[] = [
  `
  -- One company's board on one hiring system.
  CREATE TABLE boards (
    id              INTEGER PRIMARY KEY,
    ats             TEXT NOT NULL,
    token           TEXT NOT NULL,
    -- Given when the board was added, or as the board reports itself.
    name            TEXT,
    -- From the last full answer, sent back so an unchanged board can answer "304 Not Modified".
    etag            TEXT,
    added_at        TEXT NOT NULL,
    last_fetched_at TEXT,
    -- The last fetch that got an answer (a full listing or "unchanged").
    last_ok_at      TEXT,
    -- The last fetch that found news: a job opened, changed, closed or reopened.
    last_changed_at TEXT,
    -- new: never fetched; ok; missing: the system says there's no such board; error: the last fetch failed.
    status          TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'ok', 'missing', 'error')),
    error           TEXT,
    UNIQUE (ats, token)
  );

  -- Every job ever seen on a board, open or closed.
  CREATE TABLE postings (
    board_id      INTEGER NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    -- The board's own id for the job.
    posting_id    TEXT NOT NULL,
    title         TEXT NOT NULL,
    url           TEXT NOT NULL,
    -- A JSON list of places, as the board writes them.
    locations     TEXT NOT NULL DEFAULT '[]',
    workplace     TEXT,
    department    TEXT,
    team          TEXT,
    employment    TEXT,
    level         TEXT,
    country       TEXT,
    -- The board's own times.
    published_at  TEXT,
    updated_at    TEXT,
    -- Spotter's times.
    first_seen_at TEXT NOT NULL,
    last_seen_at  TEXT NOT NULL,
    -- When it was first found missing, if it's missing now.
    missing_since TEXT,
    -- Fetches in a row it's been missing from.
    misses        INTEGER NOT NULL DEFAULT 0,
    -- Set once it's been missing long enough: the time it first went missing.
    closed_at     TEXT,
    -- 1 when it was already open on the board's first fetch: not news, and not counted in "how fast was it caught".
    baseline      INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (board_id, posting_id)
  ) WITHOUT ROWID;
  CREATE INDEX postings_by_time ON postings (closed_at, first_seen_at);

  -- Everything that happened to a posting after its board's first fetch.
  CREATE TABLE events (
    id         INTEGER PRIMARY KEY,
    board_id   INTEGER NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    posting_id TEXT NOT NULL,
    kind       TEXT NOT NULL CHECK (kind IN ('new', 'changed', 'closed', 'reopened')),
    at         TEXT NOT NULL,
    -- For "changed" and "reopened": a JSON object of field → [before, after].
    detail     TEXT
  );
  CREATE INDEX events_by_time ON events (at);

  -- Every fetch, with what it cost and what it found.
  CREATE TABLE fetches (
    id       INTEGER PRIMARY KEY,
    board_id INTEGER NOT NULL REFERENCES boards (id) ON DELETE CASCADE,
    at       TEXT NOT NULL,
    outcome  TEXT NOT NULL CHECK (outcome IN ('ok', 'unchanged', 'missing', 'error')),
    ms       INTEGER NOT NULL,
    bytes    INTEGER NOT NULL,
    requests INTEGER NOT NULL,
    -- How many jobs the board listed (null when the fetch got no listing).
    listed   INTEGER,
    added    INTEGER NOT NULL DEFAULT 0,
    changed  INTEGER NOT NULL DEFAULT 0,
    closed   INTEGER NOT NULL DEFAULT 0,
    error    TEXT
  );
  CREATE INDEX fetches_by_board ON fetches (board_id, at);
  `,
  `
  -- What Spotter reads from each posting (src/normalise), and which version of its rules did the reading: a newer
  -- Spotter reads old postings again when its rules change.
  ALTER TABLE postings ADD COLUMN internship     INTEGER NOT NULL DEFAULT 0;
  -- What made it one: the title's words or the board's label.
  ALTER TABLE postings ADD COLUMN internship_why TEXT;
  ALTER TABLE postings ADD COLUMN season         TEXT;
  ALTER TABLE postings ADD COLUMN season_year    INTEGER;
  -- 1 when the year wasn't written and was worked out from when the job was posted.
  ALTER TABLE postings ADD COLUMN season_guessed INTEGER NOT NULL DEFAULT 0;
  ALTER TABLE postings ADD COLUMN role           TEXT;
  ALTER TABLE postings ADD COLUMN remote         INTEGER NOT NULL DEFAULT 0;
  -- ISO country codes, separated by spaces: "US CA".
  ALTER TABLE postings ADD COLUMN countries      TEXT NOT NULL DEFAULT '';
  -- What --where matches, as |key|key|: "|c:us|r:us-ny|t:new york|".
  ALTER TABLE postings ADD COLUMN place_keys     TEXT NOT NULL DEFAULT '';
  ALTER TABLE postings ADD COLUMN rules          INTEGER NOT NULL DEFAULT 0;
  CREATE INDEX postings_internships ON postings (internship, closed_at);
  `,
];
