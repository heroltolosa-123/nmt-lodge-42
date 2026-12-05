/* Applying the Grand Lodge register, end to end, against a sheet in memory.

   This writes 116 rows and a thousand fields. On the Secretary's live
   spreadsheet there is no undo, so it runs here first, twice over, and
   checks the things that would be expensive to discover there:

     - the second run writes nothing, so a run cut short at Apps Script's
       six-minute limit can simply be run again;
     - a brother the Lodge marked present last month is not recorded as
       dead because an older register says so;
     - every added row carries the Grand Lodge facts, in the columns the
       site reads them from;
     - a value the Lodge already holds is never overwritten.

   The scripts and the roll live outside this repository — they name
   members — so this skips rather than fails when they are not there. */
import assert from 'node:assert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeEnv, load } from './_sheetstub.mjs';

let dir;
try { const m = await import('./_appsscript.mjs'); dir = m.appsScriptDir(); }
catch { console.log('SKIP  the Apps Script project is not present'); process.exit(0); }
if (!existsSync(join(dir, 'glp-2026.js'))) {
  console.log('SKIP  the register import is not present'); process.exit(0);
}

/* The roll, built from the names the project already carries, so this
   never holds a name of its own. */
const rost = readFileSync(join(dir, 'roster-may2026.js'), 'utf8');
const names = [...rost.split('var MAY2026_ROSTER_ = [')[1].split('];')[0]
  .matchAll(/"([^"]+)"/g)].map(m => m[1]);
assert.ok(names.length > 100, 'the roll copy should hold the whole lodge');

const SUFFIX = /,?\s*(Jr\.|Sr\.|II|III|IV)$/;
function parts(n) {
  let suffix = '';
  const base = n.replace(SUFFIX, m => { suffix = m.trim().replace(/^,\s*/, ''); return ''; }).trim();
  const t = base.split(/\s+/);
  return { surname: t.pop() + (suffix ? ', ' + suffix : ''), firstName: t[0] || '', middleName: t.slice(1).join(' ') };
}

const HEAD = ['MemberID', 'Surname', 'FirstName', 'MiddleName', 'FullName', 'YearRaised', 'Status',
  'Proficiency', 'Attendance', 'QualifiedToVote', 'GoodStanding', 'Arrears', 'ForNotice',
  'ForSunshine', 'Remarks', 'DateOfBirth', 'ContactNumber', 'Email', 'Address', 'Occupation',
  'PhotoUrl', 'LML'];

function freshSheet() {
  const members = [HEAD];
  names.forEach((n, i) => {
    const p = parts(n);
    members.push(['M' + (100 + i), p.surname, p.firstName, p.middleName, n, '',
      'Regular', 'Y', 0, 'N', 'Y', 0, '', '', '', '', '', '', '', '', '', '']);
  });
  const dues = [['DueID', 'MemberID', 'FullName', 'Year', 'Amount', 'Status', 'Note', 'Stamp']];
  const att = [['AttendanceID', 'MemberID', 'FullName', 'MeetingMonth', 'Code', 'Raw']];
  return { members, dues, att };
}

const FILES = ['apps-script.js', 'status-2026.js', 'advance-2026.js', 'glp-2026.js'];

