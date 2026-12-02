/* The Secretary's Financial Report builder.

   The report is arithmetic with a signature block on the end, and the
   arithmetic is the part that gets a Lodge into trouble. So the figures
   below are the November 2026 report's own — a document the Grand Lodge
   has already seen — and the builder has to reproduce every subtotal it
   printed, including the ten pesos it was out by. A builder that quietly
   balanced that to zero would be worse than useless: it would hide the
   one line the Auditor needs to see.

   The other half is what it must not do. A report states something about
   money already recorded; it does not record any. If this ever learns to
   write to the sheet, a half-finished draft becomes a payment.

   No member names appear here. The figures are the report's; the names
   are not this repository's to hold. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert';
const HERE = dirname(fileURLToPath(import.meta.url));

const html = readFileSync(join(HERE, '..', 'index.html'), 'utf8');
const js = html.match(/<script>([\s\S]*)<\/script>/)[1];

const grab = name => {
  const i = js.indexOf(name);
  assert.ok(i > -1, 'missing ' + name);
  let depth = 0, started = false;
  for (let p = i; p < js.length; p++) {
    if (js[p] === '{') { depth++; started = true; }
    else if (js[p] === '}') { depth--; if (started && depth === 0) return js.slice(i, p + 1); }
  }
  throw new Error('unbalanced ' + name);
};
const SFR = grab('function sfrReport()');

/* --- IT MAY READ THE BOOK AND NOTHING ELSE --- */
for (const forbidden of ['addDue_', 'updateMember', 'applyPayment', 'saveRollCall', 'addMember']) {
  assert.ok(!SFR.includes(forbidden),
    forbidden + ' appears in the report builder. A report states what the book '
    + 'already holds; it must never add to it.');
}
const actions = [...SFR.matchAll(/action:\s*'([a-zA-Z]+)'/g)].map(m => m[1]);
assert.deepStrictEqual([...new Set(actions)].sort(), ['dues', 'officers'],
  'the builder may ask for the payment book and the officers, and nothing else — '
  + 'it asked for: ' + [...new Set(actions)].join(', '));
assert.ok(/localStorage\.setItem/.test(SFR) && /nmt_sfr_/.test(SFR),
  'the draft belongs in this browser, not on the roll');

/* --- printing hands the page to the sheet alone --- */
const print = html.match(/@media print\{([\s\S]*?)\n  \}/);
assert.ok(print, 'there must be a print stylesheet');
assert.ok(/body \*\{ visibility:hidden \}/.test(print[1]),
  'everything on the page is hidden when printing');
assert.ok(/#sfr-paper, #sfr-paper \*\{ visibility:visible \}/.test(print[1]),
  'and the sheet alone is shown');
