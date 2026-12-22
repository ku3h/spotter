import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ADAPTERS } from '../../src/boards/index.ts';
import { parse as ashby } from '../../src/boards/ashby.ts';
import { parse as greenhouse } from '../../src/boards/greenhouse.ts';
import { parse as lever } from '../../src/boards/lever.ts';
import { parse as recruitee } from '../../src/boards/recruitee.ts';
import { parse as smartrecruiters } from '../../src/boards/smartrecruiters.ts';
import { parse as workable } from '../../src/boards/workable.ts';
import { fakeHttp, fixture } from '../helpers.ts';

describe('greenhouse', () => {
  const { company, postings } = greenhouse(fixture('greenhouse.json'));

  it('reads the company and every job that has a title and a link', () => {
    assert.equal(company, 'Example Labs');
    assert.deepEqual(
      postings.map((p) => p.id),
      ['7100001', '7100002', '7100004'],
    );
  });

  it('maps a job onto the common shape', () => {
    assert.deepEqual(postings[0], {
      id: '7100001',
      title: 'Software Engineering Intern, Summer 2027',
      url: 'https://job-boards.greenhouse.io/examplelabs/jobs/7100001',
      locations: ['New York, NY'],
      workplace: 'hybrid',
      department: null,
      team: null,
      employment: null,
      level: null,
      country: null,
      publishedAt: '2026-12-15T15:00:00.000Z',
      updatedAt: '2026-12-18T14:15:02.000Z',
    });
  });

  it('tidies whitespace and survives missing custom fields', () => {
    assert.equal(postings[1]?.title, 'Senior Data Engineer');
    assert.equal(postings[1]?.workplace, null);
    assert.equal(postings[1]?.publishedAt, null);
  });

  it('reads employment type and level from custom fields, taking the first of a multi-select', () => {
    assert.equal(postings[2]?.employment, 'Contract');
    assert.equal(postings[2]?.level, 'Entry Level');
    assert.equal(postings[2]?.workplace, null);
  });

  it('refuses an answer with no list of jobs, rather than reading it as an empty board', () => {
    assert.throws(() => greenhouse(null), { name: 'FormatError', message: 'expected a list of jobs, got null' });
    assert.throws(() => greenhouse({ jobs: null }), { message: 'expected a list of jobs, got null' });
    assert.throws(() => greenhouse({ status: 500, error: 'oops' }), /got an object with status, error/);
    assert.deepEqual(greenhouse({ jobs: [] }), { company: null, postings: [] });
  });
});

describe('lever', () => {
  const { postings } = lever(fixture('lever.json'));

  it('keeps postings with an id, a title and a link', () => {
    assert.equal(postings.length, 3);
  });

  it('maps a posting onto the common shape', () => {
    assert.deepEqual(postings[0], {
      id: '3f9a2c1e-0000-4000-8000-000000000001',
      title: 'Software Engineer Intern (Summer 2027)',
      url: 'https://jobs.lever.co/examplelabs/3f9a2c1e-0000-4000-8000-000000000001',
      locations: ['Denver, CO', 'New York, NY'],
      workplace: 'hybrid',
      department: 'Engineering',
      team: 'Platform',
      employment: 'Internship',
      level: null,
      country: 'US',
      publishedAt: '2026-12-15T15:00:00.000Z',
      updatedAt: null,
    });
  });

  it('falls back to the single location, and capitalises the country', () => {
    assert.deepEqual(postings[1]?.locations, ['Remote']);
    assert.equal(postings[1]?.workplace, 'remote');
    assert.equal(postings[1]?.country, 'US');
  });

  it('treats unknown values as unknown', () => {
    assert.deepEqual(postings[2]?.locations, []);
    assert.equal(postings[2]?.workplace, null);
    assert.equal(postings[2]?.publishedAt, null);
  });
});

describe('ashby', () => {
  const { postings } = ashby(fixture('ashby.json'));

  it('skips jobs the company has hidden', () => {
    assert.deepEqual(
      postings.map((p) => p.title),
      ['Software Engineer Intern', 'Developer Relations Engineer'],
    );
  });

  it('maps a job onto the common shape, with its other locations', () => {
    assert.deepEqual(postings[0], {
      id: '9b1f0c2d-0000-4000-8000-00000000000a',
      title: 'Software Engineer Intern',
      url: 'https://jobs.ashbyhq.com/examplelabs/9b1f0c2d-0000-4000-8000-00000000000a',
      locations: ['New York, NY', 'San Francisco, CA'],
      workplace: 'onsite',
      department: 'Engineering',
      team: 'Payments',
      employment: 'Intern',
      level: null,
      country: null,
      publishedAt: '2026-12-14T16:30:00.000Z',
      updatedAt: null,
    });
  });

  it('uses the remote flag when the workplace type is missing, and drops repeated places', () => {
    assert.equal(postings[1]?.workplace, 'remote');
    assert.deepEqual(postings[1]?.locations, ['Remote (US)', 'Remote (Canada)']);
  });
});

