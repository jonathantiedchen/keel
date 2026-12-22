// Bank CSV import: a small RFC 4180 parser plus header detection for common German and English exports.
import { parseAmount } from './money.ts';

export interface BankRow {
  date: string; // YYYY-MM-DD
  amount: number; // minor units, signed
  currency: string;
  counterparty: string;
  description: string;
}

export interface CsvResult {
  rows: BankRow[];
  errors: { line: number; message: string }[];
  skipped: number; // pending, reverted or cancelled: not booked (yet)
  nextSection?: number; // line where a second account's bookings start (Comdirect puts every account in one file)
}

// Status words of bookings that have not (or never will) come through: Revolut, DKB, Scalable, brokers in general.
const NOT_BOOKED = /pending|revert|declin|fail|cancel|reject|expire|vorgemerkt|storniert|^offen$/i;
export const notBooked = (status: string) => NOT_BOOKED.test(status.trim());

/** Parses CSV text (quotes, escaped quotes, CRLF, BOM) into non-blank rows with their 1-based line number. */
export function parseCsvLines(text: string, delimiter: string): { line: number; cells: string[] }[] {
  const rows: { line: number; cells: string[] }[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const s = text.replace(/^﻿/, '');
  const end = () => {
    row.push(cell);
    if (row.some((x) => x.trim() !== '')) rows.push({ line: rowLine, cells: row });
    row = []; cell = ''; rowLine = line;
  };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '\n' || (c === '\r' && s[i + 1] !== '\n')) line++;
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === delimiter) { row.push(cell); cell = ''; }
    else if (c === '\n') end();
    else if (c !== '\r') cell += c;
    else if (s[i + 1] !== '\n') end();
  }
  if (cell !== '' || row.length > 0) end();
  return rows;
}

export const parseCsv = (text: string, delimiter: string): string[][] => parseCsvLines(text, delimiter).map((r) => r.cells);

/** Picks the delimiter that splits the most lines into the most columns. */
export function detectDelimiter(text: string): string {
  const sample = text.split(/\r?\n/).slice(0, 30).join('\n');
  let best = ',';
  let bestCells = 0;
  for (const d of [';', ',', '\t']) {
    const cells = parseCsv(sample, d).reduce((n, r) => n + r.length, 0);
    if (cells > bestCells) { best = d; bestCells = cells; }
  }
  return best;
}

const norm = (s: string) => s.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');

// Header names in priority order; matching is on normalised prefixes, so "Betrag (EUR)" matches "betrag".
// Debit and credit come before amount, so "Betrag Soll" is read as money out and not as a signed amount.
const HEADERS = {
  date: ['bookingdate', 'buchungstag', 'buchungsdatum', 'date', 'datum', 'transactiondate', 'completeddate', 'valuta', 'wertstellung'],
  debit: ['debit', 'soll', 'betragsoll', 'belastung', 'ausgang', 'withdrawal', 'moneyout', 'paidout'],
  credit: ['credit', 'haben', 'betraghaben', 'gutschrift', 'eingang', 'deposit', 'moneyin', 'paidin'],
  amount: ['amount', 'betrag', 'umsatz', 'value'],
  currency: ['currency', 'währung', 'waehrung'],
  counterparty: ['counterparty', 'payee', 'beguenstigterzahlungspflichtiger', 'begünstigterzahlungspflichtiger', 'zahlungsempfänger', 'zahlungspflichtigerzahlungsempfänger', 'auftraggeberbegünstigter', 'empfänger', 'auftraggeber', 'name'],
  description: ['description', 'verwendungszweck', 'reference', 'purpose', 'memo', 'details', 'buchungstext'],
  // DKB splits who paid and who was paid: money in takes the payer as counterparty.
  payer: ['zahlungspflichtiger', 'payer'],
  fee: ['fee', 'gebühr', 'gebuehr', 'entgelt'],
  status: ['status', 'state'],
} as const;

export type CsvField = keyof typeof HEADERS;
/** Which file column holds which piece of a booking; `header` is the index of the header row among the file's non-blank rows. */
export interface CsvMapping { header: number; columns: Partial<Record<CsvField, number>> }

