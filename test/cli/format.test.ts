import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ago, columns, duration, fit, humanize, parseAge, places, size } from '../../src/cli/format.ts';

const NOW = Date.parse('2026-12-22T12:00:00Z');

describe('format', () => {
  it('says how long ago, then switches to a date', () => {
    assert.equal(ago('2026-12-22T11:59:30Z', NOW), 'just now');
    assert.equal(ago('2026-12-22T11:48:00Z', NOW), '12 min ago');
    assert.equal(ago('2026-12-22T09:00:00Z', NOW), '3 h ago');
    assert.equal(ago('2026-12-21T09:00:00Z', NOW), '1 day ago');
    assert.equal(ago('2026-12-18T12:00:00Z', NOW), '4 days ago');
    assert.equal(ago('2026-11-03T12:00:00Z', NOW), 'Nov 3');
    assert.equal(ago('2025-11-03T12:00:00Z', NOW), 'Nov 3, 2025');
    assert.equal(ago(null, NOW), '-');
  });

  it('writes sizes and durations the short way', () => {
    assert.deepEqual([0, 812, 9_400, 152_300, 6_200_000].map(size), ['0 B', '812 B', '9.4 KB', '152 KB', '6.2 MB']);
    assert.deepEqual([240.4, 1830].map(duration), ['240 ms', '1.8 s']);
  });

  it('reads ages', () => {
    assert.equal(parseAge('30m'), 1_800_000);
    assert.equal(parseAge('12h'), 43_200_000);
    assert.equal(parseAge('7d'), 604_800_000);
    assert.equal(parseAge('1w'), 604_800_000);
    assert.equal(parseAge('0d'), null);
    assert.equal(parseAge('yesterday'), null);
  });

  it('cuts long text and lines up columns', () => {
    assert.equal(fit('Software Engineering Intern', 12), 'Software En…');
    assert.equal(fit('Short', 12), 'Short');
    assert.deepEqual(columns([['a', 'bb', 'c'], ['ddd', 'e', 'f']]), ['a    bb  c', 'ddd  e   f']);
  });

  it('shows the first place and how many more', () => {
    assert.equal(places([]), '');
    assert.equal(places(['Denver, CO']), 'Denver, CO');
    assert.equal(places(['Denver, CO', 'Austin, TX', 'Remote']), 'Denver, CO +2');
  });

  it('turns system codes into words', () => {
    assert.deepEqual(['FullTime', 'Intern', 'fulltime_permanent', 'Full-time'].map(humanize), ['Full time', 'Intern', 'Fulltime permanent', 'Full-time']);
  });
});
