import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { confidenceScoreFromLabel } from './school-import.util';

export type HtmlFeeLine = {
  item: string;
  local: string;
  international: string;
  notes: string;
  source: string;
};

/** Facts taken from one universities_detailed HTML sheet. Nothing here is guessed. */
export type HtmlProfile = {
  file: string;
  title: string;
  kind: string;
  summer: boolean;
  campus: string;
  levelLabel: string;
  localFee: string;
  intlFee: string;
  confidence: string;
  useConfidence: boolean;
  overview: string;
  courses: string[];
  scholarships: string;
  intake: string;
  otherCosts: string;
  gaps: string;
  sources: string[];
  fees: HtmlFeeLine[];
  tokens: Set<string>;
  acronyms: Set<string>;
};

const STOP = new Set([
  'the',
  'of',
  'and',
  'for',
  'at',
  'in',
  'a',
  'an',
  'de',
  'la',
  'le',
  'listed',
  'campus',
  'group',
  'notes',
  'plus',
  'your',
  'sheet',
  'updated',
  'entity',
  'unconfirmed',
  'via',
  'with',
  'from',
  'per',
  'on',
  'to',
]);

const CITY_WORDS = new Set([
  'london',
  'dubai',
  'boston',
  'geneva',
  'vancouver',
  'cambridge',
  'oxford',
  'york',
  'malta',
  'toronto',
  'paris',
  'berlin',
  'hamburg',
  'madrid',
  'barcelona',
  'budapest',
  'cyprus',
  'uk',
  'uae',
  'usa',
  'canada',
]);

export function isBlankFact(value: string | null | undefined): boolean {
  if (!value?.trim()) return true;
  const t = value.trim();
  if (/^(n\/a|unknown)\.?$/i.test(t)) return true;
  if (/^not (retrieved|stated|found|confirmed|separated|published|resolved)\b/i.test(t))
    return true;
  if (/^fees not published\b/i.test(t)) return true;
  if (/not retrieved\.?$/i.test(t) && t.length < 90) return true;
  return false;
}

function decode(raw: string): string {
  return raw
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n{2,}/g, '\n')
    .trim();
}

function htmlRows(html: string): string[][] {
  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '');
  const rows: string[][] = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let tr: RegExpExecArray | null;
  while ((tr = trRe.exec(body))) {
    const cells: string[] = [];
    const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let td: RegExpExecArray | null;
    while ((td = tdRe.exec(tr[1]))) cells.push(decode(td[1]));
    if (cells.some((c) => c)) rows.push(cells);
  }
  return rows;
}

function sole(row: string[]): string | null {
  const cells = row.map((c) => c.trim()).filter(Boolean);
  return cells.length === 1 ? cells[0] : null;
}

function isSectionTitle(value: string): boolean {
  if (!value || value.includes('·') || value.includes('http')) return false;
  if (value.length > 90) return false;
  const letters = value.replace(/[^A-Za-z]/g, '');
  if (letters.length < 4) return false;
  return value === value.toUpperCase();
}

function prettyKind(eyebrow: string): string {
  const head = eyebrow.split('·')[0]?.trim() ?? '';
  if (/summer/i.test(head)) return 'Summer school';
  if (/medical/i.test(head)) return 'Medical school';
  if (/university/i.test(head)) return 'University';
  if (/college/i.test(head)) return 'College';
  if (/school/i.test(head)) return 'School';
  if (/agent/i.test(head)) return 'Agent';
  if (!head) return '';
  return head
    .toLowerCase()
    .replace(/\b[a-z]/g, (c) => c.toUpperCase());
}

function fold(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bst\.?\s/g, 'saint ');
}

function tokensOf(value: string): string[] {
  return fold(value)
    .replace(/[()]/g, ' ')
    .split(/[^a-z0-9]+/)
    .filter((p) => p.length > 1 && !STOP.has(p));
}

function acronymsOf(value: string): string[] {
  return [...value.matchAll(/\(([A-Z][A-Z0-9]{1,12})\)/g)].map((m) =>
    m[1].toLowerCase(),
  );
}

function splitOutside(value: string, sep: string): string[] {
  const parts: string[] = [];
  let buf = '';
  let depth = 0;
  for (const ch of value) {
    if (ch === '(') depth++;
    else if (ch === ')' && depth) depth--;
    if (ch === sep && depth === 0) {
      parts.push(buf);
      buf = '';
    } else buf += ch;
  }
  parts.push(buf);
  return parts;
}

