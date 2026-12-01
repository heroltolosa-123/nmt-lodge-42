/* The two tests the Lodge actually applies, which the sheet used to keep in
   two hand-typed columns that drifted apart:

     In good standing  - current on dues, and still an active member
     Qualified to vote - at least six meetings this lodge year

   Loaded from the real Apps Script source so this cannot drift from it. */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import assert from 'node:assert';
import { appsScriptDir, appsScriptSource } from './_appsscript.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SRC = appsScriptDir() + '/apps-script.js';
const src = readFileSync(SRC, 'utf8');

globalThis.SpreadsheetApp = { getActiveSpreadsheet: () => ({ getSheetByName: () => null, getSpreadsheetTimeZone: () => '' }) };
globalThis.Session = { getScriptTimeZone: () => 'Asia/Manila' };
globalThis.Utilities = {}; globalThis.Logger = { log: () => {} };
const api = new Function(src + `
  return { goodStandingFor_, isActiveMember_, goodStandingFormulaFor_,
           MIN_ATTENDANCE_TO_VOTE, countAttendanceForTerm_, currentLodgeYear_,
           lodgeYearLabel_, LODGE_YEAR_START_MONTH };`)();

let pass = 0;
const ok = (c, m) => { assert.ok(c, m); pass++; };

// --- good standing: dues, but only for a brother still on the roll ---
ok(api.goodStandingFor_({ status: 'Regular',       arrears: 0 })     === 'Y', 'paid-up regular');
ok(api.goodStandingFor_({ status: 'Regular',       arrears: 12400 }) === 'N', 'regular owing dues');
ok(api.goodStandingFor_({ status: 'LML',           arrears: 0 })     === 'Y', 'life member pays no dues');
ok(api.goodStandingFor_({ status: 'Dual',          arrears: 0 })     === 'Y', 'dual member');
ok(api.goodStandingFor_({ status: 'Restored 2019', arrears: 5000 })  === 'N', 'restored but owing');
ok(api.goodStandingFor_({ status: 'Restored 2019', arrears: 0 })     === 'Y', 'restored and paid');

// The whole point: these read zero arrears because they are off the books,
// not because they paid. None of them is in good standing.
for (const status of ['Suspended', 'Expelled 2017', 'Expelled 2010', 'Deceased', 'LML or Suspended?'])
  ok(api.goodStandingFor_({ status, arrears: 0 }) === 'N', status + ' must not be in good standing');

// missing or odd values must not accidentally confer standing
ok(api.goodStandingFor_({ status: 'Deceased' })                 === 'N', 'deceased, arrears undefined');
ok(api.goodStandingFor_({ status: 'Regular', arrears: null })   === 'Y', 'regular, arrears unset');
ok(api.goodStandingFor_({ status: '',        arrears: 0 })      === 'Y', 'blank status counts as active');

// --- the sheet formula must agree with the code ---
const f = api.goodStandingFormulaFor_(7);
for (const w of ['suspend','expel','decease','dropped','demit'])
  ok(f.includes(w), 'formula misses ' + w);
ok(f.includes('$G7') && f.includes('$L7'), 'formula reads Status and arrears');
ok(/^=IF\(OR\(/.test(f), 'formula shape');

// --- qualified to vote: six meetings, counted in the lodge year ---
/* The boundary is read from the source, never written down here. It moved
   once already — March to January, on 1 December 2026 — and a copy of it
   in this file would have gone on asserting the old rule while the live
   count said otherwise. Every month below is derived from it. */
ok(api.MIN_ATTENDANCE_TO_VOTE === 6, 'threshold is six');
const START = api.LODGE_YEAR_START_MONTH;
ok(START >= 1 && START <= 12, 'LODGE_YEAR_START_MONTH is a real month');

const term = api.currentLodgeYear_();
const month = (y, m) => new Date(y, m - 1, 1);
/* The nth month of the term, counting from 0, rolling into the next
   calendar year when the term straddles December. */
const nth = (n) => {
  let m = START + n, y = term;
  while (m > 12) { m -= 12; y += 1; }
  while (m < 1)  { m += 12; y -= 1; }
  return month(y, m);
};
const five = [0,1,2,3,4].map(n => ({ date: nth(n), value: 'C' }));
const six  = five.concat([{ date: nth(5), value: 'C' }]);
ok(api.countAttendanceForTerm_(five, term) === 5, 'five counted');
ok(api.countAttendanceForTerm_(six,  term) === 6, 'six counted');
ok((api.countAttendanceForTerm_(five, term) >= api.MIN_ATTENDANCE_TO_VOTE) === false, 'five does not qualify');
ok((api.countAttendanceForTerm_(six,  term) >= api.MIN_ATTENDANCE_TO_VOTE) === true,  'six qualifies');

// NP and blanks are not attendance; a prior term does not carry over
ok(api.countAttendanceForTerm_(six.concat([{ date: nth(6), value: 'NP' }]), term) === 6, 'NP not counted');
ok(api.countAttendanceForTerm_(six.concat([{ date: nth(6), value: '' }]),   term) === 6, 'blank not counted');
ok(api.countAttendanceForTerm_([{ date: nth(-6) }].map(r => ({ date: r.date, value: 'C' })), term) === 0,
   'a meeting six months before the term opened is excluded');
// The month before the term opens belongs to the term before it, whichever
// month that is. Under a January start that is December of the prior year.
ok(api.countAttendanceForTerm_([{ date: nth(-1), value: 'C' }], term) === 0,
   'the month before the term opened belongs to the prior term');
ok(api.countAttendanceForTerm_([{ date: nth(11), value: 'C' }], term) === 1,
   'the twelfth month still belongs to this term');

// --- how a lodge year is written ---
ok(api.lodgeYearLabel_(2026) === (START === 1 ? '2026' : '2026\u201327'),
   'a calendar year is written as one year, a straddling year as two');

// standing and voting are independent: owing dues does not remove the vote
const owing = { status: 'Regular', arrears: 9000 };
ok(api.goodStandingFor_(owing) === 'N' && api.countAttendanceForTerm_(six, term) >= 6,
   'a brother in arrears can still be qualified to vote');

console.log(`PASS  ${pass} checks — good standing is dues plus active membership; the vote is six meetings`);
