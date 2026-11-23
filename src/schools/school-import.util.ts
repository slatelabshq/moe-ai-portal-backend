import { PartnershipType, PartnerStatus } from '@prisma/client';

export function slugifyId(name: string): string {
  return name
    .toLowerCase()
    .replace(/&/g, 'and')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
}

export function listedInToPartnership(
  listedIn: string | undefined,
): PartnershipType {
  return listedIn?.trim() === 'Your list' ? 'Direct' : 'Indirect';
}

export function parseCountries(country: string | undefined): string[] {
  if (!country) return [];
  return country
    .split(/\s*\/\s*/)
    .map((c) => c.trim())
    .filter(Boolean);
}

export function inferServices(level: string | undefined): string[] {
  if (!level) return ["Bachelor's"];
  const l = level.toLowerCase();
  const out = new Set<string>();
  if (/foundation|pathway/i.test(l)) out.add('Pathways');
  if (/bachelor|undergraduate|ug|year|grade|sixth|k.?12|school/i.test(l))
    out.add(/k.?12|grade|year|sixth|10.?12/i.test(l) ? 'K–12' : "Bachelor's");
  if (/master|postgraduate|mba|doctorate/i.test(l)) out.add('Postgraduate');
  if (/summer/i.test(l)) out.add('Summer');
  if (!out.size) out.add("Bachelor's");
  return [...out];
}

export function confidenceScoreFromLabel(label: string | undefined): number {
  if (!label) return 55;
  const s = label.toLowerCase();
  if (s.startsWith('official')) return 92;
  if (s.includes('third-party') || s.includes('third party')) return 58;
  if (s.includes('partial') || s.includes('confirm')) return 65;
  if (s.includes('not found') || s.includes('could not')) return 45;
  return 70;
}

export function defaultStatus(): PartnerStatus {
  return 'Active';
}

export type InstitutionPreview = {
  line: number;
  name: string;
  country: string;
  fees: string;
  partnership: PartnershipType;
  error?: string;
};

/** Map one universities_main.csv row for preview. Does not write. */
export function previewInstitutionRow(
  row: Record<string, string>,
  line: number,
): InstitutionPreview {
  const name =
    row.university_name?.trim() ?? row['INSTITUTION']?.trim() ?? '';
  const country = row.country?.trim() ?? row['COUNTRY']?.trim() ?? '';
  const fees =
    row.fee_source_note?.trim() ??
    row['INTERNATIONAL HEADLINE']?.trim() ??
    (row.intl_tuition_low && row.currency
      ? `${row.currency} ${row.intl_tuition_low}`
      : '');
  const partnership =
    row.partnership === 'Direct' || row.partnership === 'Indirect'
      ? (row.partnership as PartnershipType)
      : listedInToPartnership(row['LISTED IN']);
  return {
    line,
    name,
    country,
    fees,
    partnership,
    error: name ? undefined : 'Missing institution name',
  };
}

/** Rough fee extraction from headline text → USD annual band (prototype parity). */
export function parseFeeUsdBand(headline: string | undefined): {
  lo?: number;
  hi?: number;
  currency?: string;
} {
  if (!headline || /not retrieved/i.test(headline)) return {};
  const currency =
    /€/.test(headline)
      ? 'EUR'
      : /£/.test(headline)
        ? 'GBP'
        : /cad/i.test(headline)
          ? 'CAD'
          : /\$|usd/i.test(headline)
            ? 'USD'
            : undefined;
  const rates: Record<string, number> = {
    USD: 1,
    GBP: 1.27,
    EUR: 1.08,
    CAD: 0.73,
  };
  const nums = [...headline.matchAll(/[\d,]+(?:\.\d+)?/g)]
    .map((m) => parseFloat(m[0].replace(/,/g, '')))
    .filter(
      (n) =>
        n >= 500 &&
        n < 500_000 &&
        !(n >= 1900 && n <= 2100 && Number.isInteger(n)),
    );
  if (!nums.length) return { currency };
  const lo = Math.min(...nums);
  const hi = Math.max(...nums);
  const cur = currency ?? 'GBP';
  const rate = rates[cur] ?? 1;
  const usdLo = Math.round(lo * rate);
  const usdHi = Math.round(hi * rate);
  return { lo: usdLo, hi: usdHi, currency: cur };
}
