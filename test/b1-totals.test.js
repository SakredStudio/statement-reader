// Review 2026-12-15, B1: the row-to-row balance check cannot see a row missed at the very top or bottom of an
// M-Pesa statement, or a wrong amount on the oldest row. The statement's own SUMMARY "TOTAL:" line can.
// Every statement here is made up by the fixture makers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePdf } from '../src/index.js';
import { buildFixture as buildMpesa, ROWS, totalsOf } from './fixtures/make-mpesa-fixture.mjs';
import { buildFixture as buildGcash } from './fixtures/make-gcash-fixture.mjs';

const withRow = (i, change) => ROWS.map((row, k) => (k === i ? change([...row]) : row));
const longReceipt = (row) => { row[0] += 'X'; return row; }; // 11 characters: the parser does not take it for a row
const LAST = ROWS.length - 1;

test('M-Pesa: the sample agrees with its own SUMMARY TOTAL line', async () => {
  const result = await parsePdf(pdfjs, await buildMpesa());
  assert.deepEqual([result.meta.totalPaidIn, result.meta.totalPaidOut], [10000, 6173]);
  assert.deepEqual(result.totalsCheck, { checked: 2, mismatches: 0 });
  assert.deepEqual(result.warnings, []);
});

test('M-Pesa: a row missed at the very top is reported, not passed', async () => {
  // The statement prints 13 rows and their true totals; the newest row cannot be read.
  const result = await parsePdf(pdfjs, await buildMpesa({ rows: withRow(0, longReceipt) }));
  assert.equal(result.transactions.length, ROWS.length - 1);
  assert.equal(result.balanceCheck.mismatches, 0, 'the row-to-row check alone cannot see it');
  assert.deepEqual(result.totalsCheck, { checked: 2, mismatches: 1 });
  assert.ok(result.warnings.some((w) => /6,?173\.00/.test(w) && /6,?073\.00/.test(w) && /missing or misread/.test(w)), result.warnings.join(' | '));
});

test('M-Pesa: a row missed at the very bottom is reported, not passed', async () => {
  const result = await parsePdf(pdfjs, await buildMpesa({ rows: withRow(LAST, longReceipt) }));
  assert.equal(result.transactions.length, ROWS.length - 1);
  assert.equal(result.balanceCheck.mismatches, 0, 'the row-to-row check alone cannot see it');
  assert.deepEqual(result.totalsCheck, { checked: 2, mismatches: 1 });
  assert.ok(result.warnings.some((w) => /10,?000\.00/.test(w) && /9,?500\.00/.test(w)), result.warnings.join(' | '));
});

test('M-Pesa: a wrong amount on the oldest row is reported, not passed', async () => {
  // The oldest row reads 900.00 paid in where the statement's totals say 500.00; its balance is unchanged.
  const rows = withRow(LAST, (row) => { row[4] = '900.00'; return row; });
  const result = await parsePdf(pdfjs, await buildMpesa({ rows, total: totalsOf(ROWS) }));
  assert.equal(result.transactions.length, ROWS.length);
  assert.equal(result.balanceCheck.mismatches, 0, 'the row-to-row check alone cannot see it');
  assert.deepEqual(result.totalsCheck, { checked: 2, mismatches: 1 });
  assert.ok(result.warnings.some((w) => /10,?000\.00/.test(w) && /10,?400\.00/.test(w)), result.warnings.join(' | '));
});

test('M-Pesa: with no SUMMARY TOTAL line the reader says the first and last rows are not covered', async () => {
  const result = await parsePdf(pdfjs, await buildMpesa({ total: null }));
  assert.equal(result.transactions.length, ROWS.length);
  assert.deepEqual(result.totalsCheck, { checked: 0, mismatches: 0 });
  assert.ok(result.warnings.some((w) => /TOTAL/.test(w) && /first and last rows/.test(w)), result.warnings.join(' | '));
});

test('GCash: with no Total Debit and Total Credit lines the reader says so instead of staying silent', async () => {
  const result = await parsePdf(pdfjs, await buildGcash({ totals: false }));
  assert.deepEqual(result.totalsCheck, { checked: 0, mismatches: 0 });
  assert.ok(result.warnings.some((w) => /Total Debit/.test(w) && /Total Credit/.test(w) && /first and last rows/.test(w)), result.warnings.join(' | '));
});

test('the page does not call the M-Pesa totals by GCash names', async () => {
  const { readFile } = await import('node:fs/promises');
  const app = await readFile(new URL('../web/app.js', import.meta.url), 'utf8');
  const ok = app.match(/note\('ok', "(Totals check passed[^"]*)"\)/);
  assert.ok(ok, 'the totals note is still there');
  assert.doesNotMatch(ok[1], /Debit|Credit/);
});