function findColumns(header: string[]): Partial<Record<CsvField, number>> {
  const cols = header.map(norm);
  const found: Partial<Record<CsvField, number>> = {};
  for (const field of Object.keys(HEADERS) as CsvField[]) {
    for (const name of HEADERS[field]) {
      const i = cols.findIndex((c, idx) => c.startsWith(name) && !Object.values(found).includes(idx));
      if (i >= 0) { found[field] = i; break; }
    }
  }
  if (found.amount !== undefined) { delete found.debit; delete found.credit; } // a signed amount wins over split columns
  return found;
}

const hasAmount = (c: Partial<Record<CsvField, number>>) => c.amount !== undefined || c.debit !== undefined || c.credit !== undefined;

/** Parses "2026-11-03", "03.11.2026", "03.11.26" or "03/11/2026" (day first) into YYYY-MM-DD. */
export function parseDate(text: string): string {
  const t = text.trim();
  let m = /^(\d{4})-(\d{2})-(\d{2})/.exec(t);
  let y: number, mo: number, d: number;
  if (m) { y = +m[1]!; mo = +m[2]!; d = +m[3]!; }
  else if ((m = /^(\d{1,2})[./](\d{1,2})[./](\d{2}|\d{4})$/.exec(t))) {
    d = +m[1]!; mo = +m[2]!; y = +m[3]!;
    if (y < 100) y += 2000;
  } else throw new Error(`Not a date: "${text}"`);
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) throw new Error(`Not a date: "${text}"`);
  return date.toISOString().slice(0, 10);
}

const dated = (text: string | undefined) => { try { parseDate(text ?? ''); return true; } catch { return false; } };
const isHeader = (c: Partial<Record<CsvField, number>>) => c.date !== undefined && hasAmount(c);
type Table = ReturnType<typeof parseCsvLines>;
/** A header row is followed by bookings: one of the next rows has a date where it says. Preamble lines ("Datei erstellt am") are not. */
function headerAt(table: Table, i: number): boolean {
  const c = findColumns(table[i]!.cells);
  return isHeader(c) && table.slice(i + 1, i + 4).some((r) => dated(r.cells[c.date!]));
}

/** The header row and columns Keel would use for this file, found from the column names. */
export function guessMapping(text: string): CsvMapping {
  const table = parseCsvLines(text, detectDelimiter(text));
  let header = table.findIndex((_, i) => headerAt(table, i));
  if (header < 0) header = table.findIndex((r) => isHeader(findColumns(r.cells)));
  return header < 0 ? { header: 0, columns: table[0] ? findColumns(table[0].cells) : {} } : { header, columns: findColumns(table[header]!.cells) };
}

/** Rows of the section under the header: up to the next account's header and its title lines, if the file has one. */
function section(table: Table, header: number, dateCol: number): { body: Table; nextSection?: number } {
  let end = table.findIndex((_, i) => i > header && headerAt(table, i));
  if (end < 0) return { body: table.slice(header + 1) };
  const nextSection = table[end]!.line;
  while (end > header + 1 && !dated(table[end - 1]!.cells[dateCol])) end--; // the old balance and the next account's title
  return { body: table.slice(header + 1, end), nextSection };
}

/**
 * Turns a bank export into rows, with the columns given or found from the header names. Detects the decimal
 * separator from the amount columns, and reports bad lines instead of dropping them.
 */
export function readBankCsv(text: string, defaultCurrency: string, mapping?: CsvMapping): CsvResult {
  const table = parseCsvLines(text, detectDelimiter(text));
  const m = mapping ?? guessMapping(text);
  const cols = m.columns;
  if (!table[m.header] || cols.date === undefined || !hasAmount(cols)) throw new Error('No header with a date and an amount column found');
  const { body, nextSection } = section(table, m.header, cols.date);
  const amounts = body.flatMap((r) => [cols.amount, cols.debit, cols.credit, cols.fee].filter((i) => i !== undefined).map((i) => r.cells[i] ?? ''));
  const decimal: ',' | '.' = amounts.some((a) => /,\d{1,2}\s*-?$/.test(a.trim())) ? ',' : '.';

  const result: CsvResult = { rows: [], errors: [], skipped: 0, nextSection };
  body.forEach(({ line, cells: r }) => {
    try {
      const currency = (cols.currency !== undefined && r[cols.currency]?.trim().toUpperCase()) || defaultCurrency;
      const cell = (i: number | undefined) => (i === undefined ? '' : r[i]?.trim() ?? '');
      if (notBooked(cell(cols.status)) || notBooked(cell(cols.date))) { result.skipped++; return; } // Comdirect writes "offen" as the date
      let amount: number;
      if (cols.amount !== undefined) amount = parseAmount(cell(cols.amount), decimal, currency);
      else {
        // Split columns: money out and money in, each usually without a sign.
        const out = cell(cols.debit), into = cell(cols.credit);
        if (!out && !into) throw new Error('No amount in either column');
        amount = (into ? Math.abs(parseAmount(into, decimal, currency)) : 0) - (out ? Math.abs(parseAmount(out, decimal, currency)) : 0);
      }
      if (cell(cols.fee)) amount -= Math.abs(parseAmount(cell(cols.fee), decimal, currency)); // Revolut lists fees apart from the amount
      const payer = amount > 0 ? cell(cols.payer) : '';
      result.rows.push({ date: parseDate(cell(cols.date)), amount, currency, counterparty: payer || cell(cols.counterparty), description: cell(cols.description) });
    } catch (e) {
      result.errors.push({ line, message: (e as Error).message });
    }
  });
  return result;
}