function splitCourses(value: string): string[] {
  if (isBlankFact(value)) return [];
  const parts = value.includes(';')
    ? splitOutside(value, ';')
    : value.includes(':') || value.includes('(')
      ? [value]
      : splitOutside(value, ',');
  return parts
    .map((p) => p.replace(/^[–\-•]\s*/, '').trim())
    .filter((p) => p && !isBlankFact(p) && !/^unknown/i.test(p) && !/not retrieved/i.test(p));
}

function indexByHeader(header: string[], row: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  header.forEach((label, i) => {
    const key = label.trim().toLowerCase();
    if (key) out[key] = (row[i] ?? '').trim();
  });
  return out;
}

function emptyProfile(file: string, title: string, kind: string): HtmlProfile {
  const acronyms = new Set(acronymsOf(title));
  const tokens = new Set([...tokensOf(title), ...tokensOf(file.replace(/\.html$/i, '')), ...acronyms]);
  return {
    file,
    title,
    kind,
    summer: /summer/i.test(kind) || /summer/i.test(title),
    campus: '',
    levelLabel: '',
    localFee: '',
    intlFee: '',
    confidence: '',
    useConfidence: true,
    overview: '',
    courses: [],
    scholarships: '',
    intake: '',
    otherCosts: '',
    gaps: '',
    sources: [],
    fees: [],
    tokens,
    acronyms,
  };
}

function applyLabel(profile: HtmlProfile, label: string, value: string) {
  const key = label.trim().toLowerCase();
  if (key === 'location') profile.campus = value;
  else if (key === 'level / programmes') profile.levelLabel = value;
  else if (key.startsWith('local / home fee')) profile.localFee = value;
  else if (key.startsWith('international fee')) profile.intlFee = value;
  else if (key === 'data confidence') profile.confidence = value;
  else if (key === 'overview') profile.overview = value;
  else if (key.startsWith('scholarships')) profile.scholarships = value;
  else if (key === 'intakes') profile.intake = value;
  else if (key.startsWith('other costs')) profile.otherCosts = value;
  else if (key.startsWith('gaps')) profile.gaps = value;
}

function parseSheet(file: string, rows: string[][]): HtmlProfile[] {
  let eyebrow = '';
  let title = '';
  let i = 0;
  for (; i < rows.length; i++) {
    const line = sole(rows[i]);
    if (!line) continue;
    if (line.toUpperCase() === 'SNAPSHOT') {
      i++;
      break;
    }
    if (/^slate labs/i.test(line)) continue;
    if (line.includes('·') && !eyebrow) eyebrow = line;
    else if (!title) title = line;
  }
  if (!title || /read first/i.test(eyebrow) || /^notes,/i.test(title)) return [];

  const profile = emptyProfile(file, title, prettyKind(eyebrow));
  const children: HtmlProfile[] = [];
  let mode: 'snapshot' | 'courses' | 'fees' | 'labels' | 'sources' | 'group' | 'skip' =
    'snapshot';
  let groupHeader: string[] | null = null;

  for (; i < rows.length; i++) {
    const row = rows[i];
    const line = sole(row);
    if (line && /^←|back to overview/i.test(line)) continue;
    if (line && isSectionTitle(line)) {
      groupHeader = null;
      if (line === 'COURSES AND PROGRAMMES') mode = 'courses';
      else if (line.startsWith('FEES:')) mode = 'fees';
      else if (line.startsWith('SOURCES')) mode = 'sources';
      else if (line.startsWith('SCHOOLS IN ')) mode = 'group';
      else if (
        line.startsWith('SCHOLARSHIPS') ||
        line.startsWith('TO CONFIRM') ||
        line === 'SNAPSHOT'
      )
        mode = 'labels';
      else mode = 'skip';
      continue;
    }
    if (mode === 'courses' && line) {
      profile.courses.push(...splitCourses(line));
      continue;
    }
    if (mode === 'sources' && line && /^https?:\/\//i.test(line)) {
      profile.sources.push(line);
      continue;
    }
    if (mode === 'fees') {
      const labels = row.map((c) => c.trim().toLowerCase());
      if (labels.includes('item')) continue;
      const item = row[0]?.trim() ?? '';
      if (!item) continue;
      profile.fees.push({
        item,
        local: row[1]?.trim() ?? '',
        international: row[2]?.trim() ?? '',
        notes: row[3]?.trim() ?? '',
        source: row[4]?.trim() ?? '',
      });
      continue;
    }
    if (mode === 'group') {
      const labels = row.map((c) => c.trim().toLowerCase());
      if (!groupHeader && labels.includes('school') && labels.includes('programmes')) {
        groupHeader = row.map((c) => c.trim());
        continue;
      }
      if (!groupHeader) continue;
      const rec = indexByHeader(groupHeader, row);
      const school = rec.school?.trim();
      if (!school || isSectionTitle(school)) continue;
      const child = emptyProfile(file, school, 'School');
      child.useConfidence = false;
      child.summer = false;
      child.campus = rec.location ?? '';
      child.levelLabel = rec.ages ?? '';
      child.courses = splitCourses(rec.programmes ?? '');
      const bits: string[] = [];
      if (child.campus && !isBlankFact(child.campus)) bits.push(child.campus);
      if (rec.ages && !isBlankFact(rec.ages)) {
        bits.push(/age/i.test(rec.ages) ? rec.ages : `Ages ${rec.ages}`);
      }
      if (rec['student mix'] && !isBlankFact(rec['student mix'])) bits.push(rec['student mix']);
      child.overview = bits.join('. ');
      if (rec.fees && !isBlankFact(rec.fees)) child.intlFee = rec.fees;
      children.push(child);
      continue;
    }
    if ((mode === 'snapshot' || mode === 'labels') && row.filter((c) => c.trim()).length >= 2) {
      applyLabel(profile, row[0] ?? '', row.slice(1).find((c) => c.trim()) ?? '');
    }
  }
  for (const child of children) {
    if (!child.sources.length) child.sources = profile.sources;
  }
  return [profile, ...children];
}

