/** Countries, US states, Canadian provinces and big job-market cities, as the boards write them. */

/** Country names and other spellings → ISO 3166 code. Codes themselves are looked up too. */
export const COUNTRIES: Record<string, string> = {
  'united states': 'US', 'united states of america': 'US', usa: 'US', 'u.s.': 'US', 'u.s.a.': 'US', us: 'US',
  canada: 'CA', mexico: 'MX', méxico: 'MX', brazil: 'BR', brasil: 'BR', argentina: 'AR', chile: 'CL',
  colombia: 'CO', peru: 'PE', 'costa rica': 'CR', uruguay: 'UY',
  'united kingdom': 'GB', uk: 'GB', 'u.k.': 'GB', 'great britain': 'GB', england: 'GB', scotland: 'GB', wales: 'GB',
  'northern ireland': 'GB', ireland: 'IE', france: 'FR', germany: 'DE', deutschland: 'DE', netherlands: 'NL',
  'the netherlands': 'NL', holland: 'NL', belgium: 'BE', luxembourg: 'LU', switzerland: 'CH', austria: 'AT',
  spain: 'ES', españa: 'ES', portugal: 'PT', italy: 'IT', italia: 'IT', denmark: 'DK', sweden: 'SE', norway: 'NO',
  finland: 'FI', iceland: 'IS', poland: 'PL', polska: 'PL', czechia: 'CZ', 'czech republic': 'CZ', slovakia: 'SK',
  hungary: 'HU', romania: 'RO', bulgaria: 'BG', greece: 'GR', turkey: 'TR', türkiye: 'TR', turkiye: 'TR',
  ukraine: 'UA', serbia: 'RS', croatia: 'HR', slovenia: 'SI', estonia: 'EE', latvia: 'LV', lithuania: 'LT',
  malta: 'MT', cyprus: 'CY', israel: 'IL', 'united arab emirates': 'AE', uae: 'AE', 'saudi arabia': 'SA',
  qatar: 'QA', egypt: 'EG', 'south africa': 'ZA', nigeria: 'NG', kenya: 'KE', morocco: 'MA', india: 'IN',
  pakistan: 'PK', bangladesh: 'BD', 'sri lanka': 'LK', singapore: 'SG', malaysia: 'MY', thailand: 'TH',
  vietnam: 'VN', 'viet nam': 'VN', philippines: 'PH', indonesia: 'ID', china: 'CN', 'mainland china': 'CN',
  'hong kong': 'HK', 'hong kong sar': 'HK', taiwan: 'TW', japan: 'JP', 'south korea': 'KR', korea: 'KR',
  'republic of korea': 'KR', australia: 'AU', 'new zealand': 'NZ', kuwait: 'KW', bahrain: 'BH', oman: 'OM',
  jordan: 'JO', lebanon: 'LB', liechtenstein: 'LI', monaco: 'MC', kazakhstan: 'KZ', armenia: 'AM', azerbaijan: 'AZ',
  belarus: 'BY', moldova: 'MD', 'bosnia and herzegovina': 'BA', 'north macedonia': 'MK', albania: 'AL',
  montenegro: 'ME', ecuador: 'EC', venezuela: 'VE', guatemala: 'GT', panama: 'PA', 'dominican republic': 'DO',
  jamaica: 'JM', ghana: 'GH', ethiopia: 'ET', rwanda: 'RW', tanzania: 'TZ', uganda: 'UG', tunisia: 'TN',
  algeria: 'DZ', nepal: 'NP', cambodia: 'KH', myanmar: 'MM', macau: 'MO', macao: 'MO', mongolia: 'MN',
  // Three-letter codes some boards use
  can: 'CA', gbr: 'GB', deu: 'DE', fra: 'FR', esp: 'ES', ita: 'IT', nld: 'NL', swe: 'SE', che: 'CH', irl: 'IE',
  pol: 'PL', isr: 'IL', ind: 'IN', jpn: 'JP', kor: 'KR', chn: 'CN', sgp: 'SG', aus: 'AU', bra: 'BR', mex: 'MX',
};

/** The codes in `COUNTRIES`, so "DE" and "Germany" both work. */
export const COUNTRY_CODES = new Set(Object.values(COUNTRIES));

