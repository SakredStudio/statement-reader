// Review 2026-12-15, B4: a row whose details wrap across a page break lost the wrapped part, because the table
// heading repeated on the new page ended the open row. Every statement here is made up by the fixture makers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePdf, parseItems } from '../src/index.js';
import { buildFixture as buildMpesa, ROWS as MPESA_ROWS } from './fixtures/make-mpesa-fixture.mjs';
import { buildFixture as buildGcash, ROWS as GCASH_ROWS } from './fixtures/make-gcash-fixture.mjs';

test('M-Pesa: details that wrap across a page break are kept whole', async () => {
  // Row 1 is "Merchant Payment to 000111 - SAMPLE" / "GROCERS LTD": page 1 ends after its first line.
  const result = await parsePdf(pdfjs, await buildMpesa({ breakInside: 1 }));
  assert.equal(result.transactions.length, MPESA_ROWS.length);
  const tx = result.transactions[1];
  assert.equal(tx.details, 'Merchant Payment to 000111 - SAMPLE GROCERS LTD');
  assert.equal(tx.counterparty, '000111 - SAMPLE GROCERS LTD');
  assert.equal(tx.type, 'buy_goods');
  // every other row reads as before, and nothing from the page foot is glued on
  result.transactions.forEach((t, i) => assert.equal(t.details, MPESA_ROWS[i][2].join(' ')));
  assert.equal(result.balanceCheck.mismatches, 0);
  assert.deepEqual(result.warnings, []);
});

test('GCash: a description that wraps across a page break is kept whole', async () => {
  // Row 6 is "Payment to Example Streaming Subscription" / "Monthly Plan".
  const result = await parsePdf(pdfjs, await buildGcash({ breakInside: 6 }));
  assert.equal(result.transactions.length, GCASH_ROWS.length);
  assert.equal(result.transactions[6].details, 'Payment to Example Streaming Subscription Monthly Plan');
  assert.equal(result.transactions[6].counterparty, 'Example Streaming Subscription Monthly Plan');
  result.transactions.forEach((t, i) => assert.equal(t.details, GCASH_ROWS[i][1].join(' ')));
  assert.deepEqual(result.warnings, []);
});

// Positioned text items, as pdf.js hands them over: a heading, one row at the foot of page 1, then page 2.
const HEADER = [
  ['Receipt No.', 30], ['Completion Time', 100], ['Details', 205], ['Transaction Status', 365],
  ['Paid In', 430], ['Withdrawn', 480], ['Balance', 535],
];
const at = (cells, y, page) => cells.map(([str, x]) => ({ str, x, y, page }));
const pageOne = [
  { str: 'MPESA FULL STATEMENT', x: 30, y: 50, page: 1 },
  ...at([['TOTAL:', 30], ['0.00', 250], ['350.00', 350]], 80, 1),
  ...at(HEADER, 100, 1),
  ...at([['TEST00002R', 30], ['2026-01-02 19:00:00', 100], ['Merchant Payment to 000111 - SAMPLE', 205], ['Completed', 365], ['-250.00', 480], ['400.00', 535]], 700, 1),
  { str: 'Page 1 of 2', x: 280, y: 766, page: 1 },
];
const olderRow = at([['TEST00001Q', 30], ['2026-01-01 08:00:00', 100], ['Airtime Purchase', 205], ['Completed', 365], ['-100.00', 480], ['650.00', 535]], 90, 2);

test('M-Pesa: a wrapped completion time and details on the next page still reach their row', () => {
  const { transactions } = parseItems([
    ...pageOne.map((it) => (it.str === '2026-01-02 19:00:00' ? { ...it, str: '2026-01-02' } : it)),
    ...at(HEADER, 40, 2),
    ...at([['19:00:00', 100], ['GROCERS LTD', 205]], 54, 2),
    ...olderRow,
  ]);
  assert.deepEqual(transactions.map((t) => [t.time, t.details]), [
    ['19:00:00', 'Merchant Payment to 000111 - SAMPLE GROCERS LTD'], ['08:00:00', 'Airtime Purchase'],
  ]);
});

test('M-Pesa: after a page break, text that is not in the details column is still never glued on', () => {
  const { transactions, warnings } = parseItems([
    ...pageOne,
    ...at(HEADER, 40, 2),
    { str: 'Some unknown line across the page', x: 30, y: 54, page: 2 },
    { str: 'GROCERS LTD', x: 205, y: 68, page: 2 },
    ...olderRow,
  ]);
  assert.deepEqual(transactions.map((t) => t.details), ['Merchant Payment to 000111 - SAMPLE', 'Airtime Purchase']);
  assert.deepEqual(warnings, []);
});