export function loadHtmlProfiles(dir: string): HtmlProfile[] {
  const files = readdirSync(dir).filter((name) => name.toLowerCase().endsWith('.html'));
  const profiles: HtmlProfile[] = [];
  for (const file of files) {
    if (/^notes/i.test(file)) continue;
    const html = readFileSync(join(dir, file), 'utf8');
    profiles.push(...parseSheet(file, htmlRows(html)));
  }
  return profiles;
}

function wantsSummer(name: string, level: string | null | undefined): boolean {
  return /summer/i.test(name) || /summer/i.test(level ?? '');
}

function scoreProfile(
  name: string,
  level: string | null | undefined,
  city: string | null | undefined,
  profile: HtmlProfile,
): number {
  const nameTokens = tokensOf(name);
  const nt = new Set(nameTokens);
  if (!nt.size || !profile.tokens.size) return 0;
  let inter = 0;
  for (const token of nt) if (profile.tokens.has(token)) inter++;
  const union = new Set([...nt, ...profile.tokens]).size;
  let score = inter / union;
  const cover = inter / nt.size;
  if (cover >= 0.8 && inter >= 2) score = Math.max(score, cover * 0.95);
  const core = nameTokens.filter((token) => !CITY_WORDS.has(token));
  if (core.length >= 2 && core.every((token) => profile.tokens.has(token))) {
    score = Math.max(score, 0.86);
  }
  if (
    cover === 1 &&
    inter >= 1 &&
    nameTokens.every((token) => token.length >= 4 || profile.acronyms.has(token))
  ) {
    score = Math.max(score, 0.9);
  }
  const acronyms = acronymsOf(name);
  if (acronyms.some((a) => profile.acronyms.has(a) || profile.tokens.has(a))) score += 0.2;
  if (wantsSummer(name, level) !== profile.summer) score -= 0.45;
  const where = fold(`${profile.title}\n${profile.file}\n${profile.campus}`);
  for (const place of CITY_WORDS) {
    if (!nt.has(place)) continue;
    const profileHas = where.includes(place);
    const profileOther = [...CITY_WORDS].some(
      (other) => other !== place && where.includes(other),
    );
    if (!profileHas && profileOther) score -= 0.35;
  }
  if (city?.trim() && !/not confirmed/i.test(city)) {
    const place = fold(city);
    if (place.length > 2) {
      const titleAndFile = fold(`${profile.title} ${profile.file}`);
      if (titleAndFile.includes(place)) score += 0.18;
      else if (fold(profile.campus).includes(place)) score += 0.04;
    }
  }
  return score;
}

