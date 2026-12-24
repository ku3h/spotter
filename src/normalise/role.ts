/**
 * What kind of work a job is, from its title (or, when the title doesn't say, its department and team).
 *
 * A title usually names the job first and its subject after: "Software Engineer, Sales Tools", "UX Designer -
 * Generative AI". So the rules read the part before the first comma, dash, bracket or "for" first, then the whole
 * title. They run in order and the first that matches wins, specific before general: "Embedded Software Engineer"
 * is hardware & embedded, "Data Engineer" is data, and a plain "Engineer" ends up as software.
 */
export const ROLES = ['software', 'ml', 'data', 'hardware', 'security', 'quant', 'product', 'design', 'research', 'it', 'engineering', 'business', 'other'] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role, string> = {
  software: 'Software',
  ml: 'AI & ML',
  data: 'Data',
  hardware: 'Hardware & embedded',
  security: 'Security',
  quant: 'Quant & trading',
  product: 'Product',
  design: 'Design',
  research: 'Research',
  it: 'IT',
  engineering: 'Other engineering',
  business: 'Business',
  other: 'Other',
};

// Words are matched whole, case ignored. Other languages' words are there because boards in Germany, Spain, Brazil,
// France and elsewhere write titles in them.
const RULES: [Role, string][] = [
  ['product', 'product manag\\w*|product owner|program manag\\w*|technical program|apm|strategy and product|produktmanagement|product management'],
  ['security', 'security|cyber ?security|cyber|infosec|appsec|offensive|penetration|pentest\\w*|threat|vulnerabilit\\w*|red team|unternehmenssicherheit|informationssicherheit|it-sicherheit|cybersicherheit'],
  ['ml', 'machine learning|ml|mlops|deep learning|computer vision|nlp|natural language|llms?|reinforcement learning|robot learning|perception'],
  ['hardware', 'hardware|embedded|firmware|fpga|asic|silicon|soc|vlsi|rtl|design verification|chips?|semiconductors?|electrical|electronics?|(?<!refrigeration )circuits?|pcb|analog|mixed[- ]signal|robotics|mechatronics|avionics|mems|emc|electromagnetic|sensors?|sensorik|optics|photonics|laser\\w*|rf|antennas?|batter(y|ies|ie)|elektrische\\w*|elektronik\\w*|elektrotechnik|halbleiter\\w*|eletr[oô]nica|electr[oó]nica|électronique'],
  ['design', 'designers?|ux|ui(?! ?(engineer|developer))|user experience|user research\\w*|visual design|graphic\\w*|grafik\\w*|illustrat\\w*|motion design|animat\\w*|artists?|creative|interaction design|game design\\w*|level design\\w*|mediendesign|design(?! ?(engineer\\w*|verification|automation))'],
  ['quant', 'quant|quants|quantitative|traders?|trading|algorithmic trading|market making'],
  ['data', 'data|analytics|business intelligence|bi|power bi|statistics|statistician|daten\\w*'],
  ['software', 'software\\w*|swe|sde|sdet|developers?|programmers?|full[- ]?stack|front[- ]?end|back[- ]?end|frontend|backend|web|mobile|ios|android|devops|sre|site reliability|compilers?|qa|test automation|entwickler\\w*|informatik|programmierung|szoftver\\w*'],
  ['it', 'it|information technology|information systems?|informatique|inform[aá]tica|helpdesk|help desk|desktop support|technical support|tech support|network engineer\\w*|networking|sysadmin|systems? administrator|windows engineer|linux engineer|sap|erp'],
  ['engineering', 'mechanical|civil|chemical|aerospace|manufacturing|industrial engineer\\w*|industrial engineering|process engineer\\w*|materials?|structural|biomedical|environmental|nuclear|hvac|plc|tooling|mou?lds?|mou?lding|refrigeration|thermal|hydraulic\\w*|pneumatic\\w*|design engineer\\w*|maintenance|quality|reliability|automation|lean|six sigma|hse|ehs|health and safety|health, safety|health\\W+safety|arbeitssicherheit|umweltschutz|industri[ae] 4\\.0|industrie 4\\.0|fertigung\\w*|konstruktion|maschinenbau|mechanik\\w*|produktion\\w*|qualit[äa]t\\w*|instandhaltung|werkzeugbau|verfahrenstechnik|prozessentwicklung|automatisierung|automatizace|automa[çc][ãa]o|automatizaci[óo]n|mec[aâá]nica|m[ée]canique|calidad|qualidade|qualité|manufatura|fabricaci[oó]n|producci[oó]n|produ[cç][aã]o|mantenimiento|manuten[cç][aã]o|industrialisation|industrialisierung|\\w*m[ée]rn[öo]k\\w*|ingenieur\\w*|engenharia|ingenier[ií]a'],
  ['business', 'sales|marketing|finance|financial|accounting|accountant|accounts payable|accounts? payable|accounts receivable|legal|counsel|lawyers?|paralegal|recruit\\w*|talent|human resources?|hr|hrbp|people|payroll|purchasing|procurement|supply chain|demand plann\\w*|supply plann\\w*|logistics?|controlling|tax|audit|treasury|compliance|regulatory|policy|government affairs|public affairs|investor relations|investment|banking|communications|public relations|pr|partnerships?|business development|customer success|account executive|account manag\\w*|key account\\w*|sales development|project manag\\w*|projektmanagement|projektleit\\w*|projektcontrolling|gest[ãa]o de projetos|gesti[óo]n de proyectos|gestion de projets?|einkauf|vertrieb|logistik|beschaffung|rechnungswesen|buchhaltung|finanzen|personalwesen|personalmanagement|personalabteilung|unternehmenskommunikation|kommunikation|compras|ventas|vendas|finanzas|finan[cç]as|contabilidad|contabilidade|recursos humanos|log[ií]stica|comercial|comercio exterior|controladoria|achats|ventes|comptabilit[ée]|ressources humaines|logistique|juridique|logisztika\\w*|p[ée]nz[üu]gy\\w*|beszerz[ée]s|kadr|sprzeda[żz]|logistyka|zakupy'],
  ['ml', 'ai|a\\.i\\.|genai|gen ai|generative|agentic|ki|künstliche intelligenz|intelligence artificielle|inteligencia artificial'],
  ['research', 'research\\w*|scientists?|forschung\\w*|wissenschaft\\w*'],
  ['software', 'engineers?|engineering|platform|infrastructure|infra|cloud|systems|technology'],
  ['engineering', 'entwicklung|development engineer'],
  ['business', 'business|operations|strateg\\w*|consult\\w*|customer|assistants?|assistenz|asszisztens|office|admin\\w*|administrat\\w*|coordinator|management|operator|analyst'],
];

