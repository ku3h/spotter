import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { fixture } from './helpers.ts';

/**
 * The real command, run end to end against a pretend internet: a local server that answers like Greenhouse and
 * Lever (with ETags and 304s where the real ones have them), whose jobs the tests change between checks.
 */

const BIN = join(import.meta.dirname, '..', 'bin', 'spotter.ts');
const run = promisify(execFile);

type Job = Record<string, unknown>;
const greenhouse = fixture('greenhouse.json') as { jobs: Job[] };
let greenhouseJobs: Job[] = [...greenhouse.jobs];
let greenhouseVersion = 1;

const server = createServer((req, res) => {
  const url = req.url ?? '';
  if (url === '/boards-api.greenhouse.io/v1/boards/examplelabs/jobs') {
    const etag = `"v${greenhouseVersion}"`;
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { etag });
      res.end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json', etag });
    res.end(JSON.stringify({ jobs: greenhouseJobs, meta: { total: greenhouseJobs.length } }));
    return;
  }
  if (url === '/api.lever.co/v0/postings/examplelabs?mode=json') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(fixture('lever.json')));
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end('{"error":"not found"}');
});

let dir = '';
let env: Record<string, string | undefined> = {};

async function spotter(...args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, [BIN, ...args], { env });
    return { code: 0, stdout, stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? -1, stdout: e.stdout ?? '', stderr: e.stderr ?? '' };
  }
}

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  dir = mkdtempSync(join(tmpdir(), 'spotter-cli-'));
  env = { ...process.env, SPOTTER_DB: join(dir, 'spotter.db'), SPOTTER_REWRITE_TO: `http://127.0.0.1:${address.port}`, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
});

