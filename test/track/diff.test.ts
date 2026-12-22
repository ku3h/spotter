import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changes, diff, hasNews, type Known } from '../../src/track/diff.ts';
import { posting } from '../helpers.ts';

const known = (...entries: [string, Partial<Known> & { title?: string }][]) =>
  new Map(entries.map(([id, k]) => [id, { posting: posting(id, k.title ? { title: k.title } : {}), closed: k.closed ?? false, misses: k.misses ?? 0 }]));

describe('diff', () => {
  it('sorts a listing into new, changed and the same', () => {
    const d = diff(known(['a', {}], ['b', {}]), [posting('a'), posting('b', { title: 'Renamed' }), posting('c')]);
    assert.deepEqual(d.added.map((p) => p.id), ['c']);
    assert.deepEqual(d.changed.map((c) => [c.posting.id, c.fields]), [['b', { title: ['Job b', 'Renamed'] }]]);
    assert.deepEqual(d.same.map((p) => p.id), ['a']);
    assert.ok(hasNews(d));
  });

  it('waits for a second absence before calling a posting closed', () => {
    const first = diff(known(['a', {}]), []);
    assert.deepEqual(first.missing, [{ id: 'a', misses: 1 }]);
    assert.deepEqual(first.closed, []);
    assert.equal(hasNews(first), false);
    const second = diff(known(['a', { misses: 1 }]), []);
    assert.deepEqual(second.closed, ['a']);
  });

  it('reopens a closed posting that comes back, noting what changed while it was away', () => {
    const d = diff(known(['a', { closed: true, misses: 2 }]), [posting('a', { title: 'Back again' })]);
    assert.deepEqual(d.reopened, [{ posting: posting('a', { title: 'Back again' }), fields: { title: ['Job a', 'Back again'] } }]);
    assert.deepEqual(d.closed, []);
  });

  it('ignores closed postings that stay away', () => {
    const d = diff(known(['a', { closed: true, misses: 2 }]), []);
    assert.deepEqual(d, { added: [], reopened: [], changed: [], same: [], missing: [], closed: [] });
  });

  it('keeps the first of a job listed twice', () => {
    const d = diff(new Map(), [posting('a', { title: 'First' }), posting('a', { title: 'Second' })]);
    assert.deepEqual(d.added.map((p) => p.title), ['First']);
  });

  it('can close on the first absence when asked', () => {
    assert.deepEqual(diff(known(['a', {}]), [], 1).closed, ['a']);
  });
});

describe('changes', () => {
  it('treats locations as a set', () => {
    const before = posting('a', { locations: ['Austin, TX', 'Denver, CO'] });
    assert.deepEqual(changes(before, posting('a', { locations: ['Denver, CO', 'Austin, TX'] })), {});
    assert.deepEqual(changes(before, posting('a', { locations: ['Denver, CO'] })), {
      locations: [['Austin, TX', 'Denver, CO'], ['Denver, CO']],
    });
  });

  it("doesn't count an edit time as news", () => {
    assert.deepEqual(changes(posting('a', { updatedAt: '2026-12-01T00:00:00.000Z' }), posting('a', { updatedAt: '2026-12-02T00:00:00.000Z' })), {});
  });
});
