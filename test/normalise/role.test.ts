import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseRole, role } from '../../src/normalise/role.ts';

const is = (title: string, expected: string, department: string | null = null) => assert.equal(role(title, department, null), expected, title);

describe('role', () => {
  it('sorts the common titles', () => {
    is('Senior Software Engineer', 'software');
    is('Machine Learning Engineer Intern', 'ml');
    is('Data Engineer Intern', 'data');
    is('Embedded Software Engineer', 'hardware');
    is('Security Engineer, Detection', 'security');
    is('Quantitative Trader Intern', 'quant');
    is('Product Manager Intern', 'product');
    is('Product Designer', 'design');
    is('UX Researcher', 'design');
    is('Research Scientist, Biology', 'research');
    is('IT Support Intern', 'it');
    is('Mechanical Engineering Co-op', 'engineering');
    is('Marketing Intern', 'business');
  });

  it('reads the job before its subject', () => {
    is('Software Engineer, Sales Tools', 'software');
    is('UX Designer - Generative AI', 'design');
    is('Sales Engineer (Industrial Sensors)', 'business');
  });

  it('reads job words in other languages', () => {
    is('Werkstudent Einkauf', 'business');
    is('Praktikum Softwareentwicklung', 'software');
    is('Estágio em Engenharia Mecânica', 'engineering');
    is('Estudiante en prácticas - Calidad', 'engineering');
  });

  it('reads words with accents in them whole', () => {
    is('Gépészmérnök gyakornok', 'engineering');
    is('Werkstudent Qualitätsprüfung', 'engineering');
    is('Szoftvertesztelő gyakornok', 'software');
  });

  it('knows a few words that mean different things in a factory', () => {
    is('TPM & Maintenance Intern', 'engineering');
    is('Intern, Garden Tools Division', 'other');
    is('PLC Programming Intern', 'engineering');
    is('EMC Compliance Engineer', 'hardware');
  });

  it('falls back on the department when the title says nothing about the work', () => {
    is('Summer Intern', 'data', 'Data Science');
    is('Summer Intern', 'engineering', 'Engineering');
    is('Summer Intern', 'other');
  });

  it('reads what someone types for --role', () => {
    assert.equal(parseRole('software'), 'software');
    assert.equal(parseRole('AI'), 'ml');
    assert.equal(parseRole('swe'), 'software');
    assert.equal(parseRole('chef'), null);
  });
});