/** US states (and DC, Puerto Rico) by code. */
export const US_STATES: Record<string, string> = {
  AL: 'alabama', AK: 'alaska', AZ: 'arizona', AR: 'arkansas', CA: 'california', CO: 'colorado', CT: 'connecticut',
  DE: 'delaware', FL: 'florida', GA: 'georgia', HI: 'hawaii', ID: 'idaho', IL: 'illinois', IN: 'indiana', IA: 'iowa',
  KS: 'kansas', KY: 'kentucky', LA: 'louisiana', ME: 'maine', MD: 'maryland', MA: 'massachusetts', MI: 'michigan',
  MN: 'minnesota', MS: 'mississippi', MO: 'missouri', MT: 'montana', NE: 'nebraska', NV: 'nevada',
  NH: 'new hampshire', NJ: 'new jersey', NM: 'new mexico', NY: 'new york', NC: 'north carolina', ND: 'north dakota',
  OH: 'ohio', OK: 'oklahoma', OR: 'oregon', PA: 'pennsylvania', RI: 'rhode island', SC: 'south carolina',
  SD: 'south dakota', TN: 'tennessee', TX: 'texas', UT: 'utah', VT: 'vermont', VA: 'virginia', WA: 'washington',
  WV: 'west virginia', WI: 'wisconsin', WY: 'wyoming', DC: 'district of columbia', PR: 'puerto rico',
};

/** Canadian provinces and territories by code. */
export const CA_PROVINCES: Record<string, string> = {
  AB: 'alberta', BC: 'british columbia', MB: 'manitoba', NB: 'new brunswick', NL: 'newfoundland and labrador',
  NS: 'nova scotia', NT: 'northwest territories', NU: 'nunavut', ON: 'ontario', PE: 'prince edward island',
  QC: 'quebec', SK: 'saskatchewan', YT: 'yukon',
};

/**
 * Cities boards often write on their own ("San Francisco", "London"), with the country (and the state or province,
 * for the US and Canada) they mean. Where a name is shared, the biggest job market wins; a board that writes
 * "London, ON" still gets Ontario.
 */
