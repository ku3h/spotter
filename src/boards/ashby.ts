import type { BoardListing, Posting } from '../types.ts';
import { singleRequest, workplace } from './adapter.ts';
import { arr, distinct, id, isoTime, listOf, obj, str, webUrl } from './read.ts';

/**
 * Ashby. Descriptions always come with the list (megabytes for a big board), but the endpoint answers 304 to a
 * matching ETag, so only real changes cost anything. "employmentType" is `Intern` for internships; jobs a company
 * has hidden (`isListed: false`) are skipped.
 */
export function parse(body: unknown): BoardListing {
  const postings: Posting[] = [];
  for (const raw of listOf(body, 'jobs', 'jobs')) {
    const job = obj(raw);
    const jobId = id(job?.id);
    const title = str(job?.title);
    const url = webUrl(job?.jobUrl);
    if (!job || !jobId || !title || !url || job.isListed === false) continue;
    const secondary = arr(job.secondaryLocations).map((s) => str(obj(s)?.location));
    postings.push({
      id: jobId,
      title,
      url,
      locations: distinct([str(job.location), ...secondary]),
      workplace: workplace(job.workplaceType) ?? (job.isRemote === true ? 'remote' : null),
      department: str(job.department),
      team: str(job.team),
      employment: str(job.employmentType),
      level: null,
      country: null,
      publishedAt: isoTime(job.publishedAt),
      updatedAt: null,
    });
  }
  return { company: null, postings };
}

export const ashby = singleRequest({
  ats: 'ashby',
  label: 'Ashby',
  // Ashby board names can have spaces ("The Example Company").
  token: /^[A-Za-z0-9][A-Za-z0-9._ -]{0,99}$/,
  boardUrl: (token) => `https://jobs.ashbyhq.com/${encodeURIComponent(token)}`,
  apiUrl: (token) => `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(token)}`,
  parse,
});