// \w only knows ASCII letters, so "qualität\w*" would miss "Qualitätsprüfung": let it take any letter or digit.
const COMPILED: [Role, RegExp][] = RULES.map(([kind, words]) => [
  kind,
  new RegExp(`(?<![\\p{L}\\p{N}])(${words.replaceAll('\\w', '[\\p{L}\\p{N}]')})(?![\\p{L}\\p{N}])`, 'iu'),
]);

/** The kind of work: the title decides, unless it says nothing about it ("Summer Intern"). */
export function role(title: string, department: string | null, team: string | null): Role {
  // "[SO] Intern Software Engineer", "【MA】Logistics": a code in brackets before the title
  const clean = title.replace(/^\s*(\[[^\]]*\]|【[^】]*】|\([^)]*\))\s*/u, '');
  const head = clean.split(/,|\s[-–—|]\s|[([:]|\s(?:for|für|at|bei|pour|para)\s/iu)[0] ?? clean;
  const fromTitle = match(head) ?? match(clean);
  if (fromTitle) return fromTitle;
  // A department called just "Engineering" says engineering, not which kind
  const fromTeam = match([department, team].filter(Boolean).join(' · '), true);
  return fromTeam ?? 'other';
}

function match(text: string, plainEngineeringIsGeneral = false): Role | null {
  if (!text.trim()) return null;
  for (const [i, [kind, pattern]] of COMPILED.entries()) {
    if (pattern.test(text)) return plainEngineeringIsGeneral && i === GENERAL_ENGINEERING ? 'engineering' : kind;
  }
  return null;
}

const GENERAL_ENGINEERING = RULES.findIndex(([, words]) => words.startsWith('engineers?|engineering|platform'));

/** What someone typed for --role: a role's name, or a common other name for one ("ai", "swe"). */
export function parseRole(input: string): Role | null {
  const text = input.trim().toLowerCase();
  const aliases: Record<string, Role> = { ai: 'ml', 'ai-ml': 'ml', 'ai/ml': 'ml', 'machine-learning': 'ml', swe: 'software', sde: 'software', embedded: 'hardware', trading: 'quant', pm: 'product', ux: 'design' };
  if ((ROLES as readonly string[]).includes(text)) return text as Role;
  return aliases[text] ?? null;
}
