import type { BoardListing, Posting } from '../types.ts';
import { singleRequest } from './adapter.ts';
import { arr, countryCode, distinct, id, isoTime, listOf, obj, place, str, tidyPlace, webUrl } from './read.ts';

/**
 * Recruitee. Each company is a subdomain; the offers endpoint includes descriptions and has no ETag. Workplace is
 * three flags (remote, hybrid, on site), and the kind of job is a code like `internship` or `fulltime_permanent`.
 */
export function parse(body: unknown): BoardListing {
  let company: string | null = null;
  const postings: Posting[] = [];
  for (const raw of listOf(body, 'offers', 'offers')) {
    const offer = obj(raw);
    const offerId = id(offer?.id);
    const title = str(offer?.title);
    const url = webUrl(offer?.careers_url);
    if (!offer || !offerId || !title || !url) continue;
    company ??= str(offer.company_name);
    const places = arr(offer.locations).map(obj);
    const locations = places.map((l) => place(l?.city ?? l?.name, l?.state, l?.country));
    postings.push({
      id: offerId,
      title,
      url,
      locations: distinct(locations.length ? locations : [tidyPlace(offer.location)]),
      workplace: offer.remote === true ? 'remote' : offer.hybrid === true ? 'hybrid' : offer.on_site === true ? 'onsite' : null,
      department: str(offer.department),
      team: null,
      employment: str(offer.employment_type_code),
      level: str(offer.experience_code),
      country: countryCode(places[0]?.country_code),
      publishedAt: isoTime(offer.published_at),
      updatedAt: null,
    });
  }
  return { company, postings };
}

export const recruitee = singleRequest({
  ats: 'recruitee',
  label: 'Recruitee',
  // A subdomain: one DNS label.
  token: /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/,
  boardUrl: (token) => `https://${token}.recruitee.com/`,
  apiUrl: (token) => `https://${token}.recruitee.com/api/offers/`,
  parse,
});
