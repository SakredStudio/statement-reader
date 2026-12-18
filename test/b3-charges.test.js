// Review 2026-12-15, B3: a payment to a business with "charge" in its name (or a GCash name ending in "fee",
// like COFFEE) was counted as a wallet charge. Every statement here is made up by the fixture makers.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as pdfjs from 'pdfjs-dist/legacy/build/pdf.mjs';
import { parsePdf } from '../src/index.js';
import { classify as mpesa } from '../src/parsers/mpesa-ke.js';
import { classify as gcash } from '../src/parsers/gcash-ph.js';
import { buildFixture as buildMpesa } from './fixtures/make-mpesa-fixture.mjs';
import { buildFixture as buildGcash, ROWS as GCASH_ROWS } from './fixtures/make-gcash-fixture.mjs';

test('M-Pesa: a business with "charge" in its name is a payment, not a wallet charge', () => {
  assert.equal(mpesa('Merchant Payment to 000111 - TURBOCHARGE AUTO SPARES'), 'buy_goods');
  assert.equal(mpesa('Pay Bill to 000333 - RECHARGE KENYA'), 'paybill');
  assert.equal(mpesa('Pay Bill Online to 000333 - RECHARGE KENYA Acc. 12345678'), 'paybill');
  // even when the name ends in the word itself
  assert.equal(mpesa('Merchant Payment to 000111 - SAMPLE SUPER CHARGE'), 'buy_goods');
  assert.equal(mpesa('Pay Bill to 000333 - SAMPLE POWER Acc. CHARGE'), 'paybill');
  assert.equal(mpesa('Customer Transfer to 0700000002 - JOHN CHARGE'), 'send_money');
  assert.equal(mpesa('Funds received from 0700000001 - JANE CHARGE'), 'received_money');
});

test('M-Pesa: the wallet\'s own charge rows are still charges', () => {
  for (const details of ['Withdrawal Charge', 'Pay Bill Charge', 'Customer Transfer of Funds Charge', 'Pay Merchant Charge', 'Customer Send Money to Micro SME Business Charge']) {
    assert.equal(mpesa(details), 'charge', details);
  }
});

test('M-Pesa statement: the Charges total counts only the real charge rows', async () => {
  // Newest first. [receipt, time, details (lines), status, paidIn, withdrawn, balance]
  const rows = [
    ['TEST00005U', '2026-01-03 12:45:50', ['Pay Bill Charge'], 'Completed', '', '-23.00', '1,727.00'],
    ['TEST00005U', '2026-01-03 12:45:50', ['Pay Bill to 000333 - RECHARGE KENYA Acc.', '12345678'], 'Completed', '', '-1,500.00', '1,750.00'],
    ['TEST00004T', '2026-01-02 14:20:05', ['Merchant Payment to 000111 - TURBOCHARGE', 'AUTO SPARES'], 'Completed', '', '-750.00', '3,250.00'],
    ['TEST00003S', '2026-01-02 10:05:33', ['Merchant Payment to 000777 - SAMPLE SUPER', 'CHARGE'], 'Completed', '', '-1,000.00', '4,000.00'],
    ['TEST00001Q', '2026-01-01 08:00:00', ['Funds received from 0700000003 - MARY', 'TESTER'], 'Completed', '5,000.00', '', '5,000.00'],
  ];
  const result = await parsePdf(pdfjs, await buildMpesa({ rows }));
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(result.transactions.map((t) => [t.type, t.isCharge]), [
    ['charge', true], ['paybill', false], ['buy_goods', false], ['buy_goods', false], ['received_money', false],
  ]);
  const charges = result.transactions.filter((t) => t.isCharge).reduce((n, t) => n + t.withdrawn, 0);
  assert.equal(charges, 23);
});

test('GCash: a name that only ends in "fee" or holds "charge" is not a charge', () => {
  assert.notEqual(gcash('Send Money to COFFEE PROJECT', true), 'charge');
  assert.notEqual(gcash('Send Money to RECHARGE STATION', true), 'charge');
  assert.notEqual(gcash('Send Money to SAMPLE FEE COLLECTORS', true), 'charge');
  assert.equal(gcash('Payment to Sample Coffee', true), 'payment');
});

test('GCash: fee and charge rows are still charges', () => {
  for (const details of ['Transfer Fee', 'Service Fee', 'Convenience Fee for Bills Payment', 'Service Charge', 'Bank Charges']) {
    assert.equal(gcash(details, true), 'charge', details);
  }
});

test('GCash statement: a payment to a coffee shop is not in the charges', async () => {
  const rows = GCASH_ROWS.map((row, i) => (i === 1 ? [row[0], ['Send Money to COFFEE PROJECT'], ...row.slice(2)] : row));
  const result = await parsePdf(pdfjs, await buildGcash({ rows }));
  assert.deepEqual(result.warnings, []);
  assert.equal(result.transactions[1].details, 'Send Money to COFFEE PROJECT');
  assert.equal(result.transactions[1].isCharge, false);
  assert.equal(result.transactions.filter((t) => t.isCharge).length, 0);
});
