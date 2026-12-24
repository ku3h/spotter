import type { Posting } from '../types.ts';

/**
 * Compares a board's fresh listing with what Spotter already knows about it. Pure: the store decides what to write.
 */

/** The fields whose changes are news. `updatedAt` isn't one: boards bump it for edits nobody outside can see. */
export const TRACKED = [
  'title',
  'url',
  'locations',
  'workplace',
  'department',
  'team',
  'employment',
  'level',
  'country',
  'publishedAt',
] as const satisfies readonly (keyof Posting)[];

export type TrackedField = (typeof TRACKED)[number];
export type FieldChanges = Partial<Record<TrackedField, [before: unknown, after: unknown]>>;

/** What Spotter already knows about one of a board's postings. */
export interface Known {
  posting: Posting;
  closed: boolean;
  /** Fetches in a row the posting has been missing from: 0 when it was listed last time. */
  misses: number;
  /** When Spotter first saw it. */
  firstSeenAt?: string;
}

export interface Diff {
  /** Never seen before. */
  added: Posting[];
  /** Closed before, listed again (with whatever changed while it was away). */
  reopened: { posting: Posting; fields: FieldChanges }[];
  /** Open, and at least one tracked field is different. */
  changed: { posting: Posting; fields: FieldChanges }[];
  /** Open and the same as before. */
  same: Posting[];
  /** Open but not listed this time, and not yet called closed. */
  missing: { id: string; misses: number }[];
  /** Missing long enough to call closed. */
  closed: string[];
}

/**
 * Boards briefly drop jobs while someone edits them, so one absence isn't enough: a false "closed" followed by a
 * false "new" would mean a false alert.
 */
export const CLOSE_AFTER_MISSES = 2;

export function diff(known: ReadonlyMap<string, Known>, fresh: readonly Posting[], closeAfter = CLOSE_AFTER_MISSES): Diff {
  const out: Diff = { added: [], reopened: [], changed: [], same: [], missing: [], closed: [] };
  const listed = new Set<string>();
  for (const posting of fresh) {
    // A board can list the same job twice (one per office, say); the first one wins.
    if (listed.has(posting.id)) continue;
    listed.add(posting.id);
    const before = known.get(posting.id);
    if (!before) {
      out.added.push(posting);
      continue;
    }
    const fields = changes(before.posting, posting);
    if (before.closed) out.reopened.push({ posting, fields });
    else if (Object.keys(fields).length > 0) out.changed.push({ posting, fields });
    else out.same.push(posting);
  }
  for (const [id, before] of known) {
    if (before.closed || listed.has(id)) continue;
    const misses = before.misses + 1;
    if (misses >= closeAfter) out.closed.push(id);
    else out.missing.push({ id, misses });
  }
  return out;
}

export function changes(before: Posting, after: Posting): FieldChanges {
  const out: FieldChanges = {};
  for (const field of TRACKED) {
    if (!same(before[field], after[field])) out[field] = [before[field], after[field]];
  }
  return out;
}

/** Locations are compared as a set: a board reordering its offices isn't news. */
function same(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    const sorted = [...b].sort();
    return [...a].sort().every((v, i) => v === sorted[i]);
  }
  return a === b;
}

/** True when the fetch found anything worth telling someone about. */
export function hasNews(d: Diff): boolean {
  return d.added.length + d.reopened.length + d.changed.length + d.closed.length > 0;
}
