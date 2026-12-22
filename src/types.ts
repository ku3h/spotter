/** The hiring systems Spotter can read. Each publishes its customers' open jobs as public JSON. */
export const ATS_NAMES = ['greenhouse', 'lever', 'ashby', 'smartrecruiters', 'workable', 'recruitee'] as const;
export type Ats = (typeof ATS_NAMES)[number];

/** One company's job board on one system, written `ats:token` (for example `greenhouse:airbnb`). */
export interface BoardRef {
  ats: Ats;
  token: string;
}

export type Workplace = 'onsite' | 'hybrid' | 'remote';

/** A job, in the same shape whichever system it came from. */
export interface Posting {
  /** The board's own id for the job: stable from one fetch to the next. */
  id: string;
  title: string;
  /** The public page for the job. */
  url: string;
  /** Places as the board writes them, one entry per place (not yet parsed). */
  locations: string[];
  workplace: Workplace | null;
  department: string | null;
  team: string | null;
  /** The board's own word for the kind of job ("Intern", "Full-time", "internship"...). */
  employment: string | null;
  /** The board's own word for seniority ("Internship", "Entry Level"...), when it has one. */
  level: string | null;
  /** ISO 3166 two-letter country code, when the board gives one. */
  country: string | null;
  /** When the board says the job was published, as an ISO 8601 UTC time. */
  publishedAt: string | null;
  /** When the board says the job was last edited, as an ISO 8601 UTC time. */
  updatedAt: string | null;
}

/** A board's full list of open jobs, as one fetch returned it. */
export interface BoardListing {
  /** The company name the board reports, if it reports one. */
  company: string | null;
  postings: Posting[];
}