export interface CsvIssue { field: CsvField | null; level: 'error' | 'warning' | 'info'; message: string }

/** What Keel would read from a file, before importing: the columns, a few parsed rows, and what is missing. */
export function previewBankCsv(text: string, defaultCurrency: string, mapping?: CsvMapping) {
  const table = parseCsvLines(text, detectDelimiter(text));
  const m = mapping ?? guessMapping(text);
  const headers = table[m.header]?.cells ?? [];
  const sample = table.slice(m.header + 1, m.header + 6).map((r) => r.cells);
  const c = m.columns;
  const issues: CsvIssue[] = [];
  if (c.date === undefined) issues.push({ field: 'date', level: 'error', message: 'Pick the column with the booking date. Without it Keel cannot place bookings in a month.' });
  if (!hasAmount(c)) issues.push({ field: 'amount', level: 'error', message: 'Pick the amount column, or the money-out and money-in columns if your bank splits them.' });
  else if (c.amount === undefined && (c.debit === undefined || c.credit === undefined))
    issues.push({ field: c.debit === undefined ? 'debit' : 'credit', level: 'warning', message: `Only money ${c.debit === undefined ? 'in' : 'out'} is read: pick the money-${c.debit === undefined ? 'out' : 'in'} column too, or your cash flow will be one-sided.` });
  if (c.counterparty === undefined) issues.push({ field: 'counterparty', level: 'warning', message: 'No counterparty: rules and AI categorising then work from the description alone, which is less reliable.' });
  if (c.description === undefined) issues.push({ field: 'description', level: 'info', message: 'No description: fine if the counterparty column says who was paid.' });
  if (c.currency === undefined) issues.push({ field: 'currency', level: 'info', message: `No currency column: every booking is read as ${defaultCurrency}, the account's currency.` });
  let parsed: CsvResult = { rows: [], errors: [], skipped: 0 };
  if (!issues.some((i) => i.level === 'error')) {
    try { parsed = readBankCsv(text, defaultCurrency, m); } catch (e) { issues.push({ field: null, level: 'error', message: (e as Error).message }); }
  }
  if (parsed.errors.length) issues.push({ field: null, level: 'warning', message: `${parsed.errors.length} line${parsed.errors.length === 1 ? '' : 's'} cannot be read and will be skipped: ${parsed.errors.slice(0, 3).map((e) => `line ${e.line} (${e.message})`).join(', ')}${parsed.errors.length > 3 ? ', …' : ''}` });
  if (parsed.skipped) issues.push({ field: 'status', level: 'info', message: `${parsed.skipped === 1 ? '1 booking is' : `${parsed.skipped} bookings are`} pending, reverted or cancelled and left out. Once booked, they come with a later export.` });
  if (parsed.nextSection) issues.push({ field: null, level: 'info', message: `This file holds more than one account: Keel reads the first, up to line ${parsed.nextSection}. Export the other account on its own and import it into its own account.` });
  if (sample.some((r) => c.date !== undefined && /^\d{1,2}\/\d{1,2}\//.test(r[c.date] ?? '')))
    issues.push({ field: 'date', level: 'info', message: 'Dates with slashes are read day first (31/01/2026). Check the preview if your bank writes month first.' });
  return { kind: 'bank' as const, mapping: m, headers, sample, rows: parsed.rows.slice(0, 5), count: parsed.rows.length, skipped: parsed.errors.length, issues, ready: parsed.rows.length > 0 && !issues.some((i) => i.level === 'error') };
}