export function matchHtmlProfile(
  profiles: HtmlProfile[],
  name: string,
  opts?: { level?: string | null; city?: string | null },
): HtmlProfile | null {
  let best: { score: number; profile: HtmlProfile } | null = null;
  let second = 0;
  for (const profile of profiles) {
    const score = scoreProfile(name, opts?.level, opts?.city, profile);
    if (!best || score > best.score) {
      second = best?.score ?? 0;
      best = { score, profile };
    } else if (score > second) second = score;
  }
  if (!best || best.score < 0.72) return null;
  if (best.score - second < 0.05 && best.score < 0.92) return null;
  return best.profile;
}

const CAMPUS_HINTS = [
  'london',
  'dubai',
  'boston',
  'geneva',
  'vancouver',
  'cambridge',
  'oxford',
  'york',
  'malta',
  'toronto',
  'paris',
  'berlin',
  'hamburg',
  'madrid',
  'barcelona',
  'budapest',
];

function hasWord(text: string, word: string): boolean {
  return new RegExp(`(^|[^a-z0-9])${word}([^a-z0-9]|$)`).test(text);
}

function fitsCity(line: string, city: string | null | undefined): boolean {
  if (!city?.trim() || /not confirmed/i.test(city)) return true;
  const place = fold(city);
  const text = fold(line);
  if (hasWord(text, place)) return true;
  for (const hint of CAMPUS_HINTS) {
    if (hint === place || place.includes(hint)) continue;
    if (hasWord(text, hint)) return false;
  }
  return true;
}

function facultyTags(courses: string[]): string[] {
  return courses.filter((course) =>
    /medicine|law|engineering|business|health|computer|nursing|pharmacy|dentistry|psychology/i.test(
      course,
    ),
  );
}

export type StoredSchoolProfile = {
  file: string;
  kind: string;
  campus: string;
  levelLabel: string;
  localFee: string;
  intlFee: string;
  confidence: string;
  overview: string;
  scholarships: string;
  intake: string;
  otherCosts: string;
  gaps: string;
  sources: string[];
  courses: string[];
  fees: HtmlFeeLine[];
};

export function fieldsFromHtmlProfile(
  profile: HtmlProfile,
  opts: { city?: string | null; feeLo?: number | null; verifyLink?: string | null },
): { fields: Record<string, unknown>; profile: StoredSchoolProfile } {
  const city = opts.city;
  const courses = profile.courses.filter((course) => fitsCity(course, city));
  const fees = profile.fees.filter((fee) => fitsCity(fee.item, city));
  const scholarships = fitsCity(profile.scholarships, city) ? profile.scholarships : '';
  const intake = fitsCity(profile.intake, city) ? profile.intake : '';
  const otherCosts = fitsCity(profile.otherCosts, city) ? profile.otherCosts : '';
  const localFee = fitsCity(profile.localFee, city) ? profile.localFee : '';
  const gaps = profile.gaps;
  const fields: Record<string, unknown> = {};
  fields.overview = !isBlankFact(profile.overview) ? profile.overview : null;
  if (courses.length) {
    fields.courses = courses;
    fields.faculties = facultyTags(courses);
  }
  fields.intake = isBlankFact(intake) ? null : intake;
  fields.scholarships = isBlankFact(scholarships) ? null : scholarships;
  fields.localFeeHeadline = isBlankFact(localFee) ? null : localFee;
  if (
    profile.useConfidence &&
    !isBlankFact(profile.confidence) &&
    !(opts.feeLo != null && /no fees|not published/i.test(profile.confidence))
  ) {
    fields.dataConfidence = profile.confidence;
    fields.confidenceScore = confidenceScoreFromLabel(profile.confidence);
  }
  if (profile.kind) fields.kind = profile.kind;
  if (!opts.verifyLink?.startsWith('http')) {
    const site = profile.sources.find((url) => /^https?:\/\//i.test(url));
    if (site) fields.verifyLink = site;
  }
  const stored: StoredSchoolProfile = {
    file: profile.file,
    kind: profile.kind,
    campus: isBlankFact(profile.campus) ? '' : profile.campus,
    levelLabel: isBlankFact(profile.levelLabel) ? '' : profile.levelLabel,
    localFee: isBlankFact(localFee) ? '' : localFee,
    intlFee: isBlankFact(profile.intlFee) ? '' : profile.intlFee,
    confidence: profile.confidence,
    overview: profile.overview,
    scholarships: isBlankFact(scholarships) ? '' : scholarships,
    intake: isBlankFact(intake) ? '' : intake,
    otherCosts: isBlankFact(otherCosts) ? '' : otherCosts,
    gaps: isBlankFact(gaps) ? '' : gaps,
    sources: profile.sources,
    courses,
    fees,
  };
  return { fields, profile: stored };
}
