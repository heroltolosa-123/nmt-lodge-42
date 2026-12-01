/* The sheet's columns I, J and K are formulas WRITTEN INTO the spreadsheet,
   so each one carries a copy of the rule as it stood the day it was
   written. The website recounts from the Attendance records on every
   request and corrects itself the moment a rule changes; the spreadsheet
   does not, and shows the old figure with nothing on screen to say so.

   That silence is what this guards. The lodge year moved from March to
   January on 1 December 2026 and every stored formula went stale in the
   same instant. The drift check has to notice that, and has to go quiet
   again once the formulas are rewritten — a check that cries wolf gets
   ignored, and this one gates a ballot.

   No member names appear here: the rows are numbers and a stub sheet. */
import assert from 'node:assert';
import { appsScriptSource } from './_appsscript.mjs';

const SRC = appsScriptSource('apps-script.js');

/* A stand-in Members sheet. Column 1 holds a member id, columns 9/10/11
   hold whatever formula text the case wants to put there. */
function sheetOf(rows) {
  return {
    getLastRow: () => rows.length + 1,
    getRange(row, col) {
      const r = rows[row - 2];
      return {
        getValue:   () => (col === 1 ? (r ? r.id : '') : ''),
        getFormula: () => (r && r.f && r.f[col] !== undefined ? r.f[col] : ''),
        setFormula: (v) => { if (r) { r.f = r.f || {}; r.f[col] = v; } },
        setValue:   () => {}
      };
    }
  };
}

function load(rows) {
  const sheet = sheetOf(rows);
  globalThis.SpreadsheetApp = {
    getActiveSpreadsheet: () => ({
      getSheetByName: (n) => (n === 'Members' ? sheet : null),
      getSpreadsheetTimeZone: () => ''
    }),
    flush: () => {}
  };
  globalThis.Session = { getScriptTimeZone: () => 'Asia/Manila' };
  globalThis.Utilities = {};
  globalThis.Logger = { log: () => {} };
  return new Function(SRC + `
    return { drift: attendanceFormulaDrift_, repair: repairAttendanceFormulas,
             att: attendanceFormulaFor_, good: goodStandingFormulaFor_,
             START: LODGE_YEAR_START_MONTH, MIN: MIN_ATTENDANCE_TO_VOTE };`)();
}

/* Rows already carrying exactly what the script would write today. */
function current(api, n) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const row = i + 2;
    rows.push({ id: 'M' + row, f: {
      9:  api.att(row),
      10: '=IF(I' + row + '>=' + api.MIN + ',"Y","N")',
      11: api.good(row)
    }});
  }
  return rows;
}

// --- formulas that match report no drift ---
{
  const probe = load([]);
  const rows = current(probe, 5);
  const api = load(rows);
  const d = api.drift();
  assert.strictEqual(d.checked, 5);
  assert.strictEqual(d.stale, 0, 'formulas that already match must not be reported stale');
  assert.strictEqual(d.sample, '');
}

// --- A FORMULA FROM THE OLD MARCH YEAR IS STALE ---
// This is the case that actually happened. The stored formula still opens
// the count on month 3; the script now opens it on LODGE_YEAR_START_MONTH.
{
  const probe = load([]);
  const rows = current(probe, 4);
  const march = rows[1].f[9]
    .replace('<' + probe.START + ',1,0),' + probe.START + ',1)', '<3,1,0),3,1)');
  assert.notStrictEqual(march, rows[1].f[9], 'the fixture must differ from the current formula');
  rows[1].f[9] = march;
  const api = load(rows);
  const d = api.drift();
  assert.strictEqual(d.stale, 1, 'a formula counting from the old month is stale');
  assert.ok(d.sample.includes('row 3'), 'the sample names the row: ' + d.sample);
  assert.ok(d.sample.includes('column I'), 'and the column: ' + d.sample);
}

// --- a changed vote threshold is stale too ---
{
  const probe = load([]);
  const rows = current(probe, 3);
  rows[0].f[10] = '=IF(I2>=4,"Y","N")';          // an older, lower threshold
  const api = load(rows);
  assert.strictEqual(api.drift().stale, 1);
  assert.ok(api.drift().sample.includes('column J'));
}

// --- a row that holds no formula at all is stale, not skipped ---
{
  const probe = load([]);
  const rows = current(probe, 3);
  rows[2].f[11] = '';
  const api = load(rows);
  assert.strictEqual(api.drift().stale, 1, 'an empty cell is the worst case, not an exempt one');
  assert.ok(api.drift().sample.includes('not a formula'));
}

// --- a row with no member id is not counted ---
{
  const probe = load([]);
  const rows = current(probe, 3);
  rows[1].id = '';
  const api = load(rows);
  assert.strictEqual(api.drift().checked, 2, 'a blank row is not a member');
}

// --- THE REPAIR CLEARS IT, AND SAYS SO ---
{
  const probe = load([]);
  const rows = current(probe, 6);
  rows[0].f = {};                 // never written
  rows[3].f[9] = '=COUNTIF(A:A,1)';  // something else entirely
  const api = load(rows);
  assert.ok(api.drift().stale >= 2, 'both broken rows are seen first');
  const out = api.repair();
  assert.strictEqual(out.repaired, 6);
  assert.strictEqual(out.stillStale, 0,
    'the repair must leave nothing stale, or it did not write what the check reads');
  assert.strictEqual(api.drift().stale, 0, 'and a fresh check agrees');
  assert.ok(/month \d+ to the twelve months following/.test(out.lodgeYear),
    'the repair reports the span it just wrote: ' + out.lodgeYear);
}

// --- the repair is idempotent ---
{
  const probe = load([]);
  const rows = current(probe, 4);
  const api = load(rows);
  const before = JSON.stringify(rows);
  api.repair();
  assert.strictEqual(JSON.stringify(rows), before, 'repairing twice must change nothing');
}

console.log('PASS  stored formulas are checked against the live rules, and the repair clears every one');