export const CITIES: Record<string, [country: string, region?: string]> = {
  'new york': ['US', 'NY'], 'new york city': ['US', 'NY'], nyc: ['US', 'NY'], brooklyn: ['US', 'NY'], manhattan: ['US', 'NY'],
  'san francisco': ['US', 'CA'], sf: ['US', 'CA'], 'south san francisco': ['US', 'CA'], oakland: ['US', 'CA'],
  'san jose': ['US', 'CA'], 'palo alto': ['US', 'CA'], 'mountain view': ['US', 'CA'], 'menlo park': ['US', 'CA'],
  sunnyvale: ['US', 'CA'], cupertino: ['US', 'CA'], 'santa clara': ['US', 'CA'], 'redwood city': ['US', 'CA'],
  'san mateo': ['US', 'CA'], 'foster city': ['US', 'CA'], 'los angeles': ['US', 'CA'], 'santa monica': ['US', 'CA'],
  irvine: ['US', 'CA'], 'san diego': ['US', 'CA'], seattle: ['US', 'WA'], bellevue: ['US', 'WA'], redmond: ['US', 'WA'],
  kirkland: ['US', 'WA'], portland: ['US', 'OR'], austin: ['US', 'TX'], dallas: ['US', 'TX'], houston: ['US', 'TX'],
  boston: ['US', 'MA'], cambridge: ['US', 'MA'], chicago: ['US', 'IL'], denver: ['US', 'CO'], boulder: ['US', 'CO'],
  atlanta: ['US', 'GA'], miami: ['US', 'FL'], 'washington dc': ['US', 'DC'], 'washington, d.c.': ['US', 'DC'],
  'washington d.c.': ['US', 'DC'], philadelphia: ['US', 'PA'], pittsburgh: ['US', 'PA'], 'salt lake city': ['US', 'UT'],
  phoenix: ['US', 'AZ'], minneapolis: ['US', 'MN'], detroit: ['US', 'MI'], 'ann arbor': ['US', 'MI'], nashville: ['US', 'TN'],
  raleigh: ['US', 'NC'], durham: ['US', 'NC'], 'jersey city': ['US', 'NJ'], princeton: ['US', 'NJ'],
  toronto: ['CA', 'ON'], waterloo: ['CA', 'ON'], ottawa: ['CA', 'ON'], montreal: ['CA', 'QC'], montréal: ['CA', 'QC'],
  vancouver: ['CA', 'BC'], calgary: ['CA', 'AB'],
  london: ['GB'], manchester: ['GB'], edinburgh: ['GB'], dublin: ['IE'], paris: ['FR'], lyon: ['FR'], berlin: ['DE'],
  munich: ['DE'], münchen: ['DE'], hamburg: ['DE'], frankfurt: ['DE'], stuttgart: ['DE'], amsterdam: ['NL'],
  brussels: ['BE'], zurich: ['CH'], zürich: ['CH'], geneva: ['CH'], vienna: ['AT'], wien: ['AT'], madrid: ['ES'],
  barcelona: ['ES'], lisbon: ['PT'], milan: ['IT'], copenhagen: ['DK'], aarhus: ['DK'], stockholm: ['SE'], oslo: ['NO'],
  helsinki: ['FI'], warsaw: ['PL'], krakow: ['PL'], kraków: ['PL'], prague: ['CZ'], budapest: ['HU'], bucharest: ['RO'],
  belgrade: ['RS'], athens: ['GR'], istanbul: ['TR'], 'tel aviv': ['IL'], dubai: ['AE'],
  bangalore: ['IN'], bengaluru: ['IN'], hyderabad: ['IN'], pune: ['IN'], mumbai: ['IN'], chennai: ['IN'],
  'new delhi': ['IN'], delhi: ['IN'], gurgaon: ['IN'], gurugram: ['IN'], noida: ['IN'],
  singapore: ['SG'], 'hong kong': ['HK'], shanghai: ['CN'], beijing: ['CN'], shenzhen: ['CN'], taipei: ['TW'],
  tokyo: ['JP'], osaka: ['JP'], seoul: ['KR'], sydney: ['AU'], melbourne: ['AU'], auckland: ['NZ'],
  'são paulo': ['BR'], 'mexico city': ['MX'], 'buenos aires': ['AR'], bogotá: ['CO'],
  'bay area': ['US', 'CA'], 'sf bay area': ['US', 'CA'], 'san francisco bay area': ['US', 'CA'], 'silicon valley': ['US', 'CA'],
  emeryville: ['US', 'CA'], 'san bruno': ['US', 'CA'], burlingame: ['US', 'CA'], fremont: ['US', 'CA'],
  pasadena: ['US', 'CA'], 'culver city': ['US', 'CA'], 'el segundo': ['US', 'CA'], 'long beach': ['US', 'CA'],
  sacramento: ['US', 'CA'], 'san antonio': ['US', 'TX'], plano: ['US', 'TX'], 'fort worth': ['US', 'TX'],
  columbus: ['US', 'OH'], cleveland: ['US', 'OH'], cincinnati: ['US', 'OH'], indianapolis: ['US', 'IN'],
  charlotte: ['US', 'NC'], orlando: ['US', 'FL'], tampa: ['US', 'FL'], 'st. louis': ['US', 'MO'], 'kansas city': ['US', 'MO'],
  'las vegas': ['US', 'NV'], baltimore: ['US', 'MD'], milwaukee: ['US', 'WI'], madison: ['US', 'WI'],
  'new orleans': ['US', 'LA'], honolulu: ['US', 'HI'], reston: ['US', 'VA'], arlington: ['US', 'VA'], mclean: ['US', 'VA'],
  scottsdale: ['US', 'AZ'], tempe: ['US', 'AZ'], lehi: ['US', 'UT'], provo: ['US', 'UT'], boise: ['US', 'ID'],
  hoboken: ['US', 'NJ'], stamford: ['US', 'CT'], 'new haven': ['US', 'CT'], providence: ['US', 'RI'], waltham: ['US', 'MA'],
  somerville: ['US', 'MA'], winnipeg: ['CA', 'MB'], halifax: ['CA', 'NS'], edmonton: ['CA', 'AB'], 'quebec city': ['CA', 'QC'],
  reykjavik: ['IS'], sofia: ['BG'], riyadh: ['SA'], doha: ['QA'], 'abu dhabi': ['AE'], cairo: ['EG'], lagos: ['NG'],
  nairobi: ['KE'], 'cape town': ['ZA'], johannesburg: ['ZA'], 'kuala lumpur': ['MY'], penang: ['MY'], bangkok: ['TH'],
  jakarta: ['ID'], manila: ['PH'], 'ho chi minh city': ['VN'], hanoi: ['VN'], kyiv: ['UA'], vilnius: ['LT'],
  riga: ['LV'], tallinn: ['EE'], rotterdam: ['NL'], eindhoven: ['NL'], 'the hague': ['NL'], antwerp: ['BE'],
  lausanne: ['CH'], basel: ['CH'], cologne: ['DE'], köln: ['DE'], düsseldorf: ['DE'], leipzig: ['DE'], dresden: ['DE'],
  nuremberg: ['DE'], karlsruhe: ['DE'], toulouse: ['FR'], marseille: ['FR'], grenoble: ['FR'], bordeaux: ['FR'],
  valencia: ['ES'], seville: ['ES'], porto: ['PT'], turin: ['IT'], rome: ['IT'], bologna: ['IT'], gothenburg: ['SE'],
  malmö: ['SE'], espoo: ['FI'], wrocław: ['PL'], gdańsk: ['PL'], brno: ['CZ'], bratislava: ['SK'], zagreb: ['HR'],
  ljubljana: ['SI'], haifa: ['IL'], jerusalem: ['IL'], ahmedabad: ['IN'], kolkata: ['IN'], chandigarh: ['IN'],
  karachi: ['PK'], lahore: ['PK'], dhaka: ['BD'], colombo: ['LK'], guangzhou: ['CN'], hangzhou: ['CN'], chengdu: ['CN'],
  suzhou: ['CN'], hsinchu: ['TW'], nagoya: ['JP'], fukuoka: ['JP'], kyoto: ['JP'], yokohama: ['JP'], busan: ['KR'],
  brisbane: ['AU'], perth: ['AU'], adelaide: ['AU'], canberra: ['AU'], wellington: ['NZ'], 'rio de janeiro': ['BR'],
  'belo horizonte': ['BR'], curitiba: ['BR'], campinas: ['BR'], guadalajara: ['MX'], monterrey: ['MX'], medellín: ['CO'],
  lima: ['PE'], montevideo: ['UY'],
  // Short forms some boards use
  sea: ['US', 'WA'], chi: ['US', 'IL'], atl: ['US', 'GA'], ssf: ['US', 'CA'], tor: ['CA', 'ON'], cdmx: ['MX'],
  dc: ['US', 'DC'], 'west palm beach': ['US', 'FL'], 'dallas-fort worth': ['US', 'TX'],
};

