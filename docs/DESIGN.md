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
 (boards)    (who's due)   (polite    (six job    (internship,   (new,       (SQLite)
                            HTTP)      systems)    term, role,    changed,       │
                                                   place)         closed)        ▼
                                                     matcher ─► notifier    CLI, dashboard,
                                                     (your profile) (Mac, phone) insights, export
```

| Part | What it does | Status |
|---|---|---|
| Fetcher (`src/net`) | One HTTP client: a token bucket per host, a cap on requests in flight, retries with jittered backoff, `Retry-After`, conditional requests, timeouts | Done |
| Adapters (`src/boards`) | Greenhouse, Lever, Ashby, SmartRecruiters, Workable, Recruitee → one `Posting` shape; board links pasted from a careers page are recognised | Done |
| Tracker (`src/track`) | Compares a fresh listing with what's stored: new, changed (which fields), unchanged, missing, closed after two misses in a row, reopened | Done |
| Store (`src/store`) | SQLite (Node's built-in `node:sqlite`): boards, postings with first/last seen, events, every fetch with its cost | Done |
| CLI (`bin/spotter.ts`) | Add and remove boards, check them, list boards and search postings, with JSON output for scripts | Done |
| Normaliser (`src/normalise`) | Is it an internship, for which term ("Summer 2027"), which of 13 kinds of work, and where (countries, states, cities, remote); stored with each posting and filterable from the CLI | Done |
| Classifier | A title classifier trained on boards that label their own jobs (Lever's "commitment", Ashby's "employment type"), for what the rules miss | Next |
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
  was added (a baseline posting is not news, and doesn't count toward "how fast was it caught"). Next to them,
  what the normaliser read (internship and why, term, kind of work, remote, countries, place keys) and the
  version of the rules that read it.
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

## Reading postings

Boards describe jobs in their own words, or not at all, so the normaliser reads every posting the same way and
stores the result with it:

- **Internship or not.** The title first: "intern", "internship", "co-op", "working student", "summer analyst"
  and the words for it in 14 other languages (Werkstudent, Praktikum, stagiaire, prácticas, estágio, gyakornok,
  staż, インターン and more), but not jobs *about* interns ("Internship Program Manager") or words that only look
  like one ("International", "Early Stage"). A season with its year ("Summer 2027") counts too, unless the job is
  for graduates. Then the board's own label, unless the title says the job is senior: a few boards label jobs
  "Internship" by mistake.
- **The term.** "Summer 2027", "2027 Summer", "Summer '27", "été 2027" and months ("ab März 2027") are read as
  written. A season with no year gets the next one after the job was posted, marked as a guess. Graduation dates
  ("Grad Year: Spring 2028") and the Spring framework are ignored.
- **The kind of work**, one of 13: software, AI & ML, data, hardware & embedded, security, quant & trading,
  product, design, research, IT, other engineering, business and other. A title usually names the job before its
  subject ("UX Designer - Generative AI"), so the rules read the part before the first comma or dash first, and
  the most specific rule wins. When the title says nothing about the work, the department decides.
- **Where.** Location strings are split into places and read from the right, so "Denver, CO" is in Colorado and
  "Bogotá, CO" is in Colombia. Remote work is noted with or without a place. Each posting gets keys for its
  countries, states and cities, which is what `--where` matches.

The rules are pure functions with a version number. When the number goes up, Spotter reads every stored posting
again the next time it opens the database.

### How well it reads

Measured on 23 December 2026 on 55 real boards across all six systems: 15,346 postings. `npm run evaluate` prints
the same measurements for your own database.

- **Internships.** 9,896 of the postings carry the board's own label, which makes an answer key for the title
  rules. Taking the labels as right, the title rules have 84.6% precision and 89.3% recall. Labels are wrong too,
  so I read all 251 disagreements one by one:
  - All 151 postings where only the title says internship are internships or student jobs labelled as something
    else. 147 name it in the title (Werkstudent, Praktikum, prácticas, intern), one is a co-op and three are
    student jobs.
  - Of the 100 where only the label says internship, 41 are one trading firm's titles that name only the job,
    24 carry a program's name instead, 15 are other programs, trainee and student roles, and 4 are internships
    whose titles don't say so. The other 16 look like full-time jobs labelled "Internship" by mistake. Five of
    those have senior titles, so Spotter overrules the label.
  - On the 5,450 postings with no label, the title rules find 148 internships, and all 148 are.

  Title and label together find 1,226 internships.
- **Terms.** Of those 1,226, 230 say when (a season, a year or both), and 45 more give a season whose year is
  worked out from when the job was posted. The rest don't say.
- **Kinds of work.** On 200 internships drawn at random after the last change to the rules, 170 are right, 18
  could fairly go either way (a quality job on a factory's data team, say, counted as engineering rather than
  data), and 12 are wrong. Six of the 12 share one cause: a title whose only job word is "engineer" counts as
  software. That suits tech companies but misreads industrial ones, where an engineer is more often mechanical
  or electrical. Two earlier samples were used to write the rules, so they don't count.
- **Places.** 95.4% of postings get a country. 205 more are remote with no country given, and 506 say nothing
  that can be placed ("Hybrid", "In-Office", "N/A").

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

## What a board can't do

A board is someone else's server, and Spotter prints what it sends in your terminal. So:

- **Nothing it sends acts on the terminal.** Control characters and direction overrides are dropped from every
  piece of text as it's read, and again as it's printed (a database saved by an older Spotter can still hold
  them). Printed as they are, `ESC [2J` clears the screen, `ESC ]52` writes to the clipboard in some terminals,
  `ESC ]8` shows a link as other text, and U+202E makes `txt.exe` read as `exe.txt`. An answer that isn't JSON is
  quoted in the error the same way.
- **Only links people can open.** A posting's link has to be http or https; one that isn't, like `javascript:`,
  drops the posting, as a missing link always has.
- **No answer bigger than 64 MB.** The body is read a piece at a time and given up on past the limit, after
  decompression, so a small gzip file that unpacks to gigabytes can't fill the memory. A `Content-Length` over the
  limit is refused before anything is read.
- **Board names can't steer requests.** Each system's names are checked against what it allows (letters, digits
  and a few marks) and escaped in the address, so a pasted link can't add a path, a query or another host.

## Testing

- Every adapter is a pure function from a response to postings, tested against hand-written fixtures in each
  system's real shape (no copied job text in the repo).
- The tracker and store are tested together on an in-memory database.
- The HTTP client is tested with a fake `fetch` and a fake clock (retries, backoff, `Retry-After`, 304, 404,
  rate limits) so the tests are instant and exact.
- The normaliser is tested with made-up titles and places in the shapes real boards use, and measured on real
  ones with `npm run evaluate` (see "How well it reads").
- The CLI is tested end to end against a local server that behaves like the job boards.
- Hostile input has its own tests. Every adapter reads its fixture with random values swapped for hostile ones
  (escape codes, script links, wrong types, 5,000-character strings) and must keep its text printable and its
  links openable, or fail only as a format change. Titles built to slow a regular expression must read in under
  half a second. Pasted board names must never send a request anywhere but the system's own API. Answers that
  never end, say up front they're too big, or unpack from a 32 KB gzip file to 32 MB must be cut off at the limit.
  And the real command, against a board whose titles, places and company name are full of escape codes, must
  print none of them. Run with a fixed seed, so a failure repeats; `SPOTTER_FUZZ=5000 npm test` runs longer.
- `SPOTTER_LIVE=1 npm test` also reads one real board per system, to catch a system changing its format.
