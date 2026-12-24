import type { BoardListing, Posting } from '../types.ts';
import { singleRequest } from './adapter.ts';
import { arr, countryCode, distinct, id, isoTime, listOf, obj, place, str, webUrl } from './read.ts';

/**
 * Workable, through the widget endpoint companies embed on their own sites: small (no descriptions), with the
 * company's name, and a date (not a time) for when each job was published.
 */
export function parse(body: unknown): BoardListing {
  const root = obj(body);
  const postings: Posting[] = [];
  for (const raw of listOf(body, 'jobs', 'jobs')) {
    const job = obj(raw);
    const jobId = id(job?.shortcode);
    const title = str(job?.title);
    const url = webUrl(job?.shortlink) ?? webUrl(job?.url);
    if (!job || !jobId || !title || !url) continue;
    const places = arr(job.locations)
      .map(obj)
      .filter((l) => l && l.hidden !== true);
    const locations = places.map((l) => place(l?.city, l?.region, l?.country));
    postings.push({
      id: jobId,
      title,
      url,
      locations: distinct(locations.length ? locations : [place(job.city, job.state, job.country)]),
      workplace: job.telecommuting === true ? 'remote' : null,
      department: str(job.department),
      team: str(job.function),
      employment: str(job.employment_type),
      level: str(job.experience),
      country: countryCode(places[0]?.countryCode),
      publishedAt: isoTime(job.published_on),
      updatedAt: null,
    });
  }
  return { company: str(root?.name), postings };
}

export const workable = singleRequest({
  ats: 'workable',
  label: 'Workable',
  token: /^[a-z0-9][a-z0-9-]{0,99}$/i,
  boardUrl: (token) => `https://apply.workable.com/${encodeURIComponent(token)}/`,
  apiUrl: (token) => `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(token)}`,
  parse,
});
