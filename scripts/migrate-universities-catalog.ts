/**
 * Build universities_catalog.csv from universities_main.csv (no web calls).
 * Run: cd api && pnpm run migrate:catalog
 */
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'csv-parse/sync';
import {
  CATALOG_HEADERS,
  extractProgrammesFromLevel,
  parseIntlFeeNative,
  primaryCity,
} from '../src/schools/catalog-map';
import { listedInToPartnership } from '../src/schools/school-import.util';

const root = join(process.cwd(), '..');
const src = join(root, 'universities_main.csv');
const out = join(root, 'universities_catalog.csv');

function main() {
  if (!existsSync(src)) {
    console.error('Missing', src);
    process.exit(1);
  }
  let text = readFileSync(src, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = parse(text, {
    columns: true,
    skip_empty_lines: true,
    trim: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  const mapped = rows.map((row) => {
    const level = row.LEVEL?.trim() ?? '';
    const fromLevel = extractProgrammesFromLevel(level);
    const fee = parseIntlFeeNative(row['INTERNATIONAL HEADLINE']);
    const partnership =
      listedInToPartnership(row['LISTED IN']) === 'Direct'
        ? 'Direct'
        : 'Indirect';
    return {
      university_name: row.INSTITUTION?.trim() ?? '',
      country: row.COUNTRY?.trim() ?? '',
      city: primaryCity(row.LOCATION),
      partnership,
      education_level: level,
      programmes_offered: fromLevel.join('; '),
      intl_tuition_low: fee.lo,
      intl_tuition_high: fee.hi,
      currency: fee.currency,
      tuition_period: fee.period,
      website_url: '',
      teaching_languages: /english/i.test(level) ? 'English' : '',
      living_cost_estimate: '',
      fee_source_note: row['INTERNATIONAL HEADLINE']?.trim() ?? '',
      data_confidence: row['DATA CONFIDENCE']?.trim() ?? '',
      enrich_status: 'pending',
      enrich_checked_at: '',
    };
  });

  const esc = (v: string) => {
    if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
    return v;
  };
  const lines = [
    CATALOG_HEADERS.join(','),
    ...mapped.map((r) =>
      CATALOG_HEADERS.map((h) => esc(String(r[h as keyof typeof r] ?? ''))).join(
        ',',
      ),
    ),
  ];
  writeFileSync(out, lines.join('\n') + '\n', 'utf8');
  console.log(`Wrote ${mapped.length} rows to ${out}`);
}

main();