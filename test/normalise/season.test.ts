import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseSeason, term, termLabel } from '../../src/normalise/season.ts';

const read = (title: string, postedAt = '2026-09-15T00:00:00Z', internship = true, ...more: string[]) => term([title, ...more], postedAt, internship);

describe('term', () => {
  it('reads a term written out, in the orders boards use', () => {
    assert.deepEqual(read('Software Engineer Intern, Summer 2027'), { season: 'summer', year: 2027, guessed: false });
    assert.deepEqual(read('2027 Summer Analyst Program'), { season: 'summer', year: 2027, guessed: false });
    assert.deepEqual(read("Design Intern (Summer '27)"), { season: 'summer', year: 2027, guessed: false });
    assert.deepEqual(read('Fall 2026 Co-op - Manufacturing'), { season: 'fall', year: 2026, guessed: false });
    assert.deepEqual(read('Autumn 2026 Placement'), { season: 'fall', year: 2026, guessed: false });
  });

  it('reads French, German and Spanish seasons, and months as the season they start in', () => {
    assert.deepEqual(read('Stagiaire Qualité (été 2027)'), { season: 'summer', year: 2027, guessed: false });
    assert.deepEqual(read('Praktikum Vertrieb ab März 2027'), { season: 'spring', year: 2027, guessed: false });
    assert.deepEqual(read('Engineering Co-op, September 2026'), { season: 'fall', year: 2026, guessed: false });
  });

  it('puts a season and a year together when they’re written apart', () => {
    assert.deepEqual(read('2028 Investment Analyst Summer Internship'), { season: 'summer', year: 2028, guessed: false });
  });

  it('works out the year when only the season is written, and says it guessed', () => {
    // Posted in September: next summer. Posted in March: this summer.
    assert.deepEqual(read('Summer Intern', '2026-09-15T00:00:00Z'), { season: 'summer', year: 2027, guessed: true });
    assert.deepEqual(read('Summer Intern', '2027-03-01T00:00:00Z'), { season: 'summer', year: 2027, guessed: true });
    assert.deepEqual(read('Fall Co-op', '2026-07-01T00:00:00Z'), { season: 'fall', year: 2026, guessed: true });
    assert.deepEqual(read('Fall Co-op', '2026-10-01T00:00:00Z'), { season: 'fall', year: 2027, guessed: true });
  });

  it('looks at the board’s labels when the title doesn’t say', () => {
    assert.deepEqual(term(['Software Engineer', 'Summer Internship'], '2026-08-01T00:00:00Z', true), { season: 'summer', year: 2027, guessed: true });
  });

  it('takes a year alone only when it’s near when the job was posted', () => {
    assert.deepEqual(read('Software Engineer Intern (2027)'), { season: null, year: 2027, guessed: false });
    assert.deepEqual(read('Intern, Project 2040'), { season: null, year: null, guessed: false });
  });

  it('ignores graduation dates and the Spring framework', () => {
    assert.deepEqual(read('Software Intern (Grad Year: Spring 2028)'), { season: null, year: null, guessed: false });
    assert.deepEqual(read('Intern, Class of 2028'), { season: null, year: null, guessed: false });
    assert.deepEqual(read('Spring Boot Developer Intern'), { season: null, year: null, guessed: false });
  });

  it('only takes a term written out in full on jobs that aren’t internships', () => {
    assert.deepEqual(read('Sales Associate - Summer 2027 Start', undefined, false), { season: 'summer', year: 2027, guessed: false });
    assert.deepEqual(read('Summer Camp Counselor', undefined, false), { season: null, year: null, guessed: false });
  });
});

describe('parseSeason and termLabel', () => {
  it('reads what someone types for --season', () => {
    assert.deepEqual(parseSeason('summer'), { season: 'summer', year: null });
    assert.deepEqual(parseSeason('2027'), { season: null, year: 2027 });
    assert.deepEqual(parseSeason('Summer 2027'), { season: 'summer', year: 2027 });
    assert.deepEqual(parseSeason('fall-26'), { season: 'fall', year: 2026 });
    assert.deepEqual(parseSeason('autumn'), { season: 'fall', year: null });
    assert.equal(parseSeason('someday'), null);
    assert.equal(parseSeason(''), null);
  });

  it('labels a term, leaving out a guessed year', () => {
    assert.equal(termLabel({ season: 'summer', year: 2027, guessed: false }), 'Summer 2027');
    assert.equal(termLabel({ season: 'summer', year: 2027, guessed: true }), 'Summer');
    assert.equal(termLabel({ season: null, year: 2027, guessed: false }), '2027');
    assert.equal(termLabel({ season: null, year: null, guessed: false }), '');
  });
});
