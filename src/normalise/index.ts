import type { Posting } from '../types.ts';
import { internship } from './internship.ts';
import { where } from './places.ts';
import { role, type Role } from './role.ts';
import { term, type Season } from './season.ts';

/**
 * What Spotter reads from a posting beyond what the board says outright: is it an internship, for which term, what
 * kind of work, and where. Pure: the same posting always reads the same way.
 */

/** Which version of the rules filled in a stored posting. Bump it when they change: the store re-reads every posting. */
export const RULES_VERSION = 1;

export interface Normalised {
  internship: boolean;
  /** What made it an internship: `title: "intern"` or `label: "Summer Internship"`. Null when it isn't one. */
  internshipWhy: string | null;
  season: Season | null;
  seasonYear: number | null;
  /** The year wasn't written: it's the next one with that season after the job was posted. */
  seasonGuessed: boolean;
  role: Role;
  /** Remote work is on offer. */
  remote: boolean;
  /** The countries it's in, as ISO 3166 codes. */
  countries: string[];
}

/** `firstSeenAt` stands in for when the job was posted, when the board doesn't say. */
export function normalise(p: Posting, firstSeenAt: string): Normalised & { placeKeys: string[] } {
  const verdict = internship(p);
  const t = term([p.title, p.employment, p.level, p.department, p.team], p.publishedAt ?? firstSeenAt, verdict.internship);
  const w = where(p.locations, p.workplace, p.country);
  return {
    internship: verdict.internship,
    internshipWhy: verdict.why,
    season: t.season,
    seasonYear: t.year,
    seasonGuessed: t.guessed,
    role: role(p.title, p.department, p.team),
    remote: w.remote,
    countries: w.countries,
    placeKeys: w.keys,
  };
}

export { parseRole, ROLE_LABELS, ROLES, type Role } from './role.ts';
export { parseSeason, SEASONS, termLabel, type Season } from './season.ts';
export { whereKeys } from './places.ts';
