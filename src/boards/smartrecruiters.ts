import type { BoardListing, Posting } from '../types.ts';
import type { Adapter } from './adapter.ts';
import { FormatError, countryCode, distinct, id, isoTime, listOf, obj, place, str, tidyPlace } from './read.ts';

/**
 * SmartRecruiters. Light postings (no descriptions), 100 to a page, newest first. Company ids are case-sensitive
 * ("ServiceNow"), and an unknown company gets an empty list rather than a 404, so an empty answer can't prove a
 * board exists. Internships usually show up as the experience level "Internship".
 */

const API = 'https://api.smartrecruiters.com/v1/companies';
const PAGE = 100;
/**
 * A runaway safety net: 200 pages is 20,000 open jobs. Going past it is an error rather than a short list, since a
 * short list would mark every posting it left out as closed.
 */
const MAX_PAGES = 200;

export interface Page extends BoardListing {
  /** How many postings the company has open, by SmartRecruiters' count. */
  total: number;
  /** How many entries this page held, readable or not. */
  size: number;
}

export function parse(body: unknown, token: string): Page {
  const root = obj(body);
  const content = listOf(body, 'content', 'postings');
  let company: string | null = null;
  const postings: Posting[] = [];
  for (const raw of content) {
    const job = obj(raw);
    const jobId = id(job?.id);
    const title = str(job?.name);
    if (!job || !jobId || !title) continue;
    company ??= str(obj(job.company)?.name);
    const loc = obj(job.location);
    postings.push({
      id: jobId,
      title,
      url: `https://jobs.smartrecruiters.com/${encodeURIComponent(token)}/${encodeURIComponent(jobId)}`,
      locations: distinct([tidyPlace(loc?.fullLocation) ?? place(loc?.city, loc?.region, countryCode(loc?.country))]),
      workplace: loc?.remote === true ? 'remote' : loc?.hybrid === true ? 'hybrid' : loc?.remote === false && loc?.hybrid === false ? 'onsite' : null,
      department: str(obj(job.department)?.label),
      team: str(obj(job.function)?.label),
      employment: str(obj(job.typeOfEmployment)?.label),
      level: str(obj(job.experienceLevel)?.label),
      country: countryCode(loc?.country),
      publishedAt: isoTime(job.releasedDate),
      updatedAt: null,
    });
  }
  const total = typeof root?.totalFound === 'number' ? root.totalFound : postings.length;
  return { company, postings, total, size: content.length };
}

export const smartrecruiters: Adapter = {
  ats: 'smartrecruiters',
  label: 'SmartRecruiters',
  token: /^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/,
  boardUrl: (token) => `https://jobs.smartrecruiters.com/${encodeURIComponent(token)}`,
  async list(http, token) {
    const postings = new Map<string, Posting>();
    let company: string | null = null;
    let bytes = 0;
    let requests = 0;
    for (let page = 0; ; page++) {
      if (page === MAX_PAGES) throw new Error(`more than ${MAX_PAGES * PAGE} postings: too many to read in one go`);
      const res = await http.getJson(`${API}/${encodeURIComponent(token)}/postings?limit=${PAGE}&offset=${page * PAGE}`);
      bytes += res.bytes;
      requests += res.attempts;
      if (res.status === 404 || res.status === 410) return { kind: 'missing', bytes, requests };
      const got = parse(res.body, token);
      company ??= got.company;
      const before = postings.size;
      for (const p of got.postings) if (!postings.has(p.id)) postings.set(p.id, p);
      if (got.postings.length > 0 && postings.size === before) throw new FormatError(`page ${page + 1} repeats postings already read`);
      // The total decides, not a short page: a page can come back short and still have more after it.
      if (got.size === 0 || (page + 1) * PAGE >= got.total) break;
    }
    return { kind: 'ok', listing: { company, postings: [...postings.values()] }, etag: null, bytes, requests };
  },
};