after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('spotter, end to end', () => {
  it('adds boards from names and links, taking a first look at each', async () => {
    const { code, stdout } = await spotter('add', 'greenhouse:examplelabs', 'https://jobs.lever.co/examplelabs/3f9a2c1e-0000-4000-8000-000000000001');
    assert.equal(code, 0);
    assert.match(stdout, /Watching greenhouse:examplelabs \(Example Labs\): 3 open jobs\./);
    assert.match(stdout, /Watching lever:examplelabs: 3 open jobs\./);
  });

  it('refuses a board that does not exist, and forgets it', async () => {
    const { code, stderr } = await spotter('add', 'ashby:nosuch');
    assert.equal(code, 1);
    assert.match(stderr, /Ashby has no board called "nosuch"/);
    const { stdout } = await spotter('boards');
    assert.doesNotMatch(stdout, /nosuch/);
  });

  it('says so when nothing has changed', async () => {
    const { code, stdout } = await spotter('check');
    assert.equal(code, 0);
    assert.match(stdout, /greenhouse:examplelabs\s+no change {2}0 B/);
    assert.match(stdout, /lever:examplelabs\s+no change/);
    assert.match(stdout, /Checked 2 boards in .* · 0 with news · /);
  });

  it('reports a new job, with its details and link', async () => {
    greenhouseJobs = [
      ...greenhouseJobs.filter((job) => job.id !== 7100002),
      { ...greenhouse.jobs[0], id: 7100009, title: 'Platform Engineering Intern', absolute_url: 'https://job-boards.greenhouse.io/examplelabs/jobs/7100009' },
    ];
    greenhouseVersion++;
    const { stdout } = await spotter('check', 'greenhouse:examplelabs');
    assert.match(stdout, /greenhouse:examplelabs\s+\+1 new/);
    assert.match(stdout, /1 new job\n {2}Platform Engineering Intern\n {4}Example Labs · New York, NY · hybrid · Internship\n {4}https:\/\/job-boards\.greenhouse\.io\/examplelabs\/jobs\/7100009/);
  });

  it('closes a job once it has been gone for two checks in a row', async () => {
    const { stdout } = await spotter('check', 'greenhouse:examplelabs');
    assert.match(stdout, /greenhouse:examplelabs\s+-1 closed/);
  });

  it('lists jobs that match, marking ones that opened since the board was added', async () => {
    const { stdout } = await spotter('postings', 'intern');
    assert.match(stdout, /^NEW Platform Engineering Intern\s+just now\n {2}Example Labs · New York, NY · hybrid · Internship\n/);
    assert.match(stdout, /Software Engineer Intern \(Summer 2027\)\s+\w+ \d+\n {2}Examplelabs · Denver, CO \+1 · hybrid · Summer 2027 internship\n/);
    assert.doesNotMatch(stdout, /Account Executive/);

    const fresh = JSON.parse((await spotter('postings', '--new', '--json')).stdout) as { title: string; baseline: boolean }[];
    assert.deepEqual(fresh.map((p) => p.title), ['Platform Engineering Intern']);
  });

  it('narrows the list to internships, by term, kind of work and place', async () => {
    const titles = async (...args: string[]) => (JSON.parse((await spotter('postings', '--json', ...args)).stdout) as { title: string }[]).map((p) => p.title).sort();
    assert.deepEqual(await titles('--interns'), ['Platform Engineering Intern', 'Software Engineer Intern (Summer 2027)', 'Software Engineering Intern, Summer 2027']);
    assert.deepEqual(await titles('--interns', '--season', 'summer 2027'), ['Software Engineer Intern (Summer 2027)', 'Software Engineering Intern, Summer 2027']);
    assert.deepEqual(await titles('--season', 'fall'), []);
    assert.deepEqual(await titles('--where', 'colorado'), ['Software Engineer Intern (Summer 2027)']);
    assert.deepEqual(await titles('--where', 'Denver'), ['Software Engineer Intern (Summer 2027)']);
    assert.deepEqual(await titles('--where', 'UK'), ['Product Designer']);
    assert.deepEqual(await titles('--role', 'design'), ['Product Designer']);
    assert.deepEqual(await titles('--remote'), ['Account Executive']);

    const [job] = JSON.parse((await spotter('postings', '--json', '--where', 'Colorado')).stdout) as Record<string, unknown>[];
    assert.ok(job);
    assert.deepEqual(
      [job.internship, job.internshipWhy, job.season, job.seasonYear, job.seasonGuessed, job.role, job.remote, job.countries],
      [true, 'title: "intern"', 'summer', 2027, false, 'software', false, ['US']],
    );
  });

  it('shows each board and how it is doing', async () => {
    const list = JSON.parse((await spotter('boards', '--json')).stdout) as { token: string; ats: string; open: number; status: string }[];
    assert.deepEqual(
      list.map((b) => [b.ats, b.open, b.status]),
      [
        ['greenhouse', 3, 'ok'],
        ['lever', 3, 'ok'],
      ],
    );
    const { stdout } = await spotter('boards');
    assert.match(stdout, /^BOARD\s+COMPANY\s+OPEN\s+CHECKED\s+LAST NEWS\s+STATUS\n/);
  });

  it('explains mistakes in how it was called', async () => {
    const bad = await spotter('postings', '--since', 'yesterday');
    assert.equal(bad.code, 2);
    assert.match(bad.stderr, /--since needs an age like 30m, 12h or 7d, not "yesterday"/);
    const unknown = await spotter('check', 'workable:elsewhere');
    assert.equal(unknown.code, 2);
    assert.match(unknown.stderr, /you aren't watching workable:elsewhere/);
    const season = await spotter('postings', '--season', 'someday');
    assert.equal(season.code, 2);
    assert.match(season.stderr, /--season needs a season, a year or both, like summer, 2027 or "summer 2027", not "someday"/);
    const role = await spotter('postings', '--role', 'chef');
    assert.equal(role.code, 2);
    assert.match(role.stderr, /--role needs one of software, ml, data/);
  });

  it('reports only the new internships with --interns', async () => {
    greenhouseJobs = [
      ...greenhouseJobs,
      { ...greenhouse.jobs[0], id: 7100010, title: 'Staff Platform Engineer', absolute_url: 'https://job-boards.greenhouse.io/examplelabs/jobs/7100010' },
      { ...greenhouse.jobs[0], id: 7100011, title: 'Robotics Co-op (Fall 2027)', absolute_url: 'https://job-boards.greenhouse.io/examplelabs/jobs/7100011' },
    ];
    greenhouseVersion++;
    const { stdout } = await spotter('check', '--interns', 'greenhouse:examplelabs');
    assert.match(stdout, /greenhouse:examplelabs\s+\+2 new/);
    assert.match(stdout, /\n1 new internship\n {2}Robotics Co-op \(Fall 2027\)\n {4}Example Labs · New York, NY · hybrid · Fall 2027 internship\n/);
    assert.doesNotMatch(stdout, /Staff Platform Engineer/);
  });

  it('stops watching a board', async () => {
    const { stdout } = await spotter('remove', 'lever:examplelabs');
    assert.match(stdout, /Stopped watching lever:examplelabs\./);
    const list = JSON.parse((await spotter('boards', '--json')).stdout) as unknown[];
    assert.equal(list.length, 1);
  });
});
