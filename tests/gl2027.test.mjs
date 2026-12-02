/* The Grand Lodge's 2027 assessment, read against the roll.

   The document never writes "LML". It writes an amount — 400 instead of
   the 2,850 per capita — and the script reads Life Membership out of
   that. The inference is sound (twenty-one of the twenty-four already
   carry the flag, set from an unrelated source) but it is still an
   inference, and Life Membership is conferred by the Grand Lodge and not
   by this Lodge. So what matters is not that the apply works: it is how
   little it is able to do.

   Everything below exists to hold it to column V. It may never set a
   Status, never move a balance, never clear a flag, and never touch the
   brethren it merely reports on — the four the Grand Lodge calls ACTIVE
   that the sheet does not, and the two it does not assess at all.
   Suspension and restoration are lodge actions recorded in the minutes.

   The second thing pinned here is the arithmetic. 215,550 is the figure
   the Grand Lodge printed; if the tiers in this file stop adding up to
   it, the transcription is wrong and nothing else in the file is
   trustworthy.

   The script lives outside this repository — it names members — so this
   skips rather than fails when it is absent, and names nobody itself. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert';
import { appsScriptDir, appsScriptSource } from './_appsscript.mjs';

const FILE = 'gl-2027-assessment.js';
if (!existsSync(join(appsScriptDir(), FILE))) {
  console.log('SKIP  ' + FILE + ' is not present (one-off review, kept out of the repo)');
  process.exit(0);
}

const src = appsScriptSource(FILE);

/* --- IT MAY SET THE LML FLAG AND NOTHING ELSE --- */
for (const forbidden of ['addDue_', 'applyPayment_', 'saveRollCall_', 'addMember_']) {
  assert.ok(!src.includes(forbidden),
    forbidden + ' appears in ' + FILE + '. An accounting document must not move '
    + 'money, mark attendance or create a member.');
}
assert.ok(!/getSheetByName\(/.test(src),
  'it must go through updateMember_, not open a sheet and write cells itself');

const updates = [...src.matchAll(/updateMember_\([^,]+,\s*\{([^}]*)\}/g)].map(m => m[1].trim());
assert.strictEqual(updates.length, 1, 'exactly one place writes to a member row');
assert.match(updates[0], /^lml:\s*'Y'$/,
  'the only field it may write is lml: \'Y\' — not status, not legacyArrears. '
  + 'A Life Member who is suspended is both, which is why the flag left the '
  + 'Status column in the first place.');
assert.ok(!/lml:\s*'N'/.test(src),
  'it must never clear a flag: the apply is additive, which is what makes it '
  + 'safe to run twice');

/* The men it only reports on must never reach the writer. The writer
   iterates one array; these are two others. */
const writer = src.slice(src.indexOf('function gl2027LmlRun_'));
assert.ok(writer.includes('GL_2027_LIFE_MEMBERS_') && writer.includes('updateMember_'),
  'the apply must walk GL_2027_LIFE_MEMBERS_ and write through updateMember_');
assert.ok(!writer.includes('GL_2027_ACTIVE_CONFLICT_'),
  'the apply must not see the brethren the Grand Lodge calls ACTIVE — that is a '
  + 'lodge standing, settled in the minutes and not by an assessment');
assert.ok(!writer.includes('GL_2027_NOT_ASSESSED_'),
  'the apply must not see the brethren the Grand Lodge does not assess');

/* --- the figures --- */
const api = new Function(src +
  '; return { GL_2027_TOTALS_, GL_2027_LIFE_MEMBERS_, GL_2027_ACTIVE_CONFLICT_,' +
  ' GL_2027_NOT_ASSESSED_, gl2027TotalsOk_ };')();
const { GL_2027_TOTALS_: T, GL_2027_LIFE_MEMBERS_: LIFE,
        GL_2027_ACTIVE_CONFLICT_: CONFLICT, GL_2027_NOT_ASSESSED_: UNASSESSED,
        gl2027TotalsOk_: sums } = api;

let s = sums();
assert.ok(s.subTotalOk, 'the tiers must add up to the 215,550 the document prints');
assert.strictEqual(s.subTotal, 215550);
assert.strictEqual(s.heads, 99, 'the assessment names ninety-nine brethren');
assert.ok(s.payableOk, '215,550 + 27,250 newly raised − 20,000 deferred = 222,800');
assert.strictEqual(T.payable, 222800);
assert.strictEqual(T.full.rate, 2850);
assert.strictEqual(T.lifeMember.rate, 400);
assert.strictEqual(T.dual.rate, 1200);
assert.strictEqual(T.newlyRaised, 5 * 5450, 'five newly raised at 5,450 for 2025–2026');

// A mistyped count has to break this rather than reach the Grand Lodge.
const keptCount = T.full.count;
T.full.count = 70;
assert.ok(!sums().subTotalOk, 'a wrong head count must fail the tie-out');
T.full.count = keptCount;
assert.ok(sums().subTotalOk, 'and clear again once it is right');

/* --- the tier --- */
assert.strictEqual(LIFE.length, T.lifeMember.count,
  'the names listed must be the whole 400 tier, not a sample of it');
assert.strictEqual(new Set(LIFE).size, LIFE.length, 'no brother listed twice');
LIFE.forEach(n => assert.ok(typeof n === 'string' && n.trim(), 'every entry is a name'));
[...CONFLICT, ...UNASSESSED].forEach(r =>
  assert.ok(r.name && r.why, 'a reported conflict must say what makes it one'));
// A man cannot be both on the tier and a conflict: the tier is what gets written.
const tierSet = new Set(LIFE);
[...CONFLICT, ...UNASSESSED].forEach(r =>
  assert.ok(!tierSet.has(r.name), r.name + ' is both written to and only reported on'));

/* --- what the writer actually does, against a stub roll --- */
const STATUS = appsScriptSource('status-2026.js');     // the real name matcher
function run(roll, apply) {
  const pre = `
    var ROLL = ${JSON.stringify(roll)};
    var WROTE = [];
    var LOG = [];
    var Logger = { log: function (s) { LOG.push(String(s)); } };
    function loadMembers_() { return ROLL; }
    function updateMember_(id, fields) {
      WROTE.push({ id: id, fields: fields });
      var m = ROLL.filter(function (r) { return r.memberId === id; })[0];
      if (!m) return { error: 'Member not found: ' + id };
      Object.keys(fields).forEach(function (k) { m[k] = fields[k]; });
      return { memberId: id, updated: true };
    }
  `;
  return new Function(pre + STATUS + src +
    '; var out = gl2027LmlRun_(' + (apply ? 'true' : 'false') +
    '); return { out: out, wrote: WROTE, log: LOG, roll: ROLL };')();
}

// A roll built out of the script's own tier, by position. No names here.
const rollOf = over => LIFE.map((name, i) => Object.assign(
  { memberId: 'M' + String(900 + i), fullName: name, status: 'Regular',
    arrears: 0, lml: 'Y' }, over(i) || {}));

// Everyone already flagged: nothing to do, and nothing written.
let r = run(rollOf(() => ({})), true);
assert.strictEqual(r.out.set, 0);
assert.strictEqual(r.out.already, LIFE.length);
assert.strictEqual(r.wrote.length, 0, 'a brother already flagged is left alone');

// Three unflagged, one of them suspended and one owing money.
const three = rollOf(i => i === 0 ? { lml: 'N', status: 'LML or Suspended?' }
                        : i === 1 ? { lml: '', arrears: 11900 }
                        : i === 2 ? { lml: 'n' } : {});
r = run(three, false);
assert.strictEqual(r.out.set, 3, 'a blank, an N and a lower-case n all count as unflagged');
assert.strictEqual(r.wrote.length, 0, 'the preview writes nothing');

r = run(three, true);
assert.strictEqual(r.out.set, 3);
assert.strictEqual(r.wrote.length, 3);
r.wrote.forEach(w => assert.deepStrictEqual(w.fields, { lml: 'Y' },
  'only the flag is written'));
assert.strictEqual(r.roll[0].status, 'LML or Suspended?',
  'an unanswered Status is left exactly as it is — the flag answers the honour, '
  + 'not the standing');
assert.strictEqual(r.roll[1].arrears, 11900,
  'a Life Member can still owe this Lodge, and this does not forgive it');

// Running it again against the roll it just wrote changes nothing.
const after = run(r.roll, true);
assert.strictEqual(after.out.set, 0, 'the apply is idempotent');
assert.strictEqual(after.wrote.length, 0);

// A name the roll no longer holds is refused, not guessed at.
const short = rollOf(() => ({ lml: 'N' })).slice(1);
r = run(short, true);
assert.strictEqual(r.out.refused, 1);
assert.strictEqual(r.wrote.length, LIFE.length - 1, 'the one it cannot place is skipped');
assert.ok(r.log.some(l => l.startsWith('REFUSE')), 'and it says so');

// A name two brethren share is refused rather than resolved.
const shared = rollOf(() => ({ lml: 'N' }));
shared.push({ memberId: 'M999', fullName: LIFE[0], status: 'Regular', arrears: 0, lml: 'N' });
r = run(shared, true);
assert.strictEqual(r.out.refused, 1);
assert.ok(r.log.some(l => /more than one brother/.test(l)));
assert.ok(!r.wrote.some(w => w.id === 'M999'), 'neither of the two is written');

console.log('PASS  ' + LIFE.length + ' on the ₱400 tier tying to ₱' +
  T.subTotal.toLocaleString() + ', ₱' + T.payable.toLocaleString() +
  ' payable, and the apply confined to column V');
