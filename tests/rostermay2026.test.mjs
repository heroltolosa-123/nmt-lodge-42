/* Adding brethren the first import missed.

   The workbook this reads from is an EARLIER revision of one already
   applied, so its dues columns must never reach the sheet — writing them
   would erase the October 2026 advance payments. The script is therefore
   allowed to create member rows and nothing else, and the first
   assertions below are the ones that hold it to that: no addDue_, no
   updateMember_, no applyPayment_, anywhere in the file.

   The rest checks that a brother already on the roll is left alone and
   that a name two brethren share is refused rather than guessed at. This
   project has already mismatched one Evangelista with another.

   No member names appear in this file. The fixtures are built out of the
   script's own arrays by position, because this repository is public and
   the roll is not. The script itself lives outside the repository for the
   same reason, so the test skips when it is not there. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert';
import { appsScriptDir, appsScriptSource } from './_appsscript.mjs';

const FILE = 'roster-may2026.js';
if (!existsSync(join(appsScriptDir(), FILE))) {
  console.log('SKIP  ' + FILE + ' is not present (one-off migration, kept out of the repo)');
  process.exit(0);
}

const SRC = appsScriptSource(FILE);

// --- IT MAY CREATE MEMBERS AND NOTHING ELSE ---
for (const forbidden of ['addDue_', 'updateMember_', 'applyPayment_', 'saveRollCall_']) {
  assert.ok(!SRC.includes(forbidden),
    forbidden + ' appears in ' + FILE + '. This script may only add member rows: '
    + 'the workbook it reads is an older revision and must not move money or '
    + 'overwrite an existing row.');
}
assert.ok(SRC.includes('addMember_'), 'the script should add members through addMember_');

/* Stubs. loadMembers_ is swapped per case, so it reads a mutable roll. */
const PRE = `
  var ROLL = [];
  var ADDED = [];
  var LOG = [];
  var Logger = { log: function (s) { LOG.push(String(s)); } };
  function loadMembers_() { return ROLL; }
  function addMember_(m) { ADDED.push(m); return { memberId: 'M' + (900 + ADDED.length) }; }
  function statusKey_(name) {
    return String(name || '').trim().toLowerCase()
      .replace(/[^a-z ]/g, ' ').split(/\\s+/)
      .filter(function (w) { return w.length > 1; }).join(' ');
  }
  function statusIndex_() {
    var byKey = {}, dupes = {};
    ROLL.forEach(function (m) {
      var k = statusKey_(m.fullName);
      if (!k) return;
      if (byKey[k]) dupes[k] = true;
      byKey[k] = m;
    });
    Object.keys(dupes).forEach(function (k) { delete byKey[k]; });
    return { byKey: byKey, dupes: dupes };
  }
`;

const load = () => new Function(PRE + SRC +
  '; return { ROLL: ROLL, ADDED: ADDED, LOG: LOG,' +
  ' roster: MAY2026_ROSTER_, add: MAY2026_ADD_, key: statusKey_,' +
  ' preview: rosterMay2026Preview, apply: rosterMay2026Apply,' +
  ' setRoll: function (rows) { ROLL.length = 0; rows.forEach(function (r) { ROLL.push(r); }); } };')();

// --- THE WORKBOOK'S ROLL ---
{
  const api = load();
  assert.equal(api.roster.length, 127, 'the workbook names 127 brethren');
  assert.equal(api.add.length, 6, 'six of them had no row on the Members tab');
  assert.equal(new Set(api.roster.map(api.key)).size, 127,
    'every name in the workbook should key uniquely; two that collide would be '
    + 'silently dropped from the comparison');
}

// --- EACH ADDITION IS A NAME THE WORKBOOK ACTUALLY CARRIES ---
{
  const api = load();
  const inFile = new Set(api.roster.map(api.key));
  for (const a of api.add) {
    const key = api.key([a.firstName, a.middleName, a.surname].filter(Boolean).join(' '));
    assert.ok(inFile.has(key),
      'an addition does not match any name in the workbook roster — a typo in '
      + 'one of the two lists would add a brother who does not exist');
  }
  assert.equal(new Set(api.add.map(a => api.key(
    [a.firstName, a.middleName, a.surname].filter(Boolean).join(' ')))).size, 6,
    'the six additions must be six different men');
}

