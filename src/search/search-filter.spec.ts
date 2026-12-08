import { filterSchools, parseSearchIntent, yearlyFeeUsd } from './search-filter';

const school = {
  id: 'ucl',
  status: 'Active',
  countries: ['UK'],
  location: 'London',
  faculties: ['Health & Medicine'],
  courses: ['Medicine'],
  services: ["Bachelor's"],
  feeCurrency: 'GBP',
  feeLo: 20000,
  feeUsdLo: null,
};

describe('search filter', () => {
  it('parses the interpret JSON', () => {
    expect(
      parseSearchIntent(
        '{"countries":["UK","France"],"facultyTerms":["medicine"],"budgetUsd":25000}',
      ),
    ).toEqual({
      countries: ['UK', 'France'],
      facultyTerms: ['medicine'],
      budgetUsd: 25000,
    });
  });

  it('converts a GBP fee into USD', () => {
    expect(yearlyFeeUsd(school)).toBe(Math.round(20000 / 0.7703));
  });

  it('keeps a UK medicine school when Europe was expanded to UK', () => {
    const france = {
      ...school,
      id: 'sorbonne',
      countries: ['France'],
      faculties: ['Arts'],
      courses: ['History'],
    };
    const out = filterSchools([school, france], {
      countries: ['UK', 'France'],
      facultyTerms: ['medicine'],
      budgetUsd: 30000,
    });
    expect(out.map((s) => s.id)).toEqual(['ucl']);
  });
});
