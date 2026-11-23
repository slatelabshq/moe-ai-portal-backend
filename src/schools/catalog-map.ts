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