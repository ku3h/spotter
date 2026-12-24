import type { BoardListing, Posting } from '../types.ts';
import { PLAIN_TOKEN, singleRequest, workplace } from './adapter.ts';
import { arr, countryCode, distinct, id, isoTime, listOf, obj, str, webUrl } from './read.ts';

/**
 * Lever. The list is an array of postings with descriptions included and no ETag support, so a big company's
 * board is megabytes on every fetch. Each posting's "commitment" is the company's own word for the kind of job
 * ("Internship", "Intern", "Full-time"), which makes Lever boards a good source of labelled examples.
 */
export function parse(body: unknown): BoardListing {
  const postings: Posting[] = [];
  for (const raw of listOf(body, null, 'postings')) {
    const job = obj(raw);
    const jobId = id(job?.id);
    const title = str(job?.text);
    const url = webUrl(job?.hostedUrl);
    if (!job || !jobId || !title || !url) continue;
    const categories = obj(job.categories) ?? {};
    const all = arr(categories.allLocations).map(str);
    postings.push({
      id: jobId,
      title,
      url,
      locations: distinct(all.length ? all : [str(categories.location)]),
      workplace: workplace(job.workplaceType),
      department: str(categories.department),
      team: str(categories.team),
      employment: str(categories.commitment),
      level: null,
      country: countryCode(job.country),
      publishedAt: isoTime(job.createdAt),
      updatedAt: null,
    });
  }
  return { company: null, postings };
}

export const lever = singleRequest({
  ats: 'lever',
  label: 'Lever',
  token: PLAIN_TOKEN,
  boardUrl: (token) => `https://jobs.lever.co/${encodeURIComponent(token)}`,
  apiUrl: (token) => `https://api.lever.co/v0/postings/${encodeURIComponent(token)}?mode=json`,
  parse,
});
