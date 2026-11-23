/** Deterministic school match from prototype js/app.js (match + autoPick). */

export type StudentProfile = {
  svc: string;
  cur: string[];
  subj?: string;
  fac?: string;
  found?: string;
  sport?: string;
  ds: string[];
  bud: number;
};

export type KbInst = {
  id: string;
  name: string;
  pt?: string;
  status?: string;
  svc?: string[];
  ct?: string[];
  fac?: string[];
  cur12?: string[];
  found?: string;
  group?: string;
  usd?: [number, number];
  cf?: number;
  vl?: string;
  conf2?: string;
  placed?: number;
};

export type MatchResultRow = {
  id: string;
  pt: string;
  score: number;
  why: string[];
  inactive: boolean;
};

export type RemovedRow = { n: string; r: string; pt?: string };

export type MatchOutput = {
  res: MatchResultRow[];
  rem: RemovedRow[];
  pool: number;
  dir: number;
  ind: number;
};

/** How many schools the model is allowed to rank. */
export const CANDIDATE_LIMIT = 36;

export type RankingSource = 'llm' | 'rules';

const RATE_GBP = 1.27;

function toGbp(usd: number) {
  return usd / RATE_GBP;
}

function feeOf(i: KbInst): { lo: number; hi: number } | null {
  if (!i.usd) return null;
  return { lo: i.usd[0], hi: i.usd[1] };
}

function fmG(g: number) {
  return `£${Math.round(g).toLocaleString('en')}`;
}

function hardRemoval(i: KbInst, p: StudentProfile): string | null {
  const svc = i.svc ?? [];
  if (i.status === 'Suspended') return 'is suspended';
  if (!svc.includes(p.svc)) return `does not offer ${p.svc}`;
  if (p.ds.length && !(i.ct ?? []).some((c) => p.ds.includes(c)))
    return 'is not in a chosen destination';
  if (
    (p.svc === "Bachelor's" || p.svc === 'Postgraduate') &&
    p.fac &&
    !(i.fac ?? []).includes(p.fac)
  )
    return `has no ${p.fac} courses in the research`;
  if (p.svc === 'Pathways' && p.found && i.found && i.found !== p.found)
    return `offers ${i.found.toLowerCase()} foundations only`;
  if (
    p.svc === 'K–12' &&
    p.cur.length &&
    (i.cur12 ?? []).length &&
    !p.cur.some((c) => (i.cur12 ?? []).includes(c))
  )
    return `does not teach ${p.cur.join(' or ')}`;
  return null;
}

/** Lowest published fee is more than 50% over the student's budget. */
function outsideBudgetBand(i: KbInst, p: StudentProfile): boolean {
  const f = feeOf(i);
  if (!f || !p.bud) return false;
  return toGbp(f.lo) > p.bud * 1.5;
}

function scorePassing(i: KbInst, p: StudentProfile): MatchResultRow {
    const w: string[] = [];
    let v = 50;

    if (p.svc === "Bachelor's" || p.svc === 'Postgraduate') {
      if (p.fac) {
        v += 15;
        w.push(`${p.fac} courses in the research`);
      } else {
        v += 6;
        w.push(`${p.svc} programmes available`);
      }
    } else if (p.svc === 'K–12') {
      const c = (i.cur12 ?? []).filter((x) => p.cur.includes(x));
      if (c.length) {
        v += 15;
        w.push(`Teaches ${c.join(', ')}`);
      } else {
        v += 4;
        w.push('Curriculum to confirm with the school');
      }
    } else if (p.svc === 'Pathways') {
      v += 12;
      w.push(`${i.found ?? 'Foundation'} foundation route`);
    } else {
      v += 8;
      w.push(`${p.svc} programme listed`);
    }

    const f = feeOf(i);
    const bud = p.bud;
    if (f) {
      const lo = toGbp(f.lo);
      const hi = toGbp(f.hi);
      if (hi <= bud) {
        v += 18;
        w.push(`Whole fee range is inside the ${fmG(bud)} budget`);
      } else if (lo <= bud) {
        v += 6;
        w.push('Part of the fee range is above budget');
      } else {
        v -= 15;
        w.push(`Fees are above the ${fmG(bud)} budget`);
      }
    } else {
      v -= 4;
      w.push('Fee to confirm with the school');
    }

    v += Math.round((i.cf ?? 50) / 12);
    w.push(
      i.vl || i.conf2
        ? 'Fee verified'
        : (i.cf ?? 50) >= 90
          ? 'Fees from the school’s own site'
          : 'Fee from a third party: confirm with the school',
    );

    if ((i.ct ?? []).some((c) => p.ds.includes(c))) {
      v += 4;
      w.push('In a preferred destination');
    }

    if (i.pt === 'Direct') {
      w.unshift('Direct partner');
      if ((i.placed ?? 0) < 2) {
        v += 3;
        w.push(`Contract target: ${i.placed ?? 0} of 2 students placed`);
      }
    } else {
      w.unshift(i.group ? `Indirect · ${i.group}` : 'Indirect partner');
    }

    if (i.status === 'Inactive') {
      v -= 15;
      w.push('Inactive partner: check before proposing');
    }

    return {
      id: i.id,
      pt: i.pt ?? 'Indirect',
      score: Math.max(35, Math.min(98, Math.round(v))),
      why: w,
      inactive: i.status === 'Inactive',
    };
}

