import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { promisify } from 'node:util';
import { Store } from '../src/store/store.ts';
import { posting } from './helpers.ts';

const SCRIPT = join(import.meta.dirname, '..', 'scripts', 'evaluate.ts');
const run = promisify(execFile);
let dir = '';
let db = '';

before(() => {
  dir = mkdtempSync(join(tmpdir(), 'spotter-evaluate-'));
  db = join(dir, 'spotter.db');
  const store = new Store(db);
  const { board } = store.addBoard({ ats: 'lever', token: 'examplelabs' }, null, '2026-12-01T00:00:00.000Z');
  store.recordFetch(
    board,
    {
      kind: 'ok',
      listing: {
        company: 'Example Labs',
        postings: [
          posting('1', { title: 'Robotics Intern', employment: 'Internship' }),
          posting('2', { title: 'Platform Engineer', employment: 'Full-time' }),
          posting('3', { title: 'Werkstudent Vertrieb', employment: 'Full-time' }),
          posting('4', { title: 'Analyst', employment: 'Internship', locations: ['Remote'] }),
          posting('5', { title: 'Design Intern, Summer 2027', locations: ['London'] }),
          posting('6', { title: 'Office Manager', locations: ['Hybrid'] }),
        ],
      },
      etag: null,
      bytes: 100,
      requests: 1,
      ms: 10,
    },
    '2026-12-01T10:00:00.000Z',
  );
  store.close();
});

after(() => rmSync(dir, { recursive: true, force: true }));

describe('npm run evaluate', () => {
  it('compares the title rules with the labels, and sums up what else it reads', async () => {
    const { stdout } = await run(process.execPath, [SCRIPT, db]);
    assert.match(stdout, /on 6 postings from 1 board in /);
    assert.match(stdout, /\n {2}lever +4 +1 +1 +1 +1\n {2}all +4 +1 +1 +1 +1\n/);
    assert.match(stdout, /precision 50\.0%, recall 50\.0%\./);
    assert.match(stdout, /2 postings have no label; the title rules call 1 of them internships\./);
    assert.match(stdout, /Internships, by title or label: 4\n {2}Term: 1 written, 0 with the year worked out from when it was posted, 3 not given\./);
    assert.match(stdout, /Places: 66\.7% of postings have a country \(4\); 1 more is remote with no country; 1 says nothing Spotter can place\./);
    assert.doesNotMatch(stdout, /Werkstudent Vertrieb/);
  });

  it('lists the disagreements with --show', async () => {
    const { stdout } = await run(process.execPath, [SCRIPT, '--show', db]);
    assert.match(stdout, /The title says internship, the label doesn't \(1\)\n {2}lever:examplelabs {2}Werkstudent Vertrieb {2}\[Full-time\]/);
    assert.match(stdout, /The label says internship, the title doesn't \(1\)\n {2}lever:examplelabs {2}Analyst {2}\[Internship\]/);
  });

  it('says so when it can’t read the database', async () => {
    await assert.rejects(run(process.execPath, [SCRIPT, join(dir, 'missing', 'nothing.db')]), (err: { code?: number; stderr?: string }) => {
      assert.equal(err.code, 1);
      assert.match(err.stderr ?? '', /Couldn't read /);
      return true;
    });
  });
});