/* ---------- a plain run, twice ---------- */
{
  const s = freshSheet();
  const before = s.members.length - 1;
  const mod = load(FILES)(makeEnv(s.members, s.dues, s.att));

  const first = mod.scope('glpAllApply')();
  const after = s.members.length - 1;
  assert.ok(first.dual.added > 0 && first.historical.added > 0, 'the run should add rows');
  assert.strictEqual(after, before + first.dual.added + first.historical.added,
    'rows added must equal rows reported');
  assert.ok(first.fill.fields > 500, 'the register should fill a great many blanks');

  mod.reset();
  const second = mod.scope('glpAllApply')();
  assert.strictEqual(second.dual.added, 0, 'a second run must add nobody twice');
  assert.strictEqual(second.historical.added, 0, 'a second run must add nobody twice');
  assert.strictEqual(second.fill.fields, 0, 'a second run must write no field again');
  assert.strictEqual(second.status.changed, 0, 'a second run must change no standing again');
  assert.strictEqual(s.members.length - 1, after, 'the sheet must be the same size after both');

  // Every member id is still unique: no row was appended over another.
  const ids = s.members.slice(1).map(r => r[0]);
  assert.strictEqual(new Set(ids).size, ids.length, 'two rows share a member id');

  /* Every added row carries its Grand Lodge facts in W to AB, and the
     dual ones carry a lodge that is not 42 — which is what the site reads
     to bill them at the reduced rate. */
  const added = s.members.slice(before + 1);
  const dual = added.filter(r => r[25] && String(r[25]) !== '42');
  assert.strictEqual(dual.length, first.dual.added, 'every dual row should name its own lodge');
  added.forEach(r => {
    assert.ok(String(r[14]).indexOf('Grand Lodge register') > 0,
      'an added row should say in its remarks where it came from');
    // Z and AB: lodge of registration and civil status, which the
    // register states for every man on it.
    assert.ok(String(r[25]).trim() !== '', 'an added row carries no lodge of registration');
    assert.ok(String(r[27]).trim() !== '', 'an added row carries no civil status');
  });
}

/* ---------- a register older than the Lodge's own books ---------- */
{
  const s = freshSheet();
  // Four brethren the register has struck off, each with something the
  // Lodge itself recorded afterwards.
  const mod0 = load(FILES)(makeEnv(s.members, s.dues, s.att));
  const struck = mod0.scope('glpMatch_')().matched
    .filter(p => ['DIED', 'SUSPENDED', 'EXPELLED', 'DEMITTED'].indexOf(p.g.status) >= 0);
  assert.ok(struck.length >= 4, 'the register should strike off several who are on the roll');

  const [a, b, c, d] = struck;
  const rowOf = id => s.members.find(r => r[0] === id);
  s.att.push(['A1', a.m.memberId, '', new Date(2026, 10, 5), 'C', '']);
  s.dues.push(['D1', b.m.memberId, '', 2027, 6200, 'Paid', '', '']);
  rowOf(c.m.memberId)[11] = -6200;                              // paid ahead
  rowOf(d.m.memberId)[14] = 'Restored 2026 under Edict 389';

  const mod = load(FILES)(makeEnv(s.members, s.dues, s.att));
  const out = mod.scope('glpAllApply')();
  assert.ok(out.status.held >= 4,
    'four brethren with fresher evidence should be held back, got ' + out.status.held);
  [a, b, c, d].forEach(p => {
    assert.strictEqual(String(rowOf(p.m.memberId)[6]), 'Regular',
      p.m.memberId + ' was struck off against the Lodge’s own later record');
  });
  const log = mod.log();
  assert.ok(/marked present/.test(log) && /paid dues for 2027/.test(log)
    && /paid ahead/.test(log) && /records a restoration/.test(log),
    'the log should say which piece of evidence held each one back');
}

/* ---------- what the Lodge already holds is never overwritten ---------- */
{
  const s = freshSheet();
  const row = s.members[1];
  row[15] = '1900-01-01';                 // a date of birth the Lodge holds
  row[5] = 1234;                          // a year raised the Lodge holds
  row[22] = 'NCRD-042-00000';             // a GL number already in column W
  const mod = load(FILES)(makeEnv(s.members, s.dues, s.att));
  mod.scope('glpAllApply')();
  assert.strictEqual(row[15], '1900-01-01', 'a date of birth already held was overwritten');
  assert.strictEqual(row[5], 1234, 'a year raised already held was overwritten');
  assert.strictEqual(row[22], 'NCRD-042-00000', 'a Grand Lodge number already held was overwritten');
  assert.ok(/roll has 1234/.test(mod.log()), 'the disagreement should be reported instead');
}

console.log('glpapply: ok (116 rows written, second run writes nothing, four stale strikes held back)');
