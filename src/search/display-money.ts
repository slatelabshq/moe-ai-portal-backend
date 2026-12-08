/** Display only. School matching still uses US dollars. */
const USD_PER_UNIT: Record<string, number> = {
  USD: 1,
  EUR: 1 / 0.9242,
  GBP: 1 / 0.7703,
  NGN: 1 / 1363.64,
};

const SYMBOL: Record<string, string> = {
  USD: '$',
  EUR: '€',
  GBP: '£',
  NGN: '₦',
};

export function displayCurrency(code?: string | null) {
  const value = (code ?? 'USD').toUpperCase();
  return value in USD_PER_UNIT ? value : 'USD';
}

export function fromUsd(amountUsd: number, currency: string) {
  const rate = USD_PER_UNIT[currency] ?? 1;
  return Math.round(amountUsd / rate);
}

export function formatFromUsd(amountUsd: number, currency: string) {
  const code = displayCurrency(currency);
  const symbol = SYMBOL[code] ?? '';
  return `${symbol}${fromUsd(amountUsd, code).toLocaleString('en-GB')} ${code}`;
}
