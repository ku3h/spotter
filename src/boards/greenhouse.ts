import type { BoardListing, Posting } from '../types.ts';
import { PLAIN_TOKEN, singleRequest, workplace } from './adapter.ts';
import { arr, distinct, id, isoTime, listOf, obj, str, webUrl } from './read.ts';

/**
 * Greenhouse. The list endpoint without `content=true` leaves out descriptions (about 20 times smaller) and
 * answers 304 to a matching ETag, so re-checking an unchanged board costs almost nothing. Workplace type, when a
 * company records it, is one of its custom fields ("metadata").
 */
export function parse(body: unknown): BoardListing {
  let company: string | null = null;
  const postings: Posting[] = [];
  for (const raw of listOf(body, 'jobs', 'jobs')) {
    const job = obj(raw);
    const jobId = id(job?.id);
    const title = str(job?.title);
    const url = webUrl(job?.absolute_url);
    if (!job || !jobId || !title || !url) continue;
    company ??= str(job.company_name);
    const fields = metadata(job.metadata);
    postings.push({
      id: jobId,
      title,
      url,
      locations: distinct([str(obj(job.location)?.name)]),
      workplace: workplace(fields.get('workplace type') ?? fields.get('workplace') ?? fields.get('location type')),
      department: null,
      team: null,
      employment: fields.get('employment type') ?? fields.get('job type') ?? null,
      level: fields.get('experience level') ?? fields.get('seniority') ?? fields.get('level') ?? null,
      country: null,
      publishedAt: isoTime(job.first_published),
      updatedAt: isoTime(job.updated_at),
    });
  }
  return { company, postings };
}

/** Custom fields by lower-cased name; a multi-select keeps its first value. */
function metadata(value: unknown): Map<string, string> {
  const out = new Map<string, string>();
  for (const raw of arr(value)) {
    const field = obj(raw);
    const name = str(field?.name)?.toLowerCase();
    const v = Array.isArray(field?.value) ? field.value[0] : field?.value;
    const text = typeof v === 'boolean' ? null : str(v);
    if (name && text) out.set(name, text);
  }
  return out;
}

export const greenhouse = singleRequest({
  ats: 'greenhouse',
  label: 'Greenhouse',
  token: PLAIN_TOKEN,
  boardUrl: (token) => `https://job-boards.greenhouse.io/${encodeURIComponent(token)}`,
  apiUrl: (token) => `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(token)}/jobs`,
  parse,
});
