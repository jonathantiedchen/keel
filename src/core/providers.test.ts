// Exports as the common German banks, neobanks, brokers and crypto exchanges write them (shortened, made-up data).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { previewBankCsv, readBankCsv } from './csv.ts';
import { isTradeCsv, readTradeCsv } from './tradecsv.ts';

const bank = (csv: string) => readBankCsv(csv, 'EUR');
const brief = (rows: ReturnType<typeof bank>['rows']) => rows.map((r) => [r.date, r.amount, r.counterparty || r.description]);

test('Revolut: only completed bookings, fees taken off the amount', () => {
  const r = bank([
    'Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance',
    'CARD_PAYMENT,Current,2026-11-01 10:00:00,2026-11-02 10:00:00,Rewe,-20.00,0.00,EUR,COMPLETED,100.00',
    'CARD_PAYMENT,Current,2026-11-03 10:00:00,,Amazon,-50.00,0.00,EUR,REVERTED,',
    'CARD_PAYMENT,Current,2026-11-05 10:00:00,2026-11-06 10:00:00,Hotel London,-80.00,1.50,EUR,COMPLETED,18.50',
    'CARD_PAYMENT,Current,2026-11-07 10:00:00,,Lidl,-5.00,0.00,EUR,PENDING,',
  ].join('\n'));
  assert.deepEqual(brief(r.rows), [['2026-11-02', -2000, 'Rewe'], ['2026-11-06', -8150, 'Hotel London']]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.skipped, 2);
});

test('DKB: the payer is the counterparty of money in, pending bookings wait', () => {
  const r = bank([
    '"Girokonto";"DE00 1203 0000 0000 0000 00"', '"Kontostand vom 01.12.2026:";"1.000,00 €"', '',
    '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)"',
    '"01.11.26";"01.11.26";"Gebucht";"ACME GmbH";"Max Muster";"Gehalt";"Eingang";"DE1";"3.000,00"',
    '"02.11.26";"02.11.26";"Gebucht";"Max Muster";"REWE";"Einkauf";"Ausgang";"DE2";"-20,00"',
    '"03.11.26";"03.11.26";"Vorgemerkt";"Max Muster";"Netflix";"Abo";"Ausgang";"DE3";"-12,99"',
  ].join('\n'));
  assert.deepEqual(brief(r.rows), [['2026-11-01', 300000, 'ACME GmbH'], ['2026-11-02', -2000, 'REWE']]);
  assert.equal(r.skipped, 1);
});

test('ING: header after a long preamble, two currency columns', () => {
  const r = bank([
    'Umsatzanzeige;Datei erstellt am: 02.12.2026 10:00', ';Letztes Update: aktuell', '',
    'IBAN;DE00 5001 0517 0000 0000 00', 'Kontoname;Girokonto', 'Bank;ING', 'Zeitraum;01.11.2026 - 30.11.2026', 'Saldo;1.000,00;EUR', '',
    'Sortierung;Datum absteigend', '',
    'In der CSV-Datei finden Sie alle bereits gebuchten Umsätze.', '',
    'Buchung;Valuta;Auftraggeber/Empfänger;Buchungstext;Verwendungszweck;Saldo;Währung;Betrag;Währung',
    '03.11.2026;03.11.2026;REWE Markt;Lastschrift;Einkauf;980,00;EUR;-20,00;EUR',
  ].join('\n'));
  assert.deepEqual(brief(r.rows), [['2026-11-03', -2000, 'REWE Markt']]);
});

test('Comdirect: open bookings wait, and only the first account of a combined export is read', () => {
  const csv = [
    ';', '"Umsätze Girokonto";"Zeitraum: 30 Tage";', '"Neuer Kontostand";"1.234,56 EUR";', '',
    '"Buchungstag";"Wertstellung (Valuta)";"Vorgang";"Buchungstext";"Umsatz in EUR";',
    '"offen";"--";"Lastschrift / Belastung";"Auftraggeber: Netflix";"-12,99";',
    '"03.11.2026";"03.11.2026";"Lastschrift / Belastung";"Auftraggeber: REWE";"-20,00";',
    '"01.11.2026";"01.11.2026";"Übertrag / Überweisung";"Auftraggeber: ACME GmbH Buchungstext: Gehalt";"3.000,00";', '',
    '"Alter Kontostand";"1.000,00 EUR";', ';', '"Umsätze Visa-Karte (Kreditkarte)";"Zeitraum: 30 Tage";', '"Neuer Kontostand";"-50,00 EUR";', '',
    '"Buchungstag";"Umsatztag";"Vorgang";"Referenz";"Buchungstext";"Umsatz in EUR";',
    '"02.11.2026";"01.11.2026";"Visa-Umsatz";"123";"AMAZON";"-50,00";',
  ].join('\n');
  const r = bank(csv);
  assert.deepEqual(brief(r.rows), [['2026-11-03', -2000, 'Auftraggeber: REWE'], ['2026-11-01', 300000, 'Auftraggeber: ACME GmbH Buchungstext: Gehalt']]);
  assert.deepEqual(r.errors, []);
  assert.equal(r.skipped, 1);
  assert.ok(previewBankCsv(csv, 'EUR').issues.some((i) => /more than one account/.test(i.message)));
});