assert.ok(/@page\{ size:A4/.test(print[1]), 'the Grand Lodge is sent A4');

/* --- the figures --- */
const sumSrc = js.match(/const sum = rows => [^\n]+/)[0];
const api = new Function(
  'let state = null;\n' +
  ['function num(v)', 'function peso(n)', 'function totals()',
   'function periodWords()', 'function monthWords(m)', 'function prevMonthWords(m)',
   'function longDate(d)', 'function orFrom(note)'].map(grab).join('\n') + '\n' +
  sumSrc + '\n' +
  'const bankedNote = ' + js.match(/const bankedNote = note => [^\n;]+/)[0].split('= ')[1] + ';\n' +
  "const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];\n" +
  'return { num, peso, totals, periodWords, monthWords, prevMonthWords, longDate, orFrom, bankedNote,' +
  ' set: s => { state = s; } };')();

// A typed figure arrives however the Secretary types it.
assert.strictEqual(api.num('6,200.00'), 6200);
assert.strictEqual(api.num('P6200'), 6200);
assert.strictEqual(api.num(''), 0);
assert.strictEqual(api.num(undefined), 0);
assert.strictEqual(api.num('-10'), -10);
assert.strictEqual(api.num('−10'), -10, 'a true minus sign is still a minus sign');

assert.strictEqual(api.peso(118120), 'P118,120.00');
assert.strictEqual(api.peso(-10), '−P10.00', 'a shortfall is shown as one, never as a bracket');
assert.strictEqual(api.peso(0), 'P0.00');

/* The November 2026 report, by its own numbers. Three dues in cash and two
   degree fees of 50,000; twenty-two deposited; the Almoner's 3,000. */
const line = a => ({ who: '', or: '', amount: a });
const bank = [6200, 5720, 6200, 6200, 6200, 6200, 6200, 6200, 6200, 5720, 5720,
              6200, 5720, 6200, 6200, 6200, 6200, 6200, 6200, 5720, 6200, 6200];
assert.strictEqual(bank.length, 22);
api.set({
  month: '2026-11', from: '2026-10-29', to: '2026-11-30',
  perCapita: '0',
  degree: [line(50000), line(50000)],
  cashDues: [line(6200), line(6200), line(5720)],
  bankDues: bank.map(line),
  specific: [], other: [line(3000)],
  handover: '0', priorBalance: '27940',
  depositedOn: '2026-12-01', depositedAmount: '146070'
});
const t = api.totals();
assert.strictEqual(t.a, 118120, 'section A: total cash received');
assert.strictEqual(t.b, 134000, 'section B: total bank transfers and deposits');
assert.strictEqual(t.c, 0);
assert.strictEqual(t.d, 3000, "the Almoner's collection");
assert.strictEqual(t.receipt, 255120, 'TOTAL RECEIPT');
assert.strictEqual(t.total, 255120, 'nothing was handed to the Treasurer that month');
assert.strictEqual(t.inHand, 146060, "last month's balance plus this month's cash");
assert.strictEqual(t.onHand, -10,
  'the November report was ten pesos out, and the builder must say so rather than '
  + 'balance it quietly');

// The handover comes off both the total and what the Secretary is holding.
api.set({ month: '2026-11', perCapita: '1000', degree: [], cashDues: [], bankDues: [],
          specific: [], other: [], handover: '400', priorBalance: '0',
          depositedAmount: '600' });
const h = api.totals();
assert.strictEqual(h.receipt, 1000);
assert.strictEqual(h.total, 600, 'the handover leaves the Lodge');
assert.strictEqual(h.onHand, 0, '1,000 in, 400 handed over, 600 banked, nothing left');

/* --- the words on the sheet --- */
api.set({ month: '2026-11', from: '2026-10-29', to: '2026-11-30' });
assert.strictEqual(api.periodWords(), 'October 29 to November 30, 2026',
  'one year named when both dates fall in it');
api.set({ month: '2027-01', from: '2026-12-28', to: '2027-01-31' });
assert.strictEqual(api.periodWords(), 'December 28, 2026 to January 31, 2027',
  'and both named when they do not');
assert.strictEqual(api.monthWords('2026-11'), 'November 2026');
assert.strictEqual(api.prevMonthWords('2026-11'), 'October 2026');
assert.strictEqual(api.prevMonthWords('2027-01'), 'December 2026',
  'the month before January is in the year before');
assert.strictEqual(api.longDate('2026-12-01'), 'December 1, 2026');
assert.strictEqual(api.longDate(''), '—');

/* --- reading the book --- */
assert.strictEqual(api.orFrom('OR 1661, received in cash (SFR November 2026)'), '1661');
assert.strictEqual(api.orFrom('O.R. No. 1684'), '1684');
assert.strictEqual(api.orFrom('Paid via dashboard on 2026-11-14'), '',
  'a row with no receipt number must come through blank, never guessed at');
assert.strictEqual(api.bankedNote('OR 1661, received in cash'), false);
assert.strictEqual(api.bankedNote('OR 1676, deposited'), true);
assert.strictEqual(api.bankedNote(''), true, 'unlabelled money is treated as banked');

console.log('PASS  the November 2026 report reproduced to the peso, −P10.00 and all, '
  + 'and the builder cannot write to the sheet');
