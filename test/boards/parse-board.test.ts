import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { boardKey, displayName, parseBoard } from '../../src/boards/index.ts';

const cases: [string, string | null][] = [
  ['greenhouse:examplelabs', 'greenhouse:examplelabs'],
  ['Lever:examplelabs', 'lever:examplelabs'],
  ['ashby:Example Labs', 'ashby:Example Labs'],
  ['https://boards.greenhouse.io/examplelabs', 'greenhouse:examplelabs'],
  ['https://job-boards.greenhouse.io/examplelabs/jobs/7100001?gh_src=x', 'greenhouse:examplelabs'],
  ['https://boards.greenhouse.io/embed/job_board?for=examplelabs&b=https://example.test', 'greenhouse:examplelabs'],
  ['boards-api.greenhouse.io/v1/boards/examplelabs/jobs', 'greenhouse:examplelabs'],
  ['https://jobs.lever.co/examplelabs/3f9a2c1e-0000-4000-8000-000000000001/apply', 'lever:examplelabs'],
  ['https://api.lever.co/v0/postings/examplelabs?mode=json', 'lever:examplelabs'],
  ['https://jobs.ashbyhq.com/Example%20Labs/9b1f0c2d', 'ashby:Example Labs'],
  ['https://api.ashbyhq.com/posting-api/job-board/examplelabs', 'ashby:examplelabs'],
  ['https://jobs.smartrecruiters.com/ExampleLabs/744000000000001-software-engineering-intern', 'smartrecruiters:ExampleLabs'],
  ['https://careers.smartrecruiters.com/ExampleLabs', 'smartrecruiters:ExampleLabs'],
  ['https://api.smartrecruiters.com/v1/companies/ExampleLabs/postings', 'smartrecruiters:ExampleLabs'],
  ['https://apply.workable.com/examplelabs/', 'workable:examplelabs'],
  ['https://apply.workable.com/examplelabs/j/A1B2C3D4E5/', 'workable:examplelabs'],
  ['https://apply.workable.com/api/v1/widget/accounts/examplelabs', 'workable:examplelabs'],
  ['https://examplelabs.workable.com', 'workable:examplelabs'],
  ['https://examplelabs.recruitee.com/o/software-engineering-intern', 'recruitee:examplelabs'],
  // Not boards Spotter can read.
  ['https://apply.workable.com/j/A1B2C3D4E5', null],
  ['https://jobs.lever.co/', null],
  ['https://www.example.test/careers', null],
  ['monster:examplelabs', null],
  ['greenhouse:../../etc', null],
  ['recruitee:Example_Labs', null],
  ['', null],
];

describe('parseBoard', () => {
  for (const [input, expected] of cases) {
    it(`${JSON.stringify(input)} → ${expected ?? 'nothing'}`, () => {
      const ref = parseBoard(input);
      assert.equal(ref ? boardKey(ref) : null, expected);
    });
  }
});

describe('displayName', () => {
  it('uses the name when there is one, and makes one from the token when not', () => {
    assert.equal(displayName('Hugging Face', 'huggingface'), 'Hugging Face');
    assert.equal(displayName(null, 'palantir'), 'Palantir');
    assert.equal(displayName(null, 'scale-ai'), 'Scale Ai');
    assert.equal(displayName(null, 'ServiceNow'), 'ServiceNow');
  });
});
