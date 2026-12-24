import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { internship, labelSaysIntern, titleSaysIntern } from '../../src/normalise/internship.ts';

// Every title here is made up for the test, in the shapes real boards use.
const yes = (title: string) => assert.notEqual(titleSaysIntern(title), null, `"${title}" should read as an internship`);
const no = (title: string) => assert.equal(titleSaysIntern(title), null, `"${title}" shouldn't read as an internship`);

describe('titleSaysIntern', () => {
  it('finds the English words, wherever they are in the title', () => {
    for (const t of ['Software Engineer Intern', 'Intern, Data Platform', 'Hardware Engineering Internship', 'Co-op: Mechanical Design', 'Summer Analyst, Markets', 'Working Student - Finance', 'Year in Industry Placement', 'Student Researcher (Robotics)']) yes(t);
  });

  it('finds the words other languages use, German compounds included', () => {
    for (const t of ['Werkstudent Vertrieb (w/m/d)', 'Pflichtpraktikum Logistik', 'Praktikantin Marketing', 'Stagiaire Finance H/F', 'Stage - Ingénieur Qualité', 'Estudiante en prácticas - Calidad', 'Estágio em Engenharia', 'Gyakornok - Pénzügy', 'Staż w dziale IT', 'Tirocinio Marketing']) yes(t);
  });

  it('reads titles in Japanese, Chinese and Korean, which have no spaces between words', () => {
    for (const t of ['データサイエンス インターン', '软件工程实习生', '마케팅 인턴']) yes(t);
  });

  it('treats a season with its year as an internship, unless the job is for graduates', () => {
    yes('Software Engineer - Summer 2027');
    yes('Fall 2026 Quality Engineer');
    no('Sales Associate - Summer 2027 Graduates');
  });

  it('leaves out jobs about interns, and words that only look like one', () => {
    for (const t of ['Internship Program Manager', 'Intern Coordinator', 'University Recruiter, Internships', 'International Sales Manager', 'Internal Audit Lead', 'Early Stage Investor', 'Stage Manager', 'Senior Software Engineer', 'Spring Boot Developer']) no(t);
  });

  it('says which words decided', () => {
    assert.equal(titleSaysIntern('Data Science Intern'), 'intern');
    assert.equal(titleSaysIntern('Werkstudententätigkeit Einkauf'), 'werkstudententätigkeit');
    assert.equal(titleSaysIntern('Summer Analyst'), 'summer analyst');
  });
});

describe('internship', () => {
  const job = (title: string, employment: string | null = null, level: string | null = null) => internship({ title, employment, level });

  it('takes the title or the board’s label, saying which', () => {
    assert.deepEqual(job('Robotics Intern', 'Full-time'), { internship: true, why: 'title: "intern"' });
    assert.deepEqual(job('Software Engineer', 'Summer Internship'), { internship: true, why: 'label: "Summer Internship"' });
    assert.deepEqual(job('Data Analyst', null, 'Internship'), { internship: true, why: 'label: "Internship"' });
    assert.deepEqual(job('Data Analyst', 'Full-time', 'Entry Level'), { internship: false, why: null });
  });

  it('doesn’t trust a label that calls a senior job an internship', () => {
    assert.equal(job('Senior Product Owner', 'Full-time', 'Internship').internship, false);
    assert.equal(job('Mid-Level Support Analyst', null, 'Internship').internship, false);
  });

  it('reads labels the systems write', () => {
    for (const label of ['Intern', 'Internship', 'Internship/Co-op', 'Co-op', 'Summer Internship', 'Praktikum']) assert.equal(labelSaysIntern(label, null), label);
    assert.equal(labelSaysIntern('Full-time', 'Entry Level'), null);
  });
});