describe('smartrecruiters', () => {
  const page = smartrecruiters(fixture('smartrecruiters-1.json'), 'ExampleLabs');

  it('reads the company, the total and each posting', () => {
    assert.equal(page.company, 'Example Labs');
    assert.equal(page.total, 102);
    assert.equal(page.size, 2);
    assert.equal(page.postings.length, 2);
  });

  it('maps a posting onto the common shape and builds its link', () => {
    assert.deepEqual(page.postings[0], {
      id: '744000000000001',
      title: 'Software Engineering Intern - Summer 2027',
      url: 'https://jobs.smartrecruiters.com/ExampleLabs/744000000000001',
      locations: ['Chicago, IL, United States'],
      workplace: 'hybrid',
      department: 'Engineering',
      team: 'Engineering',
      employment: 'Intern',
      level: 'Internship',
      country: 'US',
      publishedAt: '2026-12-16T14:03:11.000Z',
      updatedAt: null,
    });
  });

  it('drops the empty part of a place and reads on-site from both flags being false', () => {
    assert.deepEqual(page.postings[1]?.locations, ['Milan, Italy']);
    assert.equal(page.postings[1]?.workplace, 'onsite');
  });

  it('follows pages until it has every posting', async () => {
    const api = 'https://api.smartrecruiters.com/v1/companies/ExampleLabs/postings?limit=100';
    const http = fakeHttp({
      [`${api}&offset=0`]: { body: fixture('smartrecruiters-1.json'), bytes: 1000 },
      [`${api}&offset=100`]: { body: fixture('smartrecruiters-2.json'), bytes: 300 },
    });
    const res = await ADAPTERS.smartrecruiters.list(http, 'ExampleLabs', null);
    assert.equal(res.kind, 'ok');
    assert.equal(res.requests, 2);
    assert.equal(res.bytes, 1300);
    if (res.kind !== 'ok') return;
    assert.deepEqual(
      res.listing.postings.map((p) => p.id),
      ['744000000000001', '744000000000002', '744000000000003'],
    );
    assert.equal(res.listing.postings[2]?.workplace, 'remote');
    assert.deepEqual(res.listing.postings[2]?.locations, ['DE']);
  });

  it('fails, rather than reading forever, when every page is the same', async () => {
    const api = 'https://api.smartrecruiters.com/v1/companies/ExampleLabs/postings?limit=100';
    const page = fixture('smartrecruiters-1.json');
    const http = fakeHttp({ [`${api}&offset=0`]: { body: page }, [`${api}&offset=100`]: { body: page } });
    await assert.rejects(ADAPTERS.smartrecruiters.list(http, 'ExampleLabs', null), { name: 'FormatError', message: 'page 2 repeats postings already read' });
  });
});

describe('workable', () => {
  const { company, postings } = workable(fixture('workable.json'));

  it('maps a job onto the common shape', () => {
    assert.equal(company, 'Example Labs');
    assert.deepEqual(postings[0], {
      id: 'A1B2C3D4E5',
      title: 'Machine Learning Intern',
      url: 'https://apply.workable.com/j/A1B2C3D4E5',
      locations: ['Paris, Île-de-France, France'],
      workplace: null,
      department: 'Research',
      team: 'Engineering',
      employment: 'Internship',
      level: 'Internship',
      country: 'FR',
      publishedAt: '2026-12-12T00:00:00.000Z',
      updatedAt: null,
    });
  });

  it('skips hidden locations and reads the remote flag', () => {
    assert.deepEqual(postings[1]?.locations, ['Barcelona, Catalonia, Spain']);
    assert.equal(postings[1]?.country, 'ES');
    assert.equal(postings[1]?.workplace, 'remote');
    assert.equal(postings[1]?.department, null);
  });

  it('falls back to the top-level place when there is no locations list', () => {
    assert.deepEqual(postings[2]?.locations, ['Athens, Attica, Greece']);
  });
});

describe('recruitee', () => {
  const { company, postings } = recruitee(fixture('recruitee.json'));

  it('maps an offer onto the common shape', () => {
    assert.equal(company, 'Example Labs');
    assert.deepEqual(postings[0], {
      id: '2000001',
      title: 'Software Engineering Intern',
      url: 'https://examplelabs.recruitee.com/o/software-engineering-intern',
      locations: ['Amsterdam, North Holland, Netherlands'],
      workplace: 'hybrid',
      department: 'Engineering',
      team: null,
      employment: 'internship',
      level: 'student_college',
      country: 'NL',
      publishedAt: '2026-12-15T10:26:39.000Z',
      updatedAt: null,
    });
  });

  it('falls back to the one-line location and reads the remote flag', () => {
    assert.deepEqual(postings[1]?.locations, ['Remote job']);
    assert.equal(postings[1]?.workplace, 'remote');
  });
});

describe('listing a board', () => {
  it('turns 304 into unchanged and 404 into missing', async () => {
    const api = 'https://boards-api.greenhouse.io/v1/boards/examplelabs/jobs';
    const unchanged = await ADAPTERS.greenhouse.list(fakeHttp({ [api]: { status: 304 } }), 'examplelabs', '"v1"');
    assert.equal(unchanged.kind, 'unchanged');
    const missing = await ADAPTERS.greenhouse.list(fakeHttp({}), 'examplelabs', null);
    assert.equal(missing.kind, 'missing');
  });

  it('passes the ETag along and returns the new one', async () => {
    const api = 'https://api.ashbyhq.com/posting-api/job-board/examplelabs';
    const http = fakeHttp({ [api]: { body: fixture('ashby.json'), etag: 'W/"v2"' } });
    const res = await ADAPTERS.ashby.list(http, 'examplelabs', 'W/"v1"');
    assert.equal(res.kind, 'ok');
    if (res.kind === 'ok') assert.equal(res.etag, 'W/"v2"');
  });

  it('puts board names safely into addresses', () => {
    assert.equal(ADAPTERS.ashby.boardUrl('Example Labs'), 'https://jobs.ashbyhq.com/Example%20Labs');
    assert.equal(ADAPTERS.recruitee.boardUrl('examplelabs'), 'https://examplelabs.recruitee.com/');
  });
});
