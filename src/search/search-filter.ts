export type SearchIntent = {
  countries: string[];
  facultyTerms: string[];
  budgetUsd: number | null;
};

/** Mid-market, 7 Dec 2026. USD per 1 unit. */
const USD_PER_UNIT: Record<string, number> = {
  USD: 1,
  EUR: 1 / 0.9242,
  GBP: 1 / 0.7703,
  NGN: 1 / 1363.64,
  CAD: 0.72,
  AUD: 0.66,
  NZD: 0.58,
  CHF: 1.13,
  AED: 1 / 3.6725,
};

export function parseSearchIntent(raw: string): SearchIntent | null {
  const cleaned = raw.replace(/```json/gi, '').replace(/```/g, '').trim();
  let json: unknown;
  try {
    json = JSON.parse(cleaned);
  } catch {
    return null;
  }
  if (!json || typeof json !== 'object') return null;
  const obj = json as Record<string, unknown>;
  const countries = asStrings(obj.countries);
  const facultyTerms = asStrings(obj.facultyTerms);
  const budgetNum =
    typeof obj.budgetUsd === 'number' ? obj.budgetUsd : Number(obj.budgetUsd);
  return {
    countries,
    facultyTerms,
    budgetUsd: Number.isFinite(budgetNum) && budgetNum > 0 ? budgetNum : null,
  };
}

function asStrings(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((v): v is string => typeof v === 'string')
    .map((v) => v.trim())
    .filter(Boolean);
}

export function yearlyFeeUsd(school: {
  feeCurrency: string | null;
  feeLo: number | null;
  feeUsdLo: number | null;
}): number | null {
  if (school.feeUsdLo != null && school.feeUsdLo > 0) return school.feeUsdLo;
  if (school.feeLo == null || school.feeLo <= 0) return null;
  const rate = USD_PER_UNIT[(school.feeCurrency ?? 'USD').toUpperCase()] ?? 1;
  return Math.round(school.feeLo * rate);
}

export type FilterableSchool = {
  id: string;
  status: string;
  countries: string[];
  continent?: string | null;
  location: string | null;
  tuitionPeriod?: string | null;
  faculties: string[];
  courses: string[];
  services: string[];
  feeCurrency: string | null;
  feeLo: number | null;
  feeUsdLo: number | null;
};

/**
 * Keep schools the student could actually attend. Empty intent fields do
 * not filter. If a filter removes everyone, that filter is dropped.
 */
export function filterSchools<T extends FilterableSchool>(
  schools: T[],
  intent: SearchIntent,
  limit = 40,
): T[] {
  const open = schools.filter((s) => s.status !== 'Suspended');
  let pool = open;

  if (intent.countries.length) {
    const wanted = intent.countries.map((c) => c.toLowerCase());
    const byPlace = pool.filter((s) => placeMatches(s, wanted));
    if (byPlace.length) pool = byPlace;
  }

  if (intent.facultyTerms.length) {
    const terms = intent.facultyTerms.map((t) => t.toLowerCase());
    const bySubject = pool.filter((s) => subjectMatches(s, terms));
    if (bySubject.length) pool = bySubject;
  }

  if (intent.budgetUsd) {
    const cap = intent.budgetUsd * 1.2;
    const byFee = pool.filter((s) => {
      const period = (s.tuitionPeriod ?? 'year').toLowerCase();
      if (period !== 'year' && period !== 'semester' && period !== 'term') {
        return true;
      }
      const usd = yearlyFeeUsd(s);
      return usd == null || usd <= cap;
    });
    if (byFee.length) pool = byFee;
  }

  return pool.slice(0, limit);
}

function placeMatches(school: FilterableSchool, wanted: string[]): boolean {
  const places = [
    ...school.countries,
    school.continent ?? '',
    school.location ?? '',
  ].map((c) => c.toLowerCase());
  return wanted.some((w) =>
    places.some((p) => p === w || p.includes(w) || w.includes(p)),
  );
}

function subjectMatches(school: FilterableSchool, terms: string[]): boolean {
  const hay = [...school.faculties, ...school.courses, ...school.services]
    .join(' ')
    .toLowerCase();
  return terms.some((t) => hay.includes(t));
}
