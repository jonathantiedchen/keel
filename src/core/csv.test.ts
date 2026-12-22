import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseCsv, parseDate, previewBankCsv, readBankCsv } from './csv.ts';

test('parseCsv handles quotes, escaped quotes and CRLF', () => {
  assert.deepEqual(parseCsv('a;"b;c";"say ""hi"""\r\n1;2;3\r\n', ';'), [
    ['a', 'b;c', 'say "hi"'],
    ['1', '2', '3'],
  ]);
});

test('parseDate accepts ISO and day-first dates, rejects impossible ones', () => {
  assert.equal(parseDate('2026-11-03'), '2026-11-03');
  assert.equal(parseDate('03.11.2026'), '2026-11-03');
  assert.equal(parseDate('3.11.26'), '2026-11-03');
  assert.throws(() => parseDate('31.02.2026'));
});

test('readBankCsv reads a German export with a preamble', () => {
  const csv = [
    '"Kontonummer:";"DE00 1234";',
    '',
    '"Buchungstag";"Wertstellung";"Begünstigter/Zahlungspflichtiger";"Verwendungszweck";"Betrag (EUR)"',
    '"01.11.2026";"01.11.2026";"ACME GmbH";"Gehalt November";"3.250,00"',
    '"02.11.2026";"02.11.2026";"REWE";"Einkauf";"-45,67"',
    '"kaputt";"";"";"";"1,00"',
  ].join('\n');
  const { rows, errors } = readBankCsv(csv, 'EUR');
  assert.deepEqual(rows, [
    { date: '2026-11-01', amount: 325000, currency: 'EUR', counterparty: 'ACME GmbH', description: 'Gehalt November' },
    { date: '2026-11-02', amount: -4567, currency: 'EUR', counterparty: 'REWE', description: 'Einkauf' },
  ]);
  assert.equal(errors.length, 1);
  assert.equal(errors[0]!.line, 6);
});

test('readBankCsv reads an English export with a currency column', () => {
  const csv = 'Date,Description,Amount,Currency\n2026-11-05,Coffee,-3.50,USD\n';
  const { rows } = readBankCsv(csv, 'EUR');
  assert.deepEqual(rows, [{ date: '2026-11-05', amount: -350, currency: 'USD', counterparty: '', description: 'Coffee' }]);
});

test('readBankCsv refuses a file without a date and amount header', () => {
  assert.throws(() => readBankCsv('foo,bar\n1,2\n', 'EUR'), /No header/);
});

test('split money-out and money-in columns become one signed amount', () => {
  const csv = 'Datum;Empfänger;Soll;Haben\n01.11.2026;REWE;45,67;\n02.11.2026;ACME;;3.250,00\n';
  assert.deepEqual(readBankCsv(csv, 'EUR').rows.map((r) => [r.counterparty, r.amount]), [['REWE', -4567], ['ACME', 325000]]);
});

test('preview: suggests columns, flags what is missing, and follows a corrected mapping', () => {
  const csv = 'When,Text,Sum\n2026-11-05,Coffee,-3.50\n';
  const guess = previewBankCsv(csv, 'EUR');
  assert.equal(guess.ready, false);
  assert.ok(guess.issues.some((i) => i.field === 'date' && i.level === 'error'));
  const fixed = previewBankCsv(csv, 'EUR', { header: 0, columns: { date: 0, description: 1, amount: 2 } });
  assert.equal(fixed.ready, true);
  assert.deepEqual(fixed.rows, [{ date: '2026-11-05', amount: -350, currency: 'EUR', counterparty: '', description: 'Coffee' }]);
  assert.ok(fixed.issues.some((i) => i.field === 'counterparty' && i.level === 'warning'));
});
