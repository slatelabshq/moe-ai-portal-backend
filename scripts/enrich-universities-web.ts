/**
 * Web enrichment for universities_catalog.csv — DuckDuckGo hint + page fetch + Groq.
 * Run: cd api && pnpm run enrich:catalog
 * Options: --limit 20 --offset 0 --force
 */
import { config } from 'dotenv';
import { existsSync, readFileSync, writeFileSync } from 'fs';
import { join } from 'path';
import { parse } from 'csv-parse/sync';
import { CATALOG_HEADERS } from '../src/schools/catalog-map';
import { GroqService } from '../src/groq/groq.service';
import { ConfigService } from '@nestjs/config';

config();

const root = join(process.cwd(), '..');
const catalog = join(root, 'universities_catalog.csv');

function parseArgs() {
  const limit = Number(process.argv.find((a) => a.startsWith('--limit='))?.split('=')[1] ?? 25);
  const offset = Number(process.argv.find((a) => a.startsWith('--offset='))?.split('=')[1] ?? 0);
  const force = process.argv.includes('--force');
  return { limit, offset, force };
}

function esc(v: string) {
  if (/[",\n]/.test(v)) return `"${v.replace(/"/g, '""')}"`;
  return v;
}

function writeCsv(rows: Record<string, string>[]) {
  const lines = [
    CATALOG_HEADERS.join(','),
    ...rows.map((r) =>
      CATALOG_HEADERS.map((h) => esc(String(r[h] ?? ''))).join(','),
    ),
  ];
  writeFileSync(catalog, lines.join('\n') + '\n', 'utf8');
}

async function ddgOfficialUrl(name: string, country: string): Promise<string | null> {
  const q = `${name} ${country} official website international students`;
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(q)}&format=json&no_redirect=1&skip_disambig=1`;
  const res = await fetch(url, { headers: { 'User-Agent': 'MOE-portal-enrich/1.0' } });
  if (!res.ok) return null;
  const data = (await res.json()) as {
    AbstractURL?: string;
    Redirect?: string;
    Results?: { FirstURL?: string }[];
    RelatedTopics?: { FirstURL?: string; Text?: string }[];
  };
  if (data.AbstractURL?.startsWith('http')) return data.AbstractURL;
  if (data.Redirect?.startsWith('http')) return data.Redirect;
  const topics = data.RelatedTopics ?? [];
  for (const t of topics) {
    const u = t.FirstURL;
    if (u?.includes('.edu') || u?.includes('.ac.')) return u;
  }
  for (const t of topics) {
    if (t.FirstURL?.startsWith('http')) return t.FirstURL;
  }
  return data.Results?.[0]?.FirstURL ?? null;
}

async function fetchPageText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'MOE-portal-enrich/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return '';
  const html = await res.text();
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 25_000);
}

async function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  const { limit, offset, force } = parseArgs();
  if (!existsSync(catalog)) {
    console.error('Run pnpm run migrate:catalog first.');
    process.exit(1);
  }
  let text = readFileSync(catalog, 'utf8');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows = parse(text, {
    columns: true,
    skip_empty_lines: true,
    relax_column_count: true,
  }) as Record<string, string>[];

  const groq = new GroqService(new ConfigService());
  if (!groq.configured) {
    console.error('Set GROQ_API_KEY in api/.env');
    process.exit(1);
  }

  let done = 0;
  for (let i = offset; i < rows.length && done < limit; i++) {
    const row = rows[i];
    if (!force && row.enrich_status === 'done') continue;
    const name = row.university_name?.trim();
    if (!name) continue;
    console.log(`[${i + 1}/${rows.length}] ${name}`);
    try {
      let pageUrl = row.website_url?.trim() || '';
      if (!pageUrl) {
        pageUrl = (await ddgOfficialUrl(name, row.country)) ?? '';
        if (pageUrl) row.website_url = pageUrl;
      }
      if (pageUrl) {
        const text = await fetchPageText(pageUrl);
        if (text.length > 400) {
          const facts = await groq.extractSchoolWebFacts(text, {
            name,
            country: row.country ?? '',
          });
          if (facts?.programmes?.length) {
            const existing = (row.programmes_offered ?? '')
              .split(';')
              .map((p) => p.trim())
              .filter(Boolean);
            const merged = [...new Set([...existing, ...facts.programmes])];
            row.programmes_offered = merged.join('; ');
          }
          if (facts?.teachingLanguages && !row.teaching_languages) {
            row.teaching_languages = facts.teachingLanguages;
          }
          if (facts?.livingCostNote && !row.living_cost_estimate) {
            row.living_cost_estimate = facts.livingCostNote.slice(0, 200);
          }
          if (facts?.websiteUrl && !row.website_url) {
            row.website_url = facts.websiteUrl;
          }
          if (facts?.confidence === 'high') {
            row.data_confidence = 'Official (web enrich)';
          }
        }
      }
      row.enrich_status = 'done';
      row.enrich_checked_at = new Date().toISOString().slice(0, 10);
    } catch (e) {
      row.enrich_status = 'error';
      console.warn('  failed:', e instanceof Error ? e.message : e);
    }
    done++;
    writeCsv(rows);
    await sleep(1200);
  }
  console.log(`Enriched ${done} row(s). Saved ${catalog}`);
}

void main();