/* The November 2026 Secretary's Financial Report against the book.

   Twenty-five 2027 payments, about half of them already entered through
   the dashboard. That split is the whole difficulty: the script must
   read the book and decide per brother, never post from the table.

   Two things are pinned hardest here.

   The arithmetic. The report's own totals are the only independent check
   on a transcribed figure, so a mistyped amount has to break a test
   rather than reach the Grand Lodge.

   The boundary. Posting money is addDue_, which records the row AND
   moves the balance AND stamps it, in one go. Correcting a figure
   already in the book moves nothing — a Dues row is a record, not a
   transaction. This script must never reach past addDue_ into the
   Members sheet itself; that is how three brethren were over-credited
   once already.

   The script lives outside this repository — it names members — so this
   skips rather than fails when it is absent, and names nobody itself. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert';
import { appsScriptDir, appsScriptSource } from './_appsscript.mjs';

const FILE = 'sfr-nov-2026.js';
if (!existsSync(join(appsScriptDir(), FILE))) {
  console.log('SKIP  ' + FILE + ' is not present (one-off migration, kept out of the repo)');
  process.exit(0);
}

const src = appsScriptSource(FILE);
const api = new Function(src +
  '; return { SFR_NOV_2026_, SFR_NOV_2026_YEAR_, sfrNov2026Totals_, sfrNov2026Note_,' +
  ' SFR_NOV_2026_CASH_DUES_, SFR_NOV_2026_DEPOSITED_ };')();
const { SFR_NOV_2026_: SFR, SFR_NOV_2026_YEAR_: YEAR,
        sfrNov2026Totals_: totals, sfrNov2026Note_: note,
        SFR_NOV_2026_CASH_DUES_: CASH, SFR_NOV_2026_DEPOSITED_: BANK } = api;

// --- the receipts, as the report records them ---
assert.strictEqual(YEAR, 2027);
assert.strictEqual(SFR.length, 25, 'the November report lists twenty-five annual-dues receipts');
assert.strictEqual(new Set(SFR.map(r => r.name)).size, SFR.length, 'no brother listed twice');
SFR.forEach(r => {
  assert.ok(r.amount === 6200 || r.amount === 5720,
    r.or + ': the annual dues are 6,200, or 5,720 discounted');
  assert.ok(r.how && r.name, r.or + ' must say who paid and how');
  assert.match(r.or, /^16[0-9]{2}$/, 'a receipt number, as the report prints it');
});

/* The receipt numbers. 1663 and 1665 are the two degree fees, which
   belong to no member row and are deliberately not here; 1667 is not in
   the report at all. Spelling the gaps out is the point — a receipt that
   went missing would otherwise look like one that was never issued. */
const ors = SFR.map(r => Number(r.or)).sort((a, b) => a - b);
assert.strictEqual(new Set(ors).size, ors.length, 'no receipt number is used twice');
assert.strictEqual(ors[0], 1659);
assert.strictEqual(ors[ors.length - 1], 1686);
const gaps = [];
for (let n = ors[0]; n <= ors[ors.length - 1]; n++) if (!ors.includes(n)) gaps.push(n);
assert.deepStrictEqual(gaps, [1663, 1665, 1667],
  'the only numbers missing are the two degree fees and the one the report does not use');

// --- the report's own totals, which is the only independent check there is ---
let t = totals();
assert.strictEqual(t.cash, CASH);
assert.strictEqual(t.bank, BANK);
assert.ok(t.cashOk && t.bankOk, 'the table must tie to the signed report');
assert.strictEqual(CASH, 18120, 'section A annual dues: 6,200 + 6,200 + 5,720');
assert.strictEqual(BANK, 134000, 'section B in full');
assert.strictEqual(CASH + BANK, 152120, 'the annual dues in the report, degree fees aside');
assert.strictEqual(CASH + 100000, 118120,
  'section A in full is the dues plus two 50,000 degree fees');

// A mistyped figure has to break this, not reach the Grand Lodge.
const kept = SFR[0].amount;
SFR[0].amount = 6201;
assert.ok(!totals().cashOk, 'a wrong figure in section A must fail the tie-out');
SFR[0].amount = kept;
assert.ok(totals().cashOk, 'and the check must clear again once it is right');

// Cash and bank are told apart by what the report says, not by position.
assert.strictEqual(SFR.filter(r => r.how.includes('cash')).length, 3,
  'three brethren handed cash to the Secretary');
assert.strictEqual(SFR.filter(r => r.amount === 5720).length, 6,
  'six paid the discounted rate: one in cash and five deposited');
assert.strictEqual(
  SFR.filter(r => r.amount === 5720 && r.how.includes('cash')).length, 1);

// --- the note keeps what was already there ---
const want = { amount: 5720, or: '1660', how: 'deposited, discounted' };
assert.match(note('', want), /^OR 1660, deposited, discounted \(SFR November 2026\)$/);
assert.match(note('Annual dues for 2027', want), /^Annual dues for 2027 \| OR 1660/,
  'an existing note is kept, not replaced');

/* --- the decision is receiptCheck_, reused rather than rewritten ---
   Two copies of that rule would drift, and the branch that writes is the
   one that would drift silently. */
assert.ok(/receiptCheck_\(/.test(src), 'it must call receiptCheck_');
assert.ok(!/function\s+receiptCheck_/.test(src),
  'it must not carry its own copy of the rule — receipts-2026.js owns it');

/* --- money moves through addDue_ and nowhere else --- */
assert.ok(/addDue_\(/.test(src), 'a payment with no row yet is posted through addDue_');
assert.ok(!/getSheetByName\(['"]Members['"]\)/.test(src),
  'it must never open the Members sheet: addDue_ moves the balance, and a '
  + 'correction to the book moves nothing');
assert.ok(!/applyPayment_\(/.test(src),
  'applyPayment_ moves a balance without writing a row — addDue_ does both');
assert.ok(!/saveRollCall_\(/.test(src), 'an SFR carries no roll call');

// On the Dues tab it may write the Amount (5) and the Note (7), nothing else.
const written = [...src.matchAll(/dues\.getRange\(out\.row\.sheetRow,\s*(\d+)\)/g)].map(m => m[1]);
assert.ok(written.length > 0, 'it writes something');
written.forEach(c => assert.ok(c === '5' || c === '7',
  'it may write the Amount (5) and the Note (7), not column ' + c));

// --- a corrected figure must report the balance it leaves wrong ---
assert.ok(/over-credited/.test(src),
  'correcting the book leaves the balance over-stated; the run has to say so, '
  + 'because nothing else will');

console.log('PASS  25 receipts, OR 1659–1686 with 1663/1665/1667 accounted for, ₱' +
  (CASH + BANK).toLocaleString() + ' in annual dues tying to the report, ' +
  'and no balance touched outside addDue_');
