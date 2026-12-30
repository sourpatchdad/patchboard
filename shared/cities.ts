// Cities people look for that have no time zone named after them, each with
// the one it keeps. The rest come from the browser's own list of zones, which
// has a city for most of them. Nothing here is asked of the internet.
// One line a zone: the zone, then its cities, a country or state after a slash.

const TABLE = `
America/New_York: Boston/Massachusetts, Washington/D.C., Philadelphia/Pennsylvania, Atlanta/Georgia, Miami/Florida, Orlando/Florida, Tampa/Florida, Charlotte/North Carolina, Raleigh/North Carolina, Pittsburgh/Pennsylvania, Baltimore/Maryland, Cleveland/Ohio, Columbus/Ohio, Cincinnati/Ohio, Buffalo/New York, Richmond/Virginia, Jacksonville/Florida, Hartford/Connecticut
America/Chicago: Dallas/Texas, Houston/Texas, Austin/Texas, San Antonio/Texas, Fort Worth/Texas, Minneapolis/Minnesota, St. Louis/Missouri, Kansas City/Missouri, New Orleans/Louisiana, Memphis/Tennessee, Nashville/Tennessee, Milwaukee/Wisconsin, Madison/Wisconsin, Oklahoma City/Oklahoma, Tulsa/Oklahoma, Omaha/Nebraska, Des Moines/Iowa, Birmingham/Alabama
America/Denver: Salt Lake City/Utah, Albuquerque/New Mexico, Santa Fe/New Mexico, Colorado Springs/Colorado, El Paso/Texas, Billings/Montana, Cheyenne/Wyoming
America/Phoenix: Tucson/Arizona, Scottsdale/Arizona
America/Los_Angeles: San Francisco/California, San Diego/California, San Jose/California, Sacramento/California, Oakland/California, Seattle/Washington, Portland/Oregon, Las Vegas/Nevada, Reno/Nevada, Spokane/Washington
Pacific/Honolulu: Hawaii/United States, Maui/Hawaii
America/Toronto: Ottawa/Canada, Montreal/Canada, Quebec City/Canada, Hamilton/Canada
America/Edmonton: Calgary/Canada, Banff/Canada
America/Vancouver: Victoria/Canada, Whistler/Canada
America/Mexico_City: Guadalajara/Mexico, Puebla/Mexico
America/Sao_Paulo: Rio de Janeiro/Brazil, Brasilia/Brazil, Belo Horizonte/Brazil, Curitiba/Brazil, Porto Alegre/Brazil
America/Bogota: Medellin/Colombia, Cali/Colombia
America/Lima: Cusco/Peru
America/Guayaquil: Quito/Ecuador
America/Santiago: Valparaiso/Chile
America/Argentina/Buenos_Aires: Rosario/Argentina
Europe/London: Edinburgh/Scotland, Glasgow/Scotland, Manchester/England, Birmingham/England, Liverpool/England, Leeds/England, Bristol/England, Oxford/England, Cambridge/England, Cardiff/Wales
Europe/Dublin: Cork/Ireland, Galway/Ireland
Europe/Paris: Lyon/France, Marseille/France, Nice/France, Toulouse/France, Bordeaux/France, Lille/France, Strasbourg/France
Europe/Berlin: Munich/Germany, Hamburg/Germany, Frankfurt/Germany, Cologne/Germany, Stuttgart/Germany, Dusseldorf/Germany, Leipzig/Germany, Dresden/Germany, Nuremberg/Germany, Hanover/Germany
Europe/Madrid: Barcelona/Spain, Valencia/Spain, Seville/Spain, Malaga/Spain, Bilbao/Spain
Europe/Rome: Milan/Italy, Venice/Italy, Florence/Italy, Naples/Italy, Turin/Italy, Bologna/Italy
Europe/Lisbon: Porto/Portugal
Europe/Amsterdam: Rotterdam/Netherlands, The Hague/Netherlands, Utrecht/Netherlands, Eindhoven/Netherlands
Europe/Brussels: Antwerp/Belgium, Ghent/Belgium, Bruges/Belgium
Europe/Zurich: Geneva/Switzerland, Basel/Switzerland, Bern/Switzerland, Lausanne/Switzerland
Europe/Vienna: Salzburg/Austria, Innsbruck/Austria, Graz/Austria
Europe/Stockholm: Gothenburg/Sweden, Malmo/Sweden
Europe/Oslo: Bergen/Norway, Trondheim/Norway
Europe/Copenhagen: Aarhus/Denmark
Europe/Helsinki: Tampere/Finland, Turku/Finland
Europe/Warsaw: Krakow/Poland, Gdansk/Poland, Wroclaw/Poland
Europe/Prague: Brno/Czechia
Europe/Athens: Thessaloniki/Greece
Europe/Moscow: St. Petersburg/Russia
Europe/Istanbul: Ankara/Turkey, Izmir/Turkey, Antalya/Turkey
Asia/Jerusalem: Tel Aviv/Israel, Haifa/Israel
Africa/Johannesburg: Cape Town/South Africa, Durban/South Africa, Pretoria/South Africa
Africa/Cairo: Alexandria/Egypt
Africa/Casablanca: Marrakesh/Morocco, Rabat/Morocco
Africa/Lagos: Abuja/Nigeria
Africa/Nairobi: Mombasa/Kenya
Asia/Dubai: Abu Dhabi/United Arab Emirates
Asia/Riyadh: Jeddah/Saudi Arabia, Mecca/Saudi Arabia
Asia/Qatar: Doha/Qatar
Asia/Karachi: Lahore/Pakistan, Islamabad/Pakistan
Asia/Kolkata: Kolkata/India, Mumbai/India, Delhi/India, New Delhi/India, Bangalore/India, Bengaluru/India, Hyderabad/India, Chennai/India, Pune/India, Ahmedabad/India, Goa/India, Calcutta/India
Asia/Shanghai: Beijing/China, Shenzhen/China, Guangzhou/China, Chengdu/China, Hangzhou/China, Wuhan/China, Nanjing/China
Asia/Tokyo: Osaka/Japan, Kyoto/Japan, Yokohama/Japan, Nagoya/Japan, Sapporo/Japan, Fukuoka/Japan, Hiroshima/Japan
Asia/Seoul: Busan/South Korea, Incheon/South Korea
Asia/Bangkok: Chiang Mai/Thailand, Phuket/Thailand, Hanoi/Vietnam
Asia/Ho_Chi_Minh: Ho Chi Minh City/Vietnam, Saigon/Vietnam, Da Nang/Vietnam
Asia/Makassar: Bali/Indonesia, Denpasar/Indonesia
Asia/Jakarta: Bandung/Indonesia, Surabaya/Indonesia
Asia/Manila: Cebu/Philippines, Quezon City/Philippines
Asia/Kuala_Lumpur: Penang/Malaysia
Asia/Kathmandu: Kathmandu/Nepal, Pokhara/Nepal
Asia/Yangon: Yangon/Myanmar, Mandalay/Myanmar
Europe/Kiev: Kyiv/Ukraine, Lviv/Ukraine, Odesa/Ukraine
Australia/Sydney: Canberra/Australia, Newcastle/Australia
Australia/Brisbane: Gold Coast/Australia, Cairns/Australia
Australia/Melbourne: Geelong/Australia
Pacific/Auckland: Wellington/New Zealand, Christchurch/New Zealand, Queenstown/New Zealand
`;

