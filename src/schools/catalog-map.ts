import { PartnershipType, PartnerStatus } from '@prisma/client';
import {
  confidenceScoreFromLabel,
  defaultStatus,
  inferServices,
  listedInToPartnership,
  parseCountries,
  parseFeeUsdBand,
  slugifyId,
} from './school-import.util';

export const CATALOG_HEADERS = [
  'university_name',
  'country',
  'city',
  'partnership',
  'education_level',
  'programmes_offered',
  'intl_tuition_low',
  'intl_tuition_high',
  'currency',
  'tuition_period',
  'website_url',
  'teaching_languages',
  'living_cost_estimate',
  'fee_source_note',
  'data_confidence',
  'enrich_status',
  'enrich_checked_at',
] as const;

const LEVEL_STOP = new Set(
  [
    'foundation',
    'undergraduate',
    'postgraduate',
    'bachelor',
    'master',
    'doctorate',
    'research',
    'vocational',
    'english-taught',
    'english taught',
    'study abroad',
    'mba',
    'pathways',
    'pathway',
    'ug',
    'pg',
    'high school',
    'grades 10-12',
    'year 11',
    'sixth form',
    'university transfer',
    'esl',
    'eap',
    'upgrading',
    'work-study',
    'bac+5',
    'bachelor to bac+5',
    'general average',
    'english proficiency',
  ].map((s) => s.toLowerCase()),
);

/** Pull real subjects named in a LEVEL cell (e.g. Medicine, Dentistry). */
export function extractProgrammesFromLevel(level: string | undefined): string[] {
  if (!level?.trim()) return [];
  const parts = level.split(/[,;]/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  for (const p of parts) {
    const low = p.toLowerCase().replace(/\([^)]*\)/g, '').trim();
    if (!low || LEVEL_STOP.has(low)) continue;
    if (/^\d/.test(low)) continue;
    if (low.length < 3) continue;
    out.push(p.replace(/\s+/g, ' ').trim());
  }
  return [...new Set(out)];
}

export function primaryCity(location: string | undefined): string {
  if (!location?.trim()) return '';
  let s = location.split(';')[0]?.trim() ?? '';
  s = s.split('(')[0]?.trim() ?? '';
  const first = s.split(',')[0]?.trim() ?? s;
  return first.length > 80 ? first.slice(0, 80) : first;
}

export function parseIntlFeeNative(headline: string | undefined): {
  lo: string;
  hi: string;
  currency: string;
  period: string;
} {
  const empty = { lo: '', hi: '', currency: '', period: 'year' };
  if (!headline?.trim() || /not retrieved/i.test(headline)) return empty;
  const currency = /€/.test(headline)
    ? 'EUR'
    : /£/.test(headline)
      ? 'GBP'
      : /cad/i.test(headline)
        ? 'CAD'
        : /aed/i.test(headline)
          ? 'AED'
          : /\$|usd/i.test(headline)
            ? 'USD'
            : '';
  const period = /per credit/i.test(headline)
    ? 'credit'
    : /\btotal\b/i.test(headline)
      ? 'programme'
      : 'year';
  const nums = [...headline.matchAll(/[\d,]+(?:\.\d+)?/g)]
    .map((m) => m[0].replace(/,/g, ''))
    .filter((n) => {
      const x = parseFloat(n);
      return x >= 500 && x < 500_000 && !(x >= 1900 && x <= 2100);
    });
  if (!nums.length) return { ...empty, currency, period };
  const lo = Math.min(...nums.map(Number));
  const hi = Math.max(...nums.map(Number));
  return {
    lo: String(lo),
    hi: String(hi),
    currency,
    period,
  };
}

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

/** "9,000." or "Not published" → number or null. */
export function parseCatalogAmount(value: string | undefined): number | null {
  if (!value?.trim()) return null;
  const s = value.trim();
  if (/not published|open-ended|not found|unknown/i.test(s)) return null;
  const n = Number(s.replace(/,/g, '').replace(/\.$/, ''));
  if (!Number.isFinite(n)) return null;
  return Math.round(n);
}

export function servicesFromEducationLevel(level: string | undefined): string[] {
  if (!level?.trim()) return ["Bachelor's"];
  const out = new Set<string>();
  for (const part of level.split(';')) {
    const l = part.trim().toLowerCase();
    if (!l) continue;
    if (l.includes('summer')) out.add('Summer');
    else if (
      l.includes('secondary') ||
      l.includes('primary') ||
      l.includes('k-12') ||
      l.includes('k–12')
    )
      out.add('K–12');
    else if (l.includes('foundation') || l.includes('pathway') || l.includes('language') || l.includes('diploma'))
      out.add('Pathways');
    else if (
      l.includes('postgraduate') ||
      l.includes('doctorate') ||
      l.includes('professional')
    )
      out.add('Postgraduate');
    else if (l.includes('undergraduate') || l.includes('bachelor'))
      out.add("Bachelor's");
  }
  if (!out.size) out.add("Bachelor's");
  return [...out];
}

export function isAiPortalRow(row: Record<string, string>): boolean {
  return Boolean(row.university_name?.trim() && row.continent !== undefined);
}

