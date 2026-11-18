import {
  autoPick,
  match,
  type KbInst,
  type StudentProfile,
} from './match-engine';

const baseSchool: KbInst = {
  id: 'test-u',
  name: 'Test University',
  pt: 'Direct',
  status: 'Active',
  svc: ["Bachelor's"],
  ct: ['United Kingdom'],
  fac: ['Engineering & Computing'],
  usd: [12000, 14000],
  cf: 90,
  placed: 0,
};

const profile: StudentProfile = {
  svc: "Bachelor's",
  cur: [],
  fac: 'Engineering & Computing',
  ds: ['United Kingdom'],
  bud: 16000,
};

describe('match', () => {
  it('removes schools missing the service', () => {
    const out = match(
      [{ ...baseSchool, id: 'a', svc: ['Postgraduate'] }],
      profile,
    );
    expect(out.rem).toHaveLength(1);
    expect(out.rem[0].r).toContain('does not offer');
  });

  it('scores a matching direct partner', () => {
    const out = match([baseSchool], profile);
    expect(out.pool).toBe(1);
    expect(out.res[0].score).toBeGreaterThanOrEqual(55);
    expect(out.res[0].pt).toBe('Direct');
  });

  it('limits results to 6 direct + 4 indirect', () => {
    const kb: KbInst[] = [];
    for (let i = 0; i < 20; i++) {
      kb.push({
        ...baseSchool,
        id: `d${i}`,
        pt: 'Direct',
        name: `Direct ${i}`,
      });
    }
    for (let i = 0; i < 20; i++) {
      kb.push({
        ...baseSchool,
        id: `i${i}`,
        pt: 'Indirect',
        name: `Indirect ${i}`,
      });
    }
    const out = match(kb, profile);
    expect(out.res.length).toBeLessThanOrEqual(10);
  });
});

describe('autoPick', () => {
  it('returns up to five ids preferring direct partners', () => {
    const out = match(
      [
        baseSchool,
        { ...baseSchool, id: 'b', pt: 'Indirect' },
        { ...baseSchool, id: 'c', pt: 'Indirect', status: 'Inactive' },
      ],
      profile,
    );
    const ids = autoPick(out.res);
    expect(ids.length).toBeLessThanOrEqual(5);
    expect(ids).toContain(baseSchool.id);
    expect(ids).not.toContain('c');
  });
});