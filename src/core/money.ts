// Money is stored as integer minor units (cents) plus an ISO 4217 code; no float ever touches an amount.

const digits = new Map<string, number>();

/** Number of minor-unit digits for a currency (EUR 2, JPY 0). Throws on an unknown code. */
export function minorDigits(currency: string): number {
  let d = digits.get(currency);
  if (d === undefined) {
    if (!/^[A-Z]{3}$/.test(currency)) throw new Error(`Invalid currency code: ${currency}`);
    d = new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;
    digits.set(currency, d);
  }
  return d;
}

/**
 * Parses a bank amount such as "1.234,56", "-1,234.56", "−12,00" or "12,00-" into minor units.
 * `decimal` is the file's decimal separator; the other one is treated as a thousands separator.
 */
export function parseAmount(text: string, decimal: ',' | '.', currency: string): number {
  const thousands = decimal === ',' ? '.' : ',';
  let s = text.trim().replace(/[\s  ']/g, '').replace(/−/g, '-');
  let negative = false;
  if (s.endsWith('-')) { negative = true; s = s.slice(0, -1); }
  if (s.startsWith('-')) { negative = !negative; s = s.slice(1); } else if (s.startsWith('+')) s = s.slice(1);
  s = s.replace(/^[^\d]+|[^\d]+$/g, ''); // currency symbols or codes around the number
  s = s.split(thousands).join('');
  const parts = s.split(decimal);
  const [whole = '', frac = ''] = parts;
  if (parts.length > 2 || !/^\d+$/.test(whole) || !/^\d*$/.test(frac)) throw new Error(`Not an amount: "${text}"`);
  const d = minorDigits(currency);
  const trimmed = frac.replace(/0+$/, '');
  if (trimmed.length > d) throw new Error(`Too many decimals for ${currency}: "${text}"`);
  const minor = BigInt(whole + frac.padEnd(d, '0').slice(0, d));
  if (minor > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error(`Amount too large: "${text}"`);
  const n = Number(minor);
  return negative && n !== 0 ? -n : n;
}

/** Exact decimal string for minor units, e.g. (-123456, "EUR") → "-1234.56". */
export function toDecimal(minor: number, currency: string): string {
  const d = minorDigits(currency);
  const sign = minor < 0 ? '-' : '';
  const s = String(Math.abs(minor)).padStart(d + 1, '0');
  return d === 0 ? sign + s : `${sign}${s.slice(0, -d)}.${s.slice(-d)}`;
}

/** Display string, e.g. "€1,234.56". Intl formats the decimal string exactly. */
export function formatMoney(minor: number, currency: string, locale?: string): string {
  return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(toDecimal(minor, currency) as unknown as number);
}
