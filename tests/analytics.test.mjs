/* Analytics, rebuilt to answer the questions a Worshipful Master actually
   asks.

   The old tab answered demographic questions — how many of us, how old,
   will we die out. Those are worth knowing once a year. The questions
   asked every month were missing: is turnout falling, has the year's
   dues come in, and who do I telephone before Tuesday.

   Two things are pinned here. The first is the arithmetic, because it is
   money: the Grand Lodge charges the Lodge per head whether the brother
   paid or not, so an unpaid brother is not a gap in the books but a bill
   somebody else meets. If that sum is ever wrong the Lodge budgets on a
   lie. The second is that none of this writes anything. Analytics reads
   the payment book; the Dues tab alone records a payment.

   No member names appear here. The arithmetic is the Lodge's; the names
   are not this repository's to hold. */
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert';
const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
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

/* ---------- it reads the book and never writes to it ---------- */
const region = ['function anLoadDues()', 'function anRenderMoney(', 'function anMoneyFigures(',
                'function anRenderCall(', 'function anRenderYear('].map(grab).join('\n');
for (const forbidden of ['addDue_', 'updateMember', 'applyPayment', 'saveRollCall', 'addMember',
                         'deleteMember', 'setArrears']) {
  assert.ok(!region.includes(forbidden),
    forbidden + ' appears in Analytics. A figure about money must never move any.');
}
const actions = [...region.matchAll(/action:\s*'([a-zA-Z]+)'/g)].map(m => m[1]);
assert.deepStrictEqual([...new Set(actions)], ['dues'],
  'Analytics may ask for the payment book and nothing else — it asked for: ' + actions.join(', '));

/* ---------- the money ---------- */
const anMoneyFigures = new Function('return ' + grab('function anMoneyFigures('))();

const roll = { active: 100, nonLmlActive: 76, lmlActive: 24 };
const rates = { dues: 6200, glFull: 2850, glLife: 400 };

// The Grand Lodge bill is per head, and the two tiers are not the same head.
const dry = anMoneyFigures(roll, rates, null, 2027);
assert.strictEqual(dry.glBill, 76 * 2850 + 24 * 400,
  'the Grand Lodge charges the full rate for assessable brethren and the life rate for the rest');
assert.strictEqual(dry.glBill, 226200);
assert.strictEqual(dry.assessed, 76 * 6200);

/* Dual members. The Grand Lodge charges them a reduced per-head rate, so a
   roll with dual members on it costs less than the same roll without — and
   a roll where nobody has filled the column yet must cost exactly what it
   did before this was added, or the figure moved without new facts. */
assert.strictEqual(anMoneyFigures({ ...roll, dualActive: 0 }, rates, null, 2027).glBill, 226200,
  'no dual members recorded must leave the bill exactly as it was');
assert.strictEqual(anMoneyFigures(roll, { ...rates, glDual: 1200 }, null, 2027).glBill, 226200,
  'a dual rate with nobody dual must change nothing');

const withDual = anMoneyFigures({ ...roll, dualActive: 10 },
  { ...rates, glDual: 1200 }, null, 2027);
assert.strictEqual(withDual.glBill, 66 * 2850 + 10 * 1200 + 24 * 400);
assert.strictEqual(withDual.dual, 10);
assert.ok(withDual.glBill < 226200, 'the dual rate is the cheaper one');

// A blank dual rate must not be read as free.
assert.strictEqual(anMoneyFigures({ ...roll, dualActive: 10 }, rates, null, 2027).glBill, 226200,
  'with no dual rate given, every assessable brother is billed at the full rate');

// More dual members than assessable brethren is bad data, not a credit.
const silly = anMoneyFigures({ active: 100, nonLmlActive: 76, lmlActive: 24, dualActive: 500 },
  { ...rates, glDual: 1200 }, null, 2027);
assert.strictEqual(silly.dual, 76);
assert.ok(silly.glBill > 0 && silly.glBill === 76 * 1200 + 24 * 400);
assert.strictEqual(dry.read, false, 'with no book read, nothing may be claimed about collections');
assert.strictEqual(dry.collected, undefined,
  'a collection figure invented before the book is read is a fabrication');

// With the book: only paid rows of the chosen year, counted once per brother.
const book = [
  { memberId: 'M1', year: 2027, amount: 6200, status: 'Paid' },
  { memberId: 'M2', year: 2027, amount: 5720, status: 'paid' },   // discounted
  { memberId: 'M2', year: 2027, amount: 480,  status: 'Paid' },   // the balance, same brother
  { memberId: 'M3', year: 2027, amount: 6200, status: 'Unpaid' }, // not in yet
  { memberId: 'M4', year: 2026, amount: 6200, status: 'Paid' },   // last year
  { memberId: 'M5', year: 2027, amount: 0,    status: 'Paid' }    // a nil row is not a payment
];
const f = anMoneyFigures(roll, rates, book, 2027);
assert.strictEqual(f.collected, 6200 + 5720 + 480, 'only 2027 paid rows with money on them');
assert.strictEqual(f.paidMen, 2, 'two brethren have paid, though one of them paid twice');
assert.strictEqual(f.unpaid, 74);
assert.strictEqual(f.glGap, f.collected - f.glBill);
assert.ok(f.glGap < 0, 'with two of seventy-six paid, the Grand Lodge is nowhere near covered');