// --- ARREARS ARE SET ONLY WHERE THE WORKBOOK STATES A FIGURE ---
{
  const api = load();
  const withMoney = api.add.filter(a => Number(a.arrears) !== 0);
  assert.equal(withMoney.length, 1,
    'only one of the six has an arrears figure the workbook states outright');
  assert.equal(withMoney[0].arrears, 27600);
  for (const a of api.add) {
    assert.ok(Number.isFinite(Number(a.arrears)), 'arrears must be a number');
    assert.ok(Number(a.arrears) >= 0, 'none of the six is in credit');
    assert.ok(/\S/.test(a.remarks), 'every addition records where it came from');
    assert.ok(a.remarks.includes('05.13.26'),
      'Remarks should name the workbook, so the sheet says where the row came from');
    assert.ok(a.status, 'a status is required: a blank one would read as good standing');
  }
}

// --- PREVIEW WRITES NOTHING ---
{
  const api = load();
  api.setRoll([]);
  const out = api.preview();
  assert.equal(api.ADDED.length, 0, 'the preview must not write');
  assert.equal(out.added, 6, 'with an empty roll all six are absent');
  assert.ok(api.LOG.join('\n').includes('Nothing was written'));
}

// --- APPLY ADDS THE ABSENT ONES ---
{
  const api = load();
  api.setRoll([]);
  const out = api.apply();
  assert.equal(out.added, 6);
  assert.equal(api.ADDED.length, 6);
  for (const m of api.ADDED) {
    assert.ok(m.surname && m.firstName, 'a row needs a name');
    assert.ok(m.yearRaised > 1900 && m.yearRaised < 2030, 'year raised should be a real year');
    assert.ok('legacyArrears' in m, 'arrears must be passed explicitly, never left to default');
  }
}

// --- A BROTHER ALREADY ON THE ROLL IS NOT ADDED AGAIN ---
{
  const api = load();
  const target = api.add[0];
  const full = [target.firstName, target.middleName, target.surname].filter(Boolean).join(' ');
  api.setRoll([{ memberId: 'M001', fullName: full, status: 'Regular', arrears: 0 }]);
  const out = api.apply();
  assert.equal(out.present, 1, 'he is on the roll already');
  assert.equal(out.added, 5);
  assert.equal(api.ADDED.length, 5, 'a second row for one brother would split his record');
}

// --- THE ROLL WRITES THE MIDDLE INITIAL, THE WORKBOOK DOES NOT ---
{
  const api = load();
  const t = api.add[1];
  // Same man, roll spelling carries an initial the workbook omits, or the reverse.
  const noInitial = [t.firstName, t.surname].join(' ');
  api.setRoll([{ memberId: 'M002', fullName: noInitial, status: 'Regular', arrears: 0 }]);
  const out = api.apply();
  assert.equal(out.present, 1,
    'the matcher drops single-letter initials, so a middle initial must not make '
    + 'one brother look like two');
  assert.equal(api.ADDED.length, 5);
}

// --- A NAME TWO BRETHREN SHARE IS REFUSED, NOT GUESSED ---
{
  const api = load();
  const t = api.add[3];
  const full = [t.firstName, t.middleName, t.surname].filter(Boolean).join(' ');
  api.setRoll([
    { memberId: 'M003', fullName: full, status: 'Regular', arrears: 0 },
    { memberId: 'M004', fullName: full, status: 'Suspended', arrears: 0 }
  ]);
  const out = api.apply();
  assert.equal(out.refused, 1, 'an ambiguous name must be refused');
  assert.equal(out.added, 5);
  assert.ok(api.ADDED.every(m => m.surname !== t.surname || m.firstName !== t.firstName),
    'the ambiguous brother must not be written');
  assert.ok(api.LOG.join('\n').includes('REFUSE'));
}

// --- BOTH DIRECTIONS OF THE COMPARISON ARE REPORTED ---
{
  const api = load();
  api.setRoll([{ memberId: 'M005', fullName: 'A Brother Not In The Workbook', status: 'Regular', arrears: 0 }]);
  const out = api.preview();
  assert.equal(out.missing, 127, 'every workbook name is absent from this roll');
  assert.equal(out.extra, 1, 'and the roll holds one man the workbook does not');
  const log = api.LOG.join('\n');
  assert.ok(log.includes('in the workbook, not on the roll'));
  assert.ok(log.includes('on the roll, not in the workbook'));
}

console.log('PASS  roster-may2026: 127 named, 6 absent, dues columns untouched');
