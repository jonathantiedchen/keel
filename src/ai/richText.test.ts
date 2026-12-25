import { test } from 'node:test';
import assert from 'node:assert/strict';
import { blocks, inline } from '../../web/richText.ts';

test('answers: tables, lists, headings and bold are recognised, plain text and amounts stay as written', () => {
  assert.deepEqual(blocks('Your **three**:\n\n| Category | Per month |\n|---|---:|\n| Dining out | 152,40 EUR |\n\n- up\n\n- steady\n1. first\n2. second\n### Next\nLine one\nline two'), [
    { kind: 'p', text: 'Your **three**:' },
    { kind: 'table', head: ['Category', 'Per month'], rows: [['Dining out', '152,40 EUR']] },
    { kind: 'ul', start: 1, items: ['up', 'steady'] },
    { kind: 'ol', start: 1, items: ['first', 'second'] },
    { kind: 'h', text: 'Next' },
    { kind: 'p', text: 'Line one\nline two' },
  ]);
  assert.deepEqual(blocks('-50,00 EUR at A|B\n2026-12-01 was 3 * 4'), [{ kind: 'p', text: '-50,00 EUR at A|B\n2026-12-01 was 3 * 4' }]);
  assert.deepEqual(blocks(''), []);
  assert.deepEqual(inline('a **b** `c` <i>'), [{ text: 'a ' }, { text: 'b', as: 'b' }, { text: ' ' }, { text: 'c', as: 'code' }, { text: ' <i>' }]);
  assert.deepEqual(inline('0.20 % [2].'), [{ text: '0.20 % ' }, { text: '2', as: 'cite' }, { text: '.' }]);
});
