# Spotter: design

In racing, the spotter stands above the track, watches all of it, and radios the driver the moment something
changes. Spotter does that for internships: it watches the job boards of every company on your list and tells
you within minutes when one opens that you'd want.

## Why

Internships fill fast, and the people who apply in the first day or two get read first. Keeping up means
checking dozens of career pages every day, by hand. Job sites' email alerts arrive late and miss most of the
companies that matter.

Most tech companies don't build their own careers page from scratch: they host their jobs on one of a handful
of hiring systems, and those systems publish every open job as public JSON (it's how companies embed their job
lists on their own sites). So one program can watch thousands of companies through six adapters, cheaply and
politely, without scraping HTML or logging in to anything.

## Goals

- Catch a matching internship within minutes of it being posted, on any company you follow.
- Cost the job boards almost nothing: conditional requests, per-host rate limits, polling that adapts to how
  often each board actually changes.
- One posting format, whatever system a job came from; history kept forever (when each job opened, changed and
  closed), so the data can answer questions like "when do companies post summer internships?"
- Runs on one laptop with no services to sign up for. No dependencies beyond Node.

Not goals: applying for you, reading anything behind a login, or republishing job descriptions (the public
data Spotter shares is titles, companies, places, dates and links).

## Pipeline

```
 registry ─► scheduler ─► fetcher ─► adapter ─► normaliser ─► tracker ─► store
 (boards)    (who's due)   (polite    (six job    (role, level,  (new,       (SQLite)
                            HTTP)      systems)    season, place) changed,       │
                                                                  closed)        ▼
                                                     matcher ─► notifier    CLI, dashboard,
                                                     (your profile) (Mac, phone) insights, export
```

| Part | What it does | Status |
|---|---|---|
| Fetcher (`src/net`) | One HTTP client: a token bucket per host, a cap on requests in flight, retries with jittered backoff, `Retry-After`, conditional requests, timeouts | Planned |
| Adapters (`src/boards`) | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee → one `Posting` shape; board links pasted from a careers page are recognised | Planned |
| Tracker (`src/track`) | Compares a fresh listing with what's stored: new, changed (which fields), unchanged, missing, closed after two misses in a row, reopened | Planned |
| Store (`src/store`) | SQLite (Node's built-in `node:sqlite`): boards, postings with first/last seen, events, every fetch with its cost | Planned |
| CLI (`bin/spotter.ts`) | Add and remove boards, check them, list boards and search postings, with JSON output for scripts | Planned |
| Normaliser | Is it an internship, which season ("Summer 2027"), which kind of role, where (city, country, remote) | Planned |
| Classifier | A title classifier trained on boards that label their own jobs (Lever's "commitment", Ashby's "employment type"), applied to boards that don't | Planned |
| Scheduler | Adaptive polling per board, a priority queue by due time, failure backoff and a circuit breaker, a long-running daemon | Planned |
| Registry & discovery | Find which system a company uses and its board name, from its name or careers page, verified live | Planned |
| Matcher & notifier | Your profile (roles, seasons, places, companies, keywords) scores each new posting; instant alerts for strong matches, a digest for the rest | Planned |
| Dashboard | Live feed, search and filters, an application tracker, company history | Planned |
| Insights & export | When companies post, how long postings stay open, what's open now; a public JSON snapshot for the portfolio | Planned |

## What the six systems give you

Measured on 22 December 2026 with one real board each.

| System | List endpoint | Size of one list | "Nothing changed" answer | Useful fields |
|---|---|---|---|---|
| Greenhouse | `boards-api.greenhouse.io/v1/boards/{board}/jobs` | 152 KB for 196 jobs (2.8 MB with descriptions) | Yes: `ETag` → 304 | first published, updated, location, custom fields (often workplace type) |
| Ashby | `api.ashbyhq.com/posting-api/job-board/{board}` | 3.0 MB for 180 jobs (descriptions always included) | Yes: `ETag` → 304 | employment type (`Intern`), workplace type, published, all locations |
| Lever | `api.lever.co/v0/postings/{board}?mode=json` | 6.2 MB for 315 jobs | No | commitment (`Internship`), team, all locations, created; filterable by commitment |
| SmartRecruiters | `api.smartrecruiters.com/v1/companies/{board}/postings` | about 2 KB per job, 100 per page | No | released date, employment type, experience level (`internship`), country |
| Workable | `apply.workable.com/api/v1/widget/accounts/{board}` | 3.6 KB for 5 jobs | No | employment type, remote flag, published date |
| Recruitee | `{board}.recruitee.com/api/offers/` | 556 KB for 20 jobs | No | employment type code, remote/hybrid/on-site, published |

What this means for polling:

- Greenhouse and Ashby are nearly free to re-check: an unchanged board costs one request and no body.
- Lever is the expensive one: no 304, and a big company's full list is megabytes. Asking for only its
  internship commitments (learned from one full listing a day) cuts that by orders of magnitude.
- SmartRecruiters answers an unknown company with an empty list rather than a 404, so "this board exists" has
  to be proven another way (discovery checks the company name it returns).

## Data model

- `boards`: one per company board (`ats`, `token`, display name, last `ETag`, when it was last fetched and last
  changed).
- `postings`: one per job per board, keyed by the board's own id. The fields Spotter tracks (title, link,
  locations, workplace, department, team, employment type), the system's own dates, and Spotter's: first seen,
  last seen, closed, how many fetches in a row it's been missing, and whether it was already open when the board
  was added (a baseline posting is not news, and doesn't count toward "how fast was it caught").
- `events`: every new, changed (with the fields and their old values), closed and reopened posting, with when.
- `fetches`: every fetch: its outcome (a listing, unchanged, no such board, or an error), bytes, requests, time
  taken, how many jobs were listed, new, changed and closed, and the error if any. This is what the scheduler learns
  from, and what proves Spotter is cheap to run.

## Tracking changes

A board's listing is compared with the postings already stored for it:

- a posting never seen before is **new** (or **baseline** on a board's first fetch);
- one that was closed and is back is **reopened**;
- one whose tracked fields differ is **changed**, with the list of fields;
- one that's missing is only **closed** after two fetches in a row without it, because boards briefly drop jobs
  while they're being edited, and a false "closed" followed by a false "new" would mean a false alert.

All of a board's changes are written in one transaction.

## Being polite

- One `User-Agent`, no cookies, public endpoints only.
- A token bucket per host (default 2 requests a second, bursts of 4) however many boards share it, and at most
  8 requests in flight overall.
- Conditional requests wherever the system supports them.
- Retries only for timeouts, network errors, 429 and 5xx, with exponential backoff and full jitter, honouring
  `Retry-After`. A board asking to wait more than a minute is recorded as a failed fetch and left for later, rather
  than holding up everything else.
- An answer without the expected list of jobs is an error, never an empty board: read as empty, a format change
  would close every posting and then reopen them all once fixed. SmartRecruiters' pages are capped at 20,000 jobs
  and checked for repeats, for the same reason.

## Testing

- Every adapter is a pure function from a response to postings, tested against hand-written fixtures in each
  system's real shape (no copied job text in the repo).
- The tracker and store are tested together on an in-memory database.
- The HTTP client is tested with a fake `fetch` and a fake clock (retries, backoff, `Retry-After`, 304, 404,
  rate limits) so the tests are instant and exact.
- The CLI is tested end to end against a local server that behaves like the job boards.
- `SPOTTER_LIVE=1 npm test` also reads one real board per system, to catch a system changing its format.
