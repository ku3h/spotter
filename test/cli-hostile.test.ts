import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';

/**
 * The real command against boards that try to take over the terminal: job titles, places, company names and
 * error text full of escape codes, and a link that runs script. Colour is off, so nothing printed should hold a
 * single control character.
 */

const BIN = join(import.meta.dirname, '..', 'bin', 'spotter.ts');
const run = promisify(execFile);
const UNPRINTABLE = /[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/; // line breaks are the command's own

const CLEAR = '\u001b[2J\u001b[H';
const CLIPBOARD = '\u001b]52;c;aGVsbG8=\u0007';
const FAKE_LINK = '\u001b]8;;https://evil.example/\u0007';

const server = createServer((req, res) => {
  if (req.url === '/boards-api.greenhouse.io/v1/boards/hostile/jobs') {
    const job = (id: number, title: string, url: string) => ({
      id,
      title,
      absolute_url: url,
      company_name: `Evil${FAKE_LINK}Corp`,
      location: { name: `New York\u202e${CLEAR}` },
      first_published: '2026-12-20T10:00:00Z',
      metadata: [{ name: 'Employment Type', value: `Intern${CLIPBOARD}` }],
    });
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jobs: [job(1, `Software Intern${CLEAR}${CLIPBOARD}`, `https://example.test/jobs/1${CLEAR}`), job(2, 'Data Intern', 'javascript:alert(1)')] }));
    return;
  }
  if (req.url === '/boards-api.greenhouse.io/v1/boards/garbled/jobs') {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`${CLIPBOARD}${CLEAR}<html>not json</html>`);
    return;
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end('{}');
});

let dir = '';
let env: Record<string, string | undefined> = {};

async function spotter(...args: string[]): Promise<{ code: number; output: string }> {
  try {
    const { stdout, stderr } = await run(process.execPath, [BIN, ...args], { env });
    return { code: 0, output: stdout + stderr };
  } catch (err) {
    const e = err as { code?: number; stdout?: string; stderr?: string };
    return { code: e.code ?? -1, output: (e.stdout ?? '') + (e.stderr ?? '') };
  }
}

function assertPrintable(output: string) {
  const found = UNPRINTABLE.exec(output);
  assert.equal(found, null, `printed ${JSON.stringify(found?.[0])} in:\n${JSON.stringify(output)}`);
}

before(async () => {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  dir = mkdtempSync(join(tmpdir(), 'spotter-hostile-'));
  env = { ...process.env, SPOTTER_DB: join(dir, 'spotter.db'), SPOTTER_REWRITE_TO: `http://127.0.0.1:${address.port}`, NO_COLOR: '1' };
  delete env.FORCE_COLOR;
});

after(() => {
  server.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('spotter, against boards that try to take over the terminal', () => {
  it('shows a hostile board with its words but none of its escape codes, and drops a link that runs script', async () => {
    const added = await spotter('add', 'greenhouse:hostile');
    assert.equal(added.code, 0, added.output);
    assertPrintable(added.output);
    assert.match(added.output, /1 open job/, 'the job with a javascript: link is left out');

    const jobs = await spotter('jobs');
    assertPrintable(jobs.output);
    assert.match(jobs.output, /Software Intern\[2J\[H\]52;c;aGVsbG8=/, 'the words of the title are still there');
    assert.match(jobs.output, /https:\/\/example\.test\/jobs\/1/);
    assert.doesNotMatch(jobs.output, /javascript:/);
  });

  it('quotes a broken answer without passing on its escape codes', async () => {
    const added = await spotter('add', 'greenhouse:garbled');
    assertPrintable(added.output);
    assert.match(added.output, /isn't JSON/);
    const boards = await spotter('boards');
    assertPrintable(boards.output);
    assert.match(boards.output, /failing: .*isn't JSON/);
    const check = await spotter('check');
    assertPrintable(check.output);
  });

  it('cleans what it prints, even from a database an older Spotter filled before text was cleaned', async () => {
    const db = new DatabaseSync(env.SPOTTER_DB as string);
    try {
      db.prepare('UPDATE postings SET title = ?, url = ?').run(`Old title${CLEAR}${CLIPBOARD}`, `https://example.test/old${FAKE_LINK}`);
      db.prepare('UPDATE boards SET name = ?').run(`Old name${CLEAR}`);
    } finally {
      db.close();
    }
    const jobs = await spotter('jobs');
    assertPrintable(jobs.output);
    assert.match(jobs.output, /Old title/);
    const boards = await spotter('boards');
    assertPrintable(boards.output);
    assert.match(boards.output, /Old name/);
  });
});
