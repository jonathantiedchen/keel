// Broker trade exports as CSV, from any broker: columns are matched by name like bank exports, and you can correct them.
import { detectDelimiter, notBooked, parseCsvLines, parseDate, type CsvIssue } from './csv.ts';
import { minorDigits, parseAmount } from './money.ts';
import type { TradeRow, TradeType } from './holdings.ts';

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');

// Header names in priority order, matched on normalised prefixes (German and English broker and crypto exports);
// a trailing $ asks for the whole name ("Asset" is Coinbase's coin, "assetType" at Scalable is not).
const HEADERS = {
  date: ['tradedate', 'handelstag', 'ausführungstag', 'ausfuehrungstag', 'schlusstag', 'datetime', 'date', 'datum', 'buchungstag', 'valuta', 'timestamp', 'time'],
  type: ['transactiontype', 'type', 'typ', 'art', 'transaktion', 'geschäftsart', 'geschaeftsart', 'buysell', 'side', 'action', 'vorgang'],
  isin: ['isin'],
  symbol: ['ticker', 'symbol', 'pair', 'asset$', 'coin'], // for crypto and brokers without ISINs
  name: ['name', 'wertpapier', 'security', 'instrument', 'produkt', 'product', 'bezeichnung', 'titel', 'description'],
  shares: ['shares', 'quantity', 'anzahl', 'stück', 'stueck', 'menge', 'nominale', 'units', 'qty', 'noofshares', 'numberofshares', 'vol'],
  price: ['price', 'kurs', 'preis', 'ausführungskurs', 'ausfuehrungskurs'],
  amount: ['amount', 'betrag', 'total', 'gesamt', 'netamount', 'kurswert', 'value', 'wert', 'cost'],
  fees: ['fees', 'fee', 'gebühr', 'gebuehr', 'provision', 'commission', 'entgelt', 'kosten'],
  taxes: ['taxes', 'tax', 'steuer', 'quellensteuer', 'kapitalertragsteuer'],
  currency: ['currencytotal', 'currency', 'währung', 'waehrung'], // Trading 212: the total's currency, not the price's
  status: ['status', 'state'],
} as const;

export type TradeField = keyof typeof HEADERS;
export interface TradeMapping { header: number; columns: Partial<Record<TradeField, number>>; feesIncluded: boolean }

function findColumns(header: string[]): Partial<Record<TradeField, number>> {
  const cols = header.map(norm);
  const found: Partial<Record<TradeField, number>> = {};
  for (const field of Object.keys(HEADERS) as TradeField[])
    for (const name of HEADERS[field]) {
      const i = cols.findIndex((c, idx) => (name.endsWith('$') ? c === name.slice(0, -1) : c.startsWith(name)) && !Object.values(found).includes(idx));
      if (i >= 0) { found[field] = i; break; }
    }
  return found;
}

const looksLikeTrades = (c: Partial<Record<TradeField, number>>) => c.date !== undefined && (c.isin !== undefined || c.symbol !== undefined) && (c.amount !== undefined || c.price !== undefined);

/** True when a header row has an ISIN or symbol next to a date and an amount or price: a broker export, not a bank statement. */
export function isTradeCsv(text: string): boolean {
  return parseCsvLines(text, detectDelimiter(text)).slice(0, 30).some((r) => looksLikeTrades(findColumns(r.cells)));
}

export function guessTradeMapping(text: string): TradeMapping {
  const table = parseCsvLines(text, detectDelimiter(text));
  const header = Math.max(0, table.findIndex((r) => looksLikeTrades(findColumns(r.cells))));
  const columns = table[header] ? findColumns(table[header].cells) : {};
  // Kraken's "cost" is what the coins cost, without the fee.
  return { header, columns, feesIncluded: columns.amount === undefined || norm(table[header]!.cells[columns.amount]!) !== 'cost' };
}

/** A ticker or crypto symbol as the asset's key, without a quote currency ("BTC/EUR", "XBTEUR", "BTC-EUR" are all BTC). */
function assetSymbol(text: string, currency: string): string {
  const u = text.trim().toUpperCase();
  const base = u.includes('/') ? u.split('/')[0]! : u.length > currency.length + 1 && u.endsWith(currency) ? u.slice(0, -currency.length).replace(/[-_]$/, '') : u;
  if (base && !/^[A-Z0-9][A-Z0-9.\-_]{0,31}$/.test(base)) throw new Error(`Not a ticker or symbol: "${text}"`);
  return ({ XBT: 'BTC', XDG: 'DOGE' } as Record<string, string>)[base] ?? base; // Kraken's names, as its API sync stores them
}

