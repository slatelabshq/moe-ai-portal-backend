import { readFileSync } from 'fs';
import { join } from 'path';
import { PartnershipType, PartnerStatus } from '@prisma/client';

export type KbSchool = {
  id: string;
  name: string;
  kind?: string;
  country?: string;
  loc?: string;
  level?: string;
  inf?: string;
  conf?: string;
  ov?: string;
  courses?: string[];
  sch?: string;
  intk?: string;
  entry?: string;
  dl?: string;
  cur?: string;
  lo?: number;
  hi?: number;
  cf?: number;
  usd?: [number, number];
  pt?: string;
  status?: string;
  placed?: number;
  svc?: string[];
  fac?: string[];
  cur12?: string[];
  found?: string;
  group?: string;
  mem?: string[];
  vl?: string;
  conf2?: string;
  ct?: string[];
};

const byName = new Map<string, KbSchool>();

export function loadKbFromDataJs(baseDir = process.cwd()): KbSchool[] {
  const path = join(baseDir, '..', 'js', 'data.js');
  const code = readFileSync(path, 'utf8');
  const fn = new Function(
    code.split('const DEST')[0] + '; return KB;',
  ) as () => KbSchool[];
  const kb = fn();
  byName.clear();
  for (const row of kb) {
    byName.set(normalizeName(row.name), row);
  }
  return kb;
}

export function findKbByName(name: string): KbSchool | undefined {
  return byName.get(normalizeName(name)) ?? loadKbFromDataJs().find(
    (k) => normalizeName(k.name) === normalizeName(name),
  );
}

export function kbIdForInstitutionName(name: string, fallbackSlug: string): string {
  return findKbByName(name)?.id ?? fallbackSlug;
}

function normalizeName(name: string) {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

export function mapKbToSchoolFields(k: KbSchool) {
  const partnership: PartnershipType =
    k.pt === 'Direct' ? 'Direct' : 'Indirect';
  let status: PartnerStatus = 'Active';
  if (k.status === 'Inactive') status = 'Inactive';
  if (k.status === 'Suspended') status = 'Suspended';

  return {
    id: k.id,
    name: k.name,
    kind: k.kind ?? null,
    partnership,
    status,
    countries: k.ct?.length ? k.ct : k.country ? [k.country] : [],
    location: k.loc ?? null,
    level: k.level ?? null,
    intlFeeHeadline: k.inf ?? null,
    dataConfidence: k.conf ?? null,
    overview: k.ov ?? null,
    courses: k.courses ?? [],
    services: k.svc ?? [],
    faculties: k.fac ?? [],
    curricula12: k.cur12 ?? [],
    memberships: k.mem ?? [],
    schoolGroup: k.group ?? null,
    feeCurrency: k.cur ?? null,
    feeLo: k.lo ?? null,
    feeHi: k.hi ?? null,
    feeUsdLo: k.usd?.[0] ?? null,
    feeUsdHi: k.usd?.[1] ?? k.usd?.[0] ?? null,
    confidenceScore: k.cf ?? 70,
    verifyLink: k.vl ?? null,
    feeConfirmedNote: k.conf2 ?? null,
    foundationType: k.found ?? null,
    intake: k.intk ?? null,
    entryRequirements: k.entry ?? null,
    deadline: k.dl ?? null,
    scholarships: k.sch ?? null,
    studentsPlaced: k.placed ?? 0,
    raw: k as unknown as object,
  };
}
