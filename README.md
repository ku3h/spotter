# Spotter

[![CI](https://github.com/ku3h/spotter/actions/workflows/ci.yml/badge.svg)](https://github.com/ku3h/spotter/actions/workflows/ci.yml)

Watches company job boards and tells you the moment an internship you want opens.

In racing, the spotter stands above the track and radios the driver the second something changes. Spotter does that for job hunting. Internships fill fast and the first applications get read first, but keeping up means checking dozens of careers pages by hand every day, and job-site alerts arrive late and miss most companies. Spotter checks them all for you in about a second and keeps a record of every job it has ever seen.

It doesn't scrape web pages. Most tech companies host their jobs on one of a handful of hiring systems, and each of those publishes every open job as public JSON (it's how companies put job lists on their own sites). Spotter reads that JSON directly: six systems cover thousands of companies, with no logins, no accounts and nothing to sign up for.

## What you get

- **Six hiring systems.** Greenhouse, Lever, Ashby, SmartRecruiters, Workable and Recruitee, all read into one shape. Add a board by name (`greenhouse:airbnb`) or paste any link from a careers page, even a link to one job.
- **Cheap to run, polite to the sites.** A rate limit per site, a cap on requests in flight, retries with jittered backoff that respect `Retry-After`, and conditional requests: an unchanged Greenhouse or Ashby board costs one request and zero bytes.
- **A full history.** Every job keeps when Spotter first saw it, what changed and when, when it closed and when it reopened. A job has to be missing twice in a row to count as closed, so a board hiccup never shows up as a false alert.
- **Careful with bad data.** If a system changes its format, Spotter reports an error instead of reading the board as empty (which would close every job on it).
- **Safe with what boards send.** Escape codes in a job title can't clear your screen or write to your clipboard, a `javascript:` link never gets through, and an answer that would fill the memory is cut off at 64 MB. Each has tests that attack it, listed in [the design doc](docs/DESIGN.md#what-a-board-cant-do).
- **Internships, read for you.** Spotter reads every job's title and labels: is it an internship (in English and 14 other languages), for which term, what kind of work (13 kinds, from software to business) and where. So `spotter postings --interns --season "summer 2027" --where US --role software` means what it says. How well it reads, measured on 15,346 real postings, is in [the design doc](docs/DESIGN.md#how-well-it-reads).
- **Search that means it.** `spotter postings intern` finds Intern, Interns and Internship, but not International.
- **No dependencies.** Plain Node.js, its built-in SQLite and nothing to install.

## Quick start

You need Node.js 24 or newer. Spotter is TypeScript, and Node runs it directly.

```bash
git clone https://github.com/ku3h/spotter.git
```

```bash
cd spotter
```

```bash
node bin/spotter.ts add greenhouse:airbnb https://jobs.lever.co/palantir ashby:ramp
```

```bash
node bin/spotter.ts check
```

```bash
node bin/spotter.ts postings --interns --where US
```

`add` takes a first look at each board. After that, `check` reports what's new, changed or closed since last time; until the scheduler lands, run it every few minutes from cron or launchd. Run `npm link` once if you'd like a `spotter` command. Everything is kept in one file, `~/.spotter/spotter.db` (set `SPOTTER_DB` or `--db` to put it somewhere else).

Here's a real `check` of six boards, one per system. Nothing had changed, so the two systems with conditional requests sent nothing at all:

```
ashby:ramp                  no change  0 B · 129 ms
greenhouse:airbnb           no change  0 B · 136 ms
workable:huggingface        no change  3.6 KB · 150 ms
smartrecruiters:ServiceNow  no change  2.2 KB · 288 ms
recruitee:bunq              no change  559 KB · 311 ms
lever:palantir              no change  6.2 MB · 915 ms

Checked 6 boards in 936 ms · 0 with news · 6.8 MB in 6 requests
```

## Commands

| Command | What it does |
|---|---|
| `spotter add <board>...` | Start watching boards and take a first look. `--name` sets what to call the company. |
| `spotter remove <board>...` | Stop watching boards and forget their jobs. |
| `spotter boards` | Each board you watch: open jobs, when it was checked, when it last had news, and whether it's healthy. |
| `spotter check [board]...` | Check boards now (all of them unless you name some) and list the new jobs. `--interns` lists only the new internships. |
| `spotter postings [words]` | Open jobs, newest first. Narrow them with `--interns`, `--season` (`summer`, `2027` or `"summer 2027"`), `--role` (software, ml, data, hardware, security, quant, product, design, research, it, engineering, business), `--where` (a country, state or province, or city) and `--remote`. Also `--new` for jobs that opened after their board was added, `--since 24h`, `--board`, `--closed` and `--limit`. |

`boards` and `postings` print JSON with `--json`, for scripts.

## How it works

```
 boards ─► fetcher ─► adapters ─► tracker ─► normaliser ─► SQLite
           (polite    (six        (new,       (internship,
            HTTP)      systems)    changed,    term, role,
                                   closed)     place)
```

1. **The fetcher** sends every request through a token bucket for its site and a shared cap on requests in flight. It retries only what retrying can fix (timeouts, network errors, 429 and 5xx), backs off with full jitter, and gives up early if a site asks it to wait more than a minute.
2. **An adapter per system** turns its JSON into one `Posting` shape: id, title, link, places, workplace (on site, hybrid or remote), department, team, the board's own words for the kind of job and its level, country, and dates. They're pure functions, each tested against a fixture in that system's real format.
3. **The tracker** compares the fresh listing with what's stored. A board's first listing is its baseline, which is stored but isn't news. After that it sorts jobs into new, changed (with which fields), the same, missing and closed.
4. **The normaliser** reads each posting as it's stored: internship or not (and why), the term, the kind of work, and its countries, states and cities, with remote work noted. These are pure, versioned rules: when they change, Spotter reads every stored posting again.
5. **The store** writes a fetch's postings, events, the board's state and a log line in one SQLite transaction, so a crash can't leave a board half updated. The fetch log records the cost of every check, which is what the scheduler will learn from.

The design, with what each system's API looks like and what that means for polling, is in [docs/DESIGN.md](docs/DESIGN.md).

## What's next

- **A classifier for what the rules miss.** The rules find internships that the title or the board's label names. A classifier trained on the boards that label their own jobs could also catch the ones only a program name gives away, and learn that an "engineer" at an industrial company is rarely a software engineer.
- **A scheduler** that runs all day and checks each board about as often as it actually changes, from every few minutes to a few hours, backing off from boards that fail.
- **Your profile and alerts:** the roles, seasons, places and companies you want, and a notification within minutes of a match.
- **Finding boards for you,** from a company's name or careers page.
- **A local dashboard** with a live feed, an application tracker and what the history shows, like when companies post their summer internships.

## Development

```bash
npm test
```

That runs the unit tests and an end-to-end run of the real command against a local server that answers like Greenhouse and Lever. GitHub Actions runs them on Node 24 and 26 for every push. `SPOTTER_LIVE=1 npm test` also reads one real board on each system, to catch a system changing its format. `npm run typecheck` checks the types, after `npm install` fetches TypeScript and Node's type definitions (the only dependencies, and only for development).

```bash
npm run evaluate
```

That measures how well Spotter reads the postings in your own database: its internship rules against the boards' own labels, system by system, and how many postings get a term, a kind of work and a country. Add `-- --show` to list every posting where the rules and the label disagree.

## License

MIT