// Words in a type column, German and English. Cash movements belong to the bank side and are skipped.
// Order matters: "Verkauf" contains "kauf", so sales are recognised before buys.
const KINDS: [RegExp, TradeType | 'cash'][] = [
  [/verkauf|sell|sale|sold/i, 'sell'],
  [/sparplan|savings ?plan|kauf|buy|purchase|bought/i, 'buy'],
  [/dividend|ausschüttung|ausschuettung|distribution|ertrag|coupon/i, 'dividend'],
  [/einlieferung|transfer in|übertrag.*ein|depotübertrag ein/i, 'transfer_in'],
  [/auslieferung|transfer out|übertrag.*aus/i, 'transfer_out'],
  [/split/i, 'split'],
  // Crypto: coins moving in or out of the account, and rewards, which add coins (shortcut: valued at receipt as their cost; "Convert" stays unknown).
  [/receive|staking|reward|airdrop/i, 'transfer_in'],
  [/^send|^sent/i, 'transfer_out'],
  [/einzahlung|auszahlung|deposit|withdraw|überweisung|interest|zinsen|gebühr|fee|steuer|tax/i, 'cash'],
];
const kindOf = (text: string): TradeType | 'cash' | null => KINDS.find(([re]) => re.test(text))?.[1] ?? null;

/** "2026-11-03 14:05", "03.11.2026, 14:05:10" or a bare date into an ISO date with the time when there is one. */
function dateTime(text: string): string {
  const day = parseDate(text.trim().split(/[\sT,]+/)[0] ?? '');
  const time = /(\d{1,2}):(\d{2})(?::(\d{2}))?/.exec(text.replace(/^\S+/, ''));
  return time ? `${day}T${time[1]!.padStart(2, '0')}:${time[2]}:${time[3] ?? '00'}` : day;
}

/** Reads broker trades: buys as money out (negative), sales and dividends as money in, fees and taxes on their own. */
export function readTradeCsv(text: string, currency: string, mapping?: TradeMapping) {
  const table = parseCsvLines(text, detectDelimiter(text));
  const m = mapping ?? guessTradeMapping(text);
  const c = m.columns;
  const body = table.slice(m.header + 1);
  const numbers = body.flatMap((r) => [c.amount, c.price, c.shares, c.fees].filter((i) => i !== undefined).map((i) => (r.cells[i] ?? '').trim()));
  const decimal: ',' | '.' = numbers.some((a) => /\d,\d+$/.test(a) && !/\d\.\d+$/.test(a)) ? ',' : '.';
  const num = (t: string) => {
    const plain = t.replace(/[^\d,.\-−]/g, '').replace('−', '-').split(decimal === ',' ? '.' : ',').join('').replace(',', '.'); // drop thousands, then make the decimal a point
    const v = Number(plain);
    if (!plain || Number.isNaN(v)) throw new Error(`Not a number: "${t}"`);
    return v;
  };
  const rows: TradeRow[] = [];
  const errors: { line: number; message: string }[] = [];
  let skipped = 0;
  for (const { line, cells } of body) {
    const cell = (i: number | undefined) => (i === undefined ? '' : (cells[i] ?? '').trim());
    try {
      if (notBooked(cell(c.status))) { skipped++; continue; } // cancelled, rejected or still pending orders
      const cur = cell(c.currency).toUpperCase() || currency;
      const money = (t: string) => (t ? Math.abs(parseAmount(t, decimal, cur)) : 0);
      const signed = c.amount !== undefined && cell(c.amount) ? parseAmount(cell(c.amount), decimal, cur) : null;
      const rawShares = c.shares !== undefined && cell(c.shares) ? num(cell(c.shares)) : 0;
      const shares = Math.abs(rawShares);
      // Without a type: a negative amount is money out (a buy), else a negative share count is a sale.
      const kind = c.type !== undefined ? kindOf(cell(c.type))
        : signed !== null ? (signed < 0 ? 'buy' : shares > 0 ? 'sell' : 'dividend')
        : rawShares !== 0 ? (rawShares < 0 ? 'sell' : 'buy') : null;
      if (kind === null) throw new Error(`Unknown type "${cell(c.type)}"`);
      if (kind === 'cash') { skipped++; continue; }
      const isin = cell(c.isin).toUpperCase();
      if (isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(isin)) throw new Error(`Not an ISIN: "${isin}"`);
      const asset = isin || assetSymbol(cell(c.symbol), cur);
      if (!asset) { skipped++; continue; }
      const fees = money(cell(c.fees)), taxes = money(cell(c.taxes));
      let gross = signed !== null ? Math.abs(signed) : Math.round(shares * num(cell(c.price)) * 10 ** minorDigits(cur));
      // A buy's amount is the money that left, fees included; a sale's what arrived. Add or take off the fees when the file lists them apart.
      if (!m.feesIncluded) gross = kind === 'buy' ? gross + fees : Math.max(0, gross - fees - (kind === 'sell' || kind === 'dividend' ? taxes : 0));
      rows.push({
        occurredAt: dateTime(cell(c.date)),
        type: kind, isin: asset, name: cell(c.name), sharesNano: Math.round(shares * 1e9),
        amount: kind === 'buy' || kind === 'transfer_out' ? -gross : gross, fees, taxes, currency: cur,
      });
    } catch (e) { errors.push({ line, message: (e as Error).message }); }
  }
  return { rows, skipped, errors };
}

