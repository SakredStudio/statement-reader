// Review 2026-12-15, B7 (the free page's part): no file-size limit, and the 30-second limit showed "was stopped"
// while the read went on. The page script (web/app.js) is run here against a small stand-in for the browser's
// document and the real pdf.js (Node build). Every statement is made up by the fixture makers. No network.
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { buildFixture, ROWS } from './fixtures/make-mpesa-fixture.mjs';

const g = globalThis;
const real = (file) => new URL(`../node_modules/pdfjs-dist/legacy/build/${file}`, import.meta.url).href;
// What the page gets for ./vendor/pdf.min.mjs (not in git: `npm run vendor` copies it): the real pdf.js, with two
// taps for the tests. getDocument can be replaced through globalThis.__srGetDocument, and every worker the page
// makes is kept in globalThis.__srWorkers.
const PAGE_PDFJS = `data:text/javascript,${encodeURIComponent(`
  export * from '${real('pdf.mjs')}';
  import { getDocument as realGetDocument, PDFWorker as RealWorker } from '${real('pdf.mjs')}';
  export const getDocument = (src) => (globalThis.__srGetDocument ?? realGetDocument)(src);
  export class PDFWorker extends RealWorker { constructor(...a) { super(...a); (globalThis.__srWorkers ??= []).push(this); } }
`)}`;
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.endsWith('/vendor/pdf.min.mjs')) return { url: PAGE_PDFJS, shortCircuit: true };
    if (specifier.endsWith('/vendor/pdf.worker.min.mjs')) return { url: real('pdf.worker.mjs'), shortCircuit: true };
    return nextResolve(specifier, context);
  },
});

class FakeNode {
  id = ''; hidden = false; value = ''; textContent = ''; className = ''; href = '';
  children = []; listeners = {}; dataset = {};
  classList = { add() {}, remove() {} };
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  append(...kids) { this.children.push(...kids); }
  replaceChildren(...kids) { this.children = kids; }
  focus() {} click() {}
  get text() { return [this.textContent, ...this.children.map((c) => c.text)].join(' '); }
}
let run = 0;
/** Open the page in a fresh stand-in browser. */
async function openPage() {
  const els = new Map();
  const byId = (id) => { if (!els.has(id)) els.set(id, Object.assign(new FakeNode(), { id })); return els.get(id); };
  g.document = { getElementById: byId, createElement: () => new FakeNode(), querySelectorAll: () => [], documentElement: new FakeNode() };
  g.location = { hostname: 'page.test-domain.example', search: '' };
  g.__srWorkers = [];
  delete g.__srGetDocument;
  await import(`../web/app.js?b7=${++run}`);
  return { byId, choose: (file) => { for (const fn of byId('file').listeners.change) fn({ target: { files: [file] } }); } };
}
/** What the browser hands the page for a chosen file. `reads` counts how often its bytes were loaded into memory. */
function fileOf(name, bytes, size = bytes.length) {
  const file = { name, size, reads: 0, arrayBuffer: async () => { file.reads++; return bytes.slice().buffer; } };
  return file;
}
/** Wait in real time (never on the page's own timers) until `ready()` is true. */
async function until(ready, what) {
  const end = performance.now() + 10_000;
  while (performance.now() < end) { if (ready()) return; await new Promise((r) => setImmediate(r)); }
  assert.fail(`timed out waiting for ${what}`);
}
const MB = 1024 * 1024;

test.after(() => { for (const k of ['document', 'location', '__srWorkers', '__srGetDocument']) delete g[k]; });

test('B7: a file over 25 MB is refused with a plain message and never loaded into memory', async () => {
  const page = await openPage();
  let asked = 0;
  g.__srGetDocument = () => { asked++; return { promise: new Promise(() => {}), destroy: async () => {} }; };
  const big = fileOf('huge.pdf', new Uint8Array(8), 25 * MB + 1);
  page.choose(big);
  await until(() => page.byId('notes').children.length > 0 || asked > 0, 'a message, or the read to start');
  assert.equal(big.reads, 0, 'the file was not read into memory');
  assert.equal(asked, 0, 'pdf.js was not started');
  assert.match(page.byId('notes').text, /larger than 25 MB/);
  assert.equal(page.byId('count').textContent, '', 'no result is shown');
});

test('B7: a statement at the limit is still read, and the read leaves no worker running', async () => {
  const page = await openPage();
  // a real (made-up) statement, reported by the browser as exactly 25 MB
  const file = fileOf('sample.pdf', await buildFixture(), 25 * MB);
  page.choose(file);
  await until(() => page.byId('count').textContent !== '', 'the rows');
  assert.equal(file.reads, 1);
  assert.equal(page.byId('result').hidden, false);
  assert.equal(page.byId('rows').children.length, ROWS.length);
  assert.match(page.byId('notes').text, /Balance check passed/);
  assert.match(page.byId('notes').text, /Totals check passed/);
  assert.doesNotMatch(page.byId('notes').text, /larger than/);
  assert.deepEqual(g.__srWorkers.map((w) => w.destroyed), [true], 'one worker for the read, ended when it was done');
});

test('B7: a read that runs past 30 seconds is really stopped, even when the worker is too busy to answer', async (t) => {
  const page = await openPage();
  // The PDF keeps pdf.js busy for ever: the document never arrives, and pdf.js's own destroy() (which waits for the
  // worker's answer) never finishes either.
  let asked = 0;
  const given = [];
  g.__srGetDocument = (src) => { asked++; given.push(src.worker); return { promise: new Promise(() => {}), destroy: () => new Promise(() => {}) }; };
  t.mock.timers.enable({ apis: ['setTimeout'] }); // the page's 30-second limit runs on this clock from here on
  try {
    page.choose(fileOf('stuck.pdf', new Uint8Array(8)));
    await until(() => asked === 1, 'pdf.js to be asked for the file');
    assert.equal(g.__srWorkers.length, 1, 'the read has a worker of its own');
    assert.equal(given[0], g.__srWorkers[0], 'and pdf.js was told to read in that worker');
    t.mock.timers.tick(29_999);
    for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r));
    assert.equal(g.__srWorkers[0].destroyed, false, 'nothing is stopped before the limit');
    t.mock.timers.tick(1);
    await until(() => page.byId('notes').text.includes('took too long and was stopped'), 'the time-out message');
    assert.equal(g.__srWorkers[0].destroyed, true, 'the message is true: the worker was ended');
  } finally { t.mock.timers.reset(); }
});

test('B7: a file that is not a PDF leaves no worker running either', async () => {
  const page = await openPage();
  page.choose(fileOf('notes.pdf', new TextEncoder().encode('this is not a PDF at all')));
  await until(() => page.byId('notes').text.includes('could not be read as a PDF'), 'the message');
  assert.deepEqual(g.__srWorkers.map((w) => w.destroyed), [true]);
});