const trades = (csv: string) => {
  assert.equal(isTradeCsv(csv), true);
  const r = readTradeCsv(csv, 'EUR');
  return { ...r, brief: r.rows.map((t) => [t.occurredAt, t.type, t.isin, t.sharesNano / 1e9, t.amount, t.fees, t.currency]) };
};

test('Trading 212: Time column, shares, and the total in its own currency', () => {
  const r = trades([
    'Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Total,Currency (Total),ID',
    'Deposit,2026-11-01 09:00:00,,,,,,,,1000.00,EUR,D1',
    'Market buy,2026-11-01 10:00:00,US0378331005,AAPL,Apple,1.5,200.00,USD,1.10,272.73,EUR,EOF1',
    'Dividend (Dividend),2026-11-15 10:00:00,US0378331005,AAPL,Apple,1.5,0.25,USD,1.10,0.34,EUR,',
  ].join('\n'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.brief, [
    ['2026-11-01T10:00:00', 'buy', 'US0378331005', 1.5, -27273, 0, 'EUR'],
    ['2026-11-15T10:00:00', 'dividend', 'US0378331005', 1.5, 34, 0, 'EUR'],
  ]);
  assert.equal(r.skipped, 1);
});

test('Scalable Capital: cancelled orders and cash lines left out, the description names the security', () => {
  const r = trades([
    'date;time;status;reference;description;assetType;type;isin;shares;price;amount;fee;tax;currency',
    '2026-11-03;10:00:00;Executed;R1;iShares Core MSCI World;Security;Savings plan;IE00B4L5Y983;2,5;100,00;-250,00;0,00;0,00;EUR',
    '2026-11-04;10:00:00;Cancelled;R2;Apple;Security;Buy;US0378331005;1;200,00;-200,00;0,99;0,00;EUR',
    '2026-11-05;10:00:00;Executed;R3;Deposit;Cash;Deposit;;;;500,00;0,00;0,00;EUR',
  ].join('\n'));
  assert.deepEqual(r.brief, [['2026-11-03', 'buy', 'IE00B4L5Y983', 2.5, -25000, 0, 'EUR']]);
  assert.equal(r.rows[0]!.name, 'iShares Core MSCI World');
  assert.equal(r.skipped, 2);
});

test('Kraken trades: crypto by pair without the quote currency, cost plus fee is what a buy took', () => {
  const r = trades([
    'txid,ordertxid,pair,time,type,ordertype,price,cost,fee,vol,margin,misc,ledgers',
    'T1,O1,XBTEUR,2026-11-01 10:00:00.1234,buy,market,80000.0,800.00,2.08,0.01,0.0,,L1',
    'T2,O2,ETH/EUR,2026-11-02 11:00:00.0000,sell,limit,3000.0,300.00,0.78,0.1,0.0,,L2',
  ].join('\n'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.brief, [
    ['2026-11-01T10:00:00', 'buy', 'BTC', 0.01, -80208, 208, 'EUR'],
    ['2026-11-02T11:00:00', 'sell', 'ETH', 0.1, 29922, 78, 'EUR'],
  ]);
});

test('Coinbase: preamble, symbols, sends and staking rewards move coins', () => {
  const r = trades([
    'You can use this transaction report to inform your likely tax obligations.', '', 'Transactions', 'User,Max Muster,abc', '',
    'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes',
    'a1,2026-11-01 10:00:00 UTC,Buy,BTC,0.001,EUR,€80000.00,€80.00,€81.99,€1.99,Bought 0.001 BTC',
    'a2,2026-11-03 10:00:00 UTC,Send,BTC,0.0005,EUR,€81000.00,€40.50,€40.50,€0.00,Sent to wallet',
    'a3,2026-11-04 10:00:00 UTC,Staking Income,ETH,0.0001,EUR,€3000.00,€0.30,€0.30,€0.00,',
    'a4,2026-11-05 10:00:00 UTC,Deposit,EUR,100,EUR,€1.00,€100.00,€100.00,€0.00,',
  ].join('\n'));
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.brief, [
    ['2026-11-01T10:00:00', 'buy', 'BTC', 0.001, -8199, 199, 'EUR'],
    ['2026-11-03T10:00:00', 'transfer_out', 'BTC', 0.0005, -4050, 0, 'EUR'],
    ['2026-11-04T10:00:00', 'transfer_in', 'ETH', 0.0001, 30, 0, 'EUR'],
  ]);
  assert.equal(r.skipped, 1);
});
