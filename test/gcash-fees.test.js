// D14 A3: a GCash fee row written in the plural ("Convenience Fees", "Transfer Fees") was classed "other"
// instead of a charge, because the rule matched only the whole word "fee". Made-up row texts; no statement file
// is read, so this test needs no PDF library.
import test from 'node:test';
import assert from 'node:assert/strict';
import { classify } from '../src/parsers/gcash-ph.js';

test('GCash: "Fees" in the plural is a charge, like "Fee"', () => {
  for (const details of ['Convenience Fees', 'Transfer Fees', 'Service Fees for Bills Payment', 'Bank Transfer fees', 'FEES']) {
    assert.equal(classify(details, true), 'charge', details);
  }
  for (const details of ['Convenience Fee', 'Transfer Fee', 'Service Charge', 'Bank Charges']) {
    assert.equal(classify(details, true), 'charge', details);
  }
});

test('GCash: a name that only holds "fees" inside a word, or after "to" or "from", is still not a charge', () => {
  assert.notEqual(classify('Send Money to COFFEES AND MORE', true), 'charge');
  assert.notEqual(classify('Send Money to SAMPLE FEES COLLECTORS', true), 'charge');
  assert.notEqual(classify('Received GCash from FEES OFFICE', false), 'charge');
  assert.equal(classify('Payment to Sample Coffees', true), 'payment');
  assert.equal(classify('Coffees', true), 'other');
  assert.equal(classify('Feesable Goods', true), 'other');
});