/** What Keel would read from a broker export before importing: columns, the first trades, and what is missing. */
export function previewTradeCsv(text: string, currency: string, mapping?: TradeMapping) {
  const table = parseCsvLines(text, detectDelimiter(text));
  const m = mapping ?? guessTradeMapping(text);
  const c = m.columns;
  const issues: (Omit<CsvIssue, 'field'> & { field: TradeField | null })[] = [];
  if (c.date === undefined) issues.push({ field: 'date', level: 'error', message: 'Pick the trade date column.' });
  if (c.isin === undefined && c.symbol === undefined) issues.push({ field: 'isin', level: 'error', message: 'Pick the ISIN column, or the ticker or symbol column for crypto and brokers without ISINs: Keel tells assets apart by it.' });
  if (c.amount === undefined && (c.price === undefined || c.shares === undefined)) issues.push({ field: 'amount', level: 'error', message: 'Pick the amount column, or the shares and price columns so Keel can work it out.' });
  if (c.shares === undefined) issues.push({ field: 'shares', level: 'warning', message: 'No share count: positions, average cost and open buys cannot be worked out.' });
  if (c.type === undefined) issues.push({ field: 'type', level: 'warning', message: c.amount !== undefined
    ? 'No type column: negative amounts are read as buys, positive ones as sales (with shares) or dividends.'
    : 'No type column: negative share counts are read as sales, positive ones as buys. Check the preview.' });
  if (c.name === undefined) issues.push({ field: 'name', level: 'info', message: 'No name column: securities are shown by ISIN until Parqet or another file names them.' });
  if (c.fees === undefined) issues.push({ field: 'fees', level: 'info', message: 'No fees column: the amount is taken as is.' });
  if (c.currency === undefined) issues.push({ field: 'currency', level: 'info', message: `No currency column: every trade is read as ${currency}, the account's currency.` });
  let parsed: ReturnType<typeof readTradeCsv> = { rows: [], skipped: 0, errors: [] };
  if (!issues.some((i) => i.level === 'error')) parsed = readTradeCsv(text, currency, m);
  if (parsed.errors.length) issues.push({ field: null, level: 'warning', message: `${parsed.errors.length} line${parsed.errors.length === 1 ? '' : 's'} cannot be read and will be skipped: ${parsed.errors.slice(0, 3).map((e) => `line ${e.line} (${e.message})`).join(', ')}${parsed.errors.length > 3 ? ', …' : ''}` });
  if (parsed.skipped) issues.push({ field: null, level: 'info', message: `${parsed.skipped === 1 ? '1 line is' : `${parsed.skipped} lines are`} left out: cash lines belong to the bank side (deposits, withdrawals, interest, fees without a security), and cancelled or pending orders never happened.` });
  return {
    kind: 'trades' as const, mapping: m, headers: table[m.header]?.cells ?? [], sample: table.slice(m.header + 1, m.header + 6).map((r) => r.cells),
    rows: parsed.rows.slice(0, 5), count: parsed.rows.length, skipped: parsed.errors.length, issues, ready: parsed.rows.length > 0 && !issues.some((i) => i.level === 'error'),
  };
}
