import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatMoney, minorDigits, parseAmount, toDecimal } from './money.ts';

test('parseAmount handles German and English formats', () => {
  assert.equal(parseAmount('1.234,56', ',', 'EUR'), 123456);
  assert.equal(parseAmount('-1,234.56', '.', 'EUR'), -123456);
  assert.equal(parseAmount('−12,00', ',', 'EUR'), -1200);
  assert.equal(parseAmount('12,5-', ',', 'EUR'), -1250);
  assert.equal(parseAmount(' 7 ', ',', 'EUR'), 700);
  assert.equal(parseAmount('€ 3,10', ',', 'EUR'), 310);
  assert.equal(parseAmount('0,00', ',', 'EUR'), 0);
  assert.equal(parseAmount('1500', '.', 'JPY'), 1500);
});

test('parseAmount rejects garbage and extra decimals', () => {
  assert.throws(() => parseAmount('abc', ',', 'EUR'));
  assert.throws(() => parseAmount('1,234', ',', 'EUR'));
  assert.throws(() => parseAmount('1,2,3', ',', 'EUR'));
  assert.throws(() => parseAmount('10', ',', 'XYZ1'));
  assert.equal(parseAmount('1,230', ',', 'EUR'), 123); // trailing zero is fine
});

test('toDecimal and formatMoney are exact', () => {
  assert.equal(toDecimal(-123456, 'EUR'), '-1234.56');
  assert.equal(toDecimal(5, 'EUR'), '0.05');
  assert.equal(toDecimal(1500, 'JPY'), '1500');
  assert.equal(minorDigits('JPY'), 0);
  assert.equal(formatMoney(123456, 'EUR', 'en-US'), '€1,234.56');
});
