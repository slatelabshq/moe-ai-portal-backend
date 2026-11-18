import {
  listedInToPartnership,
  parseFeeUsdBand,
  slugifyId,
} from './school-import.util';

describe('school-import.util', () => {
  it('slugifies institution names', () => {
    expect(slugifyId('University of Chester')).toBe('university-of-chester');
  });

  it('maps Your list to Direct', () => {
    expect(listedInToPartnership('Your list')).toBe('Direct');
    expect(listedInToPartnership('Your sheet')).toBe('Indirect');
  });

  it('parses GBP fee headlines to USD band', () => {
    const fee = parseFeeUsdBand('£14,950 per year (UG, 2026/27)');
    expect(fee.lo).toBeGreaterThan(14_000);
    expect(fee.hi).toBeGreaterThanOrEqual(fee.lo!);
  });
});