// The claim the tab makes in words has to be the claim the arithmetic makes.
assert.strictEqual(f.unpaidCostsGl, 74 * 2850,
  'every brother still to pay costs the Lodge the full Grand Lodge rate regardless');
assert.strictEqual(f.unpaidCostsGl, 210900);

// A lodge that has collected everything is over the Grand Lodge's bill, not under it.
const full = anMoneyFigures(roll, rates,
  Array.from({ length: 76 }, (_, i) => ({ memberId: 'F' + i, year: 2027, amount: 6200, status: 'Paid' })),
  2027);
assert.strictEqual(full.paidMen, 76);
assert.strictEqual(full.unpaid, 0);
assert.strictEqual(full.unpaidCostsGl, 0);
assert.strictEqual(full.share, 1);
assert.ok(full.glGap > 0, 'a fully collected year covers the Grand Lodge');
assert.strictEqual(full.glGap, 76 * 6200 - 226200);

// Rates are typed by the Secretary and must actually move the sums.
const cheaper = anMoneyFigures(roll, { dues: 6200, glFull: 2000, glLife: 400 }, book, 2027);
assert.ok(cheaper.glBill < f.glBill, 'a lower per-head rate must lower the bill');
assert.strictEqual(cheaper.unpaidCostsGl, 74 * 2000);

// Nobody assessable means no bill and no division by zero.
const empty = anMoneyFigures({ active: 0, nonLmlActive: 0, lmlActive: 0 }, rates, book, 2027);
assert.strictEqual(empty.assessed, 0);
assert.strictEqual(empty.share, 0, 'share of nothing is nothing, not NaN');
assert.ok(Number.isFinite(empty.share));

/* ---------- the lodge year, opened up ---------- */
// The within-year view is what the per-year bar chart cannot show.
const dataFn = grab('function analyticsData()');
assert.ok(/ATT_COUNTED\.has/.test(dataFn),
  'the monthly count must use the same marks the sheet counts — C, NO and NC');
assert.ok(/lodgeYearOf\(mo\.month\) !== term/.test(dataFn),
  'a month must be filed under the lodge year it belongs to, not the calendar year');
assert.ok(/terms\[terms\.length - 1\]/.test(dataFn),
  'the year shown is the latest with a mark against it, so January is not a blank page');

const year = grab('function anRenderYear(');
assert.ok(/No attendance has been recorded yet/.test(year),
  'with no marks at all the tab says so rather than drawing an empty chart');
assert.ok(/prevTerm/.test(year) && /priorMean/.test(year),
  'this year is shown against last year, because a number with nothing beside it says nothing');
assert.ok(/priorMean === null/.test(year),
  'and where there is no last year, no comparison may be invented');

/* ---------- the list an officer can act on ---------- */
const call = grab('function anRenderCall(');
assert.ok(/marksOf\(m\) >= 3 && marksOf\(m\) < 6/.test(call),
  'within reach of a vote means three to five of the six needed');
assert.ok(/marksOf\(m\) === 0/.test(call), 'and absent means absent, not merely thin');
assert.ok(/rate > 0/.test(call),
  'a blank dues rate must not sweep the whole roll into the arrears list');

/* ---------- the letterhead on the printed report ---------- */
assert.ok(existsSync(join(ROOT, 'sfr-letterhead.jpg')),
  'the printed report carries the Lodge letterhead; the file must be in the repository');
assert.ok(/class="sfr-head" src="sfr-letterhead\.jpg"/.test(html),
  'and the sheet must actually show it');
assert.ok(/<img class="sfr-head"[^>]*alt="[^"]{40,}"/.test(html),
  'the letterhead is an image of text, so it needs that text in its alt');
const print = html.match(/@media print\{([\s\S]*?)\n  \}/)[1];
assert.ok(/print-color-adjust:exact/.test(print),
  'without this the seals print as grey boxes');
assert.ok(/#sfr-paper \.sfr-head/.test(print),
  'and the letterhead must be sized for the page, not the screen');

const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
assert.ok(sw.includes('/sfr-letterhead.jpg'),
  'the Secretary prints offline too — the letterhead belongs in the worker cache');

console.log('analytics: ok');