export function mapAiPortalRow(row: Record<string, string>) {
  const name = row.university_name.trim();
  const partnership: PartnershipType =
    row.partnership?.trim().toLowerCase() === 'direct' ? 'Direct' : 'Indirect';
  const programmes = (row.programmes_offered ?? '')
    .split(';')
    .map((p) => p.trim())
    .filter((p) => p && !/^unknown/i.test(p));
  const currencyRaw = row.currency?.trim() ?? '';
  const currency = /not published/i.test(currencyRaw) ? null : currencyRaw || null;
  const periodRaw = row.tuition_period?.trim() ?? '';
  const tuitionPeriod = /not published/i.test(periodRaw) ? null : periodRaw || null;
  const lo = parseCatalogAmount(row.intl_tuition_low);
  const hi = parseCatalogAmount(row.intl_tuition_high) ?? lo;
  const rate = currency ? (USD_PER_UNIT[currency.toUpperCase()] ?? 1) : 1;
  const website = row.website_url?.trim() ?? '';
  const living = row.living_cost_estimate?.trim() ?? '';
  return {
    id: slugifyId(name),
    name,
    partnership,
    status: defaultStatus() as PartnerStatus,
    continent: row.continent?.trim() || null,
    countries: parseCountries(row.country),
    location: row.city?.trim() || null,
    level: row.education_level?.trim() || null,
    courses: programmes,
    faculties: programmes.filter((p) =>
      /medicine|law|engineering|business|health|computer|nursing|pharmacy|dentistry|psychology/i.test(
        p,
      ),
    ),
    services: servicesFromEducationLevel(row.education_level),
    intlFeeHeadline:
      lo != null && currency
        ? `${currency} ${lo.toLocaleString('en-GB')}${
            hi != null && hi !== lo ? `–${hi.toLocaleString('en-GB')}` : ''
          }${tuitionPeriod ? ` per ${tuitionPeriod}` : ''}`
        : null,
    verifyLink: website.startsWith('http') ? website : null,
    feeCurrency: currency,
    tuitionPeriod,
    livingCostNote: living || null,
    feeLo: lo,
    feeHi: hi,
    feeUsdLo: lo != null ? Math.round(lo * rate) : null,
    feeUsdHi: hi != null ? Math.round(hi * rate) : null,
    confidenceScore: lo != null ? 90 : 55,
    dataConfidence: lo != null ? 'From universities_ai_portal.csv' : 'Fee not published',
    listedIn: partnership === 'Direct' ? 'Your list' : null,
    raw: row as unknown as Record<string, string>,
  };
}

export function isCatalogRow(row: Record<string, string>): boolean {
  return (
    Boolean(row.university_name?.trim()) &&
    row.INSTITUTION === undefined &&
  row.COUNTRY === undefined
  );
}

export function mapCatalogRowToSchool(row: Record<string, string>) {
  const name = (row.university_name ?? row.UNIVERSITY_NAME ?? '').trim();
  const partnershipRaw =
    row.partnership?.trim() || row['LISTED IN']?.trim() || '';
  const partnership: PartnershipType =
    partnershipRaw === 'Direct' || partnershipRaw === 'Indirect'
      ? (partnershipRaw as PartnershipType)
      : listedInToPartnership(partnershipRaw);
  const countries = parseCountries(row.country ?? row.COUNTRY);
  const programmes = (row.programmes_offered ?? '')
    .split(';')
    .map((p) => p.trim())
    .filter(Boolean);
  const level = row.education_level?.trim() || null;
  const feeHeadline = row.fee_source_note?.trim() || '';
  const intlHeadline =
    row.intl_tuition_low && row.currency
      ? `${row.currency} ${row.intl_tuition_low}${
          row.intl_tuition_high && row.intl_tuition_high !== row.intl_tuition_low
            ? ` – ${row.intl_tuition_high}`
            : ''
        } per ${row.tuition_period || 'year'}`
      : feeHeadline;
  const fee = parseFeeUsdBand(intlHeadline || feeHeadline);
  const loNat = row.intl_tuition_low ? Number(row.intl_tuition_low) : null;
  const hiNat = row.intl_tuition_high
    ? Number(row.intl_tuition_high)
    : loNat;
  return {
    id: slugifyId(name),
    name,
    partnership,
    status: defaultStatus() as PartnerStatus,
    countries,
    location: row.city?.trim() || null,
    level,
    courses: programmes,
    faculties: programmes.filter((p) =>
      /medicine|law|engineering|business|health|computer|nursing|pharmacy|dentistry/i.test(
        p,
      ),
    ),
    services: inferServices(level ?? undefined),
    intlFeeHeadline: intlHeadline || null,
    dataConfidence: row.data_confidence?.trim() || null,
    listedIn: partnership === 'Direct' ? 'Your list' : null,
    verifyLink: row.website_url?.trim() || null,
    feeCurrency: row.currency?.trim() || fee.currency || null,
    feeLo: loNat,
    feeHi: hiNat,
    feeUsdLo: fee.lo ?? null,
    feeUsdHi: fee.hi ?? fee.lo ?? null,
    confidenceScore: confidenceScoreFromLabel(row.data_confidence),
    overview: row.teaching_languages
      ? `Teaching languages: ${row.teaching_languages}`
      : null,
  };
}