function partition(kb: KbInst[], p: StudentProfile) {
  const rem: RemovedRow[] = [];
  const out: MatchResultRow[] = [];
  for (const i of kb) {
    const r = hardRemoval(i, p);
    if (r) {
      rem.push({ n: i.name, r, pt: i.pt });
      continue;
    }
    out.push(scorePassing(i, p));
  }
  return { rem, out };
}

/**
 * Schools that pass service, destination, and level checks.
 * Fees far above budget are dropped when that still leaves someone to rank.
 * Inactive partners stay in the list and keep their flag. Always capped.
 */
export function candidateShortlist(
  kb: KbInst[],
  p: StudentProfile,
  limit = CANDIDATE_LIMIT,
): MatchResultRow[] {
  const { out } = partition(kb, p);
  const byFee = new Map(kb.map((s) => [s.id, s]));
  const inBand = out.filter((row) => {
    const school = byFee.get(row.id);
    return school ? !outsideBudgetBand(school, p) : true;
  });
  const pool = inBand.length ? inBand : out;
  const by = (a: MatchResultRow, b: MatchResultRow) => b.score - a.score;
  return pool.sort(by).slice(0, Math.max(1, limit));
}

export function match(kb: KbInst[], p: StudentProfile): MatchOutput {
  const { rem, out } = partition(kb, p);

  const by = (a: MatchResultRow, b: MatchResultRow) => b.score - a.score;
  const dir = out.filter((x) => x.pt === 'Direct').sort(by);
  const ind = out.filter((x) => x.pt !== 'Direct').sort(by);
  const res = [...dir.slice(0, 6), ...ind.slice(0, 4)];
  return { res, rem, pool: out.length, dir: dir.length, ind: ind.length };
}

export function autoPick(res: MatchResultRow[]): string[] {
  const ok = (r: MatchResultRow) => !r.inactive && r.score >= 55;
  const d = res.filter((r) => r.pt === 'Direct' && ok(r));
  const n = res.filter((r) => r.pt !== 'Direct' && ok(r));
  let pick = [...d.slice(0, 3), ...n.slice(0, 2)];
  if (pick.length < 5) {
    pick = [
      ...pick,
      ...[...d.slice(3), ...n.slice(2)].slice(0, 5 - pick.length),
    ];
  }
  return pick.map((r) => r.id);
}

export function studentToProfile(s: {
  service: string;
  curriculum: string[];
  subject?: string | null;
  faculty?: string | null;
  foundationType?: string | null;
  sport?: string | null;
  destinations: string[];
  budgetUsd: number;
}): StudentProfile {
  return {
    svc: s.service,
    cur: s.curriculum ?? [],
    subj: s.subject ?? undefined,
    fac: s.faculty ?? undefined,
    found: s.foundationType ?? undefined,
    sport: s.sport ?? undefined,
    ds: s.destinations ?? [],
    bud: s.budgetUsd,
  };
}

export function schoolToKbInst(s: {
  id: string;
  name: string;
  partnership: string;
  status: string;
  services: string[];
  countries: string[];
  faculties: string[];
  curricula12: string[];
  foundationType: string | null;
  schoolGroup: string | null;
  feeUsdLo: number | null;
  feeUsdHi: number | null;
  confidenceScore: number;
  verifyLink: string | null;
  feeConfirmedNote: string | null;
  studentsPlaced: number;
}): KbInst {
  const usd =
    s.feeUsdLo != null
      ? ([s.feeUsdLo, s.feeUsdHi ?? s.feeUsdLo] as [number, number])
      : undefined;
  return {
    id: s.id,
    name: s.name,
    pt: s.partnership,
    status: s.status,
    svc: s.services,
    ct: s.countries,
    fac: s.faculties,
    cur12: s.curricula12,
    found: s.foundationType ?? undefined,
    group: s.schoolGroup ?? undefined,
    usd,
    cf: s.confidenceScore,
    vl: s.verifyLink ?? undefined,
    conf2: s.feeConfirmedNote ?? undefined,
    placed: s.studentsPlaced,
  };
}