export interface City {
  name: string;
  /** Its country, or its state, or the part of the world its zone is filed under. */
  where: string;
  zone: string;
}

export const CITIES: City[] = TABLE.trim()
  .split('\n')
  .flatMap((line) => {
    const at = line.indexOf(': ');
    const zone = line.slice(0, at);
    return line
      .slice(at + 2)
      .split(', ')
      .map((c) => ({ name: c.slice(0, c.indexOf('/')), where: c.slice(c.indexOf('/') + 1), zone }));
  });

const plain = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[._/-]+/g, ' ').replace(/\s+/g, ' ').trim();

/** A zone's own city: "America/Argentina/Buenos_Aires" is Buenos Aires. */
const ofZone = (zone: string): City => {
  const parts = zone.replace(/_/g, ' ').split('/');
  return { name: parts.at(-1)!, where: parts.slice(0, -1).join(', '), zone };
};

const canonical = (zone: string) => {
  try {
    return new Intl.DateTimeFormat('en', { timeZone: zone }).resolvedOptions().timeZone;
  } catch {
    return zone;
  }
};

/** A zone's country, in this language and in English. */
export interface Land {
  name: string;
  en: string;
}

/** The country each zone belongs to, where the runtime can say. A browser that can't leaves the part of the world. */
export function landsOf(language: string | undefined): Map<string, Land> {
  const out = new Map<string, Land>();
  try {
    const [here, en] = [language, 'en'].map((l) => new Intl.DisplayNames(l, { type: 'region', fallback: 'none' }));
    const letters = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'];
    for (const code of letters.flatMap((a) => letters.map((b) => a + b))) {
      const name = en.of(code);
      if (!name) continue;
      const land = new Intl.Locale(`und-${code}`) as Intl.Locale & { getTimeZones?: () => string[] | undefined; timeZones?: string[] };
      // A country that is no more goes by the one it became.
      if (land.region !== code) continue;
      for (const zone of land.getTimeZones?.() ?? land.timeZones ?? []) if (!out.has(zone)) out.set(zone, { name: here.of(code) ?? name, en: name });
    }
  } catch {}
  return out;
}

