import type { Posting } from '../types.ts';

/**
 * Is a job an internship? Boards say so in two places, and neither is enough on its own:
 *
 * - Their own label: Ashby's employment type ("Intern"), Lever's commitment ("Internship"), SmartRecruiters'
 *   experience level ("Internship"), or a Greenhouse board's custom field ("Summer Internship"). But some boards
 *   label every job "Full-time", interns included, and some label senior jobs "Internship".
 * - The title: "Software Engineer Intern", "Praktikum", "Estudiante en prácticas". But some boards never say it in
 *   the title ("Software Engineer", labelled "Summer Internship").
 *
 * So a job is an internship when either says so, except that a title saying it's senior overrules a label. The
 * rules come from thousands of labelled jobs on real boards; docs/DESIGN.md has how well they do.
 */
export interface InternshipVerdict {
  internship: boolean;
  /** What decided it, like `title: "intern"` or `label: "Summer Internship"`. Null when it isn't one. */
  why: string | null;
}

export function internship(p: Pick<Posting, 'title' | 'employment' | 'level'>): InternshipVerdict {
  const fromTitle = titleSaysIntern(p.title);
  if (fromTitle) return { internship: true, why: `title: "${fromTitle}"` };
  const fromLabel = labelSaysIntern(p.employment, p.level);
  if (fromLabel && !SENIOR.test(p.title)) return { internship: true, why: `label: "${fromLabel}"` };
  return { internship: false, why: null };
}

/** The board's own label, when it says internship: "Intern", "Internship/Co-op", "Summer Internship". */
export function labelSaysIntern(employment: string | null, level: string | null): string | null {
  for (const label of [employment, level]) if (label !== null && LABEL.test(label)) return label;
  return null;
}

const LABEL = /\bintern(ship)?s?\b|\bco-?ops?\b|\bpraktik/i;

/** Titles that can't be an internship, whatever the label says: boards mislabel senior jobs too. */
const SENIOR = /\b(senior|sr|staff|principal|lead|director|head|vp|vice president|mid[- ]level|mid[- ]senior|experienced|expert|managers?)\b/i;

// Words for an intern or internship: English, then the languages found on real boards (German, French, Dutch,
// Spanish, Portuguese, Italian, Hungarian, Polish, Czech, Turkish).
const INTERN_WORDS = new Set([
  'intern', 'internship', 'co-op', 'coop', 'werkstudent', 'werkstudentin', 'stagiaire', 'stagiair', 'stagista',
  'tirocinio', 'tirocinante', 'becario', 'becaria', 'pasante', 'practicante', 'prácticas', 'practicas', 'estagiário',
  'estagiária', 'estagiario', 'estagiaria', 'estágio', 'estagio', 'gyakornok', 'gyakornoki', 'praktykant',
  'praktykantka', 'praktyki', 'stażysta', 'stażystka', 'staż', 'stáž', 'stážista', 'stajyer', 'staj',
]);
const PLURALS = new Set(['interns', 'internships', 'co-ops', 'werkstudenten', 'stagiaires', 'practicantes', 'stagisti']);
/** German joins words together: Pflichtpraktikum, Praktikantin, Werkstudententätigkeit. */
const GERMAN = /praktik(um|a|ant|antin|anten)$|^werkstudent/;
/** Japanese, Chinese and Korean put no spaces between words. */
const CJK = /インターン|实习|實習|인턴/;
const PHRASES = [
  /\bsummer (analyst|associate)s?\b/,
  /\bworking students?\b/,
  /\bstudent (researcher|engineer|developer|software|scientist|intern|worker|assistant)s?\b/,
  /\b(industrial|undergraduate|summer) placements?\b/,
  /\bplacement (year|student)s?\b/,
  /\byear in industry\b/,
  /\bsummer students?\b/,
];
/** Right after the intern word, these mean the job is about interns, not for one: "Internship Program Manager". */
const ABOUT_INTERNS = new Set([
  'coordinator', 'coordinators', 'recruiter', 'recruiters', 'manager', 'managers', 'lead', 'leads', 'director',
  'specialist', 'partner', 'partners', 'mentor', 'mentors', 'administrator', 'ambassador',
]);
/** The plural is about a program, not a job, in a recruiter's title: "University Recruiter, Internships". */
const RECRUITING = /\b(recruit(er|ers|ing|ment)|talent acquisition|coordinator|program manager)\b/;
/** French "stage" is an internship; English "Early Stage" and "Stage Manager" aren't. */
const NOT_STAGE = new Set(['early', 'late', 'later', 'growth', 'seed', 'next', 'final', 'multi', 'pre', 'post', 'center', 'centre']);
/** A season with its year ("Summer 2027") is nearly always an internship, unless the job is for graduates. */
const SEASON_YEAR = /\b(spring|summer|fall|autumn|winter)\b[\s'’-]*(20\d{2}|['’]\d{2})(?!\d)|\b20\d{2}\s*[-/]?\s*(spring|summer|fall|autumn|winter)\b/;
const GRADUATES = /\b(grad|grads|graduate|graduates|graduating|graduation|alumni|class of|seasonal)\b/;

/** The words in a title that make it an internship, or null. */
export function titleSaysIntern(title: string): string | null {
  const t = title.toLowerCase();
  const cjk = CJK.exec(t);
  if (cjk) return cjk[0];
  const words = t.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  for (let i = 0; i < words.length; i++) {
    const word = words[i] ?? '';
    if (INTERN_WORDS.has(word) || GERMAN.test(word)) {
      const next = words[i + 1];
      const after = next === 'program' || next === 'programme' ? words[i + 2] : next;
      if (after !== undefined && ABOUT_INTERNS.has(after)) continue;
      return word;
    }
    if (word === 'stage' && !NOT_STAGE.has(words[i - 1] ?? '') && !ABOUT_INTERNS.has(words[i + 1] ?? '')) return word;
    if (PLURALS.has(word) && !RECRUITING.test(t)) return word;
  }
  // A part of the title that's only "student", as in "Technical support – STUDENT"
  if (t.split(/\s[-–—|]\s|[,([]/).some((part) => /^\s*students?\s*\)?\s*$/.test(part))) return 'student';
  for (const phrase of PHRASES) {
    const found = phrase.exec(t);
    if (found) return found[0];
  }
  const season = SEASON_YEAR.exec(t);
  if (season && !GRADUATES.test(t)) return season[0];
  return null;
}