/** The same city under another name, without accents: searches use the first name. */
export const CITY_ALIASES: Record<string, string> = {
  'new york city': 'new york', nyc: 'new york', manhattan: 'new york', sf: 'san francisco', bengaluru: 'bangalore',
  gurugram: 'gurgaon', munchen: 'munich', wien: 'vienna', koln: 'cologne', 'washington, d.c.': 'washington dc',
  'washington d.c.': 'washington dc', 'bay area': 'san francisco', 'sf bay area': 'san francisco',
  'san francisco bay area': 'san francisco', 'silicon valley': 'san francisco', 'ho chi minh': 'ho chi minh city',
  saigon: 'ho chi minh city', kiev: 'kyiv', sea: 'seattle', chi: 'chicago', atl: 'atlanta',
  ssf: 'south san francisco', tor: 'toronto', cdmx: 'mexico city', dc: 'washington dc', 'dallas-fort worth': 'dallas',
  'dallas fort worth': 'dallas',
};

/** Parts of a location that aren't a place: world regions, office words, "Multiple locations". */
export const NOT_PLACES = new Set([
  'amer', 'namer', 'americas', 'north america', 'noram', 'na', 'latam', 'emea', 'europe', 'eu', 'apac', 'apj', 'asia',
  'asia pacific', 'global', 'worldwide', 'international', 'anywhere', 'multiple locations', 'various', 'various locations',
  'multiple', 'hybrid', 'in-office', 'in office', 'office', 'onsite', 'on-site', 'on site', 'hq', 'headquarters',
  'field', 'home', 'home based', 'home-based', 'flexible', 'select locations', 'travel-required', 'travel required',
  'middle east', 'n/a', 'location', 'locations', 'tbd', 'tba', 'nationwide', 'other', 'others',
]);