/**
 * The cities that match what was typed, best first: a name that starts with
 * it, then a word in one that does, then a country, state or zone that holds it.
 * `lands` names each zone's country: "Japan" finds Tokyo.
 */
export function findCities(typed: string, zones: string[], most = 6, lands?: Map<string, Land>): City[] {
  const q = plain(typed);
  if (!q) return [];
  // Between two as good, the zone that speaks for more cities comes first: Paris before Paramaribo.
  const big = new Set(CITIES.map((c) => c.zone));
  const own = zones.filter((z) => z.includes('/') && !z.startsWith('Etc/'));
  const landOf = (zone: string) => lands?.get(zone) ?? lands?.get(canonical(zone));
  const inLand = (z: string): City => ({ ...ofZone(z), where: landOf(z)?.name ?? ofZone(z).where });
  // The table's countries are in English. One the runtime can name goes by this language's word for it.
  const here = (c: City): City => (landOf(c.zone)?.en === c.where ? { ...c, where: landOf(c.zone)!.name } : c);
  const all = [...own.filter((z) => big.has(z)).map(inLand), ...(lands?.size ? CITIES.map(here) : CITIES), ...own.filter((z) => !big.has(z)).map(inLand)];
  const rank = (c: City) => {
    const name = plain(c.name);
    if (name === q) return 0;
    if (plain(c.where) === q || plain(landOf(c.zone)?.en ?? '') === q) return 1;
    if (name.startsWith(q)) return 1;
    if (` ${name}`.includes(` ${q}`)) return 2;
    if (q.length < 3) return 9;
    if (`${name} ${plain(c.where)}`.startsWith(q)) return 2;
    if (` ${plain(c.where)}`.includes(` ${q}`)) return 3;
    return plain(c.zone).includes(q) ? 4 : 9;
  };
  const seen = new Set<string>();
  const hits = all.map((c, i) => ({ c, i, r: rank(c) }));
  const best = Math.min(9, ...hits.map((x) => x.r));
  return hits
    // A zone's own name counts only when no city goes by what was typed.
    .filter((x) => x.r < (best < 3 ? 4 : 9))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.c)
    // A runtime can list a zone by its old name (Asia/Calcutta), where the table has the city too.
    .filter((c) => {
      const key = `${plain(c.name)} ${canonical(c.zone)}`;
      return !seen.has(key) && !!seen.add(key);
    })
    .slice(0, most);
}

/** How a place is saved: the zone alone when it carries the city's name, "Dallas=America/Chicago" otherwise. */
export const placeLine = (name: string, zone: string): string => {
  // An equals sign or a comma would end the name early, and 80 characters is all a line may be.
  const label = name.replace(/[=,\n]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 79 - zone.length);
  return label && label !== ofZone(zone).name ? `${label}=${zone}` : zone;
};
